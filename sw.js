/* Chemistry Search offline worker.
   This file must stay beside index.html at the hosted site root (or repo
   subpath root) so its scope covers the page. */
var CACHE = "chemistry-glasses-v1";
var CORE = ["./index.html", "./data.js"];
var OPTIONAL = ["./", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png"];
var NAV_TIMEOUT_MS = 1800;

function scopeUrl(path) {
  return new URL(path, self.registration.scope).href;
}

function putInCache(request, response) {
  if (!response || !response.ok) return Promise.resolve();
  var copy = response.clone();
  return caches.open(CACHE).then(function (cache) {
    return cache.put(request, copy);
  }).catch(function () {});
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      var core = CORE.map(function (path) {
        return cache.add(new Request(scopeUrl(path), { cache: "reload" }));
      });
      var optional = OPTIONAL.map(function (path) {
        return cache.add(new Request(scopeUrl(path), { cache: "reload" }))
          .catch(function () {});
      });
      return Promise.all(core.concat(optional));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key === CACHE ? null : caches.delete(key);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

function cachedPage(request) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(scopeUrl("./index.html"), { ignoreSearch: true })
      .then(function (hit) {
        if (hit) return hit;
        return cache.match(request, { ignoreSearch: true });
      }).then(function (hit) {
        if (hit) return hit;
        return cache.match(scopeUrl("./"), { ignoreSearch: true });
      });
  });
}

function offlineFallback() {
  return new Response(
    '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<body style="margin:0;background:#000;color:#fff;font:20px sans-serif;padding:24px;line-height:1.6">' +
    'النسخة لسه مش متخزنة على النظارة. شغّل النت، افتح Chemistry Search مرة، ' +
    'دوس «جهّز للأوفلاين»، وبعدين جرّب من غير نت.' +
    '</body></html>',
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET" || request.headers.has("range")) return;

  var url;
  try { url = new URL(request.url); } catch (error) { return; }
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(new Promise(function (resolve) {
      var settled = false;
      function done(response) {
        if (!settled) {
          settled = true;
          resolve(response || offlineFallback());
        }
      }
      var timer = setTimeout(function () {
        cachedPage(request).then(function (hit) {
          if (hit) done(hit);
        }).catch(function () {});
      }, NAV_TIMEOUT_MS);

      fetch(request).then(function (response) {
        clearTimeout(timer);
        if (response && response.ok) {
          event.waitUntil(Promise.all([
            putInCache(scopeUrl("./index.html"), response.clone()),
            putInCache(scopeUrl("./"), response.clone())
          ]));
          done(response);
        } else {
          return cachedPage(request).then(function (hit) {
            done(hit || response);
          });
        }
      }).catch(function () {
        clearTimeout(timer);
        return cachedPage(request).then(done).catch(function () {
          done(offlineFallback());
        });
      });
    }));
    return;
  }

  /* Data, manifest, and icons: cache first, refresh quietly when online. */
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then(function (hit) {
      var network = fetch(request).then(function (response) {
        if (response && response.ok) {
          event.waitUntil(putInCache(request, response.clone()));
        }
        return response;
      }).catch(function () {
        return hit;
      });
      return hit || network;
    })
  );
});
