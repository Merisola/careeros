/* CareerOS service worker.
 * - /api/* responses are NEVER cached (they carry bearer-token auth).
 * - Navigations are network-first with the app shell as the offline fallback.
 * - Static assets are cache-first.
 * - Logout clears the caches (the cached shell HTML holds the injected token).
 */
const CACHE = "careeros-v1";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "CLEAR_CACHE") {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))),
    );
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept API calls — leave them to the network, never cached.
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    const isRoot = url.pathname === "/" || url.pathname === "";
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && isRoot) {
            const clone = response.clone();
            caches.open(CACHE).then((cache) => cache.put("/", clone));
          }
          return response;
        })
        .catch(() => caches.match("/")),
    );
    return;
  }

  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest"
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok) {
            const clone = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, clone));
          }
          return response;
        });
      }),
    );
  }
});
