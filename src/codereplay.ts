// Record a bug once, replay it on demand (Nimbus Code). A recording is a short list of steps captured in the app
// preview: go to a page, click, type, press Enter, and checks (this text is visible, this many elements match).
// Replays run the same steps in headless Chrome against two copies of the app: the task's starting revision and
// the current files, each in its own disposable worktree with its own home and temp folders, so their data never
// mixes. Typed secrets never reach storage: the recorder sends a placeholder, and this module drops any value it
// is not sure about. Raw results stay on this server.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, type ChildProcess } from 'node:child_process';
import type { DatabaseSync } from 'node:sqlite';
import { migrate, withWorktree, snapshot, treeOf } from './codetask.js';

type Row = Record<string, unknown>;
export type Step =
  | { kind: 'go'; path: string }
  | { kind: 'click'; selector: string; text?: string }
  | { kind: 'type'; selector: string; value: string; secret?: boolean }
  | { kind: 'key'; selector: string; key: 'Enter' | 'Escape' | 'Tab' }
  | { kind: 'see'; selector: string; text: string }
  | { kind: 'count'; selector: string; count: number }
  | { kind: 'wait'; ms: number };
export interface StepResult { i: number; ok: boolean; error?: string; console?: string[] }
export interface RunResult { ok: boolean; steps: StepResult[]; failedAt: number | null; flaky?: boolean; attempts?: number; error?: string }
export const SECRET = '{{secret}}';
const err = (msg: string, status = 400) => Object.assign(new Error(msg), { status });

// ---------- cleaning a recording ----------
// Anything that looks like a credential is replaced by the placeholder, whatever the recorder said.
const SECRETY = /pass|pwd|secret|token|otp|pin\b|cvv|cvc|card|iban|ssn|api.?key|auth/i;
const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n);
export function cleanSteps(raw: unknown): Step[] {
  if (!Array.isArray(raw)) throw err('A recording is a list of steps');
  const out: Step[] = [];
  for (const r of raw.slice(0, 200) as Row[]) {
    const sel = clip(r.selector, 300);
    switch (r.kind) {
      case 'go': { const p = clip(r.path, 500); if (/^\/[^\s]*$/.test(p)) out.push({ kind: 'go', path: p.replace(/([?&](?:token|key|code|session|auth)[^=]*=)[^&]*/gi, '$1') }); break; }
      case 'click': if (sel) out.push({ kind: 'click', selector: sel, ...(r.text ? { text: clip(r.text, 80) } : {}) }); break;
      case 'type': {
        if (!sel) break;
        const secret = r.secret === true || SECRETY.test(sel) || SECRETY.test(String(r.name || '')) || r.inputType === 'password';
        out.push(secret ? { kind: 'type', selector: sel, value: SECRET, secret: true } : { kind: 'type', selector: sel, value: clip(r.value, 2000) });
        break;
      }
      case 'key': if (sel && ['Enter', 'Escape', 'Tab'].includes(String(r.key))) out.push({ kind: 'key', selector: sel, key: r.key as 'Enter' }); break;
      case 'see': if (sel && r.text) out.push({ kind: 'see', selector: sel, text: clip(r.text, 300) }); break;
      case 'count': if (sel && Number.isInteger(Number(r.count)) && Number(r.count) >= 0) out.push({ kind: 'count', selector: sel, count: Number(r.count) }); break;
      case 'wait': out.push({ kind: 'wait', ms: Math.max(0, Math.min(10_000, Number(r.ms) || 0)) }); break;
    }
  }
  // Typing into the same field again replaces the earlier value: keep only the last.
  return out.filter((s, i) => { const n = out[i + 1]; return !(s.kind === 'type' && n?.kind === 'type' && n.selector === s.selector); });
}
export const viewportOf = (v: Row | undefined) => ({ width: Math.max(320, Math.min(2560, Number(v?.width) || 1280)), height: Math.max(480, Math.min(2000, Number(v?.height) || 800)), mobile: !!v?.mobile });

// ---------- storage ----------
let D: DatabaseSync | null = null;
const q = (sql: string) => { if (!D) throw new Error('codereplay: database not set'); return D.prepare(sql); };
export function initReplay(db: DatabaseSync) {
  D = db;
  migrate(db, 'codereplay', [
    `CREATE TABLE IF NOT EXISTS code_recordings (id INTEGER PRIMARY KEY AUTOINCREMENT, task INTEGER NOT NULL, name TEXT NOT NULL, viewport TEXT NOT NULL, steps TEXT NOT NULL, errors TEXT DEFAULT '[]', at INTEGER DEFAULT (unixepoch()));
     CREATE TABLE IF NOT EXISTS code_replays (id INTEGER PRIMARY KEY AUTOINCREMENT, recording INTEGER NOT NULL, base_rev TEXT, cand_rev TEXT, base TEXT, cand TEXT, diverge INTEGER, at INTEGER DEFAULT (unixepoch()));`,
  ]);
}
export function saveRecording(task: number, name: string, viewport: Row | undefined, steps: unknown, errors: unknown = []) {
  const clean = cleanSteps(steps);
  if (!clean.some((s) => s.kind === 'see' || s.kind === 'count')) throw err('Add at least one check (text shown, or how many items) so the replay can pass or fail.');
  // Console errors seen while recording can echo what was typed: any secret value is cut out of them too.
  const secrets = (Array.isArray(steps) ? steps as Row[] : []).filter((r, i) => r?.kind === 'type' && clean.some((c) => c.kind === 'type' && c.secret && c.selector === clip(r.selector, 300)) && i >= 0)
    .map((r) => String(r.value ?? '')).filter((v) => v.length >= 3);
  const scrub = (t: string) => secrets.reduce((acc, v) => acc.split(v).join(SECRET), t);
  const errs = Array.isArray(errors) ? errors.slice(0, 20).map((e) => scrub(clip(e, 500))) : [];
  const id = Number(q('INSERT INTO code_recordings (task, name, viewport, steps, errors) VALUES (?, ?, ?, ?, ?)').run(task, clip(name, 120) || 'Recording', JSON.stringify(viewportOf(viewport)), JSON.stringify(clean), JSON.stringify(errs)).lastInsertRowid);
  return recording(id);
}
export function recording(id: number) {
  const r = q('SELECT * FROM code_recordings WHERE id=?').get(id) as Row | undefined;
  if (!r) return null;
  return { id: Number(r.id), task: Number(r.task), name: String(r.name), viewport: JSON.parse(String(r.viewport)), steps: JSON.parse(String(r.steps)) as Step[], errors: JSON.parse(String(r.errors)) as string[], at: Number(r.at) };
}
export const recordingsOf = (task: number) => (q('SELECT id FROM code_recordings WHERE task=? ORDER BY id DESC').all(task) as Row[]).map((r) => {
  const rec = recording(Number(r.id))!;
  const last = q('SELECT * FROM code_replays WHERE recording=? ORDER BY id DESC LIMIT 1').get(rec.id) as Row | undefined;
  return { ...rec, last: last ? { id: Number(last.id), base: JSON.parse(String(last.base || 'null')), cand: JSON.parse(String(last.cand || 'null')), diverge: last.diverge == null ? null : Number(last.diverge), candRev: String(last.cand_rev || ''), at: Number(last.at) } : null };
});
export function deleteRecording(task: number, id: number) { q('DELETE FROM code_replays WHERE recording IN (SELECT id FROM code_recordings WHERE id=? AND task=?)').run(id, task); q('DELETE FROM code_recordings WHERE id=? AND task=?').run(id, task); }

// ---------- Chrome over the DevTools protocol ----------
export function findChrome() {
  const cands = [process.env.CHROME, process.env.NIMBUS_CHROME, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'];
  const pw = path.join(os.homedir(), '.cache/ms-playwright');
  try { for (const d of fs.readdirSync(pw).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse()) cands.push(path.join(pw, d, 'chrome-linux64/chrome')); } catch { /* none */ }
  return cands.find((c) => c && fs.existsSync(c)) || null;
}
const freePort = () => new Promise<number>((resolve, reject) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); }); s.on('error', reject); });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Cdp = { send: (method: string, params?: Row) => Promise<Row>; close: () => void; console: string[] };
async function openChrome(chromeBin: string, viewport: { width: number; height: number; mobile: boolean }) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-replay-chrome-'));
  // Port 0: Chrome picks a free port and writes it to DevToolsActivePort. Own process group, so its helpers stop with it.
  const proc = spawn(chromeBin, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--disable-extensions', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], detached: process.platform !== 'win32' });
  let said = ''; proc.stderr?.on('data', (d) => { said = (said + d).slice(-2000); });
  proc.on('error', (e) => { said += e.message; });
  const cleanup = () => {
    try { if (process.platform === 'win32') proc.kill('SIGKILL'); else process.kill(-proc.pid!, 'SIGKILL'); } catch { /* gone */ }
    // A helper may still be writing for a moment. A leftover temp folder must not fail a finished replay.
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* left in the temp folder */ }
  };
  try {
    let targets: Row[] = [];
    // A first start on a busy machine can take a while, and Chrome can answer before its first tab exists.
    for (const until = Date.now() + 60_000; !targets.length && Date.now() < until && proc.exitCode === null && proc.signalCode === null && proc.pid;) {
      try {
        const port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
        targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3000) })).json() as Row[]).filter((t) => t.type === 'page');
      } catch { /* not ready yet */ }
      if (!targets.length) await sleep(200);
    }
    if (!targets.length) throw err(`Chrome did not start${said.trim() ? ': ' + clip(said.trim(), 600) : ''}`, 500);
    const ws = new WebSocket(String(targets[0].webSocketDebuggerUrl));
    await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
    let id = 0; const pending = new Map<number, (m: Row) => void>(); const consoleLines: string[] = [];
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(String(e.data)) as Row;
      if (m.id && pending.has(Number(m.id))) { pending.get(Number(m.id))!(m); pending.delete(Number(m.id)); }
      else if (m.method === 'Runtime.exceptionThrown') consoleLines.push(clip(((m.params as Row)?.exceptionDetails as Row)?.text, 400));
      else if (m.method === 'Runtime.consoleAPICalled' && (m.params as Row)?.type === 'error') consoleLines.push(clip((((m.params as Row).args as Row[]) || []).map((a) => a.value ?? a.description).join(' '), 400));
    });
    const send = (method: string, params: Row = {}) => new Promise<Row>((resolve) => { const i = ++id; pending.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params })); });
    await send('Runtime.enable'); await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: viewport.mobile });
    if (viewport.mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
    const cdp: Cdp = { send, console: consoleLines, close: () => { try { ws.close(); } catch { /* closed */ } cleanup(); } };
    return cdp;
  } catch (e) { cleanup(); throw e; }
}
const evalIn = async (cdp: Cdp, expression: string) => {
  const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  const res = r.result as Row | undefined;
  if (res?.exceptionDetails) { const d = res.exceptionDetails as Row; throw new Error(clip(((d.exception as Row)?.description as string || String(d.text)).split('\n')[0].replace(/^(Uncaught \(in promise\) )?Error: /, ''), 300)); }
  return (res?.result as Row | undefined)?.value;
};
// For tests: a page at url, with a way to run code in it.
export async function withPage<T>(chromeBin: string, url: string, fn: (evaluate: (js: string) => Promise<unknown>) => Promise<T>, viewport = { width: 1280, height: 800, mobile: false }) {
  const cdp = await openChrome(chromeBin, viewport);
  try { await cdp.send('Page.navigate', { url }); await sleep(800); return await fn((js) => evalIn(cdp, js)); } finally { cdp.close(); }
}
// Each step as page code that waits up to a few seconds for its element, like a person would.
function stepJs(s: Step, secret: string) {
  const sel = JSON.stringify((s as { selector?: string }).selector || '');
  const wait = `const find=async(sel)=>{for(let i=0;i<40;i++){const el=document.querySelector(sel);if(el)return el;await new Promise(r=>setTimeout(r,100))}throw new Error('Not found: '+sel)};`;
  switch (s.kind) {
    case 'click': return `(async()=>{${wait}const el=await find(${sel});el.scrollIntoView({block:'center'});el.click();return true})()`;
    case 'type': return `(async()=>{${wait}const el=await find(${sel});el.focus();const v=${JSON.stringify(s.secret ? secret : s.value)};const proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;const set=Object.getOwnPropertyDescriptor(proto,'value')?.set;set?set.call(el,v):(el.value=v);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true})()`;
    case 'key': return `(async()=>{${wait}const el=await find(${sel});for(const t of ['keydown','keypress','keyup'])el.dispatchEvent(new KeyboardEvent(t,{key:${JSON.stringify(s.key)},bubbles:true}));if(${JSON.stringify(s.key)}==='Enter'&&el.form)el.form.requestSubmit?el.form.requestSubmit():el.form.submit();return true})()`;
    case 'see': return `(async()=>{for(let i=0;i<30;i++){const el=document.querySelector(${sel});if(el&&(el.innerText||el.textContent||'').includes(${JSON.stringify(s.text)}))return true;await new Promise(r=>setTimeout(r,100))}const el=document.querySelector(${sel});throw new Error(el?'Shows “'+String(el.innerText||'').slice(0,120)+'”, expected “'+${JSON.stringify(s.text)}+'”':'Not found: '+${sel})})()`;
    case 'count': return `(async()=>{let n=0;for(let i=0;i<20;i++){n=document.querySelectorAll(${sel}).length;if(n===${s.count})return true;await new Promise(r=>setTimeout(r,100))}throw new Error('Found '+n+', expected ${s.count}')})()`;
    case 'wait': return `new Promise(r=>setTimeout(()=>r(true),${s.ms}))`;
    default: return 'true';
  }
}
// Runs one recording against an app already listening at origin.
export async function replayOnce(chromeBin: string, origin: string, steps: Step[], viewport: { width: number; height: number; mobile: boolean }, secret = 'nimbus-test-secret'): Promise<RunResult> {
  const cdp = await openChrome(chromeBin, viewport);
  const results: StepResult[] = [];
  try {
    const first = steps[0]?.kind === 'go' ? steps[0].path : '/';
    await cdp.send('Page.navigate', { url: origin + first }); await sleep(600);
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i]; const before = cdp.console.length;
      try {
        if (s.kind === 'go') { if (i > 0) { await cdp.send('Page.navigate', { url: origin + s.path }); await sleep(600); } }
        else { await evalIn(cdp, stepJs(s, secret)); if (s.kind === 'click' || s.kind === 'key') await sleep(250); }
        results.push({ i, ok: true, ...(cdp.console.length > before ? { console: cdp.console.slice(before) } : {}) });
      } catch (e) {
        results.push({ i, ok: false, error: (e as Error).message.replaceAll(secret, SECRET), ...(cdp.console.length > before ? { console: cdp.console.slice(before) } : {}) });
        break; // later steps depend on this one
      }
    }
  } finally { cdp.close(); }
  const failedAt = results.find((r) => !r.ok)?.i ?? null;
  return { ok: failedAt === null && results.length === steps.length, steps: results, failedAt };
}
// A failure is repeated; if a repeat passes, the result is flaky rather than a failure.
export async function replayStable(chromeBin: string, origin: string, steps: Step[], viewport: { width: number; height: number; mobile: boolean }, repeats = 2) {
  const first = await replayOnce(chromeBin, origin, steps, viewport);
  if (first.ok) return { ...first, attempts: 1 };
  for (let n = 1; n <= repeats; n++) {
    const again = await replayOnce(chromeBin, origin, steps, viewport);
    if (again.ok || again.failedAt !== first.failedAt) return { ...first, flaky: true, attempts: n + 1 };
  }
  return { ...first, attempts: repeats + 1 };
}
// The first step where the two runs behaved differently, or null when they agree.
export function divergence(a: RunResult | null, b: RunResult | null) {
  if (!a || !b) return null;
  const n = Math.max(a.steps.length, b.steps.length);
  for (let i = 0; i < n; i++) if (a.steps[i]?.ok !== b.steps[i]?.ok) return i;
  return a.ok === b.ok ? null : Math.min(a.failedAt ?? n, b.failedAt ?? n);
}

// ---------- the app under test ----------
// Starts the project's preview command in a folder with its own HOME and TMPDIR and waits for it to answer.
export async function startApp(dir: string, cmd: string, extraEnv: NodeJS.ProcessEnv = {}) {
  const port = await freePort();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-replay-home-'));
  const env = { PATH: process.env.PATH, LANG: process.env.LANG || 'C.UTF-8', ...extraEnv, HOME: home, TMPDIR: home, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'test', CI: '1' };
  const proc: ChildProcess = spawn('bash', ['-lc', cmd], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let out = ''; proc.stdout?.on('data', (d) => { out = (out + d).slice(-8000); }); proc.stderr?.on('data', (d) => { out = (out + d).slice(-8000); });
  const stop = () => { try { process.kill(-proc.pid!, 'SIGKILL'); } catch { /* gone */ } fs.rmSync(home, { recursive: true, force: true }); };
  const origin = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 150; i++) {
    if (proc.exitCode !== null) { stop(); throw err(`The app stopped before it answered:\n${out.slice(-1500)}`, 500); }
    try { await fetch(origin + '/', { signal: AbortSignal.timeout(1000) }); return { origin, stop, output: () => out }; } catch { await sleep(200); }
  }
  stop(); throw err(`The app did not answer on its port within 30 seconds:\n${out.slice(-1500)}`, 500);
}
// The full replay: starting revision and current files, each in a fresh worktree, both at the recording's size.
export async function replayPair(opts: { cwd: string; baseCommit: string | null; cmd: string; dir?: string; recordingId: number; env?: NodeJS.ProcessEnv; widths?: number[] }) {
  const rec = recording(opts.recordingId); if (!rec) throw err('No such recording', 404);
  const chrome = findChrome(); if (!chrome) throw err('Replays need Chrome or Chromium on the server. Check the steps by hand meanwhile.', 501);
  const cur = await snapshot(opts.cwd);
  const runIn = async (commit: string) => withWorktree(opts.cwd, commit, async (wt) => {
    const app = await startApp(path.join(wt, opts.dir || ''), opts.cmd, opts.env);
    try { return await replayStable(chrome, app.origin, rec.steps, rec.viewport); } finally { app.stop(); }
  }, { linkDeps: true });
  let base: RunResult | null = null;
  if (opts.baseCommit) { try { base = await runIn(opts.baseCommit); } catch (e) { base = { ok: false, steps: [], failedAt: 0, error: (e as Error).message }; } }
  let cand: RunResult;
  try { cand = await runIn(cur.commit); } catch (e) { cand = { ok: false, steps: [], failedAt: 0, error: (e as Error).message }; }
  const baseRev = opts.baseCommit ? await treeOf(opts.cwd, opts.baseCommit) : null;
  const diverge = divergence(base, cand);
  const id = Number(q('INSERT INTO code_replays (recording, base_rev, cand_rev, base, cand, diverge) VALUES (?, ?, ?, ?, ?, ?)').run(rec.id, baseRev, cur.tree, JSON.stringify(base), JSON.stringify(cand), diverge).lastInsertRowid);
  return { id, recording: rec.id, baseRev, candRev: cur.tree, base, cand, diverge };
}

// ---------- export ----------
// An editable Playwright test with the same steps. Secrets come from an environment variable, never the file.
export function toPlaywright(name: string, steps: Step[], viewport: { width: number; height: number; mobile: boolean }) {
  const L = [`// Recorded in Nimbus Code: ${name.replace(/\n/g, ' ')}`, "import { test, expect } from '@playwright/test';", '',
    `test.use({ viewport: { width: ${viewport.width}, height: ${viewport.height} }${viewport.mobile ? ', isMobile: true, hasTouch: true' : ''} });`, '',
    `test(${JSON.stringify(name)}, async ({ page }) => {`];
  const j = JSON.stringify;
  if (steps[0]?.kind !== 'go') L.push("  await page.goto('/');");
  for (const s of steps) {
    if (s.kind === 'go') L.push(`  await page.goto(${j(s.path)});`);
    else if (s.kind === 'click') L.push(`  await page.locator(${j(s.selector)}).click();`);
    else if (s.kind === 'type') L.push(`  await page.locator(${j(s.selector)}).fill(${s.secret ? "process.env.TEST_SECRET ?? ''" : j(s.value)});`);
    else if (s.kind === 'key') L.push(`  await page.locator(${j(s.selector)}).press(${j(s.key)});`);
    else if (s.kind === 'see') L.push(`  await expect(page.locator(${j(s.selector)})).toContainText(${j(s.text)});`);
    else if (s.kind === 'count') L.push(`  await expect(page.locator(${j(s.selector)})).toHaveCount(${s.count});`);
    else if (s.kind === 'wait') L.push(`  await page.waitForTimeout(${s.ms});`);
  }
  L.push('});', '');
  return L.join('\n');
}
