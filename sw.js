const V = 'pilyuli-d2c4af0'; // deploy.sh puts the commit id here, so every release gets its own complete cache
const FILES = ['./', 'styles.css', 'app.js', 'schedule.js', 'words.js', 'config.js', 'widget.js', 'manifest.webmanifest', 'fonts/sofia-cyr.woff', 'fonts/sofia-lat.woff', 'icons/icon-180.png', 'icons/icon-192.png',
  ...['buddy', 'lucik', 'lucik-mask', 'lucik-sleep', 'star', 'form-capsule', 'form-tablet', 'form-gel', 'form-drops', 'form-powder'].map(n => `img/${n}.webp`)];
// The CDN keeps every file for up to 10 minutes on its own, so a release could mix new code with an old page. The version in the query asks for this exact release.
const load = async (c, f) => { const r = await fetch(`${f}?v=${V}`, { cache: 'reload' }); if (!r.ok) throw new Error(`${f}: ${r.status}`); await c.put(f, r); };
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => Promise.all(FILES.map(f => load(c, f)))).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('pilyuli-') && x !== V).map(x => caches.delete(x)))).then(() => clients.claim())));
// Cache first: the app opens at once even on a bad connection. Updates install in the background, then the page reloads itself when nothing is open.
addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (['localhost', '127.0.0.1'].includes(location.hostname)) return; // always fresh during development
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(V).then(c => c.match(key)).then(r => r || fetch(e.request)));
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
