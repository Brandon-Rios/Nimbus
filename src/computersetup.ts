// Settings → Bot computers → Set up: one command to paste on a Linux machine. It downloads the setup from this Nimbus,
// and the machine connects itself, so there is nothing to copy back. A command works for 30 minutes and connects once.
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FILES = ['deploy/computer/setup.sh', 'deploy/computer/agent.mjs', 'deploy/computer/Dockerfile', 'deploy/computer/desktop.sh', 'deploy/computer/nimbus-agent.service', 'hooks/approval-hook.js'];
// The image recipe as one file, with the desktop script inside it: a helper builds it with nothing else beside it.
export function imageRecipe(root: string) {
  const line = 'COPY deploy/computer/desktop.sh /tmp/desktop.sh', file = fs.readFileSync(path.join(root, 'deploy/computer/Dockerfile'), 'utf8');
  if (!file.includes(line)) throw new Error('deploy/computer/Dockerfile doesn’t copy desktop.sh');
  return file.replace(line, () => `RUN echo ${fs.readFileSync(path.join(root, 'deploy/computer/desktop.sh')).toString('base64')} | base64 -d > /tmp/desktop.sh`);
}
const STEPS = ['started', 'docker', 'node', 'image', 'helper', 'connecting'];
type Setup = { code: string; until: number; callback: string; from: string; step: string; error: string; done: boolean };
let now: Setup | null = null; // one at a time: a new command replaces the last one

const same = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const findSetup = (code: string) => now && !now.done && now.until > Date.now() && same(code, now.code) ? now : null;
export const setupState = () => now ? { step: now.step, error: now.error, done: now.done, expired: !now.done && now.until < Date.now() } : { step: '', error: '', done: false, expired: true };
// This server's address on the network. Connecting a UDP socket sends nothing; it only shows which address would be used.
export const ownAddress = () => new Promise<string>((resolve) => {
  const s = dgram.createSocket('udp4'), done = (a: string) => { try { s.close(); } catch {} resolve(a); };
  s.on('error', () => done(''));
  s.connect(53, '192.0.2.1', () => done(s.address().address));
});
export const pinOf = (cert: string | Buffer) => crypto.createHash('sha256').update(new crypto.X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');

export function newSetup({ ip, port, httpsPort, cert }: { ip: string; port: number; httpsPort: number; cert: string | Buffer | null }) {
  const code = crypto.randomBytes(24).toString('hex');
  // Nimbus's own certificate isn't known to the new machine, so the command names its key: nobody in between can swap the script.
  const pin = httpsPort && cert ? pinOf(cert) : '', from = `${pin ? `https://${ip}:${httpsPort}` : `http://${ip}:${port}`}/computers/setup/${code}`;
  now = { code, until: Date.now() + 30 * 60_000, callback: `http://${ip}:${port}`, from, step: '', error: '', done: false };
  return { command: `curl -fsS${pin ? `k --pinnedpubkey 'sha256//${pin}'` : ''} ${from} | sudo bash`, pin };
}
export function setupScript(root: string, s: Setup, pin: string) {
  const files = FILES.map((f) => `base64 -d > "$D/${f}" <<'NIMBUS_FILE'\n${fs.readFileSync(path.join(root, f)).toString('base64').replace(/(.{76})/g, '$1\n')}\nNIMBUS_FILE`);
  // Everything is in a function, so a download that breaks off runs nothing.
  return `#!/usr/bin/env bash\n# Sets up bot computers for the Nimbus at ${s.callback}\nset -euo pipefail\nmain() {\nD="$(mktemp -d)"; trap 'rm -rf "$D"' EXIT\nmkdir -p "$D/deploy/computer" "$D/hooks"\n${files.join('\n')}\n`
    + `export NIMBUS_CONNECT='${s.from}' NIMBUS_PIN='${pin}'\nbash "$D/deploy/computer/setup.sh" --nimbus '${s.callback}' --yes </dev/null\n}\nmain\n`;
}
export function setupStep(s: Setup, b: { step?: unknown; error?: unknown }) {
  if (typeof b.error === 'string' && b.error) s.error = b.error.slice(0, 400);
  else if (STEPS.includes(String(b.step))) { s.step = String(b.step); s.error = ''; }
}
// The machine says where its helper is. Only the machine itself may say so: approval checks later come from the same address.
export async function connectSetup(s: Setup, b: { url?: unknown; token?: unknown }, remote: string) {
  const url = String(b.url || ''), token = String(b.token || ''), m = /^http:\/\/(\d{1,3}(?:\.\d{1,3}){3}):\d{2,5}$/.exec(url);
  if (!m || !/^[\w.~+/=-]{16,200}$/.test(token)) throw new Error('that isn’t a bot computer helper');
  const from = remote.replace(/^::ffff:/, ''), mine = Object.values(os.networkInterfaces()).flatMap((l) => (l || []).map((n) => n.address));
  if (from !== m[1] && !(mine.includes(from) && mine.includes(m[1]))) throw new Error(`this machine reaches Nimbus from ${from}, not ${m[1]}. Run the setup with --address ${from}.`);
  let h: { docker?: string } = {};
  try { h = await (await fetch(url + '/health', { headers: { authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(8000) })).json() as typeof h; }
  catch { throw new Error(`Nimbus can’t reach ${url}. Let Nimbus through that machine’s firewall.`); }
  if (!h.docker) throw new Error('the helper can’t use Docker');
  if (now !== s || s.done) throw new Error('this command was already used'); // checked again: the health check took a moment
  s.done = true; s.error = '';
  return { agent_url: url, agent_token: token, callback_url: s.callback };
}
