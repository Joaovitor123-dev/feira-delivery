const CACHE = "feira-delivery-v5";
const APP_BASE = self.registration.scope;
const APP_SHELL = [
  APP_BASE,
  new URL("manifest.webmanifest", APP_BASE).href,
  new URL("icon.svg", APP_BASE).href,
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== self.location.origin) return;
  const isNavigation = event.request.mode === "navigate";
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (!response.ok) {
          return caches.match(event.request).then((cached) => cached || (isNavigation ? caches.match(APP_BASE) : response));
        }
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || (isNavigation ? caches.match(APP_BASE) : Response.error()))),
  );
});
