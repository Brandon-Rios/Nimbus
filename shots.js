// Generated from src/shots.ts by npm run build. Edit the TypeScript source.
// Render shots: a studio picture of every 3D model on the Assets page, made by the Blender engine on this machine
// (bin/render-server.py). What is on someone's screen goes first; the rest follows quietly, one at a time.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { db, q, DATA_DIR, getSetting, setSetting } from './db.js';
import { readUpload, uploadPath } from './files.js';
import { store } from './assetdir.js';
import { featureOn } from './features.js';
import { setupTags, tagsView } from './assettags.js';
db.exec("CREATE TABLE IF NOT EXISTS studio_shots (upload_id TEXT PRIMARY KEY, look INTEGER, ok INTEGER, note TEXT DEFAULT '', ms INTEGER, at INTEGER DEFAULT (unixepoch()))");
const LOOK = 1; // one higher: the studio changed, make every picture again
// ok: 0 couldn't be made, 1 the full picture, 2 a small one. Every model gets a small one first, in a second or two; the full ones follow.
const HERE = path.dirname(fileURLToPath(import.meta.url)), SHOTS = path.join(DATA_DIR, 'studio-shots'), HOME = path.join(os.homedir(), 'opt', 'render-py'), WIN = process.platform === 'win32';
fs.mkdirSync(SHOTS, { recursive: true });
const python = () => process.env.NIMBUS_BPY || path.join(HOME, ...(WIN ? ['Scripts', 'python.exe'] : ['bin', 'python'])), CAN = ['fbx', 'glb', 'gltf', 'obj', 'stl', 'ply', 'blend', 'usd', 'usda', 'usdc', 'usdz', 'abc'], MAX = 600e6, SLOW = 4 * 60_000, IDLE = 60_000;
const n = (v) => Number(v), can = (name) => CAN.includes(name.toLowerCase().split('.').pop() || '');
export const ready = () => fs.existsSync(python()) && !installing.running && (!!process.env.NIMBUS_BPY || fs.existsSync(path.join(HOME, 'ready')));
export const allowed = () => featureOn('assetstorage');
const on = () => allowed() && ready() && getSetting('studio_shots') !== '0';
export const shotFile = (id) => { const f = /^[a-f0-9]{24}$/.test(id) && path.join(SHOTS, id + '.webp'); return f && fs.existsSync(f) ? f : null; };
// ---------- which one is next ----------
const wanted = [], finer = [];
let current = '';
const known = (id) => q('SELECT ok FROM studio_shots WHERE upload_id=? AND look=?').get(id, LOOK);
const FROM = `FROM studio_assets a JOIN file_docs d ON d.id=a.doc_id LEFT JOIN asset_files w ON w.doc_id=d.id LEFT JOIN studio_shots s ON s.upload_id=d.latest AND s.look=${LOOK} WHERE a.kind IN ('model','blend') AND COALESCE(a.hidden,0)=0 AND d.trashed_at IS NULL AND COALESCE(w.state,'')='' AND (${CAN.map((x) => `d.name LIKE '%.${x}'`).join(' OR ')})`;
function next() {
    while (wanted.length) {
        const id = wanted.shift();
        if (!known(id))
            return { id, small: true };
    }
    const r = q(`SELECT d.latest AS id ${FROM} AND s.upload_id IS NULL ORDER BY a.id DESC LIMIT 1`).get();
    if (r)
        return { id: String(r.id), small: true };
    while (finer.length) {
        const id = finer.shift();
        if (n(known(id)?.ok) === 2)
            return { id, small: false };
    }
    const f = q(`SELECT d.latest AS id ${FROM} AND s.ok=2 ORDER BY a.id DESC LIMIT 1`).get();
    return f ? { id: String(f.id), small: false } : null;
}
const done = (id, ok, note = '', ms = 0) => q('INSERT OR REPLACE INTO studio_shots (upload_id, look, ok, note, ms) VALUES (?,?,?,?,?)').run(id, LOOK, ok, note.slice(0, 300), Math.round(ms));
// ---------- the studio ----------
let proc = null, answer = null, made = 0, busy = false, wake = null, resting = null, trouble = '', fails = 0;
function open() {
    if (proc)
        return proc;
    const env = { PATH: process.env.PATH, HOME: os.tmpdir(), BLENDER_USER_RESOURCES: path.join(os.tmpdir(), 'nimbus-render'), NIMBUS_RENDER_THREADS: process.env.NIMBUS_RENDER_THREADS || String(Math.max(1, Math.floor(os.cpus().length / 2))) };
    if (WIN)
        for (const k of ['SystemRoot', 'TEMP', 'TMP', 'USERPROFILE'])
            env[k] = process.env[k];
    const p = spawn(python(), ['-I', path.join(HERE, 'bin', 'render-server.py')], { stdio: ['pipe', 'pipe', 'ignore'], env, windowsHide: true });
    proc = p;
    made = 0;
    try {
        os.setPriority(p.pid, os.constants.priority.PRIORITY_LOW);
    }
    catch { /* runs at normal priority */ }
    const end = () => { if (proc === p) {
        proc = null;
        answer?.({ ok: false, died: true });
    } };
    p.on('error', end);
    p.on('exit', end);
    p.stdin.on('error', () => { });
    readline.createInterface({ input: p.stdout }).on('line', (l) => { try {
        const a = JSON.parse(l);
        if (a.id && proc === p)
            answer?.(a);
    }
    catch { /* not an answer */ } });
    return p;
}
const close = () => { const p = proc; proc = null; p?.kill('SIGKILL'); };
// Memory in use, on Linux: one enormous scene must not take the server down.
const memory = (pid) => { try {
    return n(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1]) * 1024;
}
catch {
    return 0;
} };
// Work for someone who waits, such as making a model ready for Unreal, goes before the pictures.
const errands = [], errand = (job) => new Promise((done) => { errands.push({ job, done }); shotsSoon(0); });
export const prepare = (file, out, name) => errand({ op: 'prepare', file, out, name });
// Small copies of pictures in any format, for a model that looks at them.
export const shrink = (files) => (files.length ? errand({ op: 'shrink', file: '', files }) : Promise.resolve());
// The live 3D view gets a copy with its textures inside when the file itself lacks them. Kept for a week, 2 GB at most.
const LOOKS = path.join(DATA_DIR, 'studio-looks'), making = new Set(), KEEP = 7 * 86400_000;
fs.mkdirSync(LOOKS, { recursive: true });
const age = (f) => { try {
    return Date.now() - fs.statSync(f).mtimeMs;
}
catch {
    return Infinity;
} };
function lookOf(id) {
    const file = path.join(LOOKS, id + '.glb'), none = path.join(LOOKS, id + '.none');
    if (age(file) < KEEP)
        return { file };
    if (making.has(id))
        return { waiting: true };
    if (age(none) < 3600_000 || !allowed() || !ready())
        return {};
    const f = readUpload(id), at = f && uploadPath(f);
    if (!f || !can(f.name) || !fs.existsSync(at) || fs.statSync(at).size > MAX || making.size >= 20)
        return {};
    const tmp = path.join(LOOKS, id + '.tmp.glb');
    making.add(id);
    errand({ op: 'look', file: at, out: tmp }).then((a) => {
        if (a.ok && !a.none && fs.existsSync(tmp)) {
            fs.renameSync(tmp, file);
            fs.rmSync(none, { force: true });
        }
        else {
            fs.rmSync(tmp, { force: true });
            fs.writeFileSync(none, '');
        }
        let room = 2e9;
        for (const x of fs.readdirSync(LOOKS).map((n) => path.join(LOOKS, n)).map((p) => ({ p, s: fs.statSync(p) })).sort((x, y) => y.s.mtimeMs - x.s.mtimeMs)) {
            room -= x.s.size;
            if ((room < 0 && x.p !== file) || Date.now() - x.s.mtimeMs > KEEP)
                fs.rmSync(x.p, { force: true });
        }
    }).catch((e) => console.error('Live view copy:', e?.message || e)).finally(() => making.delete(id));
    return { waiting: true };
}
function render(id, file, out, more = {}) {
    const p = open(), most = os.totalmem() * 0.35, from = Date.now();
    return new Promise((ok) => {
        const finish = (a) => { clearInterval(t); answer = null; ok(a); }, stop = (error) => { finish({ ok: false, error }); close(); };
        const t = setInterval(() => { if (memory(p.pid) > most || os.freemem() < 400e6)
            stop('This model needs more memory than this machine can spare');
        else if (Date.now() - from > SLOW)
            stop('This model takes too long to render'); }, 500);
        answer = finish;
        p.stdin.write(JSON.stringify({ id, file, out, root: store.dir || null, width: 800, height: 600, samples: 24, ...more }) + '\n');
    });
}
export function shotsSoon(ms = 500) { if (busy)
    return; if (wake)
    clearTimeout(wake); wake = setTimeout(work, ms).unref(); }
async function work() {
    if (busy)
        return;
    busy = true;
    let pause = 0;
    try {
        while (errands.length || on()) {
            const e = errands.shift();
            if (e) {
                if (resting) {
                    clearTimeout(resting);
                    resting = null;
                }
                const a = await render('e' + Date.now(), '', '', e.job);
                e.done(a.died ? { ok: false, error: 'The renderer stopped on this file' } : a);
                continue;
            }
            if (os.freemem() < 1.5e9) {
                pause = 60_000;
                break;
            } // bots and other programs go first
            const it = next();
            if (!it)
                break;
            const { id, small } = it;
            if (resting) {
                clearTimeout(resting);
                resting = null;
            }
            const f = readUpload(id), file = f && uploadPath(f);
            if (!f || !can(f.name) || !fs.existsSync(file)) {
                if (f?.at && !store.online) {
                    pause = 60_000;
                    break;
                }
                done(id, 0, 'The file isn’t there');
                continue;
            }
            if (fs.statSync(file).size > MAX) {
                done(id, 0, 'Too big to render here');
                continue;
            }
            const out = path.join(SHOTS, id + '.tmp.webp'), a = await (current = id, render(id, file, out, small ? { width: 400, height: 300, samples: 8 } : {}));
            current = '';
            if (a.ok && fs.existsSync(out)) {
                fs.renameSync(out, path.join(SHOTS, id + '.webp'));
                done(id, small ? 2 : 1, a.missing ? `${a.missing} texture${a.missing === 1 ? '' : 's'} not found` : '', a.ms);
                trouble = '';
                fails = 0;
            }
            else if (!small) {
                fs.rmSync(out, { force: true });
                done(id, 1, 'Only a small picture could be made');
                if (a.died)
                    made = 0;
            }
            else {
                fs.rmSync(out, { force: true });
                if (!a.died)
                    done(id, 0, a.error || 'No picture came out');
                else {
                    if (made)
                        done(id, 0, 'The renderer can’t open this file');
                    else if (++fails >= 3) {
                        trouble = 'The renderer doesn’t start. Install it again.';
                        break;
                    }
                    else if (fails > 1)
                        done(id, 0, 'The renderer can’t open this file');
                }
            }
            if (++made >= 80)
                close(); // a fresh start now and then keeps its memory small
        }
    }
    catch (e) {
        for (const x of errands.splice(0))
            x.done({ ok: false, error: 'The renderer stopped' });
        trouble = String(e?.message || e);
        console.error('Render shots:', trouble);
        pause = 60_000;
    }
    busy = false;
    if (pause)
        shotsSoon(pause);
    if (!resting)
        resting = setTimeout(() => { resting = null; if (!busy)
            close(); }, IDLE).unref();
}
process.on('exit', close);
setTimeout(() => shotsSoon(0), 20_000).unref();
setInterval(() => shotsSoon(0), 30_000).unref(); // new models are found here
// ---------- installing it ----------
const installing = { running: false, note: '', error: '' };
const run = (cmd, args, ms) => new Promise((ok, no) => { let tail = ''; const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: ms }), hear = (b) => { tail = (tail + b).slice(-2000); }; p.stdout.on('data', hear); p.stderr.on('data', hear); p.on('error', no); p.on('exit', (c) => (c === 0 ? ok() : no(new Error(tail.trim().split('\n').pop() || 'It stopped')))); });
async function install() {
    Object.assign(installing, { running: true, error: '', note: 'Downloading the renderer, about 400 MB' });
    trouble = '';
    fails = 0;
    close();
    let why = '';
    try {
        if (fs.existsSync(path.dirname(HOME))) {
            const s = fs.statfsSync(path.dirname(HOME));
            if (n(s.bavail) * n(s.bsize) < 3e9)
                throw new Error('It needs 3 GB of free space');
        }
        for (const py of WIN ? ['python'] : ['python3', 'python3.13', 'python3.11']) {
            try {
                fs.rmSync(HOME, { recursive: true, force: true });
                fs.mkdirSync(path.dirname(HOME), { recursive: true });
                await run(py, ['-m', 'venv', HOME], 120_000);
                await run(python(), ['-m', 'pip', 'install', '--no-cache-dir', '--only-binary=:all:', 'bpy>=4.5'], 30 * 60_000);
                await run(python(), ['-I', '-c', 'import bpy'], 120_000);
                fs.writeFileSync(path.join(HOME, 'ready'), '');
                why = '';
                break;
            }
            catch (e) {
                why ||= e.code === 'ENOENT' ? 'Python isn’t installed on this machine' : String(e.message || e);
            }
        }
        if (why)
            throw new Error(`${why}. It needs Python 3.11 or 3.13 with venv.`);
    }
    catch (e) {
        installing.error = String(e.message || e).slice(0, 300);
    }
    finally {
        installing.running = false;
        installing.note = '';
        shotsSoon();
    }
}
// ---------- for the pages ----------
export function shotsView() {
    const pace = (ok) => n(q('SELECT AVG(ms) AS v FROM (SELECT ms FROM studio_shots WHERE ok=? ORDER BY at DESC LIMIT 30)').get(ok)?.v) || (ok === 2 ? 2000 : 8000);
    const c = q(`SELECT COUNT(*) AS total, COALESCE(SUM(s.ok>0),0) AS made, COALESCE(SUM(s.ok=2),0) AS small, COALESCE(SUM(s.ok=0),0) AS failed ${FROM}`).get(), left = n(c.total) - n(c.made) - n(c.failed);
    return { installed: ready(), on: getSetting('studio_shots') !== '0', total: n(c.total), made: n(c.made), failed: n(c.failed), left, small: n(c.small), minutes: Math.ceil((left * pace(2)) / 60_000), finer: Math.ceil(((left + n(c.small)) * pace(1)) / 60_000), working: busy && on(), trouble, installing: { ...installing } };
}
export function registerShots(route, { json, body }) {
    route('GET', '/api/studio/work', (_req, res) => json(res, 200, { shots: shotsView(), tags: tagsView() }));
    route('POST', '/api/studio/tags/setup', async (req, res) => json(res, 200, setupTags(await body(req))));
    route('GET', '/api/studio/shot/:id', (req, res, p) => { const f = shotFile(p.id); if (!f)
        return json(res, 404, { error: 'No picture yet' }); const s = fs.statSync(f), etag = `"${Math.round(s.mtimeMs)}-${s.size}"`; if (req.headers['if-none-match'] === etag) {
        res.writeHead(304);
        return res.end();
    } res.writeHead(200, { 'content-type': 'image/webp', etag, 'cache-control': 'private, no-cache', 'x-content-type-options': 'nosniff' }); fs.createReadStream(f).pipe(res); });
    route('GET', '/api/studio/look/:id', (_req, res, p) => {
        const l = /^[a-f0-9]{24}$/.test(p.id) ? lookOf(p.id) : {};
        if (l.waiting)
            return json(res, 202, { waiting: true });
        if (!l.file)
            return json(res, 200, { none: true });
        res.writeHead(200, { 'content-type': 'model/gltf-binary', 'content-length': fs.statSync(l.file).size, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
        fs.createReadStream(l.file).pipe(res);
    });
    // The models on someone's screen: which have a picture, and the others go first.
    route('POST', '/api/studio/shots', async (req, res) => {
        const b = await body(req), ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(String))].filter((x) => /^[a-f0-9]{24}$/.test(x)).slice(0, 100), have = [], waiting = [], run = on() && !trouble;
        for (const id of ids)
            if (shotFile(id)) {
                have.push(id);
                if (run && n(known(id)?.ok) === 2)
                    finer.unshift(id);
            }
            else if (run && !known(id)) {
                const f = readUpload(id);
                if (f && can(f.name))
                    waiting.push(id);
            }
        if (waiting.length) {
            wanted.splice(0, wanted.length, ...waiting, ...wanted.filter((x) => !waiting.includes(x)).slice(0, 200));
            shotsSoon(0);
        }
        finer.splice(200);
        json(res, 200, { have, waiting, now: waiting.includes(current) ? current : '' });
    });
    route('POST', '/api/studio/shots/setup', async (req, res) => {
        const b = await body(req);
        if (b.on !== undefined) {
            setSetting('studio_shots', b.on ? '1' : '0');
            if (b.on)
                shotsSoon();
            else if (!b.on)
                wanted.length = 0;
        }
        if (b.retry) {
            q('DELETE FROM studio_shots WHERE ok=0').run();
            trouble = '';
            fails = 0;
            shotsSoon();
        }
        if (b.install && !installing.running)
            install();
        json(res, 200, shotsView());
    });
}
