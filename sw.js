// Nova service worker: lets Nova install as an app and open even when offline.
// Pages are fetched fresh from the network first, so updates show up right away.
const CACHE = "nova-v2";
const SHELL = ["./", "index.html", "css/app.css", "js/core.js", "js/voice.js", "js/tools.js", "js/chat.js", "js/app.js",
  "IMG_1070.png", "icons/icon-192.png", "icons/icon-512.png", "manifest.webmanifest"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const PASS = ["api.groq.com", "api.github.com", "raw.githubusercontent.com"];

self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || PASS.includes(url.hostname)) return;

  const same = url.origin === self.location.origin;
  if (!same) {
    // libraries from the CDN: versioned files, so the saved copy is fine
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok || res.type === "opaque") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }

  // your own files: newest from the network, saved copy if offline
  e.respondWith(
    fetch(req, { cache: "no-cache" }).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || caches.match("index.html")))
  );
});
