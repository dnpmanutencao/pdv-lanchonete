/* =========================================================================
 * relatorios.js — Caixa por forma de pagamento, estoque baixo, curva ABC,
 * despesas e DRE:
 *   Receita Bruta − Taxas = Receita Líquida − CMV = Lucro Bruto
 *   − Despesas = Resultado Líquido
 * ========================================================================= */
const Relatorios = {
  de: '',
  ate: '',
  aba: 'dre',
  view: null,

  inPeriod(d) {
    const s = String(d || '').slice(0, 10);
    return s >= this.de && s <= this.ate;
  },

  render(view) {
    this.view = view;
    if (!this.de) { this.de = U.today().slice(0, 8) + '01'; this.ate = U.today(); }
    const abas = { dre: 'DRE', caixa: 'Caixa', estoque: 'Estoque baixo', abc: 'Curva ABC', despesas: 'Despesas' };
    view.innerHTML = `
      <div class="page-head">
        <h2>📊 Relatórios</h2>
        <div class="period">
          <label>De <input type="date" data-de value="${this.de}"></label>
          <label>Até <input type="date" data-ate value="${this.ate}"></label>
          <button class="btn small" data-p="hoje">Hoje</button>
          <button class="btn small" data-p="mes">Mês</button>
          <button class="btn small" data-p="mesant">Mês anterior</button>
        </div>
      </div>
      <div class="tabs">${Object.entries(abas).map(([k, v]) => `<button class="tab ${this.aba === k ? 'active' : ''}" data-aba="${k}">${v}</button>`).join('')}</div>
      <div data-content></div>`;
    U.$('[data-de]', view).addEventListener('change', (e) => { this.de = e.target.value || this.de; this.renderContent(); });
    U.$('[data-ate]', view).addEventListener('change', (e) => { this.ate = e.target.value || this.ate; this.renderContent(); });
    U.$$('[data-p]', view).forEach((b) => b.addEventListener('click', () => {
      const t = U.today();
      if (b.dataset.p === 'hoje') { this.de = t; this.ate = t; }
      if (b.dataset.p === 'mes') { this.de = t.slice(0, 8) + '01'; this.ate = t; }
      if (b.dataset.p === 'mesant') {
        const d = new Date(t.slice(0, 7) + '-01T12:00:00'); d.setDate(0);
        const fim = U.localIso(d).slice(0, 10);
        this.de = fim.slice(0, 8) + '01'; this.ate = fim;
      }
      this.render(view);
    }));
    U.$$('[data-aba]', view).forEach((b) => b.addEventListener('click', () => { this.aba = b.dataset.aba; this.render(view); }));
    this.renderContent();
  },

  renderContent() {
    const el = U.$('[data-content]', this.view);
    if (this.de > this.ate) { el.innerHTML = '<p class="error-text">Data inicial maior que a final.</p>'; return; }
    el.innerHTML = this[this.aba]();
    if (this.aba === 'despesas') this.bindDespesas(el);
    const exp = U.$('[data-csv]', el);
    if (exp) exp.addEventListener('click', () => this.exportCsv(exp.dataset.csv));
  },

  vendas() { return Db.data.Vendas.filter((v) => this.inPeriod(v.data)); },
  pagamentos() { return Db.data.Caderneta.filter((l) => l.tipo === 'PAGAMENTO' && this.inPeriod(l.data)); },
  despesasPeriodo() { return Db.data.Despesas.filter((d) => this.inPeriod(d.data)).sort((a, b) => String(b.data).localeCompare(String(a.data))); },

  calcDre() {
    const vs = this.vendas();
    const receitaBruta = U.r2(vs.reduce((s, v) => s + U.num(v.bruto), 0));
    const taxasVendas = vs.reduce((s, v) => s + U.num(v.taxa), 0);
    const taxasCaderneta = this.pagamentos().reduce((s, p) => s + U.num(p.taxa), 0);
    const taxas = U.r2(taxasVendas + taxasCaderneta);
    const receitaLiquida = U.r2(receitaBruta - taxas);
    const cmv = U.r2(vs.reduce((s, v) => s + U.num(v.cmv), 0));
    const lucroBruto = U.r2(receitaLiquida - cmv);
    const despesas = U.r2(this.despesasPeriodo().reduce((s, d) => s + U.num(d.valor), 0));
    const resultado = U.r2(lucroBruto - despesas);
    const descontos = U.r2(vs.reduce((s, v) => s + U.num(v.desconto), 0));
    return { receitaBruta, taxas, receitaLiquida, cmv, lucroBruto, despesas, resultado, descontos, qtdVendas: vs.length, ticket: vs.length ? U.r2(receitaBruta / vs.length) : 0 };
  },

  pct(v, base) { return base ? (v / base * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—'; },

  dre() {
    const d = this.calcDre();
    const line = (label, v, cls = '', sinal = '') => `<tr class="${cls}"><td>${label}</td><td class="r">${sinal}${U.money(Math.abs(v))}</td><td class="r muted">${this.pct(v, d.receitaBruta)}</td></tr>`;
    return `
      <div class="kpis">
        <div class="kpi"><span>Vendas</span><b>${d.qtdVendas}</b></div>
        <div class="kpi"><span>Ticket médio</span><b>${U.money(d.ticket)}</b></div>
        <div class="kpi"><span>Margem bruta</span><b>${this.pct(d.lucroBruto, d.receitaBruta)}</b></div>
        <div class="kpi ${d.resultado < 0 ? 'warn' : 'ok'}"><span>Resultado</span><b>${U.money(d.resultado)}</b></div>
      </div>
      <div class="card">
        <h3>DRE — ${U.fmtDate(this.de)} a ${U.fmtDate(this.ate)}</h3>
        <table class="table dre">
          <thead><tr><th>Conta</th><th class="r">Valor</th><th class="r">% Receita</th></tr></thead>
          <tbody>
            ${line('Receita Bruta de Vendas', d.receitaBruta, 'b')}
            ${line('(−) Taxas de pagamento (cartão/PIX)', d.taxas, 'neg', '− ')}
            ${line('(=) Receita Líquida', d.receitaLiquida, 'b sub')}
            ${line('(−) CMV — Custo da Mercadoria Vendida', d.cmv, 'neg', '− ')}
            ${line('(=) Lucro Bruto', d.lucroBruto, 'b sub')}
            ${line('(−) Despesas operacionais', d.despesas, 'neg', '− ')}
            <tr class="b total ${d.resultado < 0 ? 'neg' : 'pos'}"><td>(=) Resultado Líquido</td><td class="r">${d.resultado < 0 ? '− ' : ''}${U.money(Math.abs(d.resultado))}</td><td class="r">${this.pct(d.resultado, d.receitaBruta)}</td></tr>
          </tbody>
        </table>
        <p class="muted small">Receita Bruta já considera descontos concedidos (${U.money(d.descontos)}). Vendas na caderneta entram na receita na data da venda; taxas de recebimento da caderneta entram na data do pagamento.</p>
        <button class="btn small" data-csv="dre">Exportar CSV</button>
      </div>`;
  },

  calcCaixa() {
    const formas = {};
    const add = (f, k, v) => { formas[f] = formas[f] || { vendas: 0, qtd: 0, recebCaderneta: 0, taxa: 0, despesas: 0 }; formas[f][k] += v; };
    this.vendas().forEach((v) => {
      if (v.forma === 'caderneta') { add('caderneta', 'vendas', U.num(v.bruto)); add('caderneta', 'qtd', 1); return; }
      add(v.forma, 'vendas', U.num(v.bruto)); add(v.forma, 'qtd', 1); add(v.forma, 'taxa', U.num(v.taxa));
    });
    this.pagamentos().forEach((p) => { add(p.forma, 'recebCaderneta', U.num(p.valor)); add(p.forma, 'taxa', U.num(p.taxa)); });
    this.despesasPeriodo().forEach((d) => add(d.forma || 'dinheiro', 'despesas', U.num(d.valor)));
    return formas;
  },

  caixa() {
    const f = this.calcCaixa();
    const ordem = ['dinheiro', 'pix', 'debito', 'credito'];
    let tE = 0, tT = 0, tD = 0;
    const rows = ordem.map((k) => {
      const x = f[k] || { vendas: 0, qtd: 0, recebCaderneta: 0, taxa: 0, despesas: 0 };
      const entradas = x.vendas + x.recebCaderneta;
      tE += entradas; tT += x.taxa; tD += x.despesas;
      return `<tr><td>${PaymentService.LABELS[k]}</td><td class="r">${x.qtd}</td><td class="r">${U.money(x.vendas)}</td><td class="r">${U.money(x.recebCaderneta)}</td><td class="r">${U.money(entradas)}</td><td class="r neg">${U.money(x.taxa)}</td><td class="r neg">${U.money(x.despesas)}</td><td class="r b">${U.money(entradas - x.taxa - x.despesas)}</td></tr>`;
    }).join('');
    const cad = f.caderneta || { vendas: 0, qtd: 0 };
    const din = f.dinheiro || { vendas: 0, recebCaderneta: 0, despesas: 0 };
    return `
      <div class="kpis">
        <div class="kpi"><span>Entradas</span><b>${U.money(tE)}</b></div>
        <div class="kpi"><span>Dinheiro na gaveta*</span><b>${U.money(din.vendas + din.recebCaderneta - din.despesas)}</b></div>
        <div class="kpi"><span>Vendido na caderneta</span><b>${U.money(cad.vendas)}</b></div>
        <div class="kpi"><span>Taxas</span><b>${U.money(tT)}</b></div>
      </div>
      <div class="card">
        <h3>Caixa por forma de pagamento</h3>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Forma</th><th class="r">Qtd vendas</th><th class="r">Vendas à vista</th><th class="r">Receb. caderneta</th><th class="r">Entradas</th><th class="r">Taxas</th><th class="r">Despesas pagas</th><th class="r">Saldo</th></tr></thead>
          <tbody>${rows}</tbody>
          <tfoot><tr class="b"><td>Total</td><td></td><td></td><td></td><td class="r">${U.money(tE)}</td><td class="r">${U.money(tT)}</td><td class="r">${U.money(tD)}</td><td class="r">${U.money(tE - tT - tD)}</td></tr></tfoot>
        </table></div>
        <p class="muted small">* Dinheiro na gaveta = vendas em dinheiro + recebimentos em dinheiro − despesas pagas em dinheiro (sem fundo de troco). Vendas na caderneta (${cad.qtd}) não entram no caixa até serem recebidas.</p>
        <button class="btn small" data-csv="caixa">Exportar CSV</button>
      </div>`;
  },

  estoque() {
    const prods = Db.data.Produtos.filter((p) => p.tipo === 'revenda' && String(p.ativo) !== 'false' && U.num(p.estoque) <= U.num(p.estoqueMin));
    const ins = Db.data.Insumos.filter((i) => U.num(i.estoque) <= U.num(i.estoqueMin));
    const tr = (nome, tipo, est, min, un) => `<tr><td>${U.esc(nome)}</td><td>${tipo}</td><td class="r ${U.num(est) <= 0 ? 'neg b' : 'warn'}">${U.qty(est)} ${U.esc(un)}</td><td class="r">${U.qty(min)} ${U.esc(un)}</td><td class="r">${U.qty(Math.max(0, U.num(min) - U.num(est)))} ${U.esc(un)}</td></tr>`;
    const rows = prods.map((p) => tr(p.nome, 'Produto revenda', p.estoque, p.estoqueMin, p.unidade))
      .concat(ins.map((i) => tr(i.nome, 'Insumo', i.estoque, i.estoqueMin, i.unidade))).join('');
    return `<div class="card">
      <h3>Itens com estoque baixo (≤ mínimo)</h3>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Item</th><th>Tipo</th><th class="r">Estoque</th><th class="r">Mínimo</th><th class="r">Repor (mín.)</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5" class="muted">Nenhum item abaixo do mínimo. 👍</td></tr>'}</tbody>
      </table></div>
      <p class="muted small">Estoque baixo considera a posição atual, independente do período.</p>
    </div>`;
  },

  calcAbc() {
    const ids = new Set(this.vendas().map((v) => String(v.id)));
    const map = {};
    Db.data.Itens.filter((i) => ids.has(String(i.vendaId))).forEach((i) => {
      const k = i.produtoId;
      map[k] = map[k] || { produtoId: k, nome: i.nome, unidade: i.unidade, qtd: 0, receita: 0, cmv: 0 };
      map[k].qtd += U.num(i.quantidade); map[k].receita += U.num(i.total); map[k].cmv += U.num(i.cmv);
    });
    const list = Object.values(map).sort((a, b) => b.receita - a.receita);
    const total = list.reduce((s, x) => s + x.receita, 0);
    let acc = 0;
    list.forEach((x) => {
      const antes = acc;
      acc += x.receita;
      x.part = total ? x.receita / total * 100 : 0;
      x.acum = total ? acc / total * 100 : 0;
      x.classe = total && antes / total * 100 < 80 ? 'A' : (total && antes / total * 100 < 95 ? 'B' : 'C');
      x.margem = x.receita - x.cmv;
    });
    return { list, total };
  },

  abc() {
    const { list, total } = this.calcAbc();
    const cnt = { A: 0, B: 0, C: 0 };
    list.forEach((x) => cnt[x.classe]++);
    const rows = list.map((x, i) => `<tr>
      <td>${i + 1}</td><td><span class="badge abc-${x.classe}">${x.classe}</span></td><td>${U.esc(x.nome)}</td>
      <td class="r">${U.qty(x.qtd)} ${U.esc(x.unidade)}</td><td class="r">${U.money(x.receita)}</td>
      <td class="r">${x.part.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</td><td class="r">${x.acum.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</td>
      <td class="r">${U.money(x.cmv)}</td><td class="r ${x.margem < 0 ? 'neg' : ''}">${U.money(x.margem)}</td></tr>`).join('');
    return `
      <div class="kpis">
        <div class="kpi"><span>Faturamento</span><b>${U.money(total)}</b></div>
        <div class="kpi"><span>Classe A</span><b>${cnt.A} itens</b></div>
        <div class="kpi"><span>Classe B</span><b>${cnt.B} itens</b></div>
        <div class="kpi"><span>Classe C</span><b>${cnt.C} itens</b></div>
      </div>
      <div class="card">
        <h3>Curva ABC por faturamento</h3>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>#</th><th>Classe</th><th>Produto</th><th class="r">Qtd</th><th class="r">Receita</th><th class="r">Part.</th><th class="r">Acum.</th><th class="r">CMV</th><th class="r">Margem</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="9" class="muted">Sem vendas no período.</td></tr>'}</tbody>
        </table></div>
        <p class="muted small">A = itens que somam os primeiros 80% do faturamento; B = até 95%; C = restante.</p>
        <button class="btn small" data-csv="abc">Exportar CSV</button>
      </div>`;
  },

  despesas() {
    const ds = this.despesasPeriodo();
    const total = ds.reduce((s, d) => s + U.num(d.valor), 0);
    const porCat = {};
    ds.forEach((d) => { porCat[d.categoria || 'Outros'] = (porCat[d.categoria || 'Outros'] || 0) + U.num(d.valor); });
    const cats = window.APP_CONFIG.EXPENSE_CATEGORIES;
    return `
      <div class="card">
        <h3>Nova despesa</h3>
        <form data-form class="form-inline">
          ${UI.field('Data', 'data', U.today(), 'type="date" required')}
          ${UI.field('Descrição', 'descricao', '', 'required')}
          ${UI.select('Categoria', 'categoria', cats.map((c) => [c, c]), 'Outros')}
          ${UI.field('Valor (R$)', 'valor', '', 'type="number" step="0.01" min="0.01" required')}
          ${UI.select('Pago com', 'forma', window.APP_CONFIG.RECEIVE_METHODS.map((m) => [m, PaymentService.LABELS[m]]), 'dinheiro')}
          <button class="btn primary" type="submit">Lançar</button>
        </form>
      </div>
      <div class="grid-2col">
        <div class="card">
          <h3>Despesas no período — ${U.money(total)}</h3>
          <div class="table-wrap"><table class="table">
            <thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Forma</th><th class="r">Valor</th><th></th></tr></thead>
            <tbody>${ds.map((d) => `<tr><td>${U.fmtDate(d.data)}</td><td>${U.esc(d.descricao)}</td><td>${U.esc(d.categoria)}</td><td>${U.esc(PaymentService.LABELS[d.forma] || d.forma)}</td><td class="r">${U.money(d.valor)}</td><td><button class="icon-btn danger" data-del="${U.esc(d.id)}" aria-label="Excluir">✕</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">Nenhuma despesa no período.</td></tr>'}</tbody>
          </table></div>
        </div>
        <div class="card">
          <h3>Por categoria</h3>
          <table class="table">${Object.entries(porCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => `<tr><td>${U.esc(c)}</td><td class="r">${U.money(v)}</td><td class="r muted">${this.pct(v, total)}</td></tr>`).join('') || '<tr><td class="muted">—</td></tr>'}</table>
          <button class="btn small" data-csv="despesas">Exportar CSV</button>
        </div>
      </div>`;
  },

  bindDespesas(el) {
    U.$('[data-form]', el).addEventListener('submit', async (e) => {
      e.preventDefault();
      const d = UI.formValues(e.target);
      const valor = U.r2(U.num(d.valor));
      if (!d.descricao.trim() || valor <= 0 || !d.data) return UI.toast('Preencha data, descrição e valor.', 'err');
      Db.data.Despesas.push({ id: U.uid('D'), data: d.data, descricao: d.descricao.trim(), categoria: d.categoria, valor, forma: d.forma });
      await App.persist(['Despesas'], 'Despesa lançada.');
      this.renderContent();
    });
    U.$$('[data-del]', el).forEach((b) => b.addEventListener('click', async () => {
      const d = Db.data.Despesas.find((x) => String(x.id) === b.dataset.del);
      if (!d || !(await UI.confirm(`Excluir a despesa "${d.descricao}" de ${U.money(d.valor)}?`, 'Excluir'))) return;
      Db.data.Despesas.splice(Db.data.Despesas.indexOf(d), 1);
      await App.persist(['Despesas'], 'Despesa excluída.');
      this.renderContent();
    }));
  },

  exportCsv(tipo) {
    let rows = [];
    if (tipo === 'dre') {
      const d = this.calcDre();
      rows = [['Conta', 'Valor'], ['Receita Bruta', d.receitaBruta], ['Taxas', -d.taxas], ['Receita Líquida', d.receitaLiquida], ['CMV', -d.cmv], ['Lucro Bruto', d.lucroBruto], ['Despesas', -d.despesas], ['Resultado Líquido', d.resultado]];
    } else if (tipo === 'caixa') {
      const f = this.calcCaixa();
      rows = [['Forma', 'Qtd', 'Vendas', 'Receb. caderneta', 'Taxas', 'Despesas']].concat(Object.entries(f).map(([k, x]) => [PaymentService.LABELS[k] || k, x.qtd, U.r2(x.vendas), U.r2(x.recebCaderneta), U.r2(x.taxa), U.r2(x.despesas)]));
    } else if (tipo === 'abc') {
      rows = [['Classe', 'Produto', 'Qtd', 'Receita', 'Part%', 'Acum%', 'CMV', 'Margem']].concat(this.calcAbc().list.map((x) => [x.classe, x.nome, x.qtd, U.r2(x.receita), U.r2(x.part), U.r2(x.acum), U.r2(x.cmv), U.r2(x.margem)]));
    } else if (tipo === 'despesas') {
      rows = [['Data', 'Descrição', 'Categoria', 'Forma', 'Valor']].concat(this.despesasPeriodo().map((d) => [d.data, d.descricao, d.categoria, d.forma, U.num(d.valor)]));
    }
    const csv = rows.map((r) => r.map((c) => {
      const s = typeof c === 'number' ? String(c).replace('.', ',') : String(c ?? '');
      return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(';')).join('\r\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${tipo}_${this.de}_${this.ate}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
};
