#!/usr/bin/env node
// One-off collector. Reads seeds.txt, skips URLs already in raw/manifest.json, waits politely between requests,
// stores raw HTML + extracted text + metadata JSON, and downloads original images.
//
//   Live (inside Docker, after the VPN gate):  node src/collect.mjs --seeds seeds.txt --out /data/raw
//   Offline dry-run (fixtures only):           node collector/src/collect.mjs --dry-run --skip-vpn
//
// Gate: the egress country must be verified as KR (South Korea) BEFORE any request to a seed host; otherwise the run aborts with no request.
// Politeness: robots.txt is obeyed. A robots disallow, HTTP 403/429, a captcha / bot challenge or a login wall is NEVER worked around:
// the URL is skipped and the reason is appended to raw/skip-log.jsonl (a captcha or 403/429 also stops further requests to that host).
//
// raw/ layout: manifest.json · skip-log.jsonl · html/<id>.html · text/<id>.txt · meta/<id>.json · images/<id>/<n>.<ext>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { parseSeeds, makeId, extractText, extractTitle, extractImageUrls, readManifest, writeManifest, isFetched, robotsAllows, detectWall, appendSkipLog } from './lib.mjs';
import { main as vpnMain } from './vpn-check.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COLLECTOR = path.resolve(HERE, '..');
const ROOT = path.resolve(COLLECTOR, '..');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36 recipe-archive-oneoff';
const LANG_HEADER = 'ko-KR,ko;q=0.9,ja;q=0.6,en;q=0.5';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function save(rawDir, id, seed, html, extra) {
  const rel = { html: `html/${id}.html`, text: `text/${id}.txt`, meta: `meta/${id}.json` };
  for (const r of Object.values(rel)) fs.mkdirSync(path.join(rawDir, path.dirname(r)), { recursive: true });
  fs.writeFileSync(path.join(rawDir, rel.html), html);
  fs.writeFileSync(path.join(rawDir, rel.text), extractText(html) + '\n');
  const meta = { url: seed.url, source_name: seed.source_name, source_tier: seed.source_tier, title: extractTitle(html), fetched_at: extra.fetched_at, http_status: extra.http_status, final_url: extra.final_url ?? seed.url, content_sha256: sha(html), mode: extra.mode };
  fs.writeFileSync(path.join(rawDir, rel.meta), JSON.stringify(meta, null, 2) + '\n');
  return rel;
}

async function downloadImages(rawDir, id, urls, fetchImage) {
  const out = [];
  let n = 0;
  for (const url of urls) {
    try {
      const { buf, ext } = await fetchImage(url);
      n++;
      const rel = `images/${id}/${n}${ext}`;
      fs.mkdirSync(path.join(rawDir, path.dirname(rel)), { recursive: true });
      fs.writeFileSync(path.join(rawDir, rel), buf);
      out.push({ url, file: rel, bytes: buf.length, sha256: sha(buf) });
    } catch (e) { out.push({ url, error: String(e?.message ?? e).slice(0, 120) }); }
  }
  return out;
}

/**
 * Core loop (exported for tests). `fetchPage(url) → {html, status, finalUrl}`; `fetchImage(url) → {buf, ext}`;
 * `robots(url) → true | false | {allowed, note}` (optional).
 * Skip reasons written to raw/skip-log.jsonl: robots-disallow · http-403 · http-429 · captcha · login-wall · host-blocked.
 * A 403/429/captcha marks that host as blocked for the rest of the run: its remaining seeds are recorded as `skipped-host-blocked`
 * without any network request, while other hosts carry on.
 * Returns stats { fetched, skipped, failed, skippedBlocked, skippedWall, blockedHosts, aborted }.
 */
export async function runCollect({ seeds, rawDir, fetchPage, fetchImage, delayMs = 0, jitterMs = 0, limit = Infinity, force = false, mode = 'live', log = console.log, robots = null, sleepFn = sleep }) {
  const manifestFile = path.join(rawDir, 'manifest.json');
  const manifest = readManifest(manifestFile);
  const stats = { fetched: 0, skipped: 0, failed: 0, skippedBlocked: 0, skippedWall: 0, blockedHosts: [], aborted: false };
  const blocked = new Set();
  const hostOf = (u) => { try { return new URL(u).host; } catch { return u; } };
  const skip = (seed, status, reason, extra = {}) => {
    manifest.entries[seed.url] = { status, reason, fetched_at: new Date().toISOString(), ...extra };
    writeManifest(manifestFile, manifest);
    appendSkipLog(rawDir, { url: seed.url, host: hostOf(seed.url), reason, ...extra });
  };
  let networkCalls = 0;
  for (const seed of seeds) {
    if (!force && isFetched(manifest, seed.url, rawDir)) { stats.skipped++; log(`  = skip (already fetched) ${seed.url}`); continue; }
    if (stats.fetched >= limit) { log(`  limit ${limit} reached`); break; }
    const host = hostOf(seed.url);
    if (blocked.has(host)) { skip(seed, 'skipped-host-blocked', 'host-blocked', { host }); stats.skippedBlocked++; log(`  - skip (host blocked) ${seed.url}`); continue; }
    if (robots) {
      const verdict = await robots(seed.url);
      const allowed = typeof verdict === 'object' && verdict !== null ? verdict.allowed : verdict;
      if (!allowed) { skip(seed, 'skipped-robots', 'robots-disallow'); stats.failed++; log(`  ! robots.txt disallows ${seed.url}`); continue; }
      if (verdict?.note) appendSkipLog(rawDir, { url: seed.url, host, reason: 'robots-note', note: verdict.note }); // e.g. robots.txt unavailable: logged, not a skip
    }
    if (networkCalls > 0 && delayMs > 0) await sleepFn(delayMs + Math.floor(Math.random() * (jitterMs + 1)));
    networkCalls++;
    const id = makeId(seed.url);
    try {
      const page = await fetchPage(seed.url);
      if (page.status === 403 || page.status === 429) {
        blocked.add(host); stats.blockedHosts.push(host);
        log(`  ✖ HTTP ${page.status} on ${seed.url} — host ${host} marked blocked; no further requests to it this run`);
        skip(seed, 'error', `http-${page.status}`, { error: `HTTP ${page.status}` });
        stats.failed++; continue;
      }
      if (page.status >= 400 || !page.html) throw new Error(`HTTP ${page.status}`);
      const wall = detectWall(page.html, page.finalUrl ?? seed.url);
      if (wall) {
        if (wall === 'captcha') { blocked.add(host); stats.blockedHosts.push(host); }
        log(`  ✖ ${wall} at ${seed.url} — skipped (no workaround attempted)${wall === 'captcha' ? `; host ${host} marked blocked` : ''}`);
        skip(seed, 'skipped-wall', wall, { http_status: page.status });
        stats.skippedWall++; continue;
      }
      const fetched_at = new Date().toISOString();
      const rel = save(rawDir, id, seed, page.html, { fetched_at, http_status: page.status, final_url: page.finalUrl, mode });
      const images = await downloadImages(rawDir, id, extractImageUrls(page.html, page.finalUrl ?? seed.url), fetchImage);
      manifest.entries[seed.url] = { id, status: 'ok', fetched_at, ...rel, images };
      stats.fetched++;
      log(`  + ${seed.url}  (${images.filter((i) => i.file).length} image(s))`);
    } catch (e) {
      manifest.entries[seed.url] = { status: 'error', error: String(e?.message ?? e).slice(0, 160), fetched_at: new Date().toISOString() };
      appendSkipLog(rawDir, { url: seed.url, host, reason: 'error', error: manifest.entries[seed.url].error });
      stats.failed++;
      log(`  ✖ ${seed.url}: ${manifest.entries[seed.url].error}`);
    }
    writeManifest(manifestFile, manifest);
  }
  return stats;
}

/** Dry-run: serve pages & images from collector/fixtures via fixtures/index.json (no network at all). */
export function fixtureFetchers(fixturesDir) {
  const index = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'index.json'), 'utf8'));
  return {
    fetchPage: async (url) => {
      const e = index[url];
      if (!e) return { status: 404, html: '' };
      if (e.status && e.status !== 200) return { status: e.status, html: '' };
      return { status: 200, html: fs.readFileSync(path.join(fixturesDir, e.html), 'utf8'), finalUrl: e.final_url ?? url };
    },
    fetchImage: async (url) => {
      const hit = Object.values(index).flatMap((e) => Object.entries(e.images ?? {})).find(([u]) => u === url);
      if (!hit) throw new Error('no fixture image');
      return { buf: fs.readFileSync(path.join(fixturesDir, hit[1])), ext: path.extname(hit[1]) };
    },
    robots: async (url) => !(index[url]?.robots_disallow),
  };
}

async function liveFetchers() {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ args: ['--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({ userAgent: UA, locale: 'ko-KR', timezoneId: 'Asia/Seoul', extraHTTPHeaders: { 'accept-language': LANG_HEADER }, viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const robotsCache = new Map();
  return {
    close: () => browser.close(),
    fetchPage: async (url) => {
      const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      return { status: res?.status() ?? 0, html: await page.content(), finalUrl: page.url() };
    },
    fetchImage: async (url) => {
      const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': LANG_HEADER }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 15 * 1024 * 1024) throw new Error('image too large');
      const ct = r.headers.get('content-type') ?? '';
      return { buf, ext: ct.includes('png') ? '.png' : ct.includes('webp') ? '.webp' : ct.includes('avif') ? '.avif' : '.jpg' };
    },
    robots: async (url) => {
      const u = new URL(url);
      if (!robotsCache.has(u.origin)) {
        try {
          const r = await fetch(`${u.origin}/robots.txt`, { headers: { 'user-agent': UA, 'accept-language': LANG_HEADER }, signal: AbortSignal.timeout(10000) });
          robotsCache.set(u.origin, r.ok ? { text: await r.text() } : { text: '', note: `robots.txt unavailable (HTTP ${r.status}); treated as no restriction` });
        } catch { robotsCache.set(u.origin, { text: '', note: 'robots.txt unreachable; treated as no restriction' }); }
      }
      const e = robotsCache.get(u.origin);
      return { allowed: robotsAllows(e.text, u.pathname), note: e.note };
    },
  };
}

/** Runs `work` only after the VPN gate (`vpn() → exit code`) passed; otherwise returns the gate's code and never calls `work`. */
export async function gatedRun(vpn, work) {
  const code = await vpn();
  if (code !== 0) { console.error('Aborting before any collection (VPN gate: egress must be KR).'); return code; }
  return work();
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const { values: o } = parseArgs({ args: argv, options: {
    seeds: { type: 'string' }, out: { type: 'string' }, fixtures: { type: 'string', default: path.join(COLLECTOR, 'fixtures') },
    'dry-run': { type: 'boolean', default: false }, 'skip-vpn': { type: 'boolean', default: false }, force: { type: 'boolean', default: false },
    'delay-ms': { type: 'string' }, 'jitter-ms': { type: 'string' }, limit: { type: 'string' },
  } });
  const dry = o['dry-run'];
  if (o['skip-vpn'] && !dry) { console.error('REFUSED: --skip-vpn is only permitted together with --dry-run.'); return 2; }
  const seedsFile = o.seeds ?? path.join(COLLECTOR, dry ? 'fixtures/seeds.fixture.txt' : 'seeds.txt');
  const rawDir = path.resolve(o.out ?? (dry ? path.join(ROOT, 'build/collector-dryrun') : path.join(ROOT, 'raw')));
  const delayMs = Number(o['delay-ms'] ?? env.COLLECT_DELAY_MS ?? (dry ? 0 : 5000));
  const jitterMs = Number(o['jitter-ms'] ?? env.COLLECT_JITTER_MS ?? (dry ? 0 : 2500));
  const limit = Number(o.limit || env.COLLECT_LIMIT || Infinity);
  const seeds = parseSeeds(fs.readFileSync(seedsFile, 'utf8'));
  console.log(`collector: ${seeds.length} seed(s) from ${path.relative(process.cwd(), seedsFile)} → ${path.relative(process.cwd(), rawDir)} [${dry ? 'DRY-RUN: fixtures, no network' : 'LIVE'}]`);

  const vpnArgs = o['skip-vpn'] ? ['--skip-vpn', '--dry-run'] : [];
  if (dry && !o['skip-vpn']) console.log('dry-run without --skip-vpn: still verifying VPN country (use --skip-vpn for fully offline fixtures)');
  return gatedRun(() => vpnMain(vpnArgs, env), async () => {
    let fetchers, live = null;
    if (dry) fetchers = fixtureFetchers(o.fixtures);
    else fetchers = live = await liveFetchers();
    let stats;
    try {
      stats = await runCollect({ seeds, rawDir, fetchPage: fetchers.fetchPage, fetchImage: fetchers.fetchImage, delayMs, jitterMs, limit, force: o.force, mode: dry ? 'dry-run' : 'live', robots: fetchers.robots ?? null });
    } finally { await live?.close(); }
    console.log(`collector: fetched=${stats.fetched} skipped=${stats.skipped} failed=${stats.failed} skipped-host-blocked=${stats.skippedBlocked} skipped-wall=${stats.skippedWall}${stats.aborted ? ' ABORTED' : ''}`);
    if (stats.blockedHosts.length) console.log(`collector: blocked host(s) (HTTP 403/429 or captcha; reasons in ${path.relative(process.cwd(), path.join(rawDir, 'skip-log.jsonl'))}): ${stats.blockedHosts.join(', ')}`);
    if (!dry) console.log('Next: stop the VPN container → node collector/src/post-collect.mjs');
    return stats.aborted ? 3 : 0;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(await main());
