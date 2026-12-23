// Collector: dry-run, idempotence, politeness (robots / 403 / 429 / captcha / login wall + skip log), KR-egress decision, peer selection, seeds.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, tmpDir, rm, read } from './helpers.mjs';
import { runCollect, fixtureFetchers, gatedRun, main as collectMain } from '../collector/src/collect.mjs';
import { parseSeeds, robotsAllows, detectWall, readManifest } from '../collector/src/lib.mjs';
import { decide, parseCountry, main as vpnMain, EXPECT_COUNTRY } from '../collector/src/vpn-check.mjs';
import { findCountryId, pickPeers, exportLines, recommendationsUrl, main as peerMain } from '../collector/fetch-nord-kr-peer.mjs';

const FIX = path.join(ROOT, 'collector/fixtures');
const quiet = () => {};
const skipLog = (dir) => (fs.existsSync(path.join(dir, 'skip-log.jsonl')) ? fs.readFileSync(path.join(dir, 'skip-log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
const seeds = (...urls) => urls.map((url) => ({ url, source_name: 't', source_tier: 'blog' }));

test('dry-run against fixtures stores html/text/meta/images and is idempotent', async () => {
  const raw = tmpDir();
  try {
    const f = fixtureFetchers(FIX);
    const s = parseSeeds(read('collector/fixtures/seeds.fixture.txt'));
    assert.equal(s.length, 4); // duplicate collapsed
    const a = await runCollect({ seeds: s, rawDir: raw, ...f, log: quiet });
    assert.equal(a.fetched, 3); assert.equal(a.failed, 1);
    const m = readManifest(path.join(raw, 'manifest.json'));
    const ok = Object.values(m.entries).filter((e) => e.status === 'ok');
    assert.equal(ok.length, 3);
    for (const e of ok) for (const k of ['html', 'text', 'meta']) assert.ok(fs.existsSync(path.join(raw, e[k])), e[k]);
    assert.ok(ok.some((e) => e.images.some((i) => i.file && fs.existsSync(path.join(raw, i.file)))));
    const b = await runCollect({ seeds: s, rawDir: raw, ...f, log: quiet });
    assert.equal(b.fetched, 0); assert.equal(b.skipped, 3); // already-fetched URLs are skipped
  } finally { rm(raw); }
});

test('CLI dry-run (--skip-vpn) works; --skip-vpn without --dry-run is refused', async () => {
  const raw = tmpDir();
  try {
    assert.equal(await collectMain(['--dry-run', '--skip-vpn', '--out', raw]), 0);
    assert.equal(await collectMain(['--skip-vpn', '--out', raw]), 2);
  } finally { rm(raw); }
});

test('robots-disallow is skipped without a request and logged with its reason', async () => {
  const raw = tmpDir(); let calls = 0;
  try {
    const st = await runCollect({ seeds: seeds('https://a.example/x'), rawDir: raw, fetchPage: async () => { calls++; return { status: 200, html: '<p>x</p>' }; }, fetchImage: async () => { throw new Error('n/a'); }, robots: async () => false, log: quiet });
    assert.equal(calls, 0); assert.equal(st.fetched, 0);
    assert.equal(skipLog(raw)[0].reason, 'robots-disallow');
  } finally { rm(raw); }
});

for (const code of [403, 429]) {
  test(`HTTP ${code} marks the host blocked: later URLs of that host are not requested, other hosts continue`, async () => {
    const raw = tmpDir(); const requested = [];
    try {
      const fetchPage = async (u) => { requested.push(u); return u.includes('blocked.example') && requested.filter((x) => x.includes('blocked.example')).length === 1 ? { status: code, html: '' } : { status: 200, html: '<main><h1>t</h1></main>' }; };
      const st = await runCollect({ seeds: seeds('https://blocked.example/1', 'https://blocked.example/2', 'https://ok.example/1'), rawDir: raw, fetchPage, fetchImage: async () => { throw new Error('x'); }, log: quiet });
      assert.deepEqual(requested, ['https://blocked.example/1', 'https://ok.example/1']);
      assert.equal(st.fetched, 1); assert.equal(st.skippedBlocked, 1);
      const reasons = skipLog(raw).map((e) => e.reason);
      assert.ok(reasons.includes(`http-${code}`) && reasons.includes('host-blocked'));
    } finally { rm(raw); }
  });
}

test('captcha → skipped + host blocked; login wall → skipped, host stays usable; nothing is saved for them', async () => {
  const raw = tmpDir();
  try {
    const pages = { 'https://c.example/1': '<div class="g-recaptcha"></div>', 'https://c.example/2': '<main><h1>x</h1></main>', 'https://l.example/1': '<form><input type="password"></form>', 'https://l.example/2': '<main><h1>ok</h1></main>' };
    const requested = [];
    const st = await runCollect({ seeds: seeds(...Object.keys(pages)), rawDir: raw, fetchPage: async (u) => { requested.push(u); return { status: 200, html: pages[u], finalUrl: u }; }, fetchImage: async () => { throw new Error('x'); }, log: quiet });
    assert.ok(!requested.includes('https://c.example/2'));
    assert.ok(requested.includes('https://l.example/2'));
    assert.equal(st.skippedWall, 2); assert.equal(st.fetched, 1);
    const log = skipLog(raw);
    assert.ok(log.some((e) => e.reason === 'captcha') && log.some((e) => e.reason === 'login-wall'));
    assert.ok(!fs.existsSync(path.join(raw, 'html', 'c.example')));
  } finally { rm(raw); }
});

test('detectWall / robotsAllows unit behaviour', () => {
  assert.equal(detectWall('<div class="h-captcha"></div>'), 'captcha');
  assert.equal(detectWall('<p>ok</p>', 'https://x.example/member/login?next=/'), 'login-wall');
  assert.equal(detectWall('<main><h1>김치찌개</h1><p>재료</p></main>', 'https://x.example/r/1'), null);
  const robots = 'User-agent: *\nDisallow: /admin/\nDisallow: /app/\nUser-agent: dotbot\nDisallow: /\n';
  assert.equal(robotsAllows(robots, '/recipe/6857440'), true);
  assert.equal(robotsAllows(robots, '/admin/x'), false);
});

test('KR-egress decision: only KR passes; US, mixed or no answer abort', () => {
  assert.equal(EXPECT_COUNTRY, 'KR');
  assert.equal(decide([{ country: 'KR' }, { country: 'KR' }]).ok, true);
  assert.equal(decide([{ country: 'US' }]).ok, false);
  assert.equal(decide([{ country: 'JP' }, { country: 'KR' }]).ok, false);
  assert.equal(decide([{ error: 'timeout' }]).ok, false);
  assert.equal(decide([]).ok, false);
  assert.equal(parseCountry('kr\n'), 'KR'); assert.equal(parseCountry('{"country_code":"KR"}'), 'KR'); assert.equal(parseCountry('<html>'), null);
});

test('non-KR egress aborts before ANY request: work() is never called', async () => {
  let worked = false;
  const err = []; const log = [];
  const fetchImpl = async () => ({ ok: true, text: async () => 'JP' });
  const code = await gatedRun(() => vpnMain(['--endpoint', 'https://geo.example/a'], {}, { log: (m) => log.push(m), err: (m) => err.push(m) }, fetchImpl), async () => { worked = true; return 0; });
  assert.equal(code, 1); assert.equal(worked, false);
  assert.ok(err.join('\n').includes('expected KR'));
  const okCode = await gatedRun(() => vpnMain(['--endpoint', 'https://geo.example/a'], {}, { log: () => {}, err: () => {} }, async () => ({ ok: true, text: async () => 'KR' })), async () => { worked = true; return 0; });
  assert.equal(okCode, 0); assert.equal(worked, true);
});

test('collector source: KR gate precedes playwright import; ko-KR locale; politeness reasons present', () => {
  const src = read('collector/src/collect.mjs');
  const calls = [...src.matchAll(/liveFetchers\(\)/g)].map((m) => m.index);
  assert.equal(calls.length, 2); // definition + a single call site
  assert.ok(calls[1] > src.indexOf('return gatedRun(')); // the only call is inside the gated work callback
  assert.ok(!/^import .*playwright/m.test(src)); // playwright is only imported dynamically, after the gate
  assert.match(src, /locale: 'ko-KR'/); assert.match(src, /Asia\/Seoul/);
  for (const r of ['robots-disallow', 'http-', 'captcha', 'login-wall', 'host-blocked']) assert.ok(src.includes(r), r);
});

test('NordVPN peer fetcher: KR only, online only, valid key, public values only', () => {
  const pk = 'A'.repeat(43) + '=';
  const srv = (host, cc, status = 'online', key = pk) => ({ hostname: host, station: '203.0.113.7', status, load: 10, locations: [{ country: { code: cc } }], technologies: [{ identifier: 'wireguard_udp', metadata: [{ name: 'public_key', value: key }] }] });
  assert.equal(findCountryId([{ id: 1, code: 'US' }, { id: 114, code: 'KR' }]), 114);
  assert.match(recommendationsUrl(114), /country_id\]=114/);
  const peers = pickPeers([srv('kr1', 'KR'), srv('us1', 'US'), srv('kr2', 'KR', 'offline'), srv('kr3', 'KR', 'online', 'bad'), srv('kr4', 'KR')], 'kr4');
  assert.deepEqual(peers.map((p) => p.hostname), ['kr4', 'kr1']);
  const lines = exportLines(peers[0]).join('\n');
  assert.match(lines, /VPN_ENDPOINT_IP='203\.0\.113\.7'/); assert.ok(!/PRIVATE/i.test(lines));
});
test('peer fetcher main: exits 1 when KR is absent or has no peer', async () => {
  const io = { log: () => {}, err: () => {} };
  assert.equal(await peerMain([], io, async () => [{ id: 1, code: 'US' }]), 1);
  assert.equal(await peerMain([], io, async (u) => (u.includes('countries') ? [{ id: 9, code: 'KR' }] : [])), 1);
  const out = []; const pk = 'B'.repeat(43) + '=';
  const code = await peerMain(['--export'], { log: (l) => out.push(l), err: () => {} }, async (u) => (u.includes('countries') ? [{ id: 9, code: 'KR' }] : [{ hostname: 'kr9', station: '198.51.100.2', status: 'online', locations: [{ country: { code: 'KR' } }], technologies: [{ identifier: 'wireguard_udp', metadata: [{ name: 'public_key', value: pk }] }] }]));
  assert.equal(code, 0); assert.ok(out.some((l) => l.startsWith('export WIREGUARD_PUBLIC_KEY=')));
});

test('seeds.txt: parses, no duplicates, https only, hosts decidable', async () => {
  const s = parseSeeds(read('collector/seeds.txt'));
  assert.ok(s.length >= 55);
  assert.equal(new Set(s.map((x) => x.url)).size, s.length);
  assert.ok(s.every((x) => x.url.startsWith('https://')));
  const { sourceKindOfHost } = await import('../web/src/source-kind.js');
  for (const x of s) assert.ok(sourceKindOfHost(new URL(x.url).hostname), x.url);
});

test('compose / Dockerfile: korean-recipes names, no secrets, shared gluetun image, KR timezone', () => {
  const c = read('collector/docker-compose.yml');
  assert.match(c, /^name: korean-recipes$/m);
  for (const n of ['korean-recipes-collector-host', 'korean-recipes-gluetun', 'korean-recipes-collector-gluetun', 'korean-recipes-collector:local']) assert.ok(c.includes(n), n);
  assert.ok(!/chinese|italian/i.test(c.replace(/#.*$/gm, '')));
  assert.match(c, /TZ: Asia\/Seoul/);
  assert.ok(!/WIREGUARD_PRIVATE_KEY:\s*[A-Za-z0-9+/=]{20,}/.test(c));
  assert.match(read('collector/Dockerfile'), /LABEL project="korean-recipes"/);
  assert.match(read('collector/.env.example'), /__PLACEHOLDER_/);
});
