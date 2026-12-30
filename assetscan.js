// Generated from src/assetscan.ts by npm run build. Edit the TypeScript source.
// Keeps the asset library in step with the asset folder (assetdir.ts): new files are added and tagged, moved files keep
// their record, changed files get a new version, and a missing file keeps its record until it is back. Nothing in the
// folder is moved, renamed or deleted by a scan.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { db, q } from './db.js';
import { broadcast } from './events.js';
import { featureOn, onFeature } from './features.js';
import { UPLOADS, addVersion, getDoc, readUpload, safeName, saveUploadAt, uploadPath, writeMeta } from './files.js';
import * as Dir from './assetdir.js';
import { nameTags, skipName } from './assetwalk.js';
const err = (message, status = 400) => Object.assign(new Error(message), { status });
const FOLDERS = { model: 'Models', blend: 'Blender files', material: 'Materials', texture: 'Textures', image: 'Images', video: 'Videos', audio: 'Audio', light: 'Skies' }, ROOT = 'Asset library';
const breathe = () => new Promise((r) => setTimeout(r, 4)), n = (v) => Number(v);
const row = (at) => q('SELECT * FROM asset_files WHERE path=?').get(at);
// ---------- the same folders in Files ----------
const folderIds = new Map();
function folderFor(dir) {
    const key = dir === '.' ? '' : dir, had = folderIds.get(key);
    if (had && q('SELECT 1 FROM drive_folders WHERE id=? AND trashed_at IS NULL').get(had))
        return had;
    const parent = key ? folderFor(path.posix.dirname(key)) : null, name = key ? path.posix.basename(key).slice(0, 120) : ROOT;
    const r = q('SELECT id FROM drive_folders WHERE name=? AND parent_id IS ? AND trashed_at IS NULL').get(name, parent), id = r ? n(r.id) : n(q('INSERT INTO drive_folders (name, parent_id) VALUES (?,?)').run(name, parent).lastInsertRowid);
    folderIds.set(key, id);
    return id;
}
function addDoc(at, size, author) {
    const dir = folderFor(path.posix.dirname(at)), thread = 'drive:' + dir, name = safeName(path.posix.basename(at)), ext = path.extname(name);
    let free = name;
    for (let i = 2; q('SELECT 1 FROM file_docs WHERE thread=? AND name=?').get(thread, free); i++)
        free = `${name.slice(0, name.length - ext.length)} ${i}${ext}`;
    const f = addVersion(thread, saveUploadAt(free, at, size), author);
    q('UPDATE file_docs SET folder_id=? WHERE id=?').run(dir, f.doc);
    return { doc: n(f.doc), upload: String(f.id) };
}
// ---------- files Nimbus puts there itself ----------
export const useFolder = () => !!Dir.store.dir;
// A file made by a bot, an app or an upload. kind picks the folder; models and materials get one each, for their other files.
export function place(kind, name, from, author) {
    Dir.needStore(typeof from === 'string' ? fs.statSync(from).size : from.length);
    const at = Dir.freePlace(FOLDERS[kind] || 'Other', name, kind === 'model' || kind === 'material'), size = Dir.put(at, from), d = addDoc(at, size, author);
    Dir.known(at, d.doc, d.upload);
    return d.doc;
}
// A new version takes the file's place; the old one moves to .nimbus/versions.
export function replaceFile(doc, from, author) {
    const d = getDoc(doc), old = d && readUpload(d.latest);
    if (!old?.at)
        return false;
    const at = old.at, r = row(at);
    Dir.needStore(fs.statSync(from).size);
    const kept = `${Dir.OWN}/versions/${old.id}/${path.posix.basename(at)}`, there = fs.existsSync(Dir.full(at));
    if (there)
        Dir.moveTo(at, kept);
    let size;
    try {
        size = Dir.put(at, from);
    }
    catch (e) {
        if (there)
            Dir.moveTo(kept, at);
        throw e;
    }
    if (there) {
        delete old.missing;
        old.at = kept;
        writeMeta(old);
    }
    const f = addVersion(d.thread, saveUploadAt(d.name, at, size), author);
    if (r)
        q('DELETE FROM asset_files WHERE path=?').run(at);
    Dir.known(at, doc, f.id);
    return true;
}
export const status = { live: false, running: false, done: 0, total: 0, at: 0, took: 0, error: '', note: '', added: 0, changed: 0, missing: 0, copies: 0, ignored: 0, busy: 0 };
let told = 0;
const tell = (now = false) => { if (now || Date.now() - told > 700) {
    told = Date.now();
    broadcast('assets_scan', status);
} };
let rulesNow = () => ({ name: '', rules: {} });
export const setRules = (f) => { rulesNow = f; };
// Scans run one after the other. A full one reads every folder; most only read the folders something changed in.
const allowed = () => featureOn('assetstorage');
let running = null, full = false, next = null;
const changedDirs = new Set();
let tries = 0;
const later = (ms) => { if (!next)
    next = setTimeout(() => { next = null; go(); }, ms).unref(); };
export function scanSoon() { full = true; return go(); }
function go() {
    if (running)
        return running;
    if (!allowed() || (!full && !changedDirs.size))
        return Promise.resolve();
    const only = full || !folders.size ? null : [...changedDirs];
    full = false;
    changedDirs.clear();
    running = scan(only).catch((e) => { status.error = String(e?.message || e); return true; }).then((news) => { status.running = false; status.at = Date.now(); running = null; if (news || !only) {
        tell(true);
        broadcast('studio_changed', {});
    } if (full || changedDirs.size)
        later(150); });
    return running;
}
async function scan(only) {
    if (!Dir.store.dir || !(await Dir.checkStore()))
        throw err(Dir.store.why || 'No asset folder is set');
    const started = Date.now(), lib = Dir.store.id, p = rulesNow();
    Object.assign(status, { running: true, done: 0, total: 0, error: '', note: 'Looking through the folder', busy: 0, ...(only ? {} : { added: 0, changed: 0 }) });
    if (!only)
        tell(true);
    const known = q("SELECT path, size, mtime, print, refs FROM asset_files WHERE lib=? AND state<>'missing'").all(lib).map((r) => ({ path: String(r.path), size: n(r.size), mtime: n(r.mtime), print: String(r.print || ''), refs: JSON.parse(String(r.refs || '[]')) }));
    const fresh = new Map(), info = new Map();
    const end = await new Promise((ok, no) => {
        const w = new Worker(new URL('./assetwalk.js', import.meta.url), { workerData: { assetScan: true, dir: Dir.store.dir, known, rules: p.rules, profile: p.name, only, dirs: [...folders] } });
        w.on('message', (m) => { if (m.error)
            return no(err(m.error)); if (m.end)
            return ok(m); for (const f of m.files) {
            fresh.set(f.path, f);
            info.set(f.path, f);
        } Object.assign(status, { done: m.done, total: m.total, note: m.total ? 'Reading new files' : 'Looking through the folder' }); tell(); });
        w.on('error', no);
        w.on('exit', () => no(err('The scan stopped')));
    });
    // The disk may have gone while it was being read: then what is "missing" is not missing.
    if (!(await Dir.checkStore()) || Dir.store.id !== lib)
        throw err(Dir.store.why || 'The asset folder changed during the scan');
    status.note = 'Updating the library';
    tell(true);
    const here = new Set(end.paths), unread = (at) => end.bad.some((b) => b === '' || at === b || at.startsWith(b + '/'));
    // Records are written in groups: one wait for the disk per group, not several per file. A group never outlasts one turn
    // of Nimbus's loop, so other work can't end up in it, and it stops after a few milliseconds to let that work go first.
    let open = false, since = 0, steps = 0;
    const flush = () => { if (open) {
        open = false;
        db.exec('COMMIT');
    } };
    const step = (work) => { if (!open) {
        db.exec('BEGIN');
        open = true;
        since = performance.now();
    } try {
        work();
    }
    catch (e) {
        flush();
        throw e;
    } steps++; if (performance.now() - since < 8)
        return false; flush(); status.done = Math.min(status.total, steps); tell(); return true; };
    // Files that aren't assets after all, such as a program's own test files: their records go, the files stay.
    const drop = new Set(end.drop), code = end.drop.filter((d) => d.endsWith('/')), notAsset = (at) => drop.has(at) || code.some((c) => at.startsWith(c));
    for (const r of q('SELECT path, doc_id, upload_id FROM asset_files WHERE lib=?').all(lib))
        if (notAsset(String(r.path)))
            step(() => forget(r));
    flush();
    const gone = q("SELECT path, print, size, doc_id FROM asset_files WHERE lib=?").all(lib).filter((r) => !here.has(String(r.path)) && !unread(String(r.path)) && !notAsset(String(r.path))), goneBy = new Map();
    for (const g of gone)
        if (g.print)
            goneBy.set(String(g.print), [...(goneBy.get(String(g.print)) || []), String(g.path)]);
    const print = new Map(q("SELECT path, print FROM asset_files WHERE lib=? AND state='' AND print<>'' AND doc_id IS NOT NULL").all(lib).filter((r) => here.has(String(r.path))).map((r) => [String(r.print), String(r.path)]));
    for (const f of [...fresh.values()].sort((a, b) => (a.path < b.path ? -1 : 1)))
        if (step(() => {
            const now = row(f.path), set = (at) => q("UPDATE asset_files SET path=?, size=?, mtime=?, print=?, refs=?, state='', same_as='', lib=? WHERE path=?").run(f.path, f.size, f.mtime, f.print, JSON.stringify(f.refs), lib, at);
            if (now && now.doc_id) {
                if (now.print && now.print !== f.print) {
                    newContent(now, f);
                    status.changed++;
                }
                set(f.path);
                print.set(f.print, f.path);
                return;
            }
            const from = (goneBy.get(f.print) || []).shift(); // the same file somewhere else: it was moved or renamed
            if (from) {
                if (now)
                    q('DELETE FROM asset_files WHERE path=?').run(f.path);
                moved(from, f.path);
                set(from);
                print.set(f.print, f.path);
                return;
            }
            const twin = print.get(f.print);
            if (twin && twin !== f.path) {
                q("INSERT OR REPLACE INTO asset_files (path, size, mtime, print, refs, state, same_as, lib) VALUES (?,?,?,?,?,'copy',?,?)").run(f.path, f.size, f.mtime, f.print, JSON.stringify(f.refs), twin, lib);
                return;
            }
            const d = addDoc(f.path, f.size, 'user:0');
            q("INSERT OR REPLACE INTO asset_files (path, doc_id, upload_id, size, mtime, print, refs, lib) VALUES (?,?,?,?,?,?,?,?)").run(f.path, d.doc, d.upload, f.size, f.mtime, f.print, JSON.stringify(f.refs), lib);
            print.set(f.print, f.path);
            status.added++;
        }))
            await breathe();
    flush();
    for (const g of gone)
        if (step(() => { const r = row(String(g.path)); if (!r || here.has(String(r.path)))
            return; if (r.doc_id)
            q("UPDATE asset_files SET state='missing' WHERE path=?").run(r.path);
        else
            q('DELETE FROM asset_files WHERE path=?').run(r.path); }))
            await breathe();
    flush();
    const was = q("SELECT path FROM asset_files WHERE lib=? AND state='missing'").all(lib).map((r) => String(r.path)).filter((at) => here.has(at));
    for (const at of was)
        if (step(() => { q("UPDATE asset_files SET state='' WHERE path=?").run(at); }))
            await breathe();
    flush();
    // The one copy that had the record is gone: another copy takes over at the next scan.
    if (q("DELETE FROM asset_files WHERE state='copy' AND lib=? AND same_as NOT IN (SELECT path FROM asset_files WHERE state='' AND doc_id IS NOT NULL)").run(lib).changes)
        full = true;
    partDocs = new Set(q("SELECT json_extract(x.value,'$.doc') AS d FROM studio_assets a, json_each(a.parts) x").all().map((r) => n(r.d)));
    for (const g of end.groups)
        if (step(() => group(g, info)))
            await breathe();
    flush();
    const count = (s) => n(q('SELECT COUNT(*) AS c FROM asset_files WHERE lib=? AND state=?').get(lib, s).c);
    Object.assign(status, { missing: count('missing'), copies: count('copy'), ...(only ? {} : { ignored: end.ignored }), busy: end.busy, took: Date.now() - started, note: '' });
    follow(end.dirs, end.lost, !only);
    tries = end.busy ? tries + 1 : 0;
    if (end.busy)
        setTimeout(() => { for (const d of end.busyIn)
            changedDirs.add(d); go(); }, Math.min(60_000, 1000 * 2 ** Math.max(0, tries - 5))).unref(); // a copy is done soon; a file it may not read is tried less and less
    const news = fresh.size > 0 || was.length > 0 || gone.some((g) => g.state !== 'missing') || end.drop.length > 0;
    if (news)
        broadcast('docs_changed', { drive: true });
    return news;
}
// ---------- changes, as they happen ----------
// The system says which folder something changed in, also for files that arrive over the shared drive. A folder on a NAS
// can't say so: there, and when the system has no room for more watches, Nimbus looks through everything more often.
const folders = new Set(), watches = new Map(), WHOLE = process.platform !== 'linux', MOST = 30_000;
let first = 0, quiet = null;
function noticed(dir) {
    while (dir && !folders.has(dir))
        dir = path.posix.dirname(dir) === '.' ? '' : path.posix.dirname(dir);
    changedDirs.add(dir);
    const now = Date.now();
    first ||= now;
    if (quiet)
        clearTimeout(quiet); // a copy still going on is waited for, but not forever
    quiet = setTimeout(() => { quiet = null; first = 0; go(); }, Math.max(0, Math.min(250, first + 3000 - now))).unref();
}
function unfollow() { for (const w of watches.values())
    w.close(); watches.clear(); folders.clear(); status.live = false; }
function watch(dir) {
    if (watches.has(dir))
        return true;
    if (watches.size >= MOST)
        return false;
    try {
        const w = fs.watch(path.join(Dir.store.dir, dir), { persistent: false, recursive: WHOLE }, (_, name) => {
            const at = String(name || '').replaceAll('\\', '/');
            if (at && at.split('/').some(skipName))
                return;
            if (!WHOLE)
                return noticed(dir);
            if (!at)
                return void scanSoon();
            const d = path.posix.dirname(at);
            noticed(d === '.' ? '' : d);
        });
        w.on('error', () => { w.close(); watches.delete(dir); });
        watches.set(dir, w);
        return true;
    }
    catch {
        return false;
    }
}
function follow(dirs, lost, whole) {
    if (whole) {
        const now = new Set(dirs);
        for (const d of [...folders])
            if (!now.has(d))
                lost.push(d + '/');
    }
    for (const d of [...folders])
        if (lost.some((l) => d + '/' === l || d.startsWith(l))) {
            folders.delete(d);
            watches.get(d)?.close();
            watches.delete(d);
        }
    const news = dirs.filter((d) => !folders.has(d));
    for (const d of news)
        folders.add(d);
    if (Dir.store.network) {
        status.live = false;
        return;
    }
    const all = (WHOLE ? [''] : [...folders]).map(watch).every(Boolean);
    status.live = all;
    if (all)
        for (const d of news)
            changedDirs.add(d); // what came in just before the watch began
}
function forget(r) {
    if (r.doc_id && q('SELECT 1 FROM studio_assets WHERE doc_id=? AND auto=0').get(r.doc_id))
        return; // you or a bot worked on it
    if (r.doc_id) {
        q('DELETE FROM studio_assets WHERE doc_id=?').run(r.doc_id);
        q('DELETE FROM file_versions WHERE doc_id=?').run(r.doc_id);
        q('DELETE FROM file_docs WHERE id=?').run(r.doc_id);
        if (/^[\w-]{8,}$/.test(String(r.upload_id)))
            fs.rmSync(path.join(UPLOADS, String(r.upload_id)), { recursive: true, force: true });
    }
    q('DELETE FROM asset_files WHERE path=?').run(String(r.path));
}
// Changed on disk by a program: the record gets a new id, so nobody is shown the old picture from a cache.
function newContent(now, f) {
    const old = readUpload(now.upload_id);
    if (!old)
        return;
    delete old.missing;
    const up = saveUploadAt(old.name, f.path, f.size, Object.fromEntries(Object.entries(old).filter(([k]) => !['id', 'name', 'at', 'size', 'tags', 'caption', 'tagged_at'].includes(k))));
    q('UPDATE file_versions SET upload_id=? WHERE upload_id=?').run(up.id, old.id);
    q('UPDATE file_docs SET latest=?, size=?, updated_at=unixepoch() WHERE latest=?').run(up.id, f.size, old.id);
    q('UPDATE asset_files SET upload_id=? WHERE path=?').run(up.id, f.path);
    if (f.checked)
        q('UPDATE studio_assets SET checked=? WHERE doc_id=?').run(JSON.stringify(f.checked), now.doc_id);
    fs.rmSync(path.join(UPLOADS, old.id), { recursive: true, force: true });
}
function moved(from, to) {
    const r = row(from);
    if (!r?.doc_id)
        return;
    const f = readUpload(r.upload_id), d = getDoc(r.doc_id);
    if (!f || !d)
        return;
    delete f.missing;
    f.at = to;
    const dir = folderFor(path.posix.dirname(to)), thread = 'drive:' + dir, name = safeName(path.posix.basename(to)), ext = path.extname(name);
    let free = name;
    for (let i = 2; q('SELECT 1 FROM file_docs WHERE thread=? AND name=? AND id<>?').get(thread, free, d.id); i++)
        free = `${name.slice(0, name.length - ext.length)} ${i}${ext}`;
    f.name = free;
    writeMeta(f);
    q('UPDATE file_docs SET thread=?, folder_id=?, name=? WHERE id=?').run(thread, dir, free, d.id);
}
// One asset for files that belong together. What you changed yourself is left alone (auto=0).
let partDocs = new Set();
function group(g, info) {
    const m = row(g.main);
    if (!m?.doc_id)
        return;
    const parts = g.parts.flatMap((p) => { const r = row(p.path), twin = r?.state === 'copy' ? row(String(r.same_as)) : r; return twin?.doc_id && twin.doc_id !== m.doc_id ? [{ doc: n(twin.doc_id), label: p.label }] : []; });
    const old = q('SELECT id, kind, parts, auto FROM studio_assets WHERE doc_id=?').get(m.doc_id), was = JSON.parse(String(old?.parts || '[]')), more = parts.filter((p) => !was.some((x) => x.doc === p.doc)), i = info.get(g.main) || { license: '', checked: null, tags: nameTags(g.main) };
    for (const p of parts)
        partDocs.add(p.doc);
    for (const p of more)
        q('DELETE FROM studio_assets WHERE doc_id=? AND auto=1').run(p.doc);
    if (old) {
        const kind = n(old.auto) ? g.kind : String(old.kind);
        if (more.length || kind !== old.kind)
            q('UPDATE studio_assets SET parts=?, kind=? WHERE id=?').run(JSON.stringify([...was, ...more]), kind, old.id);
        return;
    }
    if (partDocs.has(n(m.doc_id)))
        return; // it belongs to another asset
    q("INSERT INTO studio_assets (doc_id, kind, source, prompt, model, seed, license, url, tags, checked, parts, auto) VALUES (?,?,'Asset folder','','','',?,'',?,?,?,1)").run(m.doc_id, g.kind, i.license, i.tags.join(', ').slice(0, 300), i.checked ? JSON.stringify(i.checked) : null, JSON.stringify(parts));
}
// ---------- files from before there was an asset folder ----------
const ELSEWHERE = "SELECT a.id, a.kind, a.parts, a.doc_id FROM studio_assets a JOIN file_docs d ON d.id=a.doc_id WHERE d.trashed_at IS NULL AND d.thread LIKE 'drive:%'";
const older = () => q(ELSEWHERE).all().flatMap((a) => [n(a.doc_id), ...JSON.parse(String(a.parts || '[]')).map((p) => n(p.doc))].map((doc) => ({ doc, kind: String(a.kind) }))).flatMap((x) => { const d = getDoc(x.doc), f = d && readUpload(d.latest); return f && !f.at ? [{ ...x, f }] : []; });
export const olderCount = () => { const l = older(); return { files: l.length, bytes: l.reduce((s, x) => s + x.f.size, 0) }; };
export const moving = { running: false, done: 0, total: 0, error: '' };
// Copies each file, checks its size, points the record at the copy, and only then removes the old one.
export async function moveOlder() {
    if (moving.running)
        return;
    const list = older();
    Object.assign(moving, { running: true, done: 0, total: list.length, error: '' });
    try {
        for (const { doc, kind, f } of list) {
            Dir.needStore(f.size);
            const from = uploadPath(f), at = Dir.freePlace(FOLDERS[kind] || 'Other', f.name, kind === 'model' || kind === 'material'), to = Dir.full(at), tmp = Dir.tmpPath();
            try {
                await fsp.copyFile(from, tmp);
                if ((await fsp.stat(tmp)).size !== (await fsp.stat(from)).size)
                    throw err('A copy was cut short');
                await fsp.mkdir(path.dirname(to), { recursive: true });
                if (fs.existsSync(to))
                    throw err(`${at} already exists`);
                await fsp.rename(tmp, to);
            }
            finally {
                await fsp.rm(tmp, { force: true });
            }
            const now = readUpload(f.id);
            if (!now) {
                Dir.recycle(at);
                continue;
            }
            now.at = at;
            writeMeta(now);
            Dir.known(at, doc, f.id);
            await fsp.rm(from, { force: true });
            moving.done++;
            broadcast('assets_scan', status);
        }
    }
    catch (e) {
        moving.error = String(e.message);
    }
    finally {
        moving.running = false;
        broadcast('assets_scan', status);
    }
}
// ---------- now and then ----------
Dir.onStore(() => { unfollow(); broadcast('assets_scan', status); broadcast('studio_changed', {}); if (Dir.store.online)
    setTimeout(scanSoon, 500).unref(); });
if (Dir.store.online)
    setTimeout(scanSoon, 1500).unref();
onFeature((id, on) => { if (id !== 'assetstorage')
    return; if (!on)
    unfollow();
else if (Dir.store.online)
    setTimeout(scanSoon, 500).unref(); });
// Everything is still looked through now and then: every 10 minutes, or every 30 seconds where changes can't be noticed.
setInterval(() => { if (Dir.store.online && !running && Date.now() - status.at > Math.max(status.live ? 10 * 60_000 : 30_000, status.took * 20))
    scanSoon(); }, 15_000).unref();
