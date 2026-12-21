const CACHE_NAME = "makextra-employee-static-v2";
const STATIC_PATHS = ["/manifest.webmanifest", "/offline.html", "/icons/employee-192.png", "/icons/employee-512.png"];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_PATHS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("makextra-employee-static-") && key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.includes("face-enrollments") || url.pathname.includes("/documents/") || url.pathname.includes("/content")) return;
  const isStatic = url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/employee/hrms/mediapipe/1.4.0/") || STATIC_PATHS.includes(url.pathname);
  if (isStatic) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => {
      if (response.ok && response.type === "basic") void caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone()));
      return response;
    })));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => (await caches.match("/offline.html")) || Response.error()));
  }
});
