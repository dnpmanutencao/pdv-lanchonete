/**
 * =============================================================================
 *  PDV + Fiados — SERVIDOR (Google Apps Script, gratuito, na conta do dono)
 * =============================================================================
 *  - Os dados ficam NESTA planilha (do dono). Funcionários NÃO têm acesso a ela:
 *    tudo passa por este servidor, que confere login, permissões e regras.
 *  - Login individual com usuário e senha do próprio sistema (senha com hash
 *    e sal, bloqueio por tentativas, troca obrigatória no primeiro acesso).
 *  - Movimentações financeiras nunca são apagadas: só cancelamento/estorno com
 *    motivo, responsável, data e hora. Tudo vai para a aba Auditoria.
 *  - Proteção contra duplicidade (chave idempotente + trava + alerta).
 *  - Backup automático diário em pasta separada + teste semanal de restauração.
 *
 *  INSTALAÇÃO (uma vez):
 *   1. Crie uma planilha Google nova (ex.: "Vai um Café - Sistema").
 *   2. Extensões › Apps Script. Apague o conteúdo e cole ESTE arquivo inteiro.
 *   3. Salve, escolha a função "instalar" e clique em Executar. Autorize.
 *      Veja em "Registro de execução" o usuário "suporte" e a senha inicial.
 *   4. Implantar › Nova implantação › tipo "App da Web":
 *        Executar como: Eu  |  Quem pode acessar: Qualquer pessoa
 *      Copie a URL do app da Web (termina em /exec).
 * =============================================================================
 */

const VERSION = '2.6.3';
const SUPORTE = 'suporte';
const TZ = 'America/Sao_Paulo';
const BACKUP_FOLDER = 'PDV - Backups (não apagar)';
const FILES_FOLDER = 'PDV - Comprovantes';
const FOTOS_FOLDER = 'PDV - Fotos de produtos';
const KEEP_BACKUPS = 30;

const SCHEMA = {
  Config: ['chave', 'valor', 'atualizadoEm', 'atualizadoPor'],
  Usuarios: ['email', 'nome', 'perfil', 'ativo', 'pinHash', 'criadoEm', 'criadoPor', 'ultimoAcesso', 'senhaHash', 'senhaSalt', 'trocarSenha', 'tentativas', 'bloqueadoAte'],
  Clientes: ['id', 'nome', 'apelido', 'telefone', 'cpf', 'obs', 'limite', 'prazoDias', 'bloqueado', 'motivoBloqueio', 'ativo', 'criadoEm', 'criadoPor', 'atualizadoEm', 'atualizadoPor', 'excluido'],
  Produtos: ['id', 'tipo', 'nome', 'categoria', 'unidade', 'preco', 'custo', 'estoque', 'estoqueMin', 'ativo', 'criadoEm', 'atualizadoEm', 'atualizadoPor', 'foto', 'excluido'],
  Insumos: ['id', 'nome', 'unidade', 'custo', 'estoque', 'estoqueMin', 'atualizadoEm', 'atualizadoPor'],
  Fichas: ['produtoId', 'insumoId', 'quantidade', 'unidade'],
  Vendas: ['id', 'data', 'clienteId', 'forma', 'subtotal', 'desconto', 'total', 'taxa', 'liquido', 'cmv', 'recebido', 'troco', 'vencimento', 'transacao', 'obs', 'operador', 'status', 'canceladoEm', 'canceladoPor', 'motivoCancelamento', 'autorizadoPor', 'idem', 'baixa'],
  Itens: ['id', 'vendaId', 'data', 'produtoId', 'nome', 'quantidade', 'unidade', 'preco', 'total', 'cmv', 'avulso', 'justificativa'],
  Pagamentos: ['id', 'data', 'clienteId', 'valor', 'forma', 'taxa', 'obs', 'comprovante', 'operador', 'status', 'estornadoEm', 'estornadoPor', 'motivoEstorno', 'autorizadoPor', 'idem'],
  Despesas: ['id', 'data', 'descricao', 'categoria', 'valor', 'forma', 'operador', 'status', 'canceladoEm', 'canceladoPor', 'motivo', 'criadoEm'],
  Auditoria: ['data', 'usuario', 'acao', 'entidade', 'entidadeId', 'antes', 'depois', 'motivo', 'autorizadoPor']
};

const TEXT_COLS = ['id', 'data', 'email', 'chave', 'criadoEm', 'atualizadoEm', 'canceladoEm', 'estornadoEm', 'ultimoAcesso',
  'vencimento', 'telefone', 'cpf', 'vendaId', 'clienteId', 'produtoId', 'insumoId', 'entidadeId', 'idem', 'pinHash',
  'usuario', 'operador', 'senhaHash', 'senhaSalt', 'bloqueadoAte', 'criadoPor', 'atualizadoPor', 'canceladoPor', 'estornadoPor', 'autorizadoPor', 'transacao', 'baixa', 'antes', 'depois'];

const DEFAULT_FORMAS = [
  { id: 'dinheiro', nome: 'Dinheiro', tipo: 'dinheiro', taxa: 0, ativo: true },
  { id: 'pix', nome: 'PIX', tipo: 'pix', taxa: 0, ativo: true },
  { id: 'debito', nome: 'Débito', tipo: 'cartao', taxa: 1.99, ativo: true },
  { id: 'credito', nome: 'Crédito', tipo: 'cartao', taxa: 4.99, ativo: true },
  { id: 'outros', nome: 'Outros', tipo: 'outro', taxa: 0, ativo: true }
];

const DEFAULT_CONFIG = {
  nome: 'Vai um Café', fantasia: '', cnpj: '', telefone: '', endereco: '', cidade: '',
  pixChave: '', pixNome: '', pixCidade: '', logo: '', corPrimaria: '#6b3f26',
  cupomLargura: '80', impressoraModo: 'navegador', mensagemCupom: 'Obrigado pela preferência!',
  prazoPadrao: '30', limitePadrao: '', alertaLimitePct: '80', bloquearVencidos: 'false',
  vencimentoRegra: 'diaUtil', vencimentoDiaUtil: '5', controlarEstoque: 'false', autoWhatsapp: 'true', autoImprimir: 'true', waModo: 'manual',
  janelaDuplicidadeMin: '10', sessaoMinutos: '30', diasSemMovimento: '30',
  formas: JSON.stringify(DEFAULT_FORMAS),
  ultimoBackup: '', ultimoTesteRestauracao: '', resultadoTesteRestauracao: ''
};
const CONFIG_EDITAVEL = ['nome', 'fantasia', 'cnpj', 'telefone', 'endereco', 'cidade', 'pixChave', 'pixNome', 'pixCidade', 'logo',
  'corPrimaria', 'cupomLargura', 'impressoraModo', 'mensagemCupom', 'prazoPadrao', 'limitePadrao', 'alertaLimitePct', 'bloquearVencidos',
  'vencimentoRegra', 'vencimentoDiaUtil', 'controlarEstoque', 'autoWhatsapp', 'autoImprimir', 'waModo',
  'janelaDuplicidadeMin', 'sessaoMinutos', 'diasSemMovimento', 'formas'];

const UNITS = { kg: { base: 'g', f: 1000 }, g: { base: 'g', f: 1 }, L: { base: 'ml', f: 1000 }, ml: { base: 'ml', f: 1 }, un: { base: 'un', f: 1 } };

/* ============================ Utilitários ============================ */
function E(msg, codigo, extra) { const e = new Error(msg); e.codigo = codigo || ''; e.extra = extra || null; return e; }
function num(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  const s = String(v == null ? '' : v).trim().replace(/\s|R\$/g, '');
  if (!s) return 0;
  const n = s.indexOf(',') >= 0 ? parseFloat(s.replace(/\./g, '').replace(',', '.')) : parseFloat(s);
  return isFinite(n) ? n : 0;
}
function r2(v) { return Math.round((num(v) + Number.EPSILON) * 100) / 100; }
function r4(v) { return Math.round((num(v) + Number.EPSILON) * 10000) / 10000; }
function str(v, max) { return String(v == null ? '' : v).trim().slice(0, max || 200); }
function digits(v) { return String(v == null ? '' : v).replace(/\D/g, ''); }
function isTrue(v) { return v === true || String(v).toLowerCase() === 'true'; }
function now() { return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ss"); }
function today() { return now().slice(0, 10); }
function parseLocal(s) {
  const t = String(s || '');
  if (!t) return null;
  try { return Utilities.parseDate(t.length > 10 ? t.slice(0, 19) : t + 'T12:00:00', TZ, "yyyy-MM-dd'T'HH:mm:ss"); } catch (e) { return null; }
}
function addDays(s, n) { const d = parseLocal(String(s).slice(0, 10)); d.setDate(d.getDate() + n); return Utilities.formatDate(d, TZ, 'yyyy-MM-dd'); }
function brl(v) { return 'R$ ' + r2(v).toFixed(2).replace('.', ','); }
function fmtBr(s) { return s ? String(s).slice(0, 10).split('-').reverse().join('/') : ''; }
function uid(p) { return (p || '') + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase(); }
function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function clone(o) { return o ? JSON.parse(JSON.stringify(o)) : null; }
function cell(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
  return v;
}
function validCpf(c) {
  c = digits(c);
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (let t = 9; t < 11; t++) {
    let s = 0;
    for (let i = 0; i < t; i++) s += Number(c[i]) * (t + 1 - i);
    if (((s * 10) % 11) % 10 !== Number(c[t])) return false;
  }
  return true;
}
function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function ownerEmail() { return SUPORTE; }

/* ============================ Vencimento: N-ésimo dia útil ============================ */
function pascoa(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, mes - 1, dia, 12);
}
function feriados(y) {
  const f = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].map((x) => y + '-' + x);
  const p = pascoa(y);
  [-48, -47, -2, 60].forEach((n) => { const d = new Date(p); d.setDate(d.getDate() + n); f.push(Utilities.formatDate(d, TZ, 'yyyy-MM-dd')); });
  return f;
}
/** N-ésimo dia útil do mês seguinte à data (seg a sex, sem feriados nacionais/carnaval/Sexta Santa/Corpus Christi). */
function diaUtilMesSeguinte(dataStr, n) {
  const d0 = parseLocal(String(dataStr).slice(0, 10));
  let d = new Date(d0.getFullYear(), d0.getMonth() + 1, 1, 12);
  const fer = feriados(d.getFullYear());
  let c = 0;
  for (let i = 0; i < 40; i++) {
    const s = Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
    if (d.getDay() !== 0 && d.getDay() !== 6 && fer.indexOf(s) < 0) { c++; if (c >= n) return s; }
    d.setDate(d.getDate() + 1);
  }
  return Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
}
function calcVencimento(data, cliente) {
  const cfg = cfgAll();
  if (cfg.vencimentoRegra === 'diaUtil') return diaUtilMesSeguinte(data, Math.max(1, Math.round(num(cfg.vencimentoDiaUtil) || 5)));
  const prazo = cliente && String(cliente.prazoDias) !== '' ? cliente.prazoDias : cfg.prazoPadrao;
  return String(prazo) === '' ? '' : addDays(data, Math.max(0, Math.round(num(prazo))));
}

/* ============================ Banco (planilha) ============================ */
const CACHED = { Config: 1, Usuarios: 1 };
const DB = {
  _c: {},
  _h: {},
  head(n) {
    if (this._c[n]) return this._c[n].h;
    if (!this._h[n]) { const s = this.sheet(n); this._h[n] = s.getRange(1, 1, 1, Math.max(1, s.getLastColumn())).getValues()[0].map(String); }
    return this._h[n];
  },
  /** Acrescenta uma coluna nova na tabela (atualização de versão sem reinstalar). */
  ensureCol(n, k) {
    const h = this.head(n);
    if (h.indexOf(k) >= 0) return;
    const s = this.sheet(n);
    s.getRange(1, h.length + 1).setValue(k).setFontWeight('bold');
    delete this._h[n]; delete this._c[n]; this.touch(n);
  },
  touch(n) { if (CACHED[n]) CacheService.getScriptCache().remove('tbl:' + n); },
  sheet(n) {
    const ss = SpreadsheetApp.getActive();
    const s = ss.getSheetByName(n);
    if (!s) throw E('Tabela ' + n + ' não encontrada. Rode a função instalar().');
    return s;
  },
  all(n) {
    if (this._c[n]) return this._c[n];
    if (CACHED[n]) {
      const raw = CacheService.getScriptCache().get('tbl:' + n);
      if (raw) {
        const t = JSON.parse(raw);
        t.rows.forEach((o) => { const r = o.__r; delete o.__r; Object.defineProperty(o, '_row', { value: r, enumerable: false, writable: true }); });
        this._c[n] = t;
        return t;
      }
    }
    const v = this.sheet(n).getDataRange().getValues();
    const h = (v[0] || []).map(String);
    const rows = [];
    for (let i = 1; i < v.length; i++) {
      const r = v[i];
      if (r.every((c) => c === '' || c === null)) continue;
      const o = {};
      h.forEach((k, j) => {
        if (!k) return;
        const x = r[j];
        o[k] = x instanceof Date ? Utilities.formatDate(x, TZ, "yyyy-MM-dd'T'HH:mm:ss") : x;
      });
      Object.defineProperty(o, '_row', { value: i + 1, enumerable: false, writable: true });
      rows.push(o);
    }
    this._c[n] = { h, rows };
    if (CACHED[n]) { try { CacheService.getScriptCache().put('tbl:' + n, JSON.stringify({ h, rows: rows.map((o) => Object.assign({ __r: o._row }, o)) }), 21600); } catch (e) { /* grande demais */ } }
    return this._c[n];
  },
  rows(n) { return this.all(n).rows; },
  find(n, k, val) { return this.rows(n).find((r) => String(r[k]) === String(val)); },
  /** Busca rápida (TextFinder) sem carregar a tabela inteira. */
  findFast(n, k, val) {
    if (!val) return null;
    if (this._c[n]) return this.find(n, k, val) || null;
    const h = this.head(n);
    const ci = h.indexOf(k);
    const s = this.sheet(n);
    const last = s.getLastRow();
    if (ci < 0 || last < 2) return null;
    const c = s.getRange(2, ci + 1, last - 1, 1).createTextFinder(String(val)).matchEntireCell(true).findNext();
    if (!c) return null;
    const r = c.getRow();
    const v = s.getRange(r, 1, 1, h.length).getValues()[0];
    const o = {};
    h.forEach((kk, j) => { if (kk) o[kk] = v[j] instanceof Date ? Utilities.formatDate(v[j], TZ, "yyyy-MM-dd'T'HH:mm:ss") : v[j]; });
    Object.defineProperty(o, '_row', { value: r, enumerable: false, writable: true });
    return o;
  },
  insert(n, objs) {
    if (!objs.length) return;
    const h = this.head(n);
    const s = this.sheet(n);
    const start = s.getLastRow() + 1;
    const need = start + objs.length - 1 - s.getMaxRows();
    if (need > 0) s.insertRowsAfter(s.getMaxRows(), need + 200);
    s.getRange(start, 1, objs.length, h.length).setValues(objs.map((o) => h.map((k) => cell(o[k]))));
    objs.forEach((o, i) => { Object.defineProperty(o, '_row', { value: start + i, enumerable: false, writable: true }); if (this._c[n]) this._c[n].rows.push(o); });
    this.touch(n);
  },
  update(n, o) {
    const h = this.head(n);
    this.sheet(n).getRange(o._row, 1, 1, h.length).setValues([h.map((k) => cell(o[k]))]);
    this.touch(n);
  },
  replaceAll(n, objs) {
    const s = this.sheet(n);
    const last = s.getLastRow();
    if (last > 1) s.getRange(2, 1, last - 1, Math.max(1, s.getLastColumn())).clearContent();
    delete this._c[n]; delete this._h[n];
    this.touch(n);
    this.all(n);
    this.insert(n, objs);
  }
};

function cfgAll() {
  const o = Object.assign({}, DEFAULT_CONFIG);
  DB.rows('Config').forEach((r) => { if (r.chave) o[r.chave] = String(r.valor); });
  return o;
}
function setCfg(k, v, user) {
  const r = DB.find('Config', 'chave', k);
  if (r) { r.valor = String(v); r.atualizadoEm = now(); r.atualizadoPor = user ? user.email : 'sistema'; DB.update('Config', r); }
  else DB.insert('Config', [{ chave: k, valor: String(v), atualizadoEm: now(), atualizadoPor: user ? user.email : 'sistema' }]);
}
function formas() { try { return JSON.parse(cfgAll().formas || '[]'); } catch (e) { return DEFAULT_FORMAS; } }

function audit(user, acao, entidade, id, antes, depois, motivo, autorizadoPor) {
  DB.insert('Auditoria', [{
    data: now(), usuario: user ? user.email : 'sistema', acao, entidade: entidade || '', entidadeId: id || '',
    antes: antes ? JSON.stringify(antes).slice(0, 40000) : '', depois: depois ? JSON.stringify(depois).slice(0, 40000) : '',
    motivo: motivo || '', autorizadoPor: autorizadoPor || ''
  }]);
}

/* ============================ Instalação ============================ */
function instalar() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(SCHEMA).forEach((n) => {
    let s = ss.getSheetByName(n);
    if (!s) s = ss.insertSheet(n);
    let h = s.getLastColumn() ? s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(String) : [];
    if (!h.some((x) => x)) h = [];
    const miss = SCHEMA[n].filter((c) => h.indexOf(c) < 0);
    if (miss.length) { s.getRange(1, h.length + 1, 1, miss.length).setValues([miss]); h = h.concat(miss); }
    s.getRange(1, 1, 1, h.length).setFontWeight('bold').setBackground('#efe7df');
    s.setFrozenRows(1);
    h.forEach((c, i) => {
      if (TEXT_COLS.indexOf(c) >= 0 || (n === 'Config' && c === 'valor')) s.getRange(1, i + 1, s.getMaxRows(), 1).setNumberFormat('@');
    });
    const prot = s.getProtections(SpreadsheetApp.ProtectionType.SHEET);
    if (!prot.length) s.protect().setDescription('Altere somente pelo sistema (histórico protegido).').setWarningOnly(true);
  });
  ss.getSheets().forEach((s) => {
    if (!SCHEMA[s.getName()] && s.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s);
  });
  DB._c = {};
  const cfg = cfgAll();
  Object.keys(DEFAULT_CONFIG).forEach((k) => { if (!DB.find('Config', 'chave', k)) setCfg(k, cfg[k], null); });
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('salt')) props.setProperty('salt', Utilities.getUuid());
  let senha = '';
  if (!DB.find('Usuarios', 'email', SUPORTE)) {
    senha = senhaTemp();
    DB.insert('Usuarios', [Object.assign({ email: SUPORTE, nome: 'Suporte', perfil: 'admin', ativo: 'true', pinHash: '', criadoEm: now(), criadoPor: 'instalação', ultimoAcesso: '', tentativas: 0, bloqueadoAte: '' }, novaSenhaCampos(senha, true))]);
  }
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (['backupDiario', 'testeSemanal'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('backupDiario').timeBased().everyDays(1).atHour(3).inTimezone(TZ).create();
  ScriptApp.newTrigger('testeSemanal').timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(4).inTimezone(TZ).create();
  pasta(BACKUP_FOLDER); pasta(FILES_FOLDER); DB.ensureCol('Produtos', 'foto');
  audit(null, 'INSTALACAO', 'Sistema', VERSION, null, null, '', '');
  Logger.log(senha ? 'Instalado. Usuário: suporte | Senha inicial: ' + senha + ' (será pedida a troca no 1º acesso).' : 'Atualizado. Usuário suporte já existia.');
  Logger.log('Agora: Implantar › Nova implantação › App da Web (Executar como: Eu; Quem pode acessar: Qualquer pessoa).');
  return senha;
}

/** Rode pelo editor se perder a senha do usuário suporte. */
function redefinirSenhaSuporte() {
  DB._c = {};
  const u = DB.find('Usuarios', 'email', SUPORTE);
  const senha = senhaTemp();
  Object.assign(u, novaSenhaCampos(senha, true), { ativo: 'true', perfil: 'admin', tentativas: 0, bloqueadoAte: '' });
  DB.update('Usuarios', u);
  audit(null, 'SENHA_REDEFINIDA', 'Usuario', SUPORTE, null, null, 'pelo editor do script', '');
  Logger.log('Usuário: suporte | Nova senha: ' + senha);
  return senha;
}

/* ============================ HTTP ============================ */
function doGet() { return json({ ok: true, app: 'PDV + Fiados', versao: VERSION }); }

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (x) { return json({ ok: false, erro: 'Requisição inválida.' }); }
  try {
    if (req.action === 'login') return json(withLock(() => login(req.payload || {})));
    const user = sessao(req.token);
    const a = ACTIONS[req.action];
    if (!a) throw E('Ação desconhecida: ' + req.action);
    if (user.trocarSenha && ['alterarSenha', 'logout', 'ping'].indexOf(req.action) < 0) throw E('Troque sua senha para continuar.', 'TROCAR_SENHA');
    if (a.admin && user.perfil !== 'admin') throw E('Apenas o administrador pode fazer isso.', 'PERMISSAO');
    const idem = str(req.idem, 60);
    const cache = CacheService.getScriptCache();
    if (idem) { const c = cache.get('idem:' + idem); if (c) return json(JSON.parse(c)); }
    const run = () => {
      if (idem) { const c = cache.get('idem:' + idem); if (c) return JSON.parse(c); }
      const out = Object.assign({ ok: true }, a.run(user, req.payload || {}, idem) || {});
      const wp = out._wa; delete out._wa;
      if (idem) { try { cache.put('idem:' + idem, JSON.stringify(out), 21600); } catch (x) { /* grande demais p/ cache: a planilha garante */ } }
      return wp ? Object.assign({ _wa: wp }, out) : out;
    };
    const res = a.read ? run() : withLock(run);
    if (res._wa) { const v = res._wa; delete res._wa; res.wa = waEnviarVenda(user, v); }
    return json(res);
  } catch (err) {
    return json({ ok: false, erro: err.message, codigo: err.codigo || '', extra: err.extra || null });
  }
}

function withLock(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw E('Sistema ocupado. Tente novamente em alguns segundos.', 'REDE');
  try { DB._c = {}; DB._h = {}; return fn(); } finally { lock.releaseLock(); }
}

/* ============================ Sessão / Login ============================ */
function ttl() { return Math.min(21600, Math.max(300, Math.round(num(cfgAll().sessaoMinutos) * 60) || 1800)); }

function hex(bytes) { return bytes.map((x) => ('0' + (x & 0xff).toString(16)).slice(-2)).join(''); }
function hashSenha(senha, salt) {
  let h = salt + ':' + senha;
  for (let i = 0; i < 1500; i++) h = hex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
  return h;
}
function senhaTemp() {
  const c = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 10; i++) s += c[Math.floor(Math.random() * c.length)];
  return s;
}
function validarSenha(s) { if (String(s || '').length < 6) throw E('A senha deve ter pelo menos 6 caracteres.'); return String(s); }
function novaSenhaCampos(senha, trocar) { const salt = Utilities.getUuid(); return { senhaSalt: salt, senhaHash: hashSenha(senha, salt), trocarSenha: String(!!trocar) }; }
function pubUser(u) { return { email: u.email, nome: u.nome, perfil: u.perfil, owner: u.email === SUPORTE, temPin: !!u.pinHash, trocarSenha: isTrue(u.trocarSenha) }; }

function login(p) {
  const usuario = str(p.usuario, 40).toLowerCase();
  const u = DB.find('Usuarios', 'email', usuario);
  const negar = (m) => { audit({ email: usuario }, 'LOGIN_NEGADO', 'Usuario', usuario, null, null, m, ''); return E('Usuário ou senha inválidos.', 'SESSAO'); };
  if (!u || !u.senhaHash) throw negar('Usuário inexistente');
  if (u.bloqueadoAte && String(u.bloqueadoAte) > now()) throw E('Acesso bloqueado por tentativas erradas até ' + String(u.bloqueadoAte).slice(11, 16) + '. Aguarde ou peça ao administrador para redefinir a senha.', 'SESSAO');
  if (hashSenha(String(p.senha || ''), u.senhaSalt) !== u.senhaHash) {
    u.tentativas = num(u.tentativas) + 1;
    if (u.tentativas >= 5) { u.bloqueadoAte = Utilities.formatDate(new Date(Date.now() + 15 * 60000), TZ, "yyyy-MM-dd'T'HH:mm:ss"); u.tentativas = 0; }
    DB.update('Usuarios', u);
    throw negar('Senha incorreta');
  }
  if (!isTrue(u.ativo)) throw negar('Usuário inativo');
  u.tentativas = 0; u.bloqueadoAte = ''; u.ultimoAcesso = now();
  DB.update('Usuarios', u);
  const token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('s:' + token, JSON.stringify({ email: u.email }), ttl());
  audit({ email: u.email }, 'LOGIN', 'Usuario', u.email, null, null, '', '');
  const user = pubUser(u);
  return { ok: true, token, user, sessaoMinutos: num(cfgAll().sessaoMinutos) || 30, data: user.trocarSenha ? null : dados(user) };
}

function sessao(token) {
  if (!token) throw E('Faça login para continuar.', 'SESSAO');
  const c = CacheService.getScriptCache();
  const raw = c.get('s:' + token);
  if (!raw) throw E('Sessão encerrada por inatividade. Entre novamente.', 'SESSAO');
  const s = JSON.parse(raw);
  const u = DB.find('Usuarios', 'email', s.email);
  if (!u || !isTrue(u.ativo)) { c.remove('s:' + token); throw E('Seu acesso foi desativado.', 'SESSAO'); }
  c.put('s:' + token, raw, ttl());
  return Object.assign(pubUser(u), { token });
}

function dados(user) {
  const strip = (rows) => rows.map((r) => Object.assign({}, r));
  const admin = user.perfil === 'admin';
  const cfg = cfgAll();
  return {
    config: cfg,
    Clientes: strip(DB.rows('Clientes')),
    Produtos: strip(DB.rows('Produtos')).map((p) => (admin ? p : Object.assign(p, { custo: '' }))),
    Insumos: admin ? strip(DB.rows('Insumos')) : [],
    Fichas: admin ? strip(DB.rows('Fichas')) : [],
    Vendas: strip(DB.rows('Vendas')).map((v) => (admin ? v : Object.assign(v, { cmv: '', baixa: '' }))),
    Itens: strip(DB.rows('Itens')).map((i) => (admin ? i : Object.assign(i, { cmv: '' }))),
    Pagamentos: strip(DB.rows('Pagamentos')),
    Despesas: admin ? strip(DB.rows('Despesas')) : [],
    Usuarios: DB.rows('Usuarios').map((u) => (admin
      ? { email: u.email, nome: u.nome, perfil: u.perfil, ativo: u.ativo, temPin: !!u.pinHash, ultimoAcesso: u.ultimoAcesso, criadoEm: u.criadoEm }
      : { email: u.email, nome: u.nome, perfil: u.perfil })),
    info: { versao: VERSION, owner: ownerEmail(), servidorAgora: now() }
  };
}

/* ============================ Autorizações ============================ */
function hashPin(pin) {
  const salt = PropertiesService.getScriptProperties().getProperty('salt') || 'pdv';
  const d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pin, Utilities.Charset.UTF_8);
  return d.map((b) => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}

function validarPinAdmin(user, pin, contexto) {
  const c = CacheService.getScriptCache();
  const k = 'pinTry:' + user.email;
  const tries = num(c.get(k));
  if (tries >= 5) throw E('Muitas tentativas de PIN. Aguarde 10 minutos.', 'AUTORIZAR');
  const h = hashPin(String(pin || ''));
  const adm = DB.rows('Usuarios').find((u) => u.perfil === 'admin' && isTrue(u.ativo) && u.pinHash && u.pinHash === h);
  if (!adm) {
    c.put(k, String(tries + 1), 600);
    audit(user, 'AUTORIZACAO_NEGADA', 'Autorizacao', '', null, null, contexto, '');
    throw E('PIN de administrador inválido.', 'AUTORIZAR', { motivos: [contexto] });
  }
  c.remove(k);
  return adm.email;
}

/** Exceções de regra (limite, bloqueio, vencido): admin confirma; funcionário precisa do PIN de um admin. */
function exigirExcecao(user, p, motivos) {
  if (!motivos.length) return '';
  if (user.perfil === 'admin') {
    if (p.confirmarExcecao) return user.email;
    throw E(motivos.join('\n'), 'CONFIRMAR', { tipo: 'excecao', motivos });
  }
  const pin = p.autorizacao && p.autorizacao.pin;
  if (!pin) throw E(motivos.join('\n'), 'AUTORIZAR', { motivos });
  return validarPinAdmin(user, pin, motivos.join(' | '));
}

/** Correções (cancelamento/estorno): admin direto; funcionário com PIN de admin. */
function exigirAdminOuPin(user, p, contexto) {
  if (user.perfil === 'admin') return user.email;
  const pin = p.autorizacao && p.autorizacao.pin;
  if (!pin) throw E(contexto + ' exige autorização do administrador.', 'AUTORIZAR', { motivos: [contexto] });
  return validarPinAdmin(user, pin, contexto);
}

function exigirMotivo(m) { const s = str(m, 300); if (s.length < 5) throw E('Informe o motivo (mínimo 5 caracteres).'); return s; }

/* ============================ Regras de fiado ============================ */
function saldoCliente(id) {
  let s = 0;
  DB.rows('Vendas').forEach((v) => { if (String(v.clienteId) === String(id) && v.forma === 'fiado' && v.status !== 'CANCELADA') s += num(v.total); });
  DB.rows('Pagamentos').forEach((p) => { if (String(p.clienteId) === String(id) && p.status !== 'ESTORNADO') s -= num(p.valor); });
  return r2(s);
}
function vencidosCliente(id) {
  let pago = 0;
  DB.rows('Pagamentos').forEach((p) => { if (String(p.clienteId) === String(id) && p.status !== 'ESTORNADO') pago += num(p.valor); });
  const debs = DB.rows('Vendas').filter((v) => String(v.clienteId) === String(id) && v.forma === 'fiado' && v.status !== 'CANCELADA')
    .sort((a, b) => String(a.data).localeCompare(String(b.data)));
  const hoje = today();
  let total = 0, desde = '';
  debs.forEach((d) => {
    const ab = Math.min(pago, num(d.total));
    pago = r2(pago - ab);
    const aberto = r2(num(d.total) - ab);
    if (aberto > 0.004 && d.vencimento && String(d.vencimento).slice(0, 10) < hoje) {
      total += aberto;
      if (!desde) desde = String(d.vencimento).slice(0, 10);
    }
  });
  return { total: r2(total), desde };
}

/* ============================ Estoque ============================ */
function convert(q, from, to) {
  const A = UNITS[from], B = UNITS[to];
  if (!A || !B || A.base !== B.base) throw E('Unidades incompatíveis na ficha técnica: ' + from + ' → ' + to);
  return num(q) * A.f / B.f;
}
function custoProduto(p) {
  if (p.tipo !== 'fabricado') return num(p.custo);
  return DB.rows('Fichas').filter((f) => String(f.produtoId) === String(p.id)).reduce((s, f) => {
    const i = DB.find('Insumos', 'id', f.insumoId);
    return i ? s + num(i.custo) * convert(f.quantidade, f.unidade, i.unidade) : s;
  }, 0);
}
function somarBaixa(p, q, baixa) {
  if (p.tipo === 'fabricado') {
    DB.rows('Fichas').filter((f) => String(f.produtoId) === String(p.id)).forEach((f) => {
      const i = DB.find('Insumos', 'id', f.insumoId);
      if (!i) return;
      baixa.i[i.id] = r4((baixa.i[i.id] || 0) + convert(f.quantidade, f.unidade, i.unidade) * q);
    });
  } else {
    baixa.p[p.id] = r4((baixa.p[p.id] || 0) + q);
  }
}
function aplicarBaixa(baixa, sinal, user) {
  const prods = [], ins = [];
  Object.keys(baixa.p || {}).forEach((id) => {
    const p = DB.find('Produtos', 'id', id);
    if (!p) return;
    p.estoque = r4(num(p.estoque) - sinal * num(baixa.p[id]));
    p.atualizadoEm = now(); p.atualizadoPor = user.email;
    DB.update('Produtos', p); prods.push(Object.assign({}, p));
  });
  Object.keys(baixa.i || {}).forEach((id) => {
    const i = DB.find('Insumos', 'id', id);
    if (!i) return;
    i.estoque = r4(num(i.estoque) - sinal * num(baixa.i[id]));
    i.atualizadoEm = now(); i.atualizadoPor = user.email;
    DB.update('Insumos', i); ins.push(Object.assign({}, i));
  });
  return { prods, ins };
}

/* ============================ Arquivos / Backup ============================ */
function pasta(nome) { const it = DriveApp.getFoldersByName(nome); return it.hasNext() ? it.next() : DriveApp.createFolder(nome); }

function salvarFoto(f, nome, antiga) {
  const mime = String(f.mime || '');
  if (!/^image\/(jpeg|png|webp)$/.test(mime)) throw E('A foto deve ser JPG, PNG ou WEBP.');
  const bytes = Utilities.base64Decode(f.base64);
  if (bytes.length > 1.5 * 1024 * 1024) throw E('Foto muito grande.');
  const file = pasta(FOTOS_FOLDER).createFile(Utilities.newBlob(bytes, mime, nome));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  apagarFoto(antiga);
  return 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w400';
}
function apagarFoto(url) {
  const m = String(url || '').match(/[?&]id=([\w-]+)/);
  if (m) { try { DriveApp.getFileById(m[1]).setTrashed(true); } catch (e) { /* já removida */ } }
}

function salvarArquivo(f, nome) {
  if (!f || !f.base64) return '';
  const mime = String(f.mime || '');
  if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(mime)) throw E('Comprovante deve ser imagem (JPG/PNG) ou PDF.');
  const bytes = Utilities.base64Decode(f.base64);
  if (bytes.length > 8 * 1024 * 1024) throw E('Comprovante muito grande (máximo 8 MB).');
  return pasta(FILES_FOLDER).createFile(Utilities.newBlob(bytes, mime, nome)).getUrl();
}

function fazerBackup(rotulo) {
  const ss = SpreadsheetApp.getActive();
  const nome = 'Backup ' + ss.getName() + ' ' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH-mm') + (rotulo ? ' (' + rotulo + ')' : '');
  const f = DriveApp.getFileById(ss.getId()).makeCopy(nome, pasta(BACKUP_FOLDER));
  const files = [];
  const it = pasta(BACKUP_FOLDER).getFiles();
  while (it.hasNext()) files.push(it.next());
  files.sort((a, b) => b.getDateCreated() - a.getDateCreated());
  files.slice(KEEP_BACKUPS).forEach((x) => x.setTrashed(true));
  setCfg('ultimoBackup', now(), null);
  return { id: f.getId(), nome, url: f.getUrl() };
}

function listarBackupsInt() {
  const out = [];
  const it = pasta(BACKUP_FOLDER).getFiles();
  while (it.hasNext()) {
    const f = it.next();
    out.push({ id: f.getId(), nome: f.getName(), criado: Utilities.formatDate(f.getDateCreated(), TZ, "yyyy-MM-dd'T'HH:mm:ss"), url: f.getUrl() });
  }
  return out.sort((a, b) => b.criado.localeCompare(a.criado));
}

/** Restaura o backup mais recente numa cópia temporária e confere se todas as tabelas são legíveis. */
function testarRestauracaoInt() {
  const lista = listarBackupsInt();
  if (!lista.length) throw E('Nenhum backup encontrado. Faça um backup primeiro.');
  const b = lista[0];
  const tmp = DriveApp.getFileById(b.id).makeCopy('TESTE DE RESTAURAÇÃO (pode apagar)', pasta(BACKUP_FOLDER));
  const res = [];
  let ok = true;
  try {
    const ss = SpreadsheetApp.openById(tmp.getId());
    Object.keys(SCHEMA).forEach((n) => {
      const s = ss.getSheetByName(n);
      if (!s) { ok = false; res.push(n + ': AUSENTE'); return; }
      const v = s.getDataRange().getValues();
      const h = v[0].map(String);
      const falt = SCHEMA[n].filter((c) => h.indexOf(c) < 0 && n !== 'Config');
      if (falt.length) ok = false;
      res.push(n + ': ' + Math.max(0, v.length - 1) + ' linhas' + (falt.length ? ' (faltam colunas: ' + falt.join(',') + ')' : ''));
    });
  } finally { tmp.setTrashed(true); }
  const resumo = (ok ? 'OK' : 'FALHOU') + ' — backup ' + b.nome + ' — ' + res.join('; ');
  setCfg('ultimoTesteRestauracao', now(), null);
  setCfg('resultadoTesteRestauracao', resumo, null);
  return { ok, resumo, backup: b };
}

function backupDiario() { withLock(() => { fazerBackup('automático'); audit(null, 'BACKUP_AUTOMATICO', 'Sistema', '', null, null, '', ''); }); }
function testeSemanal() { withLock(() => { const r = testarRestauracaoInt(); audit(null, 'TESTE_RESTAURACAO', 'Sistema', '', null, { resumo: r.resumo }, '', ''); }); }

/* ============================ WhatsApp (API oficial da Meta) ============================ */
const WA_VER = 'v21.0';
const WA_MODELO = 'comprovante_venda';
const WA_TEXTO = 'Olá, {{1}}! Segue o comprovante da sua compra em {{2}}.\n\nItens: {{3}}\nTotal: {{4}}\nPagamento: {{5}}\nSaldo em aberto: {{6}}\n\nQualquer dúvida, é só responder esta mensagem.';
function waCfg() { const p = PropertiesService.getScriptProperties(); return { token: p.getProperty('waToken') || '', phoneId: p.getProperty('waPhoneId') || '', wabaId: p.getProperty('waWabaId') || '' }; }
function waFone(t) { let d = String(t || '').replace(/\D/g, ''); if (d.length === 10 || d.length === 11) d = '55' + d; return d.length >= 12 && d.length <= 15 ? d : ''; }
function waLimpa(s, n) { return String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim().slice(0, n || 300) || '-'; }
function waReq(path, payload) {
  const c = waCfg();
  if (!c.token) throw E('WhatsApp automático não configurado (falta o token).');
  const o = { method: payload ? 'post' : 'get', headers: { Authorization: 'Bearer ' + c.token }, muteHttpExceptions: true };
  if (payload) { o.contentType = 'application/json'; o.payload = JSON.stringify(payload); }
  const r = UrlFetchApp.fetch('https://graph.facebook.com/' + WA_VER + '/' + path, o);
  let j = {}; try { j = JSON.parse(r.getContentText() || '{}'); } catch (x) { /* resposta não-JSON */ }
  if (r.getResponseCode() >= 300) { const er = j.error || {}; throw E('WhatsApp: ' + (er.error_user_msg || er.message || 'erro ' + r.getResponseCode())); }
  return j;
}
function waModelo(to, params) {
  const c = waCfg();
  if (!c.phoneId) throw E('WhatsApp automático não configurado (falta o ID do número).');
  return waReq(c.phoneId + '/messages', { messaging_product: 'whatsapp', to, type: 'template',
    template: { name: WA_MODELO, language: { code: 'pt_BR' }, components: [{ type: 'body', parameters: params.map((t, i) => ({ type: 'text', text: waLimpa(t, i === 2 ? 700 : 120) })) }] } });
}
function waEnviarVenda(user, d) {
  try {
    const v = d.venda, c = DB.find('Clientes', 'id', v.clienteId);
    const to = c && waFone(c.telefone);
    if (!to) return { ok: false, erro: 'cliente sem celular válido' };
    const cfg = cfgAll();
    const f = v.forma === 'fiado' ? 'Fiado' + (v.vencimento ? ' (vence ' + String(v.vencimento).slice(8, 10) + '/' + String(v.vencimento).slice(5, 7) + '/' + String(v.vencimento).slice(0, 4) + ')' : '') : ((formas().find((x) => x.id === v.forma) || {}).nome || v.forma);
    const saldo = r2(DB.rows('Vendas').filter((x) => x.clienteId === v.clienteId && x.forma === 'fiado' && x.status === 'ATIVA').reduce((s, x) => s + num(x.total), 0)
      - DB.rows('Pagamentos').filter((x) => x.clienteId === v.clienteId && x.status !== 'ESTORNADO').reduce((s, x) => s + num(x.valor), 0));
    const brl = (n) => 'R$ ' + num(n).toFixed(2).replace('.', ',');
    waModelo(to, [String(c.apelido || c.nome).split(' ')[0], cfg.fantasia || cfg.nome || 'nossa loja',
      d.itens.map((i) => num(i.quantidade) + 'x ' + i.nome + ' ' + brl(i.total)).join('; '), brl(v.total), f, brl(Math.max(0, saldo))]);
    return { ok: true };
  } catch (e) {
    try { withLock(() => audit(user, 'WHATSAPP_FALHOU', 'Venda', d.venda.id, null, null, String(e.message).slice(0, 300), '')); } catch (x) { /* ignora */ }
    return { ok: false, erro: String(e.message).replace(/^WhatsApp: /, '') };
  }
}

/* ============================ Ações ============================ */
const ACTIONS = {
  bootstrap: { read: true, run: (u) => ({ data: dados(u), user: { email: u.email, nome: u.nome, perfil: u.perfil, owner: u.owner, temPin: u.temPin, trocarSenha: u.trocarSenha } }) },
  alterarSenha: {
    run(user, p) {
      const u = DB.find('Usuarios', 'email', user.email);
      if (hashSenha(String(p.atual || ''), u.senhaSalt) !== u.senhaHash) throw E('Senha atual incorreta.');
      const nova = validarSenha(p.nova);
      if (nova === p.atual) throw E('A nova senha deve ser diferente da atual.');
      Object.assign(u, novaSenhaCampos(nova, false));
      DB.update('Usuarios', u);
      audit(user, 'SENHA_ALTERADA', 'Usuario', u.email, null, null, '', '');
      const pu = pubUser(u);
      return { user: pu, data: dados(pu) };
    }
  },
  redefinirSenha: {
    admin: true,
    run(user, p) {
      const u = DB.find('Usuarios', 'email', str(p.email, 40).toLowerCase());
      if (!u) throw E('Usuário não encontrado.');
      if (u.email === SUPORTE && user.email !== SUPORTE) throw E('Só o próprio suporte redefine a senha do suporte.');
      const senha = senhaTemp();
      Object.assign(u, novaSenhaCampos(senha, true), { tentativas: 0, bloqueadoAte: '' });
      DB.update('Usuarios', u);
      audit(user, 'SENHA_REDEFINIDA', 'Usuario', u.email, null, null, '', '');
      return { senhaTemporaria: senha };
    }
  },
  ping: { read: true, run: () => ({ agora: now() }) },

  /* ---------- WhatsApp automático ---------- */
  whatsappStatus: {
    admin: true, read: true,
    run() {
      const c = waCfg();
      const out = { phoneId: c.phoneId, wabaId: c.wabaId, tokenFim: c.token ? c.token.slice(-4) : '', modelo: '' };
      if (c.token && c.wabaId) {
        try { const j = waReq(c.wabaId + '/message_templates?name=' + WA_MODELO + '&fields=name,status'); out.modelo = (j.data && j.data[0] && j.data[0].status) || 'NAO_CRIADO'; }
        catch (e) { out.erro = e.message; }
      }
      return out;
    }
  },
  salvarWhatsApp: {
    admin: true,
    run(user, p) {
      const pr = PropertiesService.getScriptProperties();
      const tk = String(p.token || '').trim();
      if (tk) { if (!/^[A-Za-z0-9_\-.]{20,600}$/.test(tk)) throw E('Token inválido: copie o token inteiro, sem espaços.'); pr.setProperty('waToken', tk); }
      pr.setProperty('waPhoneId', String(p.phoneId || '').replace(/\D/g, '').slice(0, 30));
      pr.setProperty('waWabaId', String(p.wabaId || '').replace(/\D/g, '').slice(0, 30));
      audit(user, 'WHATSAPP_CONFIGURADO', 'Config', 'whatsapp', null, { phoneId: p.phoneId, wabaId: p.wabaId, tokenAlterado: !!tk }, '', '');
      return {};
    }
  },
  criarModeloWa: {
    admin: true, read: true,
    run() {
      const c = waCfg();
      if (!c.wabaId) throw E('Informe o ID da conta do WhatsApp Business.');
      waReq(c.wabaId + '/message_templates', { name: WA_MODELO, language: 'pt_BR', category: 'UTILITY',
        components: [{ type: 'BODY', text: WA_TEXTO, example: { body_text: [['Maria', 'Vai um Café', '2x Café expresso R$ 12,00', 'R$ 12,00', 'Fiado (vence 08/01/2027)', 'R$ 57,50']] } }] });
      return { modelo: 'PENDING' };
    }
  },
  whatsappTeste: {
    admin: true, read: true,
    run(user, p) {
      const to = waFone(p.telefone);
      if (!to) throw E('Informe um celular com DDD.');
      const cfg = cfgAll();
      waModelo(to, ['teste', cfg.fantasia || cfg.nome || 'nossa loja', '1x Produto de teste R$ 1,00', 'R$ 1,00', 'Teste do sistema', 'R$ 0,00']);
      return {};
    }
  },
  logout: { read: true, run: (u) => { CacheService.getScriptCache().remove('s:' + u.token); return {}; } },

  /* ---------- Vendas e fiados ---------- */
  registrarVenda: {
    run(user, p, idem) {
      if (idem) {
        const ex = DB.findFast('Vendas', 'idem', idem);
        if (ex) return { venda: Object.assign({}, ex), duplicado: true, patch: { Vendas: [Object.assign({}, ex)], Itens: DB.rows('Itens').filter((i) => i.vendaId === ex.id).map((i) => Object.assign({}, i)) } };
      }
      const forma = str(p.forma, 30);
      const fs = formas().filter((f) => f.ativo !== false);
      const fp = fs.find((f) => f.id === forma);
      if (forma !== 'fiado' && !fp) throw E('Forma de pagamento inválida ou desativada.');
      const entrada = Array.isArray(p.itens) ? p.itens : [];
      if (!entrada.length) throw E('Adicione pelo menos um item.');
      if (entrada.length > 200) throw E('Itens demais em uma venda.');
      const data = now();
      const controla = false; // sem controle de estoque
      const cid = str(p.id, 50);
      const id = /^V[A-Z0-9]{6,40}$/.test(cid) && !DB.findFast('Vendas', 'id', cid) ? cid : uid('V');
      const itens = [];
      const baixa = { p: {}, i: {} };
      entrada.forEach((it, idx) => {
        const q = r4(num(it.quantidade));
        if (!(q > 0) || q > 10000) throw E('Quantidade inválida.');
        if (it.avulso) {
          const desc = str(it.descricao, 80);
          const preco = r2(it.preco);
          const just = str(it.justificativa, 200);
          if (!desc || !(preco > 0)) throw E('Item avulso: informe descrição e valor.');
          if (just.length < 5) throw E('Item avulso exige justificativa (mínimo 5 caracteres).');
          itens.push({ id: id + '-' + (idx + 1), vendaId: id, data, produtoId: '', nome: desc, quantidade: q, unidade: 'un', preco, total: r2(preco * q), cmv: 0, avulso: 'true', justificativa: just });
          return;
        }
        const pr = DB.find('Produtos', 'id', it.produtoId);
        if (!pr || !isTrue(pr.ativo)) throw E('Produto indisponível: ' + (it.nome || it.produtoId));
        const preco = r2(pr.preco); // preço do cadastro NO MOMENTO da venda (fica congelado no item)
        if (controla) somarBaixa(pr, q, baixa);
        itens.push({ id: id + '-' + (idx + 1), vendaId: id, data, produtoId: pr.id, nome: pr.nome, quantidade: q, unidade: pr.unidade || 'un', preco, total: r2(preco * q), cmv: r2(custoProduto(pr) * q), avulso: '', justificativa: '' });
      });
      const subtotal = r2(itens.reduce((s, i) => s + i.total, 0));
      const desconto = r2(Math.min(Math.max(0, num(p.desconto)), subtotal));
      const total = r2(subtotal - desconto);
      if (total <= 0) throw E('Total deve ser maior que zero.');

      const faltas = [];
      Object.keys(baixa.p).forEach((pid) => { const x = DB.find('Produtos', 'id', pid); if (num(x.estoque) < baixa.p[pid] - 1e-9) faltas.push(x.nome + ': precisa ' + baixa.p[pid] + ', há ' + r4(x.estoque)); });
      Object.keys(baixa.i).forEach((iid) => { const x = DB.find('Insumos', 'id', iid); if (num(x.estoque) < baixa.i[iid] - 1e-9) faltas.push('Insumo ' + x.nome + ': precisa ' + r4(baixa.i[iid]) + ' ' + x.unidade + ', há ' + r4(x.estoque)); });
      if (faltas.length && !p.confirmarEstoque) throw E('Estoque insuficiente.', 'CONFIRMAR', { tipo: 'estoque', motivos: faltas });

      let clienteId = '', vencimento = '', autorizadoPor = '';
      if (forma === 'fiado' || p.clienteId) {
        const c = DB.find('Clientes', 'id', p.clienteId);
        if (forma === 'fiado' && !c) throw E('Selecione o cliente do fiado.');
        if (c) {
          clienteId = c.id;
          if (forma === 'fiado') {
            if (!isTrue(c.ativo)) throw E('Cliente inativo. Reative o cadastro para lançar.');
            const motivos = [];
            const saldo = saldoCliente(c.id);
            var limiteExcedido = false;
            if (isTrue(c.bloqueado)) motivos.push('Cliente bloqueado para novos lançamentos' + (c.motivoBloqueio ? ' (' + c.motivoBloqueio + ')' : '') + '.');
            if (String(c.limite) !== '' && saldo + total > num(c.limite) + 0.004) limiteExcedido = true; // só alerta (não bloqueia)
            const v = vencidosCliente(c.id);
            if (v.total > 0 && isTrue(cfgAll().bloquearVencidos)) motivos.push('Há ' + brl(v.total) + ' vencido desde ' + fmtBr(v.desde) + '.');
            autorizadoPor = exigirExcecao(user, p, motivos);
            vencimento = calcVencimento(data, c);
          }
        }
      }
      const pg = p.pagamento || {};
      let recebido = 0, troco = 0;
      if (forma !== 'fiado') {
        recebido = fp.tipo === 'dinheiro' ? r2(num(pg.recebido) || total) : total;
        if (recebido + 0.004 < total) throw E('Valor recebido menor que o total.');
        troco = fp.tipo === 'dinheiro' ? r2(recebido - total) : 0;
      }
      const taxa = fp ? r2(total * num(fp.taxa) / 100) : 0;
      const mov = aplicarBaixa(baixa, 1, user);
      const venda = {
        id, data, clienteId, forma, subtotal, desconto, total, taxa, liquido: r2(total - taxa),
        cmv: r2(itens.reduce((s, i) => s + num(i.cmv), 0)), recebido, troco, vencimento,
        transacao: str(pg.transacao, 60) + (num(pg.parcelas) > 1 ? ' ' + num(pg.parcelas) + 'x' : ''),
        obs: str(p.obs, 200), operador: user.email, status: 'ATIVA', canceladoEm: '', canceladoPor: '', motivoCancelamento: '',
        autorizadoPor, idem: idem || '', baixa: JSON.stringify(baixa)
      };
      DB.insert('Vendas', [venda]);
      DB.insert('Itens', itens);
      audit(user, forma === 'fiado' ? 'FIADO_LANCADO' : 'VENDA', 'Venda', id, null,
        { forma, total, clienteId, itens: itens.map((i) => i.quantidade + 'x ' + i.nome + ' @' + i.preco) }, (autorizadoPor ? 'Exceção autorizada. ' : '') + (typeof limiteExcedido !== 'undefined' && limiteExcedido ? 'Limite de crédito ultrapassado (alerta).' : ''), autorizadoPor);
      const out = { venda, patch: { Vendas: [venda], Itens: itens, Produtos: mov.prods, Insumos: mov.ins } };
      if (cfgAll().waModo === 'api' && clienteId) out._wa = { venda, itens };
      return out;
    }
  },

  cancelarVenda: {
    run(user, p) {
      const v = DB.find('Vendas', 'id', p.id);
      if (!v) throw E('Venda não encontrada.');
      if (v.status === 'CANCELADA') throw E('Esta venda já foi cancelada.');
      const motivo = exigirMotivo(p.motivo);
      const aut = exigirAdminOuPin(user, p, 'Cancelar lançamento ' + v.id);
      const antes = Object.assign({}, v);
      let mov = { prods: [], ins: [] };
      try { if (v.baixa) mov = aplicarBaixa(JSON.parse(v.baixa), -1, user); } catch (e) { /* sem baixa registrada */ }
      v.status = 'CANCELADA'; v.canceladoEm = now(); v.canceladoPor = user.email; v.motivoCancelamento = motivo; v.autorizadoPor = aut;
      DB.update('Vendas', v);
      audit(user, 'VENDA_CANCELADA', 'Venda', v.id, antes, Object.assign({}, v), motivo, aut);
      return { patch: { Vendas: [Object.assign({}, v)], Produtos: mov.prods, Insumos: mov.ins } };
    }
  },

  registrarPagamento: {
    run(user, p, idem) {
      if (idem) { const ex = DB.findFast('Pagamentos', 'idem', idem); if (ex) return { pagamento: Object.assign({}, ex), duplicado: true, patch: { Pagamentos: [Object.assign({}, ex)] } }; }
      const c = DB.find('Clientes', 'id', p.clienteId);
      if (!c) throw E('Cliente não encontrado.');
      const valor = r2(p.valor);
      if (!(valor > 0)) throw E('Informe o valor recebido.');
      const fp = formas().find((f) => f.id === p.forma && f.ativo !== false);
      if (!fp) throw E('Forma de pagamento inválida.');
      const saldo = saldoCliente(c.id);
      if (valor > saldo + 0.004) throw E('Valor maior que o saldo devedor (' + brl(saldo) + ').');
      const jan = Math.max(0, num(cfgAll().janelaDuplicidadeMin)) * 60000;
      const agora = new Date().getTime();
      const dup = DB.rows('Pagamentos').filter((x) => String(x.clienteId) === String(c.id) && x.status !== 'ESTORNADO' && r2(x.valor) === valor)
        .find((x) => { const d = parseLocal(x.data); return d && agora - d.getTime() < jan; });
      if (dup && !p.confirmarDuplicado) {
        throw E('Já existe um pagamento de ' + brl(valor) + ' deste cliente às ' + String(dup.data).slice(11, 16) + ' (por ' + dup.operador + '). É outro pagamento?', 'CONFIRMAR',
          { tipo: 'duplicado', motivos: ['Pagamento igual registrado há poucos minutos.'] });
      }
      const cid = str(p.id, 50);
      const id = /^P[A-Z0-9]{6,40}$/.test(cid) && !DB.findFast('Pagamentos', 'id', cid) ? cid : uid('P');
      const comprovante = salvarArquivo(p.comprovante, 'comprovante-' + id + '-' + norm(c.nome).replace(/[^a-z0-9]+/g, '-').slice(0, 30));
      const pg = {
        id, data: now(), clienteId: c.id, valor, forma: fp.id, taxa: r2(valor * num(fp.taxa) / 100), obs: str(p.obs, 200),
        comprovante, operador: user.email, status: 'ATIVO', estornadoEm: '', estornadoPor: '', motivoEstorno: '', autorizadoPor: '', idem: idem || ''
      };
      DB.insert('Pagamentos', [pg]);
      audit(user, 'PAGAMENTO', 'Pagamento', id, null, { clienteId: c.id, valor, forma: fp.id, saldoAnterior: saldo }, '', '');
      return { pagamento: pg, saldo: r2(saldo - valor), patch: { Pagamentos: [pg] } };
    }
  },

  estornarPagamento: {
    run(user, p) {
      const pg = DB.find('Pagamentos', 'id', p.id);
      if (!pg) throw E('Pagamento não encontrado.');
      if (pg.status === 'ESTORNADO') throw E('Este pagamento já foi estornado.');
      const motivo = exigirMotivo(p.motivo);
      const aut = exigirAdminOuPin(user, p, 'Estornar pagamento ' + pg.id);
      const antes = Object.assign({}, pg);
      pg.status = 'ESTORNADO'; pg.estornadoEm = now(); pg.estornadoPor = user.email; pg.motivoEstorno = motivo; pg.autorizadoPor = aut;
      DB.update('Pagamentos', pg);
      audit(user, 'PAGAMENTO_ESTORNADO', 'Pagamento', pg.id, antes, Object.assign({}, pg), motivo, aut);
      return { patch: { Pagamentos: [Object.assign({}, pg)] } };
    }
  },

  /* ---------- Clientes ---------- */
  salvarCliente: {
    run(user, p) {
      const c = p.cliente || {};
      const admin = user.perfil === 'admin';
      const cur = c.id ? DB.find('Clientes', 'id', c.id) : null;
      if (c.id && !cur) throw E('Cliente não encontrado.');
      const nome = str(c.nome, 100);
      if (nome.length < 3) throw E('Informe o nome completo.');
      const tel = digits(c.telefone).slice(0, 13);
      if (tel && tel.length < 10) throw E('Telefone deve ter DDD + número.');
      const cpf = digits(c.cpf);
      if (cpf && !validCpf(cpf)) throw E('CPF inválido.');
      const apelido = str(c.apelido, 60);
      const outros = DB.rows('Clientes').filter((o) => !cur || o.id !== cur.id);
      if (cpf && outros.some((o) => digits(o.cpf) === cpf)) throw E('Já existe cliente com este CPF.');
      const dups = outros.filter((o) => norm(o.nome) === norm(nome) || (tel && digits(o.telefone) === tel) || (apelido && o.apelido && norm(o.apelido) === norm(apelido)));
      if (dups.length && !p.confirmarDuplicado) {
        throw E('Possível cadastro duplicado.', 'CONFIRMAR', { tipo: 'duplicado', lista: dups.map((d) => ({ id: d.id, nome: d.nome, apelido: d.apelido, telefone: d.telefone, ativo: d.ativo })) });
      }
      const cfg = cfgAll();
      const antes = cur ? Object.assign({}, cur) : null;
      const o = cur || { id: uid('CL'), criadoEm: now(), criadoPor: user.email, bloqueado: 'false', motivoBloqueio: '', ativo: 'true', limite: cfg.limitePadrao, prazoDias: cfg.prazoPadrao };
      o.nome = nome; o.apelido = apelido; o.telefone = tel; o.cpf = cpf; o.obs = str(c.obs, 300);
      if (admin) {
        if (c.limite !== undefined) o.limite = String(c.limite).trim() === '' ? '' : r2(c.limite);
        if (c.prazoDias !== undefined) o.prazoDias = String(c.prazoDias).trim() === '' ? '' : Math.max(0, Math.round(num(c.prazoDias)));
        if (c.ativo !== undefined) o.ativo = String(isTrue(c.ativo));
      }
      o.atualizadoEm = now(); o.atualizadoPor = user.email;
      if (cur) DB.update('Clientes', o); else DB.insert('Clientes', [o]);
      audit(user, cur ? 'CLIENTE_ALTERADO' : 'CLIENTE_CRIADO', 'Cliente', o.id, antes, Object.assign({}, o), str(p.motivo, 200), '');
      return { cliente: Object.assign({}, o), patch: { Clientes: [Object.assign({}, o)] } };
    }
  },

  bloquearCliente: {
    admin: true,
    run(user, p) {
      const c = DB.find('Clientes', 'id', p.id);
      if (!c) throw E('Cliente não encontrado.');
      const bloquear = !!p.bloqueado;
      const motivo = bloquear ? exigirMotivo(p.motivo) : str(p.motivo, 200);
      const antes = Object.assign({}, c);
      c.bloqueado = String(bloquear); c.motivoBloqueio = bloquear ? motivo : '';
      c.atualizadoEm = now(); c.atualizadoPor = user.email;
      DB.update('Clientes', c);
      audit(user, bloquear ? 'CLIENTE_BLOQUEADO' : 'CLIENTE_DESBLOQUEADO', 'Cliente', c.id, antes, Object.assign({}, c), motivo, '');
      return { patch: { Clientes: [Object.assign({}, c)] } };
    }
  },

  anonimizarCliente: {
    admin: true,
    run(user, p) {
      const c = DB.find('Clientes', 'id', p.id);
      if (!c) throw E('Cliente não encontrado.');
      if (Math.abs(saldoCliente(c.id)) > 0.004) throw E('Só é possível anonimizar cliente com saldo zerado.');
      const motivo = exigirMotivo(p.motivo);
      c.nome = 'Cliente anonimizado ' + c.id.slice(-5); c.apelido = ''; c.telefone = ''; c.cpf = ''; c.obs = '';
      c.ativo = 'false'; c.atualizadoEm = now(); c.atualizadoPor = user.email;
      DB.update('Clientes', c);
      audit(user, 'CLIENTE_ANONIMIZADO_LGPD', 'Cliente', c.id, { dados: '[dados pessoais removidos]' }, { nome: c.nome }, motivo, '');
      return { patch: { Clientes: [Object.assign({}, c)] } };
    }
  },

  excluirCliente: {
    admin: true,
    run(user, p) {
      const c = DB.find('Clientes', 'id', p.id);
      if (!c) throw E('Cliente não encontrado.');
      const saldo = r2(saldoCliente(c.id));
      const motivo = (str(p.motivo, 300) || 'Excluído pelo usuário') + (Math.abs(saldo) > 0.004 ? ' (excluído com saldo em aberto de R$ ' + saldo.toFixed(2).replace('.', ',') + ')' : '');
      const temHistorico = DB.rows('Vendas').some((v) => String(v.clienteId) === String(c.id)) || DB.rows('Pagamentos').some((x) => String(x.clienteId) === String(c.id));
      const antes = Object.assign({}, c); delete antes._row;
      if (!temHistorico) {
        DB.sheet('Clientes').deleteRow(c._row);
        delete DB._c.Clientes; DB.touch('Clientes');
        audit(user, 'CLIENTE_EXCLUIDO', 'Cliente', c.id, antes, null, motivo, '');
        return { removido: c.id };
      }
      // tem compras/pagamentos: some das listas, mas o histórico financeiro e os relatórios continuam corretos
      DB.ensureCol('Clientes', 'excluido');
      const atual = DB.find('Clientes', 'id', p.id);
      atual.excluido = 'true'; atual.ativo = 'false'; atual.atualizadoEm = now(); atual.atualizadoPor = user.email;
      DB.update('Clientes', atual);
      audit(user, 'CLIENTE_EXCLUIDO', 'Cliente', c.id, antes, { excluido: true }, motivo + ' (histórico financeiro mantido)', '');
      return { patch: { Clientes: [Object.assign({}, atual)] } };
    }
  },

  /* ---------- Produtos / estoque ---------- */
  excluirProduto: {
    admin: true,
    run(user, p) {
      const o = DB.find('Produtos', 'id', p.id);
      if (!o) throw E('Produto não encontrado.');
      const antes = Object.assign({}, o); delete antes._row;
      const vendido = DB.rows('Itens').some((i) => String(i.produtoId) === String(o.id));
      if (!vendido) {
        DB.sheet('Produtos').deleteRow(o._row);
        delete DB._c.Produtos; DB.touch('Produtos');
        apagarFoto(o.foto);
        audit(user, 'PRODUTO_EXCLUIDO', 'Produto', o.id, antes, null, 'Excluído pelo usuário', '');
        return { removido: o.id };
      }
      // já foi vendido: some das listas, mas as vendas antigas continuam com o nome e o preço da época
      DB.ensureCol('Produtos', 'excluido');
      const atual = DB.find('Produtos', 'id', p.id);
      atual.excluido = 'true'; atual.ativo = 'false'; atual.atualizadoEm = now(); atual.atualizadoPor = user.email;
      DB.update('Produtos', atual);
      audit(user, 'PRODUTO_EXCLUIDO', 'Produto', o.id, antes, { excluido: true }, 'Excluído pelo usuário (vendas antigas mantidas)', '');
      return { patch: { Produtos: [Object.assign({}, atual)] } };
    }
  },
  salvarProduto: {
    admin: true,
    run(user, p) {
      const x = p.produto || {};
      const cur = x.id ? DB.find('Produtos', 'id', x.id) : null;
      const nome = str(x.nome, 80);
      if (!nome) throw E('Informe o nome do produto.');
      const preco = r2(x.preco);
      if (!(preco > 0)) throw E('Informe o preço de venda.');
      const antes = cur ? Object.assign({}, cur) : null;
      const o = cur || { id: uid('PR'), criadoEm: now(), estoque: 0 };
      o.tipo = x.tipo === 'fabricado' ? 'fabricado' : 'revenda';
      o.nome = nome; o.categoria = str(x.categoria, 40); o.unidade = x.unidade === 'kg' ? 'kg' : 'un';
      o.preco = preco;
      o.custo = o.tipo === 'revenda' ? r4(x.custo) : 0;
      if (!cur && o.tipo === 'revenda') o.estoque = r4(x.estoque);
      o.estoqueMin = o.tipo === 'revenda' ? r4(x.estoqueMin) : 0;
      o.ativo = String(x.ativo === undefined ? true : isTrue(x.ativo));
      o.atualizadoEm = now(); o.atualizadoPor = user.email;
      if (x.foto && x.foto.base64) { DB.ensureCol('Produtos', 'foto'); o.foto = salvarFoto(x.foto, 'produto-' + o.id + '-' + norm(nome).replace(/[^a-z0-9]+/g, '-').slice(0, 30), cur && cur.foto); }
      else if (x.removerFoto && cur && cur.foto) { apagarFoto(cur.foto); o.foto = ''; }
      if (cur) DB.update('Produtos', o); else DB.insert('Produtos', [o]);
      const acao = !cur ? 'PRODUTO_CRIADO' : (num(antes.preco) !== preco ? 'PRECO_ALTERADO' : 'PRODUTO_ALTERADO');
      audit(user, acao, 'Produto', o.id, antes, Object.assign({}, o), str(p.motivo, 200), '');
      return { produto: Object.assign({}, o), patch: { Produtos: [Object.assign({}, o)] } };
    }
  },

  ajustarEstoque: {
    admin: true,
    run(user, p) {
      const tabela = p.tabela === 'Insumos' ? 'Insumos' : 'Produtos';
      const o = DB.find(tabela, 'id', p.id);
      if (!o) throw E('Item não encontrado.');
      const antes = Object.assign({}, o);
      if (p.tipo === 'entrada') {
        const q = r4(p.quantidade);
        const c = num(p.custo);
        if (!(q > 0)) throw E('Informe a quantidade.');
        const est = Math.max(0, num(o.estoque));
        o.custo = r4(est + q > 0 ? (est * num(o.custo) + q * c) / (est + q) : c);
        o.estoque = r4(num(o.estoque) + q);
      } else {
        const motivo = exigirMotivo(p.motivo);
        o.estoque = r4(p.novoEstoque);
        p.motivo = motivo;
      }
      o.atualizadoEm = now(); o.atualizadoPor = user.email;
      DB.update(tabela, o);
      audit(user, p.tipo === 'entrada' ? 'ESTOQUE_ENTRADA' : 'ESTOQUE_AJUSTE', tabela, o.id, antes, Object.assign({}, o), str(p.motivo, 200), '');
      return { patch: { [tabela]: [Object.assign({}, o)] } };
    }
  },

  salvarInsumo: {
    admin: true,
    run(user, p) {
      const x = p.insumo || {};
      const cur = x.id ? DB.find('Insumos', 'id', x.id) : null;
      const nome = str(x.nome, 80);
      if (!nome) throw E('Informe o nome do insumo.');
      const usado = cur && DB.rows('Fichas').some((f) => f.insumoId === cur.id);
      const antes = cur ? Object.assign({}, cur) : null;
      const o = cur || { id: uid('IN'), estoque: r4(x.estoque) };
      o.nome = nome;
      if (!usado) o.unidade = UNITS[x.unidade] ? x.unidade : 'un';
      o.custo = r4(x.custo); o.estoqueMin = r4(x.estoqueMin);
      o.atualizadoEm = now(); o.atualizadoPor = user.email;
      if (cur) DB.update('Insumos', o); else DB.insert('Insumos', [o]);
      audit(user, cur ? 'INSUMO_ALTERADO' : 'INSUMO_CRIADO', 'Insumo', o.id, antes, Object.assign({}, o), '', '');
      return { patch: { Insumos: [Object.assign({}, o)] } };
    }
  },

  salvarFicha: {
    admin: true,
    run(user, p) {
      const pr = DB.find('Produtos', 'id', p.produtoId);
      if (!pr) throw E('Produto não encontrado.');
      const linhas = (p.linhas || []).map((l) => {
        const i = DB.find('Insumos', 'id', l.insumoId);
        if (!i) throw E('Insumo inválido na ficha.');
        convert(1, l.unidade, i.unidade);
        if (!(num(l.quantidade) > 0)) throw E('Quantidades da ficha devem ser maiores que zero.');
        return { produtoId: pr.id, insumoId: i.id, quantidade: r4(l.quantidade), unidade: l.unidade };
      });
      const antes = DB.rows('Fichas').filter((f) => f.produtoId === pr.id).map((f) => Object.assign({}, f));
      const resto = DB.rows('Fichas').filter((f) => f.produtoId !== pr.id).map((f) => Object.assign({}, f));
      DB.replaceAll('Fichas', resto.concat(linhas));
      audit(user, 'FICHA_ALTERADA', 'Produto', pr.id, antes, linhas, '', '');
      return { fichas: { produtoId: pr.id, linhas } };
    }
  },

  /* ---------- Despesas ---------- */
  registrarDespesa: {
    admin: true,
    run(user, p, idem) {
      const x = p.despesa || {};
      const valor = r2(x.valor);
      if (!str(x.descricao, 120) || !(valor > 0)) throw E('Informe descrição e valor.');
      const o = { id: uid('D'), data: str(x.data, 10) || today(), descricao: str(x.descricao, 120), categoria: str(x.categoria, 40), valor, forma: str(x.forma, 30), operador: user.email, status: 'ATIVA', canceladoEm: '', canceladoPor: '', motivo: '', criadoEm: now() };
      DB.insert('Despesas', [o]);
      audit(user, 'DESPESA', 'Despesa', o.id, null, o, '', '');
      return { patch: { Despesas: [o] } };
    }
  },
  cancelarDespesa: {
    admin: true,
    run(user, p) {
      const o = DB.find('Despesas', 'id', p.id);
      if (!o) throw E('Despesa não encontrada.');
      if (o.status === 'CANCELADA') throw E('Já cancelada.');
      const motivo = exigirMotivo(p.motivo);
      const antes = Object.assign({}, o);
      o.status = 'CANCELADA'; o.canceladoEm = now(); o.canceladoPor = user.email; o.motivo = motivo;
      DB.update('Despesas', o);
      audit(user, 'DESPESA_CANCELADA', 'Despesa', o.id, antes, Object.assign({}, o), motivo, '');
      return { patch: { Despesas: [Object.assign({}, o)] } };
    }
  },

  /* ---------- Configurações / usuários ---------- */
  salvarConfig: {
    admin: true,
    run(user, p) {
      const v = p.valores || {};
      const antes = cfgAll();
      const mud = {};
      Object.keys(v).forEach((k) => {
        if (CONFIG_EDITAVEL.indexOf(k) < 0) return;
        let val = String(v[k] == null ? '' : v[k]);
        if (k === 'logo' && val.length > 48000) throw E('Logo muito grande. Use uma imagem menor.');
        if (k === 'formas') {
          let arr;
          try { arr = JSON.parse(val); } catch (e) { throw E('Formas de pagamento inválidas.'); }
          if (!Array.isArray(arr) || !arr.length) throw E('Cadastre ao menos uma forma de pagamento.');
          arr = arr.map((f) => ({ id: str(f.id, 30).replace(/[^a-z0-9_-]/gi, '').toLowerCase() || uid('F').toLowerCase(), nome: str(f.nome, 30), tipo: ['dinheiro', 'pix', 'cartao', 'outro'].indexOf(f.tipo) >= 0 ? f.tipo : 'outro', taxa: r2(f.taxa), ativo: f.ativo !== false }));
          if (arr.some((f) => f.id === 'fiado')) throw E('O identificador "fiado" é reservado.');
          val = JSON.stringify(arr);
        }
        if (k !== 'logo' && val.length > 2000) val = val.slice(0, 2000);
        if (String(antes[k]) !== val) { setCfg(k, val, user); mud[k] = k === 'logo' ? '[imagem]' : val; }
      });
      if (Object.keys(mud).length) audit(user, 'CONFIG_ALTERADA', 'Config', '', null, mud, '', '');
      return { config: cfgAll() };
    }
  },

  salvarUsuario: {
    admin: true,
    run(user, p) {
      const x = p.usuario || {};
      const email = str(x.email, 40).toLowerCase();
      if (!/^[a-z0-9._-]{3,30}$/.test(email)) throw E('Usuário deve ter de 3 a 30 caracteres: letras, números, ponto, hífen ou _ (sem espaços).');
      const perfil = 'admin'; // perfil único: administrador
      const ativo = x.ativo === undefined ? true : isTrue(x.ativo);
      const cur = DB.find('Usuarios', 'email', email);
      if (email === SUPORTE && (perfil !== 'admin' || !ativo)) throw E('O usuário de suporte é sempre administrador ativo.');
      if (email === SUPORTE && user.email !== SUPORTE) throw E('Só o suporte altera o usuário de suporte.');
      if (cur && email === user.email && (perfil !== 'admin' || !ativo)) throw E('Você não pode remover seu próprio acesso de administrador.');
      const antes = cur ? Object.assign({}, cur, { pinHash: cur.pinHash ? '***' : '' }) : null;
      const o = cur || { email, criadoEm: now(), criadoPor: user.email, pinHash: '', ultimoAcesso: '' };
      o.nome = str(x.nome, 60) || o.nome || email.split('@')[0];
      o.perfil = perfil; o.ativo = String(ativo);
      let senhaTemporaria = '';
      if (!cur) {
        senhaTemporaria = x.senha ? validarSenha(x.senha) : senhaTemp();
        Object.assign(o, novaSenhaCampos(senhaTemporaria, true), { tentativas: 0, bloqueadoAte: '' });
      }
      if (cur) DB.update('Usuarios', o); else DB.insert('Usuarios', [o]);
      audit(user, cur ? 'USUARIO_ALTERADO' : 'USUARIO_CRIADO', 'Usuario', email, antes, { email, nome: o.nome, perfil, ativo }, '', '');
      return { senhaTemporaria, patch: { Usuarios: [{ email, nome: o.nome, perfil, ativo: o.ativo, temPin: !!o.pinHash, ultimoAcesso: o.ultimoAcesso, criadoEm: o.criadoEm }] } };
    }
  },

  definirPin: {
    admin: true,
    run(user, p) {
      const pin = String(p.pin || '');
      if (!/^\d{4,8}$/.test(pin)) throw E('O PIN deve ter de 4 a 8 números.');
      const u = DB.find('Usuarios', 'email', user.email);
      const usado = DB.rows('Usuarios').some((o) => o.email !== user.email && o.pinHash && o.pinHash === hashPin(pin));
      if (usado) throw E('Escolha outro PIN.');
      u.pinHash = hashPin(pin);
      DB.update('Usuarios', u);
      audit(user, 'PIN_DEFINIDO', 'Usuario', user.email, null, null, '', '');
      return { patch: { Usuarios: [{ email: u.email, nome: u.nome, perfil: u.perfil, ativo: u.ativo, temPin: true, ultimoAcesso: u.ultimoAcesso, criadoEm: u.criadoEm }] } };
    }
  },

  /* ---------- Auditoria / backup ---------- */
  auditoria: {
    admin: true, read: true,
    run(user, p) {
      const de = str(p.de, 10) || '0000', ate = (str(p.ate, 10) || '9999') + 'T99';
      const us = str(p.usuario, 120).toLowerCase();
      const rows = DB.rows('Auditoria').filter((r) => String(r.data) >= de && String(r.data) <= ate && (!us || String(r.usuario).toLowerCase() === us))
        .map((r) => Object.assign({}, r)).reverse().slice(0, 3000);
      return { rows };
    }
  },
  backupAgora: { admin: true, run(user) { const b = fazerBackup('manual'); audit(user, 'BACKUP_MANUAL', 'Sistema', b.id, null, { nome: b.nome }, '', ''); return { backup: b, config: cfgAll() }; } },
  listarBackups: { admin: true, read: true, run() { return { backups: listarBackupsInt() }; } },
  testarRestauracao: { admin: true, run(user) { const r = testarRestauracaoInt(); audit(user, 'TESTE_RESTAURACAO', 'Sistema', '', null, { resumo: r.resumo }, '', ''); return { teste: r, config: cfgAll() }; } },
  restaurarBackup: {
    admin: true,
    run(user, p) {
      if (p.confirmacao !== 'RESTAURAR') throw E('Digite RESTAURAR para confirmar.');
      const motivo = exigirMotivo(p.motivo);
      const seg = fazerBackup('antes de restaurar');
      const src = SpreadsheetApp.openById(String(p.id));
      Object.keys(SCHEMA).forEach((n) => {
        if (n === 'Auditoria') return; // a trilha de auditoria nunca é sobrescrita
        const s = src.getSheetByName(n);
        if (!s) return;
        const v = s.getDataRange().getValues();
        const head = v[0].map(String);
        const objs = v.slice(1).filter((r) => r.some((c) => c !== '' && c !== null)).map((r) => {
          const o = {};
          head.forEach((k, j) => { o[k] = r[j] instanceof Date ? Utilities.formatDate(r[j], TZ, "yyyy-MM-dd'T'HH:mm:ss") : r[j]; });
          return o;
        });
        DB.replaceAll(n, objs);
      });
      audit(user, 'BACKUP_RESTAURADO', 'Sistema', String(p.id), null, { backupSeguranca: seg.nome }, motivo, '');
      return { data: dados(user), backupSeguranca: seg };
    }
  }
};

/** Rode uma vez no editor para autorizar o envio pelo WhatsApp (acesso a serviços externos). */
function autorizarWhatsApp() { UrlFetchApp.fetch('https://graph.facebook.com/', { muteHttpExceptions: true }); Logger.log('Autorizado.'); }

/**
 * ZERAR DADOS DE TESTE — rode só pelo editor (não fica disponível no sistema).
 * Faz um backup antes. Mantém: configurações da empresa e o usuário "suporte".
 * Apaga: clientes, produtos, vendas, itens, pagamentos, despesas, demais usuários e o histórico.
 */
function zerarDadosDeTeste() {
  return withLock(() => {
    const b = fazerBackup('antes de zerar os dados de teste');
    const contagem = {};
    ['Clientes', 'Produtos', 'Insumos', 'Fichas', 'Vendas', 'Itens', 'Pagamentos', 'Despesas', 'Auditoria'].forEach((n) => {
      contagem[n] = DB.rows(n).length;
      DB.replaceAll(n, []);
    });
    const sup = DB.rows('Usuarios').filter((u) => String(u.email).toLowerCase() === SUPORTE).map((u) => { const o = Object.assign({}, u); delete o._row; return o; });
    contagem.Usuarios = DB.rows('Usuarios').length - sup.length;
    DB.replaceAll('Usuarios', sup);
    try { const it = pasta(FOTOS_FOLDER).getFiles(); while (it.hasNext()) it.next().setTrashed(true); } catch (e) { /* sem fotos */ }
    audit(null, 'DADOS_ZERADOS', 'Sistema', '', null, contagem, 'Fim dos testes: dados zerados (backup: ' + b.nome + ')', '');
    Logger.log('Backup: ' + b.nome + ' | apagados: ' + JSON.stringify(contagem));
    return contagem;
  });
}
