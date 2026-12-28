// Bohrplan: Offline-Hülle. Beim ersten Öffnen werden alle Dateien der App abgelegt, danach kommen sie ohne Netz.
// Der Cache-Name enthält einen Fingerabdruck der App (wird beim Bauen eingesetzt): neue Fassung = neuer Cache, der alte wird gelöscht.
// Es gibt keinen Netzaufruf außer auf die eigenen Dateien dieses Ordners.
var CACHE = "bohrplan-f4-cf6134f3a1";
var DATEIEN = ["./","index.html","manifest.webmanifest","icon-180.png","icon-192.png","icon-512.png"];

// Alle Dateien der App holen und ablegen (beim Installieren und wenn der Cache geleert wurde).
// Netzfehler brechen ab. Klemmt nur der Speicher des Geräts, geht es trotzdem weiter: sonst bliebe eine kaputte alte Fassung für immer aktiv.
function ablegen() {
  return Promise.all(DATEIEN.map(function (d) {
    return fetch(new Request(d, { cache: "reload" })).then(function (r) {
      if (!r || !r.ok) throw new Error("Datei nicht ladbar: " + d);
      var seite = d === "index.html" ? r.clone() : null;
      return Promise.all([
        frist(function () { return caches.open(CACHE).then(function (cache) { return cache.put(d, r); }); }, 5000).catch(function () {}),
        seite ? notSchreiben(seite).catch(function () {}) : null
      ]);
    });
  }));
}
// Speicherzugriff mit Zeitgrenze: ein hängender Speicher darf die App nie aufhalten.
function frist(tun, ms) {
  return new Promise(function (ok, nein) {
    setTimeout(function () { nein(new Error("Speicher antwortet nicht")); }, ms);
    Promise.resolve().then(tun).then(ok, nein);
  });
}

// Notkopie: die Seite (index.html, enthält die ganze App) liegt zusätzlich in IndexedDB, einem zweiten, getrennten Speicher.
// Ist der Cache weg, öffnet die App damit auch ohne Netz. Fehler hier dürfen die App nie stören.
var NOTKOPIE = "bohrplan-notkopie";
function notSpeicher(modus, tun) {
  return new Promise(function (ok, nein) {
    setTimeout(function () { nein(new Error("Notkopie antwortet nicht")); }, 3000);   // hängt der Speicher, geht es ohne ihn weiter
    var auf = indexedDB.open(NOTKOPIE, 1);
    auf.onupgradeneeded = function () { auf.result.createObjectStore("seite"); };
    auf.onerror = function () { nein(auf.error); };
    auf.onsuccess = function () {
      var db = auf.result;
      try {
        var tx = db.transaction("seite", modus), anfrage = tun(tx.objectStore("seite"));
        tx.oncomplete = function () { db.close(); ok(anfrage.result); };
        tx.onabort = tx.onerror = function () { db.close(); nein(tx.error); };
      } catch (e) { db.close(); nein(e); }
    };
  });
}
function notLesen() {
  return notSpeicher("readonly", function (s) { return s.get("index"); }).catch(function () { return null; }).then(function (k) { return k && k.html ? k : null; });
}
function notSchreiben(antwort) {
  return antwort.text().then(function (html) {
    return notSpeicher("readwrite", function (s) { return s.put({ fassung: CACHE, html: html }, "index"); });
  });
}
function alsSeite(html) {
  return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
// Bei jedem Öffnen: fehlt eine der beiden Kopien, wird sie aus der anderen wiederhergestellt (geht ohne Netz).
function kopienPflegen() {
  return caches.open(CACHE).then(function (cache) {
    return Promise.all([cache.match("index.html"), notLesen()]).then(function (k) {
      if (k[0] && (!k[1] || k[1].fassung !== CACHE)) return notSchreiben(k[0]);
      if (!k[0]) return ablegen().catch(function () {
        if (k[1] && k[1].fassung === CACHE) return Promise.all([cache.put("./", alsSeite(k[1].html)), cache.put("index.html", alsSeite(k[1].html))]);
      });
    });
  }).catch(function () {});
}

self.addEventListener("install", function (event) {
  event.waitUntil(
    ablegen().then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    frist(function () { return caches.keys(); }, 3000).then(function (namen) {
      return Promise.all(namen.filter(function (n) { return /^bohrplan-/.test(n) && n !== CACHE; }).map(function (n) { return caches.delete(n); }));
    }).catch(function () {}).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // nichts Fremdes anfassen
  event.respondWith(
    ausCache(req).then(function (treffer) {
      if (req.mode === "navigate" && treffer) { event.waitUntil(kopienPflegen()); return treffer; }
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
  return frist(function () {
    return caches.open(CACHE).then(function (cache) {
      return cache.match(req, { ignoreSearch: true }).then(function (treffer) {
        if (treffer || req.mode !== "navigate") return treffer || null;
        return cache.match("index.html").then(function (seite) { return seite || null; });
      });
    });
  }, 3000).catch(function () { return null; }).then(function (treffer) {
    if (treffer || req.mode !== "navigate") return treffer;
    return notLesen().then(function (k) { return k ? alsSeite(k.html) : null; });
  });
}

// Cache leer und kein Netz: verständlicher Hinweis statt der Safari-Fehlerseite.
function hinweis() {
  return new Response('<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kein Internet</title><body style="font:18px -apple-system,sans-serif;padding:80px 24px;text-align:center"><h1>Kein Internet</h1><p>Die App muss einmal neu geladen werden. Verbinde dich mit dem Internet und tippe auf den Knopf. Deine gespeicherten Daten bleiben erhalten.</p><p><button onclick="location.reload()" style="font:inherit;padding:12px 24px">Neu laden</button></p></body></html>', { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
