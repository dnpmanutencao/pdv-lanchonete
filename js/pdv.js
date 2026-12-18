/* =========================================================================
 * pdv.js — Frente de caixa: carrinho, cobrança, baixa de estoque, CMV,
 * cupom térmico e recibo por WhatsApp.
 * ========================================================================= */
const Pdv = {
  cart: [],
  desconto: 0,
  busca: '',
  categoria: '',
  view: null,

  produtosAtivos() {
    return Db.data.Produtos.filter((p) => String(p.ativo) !== 'false' && p.ativo !== false);
  },

  render(view) {
    this.view = view;
    const labels = PaymentService.LABELS;
    view.innerHTML = `
      <div class="pdv">
        <section class="card pdv-products">
          <div class="pdv-search">
            <input id="pdv-search" type="search" placeholder="Buscar produto e Enter para adicionar" value="${U.esc(this.busca)}" autocomplete="off">
          </div>
          <div id="pdv-cats" class="chips"></div>
          <div id="pdv-grid" class="grid-products"></div>
        </section>
        <aside class="card pdv-cart">
          <h3>Venda atual</h3>
          <div id="pdv-items" class="cart-items"></div>
          <label class="field inline"><span>Desconto (R$)</span>
            <input id="pdv-desc" type="number" step="0.01" min="0" inputmode="decimal" value="${this.desconto ? this.desconto.toFixed(2) : ''}"></label>
          <div class="totals">
            <div><span>Subtotal</span><b id="pdv-sub">R$ 0,00</b></div>
            <div><span>Desconto</span><b id="pdv-dsc">R$ 0,00</b></div>
            <div class="total"><span>Total</span><b id="pdv-tot">R$ 0,00</b></div>
          </div>
          <div class="pay-buttons">
            ${Object.keys(labels).map((m) => `<button class="btn pay pay-${m}" data-method="${m}">${this.icon(m)} ${labels[m]}</button>`).join('')}
          </div>
          <button id="pdv-clear" class="btn ghost full">Limpar venda</button>
        </aside>
      </div>`;

    const search = U.$('#pdv-search', view);
    search.addEventListener('input', () => { this.busca = search.value; this.renderGrid(); });
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const first = this.filtrados()[0];
        if (first) { this.add(first); search.value = ''; this.busca = ''; this.renderGrid(); }
      }
    });
    U.$('#pdv-desc', view).addEventListener('input', (e) => { this.desconto = Math.max(0, U.num(e.target.value)); this.renderTotals(); });
    U.$('#pdv-clear', view).addEventListener('click', async () => {
      if (this.cart.length && !(await UI.confirm('Limpar todos os itens da venda?', 'Limpar'))) return;
      this.limpar();
    });
    U.$$('[data-method]', view).forEach((b) => b.addEventListener('click', () => this.finalizar(b.dataset.method)));

    this.renderCats();
    this.renderGrid();
    this.renderCart();
    if (!this.produtosAtivos().length) {
      U.$('#pdv-grid', view).innerHTML = `<p class="muted">Nenhum produto cadastrado. <a href="#/estoque">Cadastre em Estoque</a>.</p>`;
    }
    setTimeout(() => search.focus(), 50);
  },

  icon(m) {
    return ({ dinheiro: '💵', pix: '⚡', debito: '💳', credito: '💳', caderneta: '📒' })[m] || '';
  },

  filtrados() {
    const q = U.stripAccents(this.busca.toLowerCase().trim());
    return this.produtosAtivos()
      .filter((p) => !this.categoria || p.categoria === this.categoria)
      .filter((p) => !q || U.stripAccents(String(p.nome).toLowerCase()).includes(q) || String(p.id).toLowerCase() === q)
      .sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  },

  renderCats() {
    const cats = [...new Set(this.produtosAtivos().map((p) => p.categoria).filter(Boolean))].sort();
    const el = U.$('#pdv-cats', this.view);
    el.innerHTML = [`<button class="chip ${!this.categoria ? 'active' : ''}" data-cat="">Todos</button>`]
      .concat(cats.map((c) => `<button class="chip ${this.categoria === c ? 'active' : ''}" data-cat="${U.esc(c)}">${U.esc(c)}</button>`)).join('');
    U.$$('[data-cat]', el).forEach((b) => b.addEventListener('click', () => { this.categoria = b.dataset.cat; this.renderCats(); this.renderGrid(); }));
  },

  renderGrid() {
    const el = U.$('#pdv-grid', this.view);
    const list = this.filtrados();
    el.innerHTML = list.map((p) => {
      const est = p.tipo === 'revenda' ? `<small class="${U.num(p.estoque) <= U.num(p.estoqueMin) ? 'warn' : 'muted'}">Est.: ${U.qty(p.estoque)} ${U.esc(p.unidade)}</small>` : `<small class="muted">Fabricado</small>`;
      return `<button class="product" data-id="${U.esc(p.id)}">
          <span class="p-name">${U.esc(p.nome)}</span>
          <span class="p-price">${U.money(p.preco)}${p.unidade === 'kg' ? '/kg' : ''}</span>${est}
        </button>`;
    }).join('') || (this.produtosAtivos().length ? '<p class="muted">Nenhum produto encontrado.</p>' : '');
    U.$$('.product', el).forEach((b) => b.addEventListener('click', () => {
      const p = Estoque.produto(b.dataset.id);
      if (p) this.add(p);
    }));
  },

  async add(p) {
    let qtd = 1;
    if (p.unidade === 'kg') {
      const r = await UI.modal({
        title: `${p.nome} — ${U.money(p.preco)}/kg`,
        body: `<label class="field"><span>Peso (kg) — ex.: 0,350</span><input name="peso" type="number" step="0.001" min="0.001" inputmode="decimal"></label>
               <p>Valor: <b data-val>${U.money(0)}</b></p>`,
        actions: [{ label: 'Cancelar', value: null }, { label: 'Adicionar', value: 'ok', cls: 'primary' }],
        onOpen(el) {
          const i = el.querySelector('[name=peso]');
          i.addEventListener('input', () => { el.querySelector('[data-val]').textContent = U.money(U.num(i.value) * U.num(p.preco)); });
        },
        validate(el) { return U.num(el.querySelector('[name=peso]').value) > 0 ? '' : 'Informe o peso.'; }
      });
      if (!r) return;
      qtd = U.round(U.num(r.data.peso), 3);
      this.cart.push({ produtoId: p.id, nome: p.nome, unidade: p.unidade, preco: U.num(p.preco), quantidade: qtd });
    } else {
      const item = this.cart.find((i) => i.produtoId === p.id);
      if (item) item.quantidade += 1;
      else this.cart.push({ produtoId: p.id, nome: p.nome, unidade: p.unidade, preco: U.num(p.preco), quantidade: 1 });
    }
    this.renderCart();
  },

  subtotal() { return U.r2(this.cart.reduce((s, i) => s + U.r2(i.preco * i.quantidade), 0)); },
  total() { return U.r2(Math.max(0, this.subtotal() - Math.min(this.desconto, this.subtotal()))); },

  renderCart() {
    const el = U.$('#pdv-items', this.view);
    if (!el) return;
    el.innerHTML = this.cart.length ? this.cart.map((i, idx) => `
      <div class="cart-item">
        <div class="ci-name">${U.esc(i.nome)}<small class="muted">${U.money(i.preco)}${i.unidade === 'kg' ? '/kg' : ''}</small></div>
        <div class="ci-qty">
          ${i.unidade === 'kg'
            ? `<input type="number" step="0.001" min="0.001" value="${i.quantidade}" data-w="${idx}" class="w-input" aria-label="Peso em kg"> kg`
            : `<button class="icon-btn" data-dec="${idx}" aria-label="Diminuir">−</button><b>${i.quantidade}</b><button class="icon-btn" data-inc="${idx}" aria-label="Aumentar">+</button>`}
        </div>
        <div class="ci-total">${U.money(i.preco * i.quantidade)}</div>
        <button class="icon-btn danger" data-del="${idx}" aria-label="Remover">✕</button>
      </div>`).join('') : '<p class="muted">Toque nos produtos para adicionar.</p>';
    U.$$('[data-inc]', el).forEach((b) => b.addEventListener('click', () => { this.cart[+b.dataset.inc].quantidade += 1; this.renderCart(); }));
    U.$$('[data-dec]', el).forEach((b) => b.addEventListener('click', () => {
      const it = this.cart[+b.dataset.dec];
      it.quantidade -= 1;
      if (it.quantidade <= 0) this.cart.splice(+b.dataset.dec, 1);
      this.renderCart();
    }));
    U.$$('[data-w]', el).forEach((inp) => inp.addEventListener('change', () => {
      const v = U.round(U.num(inp.value), 3);
      if (v > 0) this.cart[+inp.dataset.w].quantidade = v;
      this.renderCart();
    }));
    U.$$('[data-del]', el).forEach((b) => b.addEventListener('click', () => { this.cart.splice(+b.dataset.del, 1); this.renderCart(); }));
    this.renderTotals();
  },

  renderTotals() {
    if (!this.view) return;
    const sub = this.subtotal();
    const d = Math.min(this.desconto, sub);
    U.$('#pdv-sub', this.view).textContent = U.money(sub);
    U.$('#pdv-dsc', this.view).textContent = U.money(d);
    U.$('#pdv-tot', this.view).textContent = U.money(this.total());
  },

  limpar() {
    this.cart = [];
    this.desconto = 0;
    const d = U.$('#pdv-desc', this.view);
    if (d) d.value = '';
    this.renderCart();
  },

  async finalizar(method) {
    if (!this.cart.length) return UI.toast('Adicione itens à venda.', 'err');
    const subtotal = this.subtotal();
    const desconto = U.r2(Math.min(this.desconto, subtotal));
    const total = this.total();
    if (total <= 0) return UI.toast('Total da venda deve ser maior que zero.', 'err');

    let clienteId = '';
    let override = false;
    if (method === 'caderneta') {
      const esc = await Caderneta.escolherCliente(total);
      if (!esc) return;
      clienteId = esc.clienteId;
      override = esc.override;
    }

    let faltas;
    try { faltas = Estoque.verificar(this.cart); }
    catch (e) { return UI.toast(e.message, 'err'); }
    if (faltas.length && !(await UI.confirm('Estoque insuficiente:\n\n' + faltas.join('\n') + '\n\nVender assim mesmo? (o estoque ficará negativo)', 'Vender mesmo assim'))) return;

    const saleId = U.uid('V');
    let pag;
    try {
      pag = await PaymentService.charge(method, { amount: total, clienteId, override, saleId });
    } catch (e) {
      return UI.toast(e.message, 'err');
    }
    if (!pag) return;

    const data = U.localIso();
    const itens = this.cart.map((i) => {
      const p = Estoque.produto(i.produtoId);
      const custoUn = p ? Estoque.custoUnitario(p) : 0;
      return {
        vendaId: saleId, data, produtoId: i.produtoId, nome: i.nome,
        quantidade: i.quantidade, unidade: i.unidade, preco: i.preco,
        total: U.r2(i.preco * i.quantidade), cmv: U.r2(custoUn * i.quantidade)
      };
    });
    const cmv = U.r2(itens.reduce((s, i) => s + i.cmv, 0));
    const venda = {
      id: saleId, data, clienteId, forma: method,
      subtotal, desconto, bruto: total, taxa: pag.taxa, liquido: pag.liquido, cmv,
      recebido: method === 'dinheiro' ? pag.recebido : (method === 'caderneta' ? 0 : total),
      troco: pag.troco, vencimento: pag.vencimento,
      transacao: pag.transacao + (pag.parcelas > 1 ? ` ${pag.parcelas}x` : ''),
      operador: (App.user && App.user.email) || ''
    };

    UI.loading('Salvando venda na planilha...');
    try {
      Estoque.baixar(this.cart);
      await Db.append('Vendas', [venda]);
      await Db.append('Itens', itens);
      if (method === 'caderneta') {
        await Db.append('Caderneta', [{
          id: U.uid('C'), data, clienteId, tipo: 'DEBITO', valor: total, taxa: 0, vendaId: saleId,
          vencimento: pag.vencimento, forma: 'caderneta', comprovante: '', obs: `Venda ${U.shortId(saleId)}`
        }]);
      }
      await Db.save('Produtos', 'Insumos');
    } catch (e) {
      UI.loading(false);
      await UI.modal({
        title: 'Erro ao salvar',
        body: `<p class="error-text">${U.esc(e.message)}</p><p>A venda pode ter sido salva parcialmente. Use ⟳ (recarregar) e confira a planilha antes de repetir.</p>`
      });
      return;
    }
    UI.loading(false);
    this.limpar();
    this.renderGrid();
    await this.posVenda(venda, itens);
  },

  async posVenda(venda, itens) {
    const cli = venda.clienteId ? Caderneta.cliente(venda.clienteId) : null;
    const troco = venda.forma === 'dinheiro' && venda.troco > 0 ? `<p class="big-value">Troco: ${U.money(venda.troco)}</p>` : '';
    const prazo = venda.forma === 'caderneta' ? `<p>Cliente: <b>${U.esc(cli ? cli.nome : '')}</b> — vencimento <b>${U.fmtDate(venda.vencimento)}</b><br>Saldo devedor: <b>${U.money(Caderneta.saldo(venda.clienteId))}</b></p>` : '';
    if (venda.forma === 'caderneta') this.imprimirCupom(venda, itens);
    const r = await UI.modal({
      title: 'Venda concluída ✔',
      body: `<p>${PaymentService.LABELS[venda.forma]} — <b>${U.money(venda.bruto)}</b></p>${troco}${prazo}`,
      actions: [
        { label: 'Nova venda', value: null, cls: 'primary' },
        { label: '🧾 Imprimir cupom', value: 'print', keepOpen: true },
        { label: '📲 WhatsApp', value: 'wa', keepOpen: true }
      ],
      onAction: async (value) => {
        if (value === 'print') this.imprimirCupom(venda, itens);
        if (value === 'wa') await this.enviarWhatsApp(venda, itens);
      }
    });
    return r;
  },

  cupomHtml(venda, itens) {
    const e = App.empresa();
    const cli = venda.clienteId ? Caderneta.cliente(venda.clienteId) : null;
    let html = Printer.header();
    html += `<div class="c-center c-bold">CUPOM NÃO FISCAL</div>`;
    html += Printer.row(`Venda ${U.shortId(venda.id)}`, U.fmtDateTime(venda.data));
    html += '<div class="c-sep"></div>';
    itens.forEach((i) => {
      html += `<div class="c-item">${U.esc(i.nome)}</div>`;
      html += Printer.row(`${U.qty(i.quantidade)} ${U.esc(i.unidade)} x ${U.money(i.preco)}`, U.money(i.total));
    });
    html += '<div class="c-sep"></div>';
    html += Printer.row('Subtotal', U.money(venda.subtotal));
    if (U.num(venda.desconto) > 0) html += Printer.row('Desconto', '-' + U.money(venda.desconto));
    html += `<div class="c-row c-total"><span>TOTAL</span><span>${U.money(venda.bruto)}</span></div>`;
    html += Printer.row('Pagamento', PaymentService.LABELS[venda.forma]);
    if (venda.forma === 'dinheiro') {
      html += Printer.row('Recebido', U.money(venda.recebido));
      html += Printer.row('Troco', U.money(venda.troco));
    }
    if (venda.transacao) html += Printer.row('Transação', U.esc(venda.transacao));
    if (venda.forma === 'caderneta' && cli) {
      const saldo = Caderneta.saldo(cli.id);
      html += '<div class="c-sep"></div>';
      html += Printer.row('Cliente', U.esc(cli.nome));
      html += Printer.row('Vencimento', U.fmtDate(venda.vencimento));
      html += Printer.row('Saldo devedor', U.money(saldo));
      html += Printer.row('Limite disponível', U.money(Math.max(0, U.num(cli.limite) - saldo)));
      if (e.pixChave) {
        try {
          const qr = PaymentService.Pix.qrDataUrl(PaymentService.Pix.fromEmpresa(saldo, 'CAD' + cli.id), 160);
          if (qr) html += `<div class="c-center"><div>Pague via PIX:</div><img class="c-qr" src="${qr}" alt="PIX"></div>`;
        } catch (err) { /* sem chave válida: sem QR */ }
      }
      html += '<div class="c-sign">_____________________________<br>Assinatura do cliente</div>';
    }
    html += `<div class="c-sep"></div><div class="c-center">${U.esc(e.mensagemCupom)}</div>`;
    return html;
  },

  imprimirCupom(venda, itens) { Printer.print(this.cupomHtml(venda, itens)); },

  async enviarWhatsApp(venda, itens) {
    const cli = venda.clienteId ? Caderneta.cliente(venda.clienteId) : null;
    let fone = cli ? cli.telefone : '';
    if (!U.digits(fone)) {
      const r = await UI.modal({
        title: 'Enviar recibo por WhatsApp',
        body: '<label class="field"><span>Celular com DDD</span><input name="fone" type="tel" inputmode="tel" placeholder="(11) 91234-5678"></label>',
        actions: [{ label: 'Cancelar', value: null }, { label: 'Abrir WhatsApp', value: 'ok', cls: 'primary' }],
        validate(el) { return U.digits(el.querySelector('[name=fone]').value).length >= 10 ? '' : 'Informe o celular com DDD.'; }
      });
      if (!r) return;
      fone = r.data.fone;
    }
    const e = App.empresa();
    const linhas = itens.map((i) => `• ${U.qty(i.quantidade)} ${i.unidade} ${i.nome} — ${U.money(i.total)}`).join('\n');
    let txt = `*${e.nome}*\nRecibo da venda ${U.shortId(venda.id)} — ${U.fmtDateTime(venda.data)}\n\n${linhas}\n`;
    if (U.num(venda.desconto) > 0) txt += `Desconto: -${U.money(venda.desconto)}\n`;
    txt += `*Total: ${U.money(venda.bruto)}*\nPagamento: ${PaymentService.LABELS[venda.forma]}\n`;
    if (venda.forma === 'caderneta' && cli) {
      txt += `\nCompra registrada na caderneta.\nVencimento: *${U.fmtDate(venda.vencimento)}*\nSaldo devedor: *${U.money(Caderneta.saldo(cli.id))}*\n`;
      if (e.pixChave) txt += `Chave PIX para pagamento: ${e.pixChave}\n`;
    }
    txt += `\n${e.mensagemCupom}`;
    window.open(U.waLink(fone, txt), '_blank', 'noopener');
  }
};
