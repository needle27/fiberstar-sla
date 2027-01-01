const CACHE = "trident-jkt-shell-v4";
const ICON_VERSION = "1.5.1";
const SHELL_ROUTES = new Set(["/", "/login", "/tickets", "/teams", "/users", "/settings"]);
const ICON_ASSETS = [
  `/icon.svg?v=${ICON_VERSION}`,
  `/icon-192.png?v=${ICON_VERSION}`,
  `/icon-512.png?v=${ICON_VERSION}`,
  `/apple-touch-icon.png?v=${ICON_VERSION}`,
  `/IMG_5544.jpeg?v=${ICON_VERSION}`,
  `/IMG_5545.jpeg?v=${ICON_VERSION}`,
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ICON_ASSETS.map((url) => new Request(url, { cache: "reload" }))))
      .catch(() => {}),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  const isIcon = ICON_ASSETS.some((asset) => url.pathname + url.search === asset);
  // Network-first agar selalu segar, fallback ke cache saat offline.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && (isIcon || url.pathname.startsWith("/_next/static/") || SHELL_ROUTES.has(url.pathname))) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => (await caches.match(req)) || (await caches.match("/")) || new Response("Offline", { status: 503 })),
  );
});
