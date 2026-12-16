// Local model hosts: Anthropic-compatible servers (PolyStrata, LiteLLM, ...) on this PC or the local network.
// Settings → Accounts → Local model host. Bots run on a local host only while it answers; when none is up they use Claude.
//   - local_model_url: the host you picked. Used whenever it is up.
//   - local_model_auto ('1' = on, the default): when your host is down or none is picked, use any host the scan found that is up.
// A background check every minute keeps activeLocalUrl() current, so runner.js can read it without waiting on the network.
import os from 'node:os';
import { getSetting } from './db.js';

export const SCAN_PORTS = [8080, 4000, 8000, 11434, 1234];
const PROBE_MS = 900, CONCURRENCY = 96, CHECK_EVERY = 60_000, RESCAN_EVERY = 15 * 60_000;

const state = { active: '', found: [], scannedAt: 0, scanning: null, up: new Map() }; // up: url -> boolean (last check)
export const trimUrl = (u) => String(u || '').trim().replace(/\/+$/, '');
const configured = () => trimUrl(getSetting('local_model_url', 'NIMBUS_LOCAL_MODEL_URL'));
const autoOn = () => String(getSetting('local_model_auto') ?? '1') !== '0';

// Does this URL serve Anthropic-style models? It must list models at /v1/models and have a /v1/messages route:
// an empty POST there gets a 4xx error from a compatible server, and 404/405 from one that only speaks OpenAI.
export async function probe(url, ms = PROBE_MS) {
  url = trimUrl(url);
  try {
    const h = { 'x-api-key': 'local-model', 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
    const r = await fetch(`${url}/v1/models?limit=100`, { headers: h, signal: AbortSignal.timeout(ms) });
    if (!r.ok) return null;
    const j = await r.json().catch(() => null);
    if (!Array.isArray(j?.data)) return null;
    const m = await fetch(`${url}/v1/messages`, { method: 'POST', headers: h, body: '{}', signal: AbortSignal.timeout(ms * 3) });
    if (m.status === 404 || m.status === 405) return null;
    return { url, models: j.data.map((x) => x.id).filter(Boolean).slice(0, 50) };
  } catch { return null; }
}

// This machine's IPv4 networks as /24 ranges (a bigger network is only scanned around this machine's own address).
export function localSubnets(ifaces = os.networkInterfaces()) {
  const out = new Set();
  for (const list of Object.values(ifaces)) for (const a of list || []) {
    if (a.family !== 'IPv4' && a.family !== 4) continue;
    if (a.internal || !/^(10|172\.(1[6-9]|2\d|3[01])|192\.168)\./.test(a.address)) continue;
    out.add(a.address.split('.').slice(0, 3).join('.'));
  }
  return [...out];
}

// Finds every host on this PC and its /24 networks, on the usual local model ports.
export async function scan({ subnets = localSubnets(), ports = SCAN_PORTS } = {}) {
  if (state.scanning) return state.scanning;
  state.scanning = (async () => {
    const targets = ports.map((p) => `http://127.0.0.1:${p}`);
    for (const net of subnets) for (let i = 1; i < 255; i++) for (const p of ports) targets.push(`http://${net}.${i}:${p}`);
    const self = new Set(Object.values(os.networkInterfaces()).flat().map((a) => a?.address));
    const found = [];
    let next = 0;
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
      while (next < targets.length) {
        const t = targets[next++];
        const hit = await probe(t);
        if (hit) found.push(hit);
      }
    }));
    // The same server on 127.0.0.1 and on this machine's LAN address: keep the 127.0.0.1 one.
    const seen = new Set();
    state.found = found.filter((f) => {
      const u = new URL(f.url), key = (self.has(u.hostname) || u.hostname === '127.0.0.1' ? 'self' : u.hostname) + ':' + u.port;
      if (seen.has(key)) return false; seen.add(key); return true;
    }).sort((a, b) => a.url.localeCompare(b.url));
    for (const f of state.found) state.up.set(f.url, true);
    state.scannedAt = Date.now();
    pick();
    return state.found;
  })().finally(() => { state.scanning = null; });
  return state.scanning;
}

// Chooses the host runs use now: yours if it is up, else (auto on) the first found host that is up, else none (Claude).
function pick() {
  const c = configured();
  if (c && state.up.get(c)) return (state.active = c);
  if (autoOn()) { const f = state.found.find((h) => state.up.get(h.url)); if (f) return (state.active = f.url); }
  return (state.active = '');
}

// Re-checks your host and the found ones. With nothing up and auto on, scans the network again now and then.
export async function check() {
  const c = configured();
  const urls = [...new Set([c, ...state.found.map((f) => f.url)].filter(Boolean))];
  await Promise.all(urls.map(async (u) => state.up.set(u, !!(await probe(u, 2500)))));
  pick();
  if (!state.active && autoOn() && Date.now() - state.scannedAt > RESCAN_EVERY) scan().catch(() => {});
  return status();
}

// The host runs go to right now, or '' for Claude. Synchronous: it reads the last check.
export const activeLocalUrl = () => state.active;

export function status() {
  return {
    active: state.active, configured: configured(), auto: autoOn(),
    configuredUp: configured() ? !!state.up.get(configured()) : null,
    hosts: state.found.map((f) => ({ ...f, up: !!state.up.get(f.url) })),
    scannedAt: state.scannedAt || null, scanning: !!state.scanning,
  };
}

let timer = null;
export function startLocalHosts() {
  if (timer) return;
  check().catch(() => {});
  timer = setInterval(() => check().catch(() => {}), CHECK_EVERY);
  timer.unref?.();
}
