const CACHE = "outliner-lab-__VERSION__";
const PRECACHE = __PRECACHE__;
const MERMAID_DIR = "__MERMAID_DIR__";
const MERMAID_FILES = __MERMAID_FILES__;
const MERMAID_CACHE = "outliner-mermaid-__MERMAID_VERSION__";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE && key !== MERMAID_CACHE).map((key) => caches.delete(key))))
      .then(dropMermaidFilesOfOtherBuilds)
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  if (isMermaid(request)) return event.respondWith(cachedOnFirstFetch(request));

  const cacheKey = request.mode === "navigate" ? "." : request;
  event.respondWith(
    caches.match(cacheKey, { ignoreSearch: request.mode === "navigate", ignoreVary: true }).then((cached) => cached ?? fetch(request)),
  );
});

function isMermaid(request) {
  return new URL(request.url).pathname.startsWith(new URL(MERMAID_DIR, self.registration.scope).pathname);
}

async function dropMermaidFilesOfOtherBuilds() {
  const cache = await caches.open(MERMAID_CACHE);
  const current = new Set(MERMAID_FILES.map((file) => new URL(file, self.registration.scope).href));
  const requests = await cache.keys();
  await Promise.all(requests.filter((request) => !current.has(request.url)).map((request) => cache.delete(request)));
}

async function cachedOnFirstFetch(request) {
  const cache = await caches.open(MERMAID_CACHE);
  const cached = await cache.match(request, { ignoreVary: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}
