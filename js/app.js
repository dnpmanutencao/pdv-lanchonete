/* =========================================================================
 * app.js — Núcleo: utilitários, ícones, componentes de UI, impressão,
 * operações com confirmação/autorização, layout (shell), Painel, Estoque,
 * Configurações (empresa, pagamentos, regras, usuários, backup, auditoria)
 * e inicialização.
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
  pct: (v) => U.num(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%',
  uid: (p = '') => p + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 8).toUpperCase(),
  shortId: (id) => String(id || '').slice(-6),
  pad: (n) => String(n).padStart(2, '0'),
  localIso(d = new Date()) { return `${d.getFullYear()}-${U.pad(d.getMonth() + 1)}-${U.pad(d.getDate())}T${U.pad(d.getHours())}:${U.pad(d.getMinutes())}:${U.pad(d.getSeconds())}`; },
  today: () => U.localIso().slice(0, 10),
  addDays(s, n) { const d = new Date(String(s).slice(0, 10) + 'T12:00:00'); d.setDate(d.getDate() + n); return U.localIso(d).slice(0, 10); },
  daysBetween(a, b) { return Math.round((new Date(String(b).slice(0, 10) + 'T12:00:00') - new Date(String(a).slice(0, 10) + 'T12:00:00')) / 86400000); },
  fmtDate: (s) => (s ? String(s).slice(0, 10).split('-').reverse().join('/') : ''),
  fmtDateTime: (s) => (s ? U.fmtDate(s) + (String(s).length > 10 ? ' ' + String(s).slice(11, 16) : '') : ''),
  relDate(s) {
    if (!s) return '—';
    const d = U.daysBetween(String(s).slice(0, 10), U.today());
    if (d === 0) return 'hoje';
    if (d === 1) return 'ontem';
    if (d > 1 && d < 31) return `há ${d} dias`;
    return U.fmtDate(s);
  },
  digits: (s) => String(s ?? '').replace(/\D/g, ''),
  feriados(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const p = new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1, 12);
    const out = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].map((x) => y + '-' + x);
    [-48, -47, -2, 60].forEach((n) => { const x = new Date(p); x.setDate(x.getDate() + n); out.push(U.localIso(x).slice(0, 10)); });
    return out;
  },
  diaUtilMesSeguinte(dataStr, n) {
    const d0 = new Date(String(dataStr).slice(0, 10) + 'T12:00:00');
    const d = new Date(d0.getFullYear(), d0.getMonth() + 1, 1, 12);
    const fer = U.feriados(d.getFullYear());
    let c = 0;
    for (let i = 0; i < 40; i++) {
      const s = U.localIso(d).slice(0, 10);
      if (d.getDay() !== 0 && d.getDay() !== 6 && !fer.includes(s)) { c++; if (c >= n) return s; }
      d.setDate(d.getDate() + 1);
    }
    return U.localIso(d).slice(0, 10);
  },
  vencimento(data, cliente) {
    const cfg = Store.config;
    if ((cfg.vencimentoRegra || 'diaUtil') === 'diaUtil') return U.diaUtilMesSeguinte(data, Math.max(1, Math.round(U.num(cfg.vencimentoDiaUtil) || 5)));
    const prazo = cliente && String(cliente.prazoDias ?? '') !== '' ? cliente.prazoDias : cfg.prazoPadrao;
    return String(prazo ?? '') === '' ? '' : U.addDays(data, Math.max(0, Math.round(U.num(prazo))));
  },
  regraVencTxt() { const c = Store.config; return (c.vencimentoRegra || 'diaUtil') === 'diaUtil' ? `${U.num(c.vencimentoDiaUtil) || 5}º dia útil do mês seguinte` : `${c.prazoPadrao || '—'} dias após a compra`; },
  /** Reduz a foto no aparelho (até 480px, JPEG) antes de enviar. */
  fotoReduzida(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const m = 480, k = Math.min(1, m / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        res({ mime: 'image/jpeg', base64: c.toDataURL('image/jpeg', 0.78).split(',')[1] });
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('foto')); };
      img.src = url;
    });
  },
  estoqueAtivo() { return false; }, // sistema só de fiados: sem controle de estoque
  fmtPhone(s) {
    const d = U.digits(s).replace(/^55(?=\d{10,11}$)/, '');
    if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
    if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return s || '';
  },
  fmtCpf(s) { const d = U.digits(s); return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : (s || ''); },
  stripAccents: (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, ''),
  norm: (s) => U.stripAccents(s).toLowerCase().trim(),
  slug: (s) => U.norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'arquivo',
  isTrue: (v) => v === true || String(v).toLowerCase() === 'true',
  initials(n) { const p = String(n || '?').trim().split(/\s+/); return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase(); },
  hue(s) { let h = 0; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) % 360; return h; },
  waLink(phone, text) {
    let d = U.digits(phone);
    if (d && d.length <= 11) d = '55' + d;
    return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
  },
  /** Onde abrir o WhatsApp neste aparelho: 'app' (aplicativo do computador, direto) ou 'web'. */
  waDestino() {
    let m = null; try { m = localStorage.getItem('pdv_wa_destino'); } catch (e) { /* sem storage */ }
    return m || (/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 'web' : 'app');
  },
  /** Abre a conversa com o texto pronto. Retorna true se foi para o aplicativo do computador. */
  abrirWa(phone, text) {
    let d = U.digits(phone);
    if (d && d.length <= 11) d = '55' + d;
    if (U.waDestino() === 'app') {
      window.location.href = `whatsapp://send?phone=${d}&text=${encodeURIComponent(text)}`;
      return true;
    }
    window.open(U.waLink(phone, text), '_blank', 'noopener');
    return false;
  },
  async copy(text) {
    try { await navigator.clipboard.writeText(text); UI.toast('Copiado.'); }
    catch (e) { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); UI.toast('Copiado.'); }
  },
  debounce(fn, ms = 200) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; },
  fileToBase64(file) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = () => rej(new Error('Falha ao ler arquivo.')); r.readAsDataURL(file); });
  },
  /** Reduz imagem (JPEG) para caber em maxPx e devolve dataURL. */
  resizeImage(file, maxPx, quality = 0.82, type = 'image/jpeg') {
    return new Promise((res, rej) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const s = Math.min(1, maxPx / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        const ctx = c.getContext('2d');
        if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        res(c.toDataURL(type, quality));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Imagem inválida.')); };
      img.src = url;
    });
  }
};

/* ------------------------------ Ícones (traço estilo Lucide) ------------------------------ */
const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  cart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
  book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" x2="19" y1="8" y2="14"/><line x1="22" x2="16" y1="11" y2="11"/>',
  package: '<path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
  chart: '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  settings: '<line x1="4" x2="4" y1="21" y2="14"/><line x1="4" x2="4" y1="10" y2="3"/><line x1="12" x2="12" y1="21" y2="12"/><line x1="12" x2="12" y1="8" y2="3"/><line x1="20" x2="20" y1="21" y2="16"/><line x1="20" x2="20" y1="12" y2="3"/><line x1="2" x2="6" y1="14" y2="14"/><line x1="10" x2="14" y1="8" y2="8"/><line x1="18" x2="22" y1="16" y2="16"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  printer: '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect width="12" height="8" x="6" y="14"/>',
  whatsapp: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/><path d="M9 10a.5.5 0 0 0 1 0V9a.5.5 0 0 0-1 0v1a5 5 0 0 0 5 5h1a.5.5 0 0 0 0-1h-1a.5.5 0 0 0 0 1"/>',
  wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 17.5v-11"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  unlock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
  edit: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  coffee: '<path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/><path d="M6 2v2"/>',
  menu: '<line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  cash: '<rect width="20" height="12" x="2" y="6" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>',
  qr: '<rect width="5" height="5" x="3" y="3" rx="1"/><rect width="5" height="5" x="16" y="3" rx="1"/><rect width="5" height="5" x="3" y="16" rx="1"/><path d="M21 16h-3a2 2 0 0 0-2 2v3"/><path d="M21 21v.01"/><path d="M12 7v3a2 2 0 0 1-2 2H7"/><path d="M3 12h.01"/><path d="M12 3h.01"/><path d="M12 16v.01"/><path d="M16 12h1"/><path d="M21 12v.01"/><path d="M12 21v-1"/>',
  card: '<rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/>',
  trend: '<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>',
  calendar: '<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  tag: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r="1"/>',
  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/>',
  store: '<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  wifiOff: '<path d="M12 20h.01"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/><path d="M5 12.859a10 10 0 0 1 5.17-2.69"/><path d="M19 12.859a10 10 0 0 0-2.007-1.523"/><path d="M2 8.82a15 15 0 0 1 4.177-2.643"/><path d="M22 8.82a15 15 0 0 0-11.288-3.764"/><path d="m2 2 20 20"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/>',
  sort: '<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="m21 8-4-4-4 4"/><path d="M17 4v16"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>'
};

/* ------------------------------ Componentes de UI ------------------------------ */
const UI = {
  icon(name, cls = '') {
    return `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.info}</svg>`;
  },
  hydrateIcons(root = document) { U.$$('[data-ico]', root).forEach((el) => { el.outerHTML = UI.icon(el.dataset.ico, el.dataset.cls || ''); }); },

  avatar(nome, cls = '') { return `<div class="avatar ${cls}" style="background:hsl(${U.hue(nome)} 38% 42%)">${U.esc(U.initials(nome))}</div>`; },

  empty(icon, title, sub = '') { return `<div class="empty">${UI.icon(icon)}<b>${U.esc(title)}</b>${sub ? `<span class="small">${sub}</span>` : ''}</div>`; },

  field(label, name, value = '', attrs = '', hint = '') {
    return `<label class="field"><span>${label}</span><input name="${name}" value="${U.esc(value)}" ${attrs}>${hint ? `<span class="hint">${hint}</span>` : ''}</label>`;
  },
  textarea(label, name, value = '', attrs = '', hint = '') {
    return `<label class="field"><span>${label}</span><textarea name="${name}" ${attrs}>${U.esc(value)}</textarea>${hint ? `<span class="hint">${hint}</span>` : ''}</label>`;
  },
  select(label, name, options, value = '', attrs = '', hint = '') {
    return `<label class="field"><span>${label}</span><select name="${name}" ${attrs}>${options.map(([v, l]) => `<option value="${U.esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${U.esc(l)}</option>`).join('')}</select>${hint ? `<span class="hint">${hint}</span>` : ''}</label>`;
  },
  check(label, name, checked) { return `<label class="check"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''}> ${label}</label>`; },
  badge(text, cls = '') { return `<span class="badge ${cls}">${U.esc(text)}</span>`; },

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

  /** Modal. Resolve { value, data, el } ou null (cancelado). */
  modal({ title, icon, body, actions = [{ label: 'Fechar', value: null }], onOpen, onAction, validate, size, autofocus = true }) {
    return new Promise((resolve) => {
      const back = document.createElement('div');
      back.className = 'modal-backdrop';
      back.innerHTML = `
        <div class="modal ${size || ''}" role="dialog" aria-modal="true" aria-label="${U.esc(title)}">
          <div class="modal-h">${icon ? `<span class="kpi-ico" style="width:36px;height:36px">${UI.icon(icon)}</span>` : ''}<h3>${U.esc(title)}</h3>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-x aria-label="Fechar">${UI.icon('x')}</button></div>
          <div class="modal-b">${body || ''}</div>
          <div class="alert alert-danger modal-err" hidden></div>
          ${actions.length ? `<div class="modal-f">${actions.map((a, i) => `<button type="button" class="btn ${a.cls || ''}" data-i="${i}">${a.icon ? UI.icon(a.icon) : ''}${U.esc(a.label)}</button>`).join('')}</div>` : ''}
        </div>`;
      U.$('#modal-root').appendChild(back);
      const el = back.querySelector('.modal');
      const err = el.querySelector('.modal-err');
      let busy = false;
      const close = (v) => { document.removeEventListener('keydown', onKey); back.remove(); resolve(v); };
      const showErr = (m) => { err.innerHTML = UI.icon('alert') + '<span>' + U.esc(m) + '</span>'; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); };
      const run = async (a) => {
        if (busy) return;
        if (a.keepOpen) {
          if (onAction) { busy = true; try { await onAction(a.value, el, { close, showErr }); } finally { busy = false; } }
          return;
        }
        if (a.value === null || a.value === undefined) return close(null);
        if (validate) {
          busy = true;
          let m = '';
          try { m = await validate(el, a.value); } catch (e) { m = e.message; }
          busy = false;
          if (m) return showErr(m);
        }
        close({ value: a.value, data: UI.formValues(el), el });
      };
      const onKey = (e) => {
        if (back !== U.$('#modal-root').lastElementChild) return;
        if (e.key === 'Escape') { e.preventDefault(); close(null); }
        if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'file') {
          const a = actions.find((x) => (x.cls || '').includes('btn-primary') && !x.keepOpen && x.value != null);
          if (a) { e.preventDefault(); run(a); }
        }
      };
      el.querySelector('[data-x]').addEventListener('click', () => close(null));
      back.addEventListener('mousedown', (e) => { if (e.target === back) close(null); });
      el.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => run(actions[+b.dataset.i])));
      document.addEventListener('keydown', onKey);
      if (onOpen) onOpen(el, { close, showErr });
      if (autofocus && window.matchMedia('(min-width: 761px)').matches) {
        const f = el.querySelector('.modal-b input:not([type=hidden]):not([readonly]):not([type=checkbox]), .modal-b select, .modal-b textarea:not([readonly])');
        if (f && !el.contains(document.activeElement)) setTimeout(() => f.focus(), 40);
      }
    });
  },

  async confirm(msg, ok = 'Confirmar', danger = false) {
    const r = await UI.modal({
      title: 'Confirmação', icon: danger ? 'alert' : 'info',
      body: `<p class="pre">${U.esc(msg)}</p>`,
      actions: [{ label: 'Cancelar', value: null }, { label: ok, value: true, cls: danger ? 'btn-danger' : 'btn-primary' }]
    });
    return !!r;
  },

  async motivo(title, descricao = '') {
    const r = await UI.modal({
      title, icon: 'history',
      body: `${descricao ? `<p class="text-2">${descricao}</p>` : ''}${UI.textarea('Motivo (fica registrado no histórico)', 'motivo', '', 'rows="3" maxlength="300"')}`,
      actions: [{ label: 'Voltar', value: null }, { label: 'Confirmar', value: 'ok', cls: 'btn-primary' }],
      validate(el) { return el.querySelector('[name=motivo]').value.trim().length < 5 ? 'Descreva o motivo (mínimo 5 caracteres).' : ''; }
    });
    return r ? r.data.motivo.trim() : null;
  },

  async pin(err) {
    const motivos = (err && err.extra && err.extra.motivos) || [];
    const r = await UI.modal({
      title: 'Autorização do administrador', icon: 'key',
      body: `
        ${motivos.length ? `<div class="alert alert-warning">${UI.icon('alert')}<div>${motivos.map((m) => U.esc(m)).join('<br>')}</div></div>` : ''}
        ${err && err.codigo === 'AUTORIZAR' && /inválido|tentativas/i.test(err.message) ? `<div class="alert alert-danger">${UI.icon('x')}<span>${U.esc(err.message)}</span></div>` : ''}
        <p class="text-2">Peça para um administrador digitar o PIN dele. A autorização fica registrada no histórico.</p>
        <label class="field"><span>PIN do administrador</span><input name="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="8" class="pin-input"></label>`,
      actions: [{ label: 'Cancelar', value: null }, { label: 'Autorizar', value: 'ok', cls: 'btn-primary', icon: 'key' }],
      validate(el) { return /^\d{4,8}$/.test(el.querySelector('[name=pin]').value) ? '' : 'Digite o PIN (4 a 8 números).'; }
    });
    return r ? r.data.pin : null;
  },

  toast(msg, type = 'ok') {
    const d = document.createElement('div');
    d.className = 'toast ' + type;
    d.innerHTML = UI.icon(type === 'err' ? 'alert' : type === 'warn' ? 'wifiOff' : 'check') + '<span>' + U.esc(msg) + '</span>';
    U.$('#toast').appendChild(d);
    setTimeout(() => d.remove(), type === 'ok' ? 3200 : 6500);
  },

  loading(msg) {
    const el = U.$('#loading');
    if (msg === false) { el.hidden = true; return; }
    el.querySelector('span').textContent = msg || 'Carregando…';
    el.hidden = false;
  }
};

/* ------------------------------ Operações no servidor ------------------------------ */
const Ops = {
  /** Executa ação tratando confirmações (CONFIRMAR) e autorização por PIN (AUTORIZAR).
   *  Retorna o resultado, { queued } (sem internet, na fila) ou null (cancelado/erro). */
  async run(action, payload = {}, opts = {}) {
    const idem = opts.idem || (['registrarVenda', 'registrarPagamento'].includes(action) ? U.uid('K') : '');
    const p = { ...payload };
    for (let round = 0; round < 6; round++) {
      if (opts.loading !== false) UI.loading(opts.loading || 'Salvando…');
      try {
        const j = await Api.call(action, p, { idem, queue: opts.queue, descricao: opts.descricao });
        UI.loading(false);
        if (opts.ok) UI.toast(opts.ok);
        return j;
      } catch (e) {
        UI.loading(false);
        if (e.queued) {
          UI.toast('Sem conexão: a operação foi guardada e será enviada sozinha. Não lance de novo.', 'warn');
          App.updateStatus();
          return { queued: true, idem };
        }
        if (e.codigo === 'CONFIRMAR') {
          if (!(await Ops.confirmar(e))) return null;
          const t = e.extra && e.extra.tipo;
          if (t === 'estoque') p.confirmarEstoque = true;
          else if (t === 'duplicado') p.confirmarDuplicado = true;
          else p.confirmarExcecao = true;
          continue;
        }
        if (e.codigo === 'AUTORIZAR') {
          const pin = await UI.pin(e);
          if (!pin) return null;
          p.autorizacao = { pin };
          continue;
        }
        if (e.codigo === 'SESSAO' || e.codigo === 'TROCAR_SENHA') return null;
        if (!opts.silent) UI.toast(e.message, 'err');
        return null;
      }
    }
    return null;
  },

  /** Grava na hora no aparelho e envia em segundo plano (mesma chave = sem duplicar). */
  otimista(action, payload, patch, descricao) {
    const idem = U.uid('K');
    const marcado = {};
    const rb = {};
    Object.keys(patch).forEach((t) => {
      marcado[t] = patch[t].map((r) => ({ ...r, _pend: true }));
      if (['Vendas', 'Itens', 'Pagamentos'].includes(t)) rb[t] = patch[t].map((r) => r.id);
    });
    Store.merge(marcado);
    Api.enqueue({ action, payload, idem, criadoEm: Date.now(), descricao, erro: '', rb });
    App.updateStatus();
    setTimeout(() => Api.flush().then(() => App.updateStatus()), 0);
    return { otimista: true, idem };
  },

  async confirmar(e) {
    const ex = e.extra || {};
    let body = `<div class="alert alert-warning">${UI.icon('alert')}<span class="pre">${U.esc(e.message)}</span></div>`;
    if (ex.lista && ex.lista.length) {
      body += `<p class="b">Cadastros parecidos:</p><div class="select-list">${ex.lista.map((c) => `
        <div class="list-item">${UI.avatar(c.nome)}<div class="li-main"><div class="li-title">${U.esc(c.nome)}${c.apelido ? ` <span class="muted">“${U.esc(c.apelido)}”</span>` : ''}${U.isTrue(c.ativo) ? '' : UI.badge('inativo')}</div>
        <div class="li-sub">${U.esc(U.fmtPhone(c.telefone) || 'sem telefone')}</div></div></div>`).join('')}</div>`;
    } else if (ex.motivos && ex.motivos.length) {
      body += `<ul class="small">${ex.motivos.map((m) => `<li>${U.esc(m)}</li>`).join('')}</ul>`;
    }
    const label = ex.tipo === 'duplicado' && ex.lista ? 'Cadastrar mesmo assim' : ex.tipo === 'duplicado' ? 'Sim, é outro pagamento' : 'Continuar mesmo assim';
    const r = await UI.modal({ title: 'Confirme para continuar', icon: 'alert', body, actions: [{ label: 'Voltar', value: null }, { label, value: 'ok', cls: 'btn-primary' }] });
    return !!r;
  }
};

/* ------------------------------ Impressão ------------------------------ */
const Printer = {
  largura() { return String(Store.config.cupomLargura) === '58' ? '58' : '80'; },
  _page(css) {
    let st = U.$('#page-style');
    if (!st) { st = document.createElement('style'); st.id = 'page-style'; document.head.appendChild(st); }
    st.textContent = `@media print { @page { ${css} } }`;
  },
  _waitImgs(root) { return Promise.all(U.$$('img', root).map((i) => (i.complete ? 1 : new Promise((r) => { i.onload = r; i.onerror = r; })))); },
  _print(html) {
    const area = U.$('#print-area');
    area.innerHTML = html;
    this._waitImgs(area).then(() => setTimeout(() => window.print(), 80));
  },
  cupomWrap(html) { return `<div class="cupom w${this.largura()}">${html}<div class="c-feed"></div></div>`; },
  a4Wrap(titulo, html, subtitulo = '') {
    const e = Store.config;
    return `<div class="a4">
      <div class="a4-head"><div><h1>${U.esc(titulo)}</h1><div>${U.esc(subtitulo)}</div></div>
        <div class="r">${e.logo ? `<img src="${e.logo}" alt=""><br>` : ''}<b>${U.esc(e.fantasia || e.nome || '')}</b>${e.cnpj ? `<br>CNPJ/CPF ${U.esc(e.cnpj)}` : ''}${e.telefone ? `<br>${U.esc(e.telefone)}` : ''}</div></div>
      ${html}
      <div class="a4-foot">Gerado em ${U.fmtDateTime(U.localIso())} por ${U.esc(Store.usuarioNome(Auth.user() && Auth.user().email))} — ${U.esc(e.fantasia || e.nome || '')}</div></div>`;
  },
  /** Impressão térmica (cupom) */
  cupom(html, opts = {}) {
    if ((opts.modo || Store.config.impressoraModo) === 'rawbt') return this.rawbt(html, opts.largura);
    const lg = String(opts.largura || this.largura()) === '58' ? '58' : '80';
    if (Store.config.impressoraModo !== 'texto') return this.direto(html, lg).then((ok) => ok || this.cupomImagem(html, lg));
    const area = U.$('#print-area');
    area.innerHTML = `<div class="cupom w${lg}">${html}<div class="c-feed"></div></div>`;
    this._waitImgs(area).then(() => {
      // mede a altura real do cupom para a página ter exatamente esse tamanho (sem folha em branco)
      area.style.cssText = 'display:block;position:fixed;left:-10000px;top:0';
      const mm = Math.ceil(area.firstElementChild.getBoundingClientRect().height * 25.4 / 96) + 4;
      area.style.cssText = '';
      this._page(`size: ${lg}mm ${Math.max(mm, 40)}mm; margin: 0;`);
      setTimeout(() => window.print(), 80);
    });
  },

  /* ---- Impressão direta pelo "programa da impressora" do caixa (Windows): manda o cupom pronto
     em ESC/POS para a impressora, sem passar pelo driver/página do Windows (sem papel desperdiçado). ---- */
  AGENTE: 'http://127.0.0.1:9111',
  _ag: { ok: null, em: 0 },
  async agenteOk() {
    const a = this._ag;
    if (a.ok !== null && Date.now() - a.em < (a.ok ? 300000 : 30000)) return a.ok;
    try {
      const r = await fetch(this.AGENTE + '/status', { signal: AbortSignal.timeout(1200) });
      const j = await r.json(); a.ok = !!j.ok; a.nome = j.impressora || '';
    } catch (e) { a.ok = false; }
    a.em = Date.now();
    return a.ok;
  },
  async direto(html, lg) {
    if (/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || !(await this.agenteOk())) return false;
    try {
      const canvas = await this.cupomCanvas(html, lg);
      const b64 = this.escpos(canvas, lg === '58' ? 384 : 576);
      const r = await fetch(this.AGENTE + '/imprimir', { method: 'POST', body: b64, signal: AbortSignal.timeout(15000) });
      const j = await r.json();
      if (!j.ok) { UI.toast('Impressora: ' + (j.erro || 'falhou') + '. Imprimindo pelo Windows.', 'err'); return false; }
      return true;
    } catch (e) { this._ag.ok = null; return false; }
  },

  /** Ajuste fino da impressora deste computador (largura útil e deslocamento, em mm). */
  ajuste(lg) {
    let j = {}; try { j = JSON.parse(localStorage.getItem('pdv_impressora') || '{}'); } catch (e) { /* padrão */ }
    const util = U.num(j.util) || (String(lg) === '58' ? 48 : 72);
    return { util: Math.min(80, Math.max(40, util)), esq: Math.min(10, Math.max(0, U.num(j.esq) || 0)) };
  },
    /** Cupom impresso como imagem: funciona com qualquer driver térmico (evita a troca de fontes do driver, que sai em branco). */
  async cupomImagem(html, lg) {
    try {
      const canvas = await this.cupomCanvas(html, lg);
      // página = área que a impressora realmente imprime (80 mm de papel → 72 mm úteis), conteúdo no topo à esquerda
      const aj = Printer.ajuste(lg);
      const mmW = aj.util - 1;
      const mmH = Math.ceil(canvas.height * mmW / canvas.width);
      const area = U.$('#print-area');
      area.innerHTML = `<img class="cupom-img" src="${canvas.toDataURL('image/png')}" style="width:${mmW}mm;height:${mmH}mm;margin-left:${aj.esq}mm" alt="">`;
      await this._waitImgs(area);
      this._page(`size: ${aj.util}mm ${mmH + 6}mm; margin: 0;`);
      setTimeout(() => window.print(), 80);
    } catch (e) {
      UI.toast((e && e.message) || 'Falha ao preparar a impressão.', 'err');
    }
  },
  async cupomCanvas(html, lg) {
    const dots = lg === '58' ? 384 : 576;
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:-10000px;top:0;background:#fff';
    box.innerHTML = `<div class="cupom raster r${lg}">${html}</div>`;
    document.body.appendChild(box);
    try {
      if (!window.html2canvas) {
        await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'; s.onload = res; s.onerror = () => rej(new Error('Sem internet para preparar a impressão.')); document.head.appendChild(s); });
      }
      await this._waitImgs(box);
      const el = box.firstElementChild;
      const c = await html2canvas(el, { backgroundColor: '#ffffff', scale: dots / el.offsetWidth, logging: false, useCORS: true });
      // preto e branco puro (térmica não imprime cinza)
      const g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height), px = d.data;
      for (let i = 0; i < px.length; i += 4) { const v = px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114 < 160 ? 0 : 255; px[i] = px[i + 1] = px[i + 2] = v; px[i + 3] = 255; }
      g.putImageData(d, 0, 0);
      return c;
    } finally { box.remove(); }
  },

  /* ---- Impressão direta via app RawBT (Android): o cupom vira imagem ESC/POS (acentos e layout iguais ao da tela) ---- */
  async rawbt(html, largura) {
    const lg = String(largura || this.largura()) === '58' ? 58 : 80;
    const dots = lg === 58 ? 384 : 576; // área útil: 48 mm / 72 mm a 203 dpi
    try {
      const canvas = await this.cupomCanvas(html, String(lg));
      const b64 = this.escpos(canvas, dots);
      window.location.href = `intent:base64,${b64}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
    } catch (e) {
      UI.toast((e && e.message) || 'Falha ao imprimir.', 'err');
    }
  },
  escpos(canvas, dots) {
    const w = dots, h = canvas.height, bpr = w / 8;
    const src = canvas.getContext('2d').getImageData(0, 0, Math.min(w, canvas.width), h);
    const sw = src.width, px = src.data;
    const out = [0x1b, 0x40];
    for (let y0 = 0; y0 < h; y0 += 255) {
      const rows = Math.min(255, h - y0);
      out.push(0x1d, 0x76, 0x30, 0, bpr & 255, bpr >> 8, rows & 255, rows >> 8);
      for (let y = y0; y < y0 + rows; y++) {
        for (let xb = 0; xb < bpr; xb++) {
          let byte = 0;
          for (let b = 0; b < 8; b++) {
            const x = xb * 8 + b;
            if (x < sw) { const i = (y * sw + x) * 4; if (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114 < 150) byte |= 0x80 >> b; }
          }
          out.push(byte);
        }
      }
    }
    out.push(0x1b, 0x64, 4, 0x1d, 0x56, 0x42, 0); // avança e corta
    let bin = '';
    for (let i = 0; i < out.length; i += 0x8000) bin += String.fromCharCode.apply(null, out.slice(i, i + 0x8000));
    return btoa(bin);
  },
  /** Impressão A4 */
  a4(titulo, html, subtitulo = '') { this._page('size: A4; margin: 12mm;'); this._print(this.a4Wrap(titulo, html, subtitulo)); },

  /** Gera arquivo PDF e abre compartilhar (celular) ou baixa (computador). */
  async pdf(markup, nome, tipo = 'a4') {
    UI.loading('Gerando PDF…');
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:0;top:0;z-index:-1;background:#fff;pointer-events:none;opacity:0';
    box.innerHTML = markup;
    document.body.appendChild(box);
    try {
      if (!window.html2pdf) {
        await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js'; s.onload = res; s.onerror = () => rej(new Error('Não foi possível carregar o gerador de PDF. Verifique a internet.')); document.head.appendChild(s); });
      }
      await this._waitImgs(box);
      const el = box.firstElementChild;
      box.style.opacity = '1';
      const file = `${U.slug(nome)}.pdf`;
      const mm = (px) => px * 25.4 / 96;
      const opt = tipo === 'cupom'
        ? { margin: 0, filename: file, image: { type: 'jpeg', quality: 0.95 }, html2canvas: { scale: 3, backgroundColor: '#ffffff' }, jsPDF: { unit: 'mm', format: [Number(this.largura()), Math.max(60, mm(el.scrollHeight) + 4)], orientation: 'portrait' } }
        : { margin: [10, 10, 12, 10], filename: file, image: { type: 'jpeg', quality: 0.95 }, html2canvas: { scale: 2, backgroundColor: '#ffffff' }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }, pagebreak: { mode: ['css', 'legacy'], avoid: 'tr' } };
      const blob = await html2pdf().set(opt).from(el).outputPdf('blob');
      const f = new File([blob], file, { type: 'application/pdf' });
      UI.loading(false);
      if (navigator.canShare && navigator.canShare({ files: [f] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
        try { await navigator.share({ files: [f], title: nome }); return; } catch (e) { if (e.name === 'AbortError') return; }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = file;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      UI.toast('PDF gerado.');
    } catch (e) {
      UI.toast(e.message || 'Falha ao gerar PDF.', 'err');
    } finally { UI.loading(false); box.remove(); }
  },
  cupomPdf(html, nome) { return this.pdf(this.cupomWrap(html), nome, 'cupom'); },
  a4Pdf(titulo, html, subtitulo, nome) { return this.pdf(this.a4Wrap(titulo, html, subtitulo), nome || titulo, 'a4'); },

  /** Pergunta: imprimir na térmica ou gerar PDF */
  async comprovante(html, nome) {
    const r = await UI.modal({
      title: 'Comprovante', icon: 'receipt',
      body: '<p class="text-2">Como deseja emitir?</p>',
      actions: [{ label: 'Imprimir (térmica)', value: 'p', icon: 'printer' }, { label: 'Gerar PDF', value: 'pdf', cls: 'btn-primary', icon: 'download' }]
    });
    if (!r) return;
    if (r.value === 'p') this.cupom(html);
    else this.cupomPdf(html, nome);
  },
  header() {
    const e = Store.config;
    return `<div class="c-center">
      ${e.logo ? `<img class="c-logo" src="${e.logo}" alt="">` : ''}
      <div class="c-title">${U.esc(e.fantasia || e.nome || '')}</div>
      ${e.fantasia && e.nome && e.nome !== e.fantasia ? `<div class="c-small">${U.esc(e.nome)}</div>` : ''}
      ${e.cnpj ? `<div class="c-small">CNPJ/CPF: ${U.esc(e.cnpj)}</div>` : ''}
      ${e.endereco ? `<div class="c-small">${U.esc(e.endereco)}${e.cidade ? ' - ' + U.esc(e.cidade) : ''}</div>` : ''}
      ${e.telefone ? `<div class="c-small">Tel/WhatsApp: ${U.esc(e.telefone)}</div>` : ''}
    </div><div class="c-sep"></div>`;
  },
  row(l, r) { return `<div class="c-row"><span>${l}</span><span>${r}</span></div>`; },
  footer() { return `<div class="c-sep"></div><div class="c-center c-small">Emitido em ${U.fmtDateTime(U.localIso())}<br>por ${U.esc(Store.usuarioNome(Auth.user() && Auth.user().email))}</div>`; }
};

/* ------------------------------ Shell / navegação ------------------------------ */
const App = {
  current: '',
  routes: {
    painel: { title: 'Painel', icon: 'dashboard', group: 'Operação', render: (v) => Painel.render(v) },
    vender: { title: 'Vender', icon: 'cart', group: 'Operação', render: (v) => Pdv.render(v) },
    fiados: { title: 'Fiados e clientes', short: 'Fiados', icon: 'book', group: 'Operação', render: (v) => Fiados.render(v) },
    estoque: { title: 'Produtos', short: 'Produtos', icon: 'package', group: 'Gestão', admin: true, render: (v) => Estoque.render(v) },
    relatorios: { title: 'Relatórios', icon: 'chart', group: 'Gestão', admin: true, render: (v) => Relatorios.render(v) },
    config: { title: 'Configurações', short: 'Ajustes', icon: 'settings', group: 'Gestão', admin: true, render: (v) => Config.render(v) }
  },

  allowed(r) { const x = this.routes[r]; return x && (!x.admin || Store.isAdmin()); },

  applyBrand() {
    const e = Store.config;
    const cor = /^#[0-9a-f]{6}$/i.test(e.corPrimaria || '') ? e.corPrimaria : '#6b3f26';
    document.documentElement.style.setProperty('--brand', cor);
    const nome = e.fantasia || e.nome || window.APP_CONFIG.APP_NAME;
    U.$('#sb-name').textContent = nome;
    U.$('#sb-logo').innerHTML = e.logo ? `<img src="${e.logo}" alt="">` : UI.icon('coffee');
    document.title = nome + ' — PDV + Fiados';
    try { localStorage.setItem('pdv_brand', JSON.stringify({ nome, cor, logo: (e.logo || '').length < 48000 ? e.logo : '' })); } catch (x) { /* cota */ }
  },

  renderNav() {
    const groups = {};
    Object.entries(this.routes).forEach(([k, r]) => { if (this.allowed(k)) (groups[r.group] = groups[r.group] || []).push([k, r]); });
    const venc = Fiados.contarVencidos();
    U.$('#nav').innerHTML = Object.entries(groups).map(([g, items]) => `<div class="sb-group">${g}</div>` + items.map(([k, r]) =>
      `<a href="#/${k}" class="sb-link ${this.current === k ? 'active' : ''}" data-route="${k}">${UI.icon(r.icon)}<span>${r.title}</span>${k === 'fiados' && venc ? `<span class="count">${venc}</span>` : ''}</a>`).join('')).join('');
    const bottom = ['painel', 'vender', 'fiados', Store.isAdmin() ? 'relatorios' : null].filter(Boolean);
    U.$('#bottombar').innerHTML = bottom.map((k) => `<a href="#/${k}" class="${this.current === k ? 'active' : ''}">${UI.icon(this.routes[k].icon)}<span>${this.routes[k].short || this.routes[k].title}</span></a>`).join('') +
      `<a href="#" data-more>${UI.icon('menu')}<span>Mais</span></a>`;
    const more = U.$('[data-more]', U.$('#bottombar'));
    more.addEventListener('click', (e) => { e.preventDefault(); this.toggleMenu(true); });
    if (bottom.length === 3) U.$('#bottombar').style.gridTemplateColumns = 'repeat(4, 1fr)';
    else U.$('#bottombar').style.gridTemplateColumns = '';
  },

  renderUser() {
    const u = Auth.user() || {};
    U.$('#sb-avatar').outerHTML = `<div class="avatar" id="sb-avatar" style="background:hsl(${U.hue(u.nome || u.email)} 38% 42%)">${U.esc(U.initials(u.nome || u.email))}</div>`;
    U.$('#sb-user').textContent = u.nome || u.email || '';
    U.$('#sb-role').textContent = u.perfil === 'admin' ? 'Administrador' : 'Funcionário';
  },

  toggleMenu(open) {
    U.$('#sidebar').classList.toggle('open', open);
    U.$('#sb-overlay').hidden = !open;
  },

  setActions(html, bind) {
    const el = U.$('#page-actions');
    el.innerHTML = html || '';
    if (bind) bind(el);
  },

  go() {
    let r = (location.hash || '').replace(/^#\/?/, '').split('?')[0] || 'painel';
    if (!this.allowed(r)) r = 'painel';
    this.current = r;
    this.toggleMenu(false);
    const route = this.routes[r];
    U.$('#page-title').textContent = route.title;
    U.$('#page-sub').textContent = '';
    this.setActions('');
    this.renderNav();
    const v = U.$('#view');
    v.innerHTML = '';
    window.scrollTo(0, 0);
    try { route.render(v); }
    catch (e) { console.error(e); v.innerHTML = `<div class="alert alert-danger">${UI.icon('alert')}<span>${U.esc(e.message)}</span></div>`; }
  },

  refresh() { if (!U.$('#app').hidden && !U.$('#modal-root').children.length) this.go(); else this.renderNav(); },

  updateStatus() {
    const pill = U.$('#status-pill');
    const pend = Api.outbox();
    pill.classList.toggle('off', !Api.online);
    pill.classList.toggle('pend', pend.length > 0);
    U.$('#status-text').textContent = pend.length ? `${pend.length} pendente${pend.length > 1 ? 's' : ''}` : (Api.online ? 'Online' : 'Sem conexão');
  },

  async pendencias() {
    const list = Api.outbox();
    const r = await UI.modal({
      title: 'Conexão e pendências', icon: Api.online ? 'check' : 'wifiOff',
      body: `
        <p class="text-2">O sistema precisa de internet para gravar. Se a conexão cair no meio de um lançamento, ele fica guardado aqui com uma chave única e é reenviado automaticamente — o servidor nunca grava a mesma operação duas vezes.</p>
        ${list.length ? `<div class="select-list">${list.map((o) => `
          <div class="list-item"><div class="li-main"><div class="li-title">${U.esc(o.descricao)}</div>
          <div class="li-sub">${U.fmtDateTime(U.localIso(new Date(o.criadoEm)))}${o.erro ? ' · <span class="neg">' + U.esc(o.erro) + '</span>' : ' · aguardando envio'}</div></div>
          <button class="btn btn-sm btn-danger" data-del="${U.esc(o.idem)}">Descartar</button></div>`).join('')}</div>`
          : UI.empty('check', 'Nenhuma pendência', 'Tudo foi gravado no servidor.')}`,
      actions: [{ label: 'Fechar', value: null }, ...(list.length ? [{ label: 'Enviar agora', value: 'flush', cls: 'btn-primary', icon: 'refresh', keepOpen: true }] : [])],
      onOpen(el, { close }) {
        U.$$('[data-del]', el).forEach((b) => b.addEventListener('click', async () => {
          if (!(await UI.confirm('Descartar esta operação? Ela NÃO será gravada. Use só se ela já foi lançada de outra forma.', 'Descartar', true))) return;
          Api.discard(b.dataset.del); App.updateStatus(); close(null); App.pendencias();
        }));
      },
      async onAction(v, el, { close }) { UI.loading('Enviando…'); await Api.flush(); UI.loading(false); App.updateStatus(); close(null); if (Api.outbox().length) App.pendencias(); }
    });
    return r;
  },

  start() {
    U.$('#login').hidden = true;
    U.$('#app').hidden = false;
    this.applyBrand();
    this.renderUser();
    this.updateStatus();
    Activity.start(() => App.lock('Sessão bloqueada por inatividade. Entre novamente.'));
    Api.flush().then(() => this.updateStatus());
    this.go();
  },

  lock(msg) {
    Activity.stop();
    Auth.clear();
    Store.clearCache();
    U.$('#modal-root').innerHTML = '';
    UI.loading(false);
    this.showLogin(msg);
  },

  async logout() {
    if (!(await UI.confirm('Sair do sistema neste aparelho?', 'Sair'))) return;
    try { await Api.call('logout', {}, { tries: 1 }); } catch (e) { /* ignora */ }
    this.lock('');
  },

  showLogin(msg) {
    U.$('#app').hidden = true;
    U.$('#login').hidden = false;
    let brand = {};
    try { brand = JSON.parse(localStorage.getItem('pdv_brand') || '{}'); } catch (e) { /* ignora */ }
    if (brand.cor) document.documentElement.style.setProperty('--brand', brand.cor);
    U.$('#login-name').textContent = brand.nome || window.APP_CONFIG.APP_NAME;
    U.$('#login-logo').innerHTML = brand.logo ? `<img src="${brand.logo}" alt="">` : '';
    const err = U.$('#login-error');
    err.hidden = !msg;
    err.innerHTML = msg ? UI.icon('alert') + '<span>' + U.esc(msg) + '</span>' : '';
    const hasBackend = !!Auth.backendUrl();
    U.$('#backend-box').hidden = hasBackend;
    U.$('#login-form').hidden = !hasBackend;
    U.$('#backend-change').parentElement.hidden = Auth.backendFixed();
    U.$('#lg-pass').value = '';
    if (hasBackend) setTimeout(() => U.$(U.$('#lg-user').value ? '#lg-pass' : '#lg-user').focus(), 60);
  },

  async entrar(usuario, senha) {
    UI.loading('Entrando…');
    try {
      const j = await Api.login(usuario.trim().toLowerCase(), senha);
      Auth.save({ token: j.token, user: j.user, sessaoMinutos: j.sessaoMinutos });
      if (j.user.trocarSenha) { UI.loading(false); await this.trocarSenha(true); return; }
      Store.load(j.data);
      this.start();
      UI.toast(`Olá, ${(j.user.nome || '').split(' ')[0] || 'bem-vindo'}!`);
    } catch (e) {
      this.showLogin(e.message);
    } finally { UI.loading(false); }
  },

  async trocarSenha(obrigatoria) {
    const r = await UI.modal({
      title: obrigatoria ? 'Crie sua nova senha' : 'Alterar minha senha', icon: 'key',
      body: `${obrigatoria ? `<div class="alert alert-info">${UI.icon('info')}<span>No primeiro acesso (ou após redefinição) é preciso trocar a senha temporária.</span></div>` : ''}
        <label class="field"><span>Senha atual${obrigatoria ? ' (temporária)' : ''}</span><input name="atual" type="password" autocomplete="current-password"></label>
        <label class="field"><span>Nova senha</span><input name="nova" type="password" autocomplete="new-password"><span class="hint">Mínimo 6 caracteres. Evite datas e sequências.</span></label>
        <label class="field"><span>Repita a nova senha</span><input name="nova2" type="password" autocomplete="new-password"></label>`,
      actions: [{ label: obrigatoria ? 'Sair' : 'Cancelar', value: null }, { label: 'Salvar senha', value: 'ok', cls: 'btn-primary' }],
      validate: async (el) => {
        const d = UI.formValues(el);
        if (d.nova.length < 6) return 'A nova senha deve ter pelo menos 6 caracteres.';
        if (d.nova !== d.nova2) return 'As senhas não conferem.';
        try { UI.loading('Salvando…'); await Api.call('alterarSenha', { atual: d.atual, nova: d.nova }, { tries: 1 }); return ''; }
        catch (e) { return e.message; } finally { UI.loading(false); }
      }
    });
    if (!r) { if (obrigatoria) this.lock(''); return; }
    UI.toast('Senha alterada.');
    if (obrigatoria) this.start();
  }
};

/* ------------------------------ Painel ------------------------------ */
const Painel = {
  ordem: 'divida',
  render(view) {
    const hoje = U.today();
    const u = Auth.user() || {};
    const vendasHoje = Store.data.Vendas.filter((v) => v.status !== 'CANCELADA' && String(v.data).slice(0, 10) === hoje);
    const fiadoHoje = vendasHoje.filter((v) => v.forma === 'fiado').reduce((s, v) => s + U.num(v.total), 0);
    const avistaHoje = vendasHoje.filter((v) => v.forma !== 'fiado').reduce((s, v) => s + U.num(v.total), 0);
    const recebHoje = Store.data.Pagamentos.filter((p) => p.status !== 'ESTORNADO' && String(p.data).slice(0, 10) === hoje).reduce((s, p) => s + U.num(p.valor), 0);
    const resumo = Fiados.resumos();
    const devedores = resumo.filter((r) => r.saldo > 0.004);
    const aReceber = devedores.reduce((s, r) => s + r.saldo, 0);
    const vencidos = resumo.filter((r) => r.vencido > 0).sort((a, b) => b.diasVencido - a.diasVencido);
    const proximos = resumo.filter((r) => !r.vencido && r.proxVenc && U.daysBetween(hoje, r.proxVenc) <= 7).sort((a, b) => a.proxVenc.localeCompare(b.proxVenc));
    const hora = new Date().getHours();
    U.$('#page-sub').textContent = `${hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite'}, ${(u.nome || '').split(' ')[0]} · ${new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}`;
    App.setActions(`<button class="btn btn-primary hide-sm" data-a="fiado">${UI.icon('book')}Lançar fiado</button>`, (el) => {
      U.$('[data-a=fiado]', el).addEventListener('click', () => Pdv.iniciarFiado());
    });
    const pend = Api.outbox().length;
    view.innerHTML = `
      ${pend ? `<div class="alert alert-warning">${UI.icon('wifiOff')}<span>${pend} operação(ões) aguardando conexão para gravar. <a href="#" data-pend>Ver pendências</a></span></div>` : ''}
      <div class="kpis">
        ${this.kpi('wallet', 'Total a receber', U.money(aReceber), `${devedores.length} cliente(s) com dívida`)}
        ${this.kpi('alert', 'Vencido', U.money(vencidos.reduce((s, r) => s + r.vencido, 0)), `${vencidos.length} cliente(s)`, 'red')}
        ${this.kpi('book', 'Fiados de hoje', U.money(fiadoHoje), `${vendasHoje.filter((v) => v.forma === 'fiado').length} lançamento(s)`, 'amber')}
        ${this.kpi('cash', 'Recebido hoje', U.money(recebHoje), 'pagamentos de fiado', 'green')}
        ${this.kpi('cart', 'Vendas à vista hoje', U.money(avistaHoje), `${vendasHoje.filter((v) => v.forma !== 'fiado').length} venda(s)`, 'blue')}
      </div>
      <div class="row mb show-sm">
        <button class="btn btn-primary btn-lg grow" data-a="fiado">${UI.icon('book')}Lançar fiado</button>
        <button class="btn btn-lg grow" data-a="receber">${UI.icon('wallet')}Receber</button>
      </div>
      <div class="layout-2">
        <div>
          <div class="card">
            <div class="card-h"><h3>${UI.icon('users')} Clientes com saldo</h3>
              <div class="row">
                <select data-ordem style="min-height:34px;width:auto;padding:.3rem .6rem">
                  <option value="divida">Maior dívida</option><option value="semPagar">Mais tempo sem pagar</option><option value="nome">Nome</option>
                </select>
                <a class="btn btn-sm btn-ghost" href="#/fiados">Ver todos ${UI.icon('chevron', 'sm')}</a>
              </div></div>
            <div class="card-b flush" data-lista></div>
          </div>
        </div>
        <div>
          <div class="card">
            <div class="card-h"><h3>${UI.icon('alert')} Vencidos</h3>${UI.badge(String(vencidos.length), vencidos.length ? 'danger' : '')}</div>
            <div class="card-b flush">${vencidos.length ? vencidos.slice(0, 8).map((r) => this.mini(r, `<span class="neg b">${U.money(r.vencido)}</span><div class="xs muted">${r.diasVencido} dia(s) de atraso</div>`)).join('') : UI.empty('check', 'Nada vencido', 'Nenhuma conta passou do vencimento.')}</div>
          </div>
          <div class="card">
            <div class="card-h"><h3>${UI.icon('calendar')} Vencem em 7 dias</h3>${UI.badge(String(proximos.length), proximos.length ? 'warning' : '')}</div>
            <div class="card-b flush">${proximos.length ? proximos.slice(0, 8).map((r) => this.mini(r, `<b>${U.money(r.saldo)}</b><div class="xs muted">vence ${U.fmtDate(r.proxVenc)}</div>`)).join('') : UI.empty('calendar', 'Sem vencimentos próximos')}</div>
          </div>
          <div class="card">
            <div class="card-h"><h3>${UI.icon('history')} Últimos lançamentos</h3></div>
            <div class="card-b flush">${this.ultimos()}</div>
          </div>
        </div>
      </div>`;
    const sel = U.$('[data-ordem]', view);
    sel.value = this.ordem;
    sel.addEventListener('change', () => { this.ordem = sel.value; this.lista(view, devedores); });
    this.lista(view, devedores);
    U.$$('[data-a=fiado]', view).forEach((b) => b.addEventListener('click', () => Pdv.iniciarFiado()));
    U.$$('[data-a=receber]', view).forEach((b) => b.addEventListener('click', async () => { const id = await Fiados.escolherCliente({ titulo: 'Receber pagamento de…', soDevedores: true }); if (id) Fiados.receber(Fiados.cliente(id)); }));
    U.$$('[data-cli]', view).forEach((el) => el.addEventListener('click', () => Fiados.abrir(el.dataset.cli)));
    const pl = U.$('[data-pend]', view);
    if (pl) pl.addEventListener('click', (e) => { e.preventDefault(); App.pendencias(); });
  },
  kpi(icon, label, value, sub, color = '') {
    return `<div class="kpi"><div class="kpi-ico ${color}">${UI.icon(icon)}</div><div><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div><div class="kpi-sub">${sub}</div></div></div>`;
  },
  mini(r, end) {
    return `<div class="list-item" data-cli="${U.esc(r.cliente.id)}">${UI.avatar(r.cliente.nome)}<div class="li-main"><div class="li-title">${U.esc(Fiados.nomeExib(r.cliente))}</div><div class="li-sub">${U.esc(U.fmtPhone(r.cliente.telefone) || 'sem telefone')}</div></div><div class="li-end">${end}</div></div>`;
  },
  lista(view, devedores) {
    const l = devedores.slice();
    if (this.ordem === 'nome') l.sort((a, b) => a.cliente.nome.localeCompare(b.cliente.nome, 'pt-BR'));
    else if (this.ordem === 'semPagar') l.sort((a, b) => b.diasSemPagar - a.diasSemPagar);
    else l.sort((a, b) => b.saldo - a.saldo);
    const el = U.$('[data-lista]', view);
    el.innerHTML = l.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th>Cliente</th><th class="hide-sm">Telefone</th><th class="r">Saldo</th><th class="hide-sm">Última compra</th><th class="hide-sm">Último pagamento</th><th class="hide-sm">Situação</th></tr></thead>
      <tbody>${l.slice(0, 15).map((r) => `<tr class="clickable" data-cli="${U.esc(r.cliente.id)}">
        <td><div class="row" style="flex-wrap:nowrap">${UI.avatar(r.cliente.nome)}<div><b>${U.esc(r.cliente.nome)}</b>${r.cliente.apelido ? `<div class="xs muted">“${U.esc(r.cliente.apelido)}”</div>` : ''}<div class="show-sm" style="margin-top:.2rem">${Fiados.badgeSituacao(r)}</div></div></div></td>
        <td class="hide-sm nowrap">${U.esc(U.fmtPhone(r.cliente.telefone))}</td>
        <td class="r b nowrap">${U.money(r.saldo)}</td>
        <td class="hide-sm nowrap">${U.relDate(r.ultimaCompra)}</td>
        <td class="hide-sm nowrap">${r.ultimoPagamento ? U.relDate(r.ultimoPagamento) : '<span class="muted">nunca</span>'}</td>
        <td class="hide-sm">${Fiados.badgeSituacao(r)}</td></tr>`).join('')}</tbody></table></div>`
      : UI.empty('check', 'Nenhum cliente devendo', 'Quando houver fiados em aberto, eles aparecem aqui.');
    U.$$('[data-cli]', el).forEach((x) => x.addEventListener('click', () => Fiados.abrir(x.dataset.cli)));
  },
  ultimos() {
    const movs = [
      ...Store.data.Vendas.filter((v) => v.forma === 'fiado').map((v) => ({ t: 'v', d: v.data, o: v })),
      ...Store.data.Pagamentos.map((p) => ({ t: 'p', d: p.data, o: p }))
    ].sort((a, b) => String(b.d).localeCompare(String(a.d))).slice(0, 6);
    if (!movs.length) return UI.empty('history', 'Sem movimentações ainda');
    return movs.map((m) => {
      const c = Fiados.cliente(m.o.clienteId);
      const canc = m.o.status === 'CANCELADA' || m.o.status === 'ESTORNADO';
      return `<div class="list-item" data-cli="${U.esc(m.o.clienteId)}">
        <div class="tl-ico ${canc ? 'void' : m.t === 'v' ? 'debit' : 'credit'}">${UI.icon(m.t === 'v' ? 'book' : 'wallet', 'sm')}</div>
        <div class="li-main"><div class="li-title">${U.esc(c ? Fiados.nomeExib(c) : '—')}</div><div class="li-sub">${m.t === 'v' ? 'Fiado' : 'Pagamento'} · ${U.fmtDateTime(m.d)} · ${U.esc(Store.usuarioNome(m.o.operador))}</div></div>
        <div class="li-end ${canc ? 'strike' : m.t === 'v' ? '' : 'pos'}"><b>${m.t === 'p' ? '−' : ''}${U.money(m.t === 'v' ? m.o.total : m.o.valor)}</b></div></div>`;
    }).join('');
  }
};

/* ------------------------------ Estoque (admin) ------------------------------ */
const Estoque = {
  aba: 'produtos',
  filtro: '',
  view: null,
  produto(id) { return Store.data.Produtos.find((p) => String(p.id) === String(id)) || null; },
  insumo(id) { return Store.data.Insumos.find((i) => String(i.id) === String(id)) || null; },
  ficha(pid) { return Store.data.Fichas.filter((f) => String(f.produtoId) === String(pid)); },
  convert(q, from, to) {
    const UN = window.APP_CONFIG.UNITS;
    if (!UN[from] || !UN[to] || UN[from].base !== UN[to].base) throw new Error(`Unidades incompatíveis: ${from} → ${to}`);
    return U.num(q) * UN[from].f / UN[to].f;
  },
  compat(un) { const UN = window.APP_CONFIG.UNITS; const b = UN[un] ? UN[un].base : un; return Object.keys(UN).filter((k) => UN[k].base === b); },
  custoUnitario(p) {
    if (!p) return 0;
    if (p.tipo !== 'fabricado') return U.num(p.custo);
    return this.ficha(p.id).reduce((s, f) => {
      const i = this.insumo(f.insumoId);
      if (!i) return s;
      try { return s + U.num(i.custo) * this.convert(f.quantidade, f.unidade, i.unidade); } catch (e) { return s; }
    }, 0);
  },

  render(view) {
    if (!U.estoqueAtivo()) return this.renderSimples(view);
    this.view = view;
    App.setActions(`<button class="btn btn-primary" data-np>${UI.icon('plus')}<span class="hide-sm">Produto</span></button><button class="btn" data-ni>${UI.icon('layers')}<span class="hide-sm">Insumo</span></button>`, (el) => {
      U.$('[data-np]', el).addEventListener('click', () => this.editarProduto(null));
      U.$('[data-ni]', el).addEventListener('click', () => this.editarInsumo(null));
    });
    const baixos = Store.data.Produtos.filter((p) => p.tipo === 'revenda' && U.isTrue(p.ativo) && U.num(p.estoque) <= U.num(p.estoqueMin)).length +
      Store.data.Insumos.filter((i) => U.num(i.estoque) <= U.num(i.estoqueMin)).length;
    U.$('#page-sub').textContent = `${Store.data.Produtos.length} produtos · ${Store.data.Insumos.length} insumos${baixos ? ` · ${baixos} com estoque baixo` : ''}`;
    view.innerHTML = `
      <div class="toolbar">
        <div class="tabs" style="margin:0">
          <button class="tab ${this.aba === 'produtos' ? 'active' : ''}" data-aba="produtos">${UI.icon('tag', 'sm')}Produtos</button>
          <button class="tab ${this.aba === 'insumos' ? 'active' : ''}" data-aba="insumos">${UI.icon('layers', 'sm')}Insumos</button>
        </div>
        <div class="search">${UI.icon('search')}<input type="search" data-q placeholder="Buscar" value="${U.esc(this.filtro)}"></div>
      </div>
      <div class="card"><div class="card-b flush" data-t></div></div>
      <p class="xs muted mt">Mudanças de preço valem só para vendas novas: cada venda guarda o preço praticado no momento. Toda alteração fica na Auditoria.</p>`;
    U.$$('[data-aba]', view).forEach((b) => b.addEventListener('click', () => { this.aba = b.dataset.aba; this.render(view); }));
    const q = U.$('[data-q]', view);
    q.addEventListener('input', U.debounce(() => { this.filtro = q.value; this.table(); }, 120));
    this.table();
  },
  match(n) { const t = U.norm(this.filtro); return !t || U.norm(n).includes(t); },

  /* --- modo simples (sem estoque): só nome e preço --- */
  renderSimples(view) {
    this.view = view;
    App.setActions(`<button class="btn btn-primary" data-np>${UI.icon('plus')}<span class="hide-sm">Novo produto</span></button>`, (el) => U.$('[data-np]', el).addEventListener('click', () => this.produtoSimples(null)));
    U.$('#page-sub').textContent = `${Store.data.Produtos.filter((p) => U.isTrue(p.ativo) && !U.isTrue(p.excluido)).length} produtos ativos`;
    view.innerHTML = `<div class="toolbar"><div class="search">${UI.icon('search')}<input type="search" data-q placeholder="Buscar produto" value="${U.esc(this.filtro)}"></div></div>
      <div class="card"><div class="card-b flush" data-t></div></div>
      <p class="xs muted mt">Mudar o preço vale só para vendas novas: cada venda guarda o preço do momento.</p>`;
    const draw = () => {
      const l = Store.data.Produtos.filter((p) => !U.isTrue(p.excluido) && this.match(p.nome)).sort((a, b) => (U.isTrue(b.ativo) - U.isTrue(a.ativo)) || String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
      const el = U.$('[data-t]', view);
      el.innerHTML = l.length ? l.map((p) => `<div class="list-item ${U.isTrue(p.ativo) ? '' : 'muted'}" data-ed="${U.esc(p.id)}">
          <div class="li-thumb">${p.foto ? `<img src="${U.esc(p.foto)}" alt="" loading="lazy">` : UI.icon('package')}</div>
          <div class="li-main"><div class="li-title">${U.esc(p.nome)} ${U.isTrue(p.ativo) ? '' : UI.badge('inativo')}</div></div>
          <div class="li-end"><b>${U.money(p.preco)}</b></div>${UI.icon('chevron')}</div>`).join('') : UI.empty('package', 'Nenhum produto', 'Toque em “Novo produto”.');
      U.$$('[data-ed]', el).forEach((x) => x.addEventListener('click', () => this.produtoSimples(this.produto(x.dataset.ed))));
    };
    const q = U.$('[data-q]', view);
    q.addEventListener('input', U.debounce(() => { this.filtro = q.value; draw(); }, 100));
    draw();
  },

  async produtoSimples(p) {
    let foto = null, semFoto = false;
    const novo = !p;
    const ativo = p ? U.isTrue(p.ativo) : true;
    const r = await UI.modal({
      title: novo ? 'Novo produto' : 'Editar produto', icon: 'tag',
      body: `${UI.field('Nome do produto', 'nome', p ? p.nome : '', 'required maxlength="80" autocomplete="off"')}
        ${UI.field('Preço de venda (R$)', 'preco', p ? U.num(p.preco).toFixed(2) : '', 'type="number" step="0.01" min="0.01" inputmode="decimal"')}
        <div class="field"><span>Foto (opcional)</span><div class="foto-edit">
          <div class="foto-prev" data-prev>${p && p.foto ? `<img src="${U.esc(p.foto)}" alt="">` : UI.icon('package', 'lg')}</div>
          <div class="row"><label class="btn btn-soft">${UI.icon('plus')}${p && p.foto ? 'Trocar foto' : 'Adicionar foto'}<input type="file" accept="image/*" data-foto hidden></label>
          ${p && p.foto ? `<button type="button" class="btn btn-ghost" data-semfoto>${UI.icon('x')}Remover</button>` : ''}</div></div></div>`,
      onOpen: (el) => {
        const prev = el.querySelector('[data-prev]');
        el.querySelector('[data-foto]').addEventListener('change', async (ev) => {
          const f = ev.target.files[0]; if (!f) return;
          try { foto = await U.fotoReduzida(f); semFoto = false; prev.innerHTML = `<img src="data:${foto.mime};base64,${foto.base64}" alt="">`; }
          catch (e) { UI.toast('Não foi possível ler a foto.', 'err'); }
        });
        const rm = el.querySelector('[data-semfoto]');
        if (rm) rm.addEventListener('click', () => { semFoto = true; foto = null; prev.innerHTML = UI.icon('package', 'lg'); });
      },
      actions: [...(!novo ? [{ label: 'Excluir', value: 'excluir', cls: 'btn-ghost neg' }, { label: ativo ? 'Desativar' : 'Reativar', value: 'toggle', cls: 'btn-ghost' }] : []), { label: 'Cancelar', value: null }, { label: 'Salvar', value: 'ok', cls: 'btn-primary' }],
      validate(el, v) {
        if (v === 'toggle' || v === 'excluir') return '';
        if (!el.querySelector('[name=nome]').value.trim()) return 'Informe o nome do produto.';
        return U.num(el.querySelector('[name=preco]').value) > 0 ? '' : 'Informe o preço de venda.';
      }
    });
    if (!r) return;
    if (r.value === 'excluir') {
      if (!(await UI.confirm(`Excluir “${p.nome}”?\n\nO produto sai da lista e da tela de vendas. Vendas antigas continuam com o nome e o preço da época. Não dá para desfazer.`, 'Excluir produto', true))) return;
      const j = await Ops.run('excluirProduto', { id: p.id }, { ok: 'Produto excluído.' });
      if (j && j.removido) Store.forget('Produtos', [j.removido]);
      if (j) this.renderSimples(this.view);
      return;
    }
    const nAtivo = r.value === 'toggle' ? !ativo : ativo;
    const j = await Ops.run('salvarProduto', { produto: { id: p && p.id, tipo: 'revenda', nome: r.data.nome || p.nome, preco: r.data.preco || p.preco, categoria: '', custo: 0, estoqueMin: 0, ativo: nAtivo, foto, removerFoto: semFoto } },
      { loading: foto ? 'Enviando foto…' : undefined, ok: r.value === 'toggle' ? (nAtivo ? 'Produto reativado.' : 'Produto desativado.') : 'Produto salvo.' });
    if (j) this.renderSimples(this.view);
  },

  table() {
    const el = U.$('[data-t]', this.view);
    if (this.aba === 'produtos') {
      const l = Store.data.Produtos.filter((p) => this.match(p.nome) || this.match(p.categoria)).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
      el.innerHTML = l.length ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>Produto</th><th class="hide-sm">Categoria</th><th class="r">Preço</th><th class="r hide-sm">Custo</th><th class="r hide-sm">Margem</th><th class="r">Estoque</th><th></th></tr></thead>
        <tbody>${l.map((p) => {
          const custo = this.custoUnitario(p);
          const preco = U.num(p.preco);
          const mg = preco ? (preco - custo) / preco * 100 : 0;
          const baixo = p.tipo === 'revenda' && U.num(p.estoque) <= U.num(p.estoqueMin);
          const semFicha = p.tipo === 'fabricado' && !this.ficha(p.id).length;
          return `<tr class="${U.isTrue(p.ativo) ? '' : 'dim'}">
            <td><b>${U.esc(p.nome)}</b><div class="row" style="gap:.3rem;margin-top:.2rem">${UI.badge(p.tipo === 'fabricado' ? 'Fabricado' : 'Revenda', p.tipo === 'fabricado' ? 'brand' : '')}${U.isTrue(p.ativo) ? '' : UI.badge('inativo')}${semFicha ? UI.badge('sem ficha técnica', 'danger') : ''}</div></td>
            <td class="hide-sm">${U.esc(p.categoria)}</td>
            <td class="r b nowrap">${U.money(preco)}${p.unidade === 'kg' ? '<span class="xs muted">/kg</span>' : ''}</td>
            <td class="r hide-sm">${U.money(custo)}</td>
            <td class="r hide-sm ${mg < 30 ? 'warn' : ''}">${U.pct(mg)}</td>
            <td class="r nowrap ${baixo ? 'neg b' : ''}">${p.tipo === 'revenda' ? U.qty(p.estoque) + ' ' + U.esc(p.unidade) : '—'}</td>
            <td class="actions">
              ${p.tipo === 'fabricado' ? `<button class="btn btn-sm" data-ficha="${U.esc(p.id)}">Ficha</button>` : `<button class="btn btn-sm" data-ent="${U.esc(p.id)}">Entrada</button>`}
              <button class="btn btn-sm btn-ghost btn-icon" data-ed="${U.esc(p.id)}" title="Editar">${UI.icon('edit')}</button></td></tr>`;
        }).join('')}</tbody></table></div>` : UI.empty('package', 'Nenhum produto cadastrado', 'Clique em “Produto” para cadastrar.');
      U.$$('[data-ed]', el).forEach((b) => b.addEventListener('click', () => this.editarProduto(this.produto(b.dataset.ed))));
      U.$$('[data-ficha]', el).forEach((b) => b.addEventListener('click', () => this.editarFicha(this.produto(b.dataset.ficha))));
      U.$$('[data-ent]', el).forEach((b) => b.addEventListener('click', () => this.movimentar(this.produto(b.dataset.ent), 'Produtos')));
    } else {
      const l = Store.data.Insumos.filter((i) => this.match(i.nome)).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
      el.innerHTML = l.length ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>Insumo</th><th>Unid.</th><th class="r">Custo/unid.</th><th class="r">Estoque</th><th class="r hide-sm">Mínimo</th><th class="r hide-sm">Valor</th><th></th></tr></thead>
        <tbody>${l.map((i) => `<tr><td><b>${U.esc(i.nome)}</b></td><td>${U.esc(i.unidade)}</td><td class="r">${U.money(i.custo)}</td>
          <td class="r ${U.num(i.estoque) <= U.num(i.estoqueMin) ? 'neg b' : ''}">${U.qty(i.estoque)}</td><td class="r hide-sm">${U.qty(i.estoqueMin)}</td>
          <td class="r hide-sm">${U.money(U.num(i.custo) * Math.max(0, U.num(i.estoque)))}</td>
          <td class="actions"><button class="btn btn-sm" data-ent="${U.esc(i.id)}">Entrada</button><button class="btn btn-sm btn-ghost btn-icon" data-ed="${U.esc(i.id)}" title="Editar">${UI.icon('edit')}</button></td></tr>`).join('')}</tbody></table></div>`
        : UI.empty('layers', 'Nenhum insumo', 'Insumos são usados nas fichas técnicas (leite, café em grão, pão…).');
      U.$$('[data-ed]', el).forEach((b) => b.addEventListener('click', () => this.editarInsumo(this.insumo(b.dataset.ed))));
      U.$$('[data-ent]', el).forEach((b) => b.addEventListener('click', () => this.movimentar(this.insumo(b.dataset.ent), 'Insumos')));
    }
  },

  async editarProduto(p) {
    const novo = !p;
    const v = p || { tipo: 'revenda', nome: '', categoria: '', unidade: 'un', custo: '', preco: '', estoque: '', estoqueMin: '', ativo: 'true' };
    const cats = [...new Set(Store.data.Produtos.map((x) => x.categoria).filter(Boolean))];
    const r = await UI.modal({
      title: novo ? 'Novo produto' : 'Editar produto', icon: 'tag',
      body: `
        ${UI.select('Tipo', 'tipo', [['revenda', 'Revenda — compra pronto (refrigerante, salgado embalado…)'], ['fabricado', 'Fabricado — usa ficha técnica (café, lanche, bolo…)']], v.tipo)}
        ${UI.field('Nome', 'nome', v.nome, 'required maxlength="80"')}
        <div class="grid2">
          <label class="field"><span>Categoria</span><input name="categoria" value="${U.esc(v.categoria)}" list="cats" maxlength="40"><datalist id="cats">${cats.map((c) => `<option value="${U.esc(c)}">`).join('')}</datalist></label>
          ${UI.select('Vendido por', 'unidade', [['un', 'Unidade'], ['kg', 'Quilo (balança)']], v.unidade)}
        </div>
        <div class="grid2">
          ${UI.field('Preço de venda (R$)', 'preco', v.preco, 'type="number" step="0.01" min="0" inputmode="decimal"')}
          <div data-rev>${UI.field('Custo unitário (R$)', 'custo', v.custo, 'type="number" step="0.0001" min="0" inputmode="decimal"')}</div>
        </div>
        <div class="grid2" data-rev2>
          ${novo ? UI.field('Estoque inicial', 'estoque', v.estoque, 'type="number" step="0.001" inputmode="decimal"') : `<div class="field"><span>Estoque atual</span><div class="input" style="display:flex;align-items:center">${U.qty(v.estoque)} ${U.esc(v.unidade)}</div><span class="hint">Use “Entrada” ou “Ajuste” para alterar.</span></div>`}
          ${UI.field('Estoque mínimo', 'estoqueMin', v.estoqueMin, 'type="number" step="0.001" min="0" inputmode="decimal"')}
        </div>
        <div class="alert alert-info" data-fab>${UI.icon('info')}<span>Fabricados não têm estoque próprio: a venda baixa os insumos da ficha técnica e calcula o custo (CMV).</span></div>
        ${!novo ? UI.field('Motivo da alteração (opcional)', 'motivo', '', 'maxlength="200"', 'Ex.: reajuste de preço do fornecedor') : ''}
        ${UI.check('Ativo (aparece no caixa)', 'ativo', U.isTrue(v.ativo))}`,
      actions: [...(!novo && p.tipo === 'revenda' ? [{ label: 'Ajustar estoque', value: 'ajuste', cls: 'btn-ghost', keepOpen: true }] : []), { label: 'Cancelar', value: null }, { label: 'Salvar', value: 'ok', cls: 'btn-primary' }],
      onOpen(el) {
        const t = el.querySelector('[name=tipo]');
        const upd = () => { const rev = t.value === 'revenda'; el.querySelector('[data-rev]').hidden = !rev; el.querySelector('[data-rev2]').hidden = !rev; el.querySelector('[data-fab]').hidden = rev; };
        t.addEventListener('change', upd); upd();
      },
      onAction: async (val, el, { close }) => { if (val === 'ajuste') { close(null); this.ajustar(p, 'Produtos'); } },
      validate(el) {
        if (!el.querySelector('[name=nome]').value.trim()) return 'Informe o nome.';
        if (U.num(el.querySelector('[name=preco]').value) <= 0) return 'Informe o preço de venda.';
        return '';
      }
    });
    if (!r) return;
    const d = r.data;
    const j = await Ops.run('salvarProduto', { produto: { id: p && p.id, tipo: d.tipo, nome: d.nome, categoria: d.categoria, unidade: d.unidade, preco: d.preco, custo: d.custo, estoque: d.estoque, estoqueMin: d.estoqueMin, ativo: d.ativo }, motivo: d.motivo }, { ok: 'Produto salvo.' });
    if (!j) return;
    this.render(this.view);
    if (novo && d.tipo === 'fabricado') this.editarFicha(j.produto);
  },

  async editarInsumo(i) {
    const novo = !i;
    const v = i || { nome: '', unidade: 'kg', custo: '', estoque: '', estoqueMin: '' };
    const usado = i && Store.data.Fichas.some((f) => String(f.insumoId) === String(i.id));
    const r = await UI.modal({
      title: novo ? 'Novo insumo' : 'Editar insumo', icon: 'layers',
      body: `
        ${UI.field('Nome', 'nome', v.nome, 'required maxlength="80"')}
        ${UI.select('Unidade de controle', 'unidade', Object.keys(window.APP_CONFIG.UNITS).map((u) => [u, u]), v.unidade, usado ? 'disabled' : '', usado ? 'Bloqueada: o insumo já está em ficha técnica.' : '')}
        ${UI.field('Custo por unidade de controle (R$)', 'custo', v.custo, 'type="number" step="0.0001" min="0" inputmode="decimal"', 'Ex.: preço do kg ou do litro')}
        <div class="grid2">
          ${novo ? UI.field('Estoque inicial', 'estoque', v.estoque, 'type="number" step="0.001" inputmode="decimal"') : `<div class="field"><span>Estoque atual</span><div class="input" style="display:flex;align-items:center">${U.qty(v.estoque)} ${U.esc(v.unidade)}</div></div>`}
          ${UI.field('Estoque mínimo', 'estoqueMin', v.estoqueMin, 'type="number" step="0.001" min="0" inputmode="decimal"')}
        </div>`,
      actions: [...(!novo ? [{ label: 'Ajustar estoque', value: 'ajuste', cls: 'btn-ghost', keepOpen: true }] : []), { label: 'Cancelar', value: null }, { label: 'Salvar', value: 'ok', cls: 'btn-primary' }],
      onAction: async (val, el, { close }) => { if (val === 'ajuste') { close(null); this.ajustar(i, 'Insumos'); } },
      validate(el) { return el.querySelector('[name=nome]').value.trim() ? '' : 'Informe o nome.'; }
    });
    if (!r) return;
    const d = r.data;
    const j = await Ops.run('salvarInsumo', { insumo: { id: i && i.id, nome: d.nome, unidade: d.unidade || (i && i.unidade), custo: d.custo, estoque: d.estoque, estoqueMin: d.estoqueMin } }, { ok: 'Insumo salvo.' });
    if (j) { this.aba = 'insumos'; this.render(this.view); }
  },

  async movimentar(item, tabela) {
    if (!item) return;
    const r = await UI.modal({
      title: `Entrada — ${item.nome}`, icon: 'download',
      body: `
        <div class="stat-row" style="margin-top:0"><div class="stat"><span>Estoque atual</span><b>${U.qty(item.estoque)} ${U.esc(item.unidade)}</b></div><div class="stat"><span>Custo médio</span><b>${U.money(item.custo)}</b></div></div>
        <div class="grid2 mt">
          ${UI.field(`Quantidade (${U.esc(item.unidade)})`, 'qtd', '', 'type="number" step="0.001" min="0.001" inputmode="decimal"')}
          ${UI.field(`Custo pago por ${U.esc(item.unidade)} (R$)`, 'custo', U.num(item.custo).toFixed(2), 'type="number" step="0.0001" min="0" inputmode="decimal"')}
        </div>
        <p class="small muted" data-novo></p>`,
      actions: [{ label: 'Cancelar', value: null }, { label: 'Registrar entrada', value: 'ok', cls: 'btn-primary' }],
      onOpen(el) {
        const q = el.querySelector('[name=qtd]');
        const c = el.querySelector('[name=custo]');
        const o = el.querySelector('[data-novo]');
        const up = () => {
          const est = Math.max(0, U.num(item.estoque));
          const n = U.num(q.value);
          const novo = est + n > 0 ? (est * U.num(item.custo) + n * U.num(c.value)) / (est + n) : U.num(c.value);
          o.textContent = n > 0 ? `Novo custo médio: ${U.money(novo)} · Total da compra: ${U.money(n * U.num(c.value))}` : '';
        };
        q.addEventListener('input', up); c.addEventListener('input', up);
      },
      validate(el) { return U.num(el.querySelector('[name=qtd]').value) > 0 ? '' : 'Informe a quantidade.'; }
    });
    if (!r) return;
    const j = await Ops.run('ajustarEstoque', { tabela, id: item.id, tipo: 'entrada', quantidade: r.data.qtd, custo: r.data.custo }, { ok: 'Entrada registrada.' });
    if (j) this.table();
  },

  async ajustar(item, tabela) {
    const r = await UI.modal({
      title: `Ajuste de estoque — ${item.nome}`, icon: 'edit',
      body: `<p class="text-2">Use para corrigir contagem (perda, quebra, inventário). O ajuste fica registrado na Auditoria.</p>
        ${UI.field(`Estoque correto (${U.esc(item.unidade)})`, 'novo', U.num(item.estoque), 'type="number" step="0.001" inputmode="decimal"')}
        ${UI.textarea('Motivo', 'motivo', '', 'rows="2" maxlength="200"')}`,
      actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar ajuste', value: 'ok', cls: 'btn-primary' }],
      validate(el) { return el.querySelector('[name=motivo]').value.trim().length < 5 ? 'Informe o motivo.' : ''; }
    });
    if (!r) return;
    const j = await Ops.run('ajustarEstoque', { tabela, id: item.id, tipo: 'ajuste', novoEstoque: r.data.novo, motivo: r.data.motivo }, { ok: 'Estoque ajustado.' });
    if (j) this.render(this.view);
  },

  async editarFicha(p) {
    if (!p) return;
    const insumos = Store.data.Insumos.slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
    if (!insumos.length) { UI.toast('Cadastre insumos antes de montar a ficha técnica.', 'err'); return; }
    const linhas = this.ficha(p.id).map((f) => ({ insumoId: f.insumoId, quantidade: U.num(f.quantidade), unidade: f.unidade }));
    const r = await UI.modal({
      title: `Ficha técnica — ${p.nome}`, icon: 'layers', size: 'wide',
      body: `<p class="text-2">Quantidade de cada insumo usada em <b>1 ${U.esc(p.unidade)}</b> do produto.</p>
        <div data-rows></div>
        <button type="button" class="btn btn-sm btn-soft" data-add>${UI.icon('plus', 'sm')} Adicionar insumo</button>
        <div class="stat-row" data-res></div>`,
      actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar ficha', value: 'ok', cls: 'btn-primary' }],
      onOpen: (el) => {
        const rows = el.querySelector('[data-rows]');
        const res = el.querySelector('[data-res]');
        const calc = () => {
          let custo = 0;
          linhas.forEach((l) => { const i = this.insumo(l.insumoId); if (i) { try { custo += U.num(i.custo) * this.convert(l.quantidade, l.unidade, i.unidade); } catch (e) { /* unidade */ } } });
          const preco = U.num(p.preco);
          res.innerHTML = `<div class="stat"><span>Custo (CMV)</span><b>${U.money(custo)}</b></div><div class="stat"><span>Preço</span><b>${U.money(preco)}</b></div><div class="stat"><span>Margem</span><b>${preco ? U.pct((preco - custo) / preco * 100) : '—'}</b></div>`;
        };
        const draw = () => {
          linhas.forEach((l) => { if (!this.insumo(l.insumoId)) l.insumoId = insumos[0].id; });
          rows.innerHTML = linhas.map((l, idx) => {
            const i = this.insumo(l.insumoId);
            const uns = this.compat(i.unidade);
            if (!uns.includes(l.unidade)) l.unidade = i.unidade;
            return `<div class="ficha-row">
              <select data-ins="${idx}">${insumos.map((x) => `<option value="${U.esc(x.id)}" ${String(x.id) === String(i.id) ? 'selected' : ''}>${U.esc(x.nome)} (${U.esc(x.unidade)})</option>`).join('')}</select>
              <input type="number" step="0.001" min="0" data-q="${idx}" value="${l.quantidade || ''}" inputmode="decimal" aria-label="Quantidade">
              <select data-un="${idx}">${uns.map((u) => `<option ${u === l.unidade ? 'selected' : ''}>${u}</option>`).join('')}</select>
              <button type="button" class="btn btn-ghost btn-icon btn-sm" data-rm="${idx}" aria-label="Remover">${UI.icon('x')}</button></div>`;
          }).join('') || '<p class="muted">Nenhum insumo na ficha.</p>';
          U.$$('[data-ins]', rows).forEach((s) => s.addEventListener('change', () => { const l = linhas[+s.dataset.ins]; l.insumoId = s.value; l.unidade = this.insumo(s.value).unidade; draw(); }));
          U.$$('[data-q]', rows).forEach((s) => s.addEventListener('input', () => { linhas[+s.dataset.q].quantidade = U.num(s.value); calc(); }));
          U.$$('[data-un]', rows).forEach((s) => s.addEventListener('change', () => { linhas[+s.dataset.un].unidade = s.value; calc(); }));
          U.$$('[data-rm]', rows).forEach((s) => s.addEventListener('click', () => { linhas.splice(+s.dataset.rm, 1); draw(); }));
          calc();
        };
        el.querySelector('[data-add]').addEventListener('click', () => { linhas.push({ insumoId: insumos[0].id, quantidade: 0, unidade: insumos[0].unidade }); draw(); });
        draw();
      },
      validate: () => (linhas.some((l) => U.num(l.quantidade) <= 0) ? 'Informe quantidades maiores que zero (ou remova a linha).' : '')
    });
    if (!r) return;
    const j = await Ops.run('salvarFicha', { produtoId: p.id, linhas }, { ok: 'Ficha técnica salva.' });
    if (j) this.table();
  }
};

/* ------------------------------ Configurações (admin) ------------------------------ */
const Config = {
  aba: 'empresa',
  view: null,
  render(view) {
    this.view = view;
    const abas = { empresa: ['store', 'Empresa'], pagamentos: ['card', 'Pagamentos'], regras: ['shield', 'Regras do fiado'], whatsapp: ['whatsapp', 'WhatsApp'], usuarios: ['users', 'Usuários'], backup: ['database', 'Backup e dados'], auditoria: ['history', 'Auditoria'] };
    view.innerHTML = `<div class="tabs">${Object.entries(abas).map(([k, [ic, l]]) => `<button class="tab ${this.aba === k ? 'active' : ''}" data-aba="${k}">${UI.icon(ic, 'sm')}${l}</button>`).join('')}</div><div data-c></div>`;
    U.$$('[data-aba]', view).forEach((b) => b.addEventListener('click', () => { this.aba = b.dataset.aba; this.render(view); }));
    this[this.aba](U.$('[data-c]', view));
  },

  async salvar(valores, ok = 'Configurações salvas.') {
    const j = await Ops.run('salvarConfig', { valores }, { ok });
    if (j) { App.applyBrand(); this.render(this.view); }
    return j;
  },

  empresa(el) {
    const e = Store.config;
    el.innerHTML = `
      <div class="layout-2">
        <form class="card" data-f><div class="card-h"><h3>${UI.icon('store')} Dados do estabelecimento</h3></div><div class="card-b">
          <div class="grid2">${UI.field('Razão social / nome', 'nome', e.nome, 'required maxlength="100"')}${UI.field('Nome fantasia', 'fantasia', e.fantasia, 'maxlength="60"')}</div>
          <div class="grid2">${UI.field('CNPJ/CPF', 'cnpj', e.cnpj, 'maxlength="20"')}${UI.field('Telefone / WhatsApp', 'telefone', e.telefone, 'type="tel" maxlength="20"')}</div>
          <div class="grid2">${UI.field('Endereço', 'endereco', e.endereco, 'maxlength="120"')}${UI.field('Cidade', 'cidade', e.cidade, 'maxlength="40"')}</div>
          <h3 class="mt mb">PIX</h3>
          ${UI.field('Chave PIX', 'pixChave', e.pixChave, 'maxlength="80"', 'CPF/CNPJ só números, e-mail, celular com +55 ou chave aleatória')}
          <div class="grid2">${UI.field('Nome do recebedor', 'pixNome', e.pixNome, 'maxlength="25"')}${UI.field('Cidade do recebedor', 'pixCidade', e.pixCidade, 'maxlength="15"')}</div>
          <h3 class="mt mb">Cupom</h3>
          <div class="grid2">${UI.select('Largura da bobina', 'cupomLargura', [['58', '58 mm'], ['80', '80 mm (Knup KP-IM609)']], e.cupomLargura)}${UI.field('Mensagem no rodapé', 'mensagemCupom', e.mensagemCupom, 'maxlength="120"')}</div>
          ${UI.select('Como imprimir', 'impressoraModo', [['rawbt', 'Direto pelo app RawBT (celular/tablet Android, rede ou USB)'], ['navegador', 'Pela janela de impressão (computador com a impressora instalada)']], e.impressoraModo || 'navegador')}
          <p class="xs muted">RawBT: imprime na hora, sem janela de confirmação. Veja o passo a passo enviado pelo suporte.</p>
          <div class="grid2"><label class="field"><span>Largura útil da impressão (mm) — só neste computador</span><input class="input" type="number" step="1" min="40" max="80" data-aj-util></label>
          <label class="field"><span>Afastar da borda esquerda (mm)</span><input class="input" type="number" step="0.5" min="0" max="10" data-aj-esq></label></div>
          <p class="xs muted">Se o cupom sair cortado à direita, diminua a largura útil (ex.: 70). Padrão: 72 mm para bobina de 80 mm.</p>
          <label class="field"><span>Teclado na tela (só neste computador)</span><select class="input" data-tk-modo>
            <option value="auto">Automático — números ao tocar com o dedo</option><option value="sempre">Sempre — monitor touch (números e letras)</option><option value="nunca">Desligado</option></select></label>
          <div class="row"><button class="btn btn-primary" type="submit">${UI.icon('check')}Salvar</button><button class="btn" type="button" data-test>${UI.icon('printer')}Testar impressão</button></div>
        </div></form>
        <div>
          <div class="card"><div class="card-h"><h3>${UI.icon('coffee')} Marca</h3></div><div class="card-b">
            <div class="row" style="align-items:center;gap:1rem">
              <div class="sb-brand" style="padding:0"><div class="logo" style="width:72px;height:72px;border-radius:16px">${e.logo ? `<img src="${e.logo}" alt="">` : UI.icon('coffee', 'lg')}</div></div>
              <div class="grow"><label class="field" style="margin:0"><span>Logotipo (PNG/JPG)</span><input type="file" accept="image/*" data-logo></label></div>
            </div>
            ${e.logo ? `<button class="btn btn-sm btn-ghost mt-s" data-rmlogo>Remover logotipo</button>` : ''}
            <label class="field mt"><span>Cor principal</span><div class="row"><input type="color" data-cor value="${U.esc(/^#[0-9a-f]{6}$/i.test(e.corPrimaria) ? e.corPrimaria : '#6b3f26')}" style="width:56px;height:42px;border:1px solid var(--line);border-radius:10px;padding:2px">
              ${['#6b3f26', '#9a3412', '#065f46', '#1e3a8a', '#7e22ce', '#be123c', '#1c1917'].map((c) => `<button type="button" class="btn btn-icon btn-sm" data-c="${c}" style="background:${c};border-color:${c}" aria-label="Cor ${c}"></button>`).join('')}</div></label>
          </div></div>
          <div class="card"><div class="card-h"><h3>${UI.icon('card')} Maquininha</h3></div><div class="card-b">
            <p class="small">Terminal atual: <b>${U.esc(PaymentService.getTerminal().nome)}</b></p>
            <p class="xs muted">A cobrança no cartão é confirmada manualmente. A camada de pagamento é isolada e permite integrar TEF/maquininha sem mudar o resto do sistema (veja o README).</p>
          </div></div>
        </div>
      </div>`;
    U.$('[data-f]', el).addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const d = UI.formValues(ev.target);
      if (!d.nome.trim()) return UI.toast('Informe o nome.', 'err');
      if (d.pixChave) { try { PaymentService.Pix.payload({ chave: d.pixChave, nome: d.pixNome || d.nome, cidade: d.pixCidade || d.cidade, valor: 1 }); } catch (x) { return UI.toast(x.message, 'err'); } }
      this.salvar(d, 'Dados da empresa salvos.');
    });
    const aju = U.$('[data-aj-util]', el), aje = U.$('[data-aj-esq]', el), aj0 = Printer.ajuste(Store.config.cupomLargura);
    aju.value = aj0.util; aje.value = aj0.esq;
    const salvaAj = () => { try { localStorage.setItem('pdv_impressora', JSON.stringify({ util: aju.value, esq: aje.value })); } catch (e) { /* sem storage */ } UI.toast('Ajuste da impressora salvo neste computador.'); };
    aju.addEventListener('change', salvaAj); aje.addEventListener('change', salvaAj);
    const tkm = U.$('[data-tk-modo]', el); tkm.value = Teclado.modo(); tkm.addEventListener('change', () => { Teclado.setModo(tkm.value); UI.toast('Teclado na tela: ' + tkm.options[tkm.selectedIndex].text.split(' —')[0] + '.'); });
    U.$('[data-test]', el).addEventListener('click', () => { const fm = U.$('[data-f]', el); Printer.cupom(Printer.header() + '<div class="c-center c-bold">TESTE DE IMPRESSÃO</div>' + Printer.row('Bobina', fm.cupomLargura.value + ' mm') + '<div class="c-sep"></div><div class="c-center">1234567890ABCDEFGHIJ</div>' + Printer.footer(), { modo: fm.impressoraModo.value, largura: fm.cupomLargura.value }); });
    U.$('[data-logo]', el).addEventListener('change', async (ev) => {
      const f = ev.target.files[0];
      if (!f) return;
      try {
        let url = await U.resizeImage(f, 320, 0.85, 'image/png');
        if (url.length > 45000) url = await U.resizeImage(f, 260, 0.8, 'image/jpeg');
        if (url.length > 45000) url = await U.resizeImage(f, 180, 0.7, 'image/jpeg');
        this.salvar({ logo: url }, 'Logotipo atualizado.');
      } catch (x) { UI.toast(x.message, 'err'); }
    });
    const rm = U.$('[data-rmlogo]', el);
    if (rm) rm.addEventListener('click', () => this.salvar({ logo: '' }, 'Logotipo removido.'));
    const cor = U.$('[data-cor]', el);
    cor.addEventListener('input', () => document.documentElement.style.setProperty('--brand', cor.value));
    cor.addEventListener('change', () => this.salvar({ corPrimaria: cor.value }, 'Cor atualizada.'));
    U.$$('[data-c]', el).forEach((b) => b.addEventListener('click', () => this.salvar({ corPrimaria: b.dataset.c }, 'Cor atualizada.')));
  },

  pagamentos(el) {
    const formas = Store.formas().map((f) => ({ ...f }));
    const draw = () => {
      el.innerHTML = `<div class="card"><div class="card-h"><h3>${UI.icon('card')} Formas de pagamento</h3><button class="btn btn-sm btn-soft" data-add>${UI.icon('plus', 'sm')}Nova forma</button></div>
        <div class="card-b flush"><div class="table-wrap"><table class="table">
          <thead><tr><th>Nome</th><th>Tipo</th><th class="r">Taxa %</th><th class="c">Ativa</th></tr></thead>
          <tbody>${formas.map((f, i) => `<tr>
            <td><input data-k="nome" data-i="${i}" value="${U.esc(f.nome)}" maxlength="30"></td>
            <td><select data-k="tipo" data-i="${i}">${Object.entries(window.APP_CONFIG.FORMA_TIPOS).map(([k, l]) => `<option value="${k}" ${f.tipo === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
            <td class="r" style="width:120px"><input data-k="taxa" data-i="${i}" type="number" step="0.01" min="0" value="${U.num(f.taxa)}" style="text-align:right"></td>
            <td class="c"><input type="checkbox" data-k="ativo" data-i="${i}" ${f.ativo !== false ? 'checked' : ''}></td></tr>`).join('')}</tbody></table></div></div>
        <div class="card-b"><p class="xs muted">“Fiado” é sempre disponível e controlado pela caderneta. A taxa é aplicada sobre o valor recebido e aparece na DRE. Formas desativadas continuam no histórico.</p>
          <button class="btn btn-primary" data-save>${UI.icon('check')}Salvar formas de pagamento</button></div></div>`;
      U.$$('[data-k]', el).forEach((i) => i.addEventListener('change', () => {
        const f = formas[+i.dataset.i];
        f[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.dataset.k === 'taxa' ? U.num(i.value) : i.value;
      }));
      U.$('[data-add]', el).addEventListener('click', () => { formas.push({ id: 'f' + Date.now().toString(36), nome: 'Nova forma', tipo: 'outro', taxa: 0, ativo: true }); draw(); });
      U.$('[data-save]', el).addEventListener('click', () => {
        if (formas.some((f) => !String(f.nome).trim())) return UI.toast('Toda forma precisa de nome.', 'err');
        this.salvar({ formas: JSON.stringify(formas) }, 'Formas de pagamento salvas.');
      });
    };
    draw();
  },

  regras(el) {
    const e = Store.config;
    el.innerHTML = `<form class="card" data-f style="max-width:760px"><div class="card-h"><h3>${UI.icon('shield')} Regras do fiado e segurança</h3></div><div class="card-b">
      <div class="grid2">
        ${UI.select('Vencimento das contas', 'vencimentoRegra', [['diaUtil', 'Dia útil do mês seguinte'], ['dias', 'Prazo em dias após a compra']], e.vencimentoRegra || 'diaUtil')}
        ${UI.field('Dia útil (ex.: 5 = 5º dia útil)', 'vencimentoDiaUtil', e.vencimentoDiaUtil || 5, 'type="number" min="1" max="20" step="1"', 'Seg a sex, sem feriados nacionais.')}
      </div>
      <div class="grid2">
        ${UI.field('Prazo em dias (se escolher prazo)', 'prazoPadrao', e.prazoPadrao, 'type="number" min="0" step="1"')}
        ${UI.field('Limite padrão de crédito (R$)', 'limitePadrao', e.limitePadrao, 'type="number" min="0" step="0.01"', 'Vazio = sem limite. O limite só avisa, não bloqueia.')}
      </div>
      ${UI.check('Após confirmar a venda, imprimir o comprovante automaticamente', 'autoImprimir', U.isTrue(e.autoImprimir ?? 'true'))}
      <div class="grid2">
        ${UI.field('Avisar quando o uso do limite passar de (%)', 'alertaLimitePct', e.alertaLimitePct, 'type="number" min="1" max="100" step="1"')}
        ${UI.field('Clientes sem movimento após (dias)', 'diasSemMovimento', e.diasSemMovimento, 'type="number" min="1" step="1"', 'Usado no relatório “sem movimentação”.')}
      </div>
      ${UI.check('Avisar antes de vender no fiado para quem tem conta vencida', 'bloquearVencidos', U.isTrue(e.bloquearVencidos))}
      <div class="grid2">
        ${UI.field('Alerta de pagamento duplicado (minutos)', 'janelaDuplicidadeMin', e.janelaDuplicidadeMin, 'type="number" min="0" step="1"', 'Pagamento igual do mesmo cliente nesse intervalo pede confirmação.')}
        ${UI.field('Encerrar sessão após inatividade (minutos)', 'sessaoMinutos', e.sessaoMinutos, 'type="number" min="5" max="360" step="1"')}
      </div>
      <button class="btn btn-primary" type="submit">${UI.icon('check')}Salvar regras</button>
    </div></form>`;
    U.$('[data-f]', el).addEventListener('submit', (ev) => {
      ev.preventDefault();
      const d = UI.formValues(ev.target);
      d.bloquearVencidos = String(!!d.bloquearVencidos);
      d.autoImprimir = String(!!d.autoImprimir);
      this.salvar(d, 'Regras salvas.');
    });
  },

  async whatsapp(el) {
    const e = Store.config;
    const modo = Pdv.waModo();
    el.innerHTML = `<div class="layout-2"><div>
      <form class="card" data-m><div class="card-h"><h3>${UI.icon('whatsapp')} Comprovante no WhatsApp</h3></div><div class="card-b">
        <p class="small text-2">Como o comprovante vai para o cliente depois de confirmar a venda:</p>
        ${UI.select('Modo de envio', 'waModo', [['api', 'Automático — envia sozinho (API oficial)'], ['manual', 'Normal — abre o WhatsApp pronto, você toca em enviar'], ['off', 'Não enviar']], modo)}
        <p class="xs muted">Em qualquer modo, o botão “WhatsApp” na ficha do cliente continua abrindo o WhatsApp normal para reenviar.</p>
        <label class="field"><span>Neste computador, abrir o WhatsApp no</span><select class="input" data-wad>
          <option value="app">Aplicativo do WhatsApp (direto)</option><option value="web">WhatsApp Web (navegador)</option></select></label>
        <button class="btn btn-primary" type="submit">${UI.icon('check')}Salvar modo</button>
      </div></form>
      <div class="card"><div class="card-h"><h3>${UI.icon('info')} Custos</h3></div><div class="card-b small">
        <p>O modo <b>Normal</b> é grátis.</p><p>O modo <b>Automático</b> usa a API oficial do WhatsApp: a Meta cobra por mensagem entregue, direto no cartão cadastrado na conta da Meta (cerca de R$ 0,035 por comprovante na tabela de 2026).</p>
        <p class="xs muted">Se o envio automático falhar (ex.: cartão recusado na Meta), a venda é gravada normalmente e aparece um aviso.</p>
      </div></div></div>
      <form class="card" data-api><div class="card-h"><h3>${UI.icon('key')} API oficial (modo automático)</h3><span data-st>${UI.badge('verificando…')}</span></div><div class="card-b">
        <p class="small text-2">Cole os códigos da sua conta Meta (veja o passo a passo em PDF).</p>
        ${UI.field('Token de acesso permanente', 'token', '', 'type="password" autocomplete="off" data-tk', 'Fica guardado só no servidor; não aparece de novo.')}
        ${UI.field('ID do número de telefone', 'phoneId', '', 'inputmode="numeric" autocomplete="off"')}
        ${UI.field('ID da conta do WhatsApp Business', 'wabaId', '', 'inputmode="numeric" autocomplete="off"')}
        <div class="row"><button class="btn btn-primary" type="submit">${UI.icon('check')}Salvar códigos</button>
        <button class="btn" type="button" data-mod>${UI.icon('plus')}Criar modelo de comprovante</button>
        <button class="btn" type="button" data-tst>${UI.icon('whatsapp')}Enviar teste</button></div>
      </div></form></div>`;
    U.$('[data-m]', el).addEventListener('submit', (ev) => { ev.preventDefault(); this.salvar({ waModo: UI.formValues(ev.target).waModo, autoWhatsapp: 'true' }, 'Modo de envio salvo.'); });
    const wad = U.$('[data-wad]', el); wad.value = U.waDestino();
    wad.addEventListener('change', () => { try { localStorage.setItem('pdv_wa_destino', wad.value); } catch (e) { /* sem storage */ } UI.toast('WhatsApp vai abrir no ' + (wad.value === 'app' ? 'aplicativo.' : 'WhatsApp Web.')); });
    const st = U.$('[data-st]', el), f = U.$('[data-api]', el);
    const nomes = { APPROVED: ['modelo aprovado', 'success'], PENDING: ['modelo em análise', 'warning'], REJECTED: ['modelo recusado', 'danger'], NAO_CRIADO: ['falta criar o modelo', 'warning'] };
    const carregar = async () => {
      try {
        const j = await Api.call('whatsappStatus', {}, { tries: 1 });
        f.phoneId.value = j.phoneId || ''; f.wabaId.value = j.wabaId || '';
        f.token.placeholder = j.tokenFim ? `salvo (termina em …${j.tokenFim}) — cole só para trocar` : 'cole o token aqui';
        const n = j.erro ? [j.erro, 'danger'] : !j.tokenFim ? ['não configurado', ''] : (nomes[j.modelo] || [String(j.modelo || 'sem dados').toLowerCase(), '']);
        st.innerHTML = UI.badge(n[0], n[1]);
      } catch (x) { st.innerHTML = UI.badge('sem conexão'); }
    };
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const d = UI.formValues(ev.target);
      if (await Ops.run('salvarWhatsApp', { token: d.token, phoneId: d.phoneId, wabaId: d.wabaId }, { ok: 'Códigos salvos.' })) { f.token.value = ''; carregar(); }
    });
    U.$('[data-mod]', el).addEventListener('click', async () => {
      if (await Ops.run('criarModeloWa', {}, { ok: 'Modelo enviado para aprovação da Meta (costuma levar de minutos a algumas horas).' })) carregar();
    });
    U.$('[data-tst]', el).addEventListener('click', async () => {
      const r = await UI.modal({ title: 'Enviar teste', icon: 'whatsapp', body: UI.field('Celular com DDD', 'fone', e.telefone || '', 'type="tel" inputmode="tel"'),
        actions: [{ label: 'Cancelar', value: null }, { label: 'Enviar', value: 'ok', cls: 'btn-primary' }] });
      if (r) await Ops.run('whatsappTeste', { telefone: r.data.fone }, { ok: 'Teste enviado. Confira o WhatsApp.' });
    });
    carregar();
  },

  usuarios(el) {
    const me = Auth.user() || {};
    const lista = Store.data.Usuarios.slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
    const meu = lista.find((u) => u.email === me.email) || {};
    el.innerHTML = `<div class="layout-2"><div class="card"><div class="card-h"><h3>${UI.icon('users')} Usuários</h3><button class="btn btn-sm btn-primary" data-novo>${UI.icon('userPlus', 'sm')}Adicionar</button></div>
      <div class="card-b flush">${lista.map((u) => `<div class="list-item" data-u="${U.esc(u.email)}">${UI.avatar(u.nome || u.email)}
        <div class="li-main"><div class="li-title">${U.esc(u.nome || u.email)} ${U.isTrue(u.ativo) ? '' : UI.badge('inativo', 'danger')} ${u.email === Store.info.owner ? UI.badge('dono') : ''}</div>
        <div class="li-sub">usuário: ${U.esc(u.email)} · último acesso ${u.ultimoAcesso ? U.fmtDateTime(u.ultimoAcesso) : 'nunca'}</div></div>${UI.icon('chevron')}</div>`).join('')}</div></div>
      <div><div class="card"><div class="card-h"><h3>${UI.icon('shield')} Acesso</h3></div><div class="card-b small">
        <p>Todos os usuários são <b>administradores</b> e têm acesso completo.</p>
        <p class="muted xs">Cada pessoa tem usuário e senha próprios. Não compartilhe acessos: o histórico registra quem fez cada operação. O usuário <b>suporte</b> é do responsável técnico.</p>
      </div></div></div></div>`;
    U.$('[data-novo]', el).addEventListener('click', () => this.editarUsuario(null));
    U.$$('[data-u]', el).forEach((x) => x.addEventListener('click', () => this.editarUsuario(Store.data.Usuarios.find((u) => u.email === x.dataset.u))));
  },

  async editarUsuario(u) {
    const novo = !u;
    const r = await UI.modal({
      title: novo ? 'Adicionar usuário' : 'Editar usuário', icon: 'user',
      body: `${UI.field('Nome', 'nome', u ? u.nome : '', 'maxlength="60"')}
        ${UI.field('Usuário (login)', 'email', u ? u.email : '', `${novo ? '' : 'readonly'} autocapitalize="none" autocomplete="off" spellcheck="false" maxlength="30"`, 'Letras, números, ponto ou hífen. Ex.: ana, joao.silva')}
        ${novo ? UI.field('Senha inicial (opcional)', 'senha', '', 'type="text" autocomplete="off" maxlength="40"', 'Vazio = o sistema gera uma. A pessoa troca no primeiro acesso.') : ''}
        ${UI.check('Acesso ativo', 'ativo', u ? U.isTrue(u.ativo) : true)}`,
      actions: [...(!novo ? [{ label: 'Redefinir senha', value: 'reset', cls: 'btn-ghost', icon: 'key', keepOpen: true }] : []), { label: 'Cancelar', value: null }, { label: 'Salvar', value: 'ok', cls: 'btn-primary' }],
      onAction: async (v, el, { close }) => {
        if (v !== 'reset') return;
        if (!(await UI.confirm(`Gerar nova senha temporária para "${u.email}"? A senha atual deixa de funcionar.`, 'Gerar senha'))) return;
        close(null);
        const j = await Ops.run('redefinirSenha', { email: u.email });
        if (j) this.mostrarSenha(u.email, j.senhaTemporaria);
      },
      validate(el) {
        const l = el.querySelector('[name=email]').value.trim().toLowerCase();
        if (!/^[a-z0-9._-]{3,30}$/.test(l)) return 'Usuário: 3 a 30 caracteres, sem espaços nem acentos.';
        const s = el.querySelector('[name=senha]');
        return s && s.value && s.value.length < 6 ? 'A senha deve ter pelo menos 6 caracteres.' : '';
      }
    });
    if (!r) return;
    const j = await Ops.run('salvarUsuario', { usuario: { email: r.data.email.trim().toLowerCase(), nome: r.data.nome, perfil: 'admin', ativo: r.data.ativo, senha: r.data.senha || '' } }, { ok: 'Usuário salvo.' });
    if (!j) return;
    if (j.senhaTemporaria) await this.mostrarSenha(r.data.email.trim().toLowerCase(), j.senhaTemporaria);
    this.render(this.view);
  },

  async mostrarSenha(usuario, senha) {
    const link = location.origin + location.pathname;
    await UI.modal({
      title: 'Acesso criado', icon: 'key',
      body: `<p>Passe estes dados para a pessoa. A senha é temporária e será trocada no primeiro acesso.</p>
        <div class="stat-row"><div class="stat"><span>Usuário</span><b class="mono">${U.esc(usuario)}</b></div><div class="stat"><span>Senha temporária</span><b class="mono">${U.esc(senha)}</b></div></div>
        <p class="small muted mt">Endereço: ${U.esc(link)}</p>`,
      actions: [{ label: 'Copiar', value: 'c', icon: 'copy', keepOpen: true }, { label: 'Pronto', value: null, cls: 'btn-primary' }],
      onAction: () => U.copy(`Acesso ao sistema ${Store.config.fantasia || Store.config.nome || ''}\nEndereço: ${link}\nUsuário: ${usuario}\nSenha temporária: ${senha}`)
    });
  },

  async definirPin() {
    const r = await UI.modal({
      title: 'Definir PIN de autorização', icon: 'key',
      body: `<p class="text-2">Use de 4 a 8 números. Não use datas ou sequências óbvias. O PIN fica guardado de forma criptografada.</p>
        <label class="field"><span>Novo PIN</span><input name="pin" type="password" inputmode="numeric" maxlength="8" class="pin-input" autocomplete="new-password"></label>
        <label class="field"><span>Repita o PIN</span><input name="pin2" type="password" inputmode="numeric" maxlength="8" class="pin-input" autocomplete="new-password"></label>`,
      actions: [{ label: 'Cancelar', value: null }, { label: 'Salvar PIN', value: 'ok', cls: 'btn-primary' }],
      validate(el) {
        const a = el.querySelector('[name=pin]').value; const b = el.querySelector('[name=pin2]').value;
        if (!/^\d{4,8}$/.test(a)) return 'O PIN deve ter de 4 a 8 números.';
        if (/^(\d)\1+$/.test(a) || '0123456789'.includes(a) || '9876543210'.includes(a)) return 'Escolha um PIN menos óbvio.';
        return a === b ? '' : 'Os PINs não conferem.';
      }
    });
    if (!r) return;
    const j = await Ops.run('definirPin', { pin: r.data.pin }, { ok: 'PIN definido.' });
    if (j) { Auth.setUser({ temPin: true }); this.render(this.view); }
  },

  backup(el) {
    const e = Store.config;
    const okTeste = String(e.resultadoTesteRestauracao || '').startsWith('OK');
    el.innerHTML = `<div class="layout-2"><div>
      <div class="card"><div class="card-h"><h3>${UI.icon('database')} Backup</h3></div><div class="card-b">
        <div class="stat-row" style="margin-top:0">
          <div class="stat"><span>Último backup</span><b>${e.ultimoBackup ? U.fmtDateTime(e.ultimoBackup) : 'nunca'}</b></div>
          <div class="stat"><span>Último teste de restauração</span><b>${e.ultimoTesteRestauracao ? U.fmtDateTime(e.ultimoTesteRestauracao) : 'nunca'}</b></div>
        </div>
        ${e.resultadoTesteRestauracao ? `<div class="alert ${okTeste ? 'alert-success' : 'alert-danger'} mt">${UI.icon(okTeste ? 'check' : 'alert')}<span class="small">${U.esc(e.resultadoTesteRestauracao)}</span></div>` : ''}
        <p class="small text-2 mt">Cópia automática todos os dias às 3h em uma pasta separada do Drive do dono (mantém as 30 mais recentes) e teste de restauração automático todo domingo.</p>
        <div class="row"><button class="btn btn-primary" data-bk>${UI.icon('database')}Fazer backup agora</button><button class="btn" data-ts>${UI.icon('check')}Testar restauração</button><button class="btn btn-ghost" data-ls>${UI.icon('history')}Backups e restauração</button></div>
      </div></div>
      <div class="card"><div class="card-h"><h3>${UI.icon('download')} Exportação completa</h3></div><div class="card-b">
        <p class="small text-2">Baixe todos os dados (clientes, saldos, vendas, itens, pagamentos, produtos, despesas) em Excel. Os dados são do estabelecimento e podem ser levados a qualquer momento.</p>
        <button class="btn btn-soft" data-exp>${UI.icon('download')}Exportar tudo (Excel)</button>
      </div></div></div>
      <div><div class="card"><div class="card-h"><h3>${UI.icon('shield')} Segurança e LGPD</h3></div><div class="card-b small">
        <ul style="padding-left:1.1rem;margin:0" class="stack">
          <li>Dados na planilha do dono; funcionários não acessam a planilha, só o sistema.</li>
          <li>Usuário e senha individuais (senha com hash e sal, bloqueio após 5 tentativas erradas, troca obrigatória da senha temporária), sessão encerrada após ${U.esc(e.sessaoMinutos)} min sem uso, conexão HTTPS.</li>
          <li>Nenhuma movimentação é apagada: cancelamento/estorno com motivo, responsável e horário.</li>
          <li>CPF é opcional. Cliente com saldo zerado pode ser <b>anonimizado</b> (remove dados pessoais e mantém o histórico financeiro).</li>
          <li>Acessos, alterações e exceções ficam na Auditoria.</li>
        </ul></div></div></div></div>`;
    U.$('[data-bk]', el).addEventListener('click', async () => { const j = await Ops.run('backupAgora', {}, { loading: 'Copiando planilha…', ok: 'Backup criado.' }); if (j) this.render(this.view); });
    U.$('[data-ts]', el).addEventListener('click', async () => {
      const j = await Ops.run('testarRestauracao', {}, { loading: 'Restaurando em cópia de teste…' });
      if (j) { UI.toast(j.teste.ok ? 'Teste de restauração OK.' : 'Teste de restauração falhou.', j.teste.ok ? 'ok' : 'err'); this.render(this.view); }
    });
    U.$('[data-ls]', el).addEventListener('click', () => this.backups());
    U.$('[data-exp]', el).addEventListener('click', () => Relatorios.exportarTudo());
  },

  async backups() {
    const j = await Ops.run('listarBackups', {}, { loading: 'Listando backups…' });
    if (!j) return;
    const r = await UI.modal({
      title: 'Backups', icon: 'database', size: 'wide',
      body: `<div class="alert alert-warning">${UI.icon('alert')}<span>Restaurar substitui os dados atuais pelos do backup (a Auditoria é preservada). Antes, o sistema faz automaticamente um backup de segurança do estado atual.</span></div>
        ${j.backups.length ? `<div class="select-list">${j.backups.map((b) => `<div class="list-item"><div class="tl-ico credit">${UI.icon('database', 'sm')}</div>
          <div class="li-main"><div class="li-title">${U.esc(b.nome)}</div><div class="li-sub">${U.fmtDateTime(b.criado)}</div></div>
          <a class="btn btn-sm btn-ghost" href="${U.esc(b.url)}" target="_blank" rel="noopener">Abrir</a><button class="btn btn-sm btn-danger" data-rs="${U.esc(b.id)}">Restaurar</button></div>`).join('')}</div>` : UI.empty('database', 'Nenhum backup ainda')}`,
      actions: [{ label: 'Fechar', value: null }],
      onOpen: (el, { close }) => {
        U.$$('[data-rs]', el).forEach((b) => b.addEventListener('click', async () => {
          close(null);
          const c = await UI.modal({
            title: 'Restaurar backup', icon: 'alert',
            body: `<p>Esta ação substitui clientes, produtos, vendas e pagamentos pelos dados do backup. Movimentos feitos depois dele ficarão só no backup de segurança.</p>
              ${UI.textarea('Motivo', 'motivo', '', 'rows="2"')}
              ${UI.field('Digite RESTAURAR para confirmar', 'conf', '', 'autocomplete="off"')}`,
            actions: [{ label: 'Cancelar', value: null }, { label: 'Restaurar', value: 'ok', cls: 'btn-danger' }],
            validate(m) {
              if (m.querySelector('[name=conf]').value.trim() !== 'RESTAURAR') return 'Digite RESTAURAR em maiúsculas.';
              return m.querySelector('[name=motivo]').value.trim().length < 5 ? 'Informe o motivo.' : '';
            }
          });
          if (!c) return;
          const x = await Ops.run('restaurarBackup', { id: b.dataset.rs, confirmacao: 'RESTAURAR', motivo: c.data.motivo }, { loading: 'Restaurando…', ok: 'Backup restaurado.' });
          if (x) App.go();
        }));
      }
    });
    return r;
  },

  async auditoria(el) {
    const de = U.addDays(U.today(), -7);
    el.innerHTML = `<div class="card"><div class="card-h"><h3>${UI.icon('history')} Auditoria</h3>
      <div class="row"><input type="date" data-de value="${de}" style="width:auto"><input type="date" data-ate value="${U.today()}" style="width:auto">
      <select data-us style="width:auto"><option value="">Todos os usuários</option>${Store.data.Usuarios.map((u) => `<option value="${U.esc(u.email)}">${U.esc(u.nome || u.email)}</option>`).join('')}</select>
      <button class="btn btn-sm btn-primary" data-go>Filtrar</button><button class="btn btn-sm" data-x>${UI.icon('download', 'sm')}Excel</button></div></div>
      <div class="card-b flush" data-r>${UI.empty('history', 'Escolha o período e clique em Filtrar')}</div></div>`;
    let rows = [];
    const load = async () => {
      const j = await Ops.run('auditoria', { de: U.$('[data-de]', el).value, ate: U.$('[data-ate]', el).value, usuario: U.$('[data-us]', el).value }, { loading: 'Carregando auditoria…' });
      if (!j) return;
      rows = j.rows;
      U.$('[data-r]', el).innerHTML = rows.length ? `<div class="table-wrap"><table class="table compact"><thead><tr><th>Data/hora</th><th>Usuário</th><th>Ação</th><th>Registro</th><th>Motivo</th><th>Autorizado por</th><th></th></tr></thead>
        <tbody>${rows.map((r, i) => `<tr><td class="nowrap">${U.fmtDateTime(r.data)}</td><td>${U.esc(Store.usuarioNome(r.usuario))}</td><td>${UI.badge(String(r.acao).replace(/_/g, ' ').toLowerCase(), /CANCEL|ESTORN|NEGAD|RESTAUR|BLOQUE/.test(r.acao) ? 'danger' : /LOGIN/.test(r.acao) ? '' : 'brand')}</td>
        <td class="small">${U.esc(r.entidade)} ${U.esc(U.shortId(r.entidadeId))}</td><td class="small wrap">${U.esc(r.motivo)}</td><td class="small">${U.esc(Store.usuarioNome(r.autorizadoPor) || '')}</td>
        <td>${r.antes || r.depois ? `<button class="btn btn-sm btn-ghost" data-det="${i}">Detalhes</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : UI.empty('history', 'Nada no período');
      U.$$('[data-det]', el).forEach((b) => b.addEventListener('click', () => {
        const r = rows[+b.dataset.det];
        const fmt = (s) => { try { return JSON.stringify(JSON.parse(s), null, 2); } catch (e) { return s; } };
        UI.modal({ title: 'Detalhes da alteração', icon: 'history', size: 'wide', body: `<div class="grid2"><div><p class="b">Antes</p><pre class="mono small" style="white-space:pre-wrap;background:var(--surface-2);padding:.7rem;border-radius:10px">${U.esc(fmt(r.antes) || '—')}</pre></div><div><p class="b">Depois</p><pre class="mono small" style="white-space:pre-wrap;background:var(--surface-2);padding:.7rem;border-radius:10px">${U.esc(fmt(r.depois) || '—')}</pre></div></div>` });
      }));
    };
    U.$('[data-go]', el).addEventListener('click', load);
    U.$('[data-x]', el).addEventListener('click', () => {
      if (!rows.length) return UI.toast('Filtre primeiro.', 'err');
      Relatorios.xlsx('auditoria', { Auditoria: [['Data', 'Usuário', 'Ação', 'Entidade', 'ID', 'Motivo', 'Autorizado por', 'Antes', 'Depois']].concat(rows.map((r) => [r.data, r.usuario, r.acao, r.entidade, r.entidadeId, r.motivo, r.autorizadoPor, r.antes, r.depois])) });
    });
    load();
  }
};

/* ------------------------------ Inicialização ------------------------------ */
/* ===== Teclado na tela (monitor touch) =====
   Modo por computador (Configurações › Empresa): 'auto' = abre ao tocar com o dedo;
   'sempre' = abre ao tocar/clicar em qualquer campo (para telas touch que o Windows trata como mouse);
   'nunca' = desligado. O teclado físico continua funcionando junto. */
const Teclado = {
  el: null, input: null, novo: true, maius: false, tipo: 'num',
  modo() {
    let m = null; try { m = localStorage.getItem('pdv_teclado'); } catch (e) { /* sem storage */ }
    if (m) return m;
        // computador (não celular/tablet): liga sozinho — monitores touch muitas vezes se apresentam como mouse
    return /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 'auto' : 'sempre';
  },
  setModo(m) { try { localStorage.setItem('pdv_teclado', m); } catch (e) { /* sem storage */ } },
  SEL_NUM: 'input[type=number], input[inputmode=decimal], input[inputmode=numeric], input[data-im=decimal], input[data-im=numeric], input[type=tel]',
  SEL_TXT: 'input[type=text], input[type=search], input[type=email], input[type=password], input:not([type]), textarea',
  init() {
    document.addEventListener('pointerdown', (e) => {
      const t = e.target;
      if (this.el && this.el.contains(t)) return;
      const m = this.modo();
      const toque = e.pointerType === 'touch' || e.pointerType === 'pen';
      const campo = t && t.matches && !t.readOnly && !t.disabled && (t.matches(this.SEL_NUM) ? 'num' : t.matches(this.SEL_TXT) ? 'txt' : '');
      if (campo && m !== 'nunca' && (m === 'sempre' || (toque && campo === 'num'))) { // no celular, texto usa o teclado do próprio aparelho
        if (toque) e.preventDefault(); // evita o teclado do Windows por cima
        // a tela se reorganiza quando o teclado abre: o "clique" que vem logo depois cairia em outro
        // elemento (ex.: um cliente da lista) — então ignoramos esse clique.
        const engole = (ev) => { if (ev.target !== t) { ev.preventDefault(); ev.stopPropagation(); } document.removeEventListener('click', engole, true); };
        document.addEventListener('click', engole, true);
        setTimeout(() => document.removeEventListener('click', engole, true), 700);
        this.abrir(t, campo);
        if (!toque) setTimeout(() => t.focus(), 0);
      } else if (this.input) {
        // fecha só depois do clique, para a tela não se mexer embaixo do dedo
        let feito = false; const alvo = this.input;
        const fim = () => { if (feito) return; feito = true; document.removeEventListener('click', aoClicar, true); setTimeout(() => { if (this.input === alvo) this.fechar(); }, 0); };
        const aoClicar = () => fim();
        document.addEventListener('click', aoClicar, true);
        setTimeout(fim, 600);
      }
    }, true);
  },
  montar() {
    this.el = document.createElement('div');
    this.el.className = 'teclado';
    this.el.addEventListener('pointerdown', (e) => { e.preventDefault(); const b = e.target.closest('[data-k]'); if (b) this.tecla(b.dataset.k); });
    document.body.appendChild(this.el);
  },
  /** Campo de valor em dinheiro/quantidade (vírgula, 2 casas). CPF, telefone etc. são só dígitos em sequência. */
  ehValor(i) { const im = i.getAttribute('data-im') ?? i.getAttribute('inputmode') ?? ''; return i.type === 'number' || im === 'decimal'; },
  desenhar() {
    const b = (k, cls = '', txt = k) => `<button type="button" data-k="${U.esc(k)}" class="${cls}">${txt}</button>`;
    const top = `<div class="tk-top"><span data-tk-label></span><b data-tk-val></b></div>`;
    if (this.tipo === 'num') {
      const tel = this.input.type === 'tel', valor = this.ehValor(this.input);
      this.el.className = 'teclado tk-num' + (this.el.classList.contains('on') ? ' on' : '');
      this.el.innerHTML = top + `<div class="tk-grid">${['7', '8', '9', '4', '5', '6', '1', '2', '3'].map((k) => b(k)).join('')}${tel ? b('(', '', '( )') : valor ? b(',') : b('-')}${b('0')}${b('⌫')}${b('LIMPAR', 'tk-sec', 'Limpar')}${b('OK', 'tk-ok', 'OK')}</div>`;
    } else {
      const M = (k) => (this.maius ? k.toUpperCase() : k);
      const linhas = ['1234567890', 'qwertyuiop', 'asdfghjklç', 'zxcvbnm'];
      this.el.className = 'teclado tk-txt' + (this.el.classList.contains('on') ? ' on' : '');
      this.el.innerHTML = top + `<div class="tk-rows">
        ${linhas.map((l, i) => `<div class="tk-row">${i === 3 ? b('⇧', 'tk-sec' + (this.maius ? ' tk-on' : ''), '⇧') : ''}${[...l].map((k) => b(M(k))).join('')}${i === 3 ? b('⌫', 'tk-sec') : ''}</div>`).join('')}
        <div class="tk-row tk-ac">${[...'ãáâàéêíóõôú'].map((k) => b(M(k))).join('')}</div>
        <div class="tk-row">${b('@')}${b('.')}${b('-')}${b(' ', 'tk-space', 'espaço')}${b('LIMPAR', 'tk-sec', 'Limpar')}${b('OK', 'tk-ok', 'OK')}</div></div>`;
    }
    const lab = this.input.closest('label, .field');
    this.el.querySelector('[data-tk-label]').textContent = lab && lab.querySelector('span') ? lab.querySelector('span').textContent : (this.input.placeholder || '');
    this.mostrar();
  },
  abrir(inp, tipo) {
    if (!this.el) this.montar();
    if (this.input && this.input !== inp) this.input.classList.remove('tk-alvo');
    this.input = inp; this.tipo = tipo; this.novo = tipo === 'num' && this.ehValor(inp); this.buf = String(inp.value || '').replace('.', ','); this.maius = tipo === 'txt' && !inp.value && inp.type === 'text' && !/usu|user|login|email/i.test(inp.name || inp.id || '');
    inp.classList.add('tk-alvo');
    this.desenhar();
    // não deixa o teclado do Windows abrir por cima do nosso
    if (!inp.hasAttribute('data-im')) { inp.setAttribute('data-im', inp.getAttribute('inputmode') || ''); inp.setAttribute('inputmode', 'none'); }
    this.el.classList.add('on');
    document.body.classList.add('tk-open');
    document.documentElement.style.setProperty('--tk-h', this.el.offsetHeight + 'px');
    setTimeout(() => inp.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 50);
  },
  mostrar() {
    const v = this.input.value;
    this.el.querySelector('[data-tk-val]').textContent = this.tipo === 'num' && this.ehValor(this.input) ? (this.buf || '0') : this.input.type === 'password' ? '•'.repeat(v.length) || ' ' : (v || ' ');
  },
  tecla(k) {
    const i = this.input;
    if (!i) return;
    if (k === 'OK') return this.fechar();
    let v = String(i.value || '');
    if (this.tipo === 'num' && this.ehValor(i)) {
      let buf = this.buf; // guardado à parte: campo numérico não aceita "20," no meio da digitação
      if (k === 'LIMPAR') buf = '';
      else if (k === '⌫') buf = this.novo ? '' : buf.slice(0, -1);
      else {
        if (this.novo) buf = '';
        if (k === ',') { if (buf.includes(',') || i.getAttribute('inputmode') === 'numeric') return; if (!buf) buf = '0'; }
        else if (/,\d\d$/.test(buf)) return;
        if (buf.replace(',', '').length >= 9) return;
        buf += k;
      }
      this.buf = buf;
      v = buf.replace(',', '.').replace(/\.$/, '');
    } else {
      if (k === '⇧') { this.maius = !this.maius; return this.desenhar(); }
      if (k === 'LIMPAR') v = '';
      else if (k === '⌫') v = v.slice(0, -1);
      else if (k === '(') v += v.includes('(') && !v.includes(')') ? ') ' : '(';
      else { const max = i.maxLength > 0 ? i.maxLength : 999; if (v.length >= max) return; v += k; if (this.maius && /\p{L}/u.test(k)) { this.maius = false; this.desenhar(); } }
    }
    this.novo = false;
    i.value = v;
    i.dispatchEvent(new Event('input', { bubbles: true }));
    this.mostrar();
  },
  fechar() {
    if (!this.input) return;
    const i = this.input; this.input = null;
    i.classList.remove('tk-alvo');
    if (i.hasAttribute('data-im')) { const im = i.getAttribute('data-im'); if (im) i.setAttribute('inputmode', im); else i.removeAttribute('inputmode'); i.removeAttribute('data-im'); }
    i.dispatchEvent(new Event('change', { bubbles: true }));
    this.el.classList.remove('on');
    document.body.classList.remove('tk-open');
  }
};

function boot() {
  Teclado.init();
  /* bibliotecas externas carregam em segundo plano (não travam a abertura) */
  const qr = document.createElement('script');
  qr.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
  qr.async = true;
  document.head.appendChild(qr);
  UI.hydrateIcons();
  U.$('#app-version').textContent = 'v' + window.APP_CONFIG.VERSION;

  Api.on('sessionLost', (msg) => App.lock(msg));
  Api.on('outbox', () => App.updateStatus());
  Api.on('net', () => App.updateStatus());
  Api.on('outboxDone', (op, j, err) => {
    if (err) {
      if (op.rb) Object.entries(op.rb).forEach(([t, ids]) => Store.remove(t, ids));
      UI.toast(`${op.descricao}: NÃO foi gravado — ${err.message}. Veja em Pendências.`, 'err');
      Api.call('bootstrap', {}, { tries: 1 }).then(() => App.refresh()).catch(() => {});
    } else if (op.rb) Object.entries(op.rb).forEach(([t, ids]) => Store.remove(t, ids)); // remove cópias locais que o servidor substituiu
    if (j && j.wa && !j.wa.ok) UI.toast(`Comprovante NÃO foi enviado no WhatsApp: ${j.wa.erro}. Use o botão WhatsApp na ficha do cliente.`, 'err');
    else UI.toast(`${op.descricao}: gravado no servidor.`);
    App.updateStatus();
    if (err || !op.rb) App.refresh();
  });

  U.$('#backend-save').addEventListener('click', () => {
    const u = U.$('#backend-url').value.trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(u)) { App.showLogin('URL inválida. Ela começa com https://script.google.com/macros/s/ e termina com /exec.'); return; }
    Auth.setBackend(u);
    App.showLogin();
  });
  U.$('#backend-change').addEventListener('click', (e) => { e.preventDefault(); Auth.clearBackend(); App.showLogin(); });
  U.$('#btn-logout').addEventListener('click', () => App.logout());
  U.$('#btn-senha').addEventListener('click', () => App.trocarSenha(false));
  U.$('#login-form').addEventListener('submit', (e) => { e.preventDefault(); App.entrar(U.$('#lg-user').value, U.$('#lg-pass').value); });
  Api.on('trocarSenha', () => { UI.loading(false); App.trocarSenha(true); });
  U.$('#btn-menu').addEventListener('click', () => App.toggleMenu(true));
  U.$('#sb-overlay').addEventListener('click', () => App.toggleMenu(false));
  U.$('#status-pill').addEventListener('click', () => App.pendencias());
  U.$('#btn-sync').addEventListener('click', async () => {
    UI.loading('Atualizando…');
    try { await Api.call('bootstrap', {}, { tries: 2 }); await Api.flush(); App.applyBrand(); App.go(); UI.toast('Dados atualizados.'); }
    catch (e) { if (e.codigo !== 'SESSAO') UI.toast(e.message, 'err'); }
    finally { UI.loading(false); App.updateStatus(); }
  });
  window.addEventListener('hashchange', () => { if (!U.$('#app').hidden) App.go(); });
  window.addEventListener('afterprint', () => { U.$('#print-area').innerHTML = ''; });
  Store.on(U.debounce(() => { if (!U.$('#app').hidden) App.renderNav(); }, 100));

  Api.warm();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    const tinha = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (tinha) UI.toast('Sistema atualizado. Feche e abra de novo para usar a versão nova.'); });
  }
  if (Auth.restore() && Auth.backendUrl() && Store.loadCache()) {
    App.start();
    Api.call('bootstrap', {}, { tries: 2 })
      .then((j) => { Auth.setUser(j.user); App.applyBrand(); App.refresh(); })
      .catch((e) => { if (e.codigo === 'REDE') UI.toast('Sem conexão: mostrando os últimos dados salvos no aparelho.', 'warn'); });
  } else if (Auth.restore() && Auth.backendUrl()) {
    UI.loading('Carregando…');
    Api.call('bootstrap', {}, { tries: 2 })
      .then((j) => { Auth.setUser(j.user); App.start(); })
      .catch((e) => (e.codigo === 'TROCAR_SENHA' ? null : App.showLogin(e.codigo === 'SESSAO' ? e.message : (e.codigo === 'REDE' ? 'Sem conexão com o servidor. Verifique a internet.' : e.message))))
      .finally(() => UI.loading(false));
  } else {
    App.showLogin();
  }
}
document.addEventListener('DOMContentLoaded', boot);
