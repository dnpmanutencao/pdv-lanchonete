/* =========================================================================
 * googleApi.js — Sessão (usuário e senha), cliente do servidor Apps Script,
 * fila de operações sem internet (anti-duplicidade) e Store em memória.
 * ========================================================================= */

class ApiError extends Error {
  constructor(msg, codigo, extra) { super(msg); this.codigo = codigo || ''; this.extra = extra || null; }
}

/* ------------------------------ Autenticação ------------------------------ */
const Auth = (() => {
  const C = window.APP_CONFIG;
  const KEY = 'pdv_sessao_v2';
  const BKEY = 'pdv_backend_v2';
  let sessao = null;

  const backendUrl = () => String(C.BACKEND_URL || localStorage.getItem(BKEY) || '').trim();
  const backendFixed = () => !!String(C.BACKEND_URL || '').trim();
  const setBackend = (u) => localStorage.setItem(BKEY, String(u || '').trim());
  const clearBackend = () => localStorage.removeItem(BKEY);

  function restore() {
    try {
      const s = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      if (s && s.token && s.user) { sessao = s; return true; }
    } catch (e) { /* ignora */ }
    return false;
  }
  function save(s) { sessao = s; sessionStorage.setItem(KEY, JSON.stringify({ token: s.token, user: s.user, sessaoMinutos: s.sessaoMinutos })); }
  function clear() { sessao = null; sessionStorage.removeItem(KEY); }
  const token = () => (sessao ? sessao.token : '');
  const user = () => (sessao ? sessao.user : null);
  const sessaoMinutos = () => (sessao && sessao.sessaoMinutos) || 30;
  function setUser(u) { if (sessao) { sessao.user = Object.assign({}, sessao.user, u); save(sessao); } }

    /* ?c=codigo ou ?api=url definem o servidor deste aparelho */
  try {
    const q = new URLSearchParams(location.search);
    const c = (q.get('c') || '').toLowerCase();
    const api = q.get('api') || '';
    if (c && C.CLIENTES && C.CLIENTES[c]) setBackend(C.CLIENTES[c]);
    else if (/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(api)) setBackend(api);
    if (c || api) history.replaceState(null, '', location.pathname + location.hash);
  } catch (e) { /* ignora */ }

  return { backendUrl, backendFixed, setBackend, clearBackend, restore, save, clear, token, user, setUser, sessaoMinutos };
})();

/* ------------------------------ Store ------------------------------ */
const Store = (() => {
  const TABLES = ['Clientes', 'Produtos', 'Insumos', 'Fichas', 'Vendas', 'Itens', 'Pagamentos', 'Despesas', 'Usuarios'];
  const data = {};
  TABLES.forEach((t) => { data[t] = []; });
  let config = {};
  let info = {};
  const listeners = new Set();

  const keyOf = (t) => (t === 'Usuarios' ? 'email' : 'id');

  function load(d) {
    TABLES.forEach((t) => { data[t] = Array.isArray(d[t]) ? d[t] : []; });
    config = d.config || {};
    info = d.info || {};
    emit();
  }
  function merge(patch) {
    if (!patch) return;
    Object.keys(patch).forEach((t) => {
      if (!data[t] || !Array.isArray(patch[t])) return;
      const k = keyOf(t);
      patch[t].forEach((row) => {
        const i = data[t].findIndex((r) => String(r[k]) === String(row[k]));
        if (i >= 0) { const n = Object.assign({}, data[t][i], row); if (!('_pend' in row)) delete n._pend; data[t][i] = n; }
        else data[t].push(row);
      });
    });
    emit();
  }
  /** Tira registros que o servidor apagou de vez (ex.: cliente excluído sem histórico). */
  function forget(t, ids) {
    if (!data[t]) return;
    const k = keyOf(t), set = new Set(ids.map(String));
    data[t] = data[t].filter((r) => !set.has(String(r[k])));
    emit();
  }
  function remove(t, ids) {
    if (!data[t] || !ids || !ids.length) return;
    const k = keyOf(t);
    const set = new Set(ids.map(String));
    data[t] = data[t].filter((r) => !(set.has(String(r[k])) && r._pend));
    emit();
  }
  /* cópia local dos dados para abrir o app instantaneamente */
  const cacheKey = () => 'pdv_data_' + String(Auth.backendUrl()).slice(-24);
  let saveTimer = null;
  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        const s = JSON.stringify({ config, info, ...Object.fromEntries(TABLES.map((t) => [t, data[t]])) });
        if (s.length < 4500000) localStorage.setItem(cacheKey(), s);
      } catch (e) { /* cota cheia: ignora */ }
    }, 600);
  }
  function loadCache() {
    try { const s = localStorage.getItem(cacheKey()); if (s) { load(JSON.parse(s)); return true; } } catch (e) { /* ignora */ }
    return false;
  }
  function clearCache() { try { localStorage.removeItem(cacheKey()); } catch (e) { /* ignora */ } }
  function setFichas(produtoId, linhas) {
    data.Fichas = data.Fichas.filter((f) => String(f.produtoId) !== String(produtoId)).concat(linhas || []);
    emit();
  }
  function setConfig(c) { if (c) { config = c; emit(); } }
  function emit() { persist(); listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }); }
  function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  function formas() { try { return JSON.parse(config.formas || '[]'); } catch (e) { return []; } }
  function formasAtivas() { return formas().filter((f) => f.ativo !== false); }
  function forma(id) { return id === 'fiado' ? { id: 'fiado', nome: 'Fiado', tipo: 'fiado', taxa: 0 } : formas().find((f) => f.id === id) || { id, nome: id, tipo: 'outro', taxa: 0 }; }
  function usuarioNome(email) {
    const u = data.Usuarios.find((x) => String(x.email) === String(email));
    return u && u.nome ? u.nome : String(email || '').split('@')[0];
  }

  return {
    data, TABLES, load, merge, remove, forget, loadCache, clearCache, setFichas, setConfig, on, formas, formasAtivas, forma, usuarioNome,
    get config() { return config; },
    get info() { return info; },
    isAdmin: () => !!(Auth.user() && Auth.user().perfil === 'admin')
  };
})();

/* ------------------------------ Atividade / inatividade ------------------------------ */
const Activity = (() => {
  let last = Date.now();
  let lastPing = Date.now();
  let timer = null;
  let onIdle = () => {};
  function touch() { last = Date.now(); }
  function start(cb) {
    onIdle = cb;
    stop();
    ['click', 'keydown', 'touchstart', 'scroll'].forEach((ev) => window.addEventListener(ev, touch, { passive: true }));
    timer = setInterval(async () => {
      const idleMs = Date.now() - last;
      if (idleMs > Auth.sessaoMinutos() * 60000) { stop(); onIdle(); return; }
      if (Date.now() - lastPing > window.APP_CONFIG.KEEPALIVE_MS && idleMs < window.APP_CONFIG.KEEPALIVE_MS) {
        lastPing = Date.now();
        try { await Api.call('ping', {}, { silent: true, tries: 1 }); } catch (e) { /* tratado no Api */ }
      }
    }, 15000);
  }
  function stop() { if (timer) clearInterval(timer); timer = null; }
  function pinged() { lastPing = Date.now(); }
  return { touch, start, stop, pinged };
})();

/* ------------------------------ API + fila offline ------------------------------ */
const Api = (() => {
  const OUTBOX = 'pdv_outbox_v2';
  const QUEUEABLE = ['registrarVenda', 'registrarPagamento'];
  const handlers = { sessionLost: () => {}, outbox: () => {}, net: () => {}, outboxDone: () => {}, trocarSenha: () => {} };
  let online = navigator.onLine;
  let flushing = false;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function on(ev, fn) { handlers[ev] = fn; }
  function setNet(v) { if (online !== v) { online = v; handlers.net(v); } }

  async function post(body, timeoutMs = 45000) {
    const url = Auth.backendUrl();
    if (!url) throw new ApiError('Servidor não configurado.', 'CONFIG');
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, {
        method: 'POST', body: JSON.stringify(body), redirect: 'follow', signal: ctrl.signal,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }
      });
      if (!r.ok) throw new ApiError('Servidor indisponível (' + r.status + ').', 'REDE');
      let j;
      try { j = await r.json(); }
      catch (e) { throw new ApiError('O servidor não respondeu corretamente. Confira a URL e se a implantação está com acesso "Qualquer pessoa".', 'CONFIG'); }
      setNet(true);
      return j;
    } catch (e) {
      if (e instanceof ApiError) throw e;
      setNet(false);
      throw new ApiError(e.name === 'AbortError' ? 'A conexão demorou demais.' : 'Sem conexão com o servidor.', 'REDE');
    } finally {
      clearTimeout(t);
    }
  }

  function apply(j) {
    if (j.patch) Store.merge(j.patch);
    if (j.config) Store.setConfig(j.config);
    if (j.fichas) Store.setFichas(j.fichas.produtoId, j.fichas.linhas);
    if (j.data) Store.load(j.data);
    if (j.user) Auth.setUser(j.user);
  }

  /** opts: { idem, tries, queue, descricao, silent } */
  async function call(action, payload = {}, opts = {}) {
    const idem = opts.idem || (QUEUEABLE.includes(action) ? U.uid('K') : '');
    const tries = opts.tries || 3;
    let last;
    for (let i = 0; i < tries; i++) {
      try {
        const j = await post({ action, token: Auth.token(), idem, payload });
        if (!j.ok) {
          const err = new ApiError(j.erro || 'Erro no servidor.', j.codigo, j.extra);
          if (err.codigo === 'SESSAO') handlers.sessionLost(err.message);
          if (err.codigo === 'TROCAR_SENHA') handlers.trocarSenha();
          throw err;
        }
        apply(j);
        Activity.touch(); Activity.pinged();
        j.idem = idem;
        return j;
      } catch (e) {
        last = e;
        if (e.codigo !== 'REDE') throw e;
        if (i < tries - 1) await sleep(900 * (i + 1));
      }
    }
    if (opts.queue && QUEUEABLE.includes(action)) {
      enqueue({ action, payload, idem, criadoEm: Date.now(), descricao: opts.descricao || action, erro: '' });
      last.queued = true;
      last.idem = idem;
    }
    throw last;
  }

  async function login(usuario, senha) {
    const j = await post({ action: 'login', payload: { usuario, senha } });
    if (!j.ok) throw new ApiError(j.erro || 'Falha no login.', j.codigo, j.extra);
    return j;
  }

  /* --- fila de pendências (mesma chave idem: o servidor nunca duplica) --- */
  function outbox() { try { return JSON.parse(localStorage.getItem(OUTBOX) || '[]'); } catch (e) { return []; } }
  function saveOutbox(list) { localStorage.setItem(OUTBOX, JSON.stringify(list)); handlers.outbox(list); }
  function enqueue(op) { const l = outbox(); if (!l.find((x) => x.idem === op.idem)) l.push(op); saveOutbox(l); }
  function discard(idem) { saveOutbox(outbox().filter((x) => x.idem !== idem)); }

  async function flush() {
    if (flushing || !Auth.token()) return;
    const list = outbox();
    if (!list.length) return;
    flushing = true;
    try {
      for (const op of list) {
        try {
          const j = await call(op.action, op.payload, { idem: op.idem, tries: 1 });
          discard(op.idem);
          handlers.outboxDone(op, j, null);
        } catch (e) {
          if (e.codigo === 'REDE') break;
          if (e.codigo === 'SESSAO') break;
          const l = outbox();
          const it = l.find((x) => x.idem === op.idem);
          if (it) { it.erro = e.message; it.codigo = e.codigo; saveOutbox(l); }
          handlers.outboxDone(op, null, e);
        }
      }
    } finally {
      flushing = false;
      if (outbox().some((o) => !o.erro) && Api.online) setTimeout(flush, 300);
    }
  }

  window.addEventListener('online', () => { setNet(true); flush(); });
  window.addEventListener('offline', () => setNet(false));
  setInterval(() => { if (outbox().some((o) => !o.erro)) flush(); }, window.APP_CONFIG.OUTBOX_RETRY_MS);

  function warm() { const u = Auth.backendUrl(); if (u) fetch(u, { method: 'GET' }).catch(() => {}); }

  return { call, login, on, outbox, discard, flush, enqueue, warm, get online() { return online; } };
})();
