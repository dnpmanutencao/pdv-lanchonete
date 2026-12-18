/* =========================================================================
 * caderneta.js — Vendas a prazo (fiado): clientes com limite e prazo,
 * validação na venda, vencimentos (FIFO), cobrança WhatsApp, baixa/quitação
 * com comprovante no Drive e recibo térmico.
 * ========================================================================= */
const Caderneta = {
  filtro: '',
  view: null,

  clientes() { return Db.data.Clientes.slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR')); },
  ativos() { return this.clientes().filter((c) => String(c.ativo) !== 'false' && c.ativo !== false); },
  cliente(id) { return Db.data.Clientes.find((c) => String(c.id) === String(id)) || null; },

  lancamentos(id) {
    return Db.data.Caderneta.filter((l) => String(l.clienteId) === String(id))
      .sort((a, b) => String(a.data).localeCompare(String(b.data)));
  },

  saldo(id) {
    return U.r2(this.lancamentos(id).reduce((s, l) => s + (l.tipo === 'DEBITO' ? U.num(l.valor) : -U.num(l.valor)), 0));
  },

  /* Débitos em aberto: pagamentos abatem os débitos mais antigos primeiro. */
  abertos(id) {
    const ls = this.lancamentos(id);
    let pago = ls.filter((l) => l.tipo === 'PAGAMENTO').reduce((s, l) => s + U.num(l.valor), 0);
    return ls.filter((l) => l.tipo === 'DEBITO')
      .sort((a, b) => String(a.vencimento || a.data).localeCompare(String(b.vencimento || b.data)))
      .map((d) => {
        const abat = Math.min(pago, U.num(d.valor));
        pago = U.r2(pago - abat);
        return { ...d, aberto: U.r2(U.num(d.valor) - abat) };
      })
      .filter((d) => d.aberto > 0.004);
  },

  vencidos(id) {
    const hoje = U.today();
    return this.abertos(id).filter((d) => d.vencimento && String(d.vencimento).slice(0, 10) < hoje);
  },

  proximoVencimento(id) {
    const a = this.abertos(id);
    return a.length ? String(a[0].vencimento).slice(0, 10) : '';
  },

  validar(id, valor, { override = false } = {}) {
    const c = this.cliente(id);
    if (!c) return { ok: false, motivo: 'Selecione um cliente da caderneta.' };
    if (String(c.ativo) === 'false' || c.ativo === false) return { ok: false, motivo: `Cliente ${c.nome} está inativo.` };
    const saldo = this.saldo(id);
    const limite = U.num(c.limite);
    const disponivel = U.r2(limite - saldo);
    const venc = this.vencidos(id);
    const vencimento = U.addDays(U.today(), Math.max(0, Math.round(U.num(c.prazoDias))));
    if (U.num(valor) > disponivel + 0.004) {
      return { ok: false, motivo: `Limite insuficiente para ${c.nome}. Limite ${U.money(limite)}, saldo devedor ${U.money(saldo)}, disponível ${U.money(Math.max(0, disponivel))}.`, saldo, disponivel, vencimento };
    }
    if (venc.length && !override) {
      const total = U.r2(venc.reduce((s, d) => s + d.aberto, 0));
      return { ok: false, vencido: true, motivo: `${c.nome} tem ${U.money(total)} vencido desde ${U.fmtDate(venc[0].vencimento)}.`, saldo, disponivel, vencimento };
    }
    return { ok: true, saldo, disponivel, vencimento };
  },

  async escolherCliente(total) {
    const ativos = this.ativos();
    if (!ativos.length) {
      UI.toast('Cadastre clientes na Caderneta primeiro.', 'err');
      return null;
    }
    const opts = ativos.map((c) => {
      const disp = U.num(c.limite) - this.saldo(c.id);
      return `<option value="${U.esc(c.id)}">${U.esc(c.nome)} — disp. ${U.money(Math.max(0, disp))}${this.vencidos(c.id).length ? ' ⚠ vencido' : ''}</option>`;
    }).join('');
    const r = await UI.modal({
      title: `Venda na caderneta — ${U.money(total)}`,
      body: `
        <label class="field"><span>Buscar cliente</span><input name="q" type="search" autocomplete="off"></label>
        <label class="field"><span>Cliente</span><select name="clienteId" size="6" class="list-select">${opts}</select></label>
        <div data-info class="info-box"></div>
        <label class="check" data-ov hidden><input type="checkbox" name="override"> Autorizar venda mesmo com débito vencido</label>`,
      actions: [{ label: 'Cancelar', value: null }, { label: 'Continuar', value: 'ok', cls: 'primary' }],
      onOpen: (el) => {
        const sel = el.querySelector('[name=clienteId]');
        const q = el.querySelector('[name=q]');
        const info = el.querySelector('[data-info]');
        const ov = el.querySelector('[data-ov]');
        const show = () => {
          const v = sel.value ? this.validar(sel.value, total, { override: true }) : null;
          const c = this.cliente(sel.value);
          if (!c) { info.innerHTML = ''; ov.hidden = true; return; }
          const venc = this.vencidos(c.id);
          info.innerHTML = `Saldo devedor: <b>${U.money(this.saldo(c.id))}</b> · Limite: <b>${U.money(c.limite)}</b> · Prazo: <b>${U.num(c.prazoDias)} dias</b><br>
            Vencimento desta compra: <b>${U.fmtDate(v ? v.vencimento : '')}</b>${venc.length ? `<br><span class="warn">⚠ ${venc.length} lançamento(s) vencido(s)</span>` : ''}`;
          ov.hidden = !venc.length;
        };
        sel.addEventListener('change', show);
        q.addEventListener('input', () => {
          const t = U.stripAccents(q.value.toLowerCase());
          [...sel.options].forEach((o) => { o.hidden = !U.stripAccents(o.textContent.toLowerCase()).includes(t); });
          const first = [...sel.options].find((o) => !o.hidden);
          if (first) { sel.value = first.value; show(); }
        });
        if (sel.options.length) { sel.selectedIndex = 0; show(); }
      },
      validate: (el) => {
        const id = el.querySelector('[name=clienteId]').value;
        const override = el.querySelector('[name=override]').checked;
        const v = this.validar(id, total, { override });
        return v.ok ? '' : v.motivo + (v.vencido ? ' Marque a autorização para continuar.' : '');
      }
    });
    if (!r) return null;
    return { clienteId: r.data.clienteId, override: !!r.data.override };
  },

  /* ------------------------------ Tela ------------------------------ */
  render(view) {
    this.view = view;
    const lista = this.clientes();
    const totalReceber = U.r2(lista.reduce((s, c) => s + Math.max(0, this.saldo(c.id)), 0));
    const totalVencido = U.r2(lista.reduce((s, c) => s + this.vencidos(c.id).reduce((a, d) => a + d.aberto, 0), 0));
    view.innerHTML = `
      <div class="page-head">
        <h2>📒 Caderneta</h2>
        <button class="btn primary" data-new>+ Novo cliente</button>
      </div>
      <div class="kpis">
        <div class="kpi"><span>A receber</span><b>${U.money(totalReceber)}</b></div>
        <div class="kpi warn"><span>Vencido</span><b>${U.money(totalVencido)}</b></div>
        <div class="kpi"><span>Clientes</span><b>${lista.length}</b></div>
      </div>
      <div class="card">
        <input type="search" data-q placeholder="Buscar cliente" value="${U.esc(this.filtro)}">
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Cliente</th><th>Telefone</th><th class="r">Limite</th><th class="r">Saldo</th><th class="r">Disponível</th><th>Próx. venc.</th><th></th></tr></thead>
          <tbody data-body></tbody>
        </table></div>
      </div>`;
    const q = U.$('[data-q]', view);
    q.addEventListener('input', () => { this.filtro = q.value; this.renderRows(); });
    U.$('[data-new]', view).addEventListener('click', () => this.editar(null));
    this.renderRows();
  },

  renderRows() {
    const body = U.$('[data-body]', this.view);
    const t = U.stripAccents(this.filtro.toLowerCase());
    const rows = this.clientes().filter((c) => !t || U.stripAccents(String(c.nome).toLowerCase()).includes(t) || U.digits(c.telefone).includes(U.digits(t) || '#'));
    body.innerHTML = rows.map((c) => {
      const saldo = this.saldo(c.id);
      const venc = this.vencidos(c.id);
      const prox = this.proximoVencimento(c.id);
      const inativo = String(c.ativo) === 'false' || c.ativo === false;
      return `<tr class="${inativo ? 'muted' : ''}">
        <td><b>${U.esc(c.nome)}</b>${inativo ? ' <small>(inativo)</small>' : ''}</td>
        <td>${U.esc(c.telefone)}</td>
        <td class="r">${U.money(c.limite)}</td>
        <td class="r ${saldo > 0 ? 'b' : ''}">${U.money(saldo)}</td>
        <td class="r">${U.money(Math.max(0, U.num(c.limite) - saldo))}</td>
        <td>${prox ? `<span class="${venc.length ? 'badge danger' : 'badge'}">${U.fmtDate(prox)}${venc.length ? ' vencido' : ''}</span>` : '—'}</td>
        <td class="actions">
          <button class="btn small" data-act="extrato" data-id="${U.esc(c.id)}">Extrato</button>
          <button class="btn small primary" data-act="receber" data-id="${U.esc(c.id)}" ${saldo <= 0 ? 'disabled' : ''}>Receber</button>
          <button class="btn small" data-act="cobrar" data-id="${U.esc(c.id)}" ${saldo <= 0 ? 'disabled' : ''}>📲 Cobrar</button>
          <button class="btn small ghost" data-act="editar" data-id="${U.esc(c.id)}">Editar</button>
        </td></tr>`;
    }).join('') || '<tr><td colspan="7" class="muted">Nenhum cliente.</td></tr>';
    U.$$('[data-act]', body).forEach((b) => b.addEventListener('click', () => {
      const c = this.cliente(b.dataset.id);
      if (!c) return;
      ({ extrato: () => this.extrato(c), receber: () => this.receber(c), cobrar: () => this.cobrar(c), editar: () => this.editar(c) })[b.dataset.act]();
    }));
  },

  async editar(c) {
    const e = App.empresa();
    const novo = !c;
    const v = c || { nome: '', telefone: '', limite: e.limitePadrao, prazoDias: e.prazoPadrao, ativo: true, obs: '' };
    const r = await UI.modal({
      title: novo ? 'Novo cliente' : 'Editar cliente',
      body: `
        ${UI.field('Nome', 'nome', v.nome, 'required')}
        ${UI.field('Celular (WhatsApp) com DDD', 'telefone', v.telefone, 'type="tel" inputmode="tel"')}
        <div class="grid2">
          ${UI.field('Limite de crédito (R$)', 'limite', v.limite, 'type="number" step="0.01" min="0"')}
          ${UI.field('Prazo (dias)', 'prazoDias', v.prazoDias, 'type="number" step="1" min="0"')}
        </div>
        ${UI.field('Observações', 'obs', v.obs)}
        <label class="check"><input type="checkbox" name="ativo" ${String(v.ativo) !== 'false' && v.ativo !== false ? 'checked' : ''}> Ativo</label>`,
      actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', value: 'ok', cls: 'primary' }],
      validate(el) { return el.querySelector('[name=nome]').value.trim() ? '' : 'Informe o nome.'; }
    });
    if (!r) return;
    const d = r.data;
    const obj = {
      id: novo ? U.uid('CL') : c.id, nome: d.nome.trim(), telefone: d.telefone.trim(),
      limite: U.r2(U.num(d.limite)), prazoDias: Math.max(0, Math.round(U.num(d.prazoDias))),
      ativo: d.ativo ? 'true' : 'false', obs: d.obs.trim()
    };
    if (novo) Db.data.Clientes.push(obj); else Object.assign(c, obj);
    await App.persist(['Clientes'], 'Cliente salvo.');
    this.render(this.view);
  },

  async receber(c) {
    const saldo = this.saldo(c.id);
    const metodos = window.APP_CONFIG.RECEIVE_METHODS;
    const r = await UI.modal({
      title: `Receber de ${c.nome}`,
      body: `
        <p>Saldo devedor: <b>${U.money(saldo)}</b></p>
        <label class="field"><span>Valor recebido (R$)</span><input name="valor" type="number" step="0.01" min="0.01" max="${saldo}" value="${saldo.toFixed(2)}"></label>
        <div class="quick-cash"><button type="button" class="btn small" data-quitar>Quitar total</button></div>
        ${UI.select('Forma de pagamento', 'forma', metodos.map((m) => [m, PaymentService.LABELS[m]]), 'dinheiro')}
        <div data-pix class="qr-box" hidden></div>
        <label class="field"><span>Comprovante (opcional — foto ou PDF, salvo no seu Drive)</span><input name="arquivo" type="file" accept="image/*,application/pdf"></label>
        ${UI.field('Observação', 'obs', '')}`,
      actions: [{ label: 'Cancelar', value: null }, { label: 'Registrar pagamento', value: 'ok', cls: 'primary' }],
      onOpen(el) {
        const val = el.querySelector('[name=valor]');
        const forma = el.querySelector('[name=forma]');
        const pix = el.querySelector('[data-pix]');
        el.querySelector('[data-quitar]').addEventListener('click', () => { val.value = saldo.toFixed(2); upd(); });
        const upd = () => {
          if (forma.value !== 'pix') { pix.hidden = true; return; }
          try {
            const payload = PaymentService.Pix.fromEmpresa(U.num(val.value), 'CAD' + c.id);
            const qr = PaymentService.Pix.qrDataUrl(payload, 200);
            pix.innerHTML = `${qr ? `<img src="${qr}" alt="QR PIX">` : ''}<textarea readonly rows="2" class="mono">${U.esc(payload)}</textarea>`;
          } catch (e) { pix.innerHTML = `<p class="error-text">${U.esc(e.message)}</p>`; }
          pix.hidden = false;
        };
        forma.addEventListener('change', upd);
        val.addEventListener('input', upd);
      },
      validate(el) {
        const v = U.num(el.querySelector('[name=valor]').value);
        if (v <= 0) return 'Informe o valor recebido.';
        if (v > saldo + 0.004) return `Valor maior que o saldo devedor (${U.money(saldo)}).`;
        return '';
      }
    });
    if (!r) return;
    const valor = U.r2(U.num(r.data.valor));
    const forma = r.data.forma;
    UI.loading('Registrando pagamento...');
    try {
      let comprovante = '';
      if (r.data.arquivo) {
        UI.loading('Enviando comprovante ao Drive...');
        const ext = (r.data.arquivo.name.split('.').pop() || 'bin').toLowerCase();
        const up = await GoogleApi.uploadFile(r.data.arquivo, `comprovante-${U.slug(c.nome)}-${U.today()}-${Date.now()}.${ext}`, Db.folderId, 'comprovante');
        comprovante = up.webViewLink || `https://drive.google.com/file/d/${up.id}/view`;
      }
      const pg = {
        id: U.uid('P'), data: U.localIso(), clienteId: c.id, tipo: 'PAGAMENTO', valor,
        taxa: PaymentService.fee(forma, valor), vendaId: '', vencimento: '', forma, comprovante,
        obs: r.data.obs.trim() + (U.r2(saldo - valor) <= 0 ? ' [QUITAÇÃO]' : '')
      };
      await Db.append('Caderneta', [pg]);
      UI.loading(false);
      this.render(this.view);
      await this.posPagamento(pg, c);
    } catch (e) {
      UI.loading(false);
      UI.toast('Erro ao registrar: ' + e.message, 'err');
    }
  },

  async posPagamento(pg, c) {
    const saldo = this.saldo(c.id);
    this.imprimirRecibo(pg, c);
    await UI.modal({
      title: saldo <= 0 ? 'Conta quitada ✔' : 'Pagamento registrado ✔',
      body: `<p>Recebido: <b>${U.money(pg.valor)}</b> (${PaymentService.LABELS[pg.forma]})</p><p>Saldo restante: <b>${U.money(saldo)}</b></p>${pg.comprovante ? `<p><a href="${U.esc(pg.comprovante)}" target="_blank" rel="noopener">Ver comprovante no Drive</a></p>` : ''}`,
      actions: [
        { label: 'Fechar', value: null, cls: 'primary' },
        { label: '🧾 Imprimir recibo', value: 'print', keepOpen: true },
        { label: '📲 Enviar recibo', value: 'wa', keepOpen: true }
      ],
      onAction: (v) => {
        if (v === 'print') this.imprimirRecibo(pg, c);
        if (v === 'wa') {
          const e = App.empresa();
          const txt = `*${e.nome}*\nRecibo de pagamento — caderneta\n\nCliente: ${c.nome}\nData: ${U.fmtDateTime(pg.data)}\nValor recebido: *${U.money(pg.valor)}* (${PaymentService.LABELS[pg.forma]})\nSaldo restante: *${U.money(saldo)}*${saldo <= 0 ? '\n\n✅ Conta QUITADA. Obrigado!' : ''}`;
          window.open(U.waLink(c.telefone, txt), '_blank', 'noopener');
        }
      }
    });
  },

  imprimirRecibo(pg, c) {
    const saldo = this.saldo(c.id);
    let html = Printer.header();
    html += `<div class="c-center c-bold">RECIBO DE PAGAMENTO</div>`;
    html += Printer.row('Data', U.fmtDateTime(pg.data));
    html += Printer.row('Cliente', U.esc(c.nome));
    html += '<div class="c-sep"></div>';
    html += `<div class="c-row c-total"><span>VALOR</span><span>${U.money(pg.valor)}</span></div>`;
    html += Printer.row('Forma', PaymentService.LABELS[pg.forma]);
    html += Printer.row('Saldo restante', U.money(saldo));
    if (saldo <= 0) html += `<div class="c-center c-bold">*** CONTA QUITADA ***</div>`;
    html += `<div class="c-sep"></div><div class="c-small">Recebemos de ${U.esc(c.nome)} a importância de ${U.money(pg.valor)} referente a compras na caderneta.</div>`;
    html += '<div class="c-sign">_____________________________<br>' + U.esc(App.empresa().nome) + '</div>';
    Printer.print(html);
  },

  async extrato(c) {
    const ls = this.lancamentos(c.id);
    let s = 0;
    const rows = ls.map((l) => {
      s += l.tipo === 'DEBITO' ? U.num(l.valor) : -U.num(l.valor);
      return `<tr>
        <td>${U.fmtDateTime(l.data)}</td>
        <td>${l.tipo === 'DEBITO' ? 'Compra' : 'Pagamento (' + U.esc(PaymentService.LABELS[l.forma] || l.forma) + ')'}</td>
        <td class="r ${l.tipo === 'DEBITO' ? 'neg' : 'pos'}">${l.tipo === 'DEBITO' ? '' : '-'}${U.money(l.valor)}</td>
        <td>${l.vencimento ? U.fmtDate(l.vencimento) : ''}</td>
        <td class="r">${U.money(s)}</td>
        <td>${l.comprovante ? `<a href="${U.esc(l.comprovante)}" target="_blank" rel="noopener">📎</a>` : ''}</td></tr>`;
    }).join('');
    const abertos = this.abertos(c.id);
    await UI.modal({
      title: `Extrato — ${c.nome}`,
      wide: true,
      body: `
        <p>Saldo devedor: <b>${U.money(this.saldo(c.id))}</b> · Limite: ${U.money(c.limite)} · Prazo: ${U.num(c.prazoDias)} dias</p>
        <div class="table-wrap"><table class="table small">
          <thead><tr><th>Data</th><th>Lançamento</th><th class="r">Valor</th><th>Venc.</th><th class="r">Saldo</th><th></th></tr></thead>
          <tbody>${rows || '<tr><td colspan="6" class="muted">Sem lançamentos.</td></tr>'}</tbody></table></div>
        ${abertos.length ? `<h4>Em aberto</h4><ul class="plain">${abertos.map((d) => `<li>${U.fmtDate(d.vencimento)} — ${U.money(d.aberto)}${String(d.vencimento).slice(0, 10) < U.today() ? ' <span class="badge danger">vencido</span>' : ''}</li>`).join('')}</ul>` : ''}`,
      actions: [
        { label: 'Fechar', value: null },
        { label: '🖨 Imprimir extrato', value: 'print', keepOpen: true },
        { label: '📲 Cobrar', value: 'wa', keepOpen: true }
      ],
      onAction: (v) => {
        if (v === 'print') this.imprimirExtrato(c);
        if (v === 'wa') this.cobrar(c);
      }
    });
  },

  imprimirExtrato(c) {
    let html = Printer.header();
    html += `<div class="c-center c-bold">EXTRATO DA CADERNETA</div>`;
    html += Printer.row('Cliente', U.esc(c.nome));
    html += Printer.row('Emitido em', U.fmtDateTime(U.localIso()));
    html += '<div class="c-sep"></div>';
    this.lancamentos(c.id).forEach((l) => {
      html += Printer.row(`${U.fmtDate(l.data)} ${l.tipo === 'DEBITO' ? 'Compra' : 'Pagto'}`, (l.tipo === 'DEBITO' ? '' : '-') + U.money(l.valor));
    });
    html += '<div class="c-sep"></div>';
    html += `<div class="c-row c-total"><span>SALDO</span><span>${U.money(this.saldo(c.id))}</span></div>`;
    const ab = this.abertos(c.id);
    if (ab.length) html += Printer.row('Próx. vencimento', U.fmtDate(ab[0].vencimento));
    Printer.print(html);
  },

  cobrar(c) {
    if (U.digits(c.telefone).length < 10) return UI.toast('Cadastre o celular do cliente para cobrar.', 'err');
    const e = App.empresa();
    const saldo = this.saldo(c.id);
    const ab = this.abertos(c.id);
    const venc = this.vencidos(c.id);
    let txt = `Olá, ${c.nome.split(' ')[0]}! Aqui é da *${e.nome}*.\n\n`;
    txt += `Seu saldo na caderneta é de *${U.money(saldo)}*.\n`;
    if (venc.length) txt += `Há ${U.money(venc.reduce((s, d) => s + d.aberto, 0))} vencido desde ${U.fmtDate(venc[0].vencimento)}.\n`;
    else if (ab.length) txt += `Próximo vencimento: *${U.fmtDate(ab[0].vencimento)}*.\n`;
    if (e.pixChave) {
      txt += `\nPague via PIX:\nChave: ${e.pixChave}\n`;
      try { txt += `\nPIX Copia e Cola:\n${PaymentService.Pix.fromEmpresa(saldo, 'CAD' + c.id)}\n`; } catch (err) { /* sem chave válida */ }
    }
    txt += `\nObrigado!`;
    window.open(U.waLink(c.telefone, txt), '_blank', 'noopener');
  }
};
