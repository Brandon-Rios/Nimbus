// Generated from src/pc.ts by npm run build. Edit the TypeScript source.
// Your PC: the Nimbus PC helper (deploy/pc/nimbus-pc.ps1) runs on your Windows PC, connects out to Nimbus
// and long-polls for jobs. Bots reach it with bin/pc.mjs (via /api/hook/pc). The PC helper asks you on the
// PC itself before touching a folder, running a command or using the screen; Nimbus only checks which
// bots may ask at all (setting pc_bots).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, q, botDir, getSetting } from './db.js';
db.exec(`CREATE TABLE IF NOT EXISTS pcs (id INTEGER PRIMARY KEY, name TEXT, token_hash TEXT UNIQUE, created_at INTEGER DEFAULT (unixepoch()), last_seen INTEGER)`);
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const codes = new Map(); // pairing code -> expiry
const queues = new Map(); // pc id -> [job]
const pollers = new Map(); // pc id -> resolve fn of the waiting long-poll
const pending = new Map(); // job id -> { resolve, timer }
const modelStates = new Map();
const studioStates = new Map(); // pc id -> the 3D apps its owner allowed, whether each is open, its GPU
const setupStates = new Map(); // pc id -> the Windows app can install a local model
const online = new Map(); // pc id -> last poll time (ms)
export const CMDS = new Set(['info', 'ls', 'read', 'write', 'run', 'screenshot', 'click', 'move', 'type', 'key', 'scroll', 'open']);
export function pcBots() { return String(getSetting('pc_bots', 'NIMBUS_PC_BOTS') || '').split(/[\s,]+/).filter(Boolean); }
export function pcList() {
    return q('SELECT id, name, created_at, last_seen FROM pcs ORDER BY id').all()
        .map((p) => ({ ...p, modelControl: modelStates.get(p.id) || null, modelSetup: !!setupStates.get(p.id), studio: studioStates.get(p.id) || null, online: Date.now() - (online.get(p.id) || 0) < 60_000 }));
}
export function newCode() {
    const code = String(crypto.randomInt(100000, 1000000));
    codes.set(code, Date.now() + 10 * 60_000);
    return code;
}
export function pair(code, name) {
    const exp = codes.get(String(code));
    codes.delete(String(code));
    if (!exp || exp < Date.now())
        return null;
    const token = crypto.randomBytes(32).toString('hex');
    q('INSERT INTO pcs (name, token_hash) VALUES (?,?)').run(String(name || 'PC').slice(0, 60), sha(token));
    return token;
}
// Link by approval (no code to type): the PC asks, Nimbus shows "<name> wants to link, check it shows 4821",
// you approve in Server settings, and the PC picks up its key with the secret only it holds.
const requests = new Map(); // id -> { name, check, secretHash, exp, token, denied }
export function requestLink(name) {
    for (const [id, r] of requests)
        if (r.exp < Date.now())
            requests.delete(id);
    if ([...requests.values()].filter((r) => !r.token && !r.denied).length >= 5)
        return null;
    const id = crypto.randomBytes(8).toString('hex'), secret = crypto.randomBytes(24).toString('hex');
    const check = String(crypto.randomInt(1000, 10000));
    requests.set(id, { name: String(name || 'PC').slice(0, 60), check, secretHash: sha(secret), exp: Date.now() + 15 * 60_000 });
    return { id, secret, check };
}
export function linkRequests() {
    return [...requests].filter(([, r]) => !r.token && !r.denied && r.exp > Date.now()).map(([id, r]) => ({ id, name: r.name, check: r.check }));
}
export function answerRequest(id, approve) {
    const r = requests.get(String(id));
    if (!r || r.token || r.denied || r.exp < Date.now())
        return false;
    if (!approve) {
        r.denied = true;
        return true;
    }
    r.token = crypto.randomBytes(32).toString('hex');
    q('INSERT INTO pcs (name, token_hash) VALUES (?,?)').run(r.name, sha(r.token));
    return true;
}
// What the PC sees while waiting: pending, denied, expired, or its key (handed out once).
export function claimRequest(id, secret) {
    const r = requests.get(String(id));
    if (!r || r.secretHash !== sha(secret))
        return { status: 'expired' };
    if (r.denied) {
        requests.delete(String(id));
        return { status: 'denied' };
    }
    if (r.token) {
        requests.delete(String(id));
        return { status: 'approved', token: r.token };
    }
    return { status: r.exp < Date.now() ? 'expired' : 'pending' };
}
export function pcFromToken(token) {
    if (!token)
        return null;
    return q('SELECT * FROM pcs WHERE token_hash=?').get(sha(token)) || null;
}
export function removePc(id) {
    q('DELETE FROM pcs WHERE id=?').run(Number(id));
    pollers.get(Number(id))?.(null);
}
// Long-poll from the PC helper: returns the next job, or null after ~25s.
// What the Windows app says about its 3D apps (base64 JSON header). Kept only in known shapes.
export function readStudio(header) {
    if (!header || String(header).length > 8000)
        return null;
    try {
        const j = JSON.parse(Buffer.from(String(header), 'base64').toString('utf8')), n = (v) => Math.max(0, Math.round(Number(v) || 0));
        return { apps: (Array.isArray(j.apps) ? j.apps : []).slice(0, 60).filter((a) => /^[a-z]{2,20}$/.test(a?.id)).map((a) => ({ id: a.id, name: String(a.name || a.id).slice(0, 60), open: a.open === true, auto: a.auto === true })),
            gpu: j.gpu?.total ? { name: String(j.gpu.name || 'GPU').slice(0, 80), total: n(j.gpu.total), free: n(j.gpu.free) } : null, convert: j.convert === true, craftFolder: typeof j.craftFolder === 'string' && j.craftFolder.length <= 300 && !/[\x00-\x1f"%]/.test(j.craftFolder) ? j.craftFolder : '' };
    }
    catch {
        return null;
    }
}
export function poll(pc, modelState, studio = null, setup = '') {
    const seen = readStudio(studio);
    if (seen)
        studioStates.set(pc.id, seen);
    else
        studioStates.delete(pc.id);
    if (['setup', 'ready', 'running'].includes(modelState))
        modelStates.set(pc.id, modelState);
    else
        modelStates.delete(pc.id);
    if (setup === '1')
        setupStates.set(pc.id, true);
    else
        setupStates.delete(pc.id);
    online.set(pc.id, Date.now());
    q('UPDATE pcs SET last_seen=unixepoch() WHERE id=?').run(pc.id);
    const qu = queues.get(pc.id) || [];
    if (qu.length)
        return Promise.resolve(qu.shift());
    pollers.get(pc.id)?.(null);
    return new Promise((resolve) => {
        const done = (job) => { clearTimeout(t); if (pollers.get(pc.id) === done)
            pollers.delete(pc.id); resolve(job); };
        const t = setTimeout(() => done(null), 25_000);
        pollers.set(pc.id, done);
    });
}
export function result(pc, r) {
    online.set(pc.id, Date.now());
    const p = pending.get(String(r.id));
    if (!p || p.pc !== pc.id)
        return false;
    pending.delete(String(r.id));
    clearTimeout(p.timer);
    p.resolve(r);
    return true;
}
// Only deliver a service action to a currently waiting desktop. Never queue it.
export function controlModel(pcId, action, configured, up) {
    const pc = pcList().find(p => p.id === pcId);
    if (!['start', 'stop'].includes(action) || !configured)
        throw Object.assign(new Error('Invalid model action or missing host.'), { status: 400 });
    if (!pc?.online || !pollers.has(pcId))
        throw Object.assign(new Error('PC is offline or busy. Open Nimbus on that PC and try again.'), { status: 409 });
    if (pc.modelControl !== (action === 'start' ? 'ready' : 'running'))
        throw Object.assign(new Error('Check the model launcher and refresh its status.'), { status: 409 });
    if (action === 'start' && up)
        throw Object.assign(new Error('A model is already answering at this address.'), { status: 409 });
    const host = new URL(configured).hostname.replace(/^\[|\]$/g, '');
    return sendJob(pcId, { cmd: 'model-control', args: { action, host } }, 15000);
}
// Install and start a local model on a linked PC. The Windows app asks its owner, then runs a built-in recipe.
export function setupModel(pcId, args) {
    const pc = pcList().find(p => p.id === pcId);
    if (!pc?.online || !pollers.has(pcId))
        throw Object.assign(new Error('PC is offline or busy. Open Nimbus on that PC and try again.'), { status: 409 });
    if (!pc.modelSetup)
        throw Object.assign(new Error('Update the Nimbus Windows app on that PC to set up a model from here.'), { status: 409 });
    return sendJob(pcId, { cmd: 'model-setup', args }, 3 * 60 * 60_000);
}
// A bot's request. Waits for the PC (including the time you take to answer its prompt).
export function sendJob(pcId, job, timeoutMs = 6 * 60_000, id = crypto.randomBytes(8).toString('hex')) {
    const full = { id, ...job };
    return new Promise((resolve) => {
        // A job nobody waits for any more must not run later, when the PC wakes up.
        const timer = setTimeout(() => { pending.delete(id); const left = (queues.get(pcId) || []).filter((j) => j.id !== id); if (left.length)
            queues.set(pcId, left);
        else
            queues.delete(pcId); resolve({ ok: false, error: 'The PC didn’t answer in time (asleep, Nimbus PC closed, or the prompt wasn’t answered).' }); }, timeoutMs);
        pending.set(id, { resolve, timer, pc: pcId });
        const waiting = pollers.get(pcId);
        if (waiting)
            waiting(full);
        else
            (queues.get(pcId) || queues.set(pcId, []).get(pcId)).push(full);
    });
}
// Screenshots and files read from the PC are saved in the bot's folder so it can open them.
export function botPcFile(botId, name) {
    const dir = path.join(botDir(botId), 'pc');
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, path.basename(String(name)).replace(/[^\w.\- ]/g, '_') || 'file');
}
export function saveForBot(botId, name, b64) {
    const file = botPcFile(botId, name);
    fs.writeFileSync(file, Buffer.from(String(b64), 'base64'));
    return file;
}
