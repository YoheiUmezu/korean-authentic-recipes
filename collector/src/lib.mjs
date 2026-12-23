// Shared collector helpers (no network).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as cheerio from 'cheerio';

/** Parse seeds.txt → [{ url, source_name, source_tier }]. Duplicates removed, order preserved. Comment lines (incl. commented-out URLs) are ignored. */
export function parseSeeds(text) {
  const seeds = [];
  const seen = new Set();
  let meta = { source_name: '', source_tier: 'blog' };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#!')) {
      const src = line.match(/source=(.*?)(?:\s+tier=|$)/);
      const tier = line.match(/tier=(\S+)/);
      meta = { source_name: src ? src[1].trim() : meta.source_name, source_tier: tier ? tier[1] : meta.source_tier };
      continue;
    }
    if (line.startsWith('#')) continue;
    if (!/^https?:\/\/\S+$/.test(line)) continue;
    if (seen.has(line)) continue;
    seen.add(line);
    seeds.push({ url: line, ...meta });
  }
  return seeds;
}

export function makeId(url) {
  const u = new URL(url);
  const base = `${u.hostname}${u.pathname}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
  return `${base}-${crypto.createHash('sha1').update(url).digest('hex').slice(0, 8)}`;
}

export function extractText(html) {
  const $ = cheerio.load(html);
  $('script, style, noscript, nav, footer, header, form, iframe, svg').remove();
  const root = $('article').first().length ? $('article').first() : $('main').first().length ? $('main').first() : $('body');
  return root.text().replace(/[ \t\f\v ]+/g, ' ').replace(/\s*\n\s*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function extractTitle(html) {
  const $ = cheerio.load(html);
  return ($('h1').first().text() || $('meta[property="og:title"]').attr('content') || $('title').text() || '').replace(/\s+/g, ' ').trim();
}

/** Original image URLs: JSON-LD Recipe.image, og:image. Absolute https URLs only (resolved against pageUrl). */
export function extractImageUrls(html, pageUrl, max = 3) {
  const $ = cheerio.load(html);
  const urls = [];
  const add = (u) => { if (u) { try { urls.push(new URL(u, pageUrl).href); } catch { /* ignore */ } } };
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const walk = (n) => {
        if (!n || typeof n !== 'object') return;
        if (Array.isArray(n)) return n.forEach(walk);
        if (n.image) (Array.isArray(n.image) ? n.image : [n.image]).forEach((i) => add(typeof i === 'string' ? i : i?.url));
        if (n['@graph']) walk(n['@graph']);
      };
      walk(JSON.parse($(el).contents().text()));
    } catch { /* ignore broken JSON-LD */ }
  });
  add($('meta[property="og:image"]').attr('content'));
  return [...new Set(urls)].filter((u) => u.startsWith('https://')).slice(0, max);
}

export function readManifest(file) {
  if (!fs.existsSync(file)) return { version: 1, entries: {} };
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Atomic write (tmp + rename) with sorted entries → stable diffs, no half-written manifest on crash. */
export function writeManifest(file, manifest) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const sorted = { version: 1, entries: Object.fromEntries(Object.keys(manifest.entries).sort().map((k) => [k, manifest.entries[k]])) };
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(sorted, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

/** An entry counts as "already fetched" only if it succeeded and its files still exist. */
export function isFetched(manifest, url, rawDir) {
  const e = manifest.entries[url];
  return Boolean(e && e.status === 'ok' && e.html && fs.existsSync(path.join(rawDir, e.html)));
}

/** Minimal robots.txt check for User-agent: * (Disallow prefixes, Allow overrides by longest match). */
export function robotsAllows(robotsTxt, pathname) {
  let applies = false;
  const rules = [];
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) { continue; }
    const k = m[1].toLowerCase();
    if (k === 'user-agent') applies = m[2].trim() === '*';
    else if (applies && (k === 'disallow' || k === 'allow') && m[2].trim()) rules.push({ allow: k === 'allow', prefix: m[2].trim() });
  }
  let best = null;
  for (const r of rules) if (pathname.startsWith(r.prefix) && (!best || r.prefix.length > best.prefix.length)) best = r;
  return best ? best.allow : true;
}

/**
 * Detects a wall the collector must NOT work around: a captcha / bot challenge or a login wall.
 * Returns 'captcha' | 'login-wall' | null. The collector only records the reason and moves on — it never solves or bypasses anything.
 */
export function detectWall(html, finalUrl = '') {
  const h = String(html ?? '');
  if (/g-recaptcha|h-captcha|hcaptcha|cf-turnstile|cf-challenge|captcha[-_]?(?:container|challenge|image)|보안\s*문자|자동\s*입력\s*방지|로봇이\s*아닙니다|비정상적인\s*접근|Access Denied|Just a moment\.\.\./i.test(h)) return 'captcha';
  const u = String(finalUrl ?? '');
  if (/\/(?:login|signin|sign-in|member\/login)(?:[/?#]|$)|nid\.naver\.com\/nidlogin|accounts\.[a-z.]+\/(?:login|signin)/i.test(u)) return 'login-wall';
  const $ = cheerio.load(h);
  if ($('input[type="password"]').length && $('body').text().replace(/\s+/g, ' ').length < 2500) return 'login-wall';
  if (/로그인(?:이|을)\s*(?:필요|해\s*주세요|하셔야)|로그인\s*후\s*(?:이용|확인|열람)/.test($('body').text()) && $('body').text().length < 4000) return 'login-wall';
  return null;
}

/** Append one JSON line to raw/skip-log.jsonl: why a URL was skipped (robots / HTTP 403·429 / captcha / login wall …). */
export function appendSkipLog(rawDir, entry) {
  fs.mkdirSync(rawDir, { recursive: true });
  fs.appendFileSync(path.join(rawDir, 'skip-log.jsonl'), JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
}
