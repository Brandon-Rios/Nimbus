// Generated from src/assetdir.ts by npm run build. Edit the TypeScript source.
// The asset folder: a normal folder (its own disk, a NAS, or just a folder) that holds the big files of the asset library
// under readable names. Uploads kept there have `at`, a path inside the folder, in their meta.json (files.ts).
// .nimbus/library.json marks the folder. Without the right mark, a disk isn't connected and nothing is read or saved,
// so an empty mount point never fills the main disk.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, db, getSetting, setSetting } from './database.js';
export const OWN = '.nimbus'; // Nimbus's own folder in there: the mark, unfinished copies, older versions, the recycle bin
const MARK = path.join(OWN, 'library.json'), HERE = path.dirname(fileURLToPath(import.meta.url));
const kept = new Map(), q = (sql) => { let s = kept.get(sql); if (!s)
    kept.set(sql, s = db.prepare(sql)); return s; };
const err = (message, status = 400) => Object.assign(new Error(message), { status });
const load = () => { try {
    const s = JSON.parse(String(getSetting('asset_store') || '{}'));
    return { dir: String(s.dir || ''), id: String(s.id || '') };
}
catch {
    return { dir: '', id: '' };
} };
const state = { ...load(), online: false, why: '', free: 0, total: 0, network: false };
export const store = state;
export const RESERVE = 512 * 1024 * 1024; // always left free on that disk
// A path from the database or a scan, as a real one. Never outside the folder.
export function full(at) {
    const p = path.resolve(state.dir, at);
    if (!state.dir || !p.startsWith(path.resolve(state.dir) + path.sep))
        throw err('That file isn’t in the asset folder');
    return p;
}
// A network disk that hangs must not stop Nimbus: every check has a time limit, and checks at the same time share one look.
const within = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('The disk isn’t answering')), ms); })]).finally(() => clearTimeout(t)); };
const readMark = async (dir) => { try {
    return String(JSON.parse(await fsp.readFile(path.join(dir, MARK), 'utf8')).id || '');
}
catch (e) {
    if (e.code === 'ENOENT')
        return '';
    throw e;
} };
// NFS, SMB and other network disks: they don't say when something changes.
const NETWORK = [0x6969, 0xff534d42, 0xfe534d42, 0x517b, 0x01021997, 0x65735546];
let pending = null;
const heard = new Set();
export const onStore = (fn) => { heard.add(fn); };
export async function checkStore(ms = 6000) {
    const was = `${state.online}${state.why}`;
    if (!state.dir)
        Object.assign(state, { online: false, why: '', free: 0, total: 0 });
    else {
        const { dir } = state, look = pending?.dir === dir ? pending.look : (async () => { const got = await readMark(dir), s = await fsp.statfs(dir); return { got, free: Number(s.bavail) * Number(s.bsize), total: Number(s.blocks) * Number(s.bsize), type: Number(s.type) >>> 0 }; })();
        try {
            if (pending?.look !== look) {
                pending = { dir, look };
                look.catch(() => { }).finally(() => { if (pending?.look === look)
                    pending = null; });
            }
            const r = await within(look, ms);
            if (dir !== state.dir)
                return state.online;
            Object.assign(state, { online: r.got === state.id, why: r.got === state.id ? '' : 'The asset disk isn’t connected', free: r.free, total: r.total, network: process.platform === 'linux' && NETWORK.includes(r.type) });
        }
        catch (e) {
            if (dir === state.dir)
                Object.assign(state, { online: false, why: e.code === 'EACCES' ? 'Nimbus may not read the asset folder' : e.code === 'ENOENT' ? 'The asset folder is gone' : e.code ? `The asset folder can’t be read (${e.code})` : e.message });
        }
    }
    if (was !== `${state.online}${state.why}`)
        for (const f of heard)
            try {
                f();
            }
            catch (e) {
                console.error('Asset folder:', e);
            }
    return state.online;
}
await checkStore(4000);
setInterval(checkStore, 20_000).unref();
const inside = (p, dir) => p === dir || p.startsWith(dir + path.sep);
const SYSTEM = /^\/(?:bin|boot|dev|etc|lib\w*|proc|root|run|sbin|sys|usr|var\/lib)(?:\/|$)/;
// Where a folder may be, and whether Nimbus can use it. make: create it when it isn't there.
export async function testDir(input, make = false) {
    const asked = String(input || '').trim();
    if (!asked)
        throw err('Choose a folder');
    if (!path.isAbsolute(asked) || /[\0-\x1f]/.test(asked))
        throw err(process.platform === 'win32' ? 'Use a full path, such as D:\\Assets' : 'Use a full path, such as /mnt/assets');
    const dir = path.resolve(asked);
    if (dir === path.parse(dir).root)
        throw err('Choose a folder on that disk, not the whole disk');
    let real = dir;
    try {
        if (make)
            await within(fsp.mkdir(dir, { recursive: true }), 6000);
        real = await within(fsp.realpath(dir), 6000);
        if (!(await fsp.stat(real)).isDirectory())
            throw err('That is a file, not a folder');
    }
    catch (e) {
        if (e.status)
            throw e;
        throw Object.assign(err(e.code === 'ENOENT' ? 'That folder doesn’t exist yet' : e.code === 'EACCES' || e.code === 'EPERM' ? 'Nimbus isn’t allowed to use that folder' : `That folder can’t be used (${e.code || e.message})`), { need: e.code === 'ENOENT' || e.code === 'EACCES' || e.code === 'EPERM' ? 'rights' : '' });
    }
    const data = fs.realpathSync(DATA_DIR), code = fs.realpathSync(HERE);
    if (process.platform !== 'win32' && SYSTEM.test(real))
        throw err('That is a system folder. Choose another one.');
    if (inside(real, data) || inside(data, real) || inside(real, code) || inside(code, real))
        throw err('That folder is part of Nimbus itself. Choose another one.');
    const probe = path.join(real, `.nimbus-test-${crypto.randomBytes(6).toString('hex')}`);
    try {
        await within(fsp.writeFile(probe, 'x', { flag: 'wx' }), 6000);
        await fsp.rm(probe, { force: true });
    }
    catch (e) {
        throw Object.assign(err(e.code === 'EROFS' ? 'That disk is read-only' : e.code === 'ENOSPC' ? 'That disk is full' : 'Nimbus can’t save in that folder'), { need: e.code === 'EROFS' || e.code === 'ENOSPC' ? '' : 'rights' });
    }
    return { dir: real, mark: await within(readMark(real), 6000) };
}
export async function setStore(input, make = false) {
    const { dir, mark } = await testDir(input, make), id = mark || crypto.randomBytes(12).toString('hex');
    await fsp.mkdir(path.join(dir, OWN), { recursive: true });
    if (!mark)
        await fsp.writeFile(path.join(dir, MARK), JSON.stringify({ id, about: 'Nimbus keeps its asset library in this folder. Don’t delete this file.' }));
    setSetting('asset_store', JSON.stringify({ dir, id }));
    Object.assign(state, { dir, id, online: false, why: '' });
    await checkStore();
    if (!state.online)
        throw err(state.why || 'That folder can’t be used');
    return dir;
}
export async function leaveStore() { setSetting('asset_store', '{}'); Object.assign(state, { dir: '', id: '' }); await checkStore(); }
// ---------- putting files there ----------
export function needStore(bytes = 0) {
    if (!state.online)
        throw err(`${state.why || 'The asset disk isn’t connected'}, so nothing was saved. See Settings → Asset storage.`, 503);
    if (state.free && state.free - bytes < RESERVE)
        throw err('The asset disk is full, so nothing was saved. Free up space, or see Settings → Asset storage.', 507);
}
export const tmpPath = () => { const d = path.join(state.dir, OWN, 'tmp'); fs.mkdirSync(d, { recursive: true }); return path.join(d, crypto.randomBytes(12).toString('hex')); };
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
// A name that Windows, Mac and Linux all accept.
export const plainName = (n) => { const s = String(n).normalize('NFC').replace(/[<>:"/\\|?*\0-\x1f]/g, '_').replace(/[. ]+$/, '').replace(/^\.+/, '_').slice(0, 120) || 'file'; return RESERVED.test(s) ? '_' + s : s; };
// "Models/Chair/SM_Chair.glb", or the first free "SM_Chair 2.glb". split: each stem gets its own folder.
export function freePlace(folder, name, split) {
    const clean = plainName(name), ext = path.extname(clean), stem = clean.slice(0, clean.length - ext.length) || 'file';
    for (let i = 1;; i++) {
        const n = i > 1 ? `${stem} ${i}` : stem, at = [folder, split && plainName(n), n + ext].filter(Boolean).join('/');
        if (!fs.existsSync(full(at)))
            return at;
    }
}
// Complete or not there at all: written beside, then renamed into place. Never replaces a file.
export function put(at, from) {
    const size = typeof from === 'string' ? fs.statSync(from).size : from.length;
    needStore(size);
    const tmp = tmpPath(), to = full(at);
    try {
        if (typeof from === 'string')
            fs.copyFileSync(from, tmp);
        else
            fs.writeFileSync(tmp, from);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        if (fs.existsSync(to))
            throw err(`${at} already exists`, 409);
        fs.renameSync(tmp, to);
    }
    finally {
        fs.rmSync(tmp, { force: true });
    }
    state.free -= size;
    return size;
}
export function moveTo(at, to) { const a = full(at), b = full(to); if (fs.existsSync(b))
    throw err(`${to} already exists`, 409); fs.mkdirSync(path.dirname(b), { recursive: true }); fs.renameSync(a, b); tidy(at); return to; }
// Deleted for good in Nimbus: the file waits in the recycle bin on the same disk until you empty it.
export function recycle(at) { q('DELETE FROM asset_files WHERE path=?').run(at); if (state.online && fs.existsSync(full(at)))
    moveTo(at, `${OWN}/recycle/nimbus/${crypto.randomBytes(4).toString('hex')}/${at.replace(/^\.nimbus\//, '')}`); }
function tidy(at) { for (let d = path.posix.dirname(at); d !== '.' && !d.startsWith(OWN); d = path.posix.dirname(d))
    try {
        fs.rmdirSync(full(d));
    }
    catch {
        return;
    } } // only empty folders go
// ---------- what is in the folder ----------
// One row per file, by its path with forward slashes. state: '' here, 'missing', or 'copy' of the file in same_as.
db.exec(`CREATE TABLE IF NOT EXISTS asset_files (path TEXT PRIMARY KEY, doc_id INTEGER, upload_id TEXT, size INTEGER, mtime INTEGER, print TEXT DEFAULT '', refs TEXT DEFAULT '', state TEXT DEFAULT '', same_as TEXT DEFAULT '', lib TEXT DEFAULT '');
CREATE INDEX IF NOT EXISTS asset_files_doc ON asset_files(doc_id); CREATE INDEX IF NOT EXISTS asset_files_upload ON asset_files(upload_id); CREATE INDEX IF NOT EXISTS asset_files_print ON asset_files(print);`);
// Written right after Nimbus itself puts a file there, so the next scan already knows it.
export function known(at, doc, upload, print = '') {
    const s = fs.statSync(full(at));
    q('INSERT OR REPLACE INTO asset_files (path, doc_id, upload_id, size, mtime, print, lib) VALUES (?,?,?,?,?,?,?)').run(at, doc, upload, s.size, Math.floor(s.mtimeMs), print, state.id);
}
export function renamed(at, name) {
    const to = path.posix.join(path.posix.dirname(at), plainName(name));
    if (to === at)
        return at;
    if (!state.online)
        throw err('The asset disk isn’t connected, so the file can’t be renamed now', 503);
    if (to.toLowerCase() === at.toLowerCase())
        fs.renameSync(full(at), full(to));
    else
        moveTo(at, to); // only capitals changed: the same file on Windows
    q('DELETE FROM asset_files WHERE path=?').run(to);
    q('UPDATE asset_files SET path=? WHERE path=?').run(to, at);
    return to;
}
