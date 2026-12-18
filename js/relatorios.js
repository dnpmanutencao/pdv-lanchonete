/* =========================================================================
 * relatorios.js — Relatórios por dia/semana/mês/período, filtros por
 * cliente e funcionário, exportação Excel (SheetJS) e PDF (impressão A4):
 * pendentes/maiores saldos, vencidas, sem movimentação, fiados lançados,
 * pagamentos recebidos, por funcionário, caixa, DRE, curva ABC, estoque
 * baixo e despesas. Também a exportação completa dos dados.
 * DRE: Receita Bruta − Taxas = Líquida − CMV = Lucro Bruto − Despesas = Resultado
 * ========================================================================= */
const Relatorios = {
  de: '', ate: '', aba: 'pendentes', clienteId: '', operador: '',
  view: null,
  abas: {
    pendentes: ['wallet', 'Saldos a receber'],
    vencidas: ['alert', 'Contas vencidas'],
    semmov: ['clock', 'Sem movimentação'],
    fiados: ['book', 'Fiados lançados'],
    pagamentos: ['cash', 'Pagamentos recebidos'],
    funcionarios: ['users', 'Por funcionário'],
    caixa: ['card', 'Caixa'],
    dre: ['trend', 'DRE'],
    abc: ['chart', 'Mais vendidos (ABC)'],
    estoque: ['package', 'Estoque baixo'],
    despesas: ['receipt', 'Despesas']
  },
  usaPeriodo: ['fiados', 'pagamentos', 'funcionarios', 'caixa', 'dre', 'abc', 'despesas'],
  usaFiltros: ['fiados', 'pagamentos'],

  inP(d) { const s = String(d || '').slice(0, 10); return s >= this.de && s <= this.ate; },

  render(view) {
    this.view = view;
    if (!this.de) { this.de = U.today().slice(0, 8) + '01'; this.ate = U.today(); }
    const periodo = this.usaPeriodo.includes(this.aba);
    const filtros = this.usaFiltros.includes(this.aba);
    if (!U.estoqueAtivo() && this.aba === 'estoque') this.aba = 'pendentes';
    view.innerHTML = `
      <div class="chips mb">${Object.entries(this.abas).filter(([k]) => U.estoqueAtivo() || k !== 'estoque').map(([k, [ic, l]]) => `<button class="chip ${this.aba === k ? 'active' : ''}" data-aba="${k}">${l}</button>`).join('')}</div>
      ${periodo ? `<div class="card mb"><div class="card-b" style="padding:.8rem 1rem"><div class="row">
        <div class="tabs" style="margin:0">${[['hoje', 'Hoje'], ['semana', '7 dias'], ['mes', 'Mês'], ['mesant', 'Mês anterior']].map(([k, l]) => `<button class="tab" data-p="${k}">${l}</button>`).join('')}</div>
        <input type="date" data-de value="${this.de}" style="width:auto"><span class="muted">até</span><input type="date" data-ate value="${this.ate}" style="width:auto">
        ${filtros ? `<select data-cli style="width:auto;max-width:220px"><option value="">Todos os clientes</option>${Fiados.clientes().map((c) => `<option value="${U.esc(c.id)}" ${this.clienteId === c.id ? 'selected' : ''}>${U.esc(Fiados.nomeExib(c))}</option>`).join('')}</select>
        <select data-op style="width:auto"><option value="">Todos os funcionários</option>${Store.data.Usuarios.map((u) => `<option value="${U.esc(u.email)}" ${this.operador === u.email ? 'selected' : ''}>${U.esc(u.nome || u.email)}</option>`).join('')}</select>` : ''}
      </div></div></div>` : ''}
      <div data-c></div>`;
    U.$$('[data-aba]', view).forEach((b) => b.addEventListener('click', () => { this.aba = b.dataset.aba; this.render(view); }));
    U.$$('[data-p]', view).forEach((b) => b.addEventListener('click', () => {
      const t = U.today();
      if (b.dataset.p === 'hoje') { this.de = t; this.ate = t; }
      if (b.dataset.p === 'semana') { this.de = U.addDays(t, -6); this.ate = t; }
      if (b.dataset.p === 'mes') { this.de = t.slice(0, 8) + '01'; this.ate = t; }
      if (b.dataset.p === 'mesant') { const d = new Date(t.slice(0, 7) + '-01T12:00:00'); d.setDate(0); const f = U.localIso(d).slice(0, 10); this.de = f.slice(0, 8) + '01'; this.ate = f; }
      this.render(view);
    }));
    const de = U.$('[data-de]', view), ate = U.$('[data-ate]', view), cli = U.$('[data-cli]', view), op = U.$('[data-op]', view);
    if (de) de.addEventListener('change', () => { this.de = de.value || this.de; this.render(view); });
    if (ate) ate.addEventListener('change', () => { this.ate = ate.value || this.ate; this.render(view); });
    if (cli) cli.addEventListener('change', () => { this.clienteId = cli.value; this.render(view); });
    if (op) op.addEventListener('change', () => { this.operador = op.value; this.render(view); });
    U.$('#page-sub').textContent = periodo ? `${U.fmtDate(this.de)} a ${U.fmtDate(this.ate)}` : 'Posição atual';
    const c = U.$('[data-c]', view);
    if (periodo && this.de > this.ate) { c.innerHTML = `<div class="alert alert-danger">${UI.icon('alert')}<span>A data inicial é maior que a final.</span></div>`; return; }
    const rep = this['r_' + this.aba]();
    this.draw(c, rep);
  },

  /* ---------- motor de tabela + exportação ---------- */
  fmt(v, f) {
    if (f === 'money') return U.money(v);
    if (f === 'date') return U.fmtDate(v);
    if (f === 'dt') return U.fmtDateTime(v);
    if (f === 'qty') return U.qty(v);
    if (f === 'pct') return U.pct(v);
    return U.esc(v ?? '');
  },
  raw(v, f) { return ['money', 'qty', 'pct'].includes(f) ? U.round(v, 4) : (f === 'date' || f === 'dt' ? U.fmtDateTime(v) : (v ?? '')); },

  draw(el, rep) {
    const cols = rep.cols || [];
    el.innerHTML = `
      ${rep.kpis ? `<div class="kpis">${rep.kpis.map(([ic, l, v, sub, cor]) => Painel.kpi(ic, l, v, sub || '', cor || '')).join('')}</div>` : ''}
      ${rep.before || ''}
      <div class="card"><div class="card-h"><h3>${UI.icon(this.abas[this.aba][0])} ${U.esc(rep.title)}</h3>
        <div class="row"><button class="btn btn-sm" data-xls>${UI.icon('download', 'sm')}Excel</button><button class="btn btn-sm" data-pdf>${UI.icon('printer', 'sm')}PDF</button></div></div>
        <div class="card-b flush">${rep.html || (rep.rows.length ? `<div class="table-wrap"><table class="table ${rep.cls || ''}">
          <thead><tr>${cols.map((c) => `<th class="${c.r ? 'r' : ''} ${c.hs ? 'hide-sm' : ''}">${c.h}</th>`).join('')}</tr></thead>
          <tbody>${rep.rows.map((row) => `<tr class="${row._cls || ''}" ${row._cli ? `data-cli="${U.esc(row._cli)}" style="cursor:pointer"` : ''}>${cols.map((c) => `<td class="${c.r ? 'r' : ''} ${c.hs ? 'hide-sm' : ''} ${c.cls || ''}">${c.html ? c.html(row) : this.fmt(row[c.k], c.f)}</td>`).join('')}</tr>`).join('')}</tbody>
          ${rep.foot ? `<tfoot><tr>${cols.map((c) => `<td class="${c.r ? 'r' : ''} ${c.hs ? 'hide-sm' : ''}">${rep.foot[c.k] !== undefined ? this.fmt(rep.foot[c.k], c.f) : ''}</td>`).join('')}</tr></tfoot>` : ''}
        </table></div>` : UI.empty('file', 'Nada para mostrar', rep.vazio || 'Ajuste o período ou os filtros.'))}</div>
        ${rep.nota ? `<div class="card-b"><p class="xs muted" style="margin:0">${rep.nota}</p></div>` : ''}
      </div>
      ${rep.after || ''}`;
    U.$$('[data-cli]', el).forEach((r) => r.addEventListener('click', () => Fiados.abrir(r.dataset.cli)));
    const rows = () => [cols.map((c) => c.h)].concat(rep.rows.map((r) => cols.map((c) => (c.x ? c.x(r) : this.raw(r[c.k], c.f))))).concat(rep.foot ? [cols.map((c) => (rep.foot[c.k] !== undefined ? this.raw(rep.foot[c.k], c.f) : ''))] : []);
    U.$('[data-xls]', el).addEventListener('click', () => this.xlsx(`${this.aba}_${U.today()}`, { [rep.title.slice(0, 30)]: rep.xrows ? rep.xrows() : rows() }));
    U.$('[data-pdf]', el).addEventListener('click', () => {
      const html = rep.pdf ? rep.pdf() : `<table><thead><tr>${cols.map((c) => `<th class="${c.r ? 'r' : ''}">${c.h}</th>`).join('')}</tr></thead><tbody>${rep.rows.map((r) => `<tr>${cols.map((c) => `<td class="${c.r ? 'r' : ''}">${c.x ? U.esc(c.x(r)) : this.fmt(r[c.k], c.f)}</td>`).join('')}</tr>`).join('')}</tbody>${rep.foot ? `<tfoot><tr class="tot">${cols.map((c) => `<td class="${c.r ? 'r' : ''}">${rep.foot[c.k] !== undefined ? this.fmt(rep.foot[c.k], c.f) : ''}</td>`).join('')}</tr></tfoot>` : ''}</table>`;
      Printer.a4Pdf(rep.title, html, this.usaPeriodo.includes(this.aba) ? `Período: ${U.fmtDate(this.de)} a ${U.fmtDate(this.ate)}${this.filtroTxt()}` : `Posição em ${U.fmtDateTime(U.localIso())}`, `${rep.title}-${U.today()}`);
    });
    if (rep.bind) rep.bind(el);
  },

  filtroTxt() {
    const c = this.clienteId && Fiados.cliente(this.clienteId);
    return (this.usaFiltros.includes(this.aba) && c ? ` · Cliente: ${c.nome}` : '') + (this.usaFiltros.includes(this.aba) && this.operador ? ` · Funcionário: ${Store.usuarioNome(this.operador)}` : '');
  },

  /* ---------- relatórios de fiado ---------- */
  r_pendentes() {
    const rs = Fiados.resumos().filter((r) => Math.abs(r.saldo) > 0.004).sort((a, b) => b.saldo - a.saldo);
    const tot = rs.reduce((s, r) => s + r.saldo, 0);
    const row = (r) => ({ _cli: r.cliente.id, nome: Fiados.nomeExib(r.cliente), tel: U.fmtPhone(r.cliente.telefone), consumido: r.consumido, pago: r.pago, saldo: r.saldo, limite: r.limite === null ? '' : r.limite, vencido: r.vencido, dias: r.diasAberto, ult: r.ultimoPagamento, sit: r });
    return {
      title: 'Saldos a receber (maiores primeiro)',
      kpis: [['wallet', 'Total a receber', U.money(rs.filter((r) => r.saldo > 0).reduce((s, r) => s + r.saldo, 0)), `${rs.filter((r) => r.saldo > 0).length} clientes`], ['alert', 'Vencido', U.money(rs.reduce((s, r) => s + r.vencido, 0)), '', 'red'], ['trend', 'Maior saldo', rs[0] ? U.money(rs[0].saldo) : '—', rs[0] ? rs[0].cliente.nome : '', 'amber']],
      cols: [{ h: 'Cliente', k: 'nome', cls: 'b' }, { h: 'Telefone', k: 'tel', hs: 1 }, { h: 'Consumido', k: 'consumido', f: 'money', r: 1, hs: 1 }, { h: 'Pago', k: 'pago', f: 'money', r: 1, hs: 1 }, { h: 'Saldo', k: 'saldo', f: 'money', r: 1, cls: 'b' }, { h: 'Limite', k: 'limite', f: 'money', r: 1, hs: 1, x: (r) => r.limite === '' ? 'sem limite' : U.r2(r.limite), html: (r) => r.limite === '' ? '<span class="muted">—</span>' : U.money(r.limite) }, { h: 'Vencido', k: 'vencido', f: 'money', r: 1 }, { h: 'Dias em aberto', k: 'dias', r: 1, hs: 1 }, { h: 'Último pagamento', k: 'ult', f: 'date', hs: 1 }, { h: 'Situação', k: 'sit', html: (r) => Fiados.badgeSituacao(r.sit), x: (r) => r.sit.situacao }],
      rows: rs.map(row), foot: { nome: 'Total', saldo: tot, vencido: rs.reduce((s, r) => s + r.vencido, 0) }, vazio: 'Nenhum cliente com saldo.'
    };
  },

  r_vencidas() {
    const rs = Fiados.resumos().filter((r) => r.vencido > 0).sort((a, b) => b.diasVencido - a.diasVencido);
    return {
      title: 'Contas vencidas',
      cols: [{ h: 'Cliente', k: 'nome', cls: 'b' }, { h: 'Telefone', k: 'tel' }, { h: 'Vencido', k: 'vencido', f: 'money', r: 1, cls: 'neg b' }, { h: 'Vencido desde', k: 'desde', f: 'date' }, { h: 'Dias de atraso', k: 'dias', r: 1 }, { h: 'Saldo total', k: 'saldo', f: 'money', r: 1 },
        { h: '', k: 'wa', html: (r) => U.digits(r.c.telefone).length >= 10 ? `<button class="btn btn-sm" data-wa="${U.esc(r.c.id)}">${UI.icon('whatsapp', 'sm')}Cobrar</button>` : '', x: () => '' }],
      rows: rs.map((r) => ({ _cli: r.cliente.id, c: r.cliente, nome: Fiados.nomeExib(r.cliente), tel: U.fmtPhone(r.cliente.telefone), vencido: r.vencido, desde: r.vencidoDesde, dias: r.diasVencido, saldo: r.saldo })),
      foot: { nome: 'Total', vencido: rs.reduce((s, r) => s + r.vencido, 0), saldo: rs.reduce((s, r) => s + r.saldo, 0) },
      vazio: 'Nenhuma conta vencida. 👍',
      bind: (el) => U.$$('[data-wa]', el).forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); Fiados.cobrar(Fiados.cliente(b.dataset.wa)); }))
    };
  },

  r_semmov() {
    const dias = U.num(Store.config.diasSemMovimento) || 30;
    const rs = Fiados.resumos().filter((r) => U.isTrue(r.cliente.ativo) && U.daysBetween(String(r.ultimoMov).slice(0, 10) || U.today(), U.today()) >= dias)
      .sort((a, b) => String(a.ultimoMov).localeCompare(String(b.ultimoMov)));
    return {
      title: `Clientes sem movimentação há ${dias} dias ou mais`,
      cols: [{ h: 'Cliente', k: 'nome', cls: 'b' }, { h: 'Telefone', k: 'tel' }, { h: 'Último movimento', k: 'ult', f: 'date' }, { h: 'Dias', k: 'dias', r: 1 }, { h: 'Saldo', k: 'saldo', f: 'money', r: 1 }],
      rows: rs.map((r) => ({ _cli: r.cliente.id, nome: Fiados.nomeExib(r.cliente), tel: U.fmtPhone(r.cliente.telefone), ult: r.ultimoMov, dias: U.daysBetween(String(r.ultimoMov).slice(0, 10), U.today()), saldo: r.saldo })),
      nota: 'O prazo é configurável em Configurações › Regras do fiado.'
    };
  },

  r_fiados() {
    const vs = Store.data.Vendas.filter((v) => v.forma === 'fiado' && this.inP(v.data) && (!this.clienteId || v.clienteId === this.clienteId) && (!this.operador || v.operador === this.operador))
      .sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const ativos = vs.filter((v) => v.status !== 'CANCELADA');
    return {
      title: 'Vendas fiadas no período',
      kpis: [['book', 'Total lançado', U.money(ativos.reduce((s, v) => s + U.num(v.total), 0)), `${ativos.length} lançamento(s)`], ['undo', 'Cancelados', String(vs.length - ativos.length), U.money(vs.filter((v) => v.status === 'CANCELADA').reduce((s, v) => s + U.num(v.total), 0)), 'red']],
      cols: [{ h: 'Data', k: 'data', f: 'dt' }, { h: 'Cliente', k: 'cli', cls: 'b' }, { h: 'Itens', k: 'itens', hs: 1, cls: 'wrap' }, { h: 'Total', k: 'total', f: 'money', r: 1 }, { h: 'Vencimento', k: 'venc', f: 'date', hs: 1 }, { h: 'Lançado por', k: 'op' }, { h: 'Situação', k: 'st', html: (r) => r.st === 'CANCELADA' ? UI.badge('cancelada', 'danger') : UI.badge('ativa', 'success') }],
      rows: vs.map((v) => ({ _cli: v.clienteId, _cls: v.status === 'CANCELADA' ? 'dim' : '', data: v.data, cli: Fiados.nomeExib(Fiados.cliente(v.clienteId)), itens: Fiados.itens(v.id).map((i) => `${U.qty(i.quantidade)}× ${i.nome}`).join(', '), total: U.num(v.total), venc: v.vencimento, op: Store.usuarioNome(v.operador), st: v.status })),
      foot: { data: 'Total (ativos)', total: ativos.reduce((s, v) => s + U.num(v.total), 0) }
    };
  },

  r_pagamentos() {
    const ps = Store.data.Pagamentos.filter((p) => this.inP(p.data) && (!this.clienteId || p.clienteId === this.clienteId) && (!this.operador || p.operador === this.operador))
      .sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const at = ps.filter((p) => p.status !== 'ESTORNADO');
    const porForma = {};
    at.forEach((p) => { porForma[p.forma] = (porForma[p.forma] || 0) + U.num(p.valor); });
    return {
      title: 'Pagamentos recebidos no período',
      kpis: [['cash', 'Recebido', U.money(at.reduce((s, p) => s + U.num(p.valor), 0)), `${at.length} pagamento(s)`, 'green'], ...Object.entries(porForma).map(([f, v]) => ['wallet', Store.forma(f).nome, U.money(v), ''])],
      cols: [{ h: 'Data', k: 'data', f: 'dt' }, { h: 'Cliente', k: 'cli', cls: 'b' }, { h: 'Forma', k: 'forma' }, { h: 'Valor', k: 'valor', f: 'money', r: 1 }, { h: 'Recebido por', k: 'op' }, { h: 'Obs.', k: 'obs', hs: 1, cls: 'wrap' }, { h: 'Situação', k: 'st', html: (r) => r.st === 'ESTORNADO' ? UI.badge('estornado', 'danger') : UI.badge('ok', 'success') }],
      rows: ps.map((p) => ({ _cli: p.clienteId, _cls: p.status === 'ESTORNADO' ? 'dim' : '', data: p.data, cli: Fiados.nomeExib(Fiados.cliente(p.clienteId)), forma: Store.forma(p.forma).nome, valor: U.num(p.valor), op: Store.usuarioNome(p.operador), obs: p.obs, st: p.status })),
      foot: { data: 'Total (válidos)', valor: at.reduce((s, p) => s + U.num(p.valor), 0) }
    };
  },

  r_funcionarios() {
    const m = {};
    const g = (e) => (m[e] = m[e] || { op: Store.usuarioNome(e), fq: 0, fv: 0, vq: 0, vv: 0, pq: 0, pv: 0, canc: 0 });
    Store.data.Vendas.filter((v) => this.inP(v.data)).forEach((v) => {
      const x = g(v.operador);
      if (v.status === 'CANCELADA') { x.canc++; return; }
      if (v.forma === 'fiado') { x.fq++; x.fv += U.num(v.total); } else { x.vq++; x.vv += U.num(v.total); }
    });
    Store.data.Pagamentos.filter((p) => this.inP(p.data) && p.status !== 'ESTORNADO').forEach((p) => { const x = g(p.operador); x.pq++; x.pv += U.num(p.valor); });
    const rows = Object.values(m).sort((a, b) => (b.fv + b.vv + b.pv) - (a.fv + a.vv + a.pv));
    return {
      title: 'Lançamentos e recebimentos por funcionário',
      cols: [{ h: 'Funcionário', k: 'op', cls: 'b' }, { h: 'Fiados', k: 'fq', r: 1 }, { h: 'Valor fiado', k: 'fv', f: 'money', r: 1 }, { h: 'Vendas à vista', k: 'vq', r: 1 }, { h: 'Valor à vista', k: 'vv', f: 'money', r: 1 }, { h: 'Pagamentos', k: 'pq', r: 1 }, { h: 'Valor recebido', k: 'pv', f: 'money', r: 1 }, { h: 'Cancelados', k: 'canc', r: 1 }],
      rows,
      foot: { op: 'Total', fq: rows.reduce((s, r) => s + r.fq, 0), fv: rows.reduce((s, r) => s + r.fv, 0), vq: rows.reduce((s, r) => s + r.vq, 0), vv: rows.reduce((s, r) => s + r.vv, 0), pq: rows.reduce((s, r) => s + r.pq, 0), pv: rows.reduce((s, r) => s + r.pv, 0), canc: rows.reduce((s, r) => s + r.canc, 0) }
    };
  },

  /* ---------- gestão ---------- */
  vendasP() { return Store.data.Vendas.filter((v) => v.status !== 'CANCELADA' && this.inP(v.data)); },
  despesasP() { return Store.data.Despesas.filter((d) => d.status !== 'CANCELADA' && this.inP(d.data)); },

  r_caixa() {
    const f = {};
    const g = (k) => (f[k] = f[k] || { forma: Store.forma(k).nome, qtd: 0, vendas: 0, receb: 0, taxa: 0, desp: 0 });
    this.vendasP().filter((v) => v.forma !== 'fiado').forEach((v) => { const x = g(v.forma); x.qtd++; x.vendas += U.num(v.total); x.taxa += U.num(v.taxa); });
    Store.data.Pagamentos.filter((p) => p.status !== 'ESTORNADO' && this.inP(p.data)).forEach((p) => { const x = g(p.forma); x.receb += U.num(p.valor); x.taxa += U.num(p.taxa); });
    this.despesasP().forEach((d) => { g(d.forma || 'dinheiro').desp += U.num(d.valor); });
    const rows = Object.values(f).map((x) => ({ ...x, entradas: x.vendas + x.receb, saldo: x.vendas + x.receb - x.taxa - x.desp }));
    const fiado = this.vendasP().filter((v) => v.forma === 'fiado').reduce((s, v) => s + U.num(v.total), 0);
    const din = f.dinheiro || { vendas: 0, receb: 0, desp: 0 };
    const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
    return {
      title: 'Caixa por forma de pagamento',
      kpis: [['cash', 'Entradas', U.money(sum('entradas')), '', 'green'], ['wallet', 'Dinheiro na gaveta*', U.money(din.vendas + din.receb - din.desp), 'sem fundo de troco'], ['book', 'Vendido no fiado', U.money(fiado), 'entra no caixa quando for pago', 'amber'], ['card', 'Taxas', U.money(sum('taxa')), '', 'red']],
      cols: [{ h: 'Forma', k: 'forma', cls: 'b' }, { h: 'Vendas', k: 'qtd', r: 1 }, { h: 'Vendas à vista', k: 'vendas', f: 'money', r: 1 }, { h: 'Receb. de fiado', k: 'receb', f: 'money', r: 1 }, { h: 'Entradas', k: 'entradas', f: 'money', r: 1 }, { h: 'Taxas', k: 'taxa', f: 'money', r: 1 }, { h: 'Despesas pagas', k: 'desp', f: 'money', r: 1 }, { h: 'Saldo', k: 'saldo', f: 'money', r: 1, cls: 'b' }],
      rows, foot: { forma: 'Total', qtd: sum('qtd'), vendas: sum('vendas'), receb: sum('receb'), entradas: sum('entradas'), taxa: sum('taxa'), desp: sum('desp'), saldo: sum('saldo') },
      nota: '* Dinheiro na gaveta = vendas em dinheiro + recebimentos de fiado em dinheiro − despesas pagas em dinheiro.'
    };
  },

  calcDre() {
    const vs = this.vendasP();
    const rb = U.r2(vs.reduce((s, v) => s + U.num(v.total), 0));
    const tx = U.r2(vs.reduce((s, v) => s + U.num(v.taxa), 0) + Store.data.Pagamentos.filter((p) => p.status !== 'ESTORNADO' && this.inP(p.data)).reduce((s, p) => s + U.num(p.taxa), 0));
    const rl = U.r2(rb - tx);
    const cmv = U.r2(vs.reduce((s, v) => s + U.num(v.cmv), 0));
    const lb = U.r2(rl - cmv);
    const dp = U.r2(this.despesasP().reduce((s, d) => s + U.num(d.valor), 0));
    return { rb, tx, rl, cmv, lb, dp, res: U.r2(lb - dp), qtd: vs.length, desc: U.r2(vs.reduce((s, v) => s + U.num(v.desconto), 0)) };
  },

  r_dre() {
    const d = this.calcDre();
    const p = (v) => (d.rb ? U.pct(v / d.rb * 100) : '—');
    const linhas = [['Receita Bruta de Vendas', d.rb, 'b'], ['(−) Taxas de pagamento', -d.tx, 'neg'], ['(=) Receita Líquida', d.rl, 'sub'], ['(−) CMV — custo da mercadoria vendida', -d.cmv, 'neg'], ['(=) Lucro Bruto', d.lb, 'sub'], ['(−) Despesas operacionais', -d.dp, 'neg'], ['(=) Resultado Líquido', d.res, 'total']];
    return {
      title: 'DRE — Demonstração do Resultado',
      kpis: [['cart', 'Vendas', String(d.qtd), `ticket médio ${U.money(d.qtd ? d.rb / d.qtd : 0)}`], ['trend', 'Margem bruta', p(d.lb), ''], ['wallet', 'Resultado', U.money(d.res), p(d.res), d.res < 0 ? 'red' : 'green']],
      cls: 'dre',
      cols: [{ h: 'Conta', k: 'c' }, { h: 'Valor', k: 'v', f: 'money', r: 1 }, { h: '% da receita', k: 'p', r: 1 }],
      rows: linhas.map(([c, v, cls]) => ({ c, v, p: p(Math.abs(v)), _cls: cls === 'neg' ? '' : cls })),
      nota: `Inclui vendas à vista e no fiado (regime de competência, na data da venda). Descontos concedidos no período: ${U.money(d.desc)}. Taxas de recebimento de fiado entram na data do pagamento.`
    };
  },

  r_abc() {
    const ids = new Set(this.vendasP().map((v) => v.id));
    const m = {};
    Store.data.Itens.filter((i) => ids.has(i.vendaId)).forEach((i) => {
      const k = i.produtoId || 'avulso:' + i.nome;
      m[k] = m[k] || { nome: i.nome + (i.produtoId ? '' : ' (avulso)'), un: i.unidade, qtd: 0, rec: 0, cmv: 0 };
      m[k].qtd += U.num(i.quantidade); m[k].rec += U.num(i.total); m[k].cmv += U.num(i.cmv);
    });
    const l = Object.values(m).sort((a, b) => b.rec - a.rec);
    const tot = l.reduce((s, x) => s + x.rec, 0);
    let acc = 0;
    l.forEach((x) => { const antes = tot ? acc / tot * 100 : 0; acc += x.rec; x.part = tot ? x.rec / tot * 100 : 0; x.acum = tot ? acc / tot * 100 : 0; x.cl = antes < 80 ? 'A' : antes < 95 ? 'B' : 'C'; x.mg = x.rec - x.cmv; });
    return {
      title: 'Curva ABC por faturamento',
      cols: [{ h: 'Classe', k: 'cl', html: (r) => UI.badge(r.cl, { A: 'success', B: 'warning', C: '' }[r.cl]) }, { h: 'Produto', k: 'nome', cls: 'b' }, { h: 'Qtd', k: 'qtd', f: 'qty', r: 1 }, { h: 'Receita', k: 'rec', f: 'money', r: 1 }, { h: 'Part.', k: 'part', f: 'pct', r: 1 }, { h: 'Acum.', k: 'acum', f: 'pct', r: 1, hs: 1 }].concat(U.estoqueAtivo() ? [{ h: 'CMV', k: 'cmv', f: 'money', r: 1, hs: 1 }, { h: 'Margem', k: 'mg', f: 'money', r: 1 }] : []),
      rows: l, foot: { nome: 'Total', rec: tot, cmv: l.reduce((s, x) => s + x.cmv, 0), mg: l.reduce((s, x) => s + x.mg, 0) },
      nota: 'A = itens que somam os primeiros 80% do faturamento; B = até 95%; C = restante.'
    };
  },

  r_estoque() {
    const p = Store.data.Produtos.filter((x) => x.tipo === 'revenda' && U.isTrue(x.ativo) && U.num(x.estoque) <= U.num(x.estoqueMin)).map((x) => ({ nome: x.nome, tipo: 'Produto', est: U.num(x.estoque), min: U.num(x.estoqueMin), un: x.unidade }));
    const i = Store.data.Insumos.filter((x) => U.num(x.estoque) <= U.num(x.estoqueMin)).map((x) => ({ nome: x.nome, tipo: 'Insumo', est: U.num(x.estoque), min: U.num(x.estoqueMin), un: x.unidade }));
    return {
      title: 'Itens com estoque baixo',
      cols: [{ h: 'Item', k: 'nome', cls: 'b' }, { h: 'Tipo', k: 'tipo' }, { h: 'Estoque', k: 'est', f: 'qty', r: 1, cls: 'neg' }, { h: 'Mínimo', k: 'min', f: 'qty', r: 1 }, { h: 'Repor (mín.)', k: 'rep', f: 'qty', r: 1 }, { h: 'Unid.', k: 'un' }],
      rows: p.concat(i).map((x) => ({ ...x, rep: Math.max(0, x.min - x.est) })), vazio: 'Nenhum item abaixo do mínimo. 👍'
    };
  },

  r_despesas() {
    const ds = Store.data.Despesas.filter((d) => this.inP(d.data)).sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const at = ds.filter((d) => d.status !== 'CANCELADA');
    const cats = window.APP_CONFIG.EXPENSE_CATEGORIES;
    return {
      title: 'Despesas do período',
      kpis: [['receipt', 'Total de despesas', U.money(at.reduce((s, d) => s + U.num(d.valor), 0)), `${at.length} lançamento(s)`, 'red']],
      before: `<form class="card mb" data-form><div class="card-h"><h3>${UI.icon('plus')} Lançar despesa</h3></div><div class="card-b">
        <div class="grid3">${UI.field('Data', 'data', U.today(), 'type="date" required')}${UI.field('Descrição', 'descricao', '', 'required maxlength="120"')}${UI.select('Categoria', 'categoria', cats.map((c) => [c, c]), 'Outros')}</div>
        <div class="grid3">${UI.field('Valor (R$)', 'valor', '', 'type="number" step="0.01" min="0.01" required inputmode="decimal"')}${UI.select('Pago com', 'forma', Store.formas().map((f) => [f.id, f.nome]), 'dinheiro')}<div class="field"><span>&nbsp;</span><button class="btn btn-primary" type="submit">${UI.icon('check')}Lançar</button></div></div>
      </div></form>`,
      cols: [{ h: 'Data', k: 'data', f: 'date' }, { h: 'Descrição', k: 'descricao', cls: 'b wrap' }, { h: 'Categoria', k: 'categoria' }, { h: 'Forma', k: 'forma', html: (r) => U.esc(Store.forma(r.forma).nome), x: (r) => Store.forma(r.forma).nome }, { h: 'Valor', k: 'valor', f: 'money', r: 1 }, { h: 'Lançado por', k: 'operador', html: (r) => U.esc(Store.usuarioNome(r.operador)), x: (r) => Store.usuarioNome(r.operador), hs: 1 },
        { h: '', k: 'id', html: (r) => r.status === 'CANCELADA' ? UI.badge('cancelada', 'danger') : `<button class="btn btn-sm btn-ghost" data-cd="${U.esc(r.id)}">${UI.icon('undo', 'sm')}Cancelar</button>`, x: (r) => r.status }],
      rows: ds.map((d) => ({ ...d, valor: U.num(d.valor), _cls: d.status === 'CANCELADA' ? 'dim' : '' })),
      foot: { descricao: 'Total (válidas)', valor: at.reduce((s, d) => s + U.num(d.valor), 0) },
      bind: (el) => {
        U.$('[data-form]', el).addEventListener('submit', async (e) => {
          e.preventDefault();
          const d = UI.formValues(e.target);
          if (!d.descricao.trim() || U.num(d.valor) <= 0) return UI.toast('Informe descrição e valor.', 'err');
          const j = await Ops.run('registrarDespesa', { despesa: d }, { ok: 'Despesa lançada.' });
          if (j) this.render(this.view);
        });
        U.$$('[data-cd]', el).forEach((b) => b.addEventListener('click', async () => {
          const motivo = await UI.motivo('Cancelar despesa', 'A despesa continua no histórico marcada como cancelada.');
          if (!motivo) return;
          const j = await Ops.run('cancelarDespesa', { id: b.dataset.cd, motivo }, { ok: 'Despesa cancelada.' });
          if (j) this.render(this.view);
        }));
      }
    };
  },

  /* ---------- exportação ---------- */
  loadXlsx() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
      s.onload = () => res();
      s.onerror = () => rej(new Error('Não foi possível carregar o gerador de Excel. Verifique a internet.'));
      document.head.appendChild(s);
    });
  },

  async xlsx(nome, sheets) {
    try {
      UI.loading('Gerando Excel…');
      await this.loadXlsx();
      const wb = XLSX.utils.book_new();
      Object.entries(sheets).forEach(([n, rows]) => {
        const ws = XLSX.utils.aoa_to_sheet(rows);
        ws['!cols'] = (rows[0] || []).map((_, i) => ({ wch: Math.min(48, Math.max(10, ...rows.slice(0, 200).map((r) => String(r[i] ?? '').length + 2))) }));
        XLSX.utils.book_append_sheet(wb, ws, n.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
      });
      XLSX.writeFile(wb, `${U.slug(Fiados.nomeLoja() || 'pdv')}_${nome}.xlsx`);
    } catch (e) { UI.toast(e.message, 'err'); }
    finally { UI.loading(false); }
  },

  exportarTudo() {
    const T = Store.data;
    const tab = (rows, cols) => [cols].concat(rows.map((r) => cols.map((c) => r[c] ?? '')));
    const saldos = [['Cliente', 'Apelido', 'Telefone', 'CPF', 'Limite', 'Prazo (dias)', 'Consumido', 'Pago', 'Saldo', 'Vencido', 'Situação', 'Ativo', 'Bloqueado']]
      .concat(Fiados.resumos().map((r) => [r.cliente.nome, r.cliente.apelido, r.cliente.telefone, r.cliente.cpf, r.limite === null ? '' : r.limite, r.cliente.prazoDias, r.consumido, r.pago, r.saldo, r.vencido, r.situacao, r.cliente.ativo, r.cliente.bloqueado]));
    this.xlsx('exportacao_completa_' + U.today(), {
      'Saldos': saldos,
      'Clientes': tab(T.Clientes, ['id', 'nome', 'apelido', 'telefone', 'cpf', 'obs', 'limite', 'prazoDias', 'bloqueado', 'motivoBloqueio', 'ativo', 'criadoEm', 'criadoPor', 'atualizadoEm', 'atualizadoPor']),
      'Vendas': tab(T.Vendas, ['id', 'data', 'clienteId', 'forma', 'subtotal', 'desconto', 'total', 'taxa', 'liquido', 'cmv', 'recebido', 'troco', 'vencimento', 'transacao', 'obs', 'operador', 'status', 'canceladoEm', 'canceladoPor', 'motivoCancelamento', 'autorizadoPor']),
      'Itens': tab(T.Itens, ['id', 'vendaId', 'data', 'produtoId', 'nome', 'quantidade', 'unidade', 'preco', 'total', 'cmv', 'avulso', 'justificativa']),
      'Pagamentos': tab(T.Pagamentos, ['id', 'data', 'clienteId', 'valor', 'forma', 'taxa', 'obs', 'comprovante', 'operador', 'status', 'estornadoEm', 'estornadoPor', 'motivoEstorno', 'autorizadoPor']),
      'Produtos': tab(T.Produtos, ['id', 'tipo', 'nome', 'categoria', 'unidade', 'preco', 'custo', 'estoque', 'estoqueMin', 'ativo']),
      'Insumos': tab(T.Insumos, ['id', 'nome', 'unidade', 'custo', 'estoque', 'estoqueMin']),
      'Fichas': tab(T.Fichas, ['produtoId', 'insumoId', 'quantidade', 'unidade']),
      'Despesas': tab(T.Despesas, ['id', 'data', 'descricao', 'categoria', 'valor', 'forma', 'operador', 'status', 'canceladoEm', 'canceladoPor', 'motivo']),
      'Usuarios': tab(T.Usuarios, ['email', 'nome', 'perfil', 'ativo', 'ultimoAcesso', 'criadoEm'])
    });
  }
};
