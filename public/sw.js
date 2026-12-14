// K-30 ERP service worker - lets the app OPEN WITHOUT INTERNET
// (owner 2026-12-14, Subhashini's request: field staff enter work offline,
// it uploads when they are back online).
//
// Strategy: NETWORK FIRST, always. Whenever the internet works, every page
// and script comes fresh from the server exactly as before (this app
// changes often - see the no-cache headers in firebase.json), and the copy
// is kept. Only when the network fails, or takes longer than
// SLOW_NETWORK_MS while a kept copy exists, the kept copy is used.
//
// Never touched: anything that is not a GET, Firestore / Auth / API calls
// (they have their own offline handling inside the app), and hosts not
// listed in CDN_HOSTS.
var CACHE = 'k30-offline-v1';
var SLOW_NETWORK_MS = 7000;

// Pages field staff use most - kept on install so they open offline even
// if not visited yet on this phone. Every other page is kept once opened.
var CORE_PAGES = [
  '/index.html', '/dashboard.html', '/attendance.html', '/dwm.html',
  '/commitments.html', '/leads.html', '/quotations.html', '/service-tickets.html',
  '/service-leads.html', '/expenses.html', '/my-scorecard.html'
];

var CDN_HOSTS = [
  'www.gstatic.com', 'cdn.tailwindcss.com', 'cdn.jsdelivr.net',
  'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com', 'unpkg.com'
];

function isCacheable(url) {
  if (url.origin === self.location.origin) {
    var p = url.pathname;
    if (p === '/sw.js' || p.indexOf('/api/') === 0 || p.indexOf('/.netlify/') === 0 || p.indexOf('/__/') === 0) return false;
    return true;
  }
  return CDN_HOSTS.indexOf(url.hostname) !== -1;
}

// Pages are kept without their ?query (attendance.html?fixDate=...).
function cacheKeyFor(request, url) {
  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    var path = url.pathname === '/' ? '/index.html' : url.pathname;
    return new Request(url.origin + path);
  }
  return request;
}

function keep(key, response) {
  if (!response || !(response.ok || response.type === 'opaque')) return;
  var copy = response.clone();
  caches.open(CACHE).then(function(c) { return c.put(key, copy); }).catch(function() {});
}

function networkFirst(request) {
  var url = new URL(request.url);
  var key = cacheKeyFor(request, url);
  var network = fetch(request).then(function(res) { keep(key, res); return res; });
  return caches.match(key, { ignoreSearch: request.mode === 'navigate' }).then(function(cached) {
    if (!cached) {
      return network.catch(function() {
        if (request.mode === 'navigate') {
          return caches.match('/index.html').then(function(home) {
            return home || new Response('<h3 style="font-family:sans-serif;padding:24px">No internet, and this page has not been opened on this device yet. Please open it once while online.</h3>',
              { headers: { 'Content-Type': 'text/html' } });
          });
        }
        throw new Error('offline');
      });
    }
    var slow = new Promise(function(resolve) { setTimeout(function() { resolve(cached); }, SLOW_NETWORK_MS); });
    return Promise.race([network.catch(function() { return cached; }), slow]);
  });
}

// Keeps a page and the scripts/styles it loads.
function keepPageWithAssets(cache, path) {
  return fetch(path, { cache: 'no-cache' }).then(function(res) {
    if (!res.ok) return;
    var html = res.clone();
    return cache.put(path, res).then(function() { return html.text(); }).then(function(text) {
      var re = /(?:src|href)="([^"#]+\.(?:js|css|png|jpg|svg|ico|json)(?:\?[^"]*)?)"/g, m, urls = [];
      while ((m = re.exec(text))) urls.push(m[1]);
      return Promise.all(urls.map(function(u) {
        var abs;
        try { abs = new URL(u, self.location.origin + path); } catch (e) { return null; }
        if (!isCacheable(abs)) return null;
        return cache.match(abs.href).then(function(hit) {
          if (hit) return null;
          var opts = abs.origin === self.location.origin ? {} : { mode: 'no-cors' };
          return fetch(abs.href, opts).then(function(r) {
            if (r.ok || r.type === 'opaque') return cache.put(abs.href, r);
          }).catch(function() {});
        });
      }));
    });
  }).catch(function() {});
}

self.addEventListener('install', function(event) {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then(function(cache) {
    return Promise.all(CORE_PAGES.map(function(p) { return keepPageWithAssets(cache, p); }));
  }).catch(function() {}));
});

self.addEventListener('activate', function(event) {
  event.waitUntil(caches.keys().then(function(names) {
    return Promise.all(names.filter(function(n) { return n !== CACHE; }).map(function(n) { return caches.delete(n); }));
  }).then(function() { return self.clients.claim(); }));
});

self.addEventListener('fetch', function(event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (!isCacheable(url)) return; // browser handles it as if there were no service worker
  event.respondWith(networkFirst(request));
});
