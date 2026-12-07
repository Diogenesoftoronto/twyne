import {
  OFFLINE_CACHE_PREFIX,
  OFFLINE_SHELL_CACHE,
  OFFLINE_STATIC_CACHE,
  OPTIONAL_OFFLINE_STATIC_PATHS,
  REQUIRED_OFFLINE_SHELLS,
  canStorePublicResponse,
  offlineShellPath,
  shouldCacheStaticRequest,
} from "../utils/offline-cache-policy";

const worker = globalThis as unknown as ServiceWorkerGlobalScope;
const refreshedShells = new Set<string>();

function isAuthenticationReferrer(
  referrer: string,
  appOrigin: string,
): boolean {
  if (!referrer) return false;
  try {
    const url = new URL(referrer);
    const path = url.pathname.endsWith("/") ? url.pathname : url.pathname + "/";
    return url.origin === appOrigin &&
      (path === "/signin/" || path.startsWith("/auth/"));
  } catch {
    return false;
  }
}

function anonymousRequest(path: string, accept: string): Request {
  return new Request(new URL(path, worker.location.origin), {
    cache: "reload",
    credentials: "omit",
    headers: { Accept: accept },
  });
}

async function fetchAndStore(
  cache: Cache,
  request: Request,
): Promise<Response> {
  const response = await fetch(request);
  if (canStorePublicResponse(response)) {
    // Offline cache writes are optional. Never turn a good network response
    // into a failed JavaScript import when storage is unavailable.
    try {
      await cache.put(request, response.clone());
    } catch {
      // Preserve the network response.
    }
  }
  return response;
}

async function fetchShellAndStore(cache: Cache, path: string): Promise<void> {
  const request = anonymousRequest(path, "text/html");
  const response = await fetch(request);
  const contentType = response.headers.get("content-type") ?? "";
  if (!canStorePublicResponse(response) || !contentType.includes("text/html")) {
    throw new Error(`Offline shell ${path} did not return cacheable HTML`);
  }
  await cache.put(request, response);
}

async function refreshAnonymousShell(path: string): Promise<void> {
  if (refreshedShells.has(path)) return;
  refreshedShells.add(path);
  try {
    const cache = await caches.open(OFFLINE_SHELL_CACHE);
    await fetchShellAndStore(cache, path);
  } catch {
    // Being offline is expected. Permit another refresh attempt later in this
    // worker lifetime instead of pinning a failed attempt.
    refreshedShells.delete(path);
  }
}

async function networkFirstShell(
  request: Request,
  canonicalPath: string,
): Promise<Response> {
  try {
    return await fetch(request);
  } catch (error) {
    const cache = await caches.open(OFFLINE_SHELL_CACHE);
    const cached = await cache.match(
      anonymousRequest(canonicalPath, "text/html"),
      { ignoreVary: true },
    );
    if (cached) return cached;
    throw error;
  }
}

async function cacheFirstBuildAsset(request: Request): Promise<Response> {
  let cache: Cache;
  try {
    cache = await caches.open(OFFLINE_STATIC_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
  } catch {
    return fetch(request);
  }
  return fetchAndStore(cache, request);
}

async function revalidateStaticAsset(request: Request): Promise<Response> {
  let cache: Cache;
  try {
    cache = await caches.open(OFFLINE_STATIC_CACHE);
  } catch {
    return fetch(request);
  }
  return fetchAndStore(cache, request);
}

async function cachedStaticAsset(
  request: Request,
  update: Promise<Response>,
): Promise<Response> {
  let cached: Response | undefined;
  try {
    cached = await (await caches.open(OFFLINE_STATIC_CACHE)).match(request);
  } catch {
    // Cache Storage must not block an online public asset.
  }
  return cached ?? update;
}

worker.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      // Activate the repair even if Cache Storage is unavailable. These
      // best-effort writes retain the existing cache names and offline data.
      await Promise.allSettled([
        caches.open(OFFLINE_SHELL_CACHE).then((cache) =>
          Promise.allSettled(REQUIRED_OFFLINE_SHELLS.map((path) =>
            fetchShellAndStore(cache, path),
          )),
        ),
        caches.open(OFFLINE_STATIC_CACHE).then((cache) =>
          Promise.allSettled(OPTIONAL_OFFLINE_STATIC_PATHS.map((path) =>
            fetchAndStore(cache, anonymousRequest(path, "*/*")),
          )),
        ),
        worker.skipWaiting(),
      ]);
    })(),
  );
});

worker.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const names = await caches.keys();
        await Promise.allSettled(
          names
            .filter(
              (name) =>
                name.startsWith(OFFLINE_CACHE_PREFIX) &&
                name !== OFFLINE_SHELL_CACHE &&
                name !== OFFLINE_STATIC_CACHE,
            )
            .map((name) => caches.delete(name)),
        );
      } catch {
        // Unavailable storage must not prevent the worker taking control.
      } finally {
        await worker.clients.claim();
      }
    })(),
  );
});

worker.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== worker.location.origin) return;

  const shellPath = offlineShellPath(url.pathname);
  if (request.mode === "navigate" && shellPath) {
    event.respondWith(networkFirstShell(request, shellPath));
    event.waitUntil(refreshAnonymousShell(shellPath));
    return;
  }

  // Account flows are online-only. Do not let offline storage mediate their
  // JavaScript, including the OAuth callback.
  if (isAuthenticationReferrer(request.referrer, worker.location.origin)) return;

  if (shouldCacheStaticRequest(request, url, worker.location.origin)) {
    // Qwik build chunks are content-addressed. Public assets with stable names
    // revalidate in the background so a later deployment is not pinned by an
    // old logo, manifest, or font.
    if (url.pathname.startsWith("/build/")) {
      event.respondWith(cacheFirstBuildAsset(request));
      return;
    }

    const update = revalidateStaticAsset(request);
    event.waitUntil(update.then(() => undefined).catch(() => undefined));
    event.respondWith(cachedStaticAsset(request, update));
  }
});
