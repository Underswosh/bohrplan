// Bohrplan: Offline-Hülle. Beim ersten Öffnen werden alle Dateien der App abgelegt, danach kommen sie ohne Netz.
// Der Cache-Name enthält einen Fingerabdruck der App (wird beim Bauen eingesetzt): neue Fassung = neuer Cache, der alte wird gelöscht.
// Es gibt keinen Netzaufruf außer auf die eigenen Dateien dieses Ordners.
var CACHE = "bohrplan-f2-45b1deafcf";
var DATEIEN = ["./","index.html","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png"];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return Promise.all(DATEIEN.map(function (d) {
        return fetch(new Request(d, { cache: "reload" })).then(function (r) {
          if (!r || !r.ok) throw new Error("Datei nicht ladbar: " + d);
          return cache.put(d, r);
        });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (namen) {
      return Promise.all(namen.filter(function (n) { return /^bohrplan-/.test(n) && n !== CACHE; }).map(function (n) { return caches.delete(n); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // nichts Fremdes anfassen
  event.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(req, { ignoreSearch: true }).then(function (treffer) {
        if (treffer) return treffer;
        if (req.mode === "navigate") return cache.match("index.html");   // jede Adresse der App öffnet die App
        return fetch(req);
      });
    })
  );
});
