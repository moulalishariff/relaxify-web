const key = "relaxify-vlocal-build";
const shell = [
  "/",
  "/app.webmanifest",
  "/assets/images/icon.png",
  "/assets/images/logo.svg",
  "/assets/images/cat.svg",
  "/assets/images/scene.svg",
  "/vendor/icons.js",
  "/scripts/app.js",
  "/scripts/crossfade.js",
  "/scripts/updates.js",
  "/scripts/features.js",
  "/scripts/jam.js",
  "/styles/style.css",
  "/styles/features.css",
];
self.oninstall = (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(key);
      await cache.addAll(
        shell.map((path) => new Request(path, { cache: "reload" })),
      );
      await self.skipWaiting();
    })(),
  );
self.onactivate = (event) =>
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith("relaxify-v") && k !== key)
          .map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
self.onfetch = (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== location.origin ||
    !shell.includes(url.pathname)
  )
    return;
  event.respondWith(
    caches
      .open(key)
      .then(
        async (cache) => (await cache.match(url.pathname)) || fetch(request),
      ),
  );
};

self.onmessage = (event) => {
  if (event.data === "release")
    event.ports[0]?.postMessage(key.slice("relaxify-v".length));
};
