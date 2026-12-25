// Tells the owner when a newer Nimbus is out. Once a day the server asks GitHub which release is the latest: a plain
// request for a public page, with nothing about this install in it. It never downloads or installs anything itself.
// Off: Settings → Updates, or NIMBUS_UPDATE_CHECK=off. Copies that don't know their own version never check.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getSetting, setSetting } from './database.js';
import type { ServerResponse, IncomingMessage } from 'node:http';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const RELEASES = 'https://github.com/Brandon-Rios/Nimbus/releases';
const LATEST = process.env.NIMBUS_UPDATE_URL || RELEASES + '/latest';
const DAY = 86_400_000;
export type Kind = 'deb' | 'fedora' | 'suse' | 'arch' | 'windows' | 'windows-server' | 'git';
const version = (s: unknown) => /^v?(\d+\.\d+\.\d+)(?:$|-)/.exec(String(s ?? '').trim())?.[1] || '';

// Is a newer than b? Both like 2.7.3.
export function newer(a: string, b: string) {
  if (!version(a) || !version(b)) return false;
  const x = version(a).split('.').map(Number), y = version(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
// Packages and the Windows app carry release.json; a git checkout uses its newest release tag.
export function installed(root = ROOT, has = fs.existsSync, platform: string = process.platform): { version: string; kind: Kind } {
  let v = '';
  try { v = version(JSON.parse(fs.readFileSync(path.join(root, 'release.json'), 'utf8')).version); } catch { /* not a packaged copy */ }
  if (platform === 'win32') return { version: v, kind: process.env.NIMBUS_SERVICE_TLS === '1' ? 'windows-server' : 'windows' };
  if (v) return { version: v, kind: has('/usr/bin/apt-get') ? 'deb' : has('/usr/bin/pacman') ? 'arch' : has('/usr/bin/zypper') ? 'suse' : 'fedora' };
  if (has(path.join(root, '.git'))) {
    try { v = version(execFileSync('git', ['-C', root, 'describe', '--tags', '--match', 'v[0-9]*.[0-9]*.[0-9]*'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] })); } catch { /* no tags */ }
  }
  return { version: v, kind: 'git' };
}
// What to do on this kind of install: a command to paste, or a file to download and run.
export function howTo(kind: Kind, root = ROOT, arch: string = process.arch) {
  const get = (file: string, install: string) => ({ command: `cd /tmp && curl -fLO ${RELEASES}/latest/download/${file} && sudo ${install} ./${file}` });
  const rpm = `nimbus.${arch === 'arm64' ? 'aarch64' : 'x86_64'}.rpm`;
  switch (kind) {
    case 'deb': return get(`nimbus_${arch === 'arm64' ? 'arm64' : 'amd64'}.deb`, 'apt install');
    case 'fedora': return get(rpm, 'dnf install');
    case 'suse': return get(rpm, 'zypper install --allow-unsigned-rpm');
    case 'arch': return get('nimbus.x86_64.pkg.tar.zst', 'pacman -U');
    case 'git': return { command: `cd '${root.replaceAll("'", `'\\''`)}' && git pull --ff-only && bash packaging/fetch-android.sh public && sudo systemctl restart nimbus` };
    default: return { download: `${RELEASES}/latest/download/NimbusSetup.exe` };
  }
}

let me: ReturnType<typeof installed> | null = null;
const mine = () => (me ||= installed());
const enabled = () => getSetting('update_check', 'NIMBUS_UPDATE_CHECK') !== 'off';
export function updateStatus() {
  const { version: v, kind } = mine(), latest = version(getSetting('update_latest'));
  return { version: v, kind, latest, available: !!v && newer(latest, v), enabled: enabled(), checkedAt: Number(getSetting('update_checked')) || null,
    notes: latest ? `${RELEASES}/tag/v${latest}` : RELEASES, ...howTo(kind) };
}
// GitHub answers /releases/latest with a redirect to the newest release's page; its address holds the version.
export async function checkForUpdate() {
  const r = await fetch(LATEST, { method: 'HEAD', redirect: 'manual', headers: { 'user-agent': 'Nimbus' }, signal: AbortSignal.timeout(15_000) });
  const latest = version(/\/releases\/tag\/(v\d+\.\d+\.\d+)$/.exec(r.headers.get('location') || '')?.[1]);
  if (!latest) throw new Error('GitHub did not say which release is the latest');
  setSetting('update_latest', latest); setSetting('update_checked', Date.now());
  return updateStatus();
}

type Route = (method: string, path: string, handler: (req: IncomingMessage, res: ServerResponse) => unknown) => void;
export function registerUpdates(route: Route, { json }: { json: (res: ServerResponse, code: number, body: unknown) => void }) {
  route('GET', '/api/update', (_req, res) => json(res, 200, updateStatus()));
  route('POST', '/api/update/check', async (_req, res) => {
    try { json(res, 200, await checkForUpdate()); }
    catch { json(res, 502, { error: 'Couldn’t reach GitHub to check for updates. Try again later.' }); }
  });
}
export function startUpdates() {
  const tick = () => {
    if (!enabled() || !mine().version || Date.now() - (Number(getSetting('update_checked')) || 0) < DAY) return;
    checkForUpdate().catch(() => { /* offline: tried again in an hour */ });
  };
  setTimeout(tick, 2 * 60_000).unref();
  setInterval(tick, 3600_000).unref();
}
