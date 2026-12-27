const CACHE = 'dongchen-pwa-v0.5.2';
const scope = self.registration.scope;
async function clear(all) {
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => all || (k.startsWith('dongchen-pwa-') && k !== CACHE)).map(k => caches.delete(k)));
}
self.addEventListener('install', e => e.waitUntil(self.skipWaiting()));
self.addEventListener('activate', e => e.waitUntil(clear(false).then(() => self.clients.claim())));
self.addEventListener('message', e => {
  const type = e.data?.type ?? e.data;
  if (type === 'SKIP_WAITING') e.waitUntil(self.skipWaiting());
  if (type === 'CLEAR_CACHE') e.waitUntil(clear(true));
});
self.addEventListener('fetch', e => {
  const r = e.request;
  const url = new URL(r.url);
  if (r.method !== 'GET' || !r.url.startsWith(scope) || /\/(api|ws|updates)\//.test(url.pathname)) return;
  const html = r.mode === 'navigate' || url.pathname.endsWith('.html');
  if (!html && !r.url.startsWith(scope + 'assets/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = html ? scope + 'index.html' : r;
    if (!html) {
      const hit = await cache.match(key);
      if (hit) return hit;
    }
    try {
      const res = await fetch(r, html ? {cache:'no-store'} : {});
      if (res.ok) await cache.put(key, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      const fallback = await cache.match(key);
      if (fallback) return fallback;
      throw err;
    }
  })());
});
