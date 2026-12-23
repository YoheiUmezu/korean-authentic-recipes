#!/usr/bin/env node
// Fetch a LIVE South Korea (KR) WireGuard peer (endpoint IP + server PUBLIC key) from NordVPN's public API (no auth, no account).
// gluetun's bundled NordVPN server list can be stale, so we pin gluetun to a current peer via custom WireGuard.
// Outputs ONLY public server info — never any private key. This script does NOT connect to anything.
// The country id is looked up at run time from the public countries endpoint (nothing is hard-coded).
//
//   node collector/fetch-nord-kr-peer.mjs                                    # human-readable list of candidates
//   eval "$(node collector/fetch-nord-kr-peer.mjs --export)"                  # shell exports for docker compose
//   node collector/fetch-nord-kr-peer.mjs --prefer kr90.nordvpn.com --export
const BASE = 'https://api.nordvpn.com/v1';
const COUNTRIES_API = `${BASE}/servers/countries`;
export const EXPECT_COUNTRY = 'KR';

export function findCountryId(countries, code = EXPECT_COUNTRY) {
  const hit = (countries ?? []).find((c) => String(c.code).toUpperCase() === code);
  return hit?.id ?? null;
}

export const recommendationsUrl = (countryId) =>
  `${BASE}/servers/recommendations?filters[country_id]=${encodeURIComponent(countryId)}&filters[servers_technologies][identifier]=wireguard_udp&limit=200`;

/** Pure: keep only ONLINE servers whose location country is KR and that expose a WireGuard public key. */
export function pickPeers(servers, prefer, expect = EXPECT_COUNTRY) {
  const peers = [];
  for (const s of servers ?? []) {
    const country = s.locations?.[0]?.country?.code;
    const tech = (s.technologies ?? []).find((t) => t.identifier === 'wireguard_udp');
    const pk = tech?.metadata?.find((m) => m.name === 'public_key')?.value;
    if (country !== expect || s.status !== 'online' || !s.station || !pk) continue;
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(s.station) || !/^[A-Za-z0-9+/]{43}=$/.test(pk)) continue;
    peers.push({ hostname: s.hostname, ip: s.station, publicKey: pk, load: s.load ?? null, country });
  }
  if (prefer) peers.sort((a, b) => (b.hostname === prefer) - (a.hostname === prefer));
  return peers;
}

/** Pure: shell export lines for the chosen peer (public values only). */
export function exportLines(p) {
  return [`export NORD_PEER_HOST='${p.hostname}'`, `export VPN_ENDPOINT_IP='${p.ip}'`, `export VPN_ENDPOINT_PORT='51820'`, `export WIREGUARD_PUBLIC_KEY='${p.publicKey}'`];
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`NordVPN API HTTP ${res.status}`);
  return res.json();
}

export async function main(argv = process.argv.slice(2), io = { log: console.log, err: console.error }, fetchJson = getJson) {
  const prefer = argv.includes('--prefer') ? argv[argv.indexOf('--prefer') + 1] : process.env.NORD_PREFER_HOST || '';
  let id;
  try { id = findCountryId(await fetchJson(COUNTRIES_API)); } catch (e) { io.err(String(e.message ?? e)); return 1; }
  if (id == null) { io.err('South Korea not found in the NordVPN countries list'); return 1; }
  let servers;
  try { servers = await fetchJson(recommendationsUrl(id)); } catch (e) { io.err(String(e.message ?? e)); return 1; }
  const peers = pickPeers(servers, prefer);
  if (!peers.length) { io.err('No online South Korea WireGuard peer found'); return 1; }
  if (argv.includes('--export')) exportLines(peers[0]).forEach((l) => io.log(l));
  else for (const q of peers.slice(0, 8)) io.log(`${q.hostname}\t${q.ip}\tload=${q.load}\t${q.publicKey}`);
  return 0;
}
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) process.exit(await main());
