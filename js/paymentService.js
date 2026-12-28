/* =========================================================================
 * paymentService.js — Camada ISOLADA de cobrança.
 *
 * O PDV chama PaymentService.collect(formaId, ctx) ANTES de enviar a venda
 * ao servidor. Cada forma de pagamento cadastrada tem um "tipo":
 *   dinheiro → valor recebido + troco | pix → QR Code BR Code
 *   cartao   → terminal (adapter trocável) | outro → confirmação simples
 * A gravação (com taxa, operador, data e anti-duplicidade) é do servidor.
 *
 * Integração com maquininha/TEF: PaymentService.setTerminal({
 *   id, nome,
 *   async charge({ amount, forma, installments, saleId }) ->
 *     { approved: true|false, transacao?, parcelas?, message? } | null (cancelado)
 * })
 * ========================================================================= */
const PaymentService = (() => {
  /* ------------------------------ PIX ------------------------------ */
  const Pix = {
    field(id, v) { v = String(v); return id + String(v.length).padStart(2, '0') + v; },
    clean(s, max) { return U.stripAccents(String(s || '')).replace(/[^A-Za-z0-9 ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, max); },
    crc16(str) {
      let crc = 0xFFFF;
      for (let i = 0; i < str.length; i++) {
        crc ^= str.charCodeAt(i) << 8;
        for (let j = 0; j < 8; j++) { crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1); crc &= 0xFFFF; }
      }
      return crc.toString(16).toUpperCase().padStart(4, '0');
    },
    normalizeKey(k) {
      k = String(k || '').trim();
      if (!k) return '';
      if (k.includes('@')) return k.toLowerCase();
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k)) return k.toLowerCase();
      if (k.startsWith('+')) return '+' + k.replace(/\D/g, '');
      const d = k.replace(/\D/g, '');
      return d.length === 11 || d.length === 14 ? d : k;
    },
    payload({ chave, nome, cidade, valor, txid }) {
      const key = this.normalizeKey(chave);
      if (!key) throw new Error('Cadastre a chave PIX em Configurações › Empresa.');
      const tx = String(txid || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
      const v = U.num(valor);
      const body = this.field('00', '01') + this.field('26', this.field('00', 'br.gov.bcb.pix') + this.field('01', key)) +
        this.field('52', '0000') + this.field('53', '986') + (v > 0 ? this.field('54', v.toFixed(2)) : '') + this.field('58', 'BR') +
        this.field('59', this.clean(nome, 25) || 'RECEBEDOR') + this.field('60', this.clean(cidade, 15) || 'BRASIL') +
        this.field('62', this.field('05', tx)) + '6304';
      return body + this.crc16(body);
    },
    fromEmpresa(valor, txid) {
      const e = Store.config;
      return this.payload({ chave: e.pixChave, nome: e.pixNome || e.fantasia || e.nome, cidade: e.pixCidade || e.cidade, valor, txid });
    },
    qrDataUrl(text, size = 240) {
      if (typeof QRCode === 'undefined') return '';
      const div = document.createElement('div');
      div.style.cssText = 'position:fixed;left:-9999px;top:-9999px';
      document.body.appendChild(div);
      try {
        new QRCode(div, { text, width: size, height: size, correctLevel: QRCode.CorrectLevel.M });
        const c = div.querySelector('canvas');
        if (c) return c.toDataURL('image/png');
        const img = div.querySelector('img');
        return img ? img.src : '';
      } finally { div.remove(); }
    }
  };

  function fee(formaId, amount) { return U.r2(U.num(amount) * U.num(Store.forma(formaId).taxa) / 100); }

  /* ------------------------------ Terminal (adapter) ------------------------------ */
  const ManualTerminal = {
    id: 'manual',
    nome: 'Maquininha avulsa (confirmação manual)',
    async charge({ amount, forma, topo }) {
      const credito = /cr[eé]d/i.test(forma.nome) || forma.id === 'credito';
      const r = await UI.modal({
        title: forma.nome,
        icon: 'card',
        body: `
          ${topo || ''}<div class="big-value">${U.money(amount)}<small>Digite o valor na maquininha e passe ou aproxime o cartão</small></div>
          ${U.num(forma.taxa) ? `<div class="alert alert-info">${UI.icon('alert')}<span>Taxa estimada (${U.pct(forma.taxa)}): <b>${U.money(fee(forma.id, amount))}</b></span></div>` : ''}
          ${credito ? UI.select('Parcelas', 'parcelas', Array.from({ length: 12 }, (_, i) => [i + 1, (i + 1) + 'x']), 1) : ''}
          ${UI.field('NSU / código de autorização (opcional)', 'nsu', '', 'autocomplete="off" inputmode="numeric"')}`,
        actions: [
          { label: 'Cancelar', value: null },
          { label: 'Recusado', value: 'recusado', cls: 'btn-danger' },
          { label: 'Pagamento aprovado', value: 'ok', cls: 'btn-primary', icon: 'check' }
        ]
      });
      if (!r) return null;
      if (r.value === 'recusado') return { approved: false, message: 'Pagamento recusado na maquininha.' };
      return { approved: true, transacao: r.data.nsu || '', parcelas: U.num(r.data.parcelas) || 1 };
    }
  };
  let terminal = ManualTerminal;
  function setTerminal(a) { if (!a || typeof a.charge !== 'function') throw new Error('Adapter de terminal inválido.'); terminal = a; }
  function getTerminal() { return terminal; }

  /* ------------------------------ Fluxos por tipo ------------------------------ */
  const flows = {
    async dinheiro({ amount, forma, topo }) {
      const notas = [...new Set([amount, ...[5, 10, 20, 50, 100, 200].filter((v) => v > amount)])].slice(0, 5);
      const r = await UI.modal({
        title: forma.nome, icon: 'cash',
        body: `
          ${topo || ''}<div class="big-value">${U.money(amount)}<small>Total a receber</small></div>
          <label class="field"><span>Valor recebido</span><input name="recebido" class="input-money" type="number" step="0.01" min="0" inputmode="decimal" value="${amount.toFixed(2)}"></label>
          <div class="quick">${notas.map((v) => `<button type="button" class="btn btn-sm" data-v="${v}">${U.money(v)}</button>`).join('')}</div>
          <div class="troco-box"><span>Troco</span><span data-troco>${U.money(0)}</span></div>`,
        actions: [{ label: 'Cancelar', value: null }, { label: 'Confirmar recebimento', value: 'ok', cls: 'btn-primary', icon: 'check' }],
        onOpen(el) {
          const i = el.querySelector('[name=recebido]');
          const t = el.querySelector('[data-troco]');
          const upd = () => { t.textContent = U.money(Math.max(0, U.num(i.value) - amount)); };
          i.addEventListener('input', upd);
          el.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => { i.value = U.num(b.dataset.v).toFixed(2); upd(); }));
          setTimeout(() => i.select(), 60);
        },
        validate(el) { return U.num(el.querySelector('[name=recebido]').value) + 0.001 < amount ? `O valor recebido é menor que ${U.money(amount)}.` : ''; }
      });
      if (!r) return null;
      const recebido = U.r2(U.num(r.data.recebido));
      return { recebido, troco: U.r2(recebido - amount) };
    },

    async pix({ amount, forma, saleId, topo }) {
      const payload = Pix.fromEmpresa(amount, saleId);
      const qr = Pix.qrDataUrl(payload, 260);
      const r = await UI.modal({
        title: forma.nome, icon: 'qr',
        body: `
          ${topo || ''}<div class="big-value">${U.money(amount)}</div>
          <div class="qr-box">${qr ? `<img src="${qr}" alt="QR Code PIX">` : ''}<span class="small muted">Peça para o cliente escanear no app do banco</span></div>
          <label class="field"><span>PIX Copia e Cola</span><textarea readonly rows="3" class="mono">${U.esc(payload)}</textarea></label>
          <button type="button" class="btn btn-sm btn-soft" data-copy>${UI.icon('copy', 'sm')} Copiar código</button>
          <div class="alert alert-warning mt">${UI.icon('alert')}<span>Só confirme depois de ver o crédito no aplicativo do banco.</span></div>`,
        actions: [{ label: 'Cancelar', value: null }, { label: 'PIX recebido', value: 'ok', cls: 'btn-primary', icon: 'check' }],
        onOpen(el) { el.querySelector('[data-copy]').addEventListener('click', () => U.copy(payload)); }
      });
      if (!r) return null;
      return { transacao: 'PIX' };
    },

    async cartao({ amount, forma, saleId }) {
      const r = await terminal.charge({ amount, forma, installments: 1, saleId });
      if (!r) return null;
      if (!r.approved) throw new Error(r.message || 'Pagamento não aprovado.');
      return { transacao: r.transacao || '', parcelas: r.parcelas || 1 };
    },

    async outro({ amount, forma, topo }) {
      const r = await UI.modal({
        title: forma.nome, icon: 'wallet',
        body: `${topo || ''}<div class="big-value">${U.money(amount)}</div>${UI.field('Referência (opcional)', 'ref', '', 'autocomplete="off"')}`,
        actions: [{ label: 'Cancelar', value: null }, { label: 'Confirmar recebimento', value: 'ok', cls: 'btn-primary', icon: 'check' }]
      });
      if (!r) return null;
      return { transacao: r.data.ref || '' };
    }
  };

  async function collect(formaId, ctx) {
    const forma = Store.forma(formaId);
    const flow = flows[forma.tipo] || flows.outro;
    const amount = U.r2(ctx.amount);
    const r = await flow({ ...ctx, amount, forma });
    if (!r) return null;
    return { recebido: r.recebido !== undefined ? r.recebido : amount, troco: r.troco || 0, transacao: r.transacao || '', parcelas: r.parcelas || 1 };
  }

  return { collect, fee, Pix, setTerminal, getTerminal, ManualTerminal, flows };
})();
