/* What's the Score? service worker: keeps the app on the phone so it opens with no network.
   - App files (page, app.js, app.css, manifest): the saved copy opens at once (no white wait for
     the network at launch) and a fresh copy is fetched in the background, so a new deploy shows
     on the next open. With nothing saved yet, the network is used.
   - Files that never change (fonts, icons, lib/supabase.js 2.119.2): saved copy first.
   - FC clubs (clubs/clubs.json): as the app files.
   - Database calls (Supabase) and anything else: not touched.
   Bump VERSION when a fixed file (font, icon, lib/supabase.js) changes. */
var VERSION = "wts-5";
var SHELL = ["./", "index.html", "app.css", "app.js", "boot.js", "manifest.webmanifest"];
var FIXED = [
  "fonts/Manrope-500.woff2", "fonts/Manrope-600.woff2", "fonts/Manrope-700.woff2", "fonts/Manrope-800.woff2",
  "icon.svg", "icon-192.png", "icon-512.png", "apple-touch-icon.png", "lib/supabase.js"
];
/* Vosk voice engine (test): code saved on first use. Its 40 MB model is kept by the engine itself. */
var VOSK = ["vosk/vosk.wasm.js", "vosk/vosk.worker.js", "vosk/vosk.wasm"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) {
    return c.addAll(SHELL.concat(FIXED));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function fromCache(req) {
  return caches.open(VERSION).then(function (c) { return c.match(req, { ignoreSearch: true }); });
}
function save(req, res) {
  if (res && (res.ok || res.type === "opaque")) {
    var copy = res.clone();
    caches.open(VERSION).then(function (c) { c.put(req, copy); });
  }
  return res;
}
/* Saved copy at once, refreshed in the background (kept alive by waitUntil). */
function savedThenRefresh(e, req, key) {
  var fresh = fetch(req, { cache: "no-cache" }).then(function (res) {
    if (!res.ok) return res;
    var copy = res.clone();
    return caches.open(VERSION).then(function (c) { return c.put(key, copy); }).then(function () { return res; });
  });
  e.waitUntil(fresh.catch(function () {}));
  return fromCache(key).then(function (r) {
    return r || fresh.catch(function () { return Response.error(); });
  });
}
function cacheFirst(req) {
  return fromCache(req).then(function (r) { return r || fetch(req).then(function (res) { return save(req, res); }); });
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  var path = url.pathname.replace(/^\//, "");
  if (req.mode === "navigate") { e.respondWith(savedThenRefresh(e, req, "index.html")); return; }
  if (SHELL.indexOf(path) > -1) { e.respondWith(savedThenRefresh(e, req, path)); return; }
  if (FIXED.indexOf(path) > -1 || VOSK.indexOf(path) > -1) { e.respondWith(cacheFirst(req)); return; }
  /* FC clubs: the list like the app files (a change shows on the next open). */
  if (path === "clubs/clubs.json") { e.respondWith(savedThenRefresh(e, req, path)); return; }
});
