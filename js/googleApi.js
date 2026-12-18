/* =========================================================================
 * googleApi.js — OAuth Google (GIS), Drive e Sheets via REST + camada Db.
 * Cada cliente (dono do negócio) usa a PRÓPRIA conta Google: a planilha e
 * a pasta de arquivos são criadas no Drive dele (BYOD, custo zero).
 * ========================================================================= */
const GoogleApi = (() => {
  const C = window.APP_CONFIG;
  const TOKEN_KEY = 'erp_pdv_token';
  const CLIENT_KEY = 'erp_pdv_client_id';
  const DRIVE = 'https://www.googleapis.com/drive/v3/files';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

  let token = null;
  let expiresAt = 0;
  let reauthHandler = null;

  function getClientId() {
    return String(C.GOOGLE_CLIENT_ID || localStorage.getItem(CLIENT_KEY) || '').trim();
  }
  function setClientId(id) { localStorage.setItem(CLIENT_KEY, String(id || '').trim()); }
  function clearClientId() { localStorage.removeItem(CLIENT_KEY); }
  function hasFixedClientId() { return !!String(C.GOOGLE_CLIENT_ID || '').trim(); }

  function restore() {
    try {
      const s = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null');
      if (s && s.token && s.expiresAt > Date.now() + 60000) {
        token = s.token; expiresAt = s.expiresAt; return true;
      }
    } catch (e) { /* sessão inválida */ }
    return false;
  }

  function isValid() { return !!token && Date.now() < expiresAt - 60000; }

  function loadGis() {
    return new Promise((resolve, reject) => {
      const ready = () => window.google && google.accounts && google.accounts.oauth2;
      if (ready()) return resolve();
      let tries = 0;
      const timer = setInterval(() => {
        if (ready()) { clearInterval(timer); resolve(); }
        else if (++tries > 100) { clearInterval(timer); reject(new Error('Não foi possível carregar o login do Google. Verifique a internet.')); }
      }, 100);
    });
  }

  async function signIn(prompt = '') {
    const clientId = getClientId();
    if (!clientId) throw new Error('Informe o Google OAuth Client ID.');
    await loadGis();
    return new Promise((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: C.SCOPES.join(' '),
        callback: (r) => {
          if (r.error) return reject(new Error(r.error_description || r.error));
          if (!google.accounts.oauth2.hasGrantedAllScopes(r, C.REQUIRED_SCOPE)) {
            return reject(new Error('Marque a permissão de acesso ao Google Drive para o app funcionar.'));
          }
          token = r.access_token;
          expiresAt = Date.now() + (Number(r.expires_in) || 3600) * 1000;
          sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token, expiresAt }));
          resolve(token);
        },
        error_callback: (e) => {
          const t = e && e.type;
          reject(new Error(t === 'popup_closed' ? 'Login cancelado.' :
            t === 'popup_failed_to_open' ? 'O navegador bloqueou a janela de login. Libere pop-ups para este site.' :
            'Falha no login Google: ' + ((e && (e.message || e.type)) || 'erro desconhecido')));
        }
      });
      client.requestAccessToken({ prompt });
    });
  }

  function signOut() {
    try { if (token && window.google && google.accounts) google.accounts.oauth2.revoke(token, () => {}); } catch (e) { /* ignora */ }
    token = null; expiresAt = 0;
    sessionStorage.removeItem(TOKEN_KEY);
  }

  /* O app define como reautenticar (precisa de clique do usuário p/ abrir pop-up). */
  function onReauth(fn) { reauthHandler = fn; }

  async function ensureToken() {
    if (isValid()) return;
    if (reauthHandler) { await reauthHandler(); }
    else { await signIn(''); }
    if (!isValid()) throw new Error('Sessão Google expirada. Entre novamente.');
  }

  async function request(url, opts = {}, retry = true) {
    await ensureToken();
    const headers = Object.assign({ Authorization: 'Bearer ' + token }, opts.headers || {});
    let body = opts.body;
    if (opts.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.json);
    }
    const res = await fetch(url, { method: opts.method || 'GET', headers, body });
    if (res.status === 401 && retry) {
      token = null; expiresAt = 0; sessionStorage.removeItem(TOKEN_KEY);
      return request(url, opts, false);
    }
    if (!res.ok) {
      let msg = '';
      try { const j = await res.json(); msg = (j.error && (j.error.message || j.error.status)) || JSON.stringify(j); }
      catch (e) { msg = res.statusText; }
      throw new Error(`Google API (${res.status}): ${msg}`);
    }
    if (opts.raw) return res;
    if (res.status === 204) return {};
    const ct = res.headers.get('content-type') || '';
    return ct.includes('json') ? res.json() : res.text();
  }

  async function userInfo() {
    return request('https://openidconnect.googleapis.com/v1/userinfo');
  }

  async function driveFind(q, fields = 'files(id,name,webViewLink,mimeType)') {
    const url = `${DRIVE}?q=${encodeURIComponent(q)}&fields=${encodeURIComponent(fields)}&spaces=drive&pageSize=10`;
    const r = await request(url);
    return r.files || [];
  }

  async function driveCreate(metadata) {
    return request(`${DRIVE}?fields=id,name,webViewLink`, { method: 'POST', json: metadata });
  }

  async function uploadFile(file, name, folderId, kind = 'file') {
    const meta = { name: name || file.name, mimeType: file.type || 'application/octet-stream', appProperties: { [C.APP_PROPERTY]: kind } };
    if (folderId) meta.parents = [folderId];
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
    form.append('file', file);
    return request(`${UPLOAD}?uploadType=multipart&fields=id,name,webViewLink`, { method: 'POST', body: form });
  }

  async function fileDataUrl(fileId) {
    const res = await request(`${DRIVE}/${encodeURIComponent(fileId)}?alt=media`, { raw: true });
    const blob = await res.blob();
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(new Error('Falha ao ler arquivo do Drive.'));
      fr.readAsDataURL(blob);
    });
  }

  return {
    getClientId, setClientId, clearClientId, hasFixedClientId,
    restore, isValid, signIn, signOut, onReauth, request, userInfo,
    driveFind, driveCreate, uploadFile, fileDataUrl
  };
})();

/* =========================================================================
 * Db — banco de dados em memória sincronizado com Google Sheets.
 * - Tabelas cadastrais (Produtos, Insumos, Fichas, Clientes, Empresa,
 *   Despesas) são regravadas inteiras (são pequenas).
 * - Tabelas de movimento (Vendas, Itens, Caderneta) são só "append".
 * - Gravações são serializadas numa fila para evitar corrida.
 * ========================================================================= */
const Db = (() => {
  const C = window.APP_CONFIG;
  const T = C.TABLES;
  const P = C.APP_PROPERTY;
  const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
  const data = {};
  const rowsOnSheet = {};
  let spreadsheetId = null;
  let folderId = null;
  let spreadsheetUrl = '';
  let folderUrl = '';
  let queue = Promise.resolve();

  Object.keys(T).forEach((t) => { data[t] = []; rowsOnSheet[t] = 0; });

  function enqueue(fn) {
    const p = queue.then(fn);
    queue = p.catch(() => {});
    return p;
  }

  function col(n) {
    let s = '';
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }

  async function connect(onStep = () => {}) {
    onStep('Localizando pasta no seu Drive...');
    const folders = await GoogleApi.driveFind(
      `appProperties has { key='${P}' and value='folder' } and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    if (folders[0]) { folderId = folders[0].id; folderUrl = folders[0].webViewLink || ''; }
    else {
      const f = await GoogleApi.driveCreate({ name: C.FOLDER_TITLE, mimeType: 'application/vnd.google-apps.folder', appProperties: { [P]: 'folder' } });
      folderId = f.id; folderUrl = f.webViewLink || '';
    }

    onStep('Localizando banco de dados (Planilha)...');
    const dbs = await GoogleApi.driveFind(
      `appProperties has { key='${P}' and value='db' } and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`);
    let fresh = false;
    if (dbs[0]) { spreadsheetId = dbs[0].id; spreadsheetUrl = dbs[0].webViewLink || ''; }
    else {
      onStep('Criando planilha no seu Drive...');
      const s = await GoogleApi.driveCreate({ name: C.DB_TITLE, mimeType: 'application/vnd.google-apps.spreadsheet', parents: [folderId], appProperties: { [P]: 'db' } });
      spreadsheetId = s.id; spreadsheetUrl = s.webViewLink || `https://docs.google.com/spreadsheets/d/${s.id}/edit`;
      fresh = true;
    }

    onStep('Verificando tabelas...');
    await ensureSheets(fresh);
    onStep('Carregando dados...');
    await loadAll();
  }

  async function batchUpdate(requests) {
    return GoogleApi.request(`${SHEETS}/${spreadsheetId}:batchUpdate`, { method: 'POST', json: { requests } });
  }

  async function ensureSheets(fresh) {
    const meta = await GoogleApi.request(`${SHEETS}/${spreadsheetId}?fields=sheets.properties(sheetId,title)`);
    const existing = (meta.sheets || []).map((s) => s.properties);
    const names = existing.map((s) => s.title);
    const reqs = Object.keys(T)
      .filter((t) => !names.includes(t))
      .map((t) => ({ addSheet: { properties: { title: t, gridProperties: { frozenRowCount: 1 } } } }));
    if (fresh) existing.filter((s) => !T[s.title]).forEach((s) => reqs.push({ deleteSheet: { sheetId: s.sheetId } }));
    if (reqs.length) await batchUpdate(reqs);
  }

  async function loadAll() {
    const names = Object.keys(T);
    const qs = names.map((t) => 'ranges=' + encodeURIComponent(`${t}!A1:${col(T[t].length + 10)}`)).join('&');
    const r = await GoogleApi.request(`${SHEETS}/${spreadsheetId}/values:batchGet?${qs}&valueRenderOption=UNFORMATTED_VALUE`);
    const rewrite = [];
    (r.valueRanges || []).forEach((vr, i) => {
      const t = names[i];
      const rows = vr.values || [];
      const head = rows[0] && rows[0].length ? rows[0].map((h) => String(h).trim()) : null;
      if (!head || head.join('|') !== T[t].join('|')) rewrite.push(t);
      const h = head || T[t];
      data[t] = rows.slice(1)
        .filter((row) => row.some((c) => c !== '' && c !== null && c !== undefined))
        .map((row) => {
          const o = {};
          T[t].forEach((k) => {
            const idx = h.indexOf(k);
            const v = idx >= 0 ? row[idx] : undefined;
            o[k] = v === undefined || v === null ? '' : v;
          });
          return o;
        });
      rowsOnSheet[t] = Math.max(0, rows.length - 1);
    });
    if (rewrite.length) await save(...rewrite);
  }

  function toRow(t, o) {
    return T[t].map((k) => (o[k] === undefined || o[k] === null ? '' : o[k]));
  }

  function save(...tables) {
    return enqueue(async () => {
      const body = {
        valueInputOption: 'RAW',
        data: tables.map((t) => {
          const rows = data[t].map((o) => toRow(t, o));
          const blanks = Math.max(0, (rowsOnSheet[t] || 0) - rows.length);
          for (let i = 0; i < blanks; i++) rows.push(T[t].map(() => ''));
          return { range: `${t}!A1`, values: [T[t], ...rows] };
        })
      };
      await GoogleApi.request(`${SHEETS}/${spreadsheetId}/values:batchUpdate`, { method: 'POST', json: body });
      tables.forEach((t) => { rowsOnSheet[t] = data[t].length; });
    });
  }

  function append(t, objs) {
    if (!objs || !objs.length) return Promise.resolve();
    return enqueue(async () => {
      const values = objs.map((o) => toRow(t, o));
      const range = encodeURIComponent(`${t}!A1`);
      await GoogleApi.request(`${SHEETS}/${spreadsheetId}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        { method: 'POST', json: { values } });
      data[t].push(...objs);
      rowsOnSheet[t] += objs.length;
    });
  }

  async function reload() { await loadAll(); }

  return {
    data, connect, save, append, reload,
    get spreadsheetId() { return spreadsheetId; },
    get folderId() { return folderId; },
    get spreadsheetUrl() { return spreadsheetUrl || (spreadsheetId ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` : ''); },
    get folderUrl() { return folderUrl || (folderId ? `https://drive.google.com/drive/folders/${folderId}` : ''); }
  };
})();
