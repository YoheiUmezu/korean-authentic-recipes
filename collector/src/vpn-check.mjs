#!/usr/bin/env node
// Verify the public egress country is South Korea (KR) BEFORE any scraping. Aborts (non-zero) otherwise: not a single request to a seed host is made.
//
//   node collector/src/vpn-check.mjs [--expect KR] [--endpoint URL ...]
//   node collector/src/vpn-check.mjs --skip-vpn --dry-run      (ONLY allowed together with --dry-run)
//
// Exit codes: 0 verified · 1 not KR / unverifiable / endpoints disagree · 2 refused (bad usage, e.g. --skip-vpn without --dry-run)
// Only the country code is printed — never the IP address.
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

export const EXPECT_COUNTRY = 'KR';
export const DEFAULT_ENDPOINTS = ['https://ipinfo.io/country', 'https://ipwho.is/', 'https://ipapi.co/country/'];

export function parseCountry(body) {
  const t = String(body ?? '').trim();
  if (/^[A-Za-z]{2}$/.test(t)) return t.toUpperCase();
  try {
    const j = JSON.parse(t);
    const c = j.country ?? j.country_code ?? j.country_iso ?? j.countryCode;
    if (typeof c === 'string' && /^[A-Za-z]{2}$/.test(c.trim())) return c.trim().toUpperCase();
  } catch { /* not JSON */ }
  return null;
}

export async function lookupCountry(endpoints, { fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  const results = [];
  for (const url of endpoints) {
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'curl/8', accept: 'text/plain,application/json' } });
      if (!res.ok) { results.push({ url, error: `HTTP ${res.status}` }); continue; }
      const country = parseCountry(await res.text());
      results.push(country ? { url, country } : { url, error: 'unparseable response' });
    } catch (e) {
      results.push({ url, error: e?.name === 'TimeoutError' ? 'timeout' : 'unreachable' });
    }
  }
  return results;
}

/** Pure decision logic (testable): ok only if ≥1 endpoint answered and every answer equals `expect` (KR). */
export function decide(results, expect = EXPECT_COUNTRY) {
  const answered = results.filter((r) => r.country);
  if (!answered.length) return { ok: false, reason: 'no geolocation endpoint answered — cannot verify VPN' };
  const countries = [...new Set(answered.map((r) => r.country))];
  if (countries.length > 1) return { ok: false, reason: `endpoints disagree (${countries.join(' / ')})`, countries };
  if (countries[0] !== expect) return { ok: false, reason: `egress country is ${countries[0]}, expected ${expect} — connect NordVPN to a South Korea server`, countries };
  return { ok: true, countries, answered: answered.length };
}

export async function main(argv = process.argv.slice(2), env = process.env, io = { log: console.log, err: console.error }, fetchImpl = fetch) {
  const { values: o } = parseArgs({ args: argv, options: {
    expect: { type: 'string', default: EXPECT_COUNTRY },
    endpoint: { type: 'string', multiple: true },
    'skip-vpn': { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
  } });
  if (o['skip-vpn']) {
    if (!o['dry-run']) { io.err('REFUSED: --skip-vpn is only permitted together with --dry-run (offline fixtures). Real collection requires a verified KR exit.'); return 2; }
    io.log('VPN check SKIPPED (dry-run against local fixtures; no network traffic).');
    return 0;
  }
  const endpoints = o.endpoint?.length ? o.endpoint : env.VPN_CHECK_ENDPOINTS ? env.VPN_CHECK_ENDPOINTS.split(',').map((s) => s.trim()).filter(Boolean) : DEFAULT_ENDPOINTS;
  const results = await lookupCountry(endpoints, { fetchImpl });
  const d = decide(results, o.expect.toUpperCase());
  for (const r of results) io.log(`  ${new URL(r.url).host}: ${r.country ?? `(${r.error})`}`);
  if (!d.ok) { io.err(`✖ VPN check FAILED: ${d.reason}`); io.err('  Aborting: no scraping will be performed.'); return 1; }
  io.log(`✔ VPN check passed: egress country ${o.expect.toUpperCase()} (${d.answered} endpoint(s) agree)`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(await main());
