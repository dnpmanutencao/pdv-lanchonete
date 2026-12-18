/* =========================================================================
 * paymentService.js — Camada ISOLADA de pagamentos.
 *
 * O PDV só conhece PaymentService.charge(method, ctx). Cada forma de
 * pagamento é um "provider". Cartões passam por um "terminal" (adapter)
 * trocável: hoje é confirmação manual (maquininha avulsa); para integrar
 * uma maquininha/TEF/API (Stone, Cielo, Mercado Pago Point, PagSeguro,
 * SiTef etc.) basta registrar outro adapter com PaymentService.setTerminal().
 *
 * Contrato do adapter de terminal:
 *   {
 *     id: 'meu-terminal', nome: 'Descrição',
 *     async charge({ amount, type: 'debito'|'credito', installments, saleId, fee })
 *       -> { approved: true|false, transacao?: string, parcelas?: number, message?: string }
 *       -> null  (operador cancelou)
 *     async cancel?(transacao) -> { ok: boolean }
 *   }
 *
 * Resultado de charge():
 *   { method, amount, taxa, liquido, recebido, troco, transacao, vencimento, clienteId, parcelas }
 *   ou null se cancelado; lança Error se recusado/inválido.
 * ========================================================================= */
const PaymentService = (() => {
  const LABELS = window.APP_CONFIG.PAYMENT_METHODS;

  /* ---------------- PIX (BR Code estático com valor) ---------------- */
  const Pix = {
    field(id, value) {
      const v = String(value);
      return id + String(v.length).padStart(2, '0') + v;
    },
    clean(s, max) {
      return U.stripAccents(String(s || '')).replace(/[^A-Za-z0-9 ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, max);
    },
    crc16(str) {
      let crc = 0xFFFF;
      for (let i = 0; i < str.length; i++) {
        crc ^= str.charCodeAt(i) << 8;
        for (let j = 0; j < 8; j++) {
          crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
          crc &= 0xFFFF;
        }
      }
      return crc.toString(16).toUpperCase().padStart(4, '0');
    },
    normalizeKey(chave) {
      let k = String(chave || '').trim();
      if (!k) return '';
      if (k.includes('@')) return k.toLowerCase();
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k)) return k.toLowerCase();
      if (k.startsWith('+')) return '+' + k.replace(/\D/g, '');
      const d = k.replace(/\D/g, '');
      if (d.length === 11 || d.length === 14) {
        // CPF (11) ou CNPJ (14). Telefones devem ser cadastrados com +55.
        return d;
      }
      return k;
    },
    payload({ chave, nome, cidade, valor, txid }) {
      const key = this.normalizeKey(chave);
      if (!key) throw new Error('Cadastre a chave PIX em Empresa para receber por PIX.');
      const mai = this.field('00', 'br.gov.bcb.pix') + this.field('01', key);
      const tx = String(txid || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
      const v = U.num(valor);
      const body =
        this.field('00', '01') +
        this.field('26', mai) +
        this.field('52', '0000') +
        this.field('53', '986') +
        (v > 0 ? this.field('54', v.toFixed(2)) : '') +
        this.field('58', 'BR') +
        this.field('59', this.clean(nome, 25) || 'RECEBEDOR') +
        this.field('60', this.clean(cidade, 15) || 'BRASIL') +
        this.field('62', this.field('05', tx)) +
        '6304';
      return body + this.crc16(body);
    },
    fromEmpresa(valor, txid) {
      const e = App.empresa();
      return this.payload({ chave: e.pixChave, nome: e.pixNome || e.nome, cidade: e.pixCidade || e.cidade, valor, txid });
    },
    qrDataUrl(text, size = 220) {
      if (typeof QRCode === 'undefined') return '';
      const div = document.createElement('div');
      div.style.cssText = 'position:fixed;left:-9999px;top:-9999px';
      document.body.appendChild(div);
      try {
        new QRCode(div, { text, width: size, height: size, correctLevel: QRCode.CorrectLevel.M });
        const canvas = div.querySelector('canvas');
        if (canvas) return canvas.toDataURL('image/png');
        const img = div.querySelector('img');
        return img ? img.src : '';
      } finally {
        div.remove();
      }
    }
  };

  /* ---------------- Taxas ---------------- */
  function feeRate(method) {
    const e = App.empresa();
    return ({ debito: U.num(e.taxaDebito), credito: U.num(e.taxaCredito), pix: U.num(e.taxaPix) })[method] || 0;
  }
  function fee(method, amount) { return U.r2(U.num(amount) * feeRate(method) / 100); }

  /* ---------------- Terminal de cartão (adapter) ---------------- */
  const ManualTerminal = {
    id: 'manual',
    nome: 'Maquininha avulsa (confirmação manual)',
    async charge({ amount, type, fee: taxa }) {
      const parcelas = type === 'credito'
        ? `<label class="field"><span>Parcelas</span><select name="parcelas">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${i + 1}x</option>`).join('')}</select></label>`
        : '';
      const r = await UI.modal({
        title: type === 'debito' ? 'Cartão de débito' : 'Cartão de crédito',
        body: `
          <p class="big-value">${U.money(amount)}</p>
          <p>Digite o valor na maquininha e passe/aproxime o cartão.</p>
          <p class="muted small">Taxa estimada (${feeRate(type).toLocaleString('pt-BR')}%): ${U.money(taxa)}</p>
          ${parcelas}
          <label class="field"><span>NSU / Código de autorização (opcional)</span><input name="nsu" autocomplete="off"></label>`,
        actions: [
          { label: 'Cancelar', value: null },
          { label: 'Recusado', value: 'recusado', cls: 'danger' },
          { label: 'Pagamento aprovado', value: 'ok', cls: 'primary' }
        ]
      });
      if (!r) return null;
      if (r.value === 'recusado') return { approved: false, message: 'Pagamento recusado na maquininha.' };
      return { approved: true, transacao: r.data.nsu || '', parcelas: U.num(r.data.parcelas) || 1 };
    },
    async cancel() { return { ok: true }; }
  };

  let terminal = ManualTerminal;

  function setTerminal(adapter) {
    if (!adapter || typeof adapter.charge !== 'function') throw new Error('Adapter de terminal inválido: precisa de charge().');
    terminal = adapter;
  }
  function getTerminal() { return terminal; }

  /* ---------------- Providers ---------------- */
  const providers = {
    dinheiro: {
      async charge({ amount }) {
        const r = await UI.modal({
          title: 'Pagamento em dinheiro',
          body: `
            <p class="big-value">${U.money(amount)}</p>
            <label class="field"><span>Valor recebido (R$)</span><input name="recebido" type="number" step="0.01" min="0" inputmode="decimal" value="${amount.toFixed(2)}"></label>
            <div class="quick-cash">${[amount, 5, 10, 20, 50, 100, 200].filter((v, i, a) => a.indexOf(v) === i && v >= amount || i === 0).map((v) => `<button type="button" class="btn small" data-cash="${v}">${U.money(v)}</button>`).join('')}</div>
            <p class="troco">Troco: <b data-troco>${U.money(0)}</b></p>`,
          actions: [{ label: 'Cancelar', value: null }, { label: 'Confirmar', value: 'ok', cls: 'primary' }],
          onOpen(el) {
            const inp = el.querySelector('[name=recebido]');
            const out = el.querySelector('[data-troco]');
            const upd = () => { out.textContent = U.money(Math.max(0, U.num(inp.value) - amount)); };
            inp.addEventListener('input', upd);
            el.querySelectorAll('[data-cash]').forEach((b) => b.addEventListener('click', () => { inp.value = U.num(b.dataset.cash).toFixed(2); upd(); }));
            inp.select();
          },
          validate(el) {
            const v = U.num(el.querySelector('[name=recebido]').value);
            if (v + 0.001 < amount) return `Valor recebido menor que o total (${U.money(amount)}).`;
            return '';
          }
        });
        if (!r) return null;
        const received = U.r2(U.num(r.data.recebido));
        return { received, change: U.r2(received - amount) };
      }
    },

    pix: {
      async charge({ amount, saleId }) {
        const payload = Pix.fromEmpresa(amount, saleId);
        const qr = Pix.qrDataUrl(payload, 240);
        const r = await UI.modal({
          title: 'Pagamento via PIX',
          body: `
            <p class="big-value">${U.money(amount)}</p>
            <div class="qr-box">${qr ? `<img src="${qr}" alt="QR Code PIX">` : '<p class="error-text">Biblioteca de QR Code não carregou. Use o Copia e Cola.</p>'}</div>
            <label class="field"><span>PIX Copia e Cola</span><textarea readonly rows="3" class="mono">${U.esc(payload)}</textarea></label>
            <button type="button" class="btn small" data-copy>Copiar código</button>
            <p class="muted small">Confira o crédito no app do seu banco antes de confirmar.</p>`,
          actions: [{ label: 'Cancelar', value: null }, { label: 'PIX recebido', value: 'ok', cls: 'primary' }],
          onOpen(el) {
            el.querySelector('[data-copy]').addEventListener('click', async () => {
              try { await navigator.clipboard.writeText(payload); UI.toast('Código PIX copiado.'); }
              catch (e) { el.querySelector('textarea').select(); document.execCommand('copy'); UI.toast('Código PIX copiado.'); }
            });
          }
        });
        if (!r) return null;
        return { transacao: 'PIX-' + String(saleId || '').slice(-10) };
      }
    },

    debito: { charge: (ctx) => cardCharge('debito', ctx) },
    credito: { charge: (ctx) => cardCharge('credito', ctx) },

    caderneta: {
      async charge({ amount, clienteId, override }) {
        const v = Caderneta.validar(clienteId, amount, { override });
        if (!v.ok) throw new Error(v.motivo);
        return { received: 0, change: 0, vencimento: v.vencimento };
      }
    }
  };

  async function cardCharge(type, { amount, saleId, installments }) {
    const r = await terminal.charge({ amount, type, installments: installments || 1, saleId, fee: fee(type, amount) });
    if (!r) return null;
    if (!r.approved) throw new Error(r.message || 'Pagamento não aprovado.');
    return { transacao: r.transacao || '', parcelas: r.parcelas || 1 };
  }

  function registerProvider(method, provider) {
    if (!provider || typeof provider.charge !== 'function') throw new Error('Provider inválido.');
    providers[method] = provider;
  }

  async function charge(method, ctx) {
    const p = providers[method];
    if (!p) throw new Error('Forma de pagamento não suportada: ' + method);
    const amount = U.r2(U.num(ctx.amount));
    if (amount <= 0) throw new Error('Valor inválido para cobrança.');
    const r = await p.charge({ ...ctx, amount, method });
    if (!r) return null;
    const taxa = method === 'caderneta' ? 0 : fee(method, amount);
    return {
      method,
      amount,
      taxa,
      liquido: U.r2(amount - taxa),
      recebido: r.received !== undefined ? r.received : amount,
      troco: r.change || 0,
      transacao: r.transacao || '',
      vencimento: r.vencimento || '',
      clienteId: ctx.clienteId || '',
      parcelas: r.parcelas || 1
    };
  }

  return { charge, fee, feeRate, setTerminal, getTerminal, registerProvider, Pix, LABELS, ManualTerminal };
})();
