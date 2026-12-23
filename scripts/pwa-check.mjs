// End-to-end PWA check (needs a prior `vite build web`): serves a temp copy of web/dist on 127.0.0.1 with the image base on a second
// local origin (cross-origin, no CORS headers — like R2), then verifies with Playwright: manifest loads, the service worker
// registers/controls, IMAGES STILL DISPLAY with the SW active (opaque cross-origin responses), and an offline reload still shows
// the list, the cached images and a dish's details. Stops the servers on exit. No external network is used.
import { chromium } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { startLocalDist } from './local-dist.mjs';

const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web/dist');
const site = await startLocalDist(dist);
const base = site.appUrl;
// A persistent profile gets a normal storage quota. An in-memory context has a small one, and opaque (no-CORS) images are
// padded to several MB each in Cache Storage, so some puts failed at random there.
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'krd-prof-'));
let failed = false;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failed = true; };
const loadedImages = async (page) => {
  // images are loading="lazy": scroll every card into view first so the whole list has been requested
  await page.evaluate(async () => { for (const el of document.querySelectorAll('.card__media img')) { el.scrollIntoView(); await new Promise((r) => setTimeout(r, 40)); } window.scrollTo(0, 0); });
  await page.waitForTimeout(600);
  return page.evaluate(() => {
  const imgs = [...document.querySelectorAll('.card__media img')];
  return { total: imgs.length, loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length, srcs: imgs.slice(0, 2).map((i) => i.currentSrc) };
  });
};

try {
  const ctx = await chromium.launchPersistentContext(profile, { viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForSelector('html[data-ready="true"]');

  const href = await page.getAttribute('link[rel=manifest]', 'href');
  const mf = await (await page.request.get(new URL(href, base).href)).json();
  check(mf.name === '韓国料理辞典' && mf.display === 'standalone' && mf.lang === 'ja' && mf.start_url === '/' && mf.scope === '/', `manifest loaded (${mf.name}, ${mf.display}, ${mf.icons.length} icons)`);
  check(mf.icons.some((i) => i.purpose === 'maskable' && i.sizes === '512x512') && mf.icons.some((i) => i.purpose === 'any' && i.sizes === '192x192'), 'manifest has any + maskable icons (192/512)');
  const iconOk = await Promise.all(mf.icons.map(async (i) => (await page.request.get(new URL(i.src, base).href)).ok()));
  check(iconOk.every(Boolean), 'all manifest icons respond 200');

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('html[data-ready="true"]');
  const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return { active: r?.active?.state, controlled: !!navigator.serviceWorker.controller, scope: r?.scope }; });
  check(sw.active === 'activated' && sw.controlled, `service worker active & controlling (${sw.scope})`);
  const cacheNames = await page.evaluate(() => caches.keys());
  check(cacheNames.some((n) => n.startsWith('krd-shell-')) && cacheNames.includes('krd-fresh'), `caches: ${cacheNames.join(', ')}`);

  const online = await page.locator('#cards > li').count();
  check(online > 0, `online: ${online} dishes listed`);
  await page.waitForTimeout(800);
  const imgsOnline = await loadedImages(page);
  check(imgsOnline.total > 0 && imgsOnline.loaded === imgsOnline.total, `images display with the SW active, cross-origin (${imgsOnline.loaded}/${imgsOnline.total}; e.g. ${imgsOnline.srcs[0]})`);
  check(imgsOnline.srcs.every((s) => s.startsWith(site.mediaBase + '/korean/')), 'image URLs are base + korean/… keys');
  await page.waitForTimeout(500);
  const imgCache = await page.evaluate(async () => { try { return (await (await caches.open('krd-img')).keys()).length; } catch { return -1; } });
  check(imgCache > 0, `runtime image cache filled (${imgCache} entries)`);

  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('html[data-ready="true"]', { timeout: 10000 });
  const offline = await page.locator('#cards > li').count();
  check(offline === online && offline > 0, `offline reload: ${offline} dishes listed`);
  await page.waitForTimeout(800);
  const imgsOffline = await loadedImages(page);
  check(imgsOffline.total > 0 && imgsOffline.loaded === imgsOffline.total, `offline: cached images still display (${imgsOffline.loaded}/${imgsOffline.total})`);
  const toggle = page.locator('#cards > li').first().locator('button[aria-expanded]').first();
  await toggle.click();
  const detail = page.locator('#cards > li').first();
  check(await detail.locator('ol, ul').count() > 0 && (await toggle.getAttribute('aria-expanded')) === 'true', 'offline: first dish detail opens (ingredients/steps rendered)');
  await ctx.close();
} finally {
  fs.rmSync(profile, { recursive: true, force: true });
  await site.close();
}
console.log(failed ? 'PWA check FAILED' : 'PWA check OK');
process.exit(failed ? 1 : 0);
