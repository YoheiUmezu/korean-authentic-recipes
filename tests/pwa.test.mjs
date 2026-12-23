// PWA: manifest, icons, per-build SW generation, SW image handling (opaque OK, put/trim failures tolerated), serve-static headers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import sharp from 'sharp';
import { ROOT, tmpDir, rm, read, readJson } from './helpers.mjs';
import { collectPrecache, generateSw } from '../web/pwa-plugin.mjs';
import { startStaticServer, cacheControl } from '../scripts/serve-static.mjs';

test('manifest: name, short_name, lang, scope/start_url, standalone, icons any + maskable', () => {
  const m = readJson('web/public/manifest.webmanifest');
  assert.equal(m.name, '韓国料理辞典'); assert.ok(m.short_name); assert.equal(m.lang, 'ja');
  assert.equal(m.start_url, '/'); assert.equal(m.scope, '/'); assert.equal(m.display, 'standalone');
  for (const [size, purpose] of [['192x192', 'any'], ['512x512', 'any'], ['192x192', 'maskable'], ['512x512', 'maskable']]) assert.ok(m.icons.some((i) => i.sizes === size && i.purpose === purpose), `${size} ${purpose}`);
  assert.match(m.theme_color, /^#[0-9a-f]{6}$/i);
});

test('icons: real PNGs of the declared sizes, apple-touch 180, favicon; index.html links them', async () => {
  const dir = path.join(ROOT, 'web/public/icons');
  for (const [f, n] of [['icon-192.png', 192], ['icon-512.png', 512], ['maskable-192.png', 192], ['maskable-512.png', 512], ['apple-touch-icon.png', 180], ['favicon-32.png', 32]]) {
    const md = await sharp(path.join(dir, f)).metadata();
    assert.equal(md.width, n, f); assert.equal(md.height, n, f); assert.equal(md.format, 'png');
  }
  assert.ok(fs.existsSync(path.join(dir, 'favicon.svg')));
  const html = read('web/index.html');
  for (const w of ['manifest.webmanifest', 'apple-touch-icon', 'favicon', 'theme-color', 'lang="ja"']) assert.ok(html.includes(w), w);
  assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(html.replace(/<meta[^>]*>/g, '')), 'no external hot-links in index.html');
  assert.ok(!/@import|url\(\s*['"]?https?:/.test(read('web/src/styles.css')), 'no external fonts/assets in CSS');
});

function fakeDist() {
  const d = tmpDir();
  const w = (rel, c) => { fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true }); fs.writeFileSync(path.join(d, rel), c); };
  w('index.html', '<html>1</html>'); w('manifest.webmanifest', '{}'); w('config.js', '//'); w('assets/a-12345678.js', 'a'); w('icons/icon-192.png', 'p');
  w('data/recipes.json', '[]'); w('media/korean/fallbacks/recipe.webp', 'w'); w('media/korean/recipes/x.webp', 'w');
  return d;
}

test('SW generation: per-build version, shell/fresh lists, no photos precached, old-cache cleanup present', () => {
  const d = fakeDist();
  try {
    const a = generateSw(d);
    assert.ok(a.shell.includes('assets/a-12345678.js') && a.shell.includes('media/korean/fallbacks/recipe.webp'));
    assert.ok(!a.shell.some((f) => f.includes('korean/recipes/')));
    assert.deepEqual(a.fresh, ['./', 'config.js', 'manifest.webmanifest', 'data/recipes.json']);
    const sw = fs.readFileSync(path.join(d, 'sw.js'), 'utf8');
    assert.ok(!sw.includes('__VERSION__') && !sw.includes('__SHELL__') && !sw.includes('__FRESH__'));
    assert.ok(sw.includes(a.version));
    assert.match(sw, /name\.startsWith\('krd-shell-'\) && name !== SHELL_CACHE/);
    fs.writeFileSync(path.join(d, 'assets/a-12345678.js'), 'changed');
    assert.notEqual(collectPrecache(d).version, a.version); // a new build = a new cache version
  } finally { rm(d); }
});

// ---- run the real sw.js in a sandbox with mocked Cache Storage ----
function loadSw({ failPut = false, cacheMax } = {}) {
  const store = new Map(); // cacheName → Map(url → Response-like)
  const caches = {
    async open(n) {
      if (!store.has(n)) store.set(n, new Map());
      const m = store.get(n);
      return { async match(k) { return m.get(typeof k === 'string' ? k : k.url); }, async put(k, v) { if (failPut) throw new Error('QuotaExceededError'); m.set(typeof k === 'string' ? k : k.url, v); }, async delete(k) { return m.delete(typeof k === 'string' ? k : k.url); }, async keys() { return [...m.keys()].map((url) => ({ url })); } };
    },
    async keys() { return [...store.keys()]; }, async delete(n) { return store.delete(n); }, async match() { return undefined; },
  };
  const listeners = {};
  const src = fs.readFileSync(path.join(ROOT, 'web/sw.template.js'), 'utf8').replace('__VERSION__', 't').replace('__SHELL__', '[]').replace('__FRESH__', '[]');
  const cap = cacheMax ? src.replace('const IMG_MAX_ENTRIES = 400;', `const IMG_MAX_ENTRIES = ${cacheMax};`) : src;
  const fetched = [];
  const self = { registration: { scope: 'http://app.test/' }, addEventListener: (t, f) => { listeners[t] = f; }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  const ctx = { self, caches, location: { origin: 'http://app.test' }, URL, Response, Promise, setTimeout, console, Date, fetch: async (req) => { fetched.push(req.url ?? req); return ctx.__next(req); } };
  vm.runInNewContext(cap, ctx);
  const send = async (url, init = {}) => {
    const req = { url, method: 'GET', destination: 'image', mode: 'no-cors', ...init };
    let p; const waits = [];
    listeners.fetch({ request: req, respondWith: (x) => { p = x; }, waitUntil: (x) => waits.push(x) });
    const res = p ? await p : undefined;
    await Promise.all(waits);
    return res;
  };
  return { ctx, store, send, fetched };
}
const opaque = () => ({ type: 'opaque', status: 0, ok: false, clone() { return opaque(); } });
const okImg = () => ({ type: 'cors', status: 200, ok: true, clone() { return okImg(); }, async text() { return 'x'; } });

test('SW images: cross-origin opaque response is returned AND cached; second load is served from cache without network', async () => {
  const t = loadSw(); const url = 'https://pub-abc.r2.dev/korean/recipes/a.webp';
  t.ctx.__next = async () => opaque();
  const r1 = await t.send(url);
  assert.equal(r1.type, 'opaque');
  assert.ok(t.store.get('krd-img').has(url));
  t.ctx.__next = async () => { throw new Error('offline'); };
  const r2 = await t.send(url);
  assert.equal(r2.type, 'opaque'); // offline, still served
});

test('SW images: put failure (quota) never breaks the response', async () => {
  const t = loadSw({ failPut: true });
  t.ctx.__next = async () => opaque();
  const r = await t.send('https://pub-abc.r2.dev/korean/recipes/b.webp');
  assert.equal(r.type, 'opaque');
});

test('SW images: 404 is not cached; fetch failure yields an error response, not a throw', async () => {
  const t = loadSw(); const url = 'https://pub-abc.r2.dev/korean/recipes/missing.webp';
  t.ctx.__next = async () => ({ type: 'cors', status: 404, ok: false, clone() { return this; } });
  const r = await t.send(url);
  assert.equal(r.status, 404);
  assert.ok(!t.store.get('krd-img')?.has(url));
  t.ctx.__next = async () => { throw new Error('net'); };
  assert.ok(await t.send('https://pub-abc.r2.dev/korean/recipes/other.webp'));
});

test('SW images: eviction caps the cache, serialized under concurrent loads', async () => {
  const t = loadSw({ cacheMax: 5 });
  t.ctx.__next = async () => okImg();
  await Promise.all(Array.from({ length: 12 }, (_, i) => t.send(`https://pub-abc.r2.dev/korean/ingredients/i${i}.webp`)));
  assert.ok(t.store.get('krd-img').size <= 5, `size ${t.store.get('krd-img').size}`);
});

test('SW source: no mode:cors, cap above the list size, serialized trim, opaque handled, R2 korean/ only', () => {
  const sw = read('web/sw.template.js');
  assert.ok(!/mode:\s*['"]cors['"]/.test(sw.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
  const cap = Number(sw.match(/IMG_MAX_ENTRIES = (\d+)/)[1]);
  const dict = Object.keys(readJson('data/ingredients.dictionary.json')).length;
  assert.ok(cap > dict + 100 && cap >= 300, `cap ${cap}`);
  assert.match(sw, /trimRunning/); assert.match(sw, /type === 'opaque'/); assert.match(sw, /\.r2\.dev\/korean\//);
  assert.match(sw, /pathname\.endsWith\('\/sw\.js'\)\) return/);
});

test('serve-static: .webmanifest MIME, no-cache for sw.js/index.html, immutable only for hashed assets, loopback only', async () => {
  const d = fakeDist();
  const { server, port } = await startStaticServer(d);
  try {
    const get = (p) => fetch(`http://127.0.0.1:${port}${p}`);
    const m = await get('/manifest.webmanifest');
    assert.match(m.headers.get('content-type'), /application\/manifest\+json/);
    fs.writeFileSync(path.join(d, 'sw.js'), '//');
    assert.equal((await get('/sw.js')).headers.get('cache-control'), 'no-cache');
    assert.equal((await get('/index.html')).headers.get('cache-control'), 'no-cache');
    assert.equal((await get('/')).status, 200);
    assert.match((await get('/assets/a-12345678.js')).headers.get('cache-control'), /immutable/);
    assert.equal(cacheControl('/sw.js'), 'no-cache');
    assert.equal((await get('/nope')).status, 404);
    assert.equal(server.address().address, '127.0.0.1');
    assert.throws(() => startStaticServer(d, { host: '0.0.0.0' }), /wildcard/);
  } finally { await new Promise((r) => server.close(r)); rm(d); }
});

test('main.js registers the SW only in production builds', () => {
  assert.match(read('web/src/main.js'), /import\.meta\.env\.PROD/);
});
