var CACHE = 'playlog-v56';

var SHELL = [
  '/', '/manifest.json', '/assets/icons/icon-192.png', '/assets/icons/icon-512.png',
  '/index.html', '/home.html', '/books.html', '/playlist.html', '/add.html', '/stats.html', '/entry.html', '/account.html', '/timer.html', '/trophies.html',
  '/css/main.css', '/css/home.css', '/css/themes.css', '/css/animations.css', '/css/whatsnew.css', '/css/theme.css', '/css/books.css', '/css/entry.css', '/css/timer.css', '/css/stats.css', '/css/trial-ux.css',
  '/js/config.js', '/js/firebase-init.js', '/js/auth.js', '/js/utils.js', '/js/trial-ux.js', '/js/firestore.js', '/js/theme-engine.js', '/js/trophies.js', '/js/wrapped.js',
  '/js/tmdb.js', '/js/igdb.js', '/js/flow.js', '/js/backup.js', '/js/whatsnew.js', '/js/openlibrary.js', '/js/media-import.js', '/js/books.js', '/js/home.js', '/js/account.js', '/js/playlist.js', '/js/add.js', '/js/stats.js', '/js/entry.js', '/js/timer.js'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(SHELL.map(function (u) {
      return c.add(u).catch(function (err) { console.warn('SW precache skipped:', u, err && err.message); });
    }));
  }));
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }));
  self.clients.claim();
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  var url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.indexOf('/api/') === 0) return;
  var cleanUrl = new URL(url.href);
  cleanUrl.search = '';
  var isNav = req.mode === 'navigate' || /\.html$/.test(url.pathname) || url.pathname === '/';

  if (!isNav) {
    // Stale-while-revalidate for CSS/JS/images/manifest — instant load, silent refresh
    e.respondWith(
      caches.open(CACHE).then(function (cache) {
        return cache.match(req, { ignoreSearch: true }).then(function (cached) {
          var net = fetch(req).then(function (res) {
            if (res && res.ok && !res.redirected) cache.put(cleanUrl.href, res.clone());
            return res;
          }).catch(function () { return cached || Response.error(); });
          return cached || net;
        });
      })
    );
    return;
  }

  // Network-first with fast 1.5s fallback for HTML navigations
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (cached) {
      var net = fetch(req, { cache: 'no-cache' }).then(function (res) {
        if (res && res.ok && !res.redirected) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(cleanUrl.href, copy); });
        }
        return res;
      }).catch(function () {
        return cached || caches.match('/home.html');
      });
      var wait = new Promise(function (r) { setTimeout(function () { r(cached); }, 1500); });
      return Promise.race([net.catch(function () { return cached; }), wait]).then(function (r) {
        return r || net;
      });
    })
  );
});