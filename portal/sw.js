/* Look At This Media · command center service worker.
   Pages and app files: network first (so updates arrive at once), the last good copy when offline.
   Data from Supabase is never cached here. */
var CACHE = 'latm-team-2026.11.10-2aa8dad';   /* build.py writes the build id here, so each release starts a fresh cache */
var SHELL = ['team.html', 'portal.css', 'evergreen.css', 'portal.js', 'config.js', 'team.js', 'studio.js', 'files.js', 'paydesk.js', 'nexus.js', 'ops.js', 'review.js', 'ai.js', 'ai-core.js', 'pwa.js', 'update.js', 'latm-badge.png'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL).catch(function () {}); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener('fetch', function (e) {
  var r = e.request; if (r.method !== 'GET') return;
  var u = new URL(r.url); if (u.origin !== location.origin) return;
  if (/\/version\.json$/.test(u.pathname)) return;   /* always straight from the server */
  e.respondWith(fetch(r, { cache: 'no-cache' }).then(function (res) {
    if (res && res.ok && res.type === 'basic') { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(r, copy); }); }
    return res;
  }).catch(function () { return caches.match(r, { ignoreSearch: true }).then(function (m) { return m || (r.mode === 'navigate' ? caches.match('team.html') : undefined); }); }));
});
