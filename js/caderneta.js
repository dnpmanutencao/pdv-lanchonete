/* =========================================================================
 * caderneta.js — Fiados: clientes (busca, duplicados, limite, bloqueio,
 * LGPD), situação e vencimentos, extrato com histórico imutável,
 * recebimentos (parcial/integral, anti-duplicidade, comprovante),
 * cancelamentos/estornos e comprovantes (cupom, A4, WhatsApp).
 * ========================================================================= */
const Fiados = {
  filtro: '',
  chip: 'todos',
  ordem: 'divida',
  view: null,

  cliente(id) { return Store.data.Clientes.find((c) => String(c.id) === String(id)) || null; },
  clientes() { return Store.data.Clientes.filter((c) => !U.isTrue(c.excluido)).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR')); },
  nomeExib(c) { return c ? (c.apelido ? `${c.nome} (${c.apelido})` : c.nome) : ''; },

  vendasFiado(id) { return Store.data.Vendas.filter((v) => String(v.clienteId) === String(id) && v.forma === 'fiado'); },
  pagamentos(id) { return Store.data.Pagamentos.filter((p) => String(p.clienteId) === String(id)); },
  itens(vendaId) { return Store.data.Itens.filter((i) => String(i.vendaId) === String(vendaId)); },

  saldo(id) {
    const d = this.vendasFiado(id).filter((v) => v.status !== 'CANCELADA').reduce((s, v) => s + U.num(v.total), 0);
    const p = this.pagamentos(id).filter((x) => x.status !== 'ESTORNADO').reduce((s, x) => s + U.num(x.valor), 0);
    return U.r2(d - p);
  },

  /** Débitos em aberto: pagamentos abatem as compras mais antigas primeiro. */
  abertos(id) {
    let pago = this.pagamentos(id).filter((x) => x.status !== 'ESTORNADO').reduce((s, x) => s + U.num(x.valor), 0);
    return this.vendasFiado(id).filter((v) => v.status !== 'CANCELADA')
      .sort((a, b) => String(a.data).localeCompare(String(b.data)))
      .map((v) => { const ab = Math.min(pago, U.num(v.total)); pago = U.r2(pago - ab); return { ...v, aberto: U.r2(U.num(v.total) - ab) }; })
      .filter((v) => v.aberto > 0.004);
  },

  resumo(c) {
    const hoje = U.today();
    const vendas = this.vendasFiado(c.id).filter((v) => v.status !== 'CANCELADA');
    const pags = this.pagamentos(c.id).filter((p) => p.status !== 'ESTORNADO');
    const consumido = U.r2(vendas.reduce((s, v) => s + U.num(v.total), 0));
    const pago = U.r2(pags.reduce((s, p) => s + U.num(p.valor), 0));
    const saldo = U.r2(consumido - pago);
    const limite = String(c.limite ?? '') === '' ? null : U.num(c.limite);
    const ultimaCompra = vendas.map((v) => v.data).sort().pop() || '';
    const ultimoPagamento = pags.map((p) => p.data).sort().pop() || '';
    const ab = this.abertos(c.id);
    const venc = ab.filter((d) => d.vencimento && String(d.vencimento).slice(0, 10) < hoje);
    const vencido = U.r2(venc.reduce((s, d) => s + d.aberto, 0));
    const vencidoDesde = venc.length ? String(venc[0].vencimento).slice(0, 10) : '';
    const futuros = ab.filter((d) => d.vencimento && String(d.vencimento).slice(0, 10) >= hoje).map((d) => String(d.vencimento).slice(0, 10)).sort();
    const desdeAberto = ab.length ? String(ab[0].data).slice(0, 10) : '';
    const base = ultimoPagamento || desdeAberto;
    const usoPct = limite ? (saldo / limite) * 100 : 0;
    const alertaPct = U.num(Store.config.alertaLimitePct) || 80;
    let situacao = 'emdia';
    if (!U.isTrue(c.ativo)) situacao = 'inativo';
    else if (U.isTrue(c.bloqueado)) situacao = 'bloqueado';
    else if (vencido > 0) situacao = 'vencido';
    else if (limite !== null && saldo > limite + 0.004) situacao = 'excedido';
    else if (limite !== null && limite > 0 && usoPct >= alertaPct) situacao = 'alerta';
    else if (saldo > 0.004) situacao = 'devendo';
    else if (saldo < -0.004) situacao = 'credito';
    return {
      cliente: c, saldo, consumido, pago, limite, usoPct, ultimaCompra, ultimoPagamento, vencido, vencidoDesde,
      diasVencido: vencidoDesde ? U.daysBetween(vencidoDesde, hoje) : 0,
      proxVenc: futuros[0] || '', desdeAberto,
      diasAberto: desdeAberto ? U.daysBetween(desdeAberto, hoje) : 0,
      diasSemPagar: saldo > 0.004 && base ? U.daysBetween(String(base).slice(0, 10), hoje) : 0,
      ultimoMov: [ultimaCompra, ultimoPagamento].sort().pop() || String(c.criadoEm || ''),
      situacao
    };
  },
  resumos() { return Store.data.Clientes.filter((c) => !U.isTrue(c.excluido)).map((c) => this.resumo(c)); },
  contarVencidos() { return Store.data.Clientes.length ? this.resumos().filter((r) => r.vencido > 0 && U.isTrue(r.cliente.ativo)).length : 0; },

  badgeSituacao(r) {
    const m = {
      inativo: ['Inativo', ''], bloqueado: ['Bloqueado', 'dark'], vencido: [`Vencido ${r.diasVencido}d`, 'danger'], excedido: ['Limite excedido', 'danger'],
      alerta: [`Limite ${Math.round(r.usoPct)}%`, 'warning'], devendo: ['Em aberto', 'brand'], credito: ['Crédito', 'info'], emdia: ['Em dia', 'success']
    }[r.situacao];
    return UI.badge(m[0], m[1]);
  },

  limiteBar(r) {
    if (r.limite === null) return '<div class="xs muted">Sem limite definido</div>';
    const p = Math.max(0, Math.min(100, r.usoPct));
    const cls = r.usoPct > 100 ? 'over' : r.usoPct >= (U.num(Store.config.alertaLimitePct) || 80) ? 'warn' : '';
    return `<div class="progress ${cls}"><i style="width:${p}%"></i></div><div class="xs muted mt-s">${U.money(Math.max(0, r.saldo))} de ${U.money(r.limite)} · disponível ${U.money(Math.max(0, r.limite - r.saldo))}</div>`;
  },

  /* ------------------------------ Página de clientes ------------------------------ */
  render(view) {
    this.view = view;
    App.setActions(`<button class="btn btn-primary" data-n>${UI.icon('userPlus')}<span class="hide-sm">Novo cliente</span></button>`, (el) => U.$('[data-n]', el).addEventListener('click', () => this.editar(null)));
    const rs = this.resumos();
    const total = rs.reduce((s, r) => s + Math.max(0, r.saldo), 0);
    U.$('#page-sub').textContent = `${rs.length} clientes · ${U.money(total)} a receber`;
    const diasSM = U.num(Store.config.diasSemMovimento) || 30;
    const chips = {
      todos: ['Todos', () => true],
      devendo: ['Com saldo', (r) => r.saldo > 0.004],
      vencidos: ['Vencidos', (r) => r.vencido > 0],
      limite: ['Perto do limite', (r) => r.situacao === 'alerta' || r.situacao === 'excedido'],
      bloqueados: ['Bloqueados', (r) => U.isTrue(r.cliente.bloqueado)],
      antigos: [`Em aberto há +${diasSM}d`, (r) => r.saldo > 0.004 && r.diasAberto > diasSM],
      inativos: ['Inativos', (r) => !U.isTrue(r.cliente.ativo)]
    };
    view.innerHTML = `
      <div class="toolbar">
        <div class="search">${UI.icon('search')}<input type="search" data-q placeholder="Buscar por nome, apelido ou telefone" value="${U.esc(this.filtro)}" autocomplete="off"></div>
        <select data-o style="width:auto"><option value="divida">Maior dívida</option><option value="semPagar">Mais tempo sem pagar</option><option value="nome">Nome</option><option value="recente">Movimento recente</option></select>
      </div>
      <div class="chips mb">${Object.entries(chips).map(([k, [l, f]]) => `<button class="chip ${this.chip === k ? 'active' : ''}" data-chip="${k}">${l} <span class="muted">${rs.filter(f).length}</span></button>`).join('')}</div>
      <div class="card"><div class="card-b flush" data-l></div></div>`;
    const q = U.$('[data-q]', view);
    const o = U.$('[data-o]', view);
    o.value = this.ordem;
    const draw = () => {
      const t = U.norm(this.filtro);
      const td = U.digits(this.filtro);
      let l = rs.filter(chips[this.chip][1]).filter((r) => !t || U.norm(r.cliente.nome).includes(t) || U.norm(r.cliente.apelido).includes(t) || (td.length >= 3 && U.digits(r.cliente.telefone).includes(td)));
      if (this.chip === 'todos' && !t) l = l.filter((r) => U.isTrue(r.cliente.ativo));
      const sorters = { divida: (a, b) => b.saldo - a.saldo, semPagar: (a, b) => b.diasSemPagar - a.diasSemPagar, nome: (a, b) => a.cliente.nome.localeCompare(b.cliente.nome, 'pt-BR'), recente: (a, b) => String(b.ultimoMov).localeCompare(String(a.ultimoMov)) };
      l.sort(sorters[this.ordem]);
      const el = U.$('[data-l]', view);
      el.innerHTML = l.length ? l.map((r) => `
        <div class="list-item" data-id="${U.esc(r.cliente.id)}">${UI.avatar(r.cliente.nome)}
          <div class="li-main"><div class="li-title">${U.esc(r.cliente.nome)}${r.cliente.apelido ? `<span class="muted" style="font-weight:500">“${U.esc(r.cliente.apelido)}”</span>` : ''} ${this.badgeSituacao(r)}</div>
            <div class="li-sub">${U.esc(U.fmtPhone(r.cliente.telefone) || 'sem telefone')} · última compra ${U.relDate(r.ultimaCompra)} · último pagamento ${r.ultimoPagamento ? U.relDate(r.ultimoPagamento) : 'nunca'}</div></div>
          <div class="li-end"><b class="${r.saldo > 0 ? '' : r.saldo < 0 ? 'pos' : 'muted'}">${U.money(r.saldo)}</b><div class="xs muted">${r.limite !== null ? 'limite ' + U.money(r.limite) : 'sem limite'}</div></div>
        </div>`).join('') : UI.empty('users', this.filtro ? 'Nenhum cliente encontrado' : 'Nenhum cliente aqui', this.filtro ? 'Confira a grafia ou cadastre um novo cliente.' : '');
      U.$$('[data-id]', el).forEach((x) => x.addEventListener('click', () => this.abrir(x.dataset.id)));
    };
    q.addEventListener('input', U.debounce(() => { this.filtro = q.value; draw(); }, 120));
    o.addEventListener('change', () => { this.ordem = o.value; draw(); });
    U.$$('[data-chip]', view).forEach((b) => b.addEventListener('click', () => { this.chip = b.dataset.chip; this.render(view); }));
    draw();
  },

  /* ------------------------------ Seleção de cliente ------------------------------ */
  async escolherCliente({ titulo = 'Selecionar cliente', soDevedores = false } = {}) {
    let escolhido = null;
    const r = await UI.modal({
      title: titulo, icon: 'users',
      body: `<div class="search mb">${UI.icon('search')}<input type="search" data-q placeholder="Nome, apelido ou telefone" autocomplete="off"></div>
        <div class="select-list" data-l style="max-height:52vh"></div>`,
      actions: [{ label: 'Novo cliente', value: 'novo', cls: 'btn-ghost', icon: 'userPlus', keepOpen: true }, { label: 'Cancelar', value: null }],
      onOpen: (el, { close }) => {
        const q = el.querySelector('[data-q]');
        const draw = () => {
          const t = U.norm(q.value);
          const td = U.digits(q.value);
          const l = this.resumos().filter((x) => U.isTrue(x.cliente.ativo) && (!soDevedores || x.saldo > 0.004))
            .filter((x) => !t || U.norm(x.cliente.nome).includes(t) || U.norm(x.cliente.apelido).includes(t) || (td.length >= 3 && U.digits(x.cliente.telefone).includes(td)))
            .sort((a, b) => (t ? a.cliente.nome.localeCompare(b.cliente.nome, 'pt-BR') : String(b.ultimoMov).localeCompare(String(a.ultimoMov))))
            .slice(0, 60);
          el.querySelector('[data-l]').innerHTML = l.length ? l.map((x) => `<div class="list-item" data-id="${U.esc(x.cliente.id)}">${UI.avatar(x.cliente.nome)}
            <div class="li-main"><div class="li-title">${U.esc(this.nomeExib(x.cliente))} ${x.situacao !== 'emdia' && x.situacao !== 'devendo' ? this.badgeSituacao(x) : ''}</div><div class="li-sub">${U.esc(U.fmtPhone(x.cliente.telefone) || 'sem telefone')}</div></div>
            <div class="li-end"><b>${U.money(x.saldo)}</b>${x.limite !== null ? `<div class="xs muted">disp. ${U.money(Math.max(0, x.limite - x.saldo))}</div>` : ''}</div></div>`).join('')
            : UI.empty('search', 'Nenhum cliente encontrado', soDevedores ? 'Só aparecem clientes com saldo devedor.' : 'Cadastre um novo cliente.');
          U.$$('[data-id]', el).forEach((it) => it.addEventListener('click', () => { escolhido = it.dataset.id; close({ value: 'ok' }); }));
        };
        q.addEventListener('input', U.debounce(draw, 100));
        draw();
        setTimeout(() => q.focus(), 60);
      },
      onAction: async (v, el, { close }) => {
        if (v === 'novo') { close(null); escolhido = await this.editar(null, el.querySelector('[data-q]').value); if (escolhido) escolhido = escolhido.id; }
      }
    });
    void r;
    return escolhido;
  },

  /* ------------------------------ Cadastro ------------------------------ */
  async editar(c, nomeInicial = '') {
    const admin = Store.isAdmin();
    const novo = !c;
    const cfg = Store.config;
    const v = c || { nome: nomeInicial, apelido: '', telefone: '', cpf: '', obs: '', limite: cfg.limitePadrao, prazoDias: cfg.prazoPadrao, ativo: 'true' };
    const r = await UI.modal({
      title: novo ? 'Novo cliente' : 'Editar cliente', icon: 'user',
      body: `
        ${UI.field('Nome completo', 'nome', v.nome, 'required maxlength="100" autocomplete="off"')}
        <div class="grid2">${UI.field('Apelido / como é conhecido', 'apelido', v.apelido, 'maxlength="60" autocomplete="off"')}${UI.field('Telefone / WhatsApp', 'telefone', U.fmtPhone(v.telefone), 'type="tel" inputmode="tel" maxlength="20" autocomplete="off"', 'Com DDD')}</div>
        ${UI.field('CPF (opcional)', 'cpf', U.fmtCpf(v.cpf), 'inputmode="numeric" maxlength="14" autocomplete="off"', 'Peça só quando for realmente necessário (LGPD).')}
        ${UI.textarea('Observações', 'obs', v.obs, 'rows="2" maxlength="300"')}
        ${admin ? `<div class="grid2">${UI.field('Limite de crédito (R$)', 'limite', v.limite, 'type="number" min="0" step="0.01" inputmode="decimal"', 'Vazio = sem limite. Só avisa, não bloqueia.')}${(cfg.vencimentoRegra || 'diaUtil') === 'diaUtil' ? `<div class="field"><span>Vencimento</span><div class="input" style="display:flex;align-items:center">${U.esc(U.regraVencTxt())}</div><span class="hint">Padrão para todos os clientes (Configurações › Regras).</span></div>` : UI.field('Prazo para pagar (dias)', 'prazoDias', v.prazoDias, 'type="number" min="0" step="1"', 'Vazio = sem vencimento')}</div>
          ${novo ? '' : UI.check('Cadastro ativo', 'ativo', U.isTrue(v.ativo))}`
          : `<div class="alert alert-info">${UI.icon('info')}<span>Limite e prazo: ${v.limite !== '' ? U.money(v.limite) : 'sem limite'} · ${v.prazoDias !== '' ? v.prazoDias + ' dias' : 'sem vencimento'}. Só o administrador altera.</span></div>`}
        ${novo ? '' : UI.field('Motivo da alteração (opcional)', 'motivo', '', 'maxlength="200"')}`,
      actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', value: 'ok', cls: 'btn-primary' }],
      validate(el) {
        const n = el.querySelector('[name=nome]').value.trim();
        if (n.length < 3) return 'Informe o nome completo.';
        const t = U.digits(el.querySelector('[name=telefone]').value);
        if (t && t.length < 10) return 'Telefone com DDD (10 ou 11 dígitos).';
        return '';
      }
    });
    if (!r) return null;
    const d = r.data;
    const cliente = { id: c && c.id, nome: d.nome, apelido: d.apelido, telefone: d.telefone, cpf: d.cpf, obs: d.obs };
    if (admin) { cliente.limite = d.limite; if (d.prazoDias !== undefined) cliente.prazoDias = d.prazoDias; if (!novo) cliente.ativo = d.ativo; }
    const j = await Ops.run('salvarCliente', { cliente, motivo: d.motivo }, { ok: novo ? 'Cliente cadastrado.' : 'Cadastro atualizado.' });
    if (!j) return null;
    if (this.view && App.current === 'fiados') this.render(this.view);
    return j.cliente;
  },

  /* ------------------------------ Detalhe do cliente ------------------------------ */
  async abrir(id, periodo = {}) {
    const c = this.cliente(id);
    if (!c) return;
    const r = this.resumo(c);
    const admin = Store.isAdmin();
    const de = periodo.de || '';
    const ate = periodo.ate || '';
    const r2 = await UI.modal({
      title: 'Ficha do cliente', icon: 'user', size: 'xwide', autofocus: false,
      body: `
        <div class="client-head">
          ${UI.avatar(c.nome, 'lg')}
          <div class="info">
            <h2>${U.esc(c.nome)} ${this.badgeSituacao(r)}</h2>
            <div class="text-2 small">${c.apelido ? `“${U.esc(c.apelido)}” · ` : ''}${U.esc(U.fmtPhone(c.telefone) || 'sem telefone')}${c.cpf ? ' · CPF ' + U.esc(U.fmtCpf(c.cpf)) : ''}</div>
            ${U.isTrue(c.bloqueado) ? `<div class="alert alert-danger mt-s">${UI.icon('ban')}<span>Bloqueado para novos fiados${c.motivoBloqueio ? ': ' + U.esc(c.motivoBloqueio) : ''}</span></div>` : ''}
            ${c.obs ? `<div class="small muted mt-s">${U.esc(c.obs)}</div>` : ''}
          </div>
          <div class="saldo-box"><div class="xs muted b">SALDO DEVEDOR</div><div class="v ${r.saldo > 0 ? '' : 'pos'}">${U.money(r.saldo)}</div>${this.limiteBar(r)}</div>
        </div>
        <div class="stat-row">
          <div class="stat"><span>Total consumido</span><b>${U.money(r.consumido)}</b></div>
          <div class="stat"><span>Total pago</span><b class="pos">${U.money(r.pago)}</b></div>
          <div class="stat"><span>Vencido</span><b class="${r.vencido ? 'neg' : ''}">${r.vencido ? U.money(r.vencido) : '—'}</b></div>
          <div class="stat"><span>Próximo vencimento</span><b>${r.proxVenc ? U.fmtDate(r.proxVenc) : '—'}</b></div>
          <div class="stat"><span>Em aberto há</span><b>${r.saldo > 0.004 ? r.diasAberto + ' dia(s)' : '—'}</b></div>
          <div class="stat"><span>Vencimento</span><b>${(Store.config.vencimentoRegra || 'diaUtil') === 'diaUtil' ? U.esc(U.regraVencTxt()) : (String(c.prazoDias) !== '' ? c.prazoDias + ' dias' : 'sem vencimento')}</b></div>
        </div>
        <div class="action-bar">
          <button class="btn btn-primary" data-act="fiado" ${U.isTrue(c.ativo) ? '' : 'disabled'}>${UI.icon('book')}Lançar fiado</button>
          <button class="btn btn-success" data-act="receber" ${r.saldo > 0.004 ? '' : 'disabled'}>${UI.icon('wallet')}Receber</button>
          <button class="btn" data-act="extrato">${UI.icon('printer')}Extrato</button>
          <button class="btn" data-act="wa" ${U.digits(c.telefone).length >= 10 ? '' : 'disabled'}>${UI.icon('whatsapp')}WhatsApp</button>
          <button class="btn btn-ghost" data-act="editar">${UI.icon('edit')}Editar</button>
          ${admin ? `<button class="btn btn-ghost" data-act="bloq">${UI.icon(U.isTrue(c.bloqueado) ? 'unlock' : 'lock')}${U.isTrue(c.bloqueado) ? 'Desbloquear' : 'Bloquear'}</button>` : ''}
          ${admin && Math.abs(r.saldo) < 0.005 ? `<button class="btn btn-ghost" data-act="lgpd">${UI.icon('shield')}Anonimizar</button>` : ''}
          ${admin ? `<button class="btn btn-ghost neg" data-act="excluir">${UI.icon('x')}Excluir cliente</button>` : ''}
        </div>
        <div class="card mt">
          <div class="card-h"><h3>${UI.icon('history')} Histórico</h3>
            <div class="row"><input type="date" data-de value="${de}" style="width:auto;min-height:34px"><span class="muted">até</span><input type="date" data-ate value="${ate}" style="width:auto;min-height:34px"><button class="btn btn-sm" data-filtrar>Filtrar</button></div></div>
          <div class="card-b flush timeline">${this.timeline(c, de, ate)}</div>
        </div>
        <p class="xs muted mt">Cadastro criado em ${U.fmtDateTime(c.criadoEm)} por ${U.esc(Store.usuarioNome(c.criadoPor))}${c.atualizadoEm ? ` · alterado em ${U.fmtDateTime(c.atualizadoEm)} por ${U.esc(Store.usuarioNome(c.atualizadoPor))}` : ''}. Lançamentos nunca são apagados: correções são feitas por cancelamento ou estorno, com motivo.</p>`,
      actions: [{ label: 'Fechar', value: null }],
      onOpen: (el, { close }) => {
        const go = async (fn) => { close(null); await fn(); };
        U.$$('[data-act]', el).forEach((b) => b.addEventListener('click', () => {
          const a = b.dataset.act;
          if (a === 'fiado') go(() => Pdv.iniciarFiado(c.id));
          if (a === 'receber') go(async () => { await this.receber(c); this.abrir(c.id); });
          if (a === 'extrato') this.extrato(c, U.$('[data-de]', el).value, U.$('[data-ate]', el).value);
          if (a === 'wa') this.cobrar(c);
          if (a === 'editar') go(async () => { await this.editar(c); this.abrir(c.id); });
          if (a === 'bloq') go(async () => { await this.bloquear(c); this.abrir(c.id); });
          if (a === 'lgpd') go(() => this.anonimizar(c));
          if (a === 'excluir') go(() => this.excluir(c));
        }));
        U.$('[data-filtrar]', el).addEventListener('click', () => go(() => this.abrir(c.id, { de: U.$('[data-de]', el).value, ate: U.$('[data-ate]', el).value })));
        U.$$('[data-cancv]', el).forEach((b) => b.addEventListener('click', () => go(async () => { await this.cancelarVenda(b.dataset.cancv); this.abrir(c.id, { de, ate }); })));
        U.$$('[data-estp]', el).forEach((b) => b.addEventListener('click', () => go(async () => { await this.estornar(b.dataset.estp); this.abrir(c.id, { de, ate }); })));
        U.$$('[data-wav]', el).forEach((b) => b.addEventListener('click', () => { const v = Store.data.Vendas.find((x) => x.id === b.dataset.wav); Pdv.whatsapp(v, this.itens(v.id)); }));
        U.$$('[data-cupv]', el).forEach((b) => b.addEventListener('click', () => { const v = Store.data.Vendas.find((x) => x.id === b.dataset.cupv); Pdv.imprimirCupom(v, this.itens(v.id)); }));
        U.$$('[data-cupp]', el).forEach((b) => b.addEventListener('click', () => { const p = Store.data.Pagamentos.find((x) => x.id === b.dataset.cupp); this.imprimirRecibo(p, c); }));
      }
    });
    return r2;
  },

  movimentos(c, de = '', ate = '') {
    const inP = (d) => (!de || String(d).slice(0, 10) >= de) && (!ate || String(d).slice(0, 10) <= ate);
    return [
      ...this.vendasFiado(c.id).filter((v) => inP(v.data)).map((v) => ({ t: 'v', d: v.data, o: v })),
      ...this.pagamentos(c.id).filter((p) => inP(p.data)).map((p) => ({ t: 'p', d: p.data, o: p }))
    ].sort((a, b) => String(b.d).localeCompare(String(a.d)));
  },

  timeline(c, de, ate) {
    const movs = this.movimentos(c, de, ate);
    if (!movs.length) return UI.empty('history', 'Sem movimentações', de || ate ? 'Nada no período escolhido.' : 'Lance o primeiro fiado deste cliente.');
    return movs.map((m) => {
      const o = m.o;
      if (m.t === 'v') {
        const canc = o.status === 'CANCELADA';
        const its = this.itens(o.id);
        return `<div class="tl-item"><div class="tl-ico ${canc ? 'void' : 'debit'}">${UI.icon('book', 'sm')}</div>
          <div class="tl-main"><div class="b">Compra no fiado ${o._pend ? UI.badge('enviando…', 'warning') : ''}${canc ? UI.badge('cancelada', 'danger') : ''} ${o.autorizadoPor ? UI.badge('exceção autorizada', 'warning') : ''}</div>
            <div class="items ${canc ? 'strike' : ''}">${its.map((i) => `${U.qty(i.quantidade)} × ${U.esc(i.nome)} <span class="muted">(${U.money(i.preco)})</span>${i.avulso ? ` <span class="badge">avulso: ${U.esc(i.justificativa)}</span>` : ''}`).join(' · ')}${U.num(o.desconto) ? ` · desconto ${U.money(o.desconto)}` : ''}</div>
            <div class="meta">${U.fmtDateTime(o.data)} · por ${U.esc(Store.usuarioNome(o.operador))}${o.vencimento ? ' · vence ' + U.fmtDate(o.vencimento) : ''}${o.obs ? ' · ' + U.esc(o.obs) : ''}</div>
            ${canc ? `<div class="meta neg">Cancelada em ${U.fmtDateTime(o.canceladoEm)} por ${U.esc(Store.usuarioNome(o.canceladoPor))}${o.autorizadoPor && o.autorizadoPor !== o.canceladoPor ? ' (autorizado por ' + U.esc(Store.usuarioNome(o.autorizadoPor)) + ')' : ''}: ${U.esc(o.motivoCancelamento)}</div>` : ''}
            <div class="row mt-s"><button class="btn btn-sm btn-ghost" data-cupv="${U.esc(o.id)}">${UI.icon('receipt', 'sm')}Comprovante</button><button class="btn btn-sm btn-ghost" data-wav="${U.esc(o.id)}">${UI.icon('whatsapp', 'sm')}WhatsApp</button>${canc ? '' : `<button class="btn btn-sm btn-ghost" data-cancv="${U.esc(o.id)}">${UI.icon('undo', 'sm')}Cancelar</button>`}</div></div>
          <div class="tl-val ${canc ? 'strike' : ''}">+ ${U.money(o.total)}</div></div>`;
      }
      const est = o.status === 'ESTORNADO';
      return `<div class="tl-item"><div class="tl-ico ${est ? 'void' : 'credit'}">${UI.icon('wallet', 'sm')}</div>
        <div class="tl-main"><div class="b">Pagamento — ${U.esc(Store.forma(o.forma).nome)} ${o._pend ? UI.badge('enviando…', 'warning') : ''}${est ? UI.badge('estornado', 'danger') : ''}</div>
          <div class="meta">${U.fmtDateTime(o.data)} · recebido por ${U.esc(Store.usuarioNome(o.operador))}${o.obs ? ' · ' + U.esc(o.obs) : ''}${o.comprovante ? ` · <a href="${U.esc(o.comprovante)}" target="_blank" rel="noopener">comprovante</a>` : ''}</div>
          ${est ? `<div class="meta neg">Estornado em ${U.fmtDateTime(o.estornadoEm)} por ${U.esc(Store.usuarioNome(o.estornadoPor))}${o.autorizadoPor && o.autorizadoPor !== o.estornadoPor ? ' (autorizado por ' + U.esc(Store.usuarioNome(o.autorizadoPor)) + ')' : ''}: ${U.esc(o.motivoEstorno)}</div>` : ''}
          <div class="row mt-s"><button class="btn btn-sm btn-ghost" data-cupp="${U.esc(o.id)}">${UI.icon('receipt', 'sm')}Recibo</button>${est ? '' : `<button class="btn btn-sm btn-ghost" data-estp="${U.esc(o.id)}">${UI.icon('undo', 'sm')}Estornar</button>`}</div></div>
        <div class="tl-val pos ${est ? 'strike' : ''}">− ${U.money(o.valor)}</div></div>`;
    }).join('');
  },

  /* ------------------------------ Ações ------------------------------ */
  async bloquear(c) {
    const bloq = !U.isTrue(c.bloqueado);
    const motivo = bloq ? await UI.motivo('Bloquear novos fiados', `${U.esc(c.nome)} não poderá lançar fiado sem autorização. O histórico e o saldo continuam iguais.`) : '';
    if (bloq && !motivo) return;
    await Ops.run('bloquearCliente', { id: c.id, bloqueado: bloq, motivo }, { ok: bloq ? 'Cliente bloqueado.' : 'Cliente desbloqueado.' });
  },

  async anonimizar(c) {
    const motivo = await UI.motivo('Anonimizar cliente (LGPD)', 'Remove nome, apelido, telefone, CPF e observações. Os lançamentos financeiros continuam no histórico, sem identificar a pessoa. Não dá para desfazer.');
    if (!motivo) return;
    const j = await Ops.run('anonimizarCliente', { id: c.id, motivo }, { ok: 'Cliente anonimizado.' });
    if (j && this.view && App.current === 'fiados') this.render(this.view);
  },

  async excluir(c) {
    const temHist = this.vendasFiado(c.id).length || this.pagamentos(c.id).length || Store.data.Vendas.some((v) => String(v.clienteId) === String(c.id));
    const saldo = this.saldo(c.id);
    const aviso = saldo > 0.004 ? `<div class="alert alert-warning mb">${UI.icon('alert')}<div><b>Atenção: ${U.esc(c.nome)} ainda deve ${U.money(saldo)}.</b> Ao excluir, esse valor sai da lista de fiados e das cobranças.</div></div>` : '';
    const motivo = await UI.motivo('Excluir cliente', `${aviso}${U.esc(c.nome)} vai sair da lista de clientes.${temHist ? ' As compras e pagamentos antigos continuam no histórico do caixa.' : ''} Não dá para desfazer.`);
    if (!motivo) return;
    const j = await Ops.run('excluirCliente', { id: c.id, motivo }, { ok: 'Cliente excluído.' });
    if (j && j.removido) Store.forget('Clientes', [j.removido]);
    if (j && this.view && App.current === 'fiados') this.render(this.view);
  },

  async cancelarVenda(id) {
    const v = Store.data.Vendas.find((x) => x.id === id);
    if (!v) return;
    const motivo = await UI.motivo('Cancelar lançamento', `Compra de ${U.money(v.total)} em ${U.fmtDateTime(v.data)}. O registro original continua no histórico como “cancelado”${Store.isAdmin() ? '' : ' e precisa do PIN de um administrador'}. O estoque é devolvido.`);
    if (!motivo) return;
    await Ops.run('cancelarVenda', { id, motivo }, { ok: 'Lançamento cancelado.' });
  },

  async estornar(id) {
    const p = Store.data.Pagamentos.find((x) => x.id === id);
    if (!p) return;
    const motivo = await UI.motivo('Estornar pagamento', `Pagamento de ${U.money(p.valor)} em ${U.fmtDateTime(p.data)}. O valor volta para o saldo devedor e o registro continua no histórico${Store.isAdmin() ? '' : '. Precisa do PIN de um administrador'}.`);
    if (!motivo) return;
    await Ops.run('estornarPagamento', { id, motivo }, { ok: 'Pagamento estornado.' });
  },

  async receber(c) {
    const saldo = this.saldo(c.id);
    if (saldo <= 0.004) { UI.toast('Este cliente não tem saldo devedor.', 'err'); return null; }
    const formas = Store.formasAtivas();
    const r = await UI.modal({
      title: `Receber de ${c.apelido || c.nome.split(' ')[0]}`, icon: 'wallet',
      body: `
        <div class="big-value">${U.money(saldo)}<small>Saldo devedor atual</small></div>
        <label class="field"><span>Valor recebido</span><input name="valor" class="input-money" type="number" step="0.01" min="0.01" max="${saldo}" inputmode="decimal" value="${saldo.toFixed(2)}"></label>
        <div class="quick"><button type="button" class="btn btn-sm btn-soft" data-total>Quitar tudo (${U.money(saldo)})</button><button type="button" class="btn btn-sm" data-metade>Metade</button></div>
        <label class="field"><span>Forma de pagamento</span><div class="pay-grid" data-formas>${formas.map((f, i) => `<button type="button" class="btn pay-btn ${i === 0 ? 'btn-soft' : ''}" data-f="${U.esc(f.id)}">${UI.icon({ dinheiro: 'cash', pix: 'qr', cartao: 'card' }[f.tipo] || 'wallet')}${U.esc(f.nome)}</button>`).join('')}</div></label>
        <input type="hidden" name="forma" value="${U.esc(formas[0] ? formas[0].id : '')}">
        <div data-pix></div>
        ${UI.field('Observação (opcional)', 'obs', '', 'maxlength="200"')}
        <label class="field"><span>Comprovante (opcional)</span><input name="arquivo" type="file" accept="image/*,application/pdf"><span class="hint">Foto ou PDF. Fica guardado no Drive do estabelecimento.</span></label>
        <p class="small muted" data-resta></p>
        <div class="alert alert-warning">${UI.icon('alert')}<span>Registre somente depois de confirmar que o dinheiro foi recebido.</span></div>`,
      actions: [{ label: 'Cancelar', value: null }, { label: 'Registrar pagamento', value: 'ok', cls: 'btn-primary', icon: 'check' }],
      onOpen(el) {
        const val = el.querySelector('[name=valor]');
        const forma = el.querySelector('[name=forma]');
        const resta = el.querySelector('[data-resta]');
        const pix = el.querySelector('[data-pix]');
        const upd = () => {
          const v = U.num(val.value);
          resta.textContent = v > 0 && v < saldo ? `Pagamento parcial — continuará devendo ${U.money(saldo - v)}.` : v >= saldo - 0.004 ? 'Quita o saldo total.' : '';
          const f = Store.forma(forma.value);
          if (f.tipo === 'pix' && Store.config.pixChave && v > 0) {
            try {
              const pl = PaymentService.Pix.fromEmpresa(v, 'REC' + c.id);
              const qr = PaymentService.Pix.qrDataUrl(pl, 200);
              pix.innerHTML = `<div class="qr-box">${qr ? `<img src="${qr}" alt="QR PIX" style="width:180px;height:180px">` : ''}<button type="button" class="btn btn-sm btn-soft" data-cp>${UI.icon('copy', 'sm')}Copiar PIX Copia e Cola</button></div>`;
              pix.querySelector('[data-cp]').addEventListener('click', () => U.copy(pl));
            } catch (e) { pix.innerHTML = ''; }
          } else pix.innerHTML = '';
        };
        el.querySelector('[data-total]').addEventListener('click', () => { val.value = saldo.toFixed(2); upd(); });
        el.querySelector('[data-metade]').addEventListener('click', () => { val.value = U.r2(saldo / 2).toFixed(2); upd(); });
        U.$$('[data-f]', el).forEach((b) => b.addEventListener('click', () => {
          U.$$('[data-f]', el).forEach((x) => x.classList.remove('btn-soft'));
          b.classList.add('btn-soft'); forma.value = b.dataset.f; upd();
        }));
        val.addEventListener('input', upd);
        upd();
      },
      validate(el) {
        const v = U.num(el.querySelector('[name=valor]').value);
        if (v <= 0) return 'Informe o valor recebido.';
        if (v > saldo + 0.004) return `O valor passa do saldo devedor (${U.money(saldo)}).`;
        if (!el.querySelector('[name=forma]').value) return 'Escolha a forma de pagamento.';
        const f = el.querySelector('[name=arquivo]').files[0];
        if (f && f.size > 8 * 1024 * 1024 && f.type === 'application/pdf') return 'PDF muito grande (máximo 8 MB).';
        return '';
      }
    });
    if (!r) return null;
    const valor = U.r2(U.num(r.data.valor));
    const ok = await UI.confirm(`Confirmar o recebimento de ${U.money(valor)} (${Store.forma(r.data.forma).nome}) de ${c.nome}?`, 'Confirmar recebimento');
    if (!ok) return null;
    let comprovante = null;
    if (r.data.arquivo) {
      try {
        const f = r.data.arquivo;
        if (f.type.startsWith('image/')) {
          const url = await U.resizeImage(f, 1600, 0.8, 'image/jpeg');
          comprovante = { mime: 'image/jpeg', base64: url.split(',')[1] };
        } else comprovante = { mime: f.type, base64: await U.fileToBase64(f) };
      } catch (e) { UI.toast(e.message, 'err'); return null; }
    }
    const payload = { id: U.uid('P'), clienteId: c.id, valor, forma: r.data.forma, obs: r.data.obs, comprovante };
    const desc = `Pagamento ${U.money(valor)} — ${c.nome}`;
    const jan = U.num(Store.config.janelaDuplicidadeMin) * 60000;
    const dup = Fiados.pagamentos(c.id).find((x) => x.status !== 'ESTORNADO' && U.r2(x.valor) === valor && Date.now() - new Date(x.data).getTime() < jan);
    if (dup) {
      if (!(await UI.confirm(`Já existe um pagamento de ${U.money(valor)} deste cliente às ${String(dup.data).slice(11, 16)} (por ${Store.usuarioNome(dup.operador)}). É outro pagamento?`, 'Sim, é outro pagamento'))) return null;
      payload.confirmarDuplicado = true;
    }
    if (!comprovante) {
      const f = Store.forma(payload.forma);
      const pg = { id: payload.id, data: U.localIso(), clienteId: c.id, valor, forma: payload.forma, taxa: U.r2(valor * U.num(f.taxa) / 100), obs: payload.obs || '', comprovante: '', operador: (Auth.user() || {}).email, status: 'ATIVO' };
      Ops.otimista('registrarPagamento', payload, { Pagamentos: [pg] }, desc);
      await this.posPagamento(pg, c);
      if (this.view && App.current === 'fiados') this.render(this.view);
      return { otimista: true };
    }
    const j = await Ops.run('registrarPagamento', payload, { loading: 'Registrando pagamento…', descricao: desc });
    if (!j || j.queued) return j;
    await this.posPagamento(j.pagamento, c);
    if (this.view && App.current === 'fiados') this.render(this.view);
    return j;
  },

  async posPagamento(pg, c) {
    const saldo = this.saldo(c.id);
    await UI.modal({
      title: saldo <= 0.004 ? 'Conta quitada' : 'Pagamento registrado', icon: 'check',
      body: `<div class="big-value pos">${U.money(pg.valor)}<small>${U.esc(Store.forma(pg.forma).nome)} · ${U.fmtDateTime(pg.data)}</small></div>
        <div class="stat-row"><div class="stat"><span>Cliente</span><b>${U.esc(c.nome)}</b></div><div class="stat"><span>Saldo restante</span><b>${U.money(saldo)}</b></div></div>`,
      actions: [
        { label: 'Recibo', value: 'p', icon: 'printer', keepOpen: true },
        { label: 'WhatsApp', value: 'w', icon: 'whatsapp', keepOpen: true },
        { label: 'Concluir', value: null, cls: 'btn-primary' }
      ],
      onAction: (v) => {
        if (v === 'p') this.imprimirRecibo(pg, c);
        if (v === 'w') U.abrirWa(c.telefone, this.textoRecibo(pg, c));
      }
    });
  },

  /* ------------------------------ Comprovantes ------------------------------ */
  nomeLoja() { return Store.config.fantasia || Store.config.nome || ''; },

  textoRecibo(pg, c) {
    const saldo = this.saldo(c.id);
    return `*${this.nomeLoja()}* — Recibo de pagamento\n\nCliente: ${c.nome}\nData: ${U.fmtDateTime(pg.data)}\nValor recebido: *${U.money(pg.valor)}* (${Store.forma(pg.forma).nome})\nSaldo restante: *${U.money(saldo)}*${saldo <= 0.004 ? '\n\n✅ Conta quitada. Obrigado!' : ''}\n\nRecebido por ${Store.usuarioNome(pg.operador)}.`;
  },

  imprimirRecibo(pg, c) {
    const saldoAtual = this.saldo(c.id);
    let h = Printer.header() + '<div class="c-center c-bold">RECIBO DE PAGAMENTO</div>';
    h += Printer.row('Cliente', U.esc(c.nome)) + Printer.row('Data', U.fmtDateTime(pg.data)) + Printer.row('Recebido por', U.esc(Store.usuarioNome(pg.operador)));
    h += '<div class="c-sep"></div>' + `<div class="c-row c-total"><span>VALOR</span><span>${U.money(pg.valor)}</span></div>` + Printer.row('Forma', U.esc(Store.forma(pg.forma).nome));
    if (pg.status === 'ESTORNADO') h += `<div class="c-center c-bold">*** ESTORNADO em ${U.fmtDateTime(pg.estornadoEm)} ***</div>`;
    h += Printer.row('Saldo atual', U.money(saldoAtual));
    if (saldoAtual <= 0.004) h += '<div class="c-center c-bold">*** CONTA QUITADA ***</div>';
    h += `<div class="c-sep"></div><div class="c-small">Recebemos de ${U.esc(c.nome)} a importância de ${U.money(pg.valor)} referente a compras no fiado.</div>`;
    h += `<div class="c-sign">_____________________________<br>${U.esc(this.nomeLoja())}</div>` + Printer.footer();
    Printer.comprovante(h, `recibo-${c.nome}-${String(pg.data).slice(0, 10)}`);
  },

  dadosExtrato(c, de, ate) {
    const movs = this.movimentos(c, de, ate).slice().reverse();
    const antes = de ? this.movimentos(c, '', U.addDays(de, -1)) : [];
    const saldoInicial = U.r2(antes.reduce((s, m) => {
      if (m.t === 'v' && m.o.status !== 'CANCELADA') return s + U.num(m.o.total);
      if (m.t === 'p' && m.o.status !== 'ESTORNADO') return s - U.num(m.o.valor);
      return s;
    }, 0));
    return { movs, saldoInicial };
  },

  async extrato(c, de = '', ate = '') {
    const r = await UI.modal({
      title: 'Extrato do cliente', icon: 'file',
      body: `<p class="text-2">${U.esc(c.nome)} — escolha o período (vazio = desde o início).</p>
        <div class="grid2">${UI.field('De', 'de', de, 'type="date"')}${UI.field('Até', 'ate', ate || U.today(), 'type="date"')}</div>`,
      actions: [{ label: 'WhatsApp', value: 'w', icon: 'whatsapp' }, { label: 'Cupom', value: 'c', icon: 'receipt' }, { label: 'PDF (A4)', value: 'a', icon: 'download', cls: 'btn-primary' }]
    });
    if (!r) return;
    const { de: d1, ate: d2 } = r.data;
    if (r.value === 'w') U.abrirWa(c.telefone, this.textoExtrato(c, d1, d2));
    if (r.value === 'c') this.extratoCupom(c, d1, d2);
    if (r.value === 'a') this.extratoA4(c, d1, d2);
  },

  periodoTxt(de, ate) { return de || ate ? `${de ? U.fmtDate(de) : 'início'} a ${ate ? U.fmtDate(ate) : 'hoje'}` : 'todo o histórico'; },

  extratoA4(c, de, ate) {
    const { movs, saldoInicial } = this.dadosExtrato(c, de, ate);
    let s = saldoInicial, comp = 0, pag = 0;
    const rows = movs.map((m) => {
      const o = m.o;
      const anul = (m.t === 'v' && o.status === 'CANCELADA') || (m.t === 'p' && o.status === 'ESTORNADO');
      if (!anul) { if (m.t === 'v') { s += U.num(o.total); comp += U.num(o.total); } else { s -= U.num(o.valor); pag += U.num(o.valor); } }
      const desc = m.t === 'v'
        ? 'Compra: ' + this.itens(o.id).map((i) => `${U.qty(i.quantidade)}× ${U.esc(i.nome)} (${U.money(i.preco)})`).join(', ') + (U.num(o.desconto) ? ` — desconto ${U.money(o.desconto)}` : '')
        : `Pagamento (${U.esc(Store.forma(o.forma).nome)})`;
      return `<tr style="${anul ? 'text-decoration:line-through;color:#888' : ''}"><td>${U.fmtDateTime(o.data)}</td><td>${desc}${anul ? ` <i>(${m.t === 'v' ? 'cancelado' : 'estornado'}: ${U.esc(m.t === 'v' ? o.motivoCancelamento : o.motivoEstorno)})</i>` : ''}</td><td>${U.esc(Store.usuarioNome(o.operador))}</td><td class="r">${m.t === 'v' ? U.money(o.total) : ''}</td><td class="r">${m.t === 'p' ? U.money(o.valor) : ''}</td><td class="r">${U.money(s)}</td></tr>`;
    }).join('');
    Printer.a4Pdf('Extrato de conta — fiado', `
      <p><b>Cliente:</b> ${U.esc(c.nome)}${c.apelido ? ` (“${U.esc(c.apelido)}”)` : ''} · <b>Telefone:</b> ${U.esc(U.fmtPhone(c.telefone) || '—')}<br><b>Período:</b> ${this.periodoTxt(de, ate)}</p>
      <table><thead><tr><th>Data</th><th>Descrição</th><th>Responsável</th><th class="r">Compra</th><th class="r">Pagamento</th><th class="r">Saldo</th></tr></thead>
      <tbody>${de ? `<tr><td colspan="5"><i>Saldo anterior</i></td><td class="r">${U.money(saldoInicial)}</td></tr>` : ''}${rows || '<tr><td colspan="6">Sem movimentações no período.</td></tr>'}</tbody>
      <tfoot><tr class="tot"><td colspan="3">Totais do período</td><td class="r">${U.money(comp)}</td><td class="r">${U.money(pag)}</td><td class="r">${U.money(s)}</td></tr></tfoot></table>
      <p><b>Saldo devedor atualizado: ${U.money(this.saldo(c.id))}</b></p>`, `${c.nome} · ${this.periodoTxt(de, ate)}`, `extrato-${c.nome}-${U.today()}`);
  },

  extratoCupom(c, de, ate) {
    const { movs, saldoInicial } = this.dadosExtrato(c, de, ate);
    let h = Printer.header() + '<div class="c-center c-bold">EXTRATO — FIADO</div>' + Printer.row('Cliente', U.esc(c.nome)) + Printer.row('Período', this.periodoTxt(de, ate)) + '<div class="c-sep"></div>';
    if (de) h += Printer.row('Saldo anterior', U.money(saldoInicial));
    movs.forEach((m) => {
      const o = m.o;
      const anul = (m.t === 'v' && o.status === 'CANCELADA') || (m.t === 'p' && o.status === 'ESTORNADO');
      h += Printer.row(`${U.fmtDate(o.data)} ${m.t === 'v' ? 'Compra' : 'Pagto'}${anul ? ' (anulado)' : ''}`, (m.t === 'p' ? '-' : '') + U.money(m.t === 'v' ? o.total : o.valor));
    });
    h += '<div class="c-sep"></div>' + `<div class="c-row c-total"><span>SALDO</span><span>${U.money(this.saldo(c.id))}</span></div>`;
    const r = this.resumo(c);
    if (r.vencido) h += Printer.row('Vencido', U.money(r.vencido));
    else if (r.proxVenc) h += Printer.row('Próx. vencimento', U.fmtDate(r.proxVenc));
    if (Store.config.pixChave && r.saldo > 0) {
      try { const qr = PaymentService.Pix.qrDataUrl(PaymentService.Pix.fromEmpresa(r.saldo, 'EXT' + c.id), 180); if (qr) h += `<div class="c-center"><div>Pague via PIX</div><img class="c-qr" src="${qr}" alt=""></div>`; } catch (e) { /* sem chave válida */ }
    }
    Printer.comprovante(h + Printer.footer(), `extrato-${c.nome}-${U.today()}`);
  },

  textoExtrato(c, de, ate) {
    const { movs } = this.dadosExtrato(c, de, ate);
    const r = this.resumo(c);
    const linhas = movs.slice(-25).map((m) => {
      const o = m.o;
      const anul = (m.t === 'v' && o.status === 'CANCELADA') || (m.t === 'p' && o.status === 'ESTORNADO');
      const det = m.t === 'v' ? this.itens(o.id).map((i) => `${U.qty(i.quantidade)}x ${i.nome}`).join(', ') : Store.forma(o.forma).nome;
      return `${anul ? '~' : ''}${U.fmtDate(o.data)} ${m.t === 'v' ? '🛒' : '💵'} ${m.t === 'p' ? '-' : ''}${U.money(m.t === 'v' ? o.total : o.valor)} — ${det}${anul ? '~ (anulado)' : ''}`;
    });
    let t = `*${this.nomeLoja()}* — Extrato de fiado\nCliente: ${c.nome}\nPeríodo: ${this.periodoTxt(de, ate)}\n\n${linhas.join('\n') || 'Sem movimentações no período.'}\n\n*Saldo atual: ${U.money(r.saldo)}*`;
    if (r.vencido) t += `\nVencido: ${U.money(r.vencido)} desde ${U.fmtDate(r.vencidoDesde)}`;
    else if (r.proxVenc) t += `\nPróximo vencimento: ${U.fmtDate(r.proxVenc)}`;
    if (Store.config.pixChave && r.saldo > 0) t += `\n\nPIX: ${Store.config.pixChave}`;
    t += `\n\nGerado em ${U.fmtDateTime(U.localIso())}.`;
    return t;
  },

  cobrar(c) {
    const r = this.resumo(c);
    if (U.digits(c.telefone).length < 10) { UI.toast('Cadastre o telefone do cliente.', 'err'); return; }
    let t = `Olá, ${(c.apelido || c.nome).split(' ')[0]}! Aqui é do *${this.nomeLoja()}*.\n\nSeu saldo no fiado é de *${U.money(r.saldo)}*.`;
    if (r.vencido) t += `\nHá ${U.money(r.vencido)} vencido desde ${U.fmtDate(r.vencidoDesde)}.`;
    else if (r.proxVenc) t += `\nPróximo vencimento: *${U.fmtDate(r.proxVenc)}*.`;
    if (Store.config.pixChave && r.saldo > 0) {
      t += `\n\nPara pagar via PIX:\nChave: ${Store.config.pixChave}`;
      try { t += `\n\nPIX Copia e Cola:\n${PaymentService.Pix.fromEmpresa(r.saldo, 'COB' + c.id)}`; } catch (e) { /* sem chave válida */ }
    }
    t += '\n\nQualquer dúvida, é só chamar. Obrigado!';
    U.abrirWa(c.telefone, t);
  }
};
