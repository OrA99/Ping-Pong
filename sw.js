/* What's the Score? service worker: keeps the app on the phone so it opens with no network.
   - App files (page, app.js, app.css, manifest): network first, so a new deploy shows on the
     next open; the saved copy is used offline or when the network takes over 1.5s.
   - Files that never change (fonts, icons, the pinned supabase-js): saved copy first.
   - Database calls (Supabase) and anything else: not touched.
   Bump VERSION when a fixed file (font, icon, supabase-js version) changes. */
var VERSION = "wts-1";
var SHELL = ["./", "index.html", "app.css", "app.js", "manifest.webmanifest"];
var FIXED = [
  "fonts/BarlowCondensed-600.woff2", "fonts/BarlowCondensed-700.woff2", "fonts/BarlowCondensed-800.woff2",
  "fonts/Barlow-500.woff2", "fonts/Barlow-600.woff2", "fonts/Barlow-700.woff2",
  "icon.svg", "icon-192.png", "icon-512.png", "apple-touch-icon.png"
];
var LIB = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js";

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) {
    /* The library comes from another site: saved as is, and a failure here doesn't stop the install. */
    var lib = fetch(LIB, { mode: "no-cors" }).then(function (r) { return c.put(LIB, r); }).catch(function () {});
    return Promise.all([c.addAll(SHELL.concat(FIXED)), lib]);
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
/* Network first with a time limit; the saved copy if the network fails or is slow. */
function networkFirst(req, key) {
  return new Promise(function (resolve) {
    var settled = false;
    function give(r) { if (!settled && r) { settled = true; resolve(r); } }
    var t = setTimeout(function () { fromCache(key).then(give); }, 1500);
    fetch(req).then(function (res) {
      clearTimeout(t);
      save(key, res);
      give(res);
    }).catch(function () {
      clearTimeout(t);
      fromCache(key).then(function (r) { give(r || Response.error()); });
    });
  });
}
function cacheFirst(req) {
  return fromCache(req).then(function (r) { return r || fetch(req).then(function (res) { return save(req, res); }); });
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.href === LIB) { e.respondWith(cacheFirst(req)); return; }
  if (url.origin !== self.location.origin) return;
  var path = url.pathname.replace(/^\//, "");
  if (req.mode === "navigate") { e.respondWith(networkFirst(req, "index.html")); return; }
  if (SHELL.indexOf(path) > -1) { e.respondWith(networkFirst(req, path)); return; }
  if (FIXED.indexOf(path) > -1) { e.respondWith(cacheFirst(req)); return; }
});
