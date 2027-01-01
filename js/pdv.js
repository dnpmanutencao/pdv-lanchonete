/* =========================================================================
 * pdv.js — Vender / lançar fiado: catálogo, carrinho, cliente, item avulso,
 * cobrança (camada PaymentService), gravação no servidor com chave única
 * (sem duplicidade mesmo se a internet cair) e cupom / WhatsApp.
 * ========================================================================= */
const Pdv = {
  cart: [],
  desconto: 0,
  clienteId: '',
  obs: '',
  busca: '',
  categoria: '',
  view: null,

  produtosAtivos() { return Store.data.Produtos.filter((p) => U.isTrue(p.ativo) && !U.isTrue(p.excluido)); },

  async iniciarFiado(clienteId) {
    let id = clienteId;
    if (!id) id = await Fiados.escolherCliente({ titulo: 'Lançar fiado para…' });
    if (!id) return;
    this.clienteId = id;
    if (location.hash !== '#/vender') location.hash = '#/vender';
    else App.go();
    const c = Fiados.cliente(id);
    if (c) UI.toast(`Fiado para ${c.apelido || c.nome}: escolha os produtos.`);
  },

  render(view) {
    this.view = view;
    const c = this.clienteId ? Fiados.cliente(this.clienteId) : null;
    U.$('#page-sub').textContent = c ? `Cliente: ${Fiados.nomeExib(c)}` : 'Toque nos produtos para adicionar';
    const cats = [...new Set(this.produtosAtivos().map((p) => p.categoria).filter(Boolean))].sort();
    view.innerHTML = `
      <div class="pdv">
        <section class="pdv-catalog">
          <div class="toolbar">
            <div class="search">${UI.icon('search')}<input type="search" data-q placeholder="Buscar produto (Enter adiciona o primeiro)" value="${U.esc(this.busca)}" autocomplete="off"></div>
          </div>
          ${cats.length && U.estoqueAtivo() ? `<div class="chips mb"><button class="chip ${!this.categoria ? 'active' : ''}" data-cat="">Todos</button>${cats.map((x) => `<button class="chip ${this.categoria === x ? 'active' : ''}" data-cat="${U.esc(x)}">${U.esc(x)}</button>`).join('')}</div>` : ''}
          <div class="products" data-grid></div>
        </section>
        <aside class="card cart cart-desktop" data-cart></aside>
      </div>
      <div class="mobile-cart-bar" data-mbar></div>`;
    const q = U.$('[data-q]', view);
    q.addEventListener('input', U.debounce(() => { this.busca = q.value; this.grid(); }, 80));
    q.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { const p = this.filtrados()[0]; if (p) { this.add(p); q.value = ''; this.busca = ''; this.grid(); } }
    });
    U.$$('[data-cat]', view).forEach((b) => b.addEventListener('click', () => { this.categoria = b.dataset.cat; this.render(view); }));
    this.grid();
    this.drawCart();
    if (window.matchMedia('(min-width: 1024px)').matches) setTimeout(() => q.focus(), 60);
  },

  /** Mais vendidos primeiro: quantidade vendida nos últimos 30 dias (item por kg conta 1 por lançamento).
   *  Com itens no carrinho a ordem fica congelada, para os botões não mudarem de lugar no meio da venda. */
  ranking() {
    if (this._rank && this.cart.length) return this._rank;
    const de = U.addDays(U.today(), -30);
    const ids = new Set(Store.data.Vendas.filter((v) => v.status !== 'CANCELADA' && String(v.data).slice(0, 10) >= de).map((v) => String(v.id)));
    const r = {};
    Store.data.Itens.forEach((i) => {
      if (i.produtoId && ids.has(String(i.vendaId))) r[i.produtoId] = (r[i.produtoId] || 0) + (i.unidade === 'kg' ? 1 : U.num(i.quantidade));
    });
    return (this._rank = r);
  },

  filtrados() {
    const r = this.ranking();
    const t = U.norm(this.busca);
    return this.produtosAtivos()
      .filter((p) => !this.categoria || p.categoria === this.categoria)
      .filter((p) => !t || U.norm(p.nome).includes(t) || U.norm(p.categoria).includes(t))
      .sort((a, b) => ((r[b.id] || 0) - (r[a.id] || 0)) || String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  },

  grid() {
    const el = U.$('[data-grid]', this.view);
    if (!el) return;
    const list = this.filtrados();
    const qtdNoCarrinho = (id) => this.cart.filter((i) => i.produtoId === id).reduce((s, i) => s + i.quantidade, 0);
    el.innerHTML = list.map((p) => {
      const q = qtdNoCarrinho(p.id);
      const baixo = p.tipo === 'revenda' && U.num(p.estoque) <= U.num(p.estoqueMin);
      return `<button class="product${p.foto ? ' has-foto' : ''}" data-id="${U.esc(p.id)}">
        ${q ? `<span class="p-qty">${U.qty(q)}</span>` : ''}
        ${p.foto ? `<span class="p-foto"><img src="${U.esc(p.foto)}" alt="" loading="lazy"></span>` : ''}
        ${p.categoria && U.estoqueAtivo() ? `<span class="p-cat">${U.esc(p.categoria)}</span>` : ''}
        <span class="p-name">${U.esc(p.nome)}</span>
        <span class="p-foot"><span class="p-price">${U.money(p.preco)}${p.unidade === 'kg' ? '<small class="muted">/kg</small>' : ''}</span>
        ${p.tipo === 'revenda' && U.estoqueAtivo() ? `<span class="xs ${baixo ? 'neg b' : 'muted'}">${U.qty(p.estoque)} ${U.esc(p.unidade)}</span>` : ''}</span></button>`;
    }).join('') + `<button class="product avulso" data-avulso>${UI.icon('plus', 'lg')}<span class="b">Item avulso</span><span class="xs">valor livre com justificativa</span></button>`;
    if (!this.produtosAtivos().length) el.insertAdjacentHTML('afterbegin', `<div style="grid-column:1/-1">${UI.empty('package', 'Nenhum produto cadastrado', Store.isAdmin() ? '<a href="#/estoque">Cadastre os produtos e preços</a>.' : 'Peça ao administrador para cadastrar os produtos.')}</div>`);
    U.$$('[data-id]', el).forEach((b) => b.addEventListener('click', () => { const p = Store.data.Produtos.find((x) => x.id === b.dataset.id); if (p) this.add(p); }));
    U.$('[data-avulso]', el).addEventListener('click', () => this.avulso());
  },

  async add(p) {
    if (p.unidade === 'kg') {
      const r = await UI.modal({
        title: `${p.nome} — ${U.money(p.preco)}/kg`, icon: 'tag',
        body: `<label class="field"><span>Peso (kg)</span><input name="peso" class="input-money" type="number" step="0.001" min="0.001" inputmode="decimal" placeholder="0,000"></label><p class="b">Valor: <span data-v>${U.money(0)}</span></p>`,
        actions: [{ label: 'Cancelar', value: null }, { label: 'Adicionar', value: 'ok', cls: 'btn-primary' }],
        onOpen(el) { const i = el.querySelector('[name=peso]'); i.addEventListener('input', () => { el.querySelector('[data-v]').textContent = U.money(U.num(i.value) * U.num(p.preco)); }); setTimeout(() => i.focus(), 60); },
        validate(el) { return U.num(el.querySelector('[name=peso]').value) > 0 ? '' : 'Informe o peso.'; }
      });
      if (!r) return;
      this.cart.push({ key: U.uid('L'), produtoId: p.id, nome: p.nome, unidade: 'kg', preco: U.num(p.preco), quantidade: U.round(U.num(r.data.peso), 3) });
    } else {
      const it = this.cart.find((i) => i.produtoId === p.id && !i.avulso);
      if (it) it.quantidade += 1;
      else this.cart.push({ key: U.uid('L'), produtoId: p.id, nome: p.nome, unidade: p.unidade || 'un', preco: U.num(p.preco), quantidade: 1 });
    }
    if (navigator.vibrate) navigator.vibrate(12);
    this.grid();
    this.drawCart();
  },

  async avulso() {
    const r = await UI.modal({
      title: 'Item avulso', icon: 'plus',
      body: `${UI.field('Descrição', 'descricao', '', 'maxlength="80" autocomplete="off"')}
        <div class="grid2">${UI.field('Valor unitário (R$)', 'preco', '', 'type="number" step="0.01" min="0.01" inputmode="decimal"')}${UI.field('Quantidade', 'quantidade', '1', 'type="number" step="1" min="1" inputmode="numeric"')}</div>
        ${UI.textarea('Justificativa', 'justificativa', '', 'rows="2" maxlength="200"', 'Obrigatória: por que o item não está no cadastro? Fica no histórico.')}`,
      actions: [{ label: 'Cancelar', value: null }, { label: 'Adicionar', value: 'ok', cls: 'btn-primary' }],
      validate(el) {
        if (!el.querySelector('[name=descricao]').value.trim()) return 'Informe a descrição.';
        if (U.num(el.querySelector('[name=preco]').value) <= 0) return 'Informe o valor.';
        if (U.num(el.querySelector('[name=quantidade]').value) <= 0) return 'Informe a quantidade.';
        return el.querySelector('[name=justificativa]').value.trim().length < 5 ? 'Escreva a justificativa (mínimo 5 caracteres).' : '';
      }
    });
    if (!r) return;
    this.cart.push({ key: U.uid('L'), avulso: true, nome: r.data.descricao.trim(), unidade: 'un', preco: U.r2(U.num(r.data.preco)), quantidade: Math.round(U.num(r.data.quantidade)), justificativa: r.data.justificativa.trim() });
    this.drawCart();
  },

  subtotal() { return U.r2(this.cart.reduce((s, i) => s + U.r2(i.preco * i.quantidade), 0)); },
  total() { const s = this.subtotal(); return U.r2(Math.max(0, s - Math.min(U.num(this.desconto), s))); },

  avisoCliente(c) {
    if (!c) return '';
    const r = Fiados.resumo(c);
    const total = this.total();
    const msgs = [];
    if (U.isTrue(c.bloqueado)) msgs.push(['danger', 'Cliente bloqueado para fiado' + (c.motivoBloqueio ? ': ' + c.motivoBloqueio : '')]);
    if (r.vencido > 0) msgs.push(['danger', `${U.money(r.vencido)} vencido há ${r.diasVencido} dia(s)`]);
    if (r.limite !== null) {
      const depois = r.saldo + total;
      const pct = r.limite > 0 ? depois / r.limite * 100 : 999;
      if (depois > r.limite + 0.004) msgs.push(['danger', `Com esta compra passa do limite (${U.money(depois)} de ${U.money(r.limite)})`]);
      else if (pct >= (U.num(Store.config.alertaLimitePct) || 80)) msgs.push(['warning', `Vai usar ${Math.round(pct)}% do limite (${U.money(depois)} de ${U.money(r.limite)})`]);
    }
    return msgs.map(([t, m]) => `<div class="alert alert-${t}" style="margin:.5rem 0 0">${UI.icon('alert', 'sm')}<span class="small">${U.esc(m)}</span></div>`).join('');
  },

  /** Quanto o cliente deve agora (e depois desta compra, se for no fiado). */
  saldoBox(c, comFiado = true) {
    const r = Fiados.resumo(c);
    const tot = this.total();
    return `<div class="saldo-now">
      <div><span>Deve hoje</span><b class="${r.saldo > 0.004 ? 'neg' : 'pos'}">${U.money(r.saldo)}</b>${r.vencido > 0.004 ? `<small class="neg">${U.money(r.vencido)} vencido</small>` : ''}</div>
      ${tot > 0 && comFiado ? `<div><span>Se lançar no fiado</span><b>${U.money(r.saldo + tot)}</b></div>` : ''}
    </div>`;
  },

  cartHtml() {
    const c = this.clienteId ? Fiados.cliente(this.clienteId) : null;
    const r = c ? Fiados.resumo(c) : null;
    const formas = Store.formasAtivas();
    const vazio = !this.cart.length;
    return `
      <div class="card-h"><h3>${UI.icon('cart')} Venda atual</h3>${vazio ? '' : `<button class="btn btn-sm btn-ghost" data-clear>${UI.icon('x', 'sm')}Limpar</button>`}</div>
      <div class="card-b">
        <div class="cart-client ${c ? 'set' : ''}" data-cli>
          ${c ? UI.avatar(c.nome) : `<div class="kpi-ico" style="width:40px;height:40px">${UI.icon('user')}</div>`}
          <div class="grow">${c ? `<b>${U.esc(Fiados.nomeExib(c))}</b><div class="xs muted">${r.limite !== null ? 'limite ' + U.money(r.limite) : 'sem limite'}</div>` : '<b>Cliente (opcional)</b><div class="xs muted">obrigatório para fiado</div>'}</div>
          ${c ? `<button class="btn btn-ghost btn-icon btn-sm" data-unset aria-label="Remover cliente">${UI.icon('x')}</button>` : UI.icon('chevron')}
        </div>
        ${c ? this.saldoBox(c) : ''}
        ${this.avisoCliente(c)}
        <div class="mt-s">${vazio ? UI.empty('cart', 'Carrinho vazio', 'Toque nos produtos para adicionar.') : this.cart.map((i, idx) => `
          <div class="cart-line">
            <div class="n">${U.esc(i.nome)}<small>${U.money(i.preco)}${i.unidade === 'kg' ? '/kg' : ''}${i.avulso ? ' · avulso' : ''}</small></div>
            ${i.unidade === 'kg' ? `<div class="qty"><input type="number" step="0.001" min="0.001" value="${i.quantidade}" data-w="${idx}" aria-label="Peso"><span class="xs muted" style="padding-right:.5rem">kg</span></div>`
              : `<div class="qty"><button data-dec="${idx}" aria-label="Menos">${UI.icon(i.quantidade > 1 ? 'minus' : 'x', 'sm')}</button><b>${i.quantidade}</b><button data-inc="${idx}" aria-label="Mais">${UI.icon('plus', 'sm')}</button></div>`}
            <div class="r b nowrap">${U.money(i.preco * i.quantidade)}</div>
          </div>`).join('')}</div>
        ${vazio ? '' : `<div class="grid2 mt-s" style="gap:0 .6rem">
          <label class="field" style="margin:0"><span>Desconto (R$)</span><input type="number" step="0.01" min="0" inputmode="decimal" data-desc value="${this.desconto ? U.num(this.desconto).toFixed(2) : ''}"></label>
          <label class="field" style="margin:0"><span>Observação</span><input data-obs maxlength="200" value="${U.esc(this.obs)}"></label></div>`}
      </div>
      <div class="cart-sum">
        <div class="line"><span>Subtotal</span><span>${U.money(this.subtotal())}</span></div>
        ${U.num(this.desconto) ? `<div class="line"><span>Desconto</span><span>− ${U.money(Math.min(U.num(this.desconto), this.subtotal()))}</span></div>` : ''}
        <div class="total"><span>Total</span><span>${U.money(this.total())}</span></div>
        <div class="pay-grid">
          <button class="btn pay-btn fiado btn-lg" data-pay="fiado" ${vazio ? 'disabled' : ''}>${UI.icon('book')}Lançar no fiado${c ? '' : ' (escolher cliente)'}</button>
          ${formas.map((f) => `<button class="btn pay-btn" data-pay="${U.esc(f.id)}" ${vazio ? 'disabled' : ''}>${UI.icon({ dinheiro: 'cash', pix: 'qr', cartao: 'card' }[f.tipo] || 'wallet')}${U.esc(f.nome)}</button>`).join('')}
        </div>
      </div>`;
  },

  bindCart(root, onChange) {
    const redraw = () => { this.drawCart(); this.grid(); if (onChange) onChange(); };
    const on = (sel, ev, fn) => U.$$(sel, root).forEach((x) => x.addEventListener(ev, (e) => fn(x, e)));
    on('[data-inc]', 'click', (b) => { this.cart[+b.dataset.inc].quantidade += 1; redraw(); });
    on('[data-dec]', 'click', (b) => { const it = this.cart[+b.dataset.dec]; it.quantidade -= 1; if (it.quantidade <= 0) this.cart.splice(+b.dataset.dec, 1); redraw(); });
    on('[data-w]', 'change', (b) => { const v = U.round(U.num(b.value), 3); if (v > 0) this.cart[+b.dataset.w].quantidade = v; redraw(); });
    on('[data-desc]', 'change', (b) => { this.desconto = Math.max(0, U.num(b.value)); redraw(); });
    on('[data-obs]', 'input', (b) => { this.obs = b.value; });
    on('[data-clear]', 'click', async () => { if (await UI.confirm('Limpar todos os itens?', 'Limpar')) { this.limpar(); redraw(); } });
    on('[data-unset]', 'click', (b, e) => { e.stopPropagation(); this.clienteId = ''; redraw(); U.$('#page-sub').textContent = ''; });
    on('[data-cli]', 'click', async () => { const id = await Fiados.escolherCliente({ titulo: 'Cliente da venda' }); if (id) { this.clienteId = id; redraw(); } });
    on('[data-pay]', 'click', (b) => { if (onChange) onChange('close'); this.finalizar(b.dataset.pay); });
  },

  drawCart() {
    const el = this.view && U.$('[data-cart]', this.view);
    if (el) { el.innerHTML = this.cartHtml(); this.bindCart(el); }
    const bar = this.view && U.$('[data-mbar]', this.view);
    if (bar) {
      const n = this.cart.reduce((s, i) => s + (i.unidade === 'kg' ? 1 : i.quantidade), 0);
      bar.hidden = !this.cart.length && !this.clienteId;
      bar.innerHTML = `<div class="grow"><small>${n} ite${n === 1 ? 'm' : 'ns'}${this.clienteId && Fiados.cliente(this.clienteId) ? ' · ' + U.esc(Fiados.nomeExib(Fiados.cliente(this.clienteId))) + ' deve ' + U.money(Fiados.saldo(this.clienteId)) : ''}</small><b>${U.money(this.total())}</b></div><button class="btn btn-primary">Ver carrinho ${UI.icon('chevron', 'sm')}</button>`;
      bar.onclick = () => this.abrirCarrinhoMobile();
    }
  },

  abrirCarrinhoMobile() {
    UI.modal({
      title: 'Carrinho', icon: 'cart', actions: [],
      body: '<div data-mc class="card" style="border:0;box-shadow:none;margin:0 -1.25rem"></div>',
      onOpen: (el, { close }) => {
        const box = el.querySelector('[data-mc]');
        const draw = () => { box.innerHTML = this.cartHtml(); this.bindCart(box, (s) => (s === 'close' ? close(null) : draw())); };
        draw();
      }
    });
  },

  limpar() { this.cart = []; this.desconto = 0; this.obs = ''; this.clienteId = ''; },

  async finalizar(formaId) {
    if (!this.cart.length) return UI.toast('Adicione itens.', 'err');
    const total = this.total();
    if (total <= 0) return UI.toast('O total precisa ser maior que zero.', 'err');
    if (formaId === 'fiado' && !this.clienteId) {
      const id = await Fiados.escolherCliente({ titulo: 'Fiado para qual cliente?' });
      if (!id) return;
      this.clienteId = id;
      this.drawCart();
    }
    const c = this.clienteId ? Fiados.cliente(this.clienteId) : null;
    if (formaId === 'fiado') {
      const its = this.cart.map((i) => `<tr><td>${U.qty(i.quantidade)} × ${U.esc(i.nome)}</td><td class="r">${U.money(i.preco * i.quantidade)}</td></tr>`).join('');
      const ok = await UI.modal({
        title: 'Confirmar fiado', icon: 'book',
        body: `<div class="client-head">${UI.avatar(c.nome)}<div class="info"><b>${U.esc(Fiados.nomeExib(c))}</b><div class="xs muted">saldo atual ${U.money(Fiados.saldo(c.id))}</div></div></div>
          ${this.avisoCliente(c)}
          <table class="table compact mt"><tbody>${its}</tbody><tfoot><tr><td>Total</td><td class="r">${U.money(total)}</td></tr></tfoot></table>
          <p class="small muted mt-s">Saldo após a compra: <b>${U.money(Fiados.saldo(c.id) + total)}</b>${U.vencimento(U.today(), c) ? ` · vencimento ${U.fmtDate(U.vencimento(U.today(), c))}` : ''}</p>`,
        actions: [{ label: 'Voltar', value: null }, { label: this.avisoCliente(c) ? 'Confirmar mesmo assim' : 'Confirmar fiado', value: 'ok', cls: 'btn-primary btn-lg', icon: 'check' }]
      });
      if (!ok) return;
      this._excecao = true;
    }
    const saleId = U.uid('S');
    let pagamento = {};
    if (formaId !== 'fiado') {
      try { pagamento = await PaymentService.collect(formaId, { amount: total, saleId, topo: c ? `<div class="small text-2" style="margin-bottom:.5rem">${U.esc(Fiados.nomeExib(c))}</div>${this.saldoBox(c, false)}` : '' }); }
      catch (e) { return UI.toast(e.message, 'err'); }
      if (!pagamento) return;
    }
    const payload = {
      confirmarExcecao: formaId === 'fiado' && !!this._excecao, confirmarEstoque: true,
      forma: formaId, clienteId: this.clienteId || '', desconto: U.r2(Math.min(U.num(this.desconto), this.subtotal())), obs: this.obs, pagamento,
      itens: this.cart.map((i) => (i.avulso ? { avulso: true, descricao: i.nome, preco: i.preco, quantidade: i.quantidade, justificativa: i.justificativa } : { produtoId: i.produtoId, nome: i.nome, quantidade: i.quantidade }))
    };
    const desc = `${formaId === 'fiado' ? 'Fiado' : 'Venda'} ${U.money(total)}${c ? ' — ' + c.nome : ''}`;
    payload.id = U.uid('V');
    const local = this.montarLocal(payload, c);
    if (local) {
      Ops.otimista('registrarVenda', payload, { Vendas: [local.venda], Itens: local.itens, Produtos: local.prods, Insumos: local.ins }, desc);
      this.limpar();
      this.render(this.view);
      U.$('#page-sub').textContent = 'Toque nos produtos para adicionar';
      this._excecao = false;
      this.autoAcoes(local.venda, local.itens);
      return;
    }
    const j = await Ops.run('registrarVenda', payload, { loading: 'Gravando…', queue: true, descricao: desc });
    if (!j) return;
    const snapshot = this.cart.slice();
    this.limpar();
    this.render(this.view);
    U.$('#page-sub').textContent = 'Toque nos produtos para adicionar';
    if (j.queued) {
      await UI.modal({ title: 'Guardado para envio', icon: 'wifiOff', body: `<p>A internet caiu, mas o lançamento <b>${U.esc(desc)}</b> ficou guardado neste aparelho e será gravado automaticamente quando a conexão voltar.</p><div class="alert alert-warning">${UI.icon('alert')}<span>Não lance de novo: o sistema reconhece a mesma operação e não duplica.</span></div>`, actions: [{ label: 'Entendi', value: null, cls: 'btn-primary' }] });
      void snapshot;
      return;
    }
    if (j.wa && !j.wa.ok) UI.toast(`Comprovante NÃO foi enviado no WhatsApp: ${j.wa.erro}.`, 'err');
    this.autoAcoes(j.venda, Fiados.itens(j.venda.id));
  },

  /** Depois de confirmar: envia no WhatsApp do cliente e imprime, sem perguntar. */
  waModo() { const c = Store.config; return c.waModo || (U.isTrue(c.autoWhatsapp ?? 'true') ? 'manual' : 'off'); },

  autoAcoes(venda, itens) {
    const cfg = Store.config;
    const c = venda.clienteId ? Fiados.cliente(venda.clienteId) : null;
    const temFone = c && U.digits(c.telefone).length >= 10;
    const modo = this.waModo();
    const querWa = modo === 'manual' && temFone;
    const auto = modo === 'api' && temFone;
    const querPr = U.isTrue(cfg.autoImprimir ?? 'true');
    const imprimir = () => Printer.cupom(this.cupomHtml(venda, itens));
    const fiado = venda.forma === 'fiado';
    const troco = !fiado && U.num(venda.troco) > 0 ? ` · troco ${U.money(venda.troco)}` : '';
    UI.toast(`${fiado ? 'Fiado lançado' : 'Venda concluída'}: ${U.money(venda.total)}${troco}${querWa ? ' · abrindo WhatsApp' : auto ? ' · WhatsApp enviado automaticamente' : ''}${querPr ? ' · imprimindo' : ''}`);
    if (querWa) {
      const app = U.abrirWa(c.telefone, this.textoWhats(venda, itens));
      if (querPr && app) {
        // imprime só quando a tela do sistema voltar a ficar na frente (imprimir com o WhatsApp
        // na frente deixava a tela branca ao voltar, principalmente em tela cheia/F11)
        let saiu = false, feito = false;
        const go = () => { if (feito) return; feito = true; window.removeEventListener('blur', onBlur); window.removeEventListener('focus', onFocus); setTimeout(imprimir, 500); };
        const onBlur = () => { saiu = true; };
        const onFocus = () => { if (saiu) go(); };
        window.addEventListener('blur', onBlur);
        window.addEventListener('focus', onFocus);
        setTimeout(() => { if (!saiu) go(); }, 2500); // o WhatsApp não abriu: imprime mesmo assim
      } else if (querPr) {
        let feito = false;
        const go = () => { if (feito) return; feito = true; document.removeEventListener('visibilitychange', vis); setTimeout(imprimir, 350); };
        const vis = () => { if (document.visibilityState === 'visible') go(); };
        document.addEventListener('visibilitychange', vis);
        setTimeout(() => { if (document.visibilityState === 'visible') go(); }, 2500);
      }
    } else if (querPr) imprimir();
  },

  /** Monta a venda no aparelho. Retorna null se houver exceção (limite, bloqueio, vencido, estoque): aí grava aguardando o servidor. */
  montarLocal(payload, c) {
    const cfg = Store.config;
    const data = U.localIso();
    const itens = [];
    const baixa = { p: {}, i: {} };
    for (let idx = 0; idx < payload.itens.length; idx++) {
      const it = payload.itens[idx];
      const iid = `${payload.id}-${idx + 1}`;
      if (it.avulso) { itens.push({ id: iid, vendaId: payload.id, data, produtoId: '', nome: it.descricao, quantidade: it.quantidade, unidade: 'un', preco: it.preco, total: U.r2(it.preco * it.quantidade), cmv: 0, avulso: 'true', justificativa: it.justificativa }); continue; }
      const p = Store.data.Produtos.find((x) => x.id === it.produtoId);
      if (!p || !U.isTrue(p.ativo)) return null;
      if (p.tipo === 'fabricado' && U.estoqueAtivo()) {
        if (!Store.isAdmin()) { /* funcionário não tem fichas: estoque de insumos é conferido no servidor */ }
        else {
          for (const f of Estoque.ficha(p.id)) {
            const i = Estoque.insumo(f.insumoId);
            if (!i) continue;
            baixa.i[i.id] = (baixa.i[i.id] || 0) + Estoque.convert(f.quantidade, f.unidade, i.unidade) * it.quantidade;
          }
        }
      } else if (U.estoqueAtivo()) baixa.p[p.id] = (baixa.p[p.id] || 0) + U.num(it.quantidade);
      itens.push({ id: iid, vendaId: payload.id, data, produtoId: p.id, nome: p.nome, quantidade: it.quantidade, unidade: p.unidade || 'un', preco: U.num(p.preco), total: U.r2(U.num(p.preco) * it.quantidade), cmv: U.r2((Store.isAdmin() ? Estoque.custoUnitario(p) : 0) * it.quantidade), avulso: '', justificativa: '' });
    }
    const prods = []; const ins = [];
    for (const [id, q] of Object.entries(baixa.p)) { const p = Store.data.Produtos.find((x) => x.id === id); if (U.num(p.estoque) < q - 1e-9) return null; prods.push({ ...p, estoque: U.round(U.num(p.estoque) - q, 4) }); }
    for (const [id, q] of Object.entries(baixa.i)) { const i = Estoque.insumo(id); if (U.num(i.estoque) < q - 1e-9) return null; ins.push({ ...i, estoque: U.round(U.num(i.estoque) - q, 4) }); }
    const subtotal = U.r2(itens.reduce((s, i) => s + i.total, 0));
    const total = U.r2(subtotal - payload.desconto);
    let vencimento = '';
    if (payload.forma === 'fiado') {
      if (!U.isTrue(c.ativo)) return null;
      vencimento = U.vencimento(data, c);
    }
    const f = Store.forma(payload.forma);
    const pg = payload.pagamento || {};
    const taxa = payload.forma === 'fiado' ? 0 : U.r2(total * U.num(f.taxa) / 100);
    const recebido = payload.forma === 'fiado' ? 0 : (f.tipo === 'dinheiro' ? U.r2(U.num(pg.recebido) || total) : total);
    const venda = {
      id: payload.id, data, clienteId: payload.clienteId || '', forma: payload.forma, subtotal, desconto: payload.desconto, total, taxa, liquido: U.r2(total - taxa),
      cmv: U.r2(itens.reduce((s, i) => s + U.num(i.cmv), 0)), recebido, troco: f.tipo === 'dinheiro' ? U.r2(recebido - total) : 0, vencimento,
      transacao: pg.transacao || '', obs: payload.obs || '', operador: (Auth.user() || {}).email, status: 'ATIVA', autorizadoPor: ''
    };
    return { venda, itens, prods, ins };
  },

  async posVenda(venda, itens) {
    const c = venda.clienteId ? Fiados.cliente(venda.clienteId) : null;
    const fiado = venda.forma === 'fiado';
    await UI.modal({
      title: fiado ? 'Fiado lançado' : 'Venda concluída', icon: 'check',
      body: `<div class="big-value">${U.money(venda.total)}<small>${U.esc(Store.forma(venda.forma).nome)}${c ? ' · ' + U.esc(c.nome) : ''}</small></div>
        ${venda.forma !== 'fiado' && U.num(venda.troco) > 0 ? `<div class="troco-box mb"><span>Troco</span><span>${U.money(venda.troco)}</span></div>` : ''}
        ${fiado && c ? `<div class="stat-row"><div class="stat"><span>Saldo do cliente</span><b>${U.money(Fiados.saldo(c.id))}</b></div><div class="stat"><span>Vencimento</span><b>${venda.vencimento ? U.fmtDate(venda.vencimento) : '—'}</b></div></div>` : ''}
        ${venda.autorizadoPor ? `<div class="alert alert-warning mt">${UI.icon('key')}<span>Exceção autorizada por ${U.esc(Store.usuarioNome(venda.autorizadoPor))}.</span></div>` : ''}`,
      actions: [
        { label: 'Comprovante', value: 'p', icon: 'printer', keepOpen: true },
        ...(c || !fiado ? [{ label: 'WhatsApp', value: 'w', icon: 'whatsapp', keepOpen: true }] : []),
        { label: 'Nova venda', value: null, cls: 'btn-primary' }
      ],
      onAction: async (v) => {
        if (v === 'p') this.imprimirCupom(venda, itens);
        if (v === 'w') await this.whatsapp(venda, itens);
      }
    });
  },

  cupomHtml(venda, itens) {
    const c = venda.clienteId ? Fiados.cliente(venda.clienteId) : null;
    const fiado = venda.forma === 'fiado';
    let h = Printer.header();
    h += `<div class="c-center c-bold">${fiado ? 'COMPROVANTE DE COMPRA — FIADO' : 'CUPOM NÃO FISCAL'}</div>`;
    h += Printer.row(`Nº ${U.shortId(venda.id)}`, U.fmtDateTime(venda.data));
    h += Printer.row('Atendente', U.esc(Store.usuarioNome(venda.operador)));
    if (venda.status === 'CANCELADA') h += `<div class="c-center c-bold">*** CANCELADO em ${U.fmtDateTime(venda.canceladoEm)} ***</div>`;
    h += '<div class="c-sep"></div>';
    itens.forEach((i) => {
      h += `<div class="c-item">${U.esc(i.nome)}${U.isTrue(i.avulso) || i.avulso === 'true' ? ' (avulso)' : ''}</div>`;
      h += Printer.row(`${U.qty(i.quantidade)} ${U.esc(i.unidade)} × ${U.money(i.preco)}`, U.money(i.total));
    });
    h += '<div class="c-sep"></div>' + Printer.row('Subtotal', U.money(venda.subtotal));
    if (U.num(venda.desconto)) h += Printer.row('Desconto', '−' + U.money(venda.desconto));
    h += `<div class="c-row c-total"><span>TOTAL</span><span>${U.money(venda.total)}</span></div>`;
    h += Printer.row('Pagamento', U.esc(Store.forma(venda.forma).nome));
    if (!fiado && Store.forma(venda.forma).tipo === 'dinheiro') h += Printer.row('Recebido', U.money(venda.recebido)) + Printer.row('Troco', U.money(venda.troco));
    if (venda.transacao) h += Printer.row('Transação', U.esc(venda.transacao));
    if (c) {
      h += '<div class="c-sep"></div>' + Printer.row('Cliente', U.esc(c.nome));
      if (fiado) {
        const saldo = Fiados.saldo(c.id);
        h += Printer.row('Vencimento', venda.vencimento ? U.fmtDate(venda.vencimento) : '—') + Printer.row('Saldo devedor atual', U.money(saldo));
        if (Store.config.pixChave && saldo > 0) {
          try { const qr = PaymentService.Pix.qrDataUrl(PaymentService.Pix.fromEmpresa(saldo, 'CAD' + c.id), 170); if (qr) h += `<div class="c-center"><div>Pague via PIX</div><img class="c-qr" src="${qr}" alt=""></div>`; } catch (e) { /* sem chave */ }
        }
        h += '<div class="c-sign">_____________________________<br>Assinatura do cliente</div>';
      }
    }
    if (Store.config.mensagemCupom) h += `<div class="c-sep"></div><div class="c-center">${U.esc(Store.config.mensagemCupom)}</div>`;
    return h + Printer.footer();
  },

  imprimirCupom(venda, itens) { Printer.comprovante(this.cupomHtml(venda, itens || Fiados.itens(venda.id)), `comprovante-${U.shortId(venda.id)}-${String(venda.data).slice(0, 10)}`); },

  textoWhats(venda, itens) {
    const c = venda.clienteId ? Fiados.cliente(venda.clienteId) : null;
    const loja = Fiados.nomeLoja();
    const fiado = venda.forma === 'fiado';
    let t = `*${loja}* — ${fiado ? 'Comprovante de compra no fiado' : 'Recibo de compra'}\nNº ${U.shortId(venda.id)} · ${U.fmtDateTime(venda.data)}\n\n`;
    t += itens.map((i) => `• ${U.qty(i.quantidade)} ${i.unidade} ${i.nome} — ${U.money(i.total)}`).join('\n');
    if (U.num(venda.desconto)) t += `\nDesconto: −${U.money(venda.desconto)}`;
    t += `\n*Total: ${U.money(venda.total)}* (${Store.forma(venda.forma).nome})`;
    if (fiado && c) {
      t += `\n\nSaldo devedor atual: *${U.money(Fiados.saldo(c.id))}*`;
      if (venda.vencimento) t += `\nVencimento: ${U.fmtDate(venda.vencimento)}`;
      if (Store.config.pixChave) t += `\nPIX para pagamento: ${Store.config.pixChave}`;
    }
    t += `\n\nAtendido por ${Store.usuarioNome(venda.operador)}. ${Store.config.mensagemCupom || ''}`;
    return t;
  },

  async whatsapp(venda, itens) {
    const c = venda.clienteId ? Fiados.cliente(venda.clienteId) : null;
    let fone = c ? c.telefone : '';
    if (U.digits(fone).length < 10) {
      const r = await UI.modal({
        title: 'Enviar por WhatsApp', icon: 'whatsapp',
        body: UI.field('Celular com DDD', 'fone', '', 'type="tel" inputmode="tel" autocomplete="off"'),
        actions: [{ label: 'Cancelar', value: null }, { label: 'Abrir WhatsApp', value: 'ok', cls: 'btn-primary' }],
        validate(el) { return U.digits(el.querySelector('[name=fone]').value).length >= 10 ? '' : 'Informe o celular com DDD.'; }
      });
      if (!r) return;
      fone = r.data.fone;
    }
    const t = this.textoWhats(venda, itens);
    U.abrirWa(fone, t);
  }
};
