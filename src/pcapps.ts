// 3D apps on your PC: relays MCP (the protocol Blender, Unreal and WanGP speak) between bots here and the apps there.
//   bot -> bin/pc-mcp.mjs -> POST /api/hook/studio/mcp -> here -> the PC link's long-poll -> the app on 127.0.0.1
// The PC's owner picks the apps and their addresses in the Windows app (3D Studio → Settings); nothing sent from here can name an address or a
// command. Here: which bots may, your approval for risky calls, one bot per app, one heavy GPU job per PC, checkpoints.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { db, q, DATA_DIR } from './db.js';
import { getSetting, setSetting } from './database.js';
import { broadcast } from './events.js';
import { getApproval } from './approvals.js';
import * as PC from './pc.js';
import { assetTools, assetTell } from './assettools.js';
import { STUDIO_APPS, studioApp, studioAsk, studioReads, studioHeavy, canon } from './studioapps.js';
import { CRAFT_TELL, isCraft } from './craftapps.js';

db.exec(`CREATE TABLE IF NOT EXISTS studio_checkpoints (id INTEGER PRIMARY KEY AUTOINCREMENT, pc_id INTEGER, app TEXT, path TEXT, bot_id INTEGER, run_id INTEGER, created_at INTEGER DEFAULT (unixepoch()))`);
const err = (message: string, status = 400) => Object.assign(new Error(message), { status });
type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: any; result?: any; error?: { code: number; message: string } };
const LONG = 45 * 60_000, SHORT = 7 * 60_000; // SHORT leaves time to answer the prompt on the PC

// ---------- which PC has the app ----------
export function appPc(app: string, want: string | null = null) {
  const pcs = PC.pcList().filter((p) => !want || String(p.id) === want || p.name.toLowerCase() === want.toLowerCase());
  const has = pcs.filter((p) => p.online && p.studio?.apps.some((a) => a.id === app));
  return has.find((p) => p.studio!.apps.find((a) => a.id === app)!.open) || has.find((p) => p.studio!.apps.find((a) => a.id === app)!.auto) || has[0] || null;
}
function needPc(app: string) {
  const a = studioApp(app); if (!a) throw err('Unknown app', 404);
  const pc = appPc(app); if (pc) return pc;
  const linked = PC.pcList();
  if (!linked.length) throw err('No PC is linked. The user links one in Settings → Your PC.', 404);
  if (!linked.some((p) => p.online)) throw err('The PC is offline (Nimbus isn’t running there).', 503);
  throw err(`${a.name} isn’t allowed on the PC yet. The user turns it on in the Nimbus app on that PC: 3D Studio → Settings.`, 409);
}

// ---------- your approval, checked again here ----------
// The pre-tool hook asks you. A bot could also post to the relay itself, so a risky call only passes when the gate let
// exactly this call through: it was allowed (mayPass), or you approved it (askedFor + the approval's status). Used once.
const passes = new Map<string, { until: number; approval?: number }[]>();
const passKey = (run: number, tool: string, input: unknown) => `${run}|${tool}|${crypto.createHash('sha256').update(canon(input ?? {})).digest('hex')}`;
function addPass(run: number, tool: string, input: unknown, approval?: number) {
  const now = Date.now(); for (const [k, v] of passes) if (v.every((x) => x.until < now)) passes.delete(k);
  const k = passKey(run, tool, input); passes.set(k, [...(passes.get(k) || []), { until: now + (approval ? 24 * 3600_000 : 5 * 60_000), approval }].slice(-10));
}
export function noteGate(run: number, tool: string, input: unknown, d: { decision: string; approvalId?: number }) {
  if (!studioAsk(tool, input)) return;
  if (d.decision === 'allow') addPass(run, tool, input); else if (d.decision === 'ask' && d.approvalId) addPass(run, tool, input, d.approvalId);
}
function takePass(run: number, tool: string, input: unknown) {
  const k = passKey(run, tool, input), list = passes.get(k) || [], i = list.findIndex((p) => p.until > Date.now() && (!p.approval || getApproval(p.approval)?.status === 'approved'));
  if (i < 0) return false; list.splice(i, 1); if (!list.length) passes.delete(k); return true;
}

// ---------- one bot per app, one heavy job per PC ----------
const holders = new Map<string, { run: number; bot: string; at: number }>(); // "<pc>:<app>" -> the run working in it
const HOLD = 10 * 60_000;
const running = (run: number) => run < 0 ? true : q('SELECT status FROM runs WHERE id=?').get(run)?.status === 'running';
function hold(key: string, run: number, bot: string, appName: string) {
  const h = holders.get(key);
  if (h && h.run !== run && running(h.run) && Date.now() - h.at < HOLD) throw err(`${h.bot} is working in ${appName} right now. You can still look (get, list, screenshot). Try again later, or tell the user.`, 409);
  holders.set(key, { run, bot, at: Date.now() });
}
export const appHolder = (pc: number, app: string) => { const h = holders.get(`${pc}:${app}`); return h && running(h.run) && Date.now() - h.at < HOLD ? h.bot : null; };
const lines = new Map<string, Promise<unknown>>(); // work that must go one at a time
export function inLine<T>(key: string, fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const p = (lines.get(key) || Promise.resolve()).catch(() => {}).then(() => { if (signal?.aborted) throw err('Stopped', 499); return fn(); });
  const tail = p.catch(() => {}); lines.set(key, tail); tail.then(() => { if (lines.get(key) === tail) lines.delete(key); });
  return p;
}
const gpuBusy = new Map<number, string>(); // pc id -> what is using its GPU
export const gpuUse = (pc: number) => gpuBusy.get(pc) || null;
export const withGpu = <T>(pc: number, what: string, fn: () => Promise<T>, signal?: AbortSignal) => inLine(`gpu:${pc}`, async () => { gpuBusy.set(pc, what); broadcast('studio_changed', {}); try { return await fn(); } finally { gpuBusy.delete(pc); broadcast('studio_changed', {}); } }, signal);

// ---------- jobs on the PC ----------
const watchers = new Map<string, { pc: number; fn: (m: Rpc) => void }>(); // job id -> progress listener
export function progress(pc: { id: number }, id: unknown, message: unknown) { const w = watchers.get(String(id)); if (w && w.pc === pc.id && message && typeof message === 'object') w.fn(message as Rpc); }
async function onPc(pc: { id: number }, cmd: string, bot: string, args: object, { timeout = SHORT, signal, onProgress }: { timeout?: number; signal?: AbortSignal; onProgress?: (m: Rpc) => void } = {}) {
  if (signal?.aborted) throw err('Stopped', 499);
  const id = crypto.randomBytes(8).toString('hex'), stop = () => { PC.sendJob(pc.id, { cmd: 'job-cancel', bot, args: { job: id } }, 20_000); };
  if (onProgress) watchers.set(id, { pc: pc.id, fn: onProgress }); signal?.addEventListener('abort', stop, { once: true });
  try { const r = await PC.sendJob(pc.id, { cmd, bot, args }, timeout, id); if (!r.ok) throw err(r.error || 'The PC couldn’t do that', 502); return r; }
  finally { watchers.delete(id); signal?.removeEventListener('abort', stop); }
}

// ---------- big files to and from the PC ----------
// The PC streams bytes to /api/pc/blob/<ticket>, or reads them from it. A ticket works for one PC, one direction, 30 minutes.
const BLOBS = path.join(DATA_DIR, 'studio-tmp');
fs.rmSync(BLOBS, { recursive: true, force: true }); fs.mkdirSync(BLOBS, { recursive: true, mode: 0o700 });
export const MAX_BLOB = 4 * 1024 ** 3;
const tickets = new Map<string, { pc: number; dir: 'up' | 'down'; file: string; until: number; size: number }>();
function ticket(pc: number, dir: 'up' | 'down', file?: string) {
  for (const [k, t] of tickets) if (t.until < Date.now()) { tickets.delete(k); if (t.dir === 'up') fs.rm(t.file, { force: true }, () => {}); }
  const id = crypto.randomBytes(24).toString('hex'); tickets.set(id, { pc, dir, file: file || path.join(BLOBS, id), until: Date.now() + 30 * 60_000, size: 0 }); return id;
}
export async function blobRoute(req, res, pc, id: string) {
  const t = tickets.get(id), bad = (code: number, error: string) => { res.writeHead(code, { 'content-type': 'application/json', connection: 'close' }); res.end(JSON.stringify({ error })); };
  if (!t || t.pc !== pc.id || t.until < Date.now() || (req.method === 'POST') !== (t.dir === 'up')) return bad(404, 'That transfer has expired');
  if (t.dir === 'down') { res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': fs.statSync(t.file).size }); await pipeline(fs.createReadStream(t.file), res).catch(() => {}); return; }
  let size = 0; const cap = new Transform({ transform(c, _e, next) { size += c.length; next(size > MAX_BLOB ? new Error('too large') : null, c); } });
  try { await pipeline(req, cap, fs.createWriteStream(t.file, { mode: 0o600 })); t.size = size; res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, size })); }
  catch (e) { fs.rmSync(t.file, { force: true }); if (!res.headersSent && !res.destroyed) bad(413, 'The transfer stopped or the file is too big'); }
}
// Runs a PC job that sends a file back; gives its temporary path here. The caller moves or deletes it.
async function fetched(pc: { id: number }, cmd: string, bot: string, args: object, opt = {}) {
  const id = ticket(pc.id, 'up'), t = tickets.get(id)!;
  try { const r = await onPc(pc, cmd, bot, { ...args, up: id }, opt); if (!t.size) throw err('The PC sent an empty file', 502); return { file: t.file, size: t.size, body: r.body }; }
  catch (e) { fs.rmSync(t.file, { force: true }); throw e; } finally { tickets.delete(id); }
}
async function sent<T>(pc: { id: number }, file: string, fn: (id: string) => Promise<T>) { const id = ticket(pc.id, 'down', file); try { return await fn(id); } finally { tickets.delete(id); } }
export const downloadFromApp = (pc, app: string, urlPath: string, bot: string, signal?: AbortSignal) => fetched(pc, 'app-get', bot, { app, path: urlPath }, { timeout: LONG, signal });
export const uploadToApp = (pc, app: string, urlPath: string, file: string, type: string, bot: string, signal?: AbortSignal) => sent(pc, file, async (down) => { const r = await onPc(pc, 'app-put', bot, { app, path: urlPath, down, type }, { timeout: LONG, signal }); return JSON.parse(r.body || '{}'); });
export function convertOnPc(file: string, name: string, bot = '3D Studio', signal?: AbortSignal) {
  const pc = PC.pcList().find((p) => p.online && p.studio?.convert);
  if (!pc) throw err('Converting needs Blender on a linked PC. In the Nimbus app on that PC, open 3D Studio → Settings and choose where Blender is.', 409);
  return withGpu(pc.id, `Converting ${name}`, () => sent(pc, file, (down) => fetched(pc, 'convert', bot, { down, name }, { timeout: LONG, signal })), signal);
}
export const pcRun = (pc, command: string, bot: string) => onPc(pc, 'run', bot, { command });
export const pcLook = (pc, cmd: 'ls' | 'open', args: object, bot: string) => onPc(pc, cmd, bot, args);
export const pcReadBig = (pc, p: string, bot: string) => fetched(pc, 'read', bot, { path: p }, { timeout: LONG });
export const pcWriteBig = (pc, file: string, args: object, bot: string) => sent(pc, file, (down) => onPc(pc, 'write', bot, { ...args, down }, { timeout: LONG }));

// ---------- sessions ----------
type Session = { key: string; app: string; pc: { id: number; name: string }; tools: any[]; saved: boolean; used: number; before?: any };
const sessions = new Map<string, Session>();
function session(key: string, app: string) {
  const old = sessions.get(key); if (old && PC.pcList().some((p) => p.id === old.pc.id && p.online)) { old.used = Date.now(); return old; }
  const pc = needPc(app), s: Session = { key, app, pc: { id: pc.id, name: pc.name }, tools: old?.tools || [], saved: old?.saved || false, used: Date.now() }; sessions.set(key, s); return s;
}
function closeSession(s: Session) { sessions.delete(s.key); for (const [k, h] of holders) if (`${h.run}:${s.app}` === s.key) holders.delete(k); PC.sendJob(s.pc.id, { cmd: 'mcp-close', bot: '', args: { session: s.key } }, 20_000); }
setInterval(() => { for (const s of sessions.values()) if (Date.now() - s.used > 60 * 60_000) closeSession(s); }, 5 * 60_000).unref();
// The library's side of the asset tools (studio.ts). At: one bot's work in one app, with a way to run Nimbus's own scripts in Blender.
export type At = { run: { id: number; bot_id: number; thread: string }; app: string; pc: { id: number; name: string }; bot: string; code: (c: string) => Promise<string>; signal?: AbortSignal };
export const assetHooks: { call?: (at: At, name: string, args: any) => Promise<string>; seen?: (at: At, args: any, result: any) => void; all?: () => boolean; list?: (at: At) => Promise<any>; after?: (at: At, before: any) => Promise<void> } = {};
const at = (s: Session, run: At['run'], bot: string, signal?: AbortSignal): At => ({ run, app: s.app, pc: s.pc, bot, signal, code: (c) => inLine(`${s.pc.id}:${s.app}`, () => runCode(s, c, bot), signal) });
export const endRun = (run: number) => { for (const s of [...sessions.values()]) if (s.key.startsWith(run + ':')) {
  const r = s.before && assetHooks.after && q('SELECT r.id, r.bot_id, r.thread, b.name FROM runs r JOIN bots b ON b.id=r.bot_id WHERE r.id=?').get(run); if (!r) { closeSession(s); continue; }
  const before = s.before; s.before = null; assetHooks.after!(at(s, r as At['run'], r.name), before).catch((e) => console.error('Saving Blender assets:', e.message)).finally(() => closeSession(s)); // “Save everything” is on
} };

async function rpc(s: Session, message: Rpc, bot: string, opt: { timeout?: number; signal?: AbortSignal; onProgress?: (m: Rpc) => void } = {}): Promise<Rpc[]> {
  s.used = Date.now(); const r = await onPc(s.pc, 'mcp', bot, { app: s.app, session: s.key, message }, opt); s.used = Date.now();
  const replies: Rpc[] = Array.isArray(r.replies) ? r.replies : [];
  if (message.method === 'tools/list') for (const m of replies) if (Array.isArray(m.result?.tools)) s.tools = message.params?.cursor ? [...s.tools, ...m.result.tools] : m.result.tools;
  return replies;
}

// ---------- Blender checkpoints ----------
// Before a bot's first change, the open scene is saved as a copy in Blender's own data folder, so you can go back.
const SAVE = `import bpy, os, time
d = bpy.utils.user_resource('DATAFILES', path='nimbus_checkpoints', create=True)
name = os.path.splitext(os.path.basename(bpy.data.filepath or 'untitled'))[0]
p = os.path.join(d, name + time.strftime('-%Y%m%d-%H%M%S') + '.blend')
bpy.ops.wm.save_as_mainfile(filepath=p, copy=True, check_existing=False)
old = sorted((os.path.join(d, f) for f in os.listdir(d) if f.endswith('.blend')), key=os.path.getmtime)[:-30]
for f in old: os.remove(f)
print('NIMBUS_CHECKPOINT=' + p)`;
function codeTool(tools: any[]) {
  const t = tools.find((x) => /^(execute|run)_?(blender_?)?(python_?)?(code|script|python)/i.test(x.name)); if (!t) return null;
  const props = Object.keys(t.inputSchema?.properties || {}), key = props.find((p) => /^(code|script|python|source)/i.test(p)); return key ? { name: t.name, key, extra: Object.fromEntries((t.inputSchema.required || []).filter((r) => r !== key).map((r) => [r, 'Nimbus checkpoint'])) } : null;
}
const textOf = (m: Rpc | undefined) => (m?.result?.content || []).filter((c) => c?.type === 'text').map((c) => c.text).join('\n') || JSON.stringify(m?.result?.structuredContent || '');
async function runCode(s: Session, code: string, bot: string) {
  if (!s.tools.length) await rpc(s, { jsonrpc: '2.0', id: 'nimbus-tools', method: 'tools/list', params: {} }, bot);
  const t = codeTool(s.tools); if (!t) throw err('This Blender server has no tool that runs scripts');
  const [m] = (await rpc(s, { jsonrpc: '2.0', id: 'nimbus-code', method: 'tools/call', params: { name: t.name, arguments: { [t.key]: code, ...t.extra } } }, bot, { timeout: SHORT })).filter((x) => x.id === 'nimbus-code');
  if (!m || m.error || m.result?.isError) throw err(m?.error?.message || textOf(m).slice(0, 300) || 'Blender didn’t answer'); return textOf(m);
}
async function checkpoint(s: Session, run: number, botId: number | null, bot: string) {
  if (s.app !== 'blender' || s.saved) return null;
  try {
    const out = await runCode(s, SAVE, bot), p = /NIMBUS_CHECKPOINT=([^"\\\n]*(?:\\\\?[^"\\\n]+)*\.blend)/.exec(out)?.[1]?.replace(/\\\\/g, '\\'); if (!p) throw new Error('no path came back');
    s.saved = true; q('INSERT INTO studio_checkpoints (pc_id, app, path, bot_id, run_id) VALUES (?,?,?,?,?)').run(s.pc.id, s.app, p, botId, run); broadcast('studio_changed', {}); return null;
  } catch (e) { return `Nimbus couldn’t save a checkpoint first (${e.message}). Tell the user this change can’t be rolled back from Nimbus.`; }
}
export const checkpoints = () => q('SELECT c.*, b.name AS bot FROM studio_checkpoints c LEFT JOIN bots b ON b.id=c.bot_id ORDER BY c.id DESC LIMIT 30').all();
export async function restoreCheckpoint(id: number) {
  const c = q('SELECT * FROM studio_checkpoints WHERE id=?').get(id); if (!c) throw err('No such checkpoint', 404);
  const s = await appSession(c.app); if (s.pc.id !== c.pc_id) throw err('That checkpoint is on another PC', 409);
  if (appHolder(s.pc.id, c.app)) throw err(`${appHolder(s.pc.id, c.app)} is working in Blender. Stop it first.`, 409);
  s.saved = false; const note = await checkpoint(s, -1, null, '3D Studio'); if (note) throw err('The scene that is open now couldn’t be saved first, so nothing was changed', 502);
  // From a timer: Blender drops the running script's context while it opens another file.
  await runCode(s, `import bpy, os\np = ${JSON.stringify(c.path)}\nif not os.path.exists(p): raise Exception('That checkpoint file is gone')\ndef go():\n    bpy.ops.wm.open_mainfile(filepath=p)\n    return None\nbpy.app.timers.register(go, first_interval=0.3)\nprint('ok')`, '3D Studio');
}

// ---------- Nimbus's own calls (the studio page and its queue) ----------
async function appSession(app: string): Promise<Session> {
  const key = `-1:${app}`, old = sessions.get(key), s = session(key, app); if (old === s) return s;
  try {
    const [m] = await rpc(s, { jsonrpc: '2.0', id: 'nimbus-init', method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'nimbus', version: '1' } } }, '3D Studio');
    if (!m?.result) throw err(m?.error?.message || 'The app didn’t answer'); await rpc(s, { jsonrpc: '2.0', method: 'notifications/initialized' }, '3D Studio'); return s;
  } catch (e) { sessions.delete(key); throw e; }
}
let callId = 0;
export async function callApp(app: string, tool: string, args: object, { signal, onProgress, heavy = false, timeout = SHORT }: { signal?: AbortSignal; onProgress?: (m: Rpc) => void; heavy?: boolean; timeout?: number } = {}) {
  const s = await appSession(app), id = `n${++callId}`, key = `${s.pc.id}:${app}`, changes = app !== 'wangp' && !studioReads(`mcp__${app}__${tool}`, args);
  if (changes) hold(key, -1, 'The 3D Studio queue', studioApp(app)!.name);
  const go = async () => {
    if (changes) { s.saved = false; await checkpoint(s, -1, null, '3D Studio'); }
    let m: Rpc | undefined;
    try { m = (await rpc(s, { jsonrpc: '2.0', id, method: 'tools/call', params: { name: tool, arguments: args, _meta: { progressToken: id } } }, '3D Studio', { signal, onProgress, timeout })).find((x) => x.id === id); }
    catch (e) { sessions.delete(s.key); throw e; } // start fresh next time: the app may have restarted
    if (!m) throw err('The app didn’t answer', 502); if (m.error) throw err(m.error.message, 502);
    if (m.result?.isError) throw err(textOf(m).slice(0, 600) || 'The app reported an error', 502); return m.result;
  };
  const run = () => (app === 'wangp' ? go() : inLine(key, go, signal));
  try { return await (heavy ? withGpu(s.pc.id, tool, run, signal) : run()); } finally { if (changes && holders.get(key)?.run === -1) holders.delete(key); }
}
export const resultJson = (r: any): any => { if (r?.structuredContent) return r.structuredContent.result && Object.keys(r.structuredContent).length === 1 ? r.structuredContent.result : r.structuredContent; for (const c of r?.content || []) if (c.type === 'text') try { return JSON.parse(c.text); } catch { /* not JSON */ } return {}; };

// ---------- a bot's message to an app ----------
// The folder on a PC where work from Blender goes (Settings → Asset storage), such as E:\\Assets. Only the user sets it.
const homes = (): { [pc: string]: string } => { try { return JSON.parse(getSetting('studio_pc_homes') || '{}'); } catch { return {}; } };
export const pcHome = (pc: unknown) => homes()[String(pc)] || '';
export function setPcHome(pc: unknown, dir: unknown) {
  const id = Number(pc), at = String(dir || '').trim().replace(/^"(.*)"$/, '$1'), all = homes(); if (!PC.pcList().some((p: any) => p.id === id)) throw err('That PC isn’t linked', 404);
  if (!at) delete all[id];
  else {
    const win = /^(?:[A-Za-z]:|\\\\[^\\/:*?"<>|]+\\[^\\/:*?"<>|]+)(?:[\\/]+[^\\/:*?"<>|\x00-\x1f]+)+[\\/]*$/.test(at), other = /^(?:\/[^/\x00-\x1f]+)+\/?$/.test(at); if (at.length > 200 || !(win || other) || /(?:^|[\\/])\.{1,2}(?:[\\/]|$)/.test(at)) throw err('Type a full folder path, such as E:\\Assets');
    if (/^(?:[A-Za-z]:[\\/]+(?:windows|program files|programdata)|\/(?:etc|usr|bin|proc|sys|dev|boot))(?:[\\/ ]|$)/i.test(at)) throw err('That is a system folder. Choose another one.');
    all[id] = win ? path.win32.normalize(at).replace(/\\+$/, '') : path.posix.normalize(at).replace(/\/+$/, '');
  }
  setSetting('studio_pc_homes', JSON.stringify(all));
}
// Where the ArtCraft apps on a PC keep their files; chosen on that PC (desktop/Craft.cs).
export const craftFolder = (pc: number) => PC.pcList().find((p) => p.id === pc)?.studio?.craftFolder || '';
const TELL = 'Work in small steps and check your work: after each visible change, look at it from the front, the side and a three-quarter angle with the same camera each time. Say what you changed. Scripts that reach files, other programs or the network need the user’s approval, so keep them to scene work.';
export async function relay(run: { id: number; bot_id: number; thread: string; source?: string }, app: string, message: Rpc, signal?: AbortSignal): Promise<Rpc[]> {
  const a = studioApp(app), id = message.id ?? null, bot = q('SELECT name FROM bots WHERE id=?').get(run.bot_id)?.name || `Bot #${run.bot_id}`;
  const no = (text: string): Rpc[] => (message.method === 'tools/call' ? [{ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text }] } }] : [{ jsonrpc: '2.0', id, error: { code: -32000, message: text } }]);
  try {
    if (!a) throw err('Unknown app', 404);
    if (!PC.pcBots().includes(String(run.bot_id))) throw err('This bot isn’t allowed to use the PC. The user can add it in Settings → Your PC.', 403);
    if (!q('SELECT 1 FROM bot_plugins WHERE bot_id=? AND plugin_id=?').get(run.bot_id, app)) throw err(`${a.name} isn’t switched on for this bot`, 403);
    const s = session(`${run.id}:${app}`, app);
    if (message.method !== 'tools/call') {
      const out = await rpc(s, message, bot, { signal });
      for (const m of out) if (message.method === 'initialize' && m.result) m.result.instructions = [m.result.instructions, isCraft(app) ? CRAFT_TELL(craftFolder(s.pc.id)) : TELL, assetTell(app, pcHome(s.pc.id))].filter(Boolean).join('\n\n');
      if (message.method === 'tools/list') return out.map((m) => (Array.isArray(m.result?.tools) && !m.result.nextCursor ? { ...m, result: { ...m.result, tools: [...m.result.tools, ...assetTools(app, a.name, pcHome(s.pc.id))] } } : m));
      return out;
    }
    const name = String(message.params?.name || ''), args = message.params?.arguments ?? {}, tool = `mcp__${app}__${name}`, reads = studioReads(tool, args), why = studioAsk(tool, args);
    if (why && !takePass(run.id, tool, args)) throw err(`${why}. It needs the user’s approval, and this exact call hasn’t been approved. Call the tool the normal way so Nimbus can ask.`, 403);
    let note: string | null = null;
    // Unreal runs one call at a time by design; the others are safer that way too. WanGP has a queue of its own, and a
    // cancel must be able to pass a job that is still running.
    if (assetHooks.call && assetTools(app, a.name).some((t) => t.name === name)) {
      let warn: string | null = null; const key = `${s.pc.id}:${app}`;
      if (name !== 'nimbus_find_assets' && app === 'blender') { hold(key, run.id, bot, a.name); warn = await inLine(key, () => checkpoint(s, run.id, run.bot_id, bot), signal); }
      const said = await assetHooks.call(at(s, run, bot, signal), name, args && typeof args === 'object' ? args : {}); return [{ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: [said, warn].filter(Boolean).join('\n') }] } }];
    }
    const own = app === 'wangp'; if (!reads && !own) hold(`${s.pc.id}:${app}`, run.id, bot, a.name);
    const work = async () => { if (!reads) note = await checkpoint(s, run.id, run.bot_id, bot);
      if (!reads && app === 'blender' && !s.before && assetHooks.all?.()) s.before = await assetHooks.list!({ ...at(s, run, bot), code: (c) => runCode(s, c, bot) }).catch(() => null); // already in line
      return rpc(s, message, bot, { signal, timeout: LONG }); };
    const go = () => (own ? work() : inLine(`${s.pc.id}:${app}`, work, signal));
    const out = studioHeavy(tool, args) ? await withGpu(s.pc.id, `${bot}: ${a.name}`, go, signal) : await go();
    if (own) for (const m of out) if (m.id === id && m.result && !m.result.isError) assetHooks.seen?.(at(s, run, bot), args, resultJson(m.result));
    if (note) for (const m of out) if (m.id === id && Array.isArray(m.result?.content)) m.result.content.push({ type: 'text', text: note });
    return out;
  } catch (e) { if (id == null) return []; return no(e.message); }
}
export const studioPcs = () => PC.pcList().map((p) => ({ id: p.id, name: p.name, online: p.online, updated: !!p.studio, model: p.modelControl === 'running', gpu: p.studio?.gpu || null, gpuBusy: gpuUse(p.id), convert: !!p.studio?.convert,
  apps: (p.studio?.apps || []).map((x) => ({ ...x, busy: appHolder(p.id, x.id) })) }));
export { STUDIO_APPS };
