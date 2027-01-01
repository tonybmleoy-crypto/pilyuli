const V = 'pilyuli-1';
const FILES = ['./', 'styles.css', 'app.js', 'schedule.js', 'words.js', 'config.js', 'widget.js', 'manifest.webmanifest', 'fonts/sofia-cyr.woff', 'fonts/sofia-lat.woff', 'icons/icon-180.png', 'icons/icon-192.png',
  ...['buddy', 'lucik', 'lucik-mask', 'lucik-sleep', 'star', 'form-capsule', 'form-tablet', 'form-gel', 'form-drops'].map(n => `img/${n}.webp`)];
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('pilyuli-') && x !== V).map(x => caches.delete(x)))).then(() => clients.claim())));
// Network first, so a new version shows up at once; the cache covers offline.
addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  if (/\.(webp|png|woff)$/.test(u.pathname)) return e.respondWith(caches.match(key).then(r => r || fetch(e.request)));
  e.respondWith((async () => {
    const c = await caches.open(V);
    try { const r = await fetch(e.request, { signal: AbortSignal.timeout(4000) }); if (r.ok) await c.put(key, r.clone()); return r; }
    catch { return await c.match(key) || Response.error(); }
  })());
});
addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch {}
  e.waitUntil(registration.showNotification(d.title || 'Пилюли', { body: d.body || 'Загляните в расписание', icon: 'icons/icon-192.png', tag: d.tag, renotify: !!d.tag, data: { url: d.url || './' } }));
});
addEventListener('notificationclick', e => {
  e.notification.close(); const url = new URL(e.notification.data?.url || './', registration.scope);
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async l => {
    if (!l.length) return clients.openWindow(url.href);
    await l[0].focus(); l[0].postMessage({ tab: url.searchParams.get('tab') || 'meds' });
  }));
});
