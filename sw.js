// Bohrplan: Offline-Hülle. Beim ersten Öffnen werden alle Dateien der App abgelegt, danach kommen sie ohne Netz.
// Der Cache-Name enthält einen Fingerabdruck der App (wird beim Bauen eingesetzt): neue Fassung = neuer Cache, der alte wird gelöscht.
// Es gibt keinen Netzaufruf außer auf die eigenen Dateien dieses Ordners.
var CACHE = "bohrplan-f2-45b1deafcf";
var DATEIEN = ["./","index.html","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png"];

// Alle Dateien der App holen und ablegen (beim Installieren und wenn der Cache geleert wurde).
function ablegen() {
  return caches.open(CACHE).then(function (cache) {
    return Promise.all(DATEIEN.map(function (d) {
      return fetch(new Request(d, { cache: "reload" })).then(function (r) {
        if (!r || !r.ok) throw new Error("Datei nicht ladbar: " + d);
        return cache.put(d, r);
      });
    }));
  });
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    ablegen().then(function () { return self.skipWaiting(); })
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
    ausCache(req).then(function (treffer) {
      if (treffer) return treffer;
      // Nichts abgelegt (das Gerät darf den Cache jederzeit leeren): aus dem Netz holen und wieder ablegen.
      return ausNetz(req.mode === "navigate" ? new Request("index.html", { cache: "reload" }) : req).then(function (r) {
        if (req.mode === "navigate" && r && r.ok) event.waitUntil(ablegen().catch(function () {}));
        return r;
      }).catch(function (fehler) {
        if (req.mode === "navigate") return hinweis();
        throw fehler;
      });
    })
  );
});

// Netzaufruf, nur für Adressen der eigenen Herkunft (oben geprüft).
function ausNetz(req) {
  return fetch(req);
}

// Aus dem Cache lesen; jede Seitenadresse der App öffnet die App. Nichts da oder Cache gestört: null.
function ausCache(req) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(req, { ignoreSearch: true }).then(function (treffer) {
      if (treffer || req.mode !== "navigate") return treffer || null;
      return cache.match("index.html").then(function (seite) { return seite || null; });
    });
  }).catch(function () { return null; });
}

// Cache leer und kein Netz: verständlicher Hinweis statt der Safari-Fehlerseite.
function hinweis() {
  return new Response('<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kein Internet</title><body style="font:18px -apple-system,sans-serif;padding:80px 24px;text-align:center"><h1>Kein Internet</h1><p>Die App muss einmal neu geladen werden. Verbinde dich mit dem Internet und tippe auf den Knopf. Deine gespeicherten Daten bleiben erhalten.</p><p><button onclick="location.reload()" style="font:inherit;padding:12px 24px">Neu laden</button></p></body></html>', { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
