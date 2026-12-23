/* 韓国料理辞典 service worker. Generated into dist/sw.js by web/pwa-plugin.mjs (placeholders below are replaced at build time).
   - SHELL  : hashed JS/CSS, fonts, icons, fallback images → precached per build (cache-first). A new build = new VERSION = new cache; old ones are deleted on activate.
   - FRESH  : index.html, config.js, manifest, data/*.json → network-first (short timeout), the last good copy is the offline fallback. Pre-seeded at install.
   - IMAGES : R2 (cross-origin, <img> → opaque OK) and same-origin /media → cache-first, count-capped. Never depends on CORS (no mode:'cors'). */
const VERSION = '__VERSION__';
const SHELL_CACHE = `krd-shell-${VERSION}`;
const FRESH_CACHE = 'krd-fresh';
const IMG_CACHE = 'krd-img';
const IMG_TS_CACHE = 'krd-img-ts';
const SHELL = __SHELL__;
const FRESH = __FRESH__;

const NETWORK_TIMEOUT_MS = 4000;
const IMG_MAX_ENTRIES = 400;           // must exceed the list's image count (recipes + ingredients, a few hundred) or scrolling evicts what it just stored; put failures (quota) are tolerated, see storeImage
const OPAQUE_REVALIDATE_MS = 7 * 24 * 3600 * 1000; // an opaque 404 can't be told apart from an image → re-fetch old opaque entries

const scopeUrl = (p) => new URL(p, self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await shell.addAll(SHELL.map(scopeUrl));
    const fresh = await caches.open(FRESH_CACHE);
    // best effort: pages/data may legitimately be missing in odd deployments; never fail the install for them
    await Promise.all(FRESH.map(async (p) => {
      try { const r = await fetch(scopeUrl(p), { cache: 'reload' }); if (r.ok) await fresh.put(scopeUrl(p), r); } catch { /* ignore */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('krd-shell-') && name !== SHELL_CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

const isImageHost = (url) => url.href.includes('.r2.dev/korean/');

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin !== location.origin) {
    if (req.destination === 'image' || isImageHost(url)) event.respondWith(imageCacheFirst(req, event));
    return;
  }
  if (url.pathname.endsWith('/sw.js')) return; // always straight to network (browser also bypasses HTTP cache for it)
  if (url.pathname.includes('/media/')) { event.respondWith(imageCacheFirst(req, event)); return; }

  if (req.mode === 'navigate') { event.respondWith(networkFirst(scopeUrl('./'), FRESH_CACHE, req)); return; }
  if (FRESH.some((p) => scopeUrl(p) === url.href.split('?')[0].split('#')[0])) { event.respondWith(networkFirst(req, FRESH_CACHE)); return; }
  if (url.pathname.includes('/data/') && url.pathname.endsWith('.json')) { event.respondWith(networkFirst(req, FRESH_CACHE)); return; }
  event.respondWith(shellFirst(req));
});

async function shellFirst(req) {
  const hit = await caches.match(req, { cacheName: SHELL_CACHE });
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') (await caches.open(SHELL_CACHE)).put(req, res.clone());
    return res;
  } catch (e) {
    const any = await caches.match(req);
    if (any) return any;
    throw e;
  }
}

async function networkFirst(keyReq, cacheName, origReq = keyReq) {
  const cache = await caches.open(cacheName);
  const key = typeof keyReq === 'string' ? keyReq : keyReq.url;
  try {
    const res = await Promise.race([
      fetch(origReq === keyReq ? keyReq : key, { cache: 'no-cache' }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), NETWORK_TIMEOUT_MS)),
    ]);
    if (res.ok) cache.put(key, res.clone());
    else if (res.status >= 500) { const old = await cache.match(key); if (old) return old; }
    return res;
  } catch (e) {
    const old = await cache.match(key, { ignoreSearch: true });
    if (old) return old;
    throw e;
  }
}

// Eviction is serialized (one sweep at a time, re-run once if requested meanwhile) so concurrent image loads don't race on keys()/delete().
let trimRunning = null, trimAgain = false;
function trim(cache, tsCache) {
  if (trimRunning) { trimAgain = true; return trimRunning; }
  trimRunning = (async () => {
    try {
      do {
        trimAgain = false;
        const keys = await cache.keys();
        for (const k of keys.slice(0, Math.max(0, keys.length - IMG_MAX_ENTRIES))) {
          try { await cache.delete(k); await tsCache.delete(k); } catch { /* ignore */ }
        }
      } while (trimAgain);
    } catch { /* eviction is best effort */ } finally { trimRunning = null; }
  })();
  return trimRunning;
}

// Storing is best effort: a failed put (quota exceeded for opaque bodies, etc.) must never affect the response we already have.
async function storeImage(req, copy, cache, tsCache) {
  try {
    await cache.put(req.url, copy);
    await tsCache.put(req.url, new Response(String(Date.now())));
  } catch {
    try { await cache.delete(req.url); } catch { /* ignore */ }
  }
  await trim(cache, tsCache);
}

async function imageCacheFirst(req, event) {
  let cache, tsCache;
  try {
    cache = await caches.open(IMG_CACHE);
    tsCache = await caches.open(IMG_TS_CACHE);
    const hit = await cache.match(req.url);
    if (hit) {
      if (hit.type === 'opaque') {
        let ts = 0;
        try { ts = Number(await (await tsCache.match(req.url))?.text()) || 0; } catch { /* ignore */ }
        if (Date.now() - ts > OPAQUE_REVALIDATE_MS) revalidate(req, cache, tsCache);
      }
      return hit;
    }
  } catch { cache = null; /* Cache Storage unusable -> plain network */ }
  let res;
  try { res = await fetch(req); } catch { return Response.error(); }
  // opaque (status 0) can't be inspected: store it; real responses only when 200
  if (cache && (res.type === 'opaque' || res.status === 200)) {
    let copy = null;
    try { copy = res.clone(); } catch { /* body already used -> skip caching */ }
    if (copy) {
      const job = storeImage(req, copy, cache, tsCache);
      if (event) event.waitUntil(job); // keep SW alive; the page doesn't wait for it
    }
  }
  return res;
}

function revalidate(req, cache, tsCache) {
  fetch(req).then(async (res) => {
    if (res.type === 'opaque' || res.status === 200) { try { await cache.put(req.url, res); await tsCache.put(req.url, new Response(String(Date.now()))); } catch { /* quota: keep the old copy */ } }
    else await cache.delete(req.url); // image is gone/broken now → stop serving the stale (possibly poisoned) copy
  }).catch(() => { /* offline: keep what we have */ });
}
