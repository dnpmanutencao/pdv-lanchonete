/* Service worker: busca sempre a versão mais nova; sem internet usa a cópia guardada. */
const CACHE = 'pdv-2.6.2';
const ARQ = ['./', 'index.html', 'styles.css', 'js/config.js', 'js/googleApi.js', 'js/paymentService.js', 'js/caderneta.js', 'js/pdv.js', 'js/relatorios.js', 'js/app.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQ)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('pdv-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // servidor e bibliotecas: sempre pela rede
  e.respondWith(caches.open(CACHE).then(async (c) => {
    // rede primeiro (atualização na hora); sem internet ou lento (>2,5 s), usa a cópia guardada
    const hit = await c.match(e.request, { ignoreSearch: true });
    const rede = fetch(e.request, { cache: 'no-cache' }).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (!hit) return rede;
    return Promise.race([rede.catch(() => hit), new Promise((ok) => setTimeout(() => ok(hit), 2500))]);
  }));
});
