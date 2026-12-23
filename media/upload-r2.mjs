#!/usr/bin/env node
// Idempotent Cloudflare R2 uploader (S3-compatible API) for the 韓国 project.
//
// SHARED BUCKET SAFETY: the bucket (italian-recipe) and its public URL are shared with the Italian project (objects at the top level:
// recipes/…, ingredients/…, fallbacks/…) and the Chinese project (chinese/…). This uploader therefore
//   * only accepts keys that start with "korean/" (and match korean/(recipes|ingredients|fallbacks)/<name>.webp);
//     ANY other key makes the whole run refuse before a single request is made (exit 3);
//   * has NO remove operation at all (put / head only) — it can add or overwrite korean/* objects, nothing else;
//   * defaults to --dry-run.
//
//   node media/upload-r2.mjs --dry-run            (DEFAULT: no network, lists what would be uploaded)
//   node media/upload-r2.mjs --local-out <dir>    copy to a local directory for preview (no network)
//   node media/upload-r2.mjs --live               real upload; needs R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
//                                                 R2_SECRET_ACCESS_KEY, R2_BUCKET in the environment
//   node media/upload-r2.mjs --wrangler [--bucket italian-recipe] [--concurrency 6] [--base-url https://pub-620dfbea37484e3db86c6b716f7f07d8.r2.dev]
//                                                 real upload via the logged-in `wrangler` CLI (bucket falls back to R2_BUCKET_NAME)
//
// Idempotency: key = relative path under web/public/media. Each object carries metadata sha256 + size.
// A HEAD request is made first; the object is skipped when sha256 metadata (or ContentLength+ETag md5) matches.
// Credential values are never printed or logged.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const KEY_PREFIX = 'korean/';
export const KEY_RE = /^korean\/(?:recipes|ingredients|fallbacks)\/[a-z0-9]+(?:-[a-z0-9]+)*\.webp$/;
export const DEFAULT_BUCKET = 'italian-recipe';
export const DEFAULT_PUBLIC_URL = 'https://pub-620dfbea37484e3db86c6b716f7f07d8.r2.dev';
const REQUIRED_ENV = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'];

export function listMedia(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.webp')) {
        const buf = fs.readFileSync(p);
        out.push({ key: path.relative(dir, p).split(path.sep).join('/'), file: p, size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex'), md5: crypto.createHash('md5').update(buf).digest('hex') });
      }
    }
  };
  walk(dir);
  return out;
}

/** Keys that are NOT allowed to be uploaded (anything outside korean/…). Empty array = OK. */
export function offendingKeys(items) {
  return items.filter((it) => !it.key.startsWith(KEY_PREFIX) || !KEY_RE.test(it.key)).map((it) => it.key);
}

export function missingEnv(env = process.env) {
  return REQUIRED_ENV.filter((k) => !env[k]);
}

/** Decide skip/upload given HEAD result (null = not found). */
export function needsUpload(item, head) {
  if (!head) return 'new';
  if (head.metadata?.sha256 === item.sha256) return null;
  if (head.contentLength === item.size && String(head.etag ?? '').replace(/"/g, '') === item.md5) return null;
  return 'changed';
}

export function copyLocal(items, outDir) {
  let copied = 0, skipped = 0;
  for (const it of items) {
    const dest = path.join(outDir, it.key);
    if (fs.existsSync(dest) && fs.statSync(dest).size === it.size && fs.readFileSync(dest).equals(fs.readFileSync(it.file))) { skipped++; continue; }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(it.file, dest);
    copied++;
  }
  return { copied, skipped };
}

async function liveUpload(items, env, log) {
  const { S3Client, HeadObjectCommand, PutObjectCommand } = await import('@aws-sdk/client-s3');
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
  });
  const stats = { uploaded: 0, skipped: 0, failed: 0 };
  for (const it of items) {
    try {
      let head = null;
      try {
        const h = await client.send(new HeadObjectCommand({ Bucket: env.R2_BUCKET, Key: it.key }));
        head = { contentLength: h.ContentLength, etag: h.ETag, metadata: h.Metadata };
      } catch (e) {
        if (!(e?.$metadata?.httpStatusCode === 404 || e?.name === 'NotFound')) throw e;
      }
      const why = needsUpload(it, head);
      if (!why) { stats.skipped++; log(`  = skip     ${it.key}`); continue; }
      await client.send(new PutObjectCommand({
        Bucket: env.R2_BUCKET, Key: it.key, Body: fs.readFileSync(it.file), ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable', Metadata: { sha256: it.sha256 },
      }));
      stats.uploaded++;
      log(`  ↑ ${why.padEnd(8)} ${it.key}`);
    } catch (e) {
      stats.failed++;
      log(`  ✖ failed   ${it.key}: ${e?.name ?? 'Error'}`); // never print e.message (could echo request details)
    }
  }
  return stats;
}

/** Upload via the authenticated `wrangler` CLI (no S3 keys needed). Idempotent: skips objects whose public URL already serves identical bytes. */
async function wranglerUpload(items, o, env, log) {
  const { spawn } = await import('node:child_process');
  const bucket = o.bucket || env.R2_BUCKET_NAME || env.R2_BUCKET || DEFAULT_BUCKET;
  if (!bucket) { log('refusing wrangler upload: bucket not given (--bucket or R2_BUCKET_NAME)'); return { uploaded: 0, skipped: 0, failed: 1 }; }
  const base = (o['base-url'] || env.R2_BASE_URL || DEFAULT_PUBLIC_URL).replace(/\/$/, '');
  const stats = { uploaded: 0, skipped: 0, failed: 0 };
  const put = (it) => new Promise((resolve) => {
    const child = spawn('wrangler', ['r2', 'object', 'put', `${bucket}/${it.key}`, '--file', it.file, '--content-type', 'image/webp', '--cache-control', 'public, max-age=31536000', '--remote'], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => resolve({ code, err }));
    child.on('error', () => resolve({ code: -1, err: 'spawn failed' }));
  });
  const same = async (it) => {
    if (!base) return false;
    try {
      const r = await fetch(`${base}/${it.key}`, { method: 'GET', signal: AbortSignal.timeout(15000), headers: { 'cache-control': 'no-cache' } });
      if (r.status !== 200) return false;
      const buf = Buffer.from(await r.arrayBuffer());
      return crypto.createHash('sha256').update(buf).digest('hex') === it.sha256;
    } catch { return false; }
  };
  let idx = 0;
  const worker = async () => {
    while (idx < items.length) {
      const it = items[idx++];
      if (await same(it)) { stats.skipped++; log(`  = skip     ${it.key}`); continue; }
      const r = await put(it);
      if (r.code === 0) { stats.uploaded++; log(`  ↑ uploaded ${it.key}`); }
      else { stats.failed++; log(`  ✖ failed   ${it.key} (exit ${r.code})`); }
    }
  };
  const n = Math.max(1, Math.min(16, Number(o.concurrency) || 6));
  await Promise.all(Array.from({ length: n }, worker));
  return stats;
}

export async function main(argv = process.argv.slice(2), env = process.env, log = console.log) {
  const { values: o } = parseArgs({ args: argv, options: {
    dir: { type: 'string', default: path.join(ROOT, 'web/public/media') },
    'dry-run': { type: 'boolean', default: false },
    live: { type: 'boolean', default: false },
    'local-out': { type: 'string' },
    wrangler: { type: 'boolean', default: false },
    bucket: { type: 'string' },
    concurrency: { type: 'string', default: '6' },
    'base-url': { type: 'string' },
  } });
  if (!fs.existsSync(o.dir)) { log(`media directory not found: ${o.dir} (run media/generate.mjs first)`); return 1; }
  const items = listMedia(o.dir);
  const bad = offendingKeys(items);
  if (bad.length) {
    log(`REFUSED: ${bad.length} key(s) are outside korean/ (the bucket is shared with the Italian and Chinese projects). Nothing was uploaded.`);
    for (const k of bad.slice(0, 10)) log(`  not allowed: ${k}`);
    return 3;
  }
  const bytes = items.reduce((a, i) => a + i.size, 0);
  if (o.wrangler && !o['dry-run']) {
    log(`WRANGLER upload (${items.length} objects, concurrency ${o.concurrency})`);
    const s = await wranglerUpload(items, o, env, log);
    log(`done: uploaded=${s.uploaded} skipped=${s.skipped} failed=${s.failed}`);
    return s.failed ? 1 : 0;
  }
  if (o['local-out']) {
    const r = copyLocal(items, path.resolve(o['local-out']));
    log(`local-out: ${r.copied} copied, ${r.skipped} unchanged → ${o['local-out']} (no network)`);
    return 0;
  }
  if (!o.live || o['dry-run']) {
    log(`target bucket: ${env.R2_BUCKET || DEFAULT_BUCKET} · public URL: ${DEFAULT_PUBLIC_URL} · allowed key prefix: ${KEY_PREFIX}`);
    log(`DRY RUN (no network calls). ${items.length} object(s), ${(bytes / 1024).toFixed(0)} KiB would be considered:`);
    for (const it of items) log(`  would upload  ${it.key}  (${it.size} B, sha256 ${it.sha256.slice(0, 12)}…)`);
    const miss = missingEnv(env);
    log(miss.length ? `env check: missing ${miss.join(', ')} (required for --live)` : 'env check: all R2_* variables are set (values not shown)');
    log('Use --live to perform the real upload. Existing identical objects are skipped via HEAD + sha256 metadata.');
    return 0;
  }
  const miss = missingEnv(env);
  if (miss.length) { log(`refusing live upload: missing environment variables: ${miss.join(', ')}`); return 2; }
  log(`LIVE upload to bucket "${env.R2_BUCKET}" (${items.length} objects)`);
  const s = await liveUpload(items, env, log);
  log(`done: uploaded=${s.uploaded} skipped=${s.skipped} failed=${s.failed}`);
  return s.failed ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(await main());
