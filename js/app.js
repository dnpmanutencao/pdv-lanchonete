/* =========================================================================
 * app.js — Núcleo: utilitários, UI (modais/toasts), impressão térmica,
 * módulos Empresa e Estoque, roteador e inicialização.
 * ========================================================================= */

/* ------------------------------ Utilitários ------------------------------ */
const U = {
  $: (s, el = document) => el.querySelector(s),
  $$: (s, el = document) => Array.from(el.querySelectorAll(s)),
  esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    const s = String(v ?? '').trim().replace(/\s|R\$/g, '');
    if (!s) return 0;
    const n = s.includes(',') ? parseFloat(s.replace(/\./g, '').replace(',', '.')) : parseFloat(s);
    return isFinite(n) ? n : 0;
  },
  round: (v, d = 2) => { const f = 10 ** d; return Math.round((U.num(v) + Number.EPSILON) * f) / f; },
  r2: (v) => U.round(v, 2),
  money: (v) => U.num(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
  qty: (v) => U.num(v).toLocaleString('pt-BR', { maximumFractionDigits: 3 }),
  uid: (p = '') => p + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase(),
  shortId: (id) => String(id || '').slice(-6),
  pad: (n) => String(n).padStart(2, '0'),
  localIso(d = new Date()) {
    return `${d.getFullYear()}-${U.pad(d.getMonth() + 1)}-${U.pad(d.getDate())}T${U.pad(d.getHours())}:${U.pad(d.getMinutes())}:${U.pad(d.getSeconds())}`;
  },
  today: () => U.localIso().slice(0, 10),
  addDays(dateStr, n) {
    const d = new Date(String(dateStr).slice(0, 10) + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return U.localIso(d).slice(0, 10);
  },
  fmtDate: (s) => (s ? String(s).slice(0, 10).split('-').reverse().join('/') : ''),
  fmtDateTime: (s) => (s ? U.fmtDate(s) + (String(s).length > 10 ? ' ' + String(s).slice(11, 16) : '') : ''),
  digits: (s) => String(s ?? '').replace(/\D/g, ''),
  stripAccents: (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
  slug: (s) => U.stripAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'arquivo',
  waLink(phone, text) {
    let d = U.digits(phone);
    if (d && d.length <= 11) d = '55' + d;
    return d ? `https://wa.me/${d}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`;
  }
};

/* ---------------------------------- UI ---------------------------------- */
const UI = {
  /* Retorna Promise<{ value, data, el } | null>.
   * actions: [{ label, value, cls, keepOpen }] — value null = cancelar.
   * keepOpen: chama onAction(value, el) sem fechar. validate(el, value) -> msg de erro. */
  modal({ title, body, actions = [{ label: 'Fechar', value: null }], onOpen, onAction, validate, wide }) {
    return new Promise((resolve) => {
      const back = document.createElement('div');
      back.className = 'modal-backdrop';
      back.innerHTML = `
        <div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${U.esc(title)}">
          <div class="modal-head"><h3>${U.esc(title)}</h3><button type="button" class="icon-btn" data-x aria-label="Fechar">✕</button></div>
          <div class="modal-body">${body || ''}</div>
          <p class="modal-error" hidden></p>
          <div class="modal-actions">${actions.map((a, i) => `<button type="button" class="btn ${a.cls || ''}" data-i="${i}">${U.esc(a.label)}</button>`).join('')}</div>
        </div>`;
      U.$('#modal-root').appendChild(back);
      const el = back.querySelector('.modal');
      const err = el.querySelector('.modal-error');
      let busy = false;
      const onKey = (e) => {
        if (back !== U.$('#modal-root').lastElementChild) return;
        if (e.key === 'Escape') { e.preventDefault(); close(null); }
        if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'file') {
          const idx = actions.findIndex((a) => (a.cls || '').includes('primary') && !a.keepOpen && a.value !== null);
          if (idx >= 0) { e.preventDefault(); run(actions[idx]); }
        }
      };
      const close = (v) => { document.removeEventListener('keydown', onKey); back.remove(); resolve(v); };
      const run = async (a) => {
        if (busy) return;
        if (a.keepOpen) { if (onAction) { busy = true; try { await onAction(a.value, el); } finally { busy = false; } } return; }
        if (a.value === null || a.value === undefined) return close(null);
        if (validate) {
          busy = true;
          let msg = '';
          try { msg = await validate(el, a.value); } catch (e) { msg = e.message; }
          busy = false;
          if (msg) { err.textContent = msg; err.hidden = false; return; }
        }
        close({ value: a.value, data: UI.formValues(el), el });
      };
      el.querySelector('[data-x]').addEventListener('click', () => close(null));
      back.addEventListener('mousedown', (e) => { if (e.target === back) close(null); });
      el.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => run(actions[+b.dataset.i])));
      document.addEventListener('keydown', onKey);
      if (onOpen) onOpen(el, { close });
      const first = el.querySelector('.modal-body input:not([type=hidden]):not([readonly]), .modal-body select, .modal-body textarea:not([readonly])');
      if (first && !el.querySelector(':focus')) setTimeout(() => first.focus(), 30);
    });
  },

  async confirm(msg, ok = 'Confirmar') {
    const r = await UI.modal({
      title: 'Confirmação',
      body: `<p class="pre">${U.esc(msg)}</p>`,
      actions: [{ label: 'Cancelar', value: null }, { label: ok, value: true, cls: 'primary' }]
    });
    return !!r;
  },

  toast(msg, type = 'ok') {
    const d = document.createElement('div');
    d.className = 'toast ' + type;
    d.textContent = msg;
    U.$('#toast').appendChild(d);
    setTimeout(() => d.remove(), type === 'err' ? 6000 : 3000);
  },

  loading(msg) {
    const el = U.$('#loading');
    if (msg === false) { el.hidden = true; return; }
    el.querySelector('span').textContent = msg || 'Carregando...';
    el.hidden = false;
  },

  formValues(el) {
    const o = {};
    U.$$('[name]', el).forEach((i) => {
      if (i.type === 'checkbox') o[i.name] = i.checked;
      else if (i.type === 'file') o[i.name] = i.files && i.files[0] ? i.files[0] : null;
      else if (i.type === 'radio') { if (i.checked) o[i.name] = i.value; }
      else o[i.name] = i.value;
    });
    return o;
  },

  field(label, name, value = '', attrs = '') {
    return `<label class="field"><span>${label}</span><input name="${name}" value="${U.esc(value)}" ${attrs}></label>`;
  },

  select(label, name, options, value = '', attrs = '') {
    return `<label class="field"><span>${label}</span><select name="${name}" ${attrs}>${options.map(([v, l]) => `<option value="${U.esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${U.esc(l)}</option>`).join('')}</select></label>`;
  }
};

/* -------------------------- Impressão térmica -------------------------- */
const Printer = {
  print(html) {
    const w = String(App.empresa().cupomLargura) === '58' ? '58' : '80';
    document.body.classList.remove('paper-58', 'paper-80');
    document.body.classList.add('paper-' + w);
    let st = U.$('#page-style');
    if (!st) { st = document.createElement('style'); st.id = 'page-style'; document.head.appendChild(st); }
    st.textContent = `@media print { @page { size: ${w}mm auto; margin: 0; } }`;
    const area = U.$('#print-area');
    area.innerHTML = `<div class="cupom">${html}<div class="c-feed"></div></div>`;
    const imgs = U.$$('img', area);
    Promise.all(imgs.map((i) => (i.complete ? 1 : new Promise((r) => { i.onload = r; i.onerror = r; }))))
      .then(() => setTimeout(() => window.print(), 80));
  },
  header() {
    const e = App.empresa();
    return `<div class="c-center">
      ${App.logoUrl ? `<img class="c-logo" src="${App.logoUrl}" alt="">` : ''}
      <div class="c-title">${U.esc(e.fantasia || e.nome)}</div>
      ${e.fantasia && e.nome !== e.fantasia ? `<div class="c-small">${U.esc(e.nome)}</div>` : ''}
      ${e.cnpj ? `<div class="c-small">CNPJ/CPF: ${U.esc(e.cnpj)}</div>` : ''}
      ${e.endereco ? `<div class="c-small">${U.esc(e.endereco)}${e.cidade ? ' - ' + U.esc(e.cidade) : ''}</div>` : ''}
      ${e.telefone ? `<div class="c-small">Tel/WhatsApp: ${U.esc(e.telefone)}</div>` : ''}
    </div><div class="c-sep"></div>`;
  },
  row(l, r) { return `<div class="c-row"><span>${l}</span><span>${r}</span></div>`; }
};

/* --------------------------------- App --------------------------------- */
const App = {
  user: null,
  logoUrl: '',

  empresa() {
    const o = { ...window.APP_CONFIG.EMPRESA_DEFAULTS };
    Db.data.Empresa.forEach((r) => { if (r.chave) o[r.chave] = r.valor; });
    return o;
  },

  async saveEmpresa(obj) {
    Db.data.Empresa = Object.entries(obj).map(([chave, valor]) => ({ chave, valor: valor ?? '' }));
    await Db.save('Empresa');
    this.applyBrand();
  },

  async persist(tables, okMsg) {
    UI.loading('Salvando na planilha...');
    try {
      await Db.save(...tables);
      if (okMsg) UI.toast(okMsg);
      return true;
    } catch (e) {
      UI.toast('Erro ao salvar: ' + e.message, 'err');
      return false;
    } finally {
      UI.loading(false);
    }
  },

  async loadLogo() {
    const id = this.empresa().logoFileId;
    this.logoUrl = '';
    if (id) {
      try { this.logoUrl = await GoogleApi.fileDataUrl(id); }
      catch (e) { console.warn('Logo indisponível:', e.message); }
    }
    this.applyBrand();
  },

  applyBrand() {
    const e = this.empresa();
    U.$('#brand-name').textContent = e.fantasia || e.nome || window.APP_CONFIG.APP_NAME;
    const img = U.$('#brand-logo');
    img.hidden = !this.logoUrl;
    if (this.logoUrl) img.src = this.logoUrl;
    document.title = `${e.fantasia || e.nome} — PDV`;
  }
};

/* ------------------------------- Estoque ------------------------------- */
const Estoque = {
  aba: 'produtos',
  filtro: '',
  view: null,

  produto(id) { return Db.data.Produtos.find((p) => String(p.id) === String(id)) || null; },
  insumo(id) { return Db.data.Insumos.find((i) => String(i.id) === String(id)) || null; },
  ficha(produtoId) { return Db.data.Fichas.filter((f) => String(f.produtoId) === String(produtoId)); },

  convert(q, from, to) {
    const UN = window.APP_CONFIG.UNITS;
    const A = UN[from];
    const B = UN[to];
    if (!A || !B || A.base !== B.base) throw new Error(`Unidades incompatíveis na ficha técnica: ${from} → ${to}`);
    return U.num(q) * A.f / B.f;
  },

  unidadesCompativeis(un) {
    const UN = window.APP_CONFIG.UNITS;
    const base = UN[un] ? UN[un].base : un;
    return Object.keys(UN).filter((k) => UN[k].base === base);
  },

  custoUnitario(p) {
    if (!p) return 0;
    if (p.tipo !== 'fabricado') return U.num(p.custo);
    return this.ficha(p.id).reduce((s, f) => {
      const i = this.insumo(f.insumoId);
      if (!i) return s;
      try { return s + U.num(i.custo) * this.convert(f.quantidade, f.unidade, i.unidade); }
      catch (e) { return s; }
    }, 0);
  },

  /* Calcula necessidades de estoque para um carrinho [{produtoId, quantidade}] */
  necessidades(itens) {
    const prods = new Map();
    const ins = new Map();
    itens.forEach((it) => {
      const p = this.produto(it.produtoId);
      if (!p) return;
      if (p.tipo === 'fabricado') {
        this.ficha(p.id).forEach((f) => {
          const i = this.insumo(f.insumoId);
          if (!i) return;
          const q = this.convert(f.quantidade, f.unidade, i.unidade) * U.num(it.quantidade);
          ins.set(i.id, (ins.get(i.id) || 0) + q);
        });
      } else {
        prods.set(p.id, (prods.get(p.id) || 0) + U.num(it.quantidade));
      }
    });
    return { prods, ins };
  },

  verificar(itens) {
    const { prods, ins } = this.necessidades(itens);
    const faltas = [];
    prods.forEach((q, id) => {
      const p = this.produto(id);
      if (U.num(p.estoque) < q - 1e-9) faltas.push(`• ${p.nome}: precisa ${U.qty(q)} ${p.unidade}, há ${U.qty(p.estoque)}`);
    });
    ins.forEach((q, id) => {
      const i = this.insumo(id);
      if (U.num(i.estoque) < q - 1e-9) faltas.push(`• Insumo ${i.nome}: precisa ${U.qty(q)} ${i.unidade}, há ${U.qty(i.estoque)}`);
    });
    return faltas;
  },

  baixar(itens) {
    const { prods, ins } = this.necessidades(itens);
    prods.forEach((q, id) => { const p = this.produto(id); p.estoque = U.round(U.num(p.estoque) - q, 4); });
    ins.forEach((q, id) => { const i = this.insumo(id); i.estoque = U.round(U.num(i.estoque) - q, 4); });
  },

  render(view) {
    this.view = view;
    view.innerHTML = `
      <div class="page-head">
        <h2>📦 Estoque</h2>
        <div class="row-gap">
          <button class="btn primary" data-new-prod>+ Produto</button>
          <button class="btn" data-new-ins>+ Insumo</button>
        </div>
      </div>
      <div class="tabs">
        <button class="tab ${this.aba === 'produtos' ? 'active' : ''}" data-aba="produtos">Produtos</button>
        <button class="tab ${this.aba === 'insumos' ? 'active' : ''}" data-aba="insumos">Insumos</button>
      </div>
      <div class="card">
        <input type="search" data-q placeholder="Buscar" value="${U.esc(this.filtro)}">
        <div class="table-wrap" data-table></div>
      </div>`;
    U.$('[data-new-prod]', view).addEventListener('click', () => this.editarProduto(null));
    U.$('[data-new-ins]', view).addEventListener('click', () => this.editarInsumo(null));
    U.$$('[data-aba]', view).forEach((b) => b.addEventListener('click', () => { this.aba = b.dataset.aba; this.render(view); }));
    const q = U.$('[data-q]', view);
    q.addEventListener('input', () => { this.filtro = q.value; this.renderTable(); });
    this.renderTable();
  },

  match(nome) {
    const t = U.stripAccents(this.filtro.toLowerCase());
    return !t || U.stripAccents(String(nome).toLowerCase()).includes(t);
  },

  renderTable() {
    const el = U.$('[data-table]', this.view);
    if (this.aba === 'produtos') {
      const list = Db.data.Produtos.filter((p) => this.match(p.nome)).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
      el.innerHTML = `<table class="table">
        <thead><tr><th>Produto</th><th>Tipo</th><th>Categoria</th><th class="r">Custo</th><th class="r">Preço</th><th class="r">Margem</th><th class="r">Estoque</th><th></th></tr></thead>
        <tbody>${list.map((p) => {
          const custo = this.custoUnitario(p);
          const preco = U.num(p.preco);
          const margem = preco ? (preco - custo) / preco * 100 : 0;
          const inativo = String(p.ativo) === 'false';
          const baixo = p.tipo === 'revenda' && U.num(p.estoque) <= U.num(p.estoqueMin);
          const semFicha = p.tipo === 'fabricado' && !this.ficha(p.id).length;
          return `<tr class="${inativo ? 'muted' : ''}">
            <td><b>${U.esc(p.nome)}</b>${inativo ? ' <small>(inativo)</small>' : ''}${semFicha ? ' <span class="badge danger">sem ficha</span>' : ''}</td>
            <td>${p.tipo === 'fabricado' ? 'Fabricado' : 'Revenda'}</td>
            <td>${U.esc(p.categoria)}</td>
            <td class="r">${U.money(custo)}</td>
            <td class="r">${U.money(preco)}${p.unidade === 'kg' ? '/kg' : ''}</td>
            <td class="r ${margem < 30 ? 'warn' : ''}">${margem.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</td>
            <td class="r ${baixo ? 'warn b' : ''}">${p.tipo === 'revenda' ? U.qty(p.estoque) + ' ' + U.esc(p.unidade) : '—'}</td>
            <td class="actions">
              <button class="btn small ghost" data-edit="${U.esc(p.id)}">Editar</button>
              ${p.tipo === 'fabricado'
                ? `<button class="btn small" data-ficha="${U.esc(p.id)}">Ficha técnica</button>`
                : `<button class="btn small" data-entrada="${U.esc(p.id)}">Entrada</button>`}
            </td></tr>`;
        }).join('') || '<tr><td colspan="8" class="muted">Nenhum produto. Clique em “+ Produto”.</td></tr>'}</tbody></table>`;
      U.$$('[data-edit]', el).forEach((b) => b.addEventListener('click', () => this.editarProduto(this.produto(b.dataset.edit))));
      U.$$('[data-ficha]', el).forEach((b) => b.addEventListener('click', () => this.editarFicha(this.produto(b.dataset.ficha))));
      U.$$('[data-entrada]', el).forEach((b) => b.addEventListener('click', () => this.entrada(this.produto(b.dataset.entrada), 'Produtos')));
    } else {
      const list = Db.data.Insumos.filter((i) => this.match(i.nome)).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
      el.innerHTML = `<table class="table">
        <thead><tr><th>Insumo</th><th>Unid.</th><th class="r">Custo/unid.</th><th class="r">Estoque</th><th class="r">Mínimo</th><th class="r">Valor em estoque</th><th></th></tr></thead>
        <tbody>${list.map((i) => `<tr>
            <td><b>${U.esc(i.nome)}</b></td><td>${U.esc(i.unidade)}</td>
            <td class="r">${U.money(i.custo)}</td>
            <td class="r ${U.num(i.estoque) <= U.num(i.estoqueMin) ? 'warn b' : ''}">${U.qty(i.estoque)}</td>
            <td class="r">${U.qty(i.estoqueMin)}</td>
            <td class="r">${U.money(U.num(i.custo) * Math.max(0, U.num(i.estoque)))}</td>
            <td class="actions">
              <button class="btn small ghost" data-edit="${U.esc(i.id)}">Editar</button>
              <button class="btn small" data-entrada="${U.esc(i.id)}">Entrada</button>
              <button class="icon-btn danger" data-del="${U.esc(i.id)}" aria-label="Excluir">✕</button>
            </td></tr>`).join('') || '<tr><td colspan="7" class="muted">Nenhum insumo. Cadastre insumos para montar fichas técnicas (leite, açúcar, pão, casquinha...).</td></tr>'}</tbody></table>`;
      U.$$('[data-edit]', el).forEach((b) => b.addEventListener('click', () => this.editarInsumo(this.insumo(b.dataset.edit))));
      U.$$('[data-entrada]', el).forEach((b) => b.addEventListener('click', () => this.entrada(this.insumo(b.dataset.entrada), 'Insumos')));
      U.$$('[data-del]', el).forEach((b) => b.addEventListener('click', () => this.excluirInsumo(this.insumo(b.dataset.del))));
    }
  },

  async editarProduto(p) {
    const novo = !p;
    const v = p || { tipo: 'revenda', nome: '', categoria: '', unidade: 'un', custo: 0, preco: 0, estoque: 0, estoqueMin: 0, ativo: 'true' };
    const cats = [...new Set(Db.data.Produtos.map((x) => x.categoria).filter(Boolean))];
    const r = await UI.modal({
      title: novo ? 'Novo produto' : 'Editar produto',
      body: `
        ${UI.select('Tipo', 'tipo', [['revenda', 'Revenda (compra pronto: refri, picolé, chocolate...)'], ['fabricado', 'Fabricado (ficha técnica: lanche, açaí, sorvete...)']], v.tipo)}
        ${UI.field('Nome', 'nome', v.nome, 'required')}
        <div class="grid2">
          <label class="field"><span>Categoria</span><input name="categoria" value="${U.esc(v.categoria)}" list="cats"><datalist id="cats">${cats.map((c) => `<option value="${U.esc(c)}">`).join('')}</datalist></label>
          ${UI.select('Vendido por', 'unidade', [['un', 'Unidade'], ['kg', 'Quilo (balança)']], v.unidade)}
        </div>
        <div class="grid2">
          ${UI.field('Preço de venda (R$)', 'preco', v.preco, 'type="number" step="0.01" min="0"')}
          <div data-rev>${UI.field('Custo unitário (R$)', 'custo', v.custo, 'type="number" step="0.0001" min="0"')}</div>
        </div>
        <div class="grid2" data-rev2>
          ${UI.field('Estoque atual', 'estoque', v.estoque, 'type="number" step="0.001"')}
          ${UI.field('Estoque mínimo', 'estoqueMin', v.estoqueMin, 'type="number" step="0.001" min="0"')}
        </div>
        <p class="muted small" data-fab>Produtos fabricados não têm estoque próprio: a venda baixa os insumos da ficha técnica e o custo (CMV) é calculado por ela.</p>
        <label class="check"><input type="checkbox" name="ativo" ${String(v.ativo) !== 'false' ? 'checked' : ''}> Ativo (aparece no PDV)</label>`,
      actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', value: 'ok', cls: 'primary' }],
      onOpen(el) {
        const tipo = el.querySelector('[name=tipo]');
        const upd = () => {
          const rev = tipo.value === 'revenda';
          el.querySelector('[data-rev]').hidden = !rev;
          el.querySelector('[data-rev2]').hidden = !rev;
          el.querySelector('[data-fab]').hidden = rev;
        };
        tipo.addEventListener('change', upd);
        upd();
      },
      validate(el) {
        if (!el.querySelector('[name=nome]').value.trim()) return 'Informe o nome.';
        if (U.num(el.querySelector('[name=preco]').value) <= 0) return 'Informe o preço de venda.';
        return '';
      }
    });
    if (!r) return;
    const d = r.data;
    const obj = {
      id: novo ? U.uid('PR') : p.id, tipo: d.tipo, nome: d.nome.trim(), categoria: d.categoria.trim(), unidade: d.unidade,
      custo: d.tipo === 'revenda' ? U.round(U.num(d.custo), 4) : 0, preco: U.r2(U.num(d.preco)),
      estoque: d.tipo === 'revenda' ? U.round(U.num(d.estoque), 3) : 0, estoqueMin: d.tipo === 'revenda' ? U.round(U.num(d.estoqueMin), 3) : 0,
      ativo: d.ativo ? 'true' : 'false'
    };
    if (novo) Db.data.Produtos.push(obj); else Object.assign(p, obj);
    const ok = await App.persist(['Produtos'], 'Produto salvo.');
    this.render(this.view);
    if (ok && novo && obj.tipo === 'fabricado') this.editarFicha(this.produto(obj.id));
  },

  async editarInsumo(i) {
    const novo = !i;
    const v = i || { nome: '', unidade: 'kg', custo: 0, estoque: 0, estoqueMin: 0 };
    const usado = i && Db.data.Fichas.some((f) => String(f.insumoId) === String(i.id));
    const r = await UI.modal({
      title: novo ? 'Novo insumo' : 'Editar insumo',
      body: `
        ${UI.field('Nome', 'nome', v.nome, 'required')}
        ${UI.select('Unidade de controle', 'unidade', Object.keys(window.APP_CONFIG.UNITS).map((u) => [u, u]), v.unidade, usado ? 'disabled' : '')}
        ${usado ? '<p class="muted small">Unidade bloqueada: insumo já usado em ficha técnica.</p>' : ''}
        ${UI.field('Custo por unidade de controle (R$) — ex.: preço do kg', 'custo', v.custo, 'type="number" step="0.0001" min="0"')}
        <div class="grid2">
          ${UI.field('Estoque atual', 'estoque', v.estoque, 'type="number" step="0.001"')}
          ${UI.field('Estoque mínimo', 'estoqueMin', v.estoqueMin, 'type="number" step="0.001" min="0"')}
        </div>`,
      actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar', value: 'ok', cls: 'primary' }],
      validate(el) { return el.querySelector('[name=nome]').value.trim() ? '' : 'Informe o nome.'; }
    });
    if (!r) return;
    const d = r.data;
    const obj = {
      id: novo ? U.uid('IN') : i.id, nome: d.nome.trim(), unidade: usado ? i.unidade : d.unidade,
      custo: U.round(U.num(d.custo), 4), estoque: U.round(U.num(d.estoque), 3), estoqueMin: U.round(U.num(d.estoqueMin), 3)
    };
    if (novo) Db.data.Insumos.push(obj); else Object.assign(i, obj);
    await App.persist(['Insumos'], 'Insumo salvo.');
    this.aba = 'insumos';
    this.render(this.view);
  },

  async excluirInsumo(i) {
    if (!i) return;
    if (Db.data.Fichas.some((f) => String(f.insumoId) === String(i.id))) return UI.toast('Insumo usado em ficha técnica. Remova-o das fichas antes.', 'err');
    if (!(await UI.confirm(`Excluir o insumo "${i.nome}"?`, 'Excluir'))) return;
    Db.data.Insumos.splice(Db.data.Insumos.indexOf(i), 1);
    await App.persist(['Insumos'], 'Insumo excluído.');
    this.renderTable();
  },

  async entrada(item, tabela) {
    if (!item) return;
    const r = await UI.modal({
      title: `Entrada de estoque — ${item.nome}`,
      body: `
        <p>Estoque atual: <b>${U.qty(item.estoque)} ${U.esc(item.unidade)}</b> · Custo atual: <b>${U.money(item.custo)}/${U.esc(item.unidade)}</b></p>
        <div class="grid2">
          ${UI.field(`Quantidade (${U.esc(item.unidade)})`, 'qtd', '', 'type="number" step="0.001" min="0.001"')}
          ${UI.field(`Custo pago por ${U.esc(item.unidade)} (R$)`, 'custo', U.num(item.custo).toFixed(2), 'type="number" step="0.0001" min="0"')}
        </div>
        <p class="muted small" data-novo></p>`,
      actions: [{ label: 'Cancelar', value: null }, { label: 'Registrar entrada', value: 'ok', cls: 'primary' }],
      onOpen(el) {
        const q = el.querySelector('[name=qtd]');
        const c = el.querySelector('[name=custo]');
        const out = el.querySelector('[data-novo]');
        const upd = () => {
          const est = Math.max(0, U.num(item.estoque));
          const nq = U.num(q.value);
          const novo = est + nq > 0 ? (est * U.num(item.custo) + nq * U.num(c.value)) / (est + nq) : U.num(c.value);
          out.textContent = nq > 0 ? `Novo custo médio: ${U.money(novo)} · Total da compra: ${U.money(nq * U.num(c.value))}` : '';
        };
        q.addEventListener('input', upd); c.addEventListener('input', upd);
      },
      validate(el) { return U.num(el.querySelector('[name=qtd]').value) > 0 ? '' : 'Informe a quantidade.'; }
    });
    if (!r) return;
    const nq = U.num(r.data.qtd);
    const nc = U.num(r.data.custo);
    const est = Math.max(0, U.num(item.estoque));
    item.custo = U.round(est + nq > 0 ? (est * U.num(item.custo) + nq * nc) / (est + nq) : nc, 4);
    item.estoque = U.round(U.num(item.estoque) + nq, 3);
    await App.persist([tabela], 'Entrada registrada.');
    this.renderTable();
  },

  async editarFicha(p) {
    if (!p) return;
    if (!Db.data.Insumos.length) return UI.toast('Cadastre insumos antes de montar a ficha técnica.', 'err');
    let linhas = this.ficha(p.id).map((f) => ({ insumoId: f.insumoId, quantidade: U.num(f.quantidade), unidade: f.unidade }));
    const insumos = Db.data.Insumos.slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
    const r = await UI.modal({
      title: `Ficha técnica — ${p.nome} (por 1 ${p.unidade})`,
      wide: true,
      body: `
        <div data-rows></div>
        <button type="button" class="btn small" data-add>+ Adicionar insumo</button>
        <div class="info-box" data-resumo></div>`,
      actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar ficha', value: 'ok', cls: 'primary' }],
      onOpen: (el) => {
        const rowsEl = el.querySelector('[data-rows]');
        const resumo = el.querySelector('[data-resumo]');
        const calc = () => {
          let custo = 0;
          linhas.forEach((l) => {
            const i = this.insumo(l.insumoId);
            if (i) { try { custo += U.num(i.custo) * this.convert(l.quantidade, l.unidade, i.unidade); } catch (e) { /* unidade inválida */ } }
          });
          const preco = U.num(p.preco);
          resumo.innerHTML = `Custo (CMV) por ${U.esc(p.unidade)}: <b>${U.money(custo)}</b> · Preço: <b>${U.money(preco)}</b> · Margem: <b>${preco ? ((preco - custo) / preco * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : 0}%</b>`;
        };
        const draw = () => {
          rowsEl.innerHTML = linhas.map((l, idx) => {
            const i = this.insumo(l.insumoId) || insumos[0];
            const uns = this.unidadesCompativeis(i.unidade);
            if (!uns.includes(l.unidade)) l.unidade = i.unidade;
            return `<div class="ficha-row">
              <select data-ins="${idx}">${insumos.map((x) => `<option value="${U.esc(x.id)}" ${String(x.id) === String(i.id) ? 'selected' : ''}>${U.esc(x.nome)} (${U.esc(x.unidade)})</option>`).join('')}</select>
              <input type="number" step="0.001" min="0" data-q="${idx}" value="${l.quantidade}" aria-label="Quantidade">
              <select data-un="${idx}">${uns.map((u) => `<option ${u === l.unidade ? 'selected' : ''}>${u}</option>`).join('')}</select>
              <button type="button" class="icon-btn danger" data-rm="${idx}" aria-label="Remover">✕</button>
            </div>`;
          }).join('') || '<p class="muted">Nenhum insumo na ficha.</p>';
          linhas.forEach((l, idx) => { if (!this.insumo(l.insumoId)) l.insumoId = insumos[0].id; });
          U.$$('[data-ins]', rowsEl).forEach((s) => s.addEventListener('change', () => { const l = linhas[+s.dataset.ins]; l.insumoId = s.value; l.unidade = this.insumo(s.value).unidade; draw(); }));
          U.$$('[data-q]', rowsEl).forEach((s) => s.addEventListener('input', () => { linhas[+s.dataset.q].quantidade = U.num(s.value); calc(); }));
          U.$$('[data-un]', rowsEl).forEach((s) => s.addEventListener('change', () => { linhas[+s.dataset.un].unidade = s.value; calc(); }));
          U.$$('[data-rm]', rowsEl).forEach((s) => s.addEventListener('click', () => { linhas.splice(+s.dataset.rm, 1); draw(); }));
          calc();
        };
        el.querySelector('[data-add]').addEventListener('click', () => {
          linhas.push({ insumoId: insumos[0].id, quantidade: 0, unidade: insumos[0].unidade });
          draw();
        });
        draw();
      },
      validate: () => {
        if (linhas.some((l) => U.num(l.quantidade) <= 0)) return 'Informe quantidades maiores que zero (ou remova a linha).';
        return '';
      }
    });
    if (!r) return;
    Db.data.Fichas = Db.data.Fichas.filter((f) => String(f.produtoId) !== String(p.id))
      .concat(linhas.map((l) => ({ produtoId: p.id, insumoId: l.insumoId, quantidade: U.round(l.quantidade, 4), unidade: l.unidade })));
    await App.persist(['Fichas'], 'Ficha técnica salva.');
    this.renderTable();
  }
};

/* ------------------------------- Empresa ------------------------------- */
const Empresa = {
  render(view) {
    const e = App.empresa();
    view.innerHTML = `
      <div class="page-head"><h2>🏪 Empresa</h2></div>
      <div class="grid-2col">
        <form class="card" data-form>
          <h3>Dados</h3>
          ${UI.field('Razão social / Nome', 'nome', e.nome, 'required')}
          ${UI.field('Nome fantasia', 'fantasia', e.fantasia)}
          <div class="grid2">${UI.field('CNPJ/CPF', 'cnpj', e.cnpj)}${UI.field('Telefone/WhatsApp', 'telefone', e.telefone, 'type="tel"')}</div>
          <div class="grid2">${UI.field('Endereço', 'endereco', e.endereco)}${UI.field('Cidade', 'cidade', e.cidade)}</div>

          <h3>PIX</h3>
          ${UI.field('Chave PIX (CPF/CNPJ só números, e-mail, celular com +55, ou aleatória)', 'pixChave', e.pixChave)}
          <div class="grid2">${UI.field('Nome do recebedor (até 25)', 'pixNome', e.pixNome, 'maxlength="25"')}${UI.field('Cidade do recebedor (até 15)', 'pixCidade', e.pixCidade, 'maxlength="15"')}</div>

          <h3>Taxas das maquininhas/banco (%)</h3>
          <div class="grid3">
            ${UI.field('Débito %', 'taxaDebito', e.taxaDebito, 'type="number" step="0.01" min="0"')}
            ${UI.field('Crédito %', 'taxaCredito', e.taxaCredito, 'type="number" step="0.01" min="0"')}
            ${UI.field('PIX %', 'taxaPix', e.taxaPix, 'type="number" step="0.01" min="0"')}
          </div>

          <h3>Caderneta e cupom</h3>
          <div class="grid3">
            ${UI.field('Limite padrão (R$)', 'limitePadrao', e.limitePadrao, 'type="number" step="0.01" min="0"')}
            ${UI.field('Prazo padrão (dias)', 'prazoPadrao', e.prazoPadrao, 'type="number" step="1" min="0"')}
            ${UI.select('Bobina térmica', 'cupomLargura', [['58', '58 mm'], ['80', '80 mm']], String(e.cupomLargura))}
          </div>
          ${UI.field('Mensagem no rodapé do cupom', 'mensagemCupom', e.mensagemCupom)}
          <div class="row-gap">
            <button class="btn primary" type="submit">Salvar</button>
            <button class="btn" type="button" data-test>Testar impressão</button>
          </div>
        </form>

        <div>
          <div class="card">
            <h3>Logotipo</h3>
            <div class="logo-preview">${App.logoUrl ? `<img src="${App.logoUrl}" alt="Logo">` : '<span class="muted">Sem logo</span>'}</div>
            <label class="field"><span>Enviar imagem (PNG/JPG, salva no seu Google Drive)</span><input type="file" accept="image/*" data-logo></label>
            ${e.logoFileId ? '<button class="btn small ghost" data-rmlogo>Remover logo</button>' : ''}
          </div>
          <div class="card">
            <h3>Seus dados no Google</h3>
            <p class="small">Conta: <b>${U.esc((App.user && App.user.email) || '')}</b></p>
            <p><a href="${U.esc(Db.spreadsheetUrl)}" target="_blank" rel="noopener">📄 Abrir planilha (banco de dados)</a></p>
            <p><a href="${U.esc(Db.folderUrl)}" target="_blank" rel="noopener">📁 Abrir pasta de arquivos no Drive</a></p>
            <p class="muted small">Faça backup baixando a planilha (Arquivo › Fazer download). Não renomeie as abas nem os cabeçalhos.</p>
            <p class="small">Terminal de cartão: <b>${U.esc(PaymentService.getTerminal().nome)}</b></p>
            <p class="small">Client ID: <code>${U.esc(GoogleApi.getClientId().slice(0, 24))}…</code></p>
            ${GoogleApi.hasFixedClientId() ? '' : '<button class="btn small ghost" data-clientid>Trocar Client ID</button>'}
            <p class="muted small">Versão ${U.esc(window.APP_CONFIG.VERSION)}</p>
          </div>
        </div>
      </div>`;

    U.$('[data-form]', view).addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const d = UI.formValues(ev.target);
      const novo = { ...App.empresa(), ...d };
      ['taxaDebito', 'taxaCredito', 'taxaPix', 'limitePadrao'].forEach((k) => { novo[k] = U.r2(U.num(novo[k])); });
      novo.prazoPadrao = Math.max(0, Math.round(U.num(novo.prazoPadrao)));
      if (novo.pixChave) {
        try { PaymentService.Pix.payload({ chave: novo.pixChave, nome: novo.pixNome || novo.nome, cidade: novo.pixCidade || novo.cidade, valor: 1 }); }
        catch (err) { return UI.toast(err.message, 'err'); }
      }
      UI.loading('Salvando...');
      try { await App.saveEmpresa(novo); UI.toast('Dados da empresa salvos.'); }
      catch (err) { UI.toast('Erro: ' + err.message, 'err'); }
      finally { UI.loading(false); }
    });

    U.$('[data-test]', view).addEventListener('click', () => {
      let html = Printer.header() + '<div class="c-center c-bold">TESTE DE IMPRESSÃO</div>';
      html += Printer.row('Largura', App.empresa().cupomLargura + ' mm') + Printer.row('Data', U.fmtDateTime(U.localIso()));
      html += '<div class="c-sep"></div><div class="c-center">1234567890ABCDEFGHIJ</div>';
      Printer.print(html);
    });

    U.$('[data-logo]', view).addEventListener('change', async (ev) => {
      const file = ev.target.files[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) return UI.toast('Use uma imagem de até 2 MB.', 'err');
      UI.loading('Enviando logo ao Google Drive...');
      try {
        const up = await GoogleApi.uploadFile(file, 'logo-' + U.slug(App.empresa().nome) + '.' + (file.name.split('.').pop() || 'png'), Db.folderId, 'logo');
        await App.saveEmpresa({ ...App.empresa(), logoFileId: up.id });
        await App.loadLogo();
        UI.toast('Logo atualizado.');
        this.render(view);
      } catch (err) { UI.toast('Erro no envio: ' + err.message, 'err'); }
      finally { UI.loading(false); }
    });

    const rm = U.$('[data-rmlogo]', view);
    if (rm) rm.addEventListener('click', async () => {
      await App.saveEmpresa({ ...App.empresa(), logoFileId: '' });
      await App.loadLogo();
      this.render(view);
    });

    const cid = U.$('[data-clientid]', view);
    if (cid) cid.addEventListener('click', async () => {
      if (!(await UI.confirm('Trocar o Client ID desconecta este navegador. Continuar?', 'Trocar'))) return;
      GoogleApi.clearClientId();
      GoogleApi.signOut();
      location.reload();
    });
  }
};

/* ------------------------------- Roteador ------------------------------- */
const Router = {
  routes: {
    pdv: (v) => Pdv.render(v),
    estoque: (v) => Estoque.render(v),
    caderneta: (v) => Caderneta.render(v),
    relatorios: (v) => Relatorios.render(v),
    empresa: (v) => Empresa.render(v)
  },
  go() {
    let r = (location.hash || '').replace(/^#\/?/, '') || 'pdv';
    if (!this.routes[r]) r = 'pdv';
    U.$$('#nav [data-route]').forEach((a) => a.classList.toggle('active', a.dataset.route === r));
    const v = U.$('#view');
    v.innerHTML = '';
    try { this.routes[r](v); }
    catch (e) { console.error(e); v.innerHTML = `<div class="card"><p class="error-text">${U.esc(e.message)}</p></div>`; }
  }
};

/* ---------------------------- Inicialização ---------------------------- */
async function startSession() {
  UI.loading('Conectando ao Google...');
  try {
    App.user = await GoogleApi.userInfo().catch(() => null);
    await Db.connect((m) => UI.loading(m));
    await App.loadLogo();
    U.$('#login').hidden = true;
    U.$('#app').hidden = false;
    U.$('#user-email').textContent = (App.user && App.user.email) || '';
    Router.go();
  } finally {
    UI.loading(false);
  }
}

function showLogin(msg) {
  U.$('#app').hidden = true;
  U.$('#login').hidden = false;
  const fixed = GoogleApi.hasFixedClientId();
  const has = !!GoogleApi.getClientId();
  U.$('#clientid-box').hidden = fixed || has;
  U.$('#btn-change-client').hidden = fixed || !has;
  const err = U.$('#login-error');
  err.hidden = !msg;
  err.textContent = msg || '';
}

function boot() {
  GoogleApi.onReauth(async () => {
    const r = await UI.modal({
      title: 'Sessão Google expirada',
      body: '<p>Por segurança o acesso ao Google expira a cada hora. Clique para reconectar e continuar de onde parou.</p>',
      actions: [{ label: 'Reconectar', value: 'ok', cls: 'primary' }],
      validate: async () => { await GoogleApi.signIn(''); return ''; }
    });
    if (!r) throw new Error('Reconexão cancelada. A operação não foi salva.');
  });

  U.$('#btn-login').addEventListener('click', async () => {
    const box = U.$('#clientid-box');
    if (!box.hidden) {
      const id = U.$('#clientid').value.trim();
      if (!/\.apps\.googleusercontent\.com$/.test(id)) return showLogin('Client ID inválido: deve terminar com .apps.googleusercontent.com');
      GoogleApi.setClientId(id);
    }
    try {
      await GoogleApi.signIn('select_account');
      await startSession();
    } catch (e) {
      showLogin(e.message);
    }
  });

  U.$('#btn-change-client').addEventListener('click', () => {
    GoogleApi.clearClientId();
    showLogin();
  });

  U.$('#btn-logout').addEventListener('click', async () => {
    if (!(await UI.confirm('Sair da conta Google neste navegador?', 'Sair'))) return;
    GoogleApi.signOut();
    location.hash = '';
    location.reload();
  });

  U.$('#btn-sync').addEventListener('click', async () => {
    UI.loading('Recarregando dados da planilha...');
    try { await Db.reload(); await App.loadLogo(); Router.go(); UI.toast('Dados atualizados.'); }
    catch (e) { UI.toast('Erro: ' + e.message, 'err'); }
    finally { UI.loading(false); }
  });

  window.addEventListener('hashchange', () => { if (!U.$('#app').hidden) Router.go(); });
  window.addEventListener('afterprint', () => { U.$('#print-area').innerHTML = ''; });

  if (GoogleApi.restore()) {
    startSession().catch((e) => showLogin(e.message));
  } else {
    showLogin();
  }
}

document.addEventListener('DOMContentLoaded', boot);
