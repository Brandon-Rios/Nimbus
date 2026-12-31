// Generated from src/studio.ts by npm run build. Edit the TypeScript source.
// 3D Studio: the page behind "3D Studio" in the side menu, and what bots do with bin/studio.mjs.
// Project rules and automatic checks, the asset library with its records, the GPU queue (WanGP and app jobs),
// Poly Haven, and pipelines: your own order of steps, such as idea to Unreal. pcapps.ts talks to the PC.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db, q, botDir, DATA_DIR, getSetting, setSetting } from './db.js';
import { broadcast } from './events.js';
import { usingPc } from './pcuse.js';
import { featureOn, onFeature } from './features.js';
import { UPLOADS, readUpload, uploadPath, saveUpload, saveUploadFile, addVersion, getDoc, safeName, botFileLimit } from './files.js';
import { finishedModel } from './chatmodels.js';
import { addMessage, runBot, stopRun, afterRun } from './runner.js';
import { createThread } from './threads.js';
import { inspect, check, report, cleanRules, packGltf, isModel, MODEL_RE, CONVERT_RE, DEFAULT_RULES } from './models3d.js';
import * as PC from './pc.js';
import * as Apps from './pcapps.js';
import { KINDS as ASSET_KINDS, MAP_LABELS, MAP_NAMES, PC_FOLDER, saveScript, useScript, listScript, answer } from './assettools.js';
import * as Folder from './assetscan.js';
import { mapOf } from './assetwalk.js';
import { store as assetDisk } from './assetdir.js';
import { registerAssetSetup } from './assetsetup.js';
import { registerShots } from './shots.js';
import { openBlend } from './openblend.js';
import { getFromUnreal, linked as unrealLinked, linkUnreal, registerUnreal, sendToUnreal } from './unreal.js';
import { STUDIO_APPS, studioApp, studioAsk, studioHeavy, studioReads } from './studioapps.js';
import { isCraft } from './craftapps.js';
db.exec(`
CREATE TABLE IF NOT EXISTS studio_profiles (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, rules TEXT, notes TEXT DEFAULT '', is_default INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS studio_assets (id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id INTEGER UNIQUE, kind TEXT, source TEXT, prompt TEXT, model TEXT, seed TEXT, license TEXT, url TEXT, tags TEXT DEFAULT '',
  profile_id INTEGER, checked TEXT, parent_id INTEGER, created_at INTEGER DEFAULT (unixepoch()));
CREATE TABLE IF NOT EXISTS studio_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, app TEXT, kind TEXT, title TEXT, args TEXT, status TEXT DEFAULT 'queued', note TEXT DEFAULT '', pct INTEGER, assets TEXT DEFAULT '[]', result TEXT, start_after INTEGER,
  bot_id INTEGER, thread TEXT, pipe_id INTEGER, remote_id TEXT, created_at INTEGER DEFAULT (unixepoch()), started_at INTEGER, ended_at INTEGER);
CREATE TABLE IF NOT EXISTS studio_pipes (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, idea TEXT, profile_id INTEGER, status TEXT DEFAULT 'working', note TEXT DEFAULT '',
  run_id INTEGER, created_at INTEGER DEFAULT (unixepoch()), updated_at INTEGER DEFAULT (unixepoch()));
CREATE TABLE IF NOT EXISTS studio_recipes (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, steps TEXT);`);
for (const c of ['steps TEXT', 'threads TEXT', 'at INTEGER DEFAULT 0', 'start_image INTEGER', 'start_model INTEGER'])
    if (!q('SELECT 1 FROM pragma_table_info(?) WHERE name=?').get('studio_pipes', c.split(' ')[0]))
        db.exec(`ALTER TABLE studio_pipes ADD COLUMN ${c}`);
// held: waits until you say so. ord: "Run next" gives a job a lower number than the others. tries: times it was started over.
for (const c of ['held', 'ord', 'tries'])
    if (!q('SELECT 1 FROM pragma_table_info(?) WHERE name=?').get('studio_jobs', c))
        db.exec(`ALTER TABLE studio_jobs ADD COLUMN ${c} INTEGER DEFAULT 0`);
// parts: other files of the same asset, such as its .blend. pc_key: the result in WanGP it came from. hidden: you took it off the page. auto: a folder scan made it, and you haven't changed it.
for (const c of ['bot_id INTEGER', 'project_id INTEGER', "parts TEXT DEFAULT '[]'", 'pc_key TEXT', 'hidden INTEGER DEFAULT 0', 'auto INTEGER DEFAULT 0', 'pc_at TEXT', 'ai_at INTEGER'])
    if (!q('SELECT 1 FROM pragma_table_info(?) WHERE name=?').get('studio_assets', c.split(' ')[0]))
        db.exec(`ALTER TABLE studio_assets ADD COLUMN ${c}`);
const err = (message, status = 400) => Object.assign(new Error(message), { status });
const changed = () => broadcast('studio_changed', {});
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const errors = (e) => String(e?.message || e).slice(0, 600);
// ---------- project rules ----------
if (!q('SELECT 1 FROM studio_profiles').get())
    q('INSERT INTO studio_profiles (name, rules, is_default) VALUES (?,?,1)').run('Unreal, static props', JSON.stringify(DEFAULT_RULES));
const profileRow = (r) => ({ id: r.id, name: r.name, notes: r.notes, isDefault: !!r.is_default, rules: cleanRules(JSON.parse(r.rules)) });
export const profiles = () => q('SELECT * FROM studio_profiles ORDER BY is_default DESC, name').all().map(profileRow);
export function profile(ref = null) {
    const all = profiles();
    if (ref == null || ref === '')
        return all[0];
    const p = all.find((x) => String(x.id) === String(ref) || x.name.toLowerCase() === String(ref).toLowerCase());
    if (!p)
        throw err(`No project profile called “${ref}”`, 404);
    return p;
}
function saveProfile(b, id) {
    const name = text(b.name, 80);
    if (!name)
        throw err('Give the profile a name');
    const rules = JSON.stringify(cleanRules(b.rules)), notes = text(b.notes, 4000);
    if (id) {
        if (!q('UPDATE studio_profiles SET name=?, rules=?, notes=? WHERE id=?').run(name, rules, notes, id).changes)
            throw err('That profile was deleted', 404);
    }
    else
        id = Number(q('INSERT INTO studio_profiles (name, rules, notes) VALUES (?,?,?)').run(name, rules, notes).lastInsertRowid);
    if (b.isDefault)
        q('UPDATE studio_profiles SET is_default=(id=?)').run(id);
    changed();
    return profile(id);
}
const checkFile = (file, name, p = profile()) => { const info = inspect(file, name); return { profile: p.name, info, ...check(info, name, p.rules) }; };
const kindOf = (name) => (/\.blend$/i.test(name) ? 'blend' : isModel(name) ? 'model' : /\.(hdr|exr)$/i.test(name) ? 'light' : /\.(png|jpe?g|webp|gif)$/i.test(name) ? 'image' : /\.(mp4|webm|mov)$/i.test(name) ? 'video' : /\.(wav|mp3|flac|ogg)$/i.test(name) ? 'audio' : 'other');
function folder() {
    const r = q("SELECT id FROM drive_folders WHERE name='3D Studio' AND parent_id IS NULL AND trashed_at IS NULL").get();
    if (r)
        return Number(r.id);
    return Number(q("INSERT INTO drive_folders (name, parent_id) VALUES ('3D Studio', NULL)").run().lastInsertRowid);
}
const projectOf = (thread) => (/^t:\d+$/.test(String(thread)) && q('SELECT project_id FROM threads WHERE id=?').get(Number(String(thread).slice(2)))?.project_id) || null;
// Puts a file in Files → 3D Studio. `take`: move the file instead of copying it.
// With an asset folder set, it goes there instead (Settings → Asset storage).
function store(name, from, author, take = false, kind = '') {
    if (Folder.useFolder()) {
        const doc = Folder.place(kind || kindOf(name), name, from, author);
        if (take && typeof from === 'string')
            fs.rmSync(from, { force: true });
        return doc;
    }
    const dir = folder(), clean = safeName(name), stem = clean.replace(/\.[^.]+$/, ''), ext = path.extname(clean);
    let n = clean;
    for (let i = 2; q('SELECT 1 FROM file_docs WHERE thread=? AND name=?').get('drive:' + dir, n); i++)
        n = `${stem} ${i}${ext}`;
    const f = addVersion('drive:' + dir, typeof from === 'string' ? saveUploadFile(n, from) : saveUpload(n, from), author);
    q('UPDATE file_docs SET folder_id=? WHERE id=?').run(dir, f.doc);
    if (take && typeof from === 'string')
        fs.rmSync(from, { force: true });
    return Number(f.doc);
}
// …and writes down where it came from.
const keep = (name, from, rec, author = 'user:0', take = false) => record3d(store(name, from, author, take, rec.kind), { bot: Number(/^bot:(\d+)$/.exec(author)?.[1]) || null, ...rec });
function record3d(doc, r) {
    const f = readUpload(getDoc(doc)?.latest);
    if (!f)
        throw err('That file is gone', 404);
    let checked = null;
    if (isModel(f.name))
        try {
            checked = checkFile(uploadPath(f), f.name, profile(r.profile));
        }
        catch { /* unreadable: no check */ }
    const v = [r.kind && !(r.kind === 'model' && kindOf(f.name) === 'blend') ? r.kind : kindOf(f.name), text(r.source, 80), text(r.prompt, 4000), text(r.model, 200), text(r.seed, 40), text(r.license, 200), /^https:\/\//.test(r.url || '') ? text(r.url, 500) : '', text(r.tags, 300), r.profile || null, checked && JSON.stringify(checked), r.parent || null, r.bot || null, r.project || null, JSON.stringify(r.parts || []), r.key || null];
    const id = q('SELECT id FROM studio_assets WHERE doc_id=?').get(doc)?.id;
    if (id)
        q('UPDATE studio_assets SET kind=?, source=?, prompt=?, model=?, seed=?, license=?, url=?, tags=?, profile_id=?, checked=?, parent_id=?, bot_id=COALESCE(?,bot_id), project_id=COALESCE(?,project_id), parts=?, pc_key=COALESCE(?,pc_key), hidden=0, auto=0 WHERE id=?').run(...v, id);
    else
        q('INSERT INTO studio_assets (kind, source, prompt, model, seed, license, url, tags, profile_id, checked, parent_id, bot_id, project_id, parts, pc_key, doc_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(...v, doc);
    broadcast('docs_changed', { drive: true });
    changed();
    return asset(id || q('SELECT id FROM studio_assets WHERE doc_id=?').get(doc).id);
}
const ASSET = 'SELECT a.*, d.name, d.latest, d.size, b.name AS bot, p.name AS project, w.path AS place, w.state AS place_state FROM studio_assets a JOIN file_docs d ON d.id=a.doc_id LEFT JOIN asset_files w ON w.upload_id=d.latest LEFT JOIN bots b ON b.id=a.bot_id LEFT JOIN projects p ON p.id=a.project_id WHERE d.trashed_at IS NULL AND a.hidden=0';
const partsOf = (a) => JSON.parse(a.parts || '[]').flatMap((p) => { const d = q('SELECT id, name, latest, size FROM file_docs WHERE id=? AND trashed_at IS NULL').get(p.doc); return d ? [{ label: p.label, id: String(d.latest), name: String(d.name), size: Number(d.size), doc: Number(d.id) }] : []; });
const assetView = (a) => a && { id: a.id, doc: a.doc_id, kind: a.kind, source: a.source, pcAt: a.pc_at || '', prompt: a.prompt, model: a.model, seed: a.seed, license: a.license, url: a.url, tags: a.tags, parent: a.parent_id, created: a.created_at, bot: a.bot, botId: a.bot_id, project: a.project, projectId: a.project_id, parts: partsOf(a), folder: a.place ? String(a.place).replace(/\/?[^/]*$/, '') : null, missing: a.place ? a.place_state === 'missing' || !assetDisk.online : false, checked: a.checked ? JSON.parse(a.checked) : null,
    file: { id: a.latest, name: a.name, size: a.size, doc: a.doc_id } };
export const asset = (id) => assetView(q(`${ASSET} AND a.id=?`).get(Number(id)));
linkUnreal({ needAsset: (id) => needAsset(id), keep: keep, recheck: (id) => { const a = needAsset(id); let c = null; if (isModel(a.file.name))
        try {
            c = checkFile(pathOf(a), a.file.name);
        }
        catch { /* unreadable: no check */ } q('UPDATE studio_assets SET checked=? WHERE id=?').run(c && JSON.stringify(c), id); broadcast('docs_changed', { drive: true }); changed(); } });
function needAsset(id, kind) { const a = asset(id); if (!a)
    throw err('That asset isn’t in the library', 404); if (kind && a.kind !== kind)
    throw err(kind === 'image' ? 'Choose a picture' : 'Choose a 3D model'); return a; }
export function assets(search = '', kind = '', limit = 200) {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8), args = [];
    let sql = ASSET;
    if (kind) {
        sql += ' AND a.kind=?';
        args.push(kind);
    }
    for (const w of words) {
        sql += " AND instr(lower(d.name||' '||a.tags||' '||a.prompt||' '||a.source||' '||a.model||' '||COALESCE(w.path,'')), ?)>0";
        args.push(w);
    }
    return q(`${sql} ORDER BY a.created_at DESC, a.id DESC LIMIT ${Math.min(500, limit)}`).all(...args).map(assetView);
}
// Pictures bots made in chats (tagged generated, see runner.ts) are assets too. Looks only at files added since last time.
function syncMade() {
    const from = Number(getSetting('studio_assets_seen') || 0), rows = q("SELECT id, name, latest, thread, (SELECT v.author FROM file_versions v WHERE v.upload_id=file_docs.latest) AS author FROM file_docs WHERE id>? AND (mime LIKE 'image/%' OR mime LIKE 'video/%' OR mime LIKE 'audio/%') ORDER BY id").all(from);
    if (!rows.length)
        return;
    db.exec('BEGIN');
    try {
        for (const d of rows) {
            const m = readUpload(d.latest);
            if (!m?.generated || /-preview\.png$/i.test(d.name))
                continue;
            q('INSERT OR IGNORE INTO studio_assets (doc_id, kind, source, prompt, model, tags, bot_id, project_id, created_at) SELECT id, ?, ?, ?, ?, ?, ?, ?, created_at FROM file_docs WHERE id=?').run(kindOf(d.name), text(m.via || 'Made in a chat', 80), text(m.prompt, 4000), '', text((m.tags || []).join(', '), 300), Number(m.by ?? /^bot:(\d+)$/.exec(d.author || '')?.[1]) || null, projectOf(d.thread), d.id);
        }
        setSetting('studio_assets_seen', String(rows.at(-1).id));
        db.exec('COMMIT');
    }
    catch (e) {
        db.exec('ROLLBACK');
        throw e;
    }
}
// The Assets page: one page of results, and what there is to filter by.
function assetPage(sp) {
    syncMade();
    const get = (k) => text(sp.get(k), 200), words = get('q').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8), args = [];
    let where = '';
    const add = (sql, ...v) => { where += ' AND ' + sql; args.push(...v); };
    if (get('source'))
        add('a.source=?', get('source'));
    if (get('bot'))
        add('a.bot_id=?', Number(get('bot')));
    if (get('project'))
        add('a.project_id=?', Number(get('project')));
    if (get('missing'))
        add("w.state='missing'");
    for (const w of words)
        add("instr(lower('#'||a.id||' '||d.name||' '||COALESCE(a.tags,'')||' '||COALESCE(a.prompt,'')||' '||COALESCE(a.source,'')||' '||COALESCE(a.model,'')||' '||COALESCE(b.name,'')||' '||COALESCE(p.name,'')||' '||COALESCE(w.path,'')), ?)>0", w);
    const from = ASSET.slice(ASSET.indexOf(' FROM ')), counts = {};
    for (const r of q(`SELECT a.kind AS k, COUNT(*) AS n${from}${where} GROUP BY a.kind`).all(...args))
        counts[String(r.k)] = Number(r.n);
    const fits = Object.values(counts).reduce((s, x) => s + x, 0), kind = get('kind'), offset = Math.max(0, Math.floor(Number(sp.get('offset')) || 0)), order = { name: 'd.name COLLATE NOCASE, a.id', size: 'd.size DESC, a.id DESC', old: 'a.created_at, a.id' }[get('sort')] || 'a.created_at DESC, a.id DESC';
    const items = q(`${ASSET}${where}${kind ? ' AND a.kind=?' : ''} ORDER BY ${order} LIMIT 60 OFFSET ?`).all(...args, ...(kind ? [kind] : []), offset).map(assetView), pick = (id, name) => q(`SELECT DISTINCT ${id} AS id, ${name} AS name${from} AND ${name} IS NOT NULL ORDER BY 2 COLLATE NOCASE`).all();
    return { items, total: kind ? counts[kind] || 0 : fits, all: fits, any: fits > 0 || !!q(`SELECT 1${from} LIMIT 1`).get(), offset, counts, sources: q(`SELECT DISTINCT a.source AS s${from} AND a.source<>'' ORDER BY 1`).all().map((r) => r.s), bots: pick('a.bot_id', 'b.name'), projects: pick('a.project_id', 'p.name'), saveAll: getSetting('studio_save_all') === '1',
        disk: { on: !!assetDisk.dir, online: assetDisk.online, why: assetDisk.why, scan: Folder.status } };
}
const pathOf = (a) => { const f = readUpload(a.file.id); if (!f)
    throw err('That file is gone', 404); return uploadPath(f); };
// ---------- Poly Haven (free CC0 models, textures and skies) ----------
const PH = 'https://api.polyhaven.com', PH_HEAD = { 'user-agent': '3d-asset-client/1.0' }, PH_TYPES = ['models', 'textures', 'hdris'];
const phLists = new Map();
async function phGet(url, max) {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !/^(api|cdn)\.polyhaven\.com$|^dl\.polyhaven\.org$/.test(u.hostname))
        throw err('Not a Poly Haven address');
    const r = await fetch(u, { headers: PH_HEAD, redirect: 'error', signal: AbortSignal.timeout(180_000) }).catch(() => { throw err('Poly Haven isn’t answering', 502); });
    if (!r.ok || !r.body)
        throw err(`Poly Haven answered ${r.status}`, 502);
    const parts = [];
    let n = 0;
    for await (const c of r.body) {
        n += c.length;
        if (n > max)
            throw err('That download is too big. Choose a lower resolution.', 413);
        parts.push(Buffer.from(c));
    }
    return Buffer.concat(parts);
}
async function phList(type) {
    if (!PH_TYPES.includes(type))
        throw err('Choose models, textures or hdris');
    const c = phLists.get(type);
    if (c && Date.now() - c.at < 6 * 3600_000)
        return c.list;
    const list = JSON.parse((await phGet(`${PH}/assets?type=${type}`, 60e6)).toString('utf8'));
    phLists.set(type, { at: Date.now(), list });
    return list;
}
export async function phSearch(type, search) {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean), list = await phList(type);
    return Object.entries(list).filter(([id, a]) => { const t = [id, a.name, ...(a.tags || []), ...(a.categories || [])].join(' ').toLowerCase(); return words.every((w) => t.includes(w)); })
        .sort(([, a], [, b]) => (b.download_count || 0) - (a.download_count || 0)).slice(0, 60).map(([id, a]) => ({ id, name: a.name, type, polycount: a.polycount || null, authors: Object.keys(a.authors || {}), tags: (a.tags || []).slice(0, 8) }));
}
async function phImport(type, id, res = '2k', author = 'user:0') {
    const list = await phList(type), a = Object.hasOwn(list, id) && list[id];
    if (!a)
        throw err('Poly Haven doesn’t have that asset', 404);
    if (!/^(1|2|4|8)k$/.test(res))
        throw err('Resolution is 1k, 2k, 4k or 8k');
    const files = JSON.parse((await phGet(`${PH}/files/${encodeURIComponent(id)}`, 20e6)).toString('utf8'));
    const rec = { source: 'Poly Haven', license: 'CC0 (public domain)', url: `https://polyhaven.com/a/${encodeURIComponent(id)}`, tags: (a.tags || []).slice(0, 12).join(', '), model: Object.keys(a.authors || {}).join(', '), ...(type === 'textures' ? { kind: 'material' } : {}) };
    if (type === 'hdris') {
        const f = files.hdri?.[res]?.hdr || files.hdri?.['1k']?.hdr;
        if (!f)
            throw err('No file in that size', 404);
        return keep(`HDRI_${id}_${res}.hdr`, await phGet(f.url, 600e6), rec, author);
    }
    const g = (files.gltf?.[res] || files.gltf?.['1k'])?.gltf;
    if (!g)
        throw err('No glTF file in that size', 404);
    const parts = new Map();
    let total = 0;
    for (const [name, f] of Object.entries(g.include || {})) {
        const b = await phGet(f.url, 600e6);
        total += b.length;
        if (total > 900e6)
            throw err('That download is too big. Choose a lower resolution.', 413);
        if (f.md5 && crypto.createHash('md5').update(b).digest('hex') !== f.md5)
            throw err('A file arrived damaged. Try again.', 502);
        parts.set(name, b);
    }
    return keep(`${type === 'textures' ? 'M' : 'SM'}_${id}.glb`, packGltf(JSON.parse((await phGet(g.url, 50e6)).toString('utf8')), parts), rec, author);
}
const TASKS = { image: 'gen_image', video: 'gen_video', model: 'gen_3d', texture: 'texture_3d' };
const live = new Map();
const jobRow = (j) => ({ ...j, args: JSON.parse(j.args || '{}'), assets: JSON.parse(j.assets || '[]').map(asset).filter(Boolean), bot: j.bot_id && q('SELECT name FROM bots WHERE id=?').get(j.bot_id)?.name, result: j.result ? JSON.parse(j.result) : null });
export const jobs = (limit = 60) => q(`SELECT * FROM studio_jobs ORDER BY CASE status WHEN 'running' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END, CASE WHEN status='queued' THEN remote_id IS NULL ELSE 0 END, CASE WHEN status='queued' THEN ord ELSE 0 END, CASE WHEN status IN ('running','queued') THEN id ELSE -id END LIMIT ?`).all(limit).map(jobRow);
export const job = (id) => { const j = q('SELECT * FROM studio_jobs WHERE id=?').get(Number(id)); return j ? jobRow(j) : null; };
function setJob(id, v) { const k = Object.keys(v); q(`UPDATE studio_jobs SET ${k.map((x) => x + '=?').join(', ')} WHERE id=?`).run(...Object.values(v), id); changed(); }
function when(at) { if (!at)
    return null; const t = typeof at === 'number' ? at : Date.parse(String(at)) / 1000; if (!Number.isFinite(t))
    throw err('I can’t read that start time. Use a date and time such as 2030-01-31T22:00.'); return Math.round(t); }
function addJob(app, kind, title, args, at, who) {
    if (q("SELECT COUNT(*) AS n FROM studio_jobs WHERE status='queued'").get().n >= 200)
        throw err('The queue is full (200 jobs)');
    const id = Number(q('INSERT INTO studio_jobs (app, kind, title, args, start_after, bot_id, thread, pipe_id) VALUES (?,?,?,?,?,?,?,?)').run(app, kind, text(title, 160), JSON.stringify(args), when(at), who.bot || null, who.thread || null, who.pipe || null).lastInsertRowid);
    changed();
    setImmediate(tick);
    return job(id);
}
export function make(b, who = {}) {
    const kind = String(b.kind);
    if (!Object.hasOwn(TASKS, kind))
        throw err('Choose image, video, model or texture');
    const prompt = text(b.prompt, 4000), image = b.image ? needAsset(b.image, 'image') : null, mesh = b.mesh ? needAsset(b.mesh, 'model') : null;
    if (!prompt && ['image', 'video'].includes(kind))
        throw err('Describe what to make');
    if (kind === 'model' && !image)
        throw err('A 3D model is made from a picture of the object. Make or choose a picture first.');
    if (kind === 'texture' && (!image || !mesh))
        throw err('Texturing needs a model and a picture of it');
    const seed = b.seed === '' || b.seed == null ? null : Math.trunc(Number(b.seed));
    if (seed !== null && !Number.isFinite(seed))
        throw err('The seed is a whole number');
    return addJob('wangp', kind, text(b.title, 120) || prompt || `3D model from ${image.file.name}`, { prompt, negative: text(b.negative, 2000), seed, template: text(b.template, 160), image: image?.id || null, mesh: mesh?.id || null, name: text(b.name, 80), profile: b.profile || null }, b.at, who);
}
export function queueCall(b, who) {
    const a = studioApp(b.app), tool = text(b.tool, 120), args = b.args && typeof b.args === 'object' ? b.args : {};
    if (!a || !tool)
        throw err('Name the app and the tool');
    const why = studioAsk(`mcp__${a.id}__${tool}`, args);
    if (why)
        throw err(`${why}, so it can’t wait in the queue. Call the tool directly, and the user is asked.`, 403);
    return addJob(a.id, 'call', b.title || `${a.name}: ${tool}`, { tool, args }, b.at, who);
}
export function cancelJob(id) {
    const j = job(id);
    if (!j)
        throw err('No such job', 404);
    if (!['queued', 'running'].includes(j.status))
        return j;
    setJob(j.id, { status: 'cancelled', note: 'Cancelled', ended_at: Math.floor(Date.now() / 1000) });
    live.get(j.id)?.abort();
    const end = job(j.id);
    if (j.pipe_id)
        pipeJob(end);
    return end;
}
// ---------- hold, run next ----------
const inLine = (id) => { const j = job(id); if (!j)
    throw err('No such job', 404); if (j.status !== 'queued')
    throw err(j.status === 'running' ? 'That job is already running' : 'That job isn’t waiting any more', 409); if (j.remote_id)
    throw err('Nimbus is picking this job up again in WanGP. Try again in a moment.', 409); return j; };
// Stops a job that is generating and puts it back in the queue. WanGP can't pause one over MCP, so it starts over later.
// Not for other apps: half of an edit may already be in the scene, and doing it again could apply it twice.
function startOver(j, v) {
    if (j.app !== 'wangp' || j.kind === 'call')
        throw err(`${studioApp(j.app)?.name || 'This app'} can’t stop this and safely do it again. Let it finish, or cancel it.`, 409);
    if (!j.remote_id)
        throw err('That job is just starting. Try again in a few seconds.', 409);
    setJob(j.id, { status: 'queued', remote_id: null, pct: null, started_at: null, tries: j.tries + 1, ...v });
    live.get(j.id)?.abort();
}
export function holdJob(id, restart = false) {
    const j = job(id);
    if (j?.status !== 'running') {
        setJob(inLine(id).id, { held: 1, note: 'On hold' });
        return job(id);
    }
    if (!restart)
        throw err('That job is already running. Holding it means starting it over later.', 409);
    startOver(j, { held: 1, note: 'On hold. It starts over when you continue it.' });
    return job(id);
}
export function continueJob(id) { setJob(inLine(id).id, { held: 0, note: '' }); setImmediate(tick); return job(id); }
// First in line. now: also stops the WanGP job that is running, which then goes second and starts over.
export function nextJob(id, now = false) {
    const j = inLine(id), first = Number(q("SELECT COALESCE(MIN(ord),0) AS n FROM studio_jobs WHERE status='queued'").get().n);
    if (now) {
        const pc = Apps.appPc(j.app), app = pc?.studio?.apps.find((a) => a.id === j.app); // don't lose the running job's progress for one that can't start
        if (!app?.open && !app?.auto)
            throw err(`${studioApp(j.app)?.name} isn’t open on the PC, so this job can’t start now`, 409);
        if (pc?.modelControl === 'running')
            throw err('A local AI model is using the GPU, so this job can’t start now', 409);
        const on = q("SELECT * FROM studio_jobs WHERE status='running'").get();
        if (on)
            startOver(on, { ord: first - 1, note: 'Stopped for another job. It starts over after it.' });
    }
    setJob(j.id, { held: 0, start_after: null, ord: first - 2, note: '' });
    setImmediate(tick);
    return job(j.id);
}
const vram = () => Math.max(0, Number(getSetting('studio_vram_gb')) || 0);
let ticking = false;
async function tick() {
    if (ticking || live.size || !featureOn('studio'))
        return;
    ticking = true;
    try {
        const now = Math.floor(Date.now() / 1000);
        for (const j of q("SELECT * FROM studio_jobs WHERE status='queued' AND held=0 AND (start_after IS NULL OR start_after<=?) ORDER BY remote_id IS NULL, ord, id").all(now)) {
            const pc = Apps.appPc(j.app), app = pc?.studio?.apps.find((a) => a.id === j.app), gpu = pc?.studio?.gpu, need = vram();
            const holder = pc && j.app !== 'wangp' && Apps.appHolder(pc.id, j.app);
            const wait = !app?.open && !app?.auto ? `Waiting for ${studioApp(j.app)?.name} to open on the PC` : pc?.modelControl === 'running' ? 'Waiting: a local AI model is using the GPU' : holder ? `Waiting for ${holder} to finish in ${studioApp(j.app)?.name}` : Apps.gpuUse(pc.id) ? 'Waiting for the GPU' : need && gpu && gpu.free < need * 1024 ? `Waiting for ${need} GB of free video memory (${(gpu.free / 1024).toFixed(1)} GB now)` : '';
            if (wait) {
                if (q('SELECT note FROM studio_jobs WHERE id=?').get(j.id).note !== wait)
                    setJob(j.id, { note: wait });
                continue;
            }
            const stop = new AbortController();
            live.set(j.id, stop);
            setJob(j.id, { status: 'running', note: 'Starting', started_at: now });
            runJob(j, stop.signal);
            break;
        }
    }
    finally {
        ticking = false;
    }
}
async function runJob(j, signal) {
    const done = (v) => { if (q('SELECT status FROM studio_jobs WHERE id=?').get(j.id)?.status === 'running')
        setJob(j.id, { ...v, pct: null, ended_at: Math.floor(Date.now() / 1000) }); };
    try {
        if (j.app === 'wangp' && j.kind !== 'call') {
            const made = await wangp(j, signal);
            done({ status: 'done', note: '', assets: JSON.stringify(made) });
        }
        else {
            const a = JSON.parse(j.args), tool = `mcp__${j.app}__${a.tool}`;
            const r = await Apps.callApp(j.app, a.tool, a.args, { signal, heavy: studioHeavy(tool, a.args), timeout: 4 * 3600_000, onProgress: (m) => { const p = m.params; if (m.method === 'notifications/progress')
                    setJob(j.id, { note: text(p?.message || 'Working', 160), pct: p?.total ? Math.round(100 * p.progress / p.total) : null }); } });
            const made = [];
            for (const c of (r?.content || []).slice(0, 12))
                if (c.type === 'image' && c.data)
                    made.push(keep(`${text(j.title, 60) || 'render'}.${/jpe?g/.test(c.mimeType) ? 'jpg' : 'png'}`, Buffer.from(c.data, 'base64'), { source: studioApp(j.app).name, prompt: j.title }).id);
            done({ status: 'done', note: '', assets: JSON.stringify(made), result: JSON.stringify((r?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n').slice(0, 8000)) });
        }
    }
    catch (e) {
        done({ status: 'error', note: errors(e) });
    }
    // Put back in the queue while it ran (startOver): nothing has finished, and WanGP's old job number is of no use.
    if (job(j.id)?.status === 'queued')
        setJob(j.id, { remote_id: null, pct: null });
    live.delete(j.id);
    const end = job(j.id);
    if (end && end.status !== 'queued')
        finished(end);
    setImmediate(tick);
}
// Tells whoever asked: the pipeline goes on, and a bot's chat gets the files.
function finished(j) {
    broadcast('studio_job', { id: j.id, title: j.title, status: j.status, note: j.note });
    if (j.pipe_id)
        return pipeJob(j);
    if (!j.bot_id || !j.thread || j.status === 'cancelled')
        return;
    addMessage(j.thread, j.bot_id, 'text', j.status === 'done' ? `Finished: ${j.title}` : `“${j.title}” didn’t work: ${j.note}`, null, j.assets.map((a) => readUpload(a.file.id)).filter(Boolean));
}
for (const j of q("SELECT * FROM studio_jobs WHERE status='running'").all())
    q('UPDATE studio_jobs SET status=?, note=? WHERE id=?').run(j.remote_id ? 'queued' : 'error', j.remote_id ? 'Picking up after a restart' : 'Nimbus restarted while this was running', j.id);
setInterval(tick, 5000).unref();
// ---------- WanGP ----------
const ok = (r) => { const v = Apps.resultJson(r); if (v?.error)
    throw err(`WanGP: ${typeof v.error === 'string' ? v.error : v.error.message || JSON.stringify(v.error)}`, 502); return v; };
const wan = async (tool, args, signal, timeout) => ok(await Apps.callApp('wangp', tool, args, { signal, timeout }));
const session = (action, args, signal) => wan('wangp_session', { action, arguments: args }, signal);
async function toGallery(a, signal) {
    const t = await session('create_gallery_upload', { filename: a.file.name }, signal);
    if (!t.upload_url)
        throw err('WanGP didn’t offer a place for the picture', 502);
    const pc = Apps.appPc('wangp'), r = await Apps.uploadToApp(pc, 'wangp', local(t.upload_url), pathOf(a), readUpload(a.file.id).type, '3D Studio', signal), id = r.media_id || r.item?.media_id || r.gallery_item?.media_id || r.record?.media_id || r.gallery?.media_id;
    if (!id)
        throw err('WanGP took the picture but gave no id for it', 502);
    return id;
}
const local = (u) => { const x = new URL(u, 'http://127.0.0.1'); return x.pathname + x.search; };
async function wangp(j, signal) {
    const note = (v) => { if (!signal.aborted)
        setJob(j.id, v); };
    const pc = Apps.appPc('wangp');
    return Apps.withGpu(pc.id, `WanGP: ${j.title}`, async () => {
        const a = JSON.parse(j.args);
        let remote = j.remote_id;
        if (!remote) {
            const task = TASKS[j.kind], refs = a.image ? [await toGallery(needAsset(a.image, 'image'), signal)] : [], settings = { template: a.template ? `${task}/${a.template}` : task };
            if (a.prompt)
                settings.prompt = a.prompt;
            if (a.negative)
                settings.negative_prompt = a.negative;
            if (a.seed != null)
                settings.seed = a.seed;
            if (refs.length) {
                if (j.kind === 'video')
                    settings.image_start = refs[0];
                else
                    settings.image_refs = refs;
            }
            if (a.mesh)
                settings.custom_guide = await toGallery(needAsset(a.mesh, 'model'), signal);
            note({ note: 'Sent to WanGP' });
            const r = await wan('wangp_generate', { settings, timeout_s: 5, event_limit: 0, request_id: `nimbus-${j.id}${j.tries ? '-' + j.tries : ''}` }, signal);
            remote = r.job_id;
            if (!remote)
                throw err('WanGP didn’t start the job', 502);
            note({ remote_id: remote });
        }
        const cancel = () => { session('cancel_job', { job_id: remote }).catch(() => { }); };
        signal.addEventListener('abort', cancel, { once: true });
        if (signal.aborted) {
            cancel();
            throw err('Cancelled', 499);
        }
        let s = null, misses = 0;
        for (;;) {
            if (signal.aborted)
                throw err('Cancelled', 499);
            try {
                s = await session('get_job', { job_id: remote, wait_s: 15 }, signal);
                misses = 0;
            }
            catch (e) {
                if (signal.aborted || ++misses > 20)
                    throw e;
                note({ note: 'WanGP isn’t answering, trying again' });
                await new Promise((r) => setTimeout(r, 6000));
                continue;
            }
            if (s.done || ['done', 'error', 'interrupted', 'unknown_after_restart'].includes(s.status))
                break;
            const p = s.progress || {}, steps = p.current_step != null && p.total_steps ? ` ${p.current_step}/${p.total_steps}` : '';
            note({ note: text(`${p.status || p.phase || 'Working'}${steps}`, 160), pct: steps ? Math.round(100 * p.current_step / p.total_steps) : null });
        }
        const res = s.result || {};
        if (res.cancelled || s.status === 'interrupted')
            throw err('Stopped in WanGP');
        const items = (res.gallery_items || []).filter((x) => x.media_id && x.role !== 'intermediate');
        if (!items.length || s.status === 'error')
            throw err(text((res.errors || []).map((e) => e.message || e).join('; ') || (s.status === 'unknown_after_restart' ? 'WanGP restarted and lost track of this job' : 'WanGP made no file'), 500), 502);
        note({ note: 'Saving the result' });
        return saveItems(pc, items, { ...a, title: j.title, bot: j.bot_id, thread: j.thread }, signal);
    }, signal);
}
// Copies what a WanGP job made into the library. A result is saved once, however it was asked for.
async function saveItems(pc, items, a, signal) {
    const out = [];
    for (const [i, x] of items.slice(0, 16).entries()) {
        const key = `wangp:${pc.id}:${x.media_id}`, old = q('SELECT id FROM studio_assets WHERE pc_key=?').get(key);
        if (old) {
            out.push(Number(old.id));
            continue;
        }
        const d = await session('create_gallery_download', { media_id: x.media_id }, signal), f = await Apps.downloadFromApp(pc, 'wangp', local(d.download_url), '3D Studio', signal), ext = path.extname(d.filename || x.path || '') || (x.media_type === '3d' ? '.glb' : x.media_type === 'video' ? '.mp4' : x.media_type === 'audio' ? '.wav' : '.png');
        const stem = fileStem(a.name || a.title), model = text(x.model_name || x.model_type || x.model || x.settings?.model_type || a.template, 200);
        out.push(keep(`${ext === '.glb' && !/^S[MK]_/.test(stem) ? 'SM_' : ''}${stem}${items.length > 1 ? '_' + (i + 1) : ''}${ext}`, f.file, { source: 'WanGP', prompt: a.prompt || a.title, model, seed: x.seed ?? x.settings?.seed ?? a.seed ?? '', profile: a.profile, parent: a.mesh || a.image, key, project: projectOf(a.thread),
            license: 'Follows the licence of the model that made it. Check it before selling.' }, a.bot ? `bot:${a.bot}` : 'user:0', true).id);
    }
    return out;
}
const fileStem = (name) => String(name || '').normalize('NFKD').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '_').slice(0, 50) || 'asset';
// ---------- assets from bots at work ----------
// A bot that calls WanGP itself, not through the queue: wait for the job here and save what it made.
const watched = new Set();
Apps.assetHooks.seen = (at, args, r) => {
    const id = r?.job_id;
    if (typeof id !== 'string' || !id || watched.has(`${at.pc.id}:${id}`) || q('SELECT 1 FROM studio_jobs WHERE remote_id=?').get(id))
        return;
    watched.add(`${at.pc.id}:${id}`);
    const set = args?.settings || args?.arguments?.settings || {}, prompt = text(set.prompt, 4000), until = Date.now() + 6 * 3600_000;
    (async () => {
        for (let misses = 0; Date.now() < until;) {
            let s;
            try {
                s = await session('get_job', { job_id: id, wait_s: 15 });
                misses = 0;
            }
            catch {
                if (++misses > 20)
                    return;
                await new Promise((ok) => setTimeout(ok, 15_000).unref());
                continue;
            }
            if (!s.done) {
                await new Promise((ok) => setTimeout(ok, 500));
                continue;
            }
            const items = (s.result?.gallery_items || []).filter((x) => x.media_id && x.role !== 'intermediate');
            if (items.length && s.status !== 'error')
                await saveItems(at.pc, items, { title: prompt || 'WanGP result', prompt, seed: set.seed, bot: at.run.bot_id, thread: at.run.thread });
            return;
        }
    })().catch((e) => { watched.delete(`${at.pc.id}:${id}`); console.error('Saving a WanGP result:', e.message); });
};
const isPicture = (n) => /\.(png|jpe?g|webp|exr|tga|tiff?|bmp)$/i.test(n);
const LICENSE = 'Made for you by a bot';
// Exports one thing from the open Blender scene and fetches its files. The first file is the one the page shows.
async function saveFromBlender(at, a) {
    const maps = a.kind === 'texture' && a.maps && typeof a.maps === 'object' ? Object.fromEntries(MAP_NAMES.flatMap((m) => (typeof a.maps[m] === 'string' && a.maps[m] ? [[m, a.maps[m].slice(0, 200)]] : []))) : {}, set = Object.keys(maps).length > 0;
    const folder = crypto.randomBytes(12).toString('hex'), taken = q('SELECT DISTINCT d.name AS n FROM studio_assets a JOIN file_docs d ON d.id=a.doc_id WHERE a.kind=?').all(a.kind).map((r) => String(r.n).replace(/\.\w+$/, '').toLowerCase()), old = a.asset_id ? ownAsset(at, a.asset_id, a.kind) : null, objects = (Array.isArray(a.objects) ? a.objects : a.objects ? [a.objects] : [a.name]).map((x) => String(x)).slice(0, 500);
    const r = answer(await at.code(saveScript({ kind: a.kind, name: a.kind === 'model' ? a.name : a.source_name || a.name, title: a.name, folder, objects, home: Apps.pcHome(at.pc.id), taken, ...(set ? { maps } : {}), ...(old ? { stem: set ? mapOf(old.file.name)?.stem || old.file.name.replace(/\.\w+$/, '') : old.file.name.replace(/\.\w+$/, '') } : {}) })));
    const got = [], names = Object.keys(maps);
    try {
        for (const [i, p] of r.files.slice(0, set ? names.length : 2).entries())
            got.push({ ...(set ? { map: names[i] } : {}), ext: path.extname(String(p).replace(/\\/g, '/')).toLowerCase(), file: (await Apps.pcReadBig(at.pc, String(p), at.bot)).file });
        const done = saveFiles(at, a, String(r.stem), got);
        if (r.at)
            q('UPDATE studio_assets SET pc_at=? WHERE id=?').run(String(r.at), done.id);
        return { asset: r.at ? needAsset(done.id) : done, notes: [...(r.at ? [`On this PC it is in ${r.at}`] : []), ...r.notes] };
    }
    finally {
        for (const g of got)
            fs.rmSync(g.file, { force: true });
    }
}
const ownAsset = (at, id, kind) => { const old = needAsset(id); if (old.botId !== at.run.bot_id)
    throw err('That asset is another bot’s. Save yours as a new one.', 403); if (old.kind !== kind)
    throw err(`Asset #${old.id} is another kind of file. Save this as a new one.`); return old; };
function saveFiles(at, a, stem, got) {
    const author = `bot:${at.run.bot_id}`, [main, ...more] = got, pre = { model: 'SM_', material: 'M_', texture: 'T_' }[a.kind] || '', name = /^(S[MK]|MI?|T)_/.test(stem) ? stem : pre + stem, called = (g) => name + (g.map ? '_' + g.map : '') + g.ext, labelOf = (g) => (g.map ? MAP_LABELS[g.map] : g.ext === '.blend' ? 'Blender file' : g.ext.slice(1).toUpperCase());
    if (a.asset_id) { // a new version of the same files
        const old = ownAsset(at, a.asset_id, a.kind);
        if (path.extname(old.file.name).toLowerCase() !== main.ext)
            throw err(`Asset #${old.id} is another kind of file. Save this as a new one.`);
        if (main.map ? mapOf(old.file.name)?.map !== labelOf(main) : old.kind === 'texture' && old.parts.length)
            throw err(`Asset #${old.id} is a texture set${main.map ? ' that starts with another map' : ''}. Give all its maps, or save this as a new one.`);
        const next = (doc, n, file) => { const d = getDoc(doc); if (!d)
            throw err('That file is gone', 404); if (!Folder.replaceFile(doc, file, author))
            addVersion(d.thread, saveUploadFile(n, file), author); };
        next(old.doc, old.file.name, main.file);
        const parts = JSON.parse(q('SELECT parts FROM studio_assets WHERE id=?').get(old.id).parts || '[]');
        for (const m of more) {
            const p = old.parts.find((x) => (m.map ? x.label === labelOf(m) : path.extname(x.name).toLowerCase() === m.ext));
            if (p)
                next(p.doc, p.name, m.file);
            else
                parts.push({ doc: store(called(m), m.file, author, false, a.kind), label: labelOf(m) });
        }
        let checked = null;
        if (isModel(old.file.name))
            try {
                checked = checkFile(pathOf(needAsset(old.id)), old.file.name);
            }
            catch { /* unreadable: no check */ }
        q('UPDATE studio_assets SET parts=?, checked=?, tags=COALESCE(?,tags), prompt=COALESCE(?,prompt) WHERE id=?').run(JSON.stringify(parts), checked && JSON.stringify(checked), text(a.tags, 300) || null, text(a.description, 4000) || null, old.id);
        broadcast('docs_changed', { drive: true });
        changed();
        return needAsset(old.id);
    }
    const parts = more.map((m) => ({ doc: store(called(m), m.file, author, false, a.kind), label: labelOf(m) }));
    return keep(called(main), main.file, { kind: a.kind, source: studioApp(at.app).name, prompt: a.description, tags: a.tags, license: LICENSE, project: projectOf(at.run.thread), parts }, author);
}
// A finished model shows under the bot's reply as a 3D view (chatmodels.ts). Tells the bot so.
const inChat = (run, x) => x.kind === 'model' && [x.file, ...(x.parts || [])].some((f) => finishedModel(run, f)) ? ['It appears under your reply in this chat as a live 3D view the user can turn, zoom and relight.'] : [];
Apps.assetHooks.call = async (at, name, a) => {
    if (name === 'nimbus_find_assets') {
        syncMade();
        return assets(text(a.query, 200), ASSET_KINDS.includes(a.kind) ? a.kind : '', 40).map(line).join('\n') || 'Nothing found.';
    }
    if (name === 'nimbus_save_asset') {
        const kind = String(a.kind), blender = at.app === 'blender';
        if (!text(a.name, 100))
            throw err('Give it a name');
        if (!(blender ? ['model', 'material', 'texture'] : ASSET_KINDS).includes(kind))
            throw err('Say what kind it is');
        const want = { ...a, kind, name: text(a.name, 100) };
        let r;
        if (blender)
            r = await saveFromBlender(at, want);
        else if (at.app === 'unreal' && /^\/Game\//.test(text(a.file, 400))) {
            const x = await getFromUnreal(text(a.file, 400).split('.')[0], `bot:${at.run.bot_id}`, { ...(a.tags ? { tags: text(a.tags, 300) } : {}), ...(a.description ? { prompt: text(a.description, 4000) } : {}), project: projectOf(at.run.thread) });
            return [`Saved to Assets: ${line(x)}`, ...inChat(at.run.id, x)].join('\n');
        }
        else {
            const p = text(a.file, 1000), ext = path.win32.extname(p).toLowerCase();
            if (!/^\.(glb|gltf|obj|fbx|stl|ply|blend|usd[acz]?|uasset|sbsar|spp|hip\w*|m[ab]|png|jpe?g|webp|gif|tga|tiff?|bmp|exr|hdr|psd|mp4|webm|mov|wav|mp3|flac|ogg|mat|mtl|mtlx|3mf|sbs|tres|unitypackage|svg|pdf|docx|xlsx|pptx|dxf|dwg|mid)$/.test(ext))
                throw err('That kind of file can’t be saved as an asset');
            const got = await Apps.pcReadBig(at.pc, p, at.bot);
            try {
                r = { asset: saveFiles(at, want, fileStem(want.name), [{ ext, file: got.file }]), notes: [] };
            }
            finally {
                fs.rmSync(got.file, { force: true });
            }
        }
        const c = r.asset.checked;
        return [`Saved to Assets: ${line(r.asset)}`, ...inChat(at.run.id, r.asset), ...r.notes, c && !c.ok ? 'Checks: ' + c.findings.filter((f) => f.level === 'fail').map((f) => f.text).join(' ') : ''].filter(Boolean).join('\n');
    }
    if (at.app === 'unreal' && !a.format && (await unrealLinked())) {
        const r = await sendToUnreal(String(a.id).replace(/^#/, ''));
        return [`It is in the open project at ${r.asset} (${r.meshes ? `${r.meshes} mesh${r.meshes === 1 ? '' : 'es'}, ` : ''}${r.materials} material${r.materials === 1 ? '' : 's'}, ${r.textures} texture${r.textures === 1 ? '' : 's'}).`, ...r.notes].join(' ');
    }
    const x = needAsset(String(a.id).replace(/^#/, '')), blender = at.app === 'blender', all = [x.file, ...x.parts], ext = String(a.format || '').toLowerCase().replace(/^\.?/, '.');
    const f = blender ? (x.kind === 'material' && all.find((y) => /\.blend$/i.test(y.name))) || x.file : ext.length > 1 ? all.find((y) => y.name.toLowerCase().endsWith(ext)) : x.file;
    if (!f)
        throw err(`It has no such file, only ${all.map((y) => y.name).join(', ')}`);
    const up = readUpload(f.id);
    if (!up || up.missing)
        throw err('That file isn’t there right now', 404);
    const craft = isCraft(at.app) ? Apps.craftFolder(at.pc.id) : '', place = craft ? `${craft}\\Nimbus assets\\${x.id}-${crypto.randomBytes(4).toString('hex')}` : `${PC_FOLDER}\\in\\${crypto.randomBytes(12).toString('hex')}`; // ArtCraft apps only open files in their own folder
    // Maps of one surface: in Blender they become a material that uses them.
    const set = isPicture(f.name) && (x.kind === 'material' || (x.kind === 'texture' && x.parts.some((y) => isPicture(y.name))));
    // Files from the asset folder keep their places beside each other, so a model still finds its textures.
    const base = up.at ? path.posix.dirname(up.at) : '', beside = set || x.kind === 'material' && up.at || up.at && (/\.(gltf|obj|fbx|usd[ac]?|blend)$/i.test(f.name)) ? x.parts.filter((y) => y.id !== f.id && !/^(Blender file|Picture|GLB|FBX|OBJ|STL|PLY|USD\w?|GLTF)$/.test(y.label)).slice(0, 60) : [], maps = {};
    const toPc = (u) => { const rel = base && u.at ? path.posix.relative(base, u.at) : ''; return `${place}\\${rel && !rel.startsWith('..') ? rel.split('/').map(safeName).join('\\') : safeName(u.name)}`; }, to = toPc(up), w = await Apps.pcWriteBig(at.pc, uploadPath(up), { path: to }, at.bot);
    for (const y of beside) {
        const u = readUpload(y.id);
        if (!u || u.missing)
            continue;
        await Apps.pcWriteBig(at.pc, uploadPath(u), { path: toPc(u) }, at.bot);
        if (!maps[y.label])
            maps[y.label] = toPc(u);
    }
    if (set)
        maps[mapOf(f.name)?.map || 'Color'] = to;
    return blender ? `${answer(await at.code(useScript({ kind: set ? 'material' : x.kind, name: set ? `M_${(mapOf(f.name)?.stem || f.name.replace(/\.[^.]+$/, '')).replace(/^[TM]_/, '')}` : x.file.name, file: to, id: x.id, ...(set ? { maps } : {}) }))).text}\n${line(x)}` : `${line(x)}\n${String(w.message || '').replace(/^Saved /, 'It is on the PC at ')}`;
};
// The switch “Save everything”: what is new in the scene since the bot's first change, saved when its run ends.
Apps.assetHooks.all = () => featureOn('assets') && getSetting('studio_save_all') === '1';
Apps.assetHooks.list = async (at) => answer(await at.code(listScript()));
const plain = (k) => { const [kind, ...n] = k.split(':'); return `${kind}:${n.join(':').replace(/^(S[MK]|MI?|T)_/, '').replace(/[^A-Za-z0-9]/g, '').toLowerCase()}`; };
// Maps of one surface are saved as one texture set.
function sets(pics) {
    const by = new Map(), of = (n) => { const m = mapOf(/\.\w{3,4}$/.test(n) ? n : n + '.png'), map = m && MAP_NAMES.find((k) => MAP_LABELS[k] === m.map); return m?.sure && map ? { stem: m.stem, map } : null; };
    for (const p of pics) {
        const m = of(p.name);
        if (m)
            by.set(m.stem, { [m.map]: p.name, ...by.get(m.stem) });
    }
    const whole = [...by].filter(([, m]) => Object.keys(m).length > 1), used = new Set(whole.flatMap(([, m]) => Object.values(m)));
    return [...whole.map(([name, maps]) => ({ kind: 'texture', name, maps })), ...pics.filter((p) => !used.has(p.name))];
}
Apps.assetHooks.after = async (at, was) => {
    const now = answer(await at.code(listScript())), had = new Set(was.objects.map((o) => o[0])), fresh = now.objects.filter((o) => !had.has(o[0])), names = new Set(fresh.map((o) => o[0]));
    const tops = fresh.filter((o) => !names.has(o[1]) && (o[2] || fresh.some((c) => c[1] === o[0]))).map((o) => ({ kind: 'model', name: o[0] })), more = (k, kind) => now[k].filter((n) => !was[k].includes(n)).map((n) => ({ kind, name: n }));
    const mine = new Set(q("SELECT a.kind||':'||d.name AS k FROM studio_assets a JOIN file_docs d ON d.id=a.doc_id WHERE a.bot_id=? AND a.created_at>=(SELECT COALESCE(r.started_at, 0) FROM runs r WHERE r.id=?)").all(at.run.bot_id, at.run.id).map((r) => plain(String(r.k).replace(/\.\w+$/, ''))));
    for (const w of [...tops, ...more('materials', 'material'), ...sets(more('images', 'texture'))].slice(0, 60))
        if (!mine.has(plain(`${w.kind}:${w.name}`)))
            try {
                await saveFromBlender(at, { ...w, tags: 'saved automatically' });
            }
            catch (e) {
                console.error(`Saving ${w.name}:`, e.message);
            }
};
const ONE_OBJECT = 'One single object, whole object in view, centred, three-quarter view, plain light grey background, soft even light, no text.';
const CLEAN = 'In a new collection of the open Blender scene: import the model, remove loose and hidden parts, fix the scale and pivot, reduce the triangles to the budget, keep or bake the textures, check the normals. Look at it from the front, side and three-quarter view before and after.';
const IMPORT = 'Import the model under /Game/Nimbus/, check the scale, materials and collision, and place it in the open level near the origin without changing anything else.';
const step = (v) => ({ type: 'app', name: '', app: '', bot: null, prompt: '', out: 'none', check: true, ask: false, ...v });
// What "Add a step" offers, with a starting text you can change.
const KINDS = [
    step({ type: 'image', name: 'Picture', prompt: ONE_OBJECT, out: 'picture', ask: true }), step({ type: 'model', name: '3D model', out: 'model' }), step({ type: 'texture', name: 'Texture', out: 'model' }), step({ type: 'video', name: 'Video' }),
    ...STUDIO_APPS.filter((a) => !['wangp', 'boxcraft', 'craftanything'].includes(a.id)).map((a) => step({ app: a.id, name: a.id === 'blender' ? 'Blender cleanup' : a.name, prompt: a.id === 'blender' ? CLEAN : a.id === 'unreal' ? IMPORT : '', out: ['blender', 'houdini', 'maya', 'substance'].includes(a.id) ? 'model' : ['photocraft', 'lightcraft', 'vectorcraft', 'designcraft', 'figcraft'].includes(a.id) ? 'picture' : a.craft ? 'none' : 'shot' })),
    step({ name: 'Bot task' }),
];
const kindStep = (type, app = '', v = {}) => ({ ...KINDS.find((k) => k.type === type && k.app === app), ...v });
const PRESETS = [
    { id: 'unreal', name: 'Idea to Unreal', steps: [kindStep('image'), kindStep('model'), kindStep('app', 'blender'), kindStep('app', 'unreal', { ask: true })] },
    { id: 'blender', name: 'Idea to a finished model', steps: [kindStep('image'), kindStep('model'), kindStep('app', 'blender', { ask: true })] },
    { id: 'scratch', name: 'Modelled in Blender, no AI model', steps: [kindStep('app', 'blender', { name: 'Model in Blender', prompt: 'Model the object from scratch in a new collection of the open Blender scene, with clean geometry, UVs and simple materials. Look at it from the front, side and three-quarter view as you go.', ask: true })] },
    { id: 'empty', name: 'Start empty', steps: [] },
];
const recipes = () => q('SELECT * FROM studio_recipes ORDER BY name').all().map((r) => ({ id: r.id, name: r.name, mine: true, steps: JSON.parse(r.steps) }));
const pipeKit = () => ({ kinds: KINDS, presets: [...PRESETS, ...recipes()] });
const MAX_STEPS = 20;
const gives = (s) => (s.out === 'model' ? 'model' : s.out === 'picture' ? 'image' : '');
const mayRun = (bot, app) => {
    const b = q('SELECT id, name, provider FROM bots WHERE id=?').get(Number(bot));
    if (!b)
        return 'Choose a bot';
    if (!app)
        return '';
    const n = studioApp(app).name;
    return (b.provider || 'claude') !== 'claude' ? `${b.name} doesn’t run on Claude, so it can’t use ${n}` : !q('SELECT 1 FROM bot_plugins WHERE bot_id=? AND plugin_id=?').get(b.id, app) ? `Switch on ${n} for ${b.name} first (PC and apps)` : !PC.pcBots().includes(String(b.id)) ? `${b.name} may not use your PC yet (Settings → Your PC)` : '';
};
// `has`: the kinds of file earlier steps or the starting files give. Errors say which step and how to fix it.
function cleanSteps(list, has, first = 0) {
    if (!Array.isArray(list))
        throw err('Add at least one step');
    if (list.length + first > MAX_STEPS)
        throw err(`A pipeline has at most ${MAX_STEPS} steps`);
    return list.map((v, i) => {
        const app = text(v?.app, 20), base = KINDS.find((k) => k.type === v?.type && k.app === app), at = `Step ${first + i + 1}`;
        if (!base)
            throw err(`${at}: choose what it does`);
        const s = step({ type: base.type, app, name: text(v.name, 40) || base.name, prompt: text(v.prompt, 4000), out: base.type === 'app' && ['model', 'picture', 'shot', 'none'].includes(v.out) ? v.out : base.out, check: v.check !== false, ask: !!v.ask }), who = `${at}, ${s.name},`;
        if (s.type === 'app') {
            if (!s.prompt)
                throw err(`${who} needs instructions for the bot`);
            const auto = app && q('SELECT bot_id FROM bot_plugins WHERE plugin_id=? ORDER BY bot_id').all(app).find((b) => !mayRun(b.bot_id, app))?.bot_id, id = q('SELECT id FROM bots WHERE id=?').get(Number(v.bot))?.id || auto;
            if (!id)
                throw err(app ? `${who} needs a bot with ${studioApp(app).name} switched on. Add one under PC and apps.` : `${who} needs a bot`);
            const no = mayRun(id, app);
            if (no)
                throw err(`${who} can’t start: ${no}.`);
            s.bot = Number(id);
        }
        const lacks = s.type === 'model' || s.type === 'texture' ? (!has.has('image') ? 'picture' : s.type === 'texture' && !has.has('model') ? '3D model' : '') : '';
        if (lacks)
            throw err(`${who} needs a ${lacks}. Put a step that makes one before it, or start from one.`);
        if (gives(s))
            has.add(gives(s));
        return s;
    });
}
const pipeRow = (p) => p && { id: p.id, title: p.title, idea: p.idea, profile_id: p.profile_id, status: p.status, note: p.note, at: p.at, run_id: p.run_id, start_image: p.start_image, start_model: p.start_model, steps: JSON.parse(p.steps), threads: JSON.parse(p.threads || '{}') };
const pipeView = (p) => ({ ...p, startImage: p.start_image && asset(p.start_image), startModel: p.start_model && asset(p.start_model), steps: p.steps.map((s) => ({ ...s, file: s.asset ? asset(s.asset) : null, botName: s.bot ? q('SELECT name FROM bots WHERE id=?').get(s.bot)?.name || 'a deleted bot' : '', thread: s.bot ? p.threads[s.bot] || '' : '' })) });
export const pipes = () => q('SELECT * FROM studio_pipes ORDER BY id DESC LIMIT 60').all().map((p) => pipeView(pipeRow(p)));
const pipe = (id) => { const p = pipeRow(q('SELECT * FROM studio_pipes WHERE id=?').get(Number(id))); if (!p)
    throw err('No such pipeline', 404); return p; };
function savePipe(p) { q('UPDATE studio_pipes SET steps=?, threads=?, at=?, status=?, note=?, run_id=?, updated_at=unixepoch() WHERE id=?').run(JSON.stringify(p.steps), JSON.stringify(p.threads), p.at, p.status, text(p.note, 1000), p.run_id, p.id); changed(); }
const tell = (p, status) => broadcast('studio_job', { id: p.id, title: p.title, status, note: p.note });
function stuck(p, note, say = true) { p.status = 'stuck'; p.note = note; savePipe(p); if (say)
    tell(p, 'error'); }
const isWorking = (id) => { const p = pipeRow(q("SELECT * FROM studio_pipes WHERE id=? AND status='working'").get(id)); return p || null; };
// The newest file of a kind from the steps before this one, or the one you started from.
function source(p, kind) {
    for (let i = p.at - 1; i >= 0; i--) {
        const s = p.steps[i], a = s.asset && gives(s) === kind ? asset(s.asset) : null;
        if (a)
            return a;
    }
    const id = kind === 'image' ? p.start_image : p.start_model;
    return id ? asset(id) || null : null;
}
const wipe = (s) => { s.asset = null; s.said = ''; s.job = null; s.tries = 0; s.skipped = false; };
// A pipeline whose next step comes up while 3D Studio is off waits there, and goes on when it's back.
const PARKED = 'Waiting: 3D Studio is switched off';
onFeature((id, on) => { if (id !== 'studio' || !on)
    return; for (const x of q("SELECT * FROM studio_pipes WHERE status='working' AND note=?").all(PARKED))
    runStep(pipeRow(x)); setImmediate(tick); });
function runStep(p, asked = '') {
    const s = p.steps[p.at], before = s.asset ? asset(s.asset) : null;
    p.steps.slice(p.at).forEach(wipe);
    p.run_id = null;
    p.status = 'working';
    if (!featureOn('studio')) {
        p.note = PARKED;
        return savePipe(p);
    }
    try {
        if (s.type === 'app')
            return botStep(p, s, asked, before);
        if (asked)
            s.prompt = text(`${s.prompt} ${asked}`, 4000);
        const image = source(p, 'image'), mesh = source(p, 'model'), words = ['image', 'video'].includes(s.type) ? `${p.idea}. ${s.prompt}` : s.prompt;
        if (s.type !== 'image' && s.type !== 'video' && !image)
            throw err('This step needs a picture, and there is none yet. Go back to an earlier step.');
        if (s.type === 'texture' && !mesh)
            throw err('This step needs a 3D model, and there is none yet. Go back to an earlier step.');
        p.note = `WanGP: ${s.name}`;
        s.job = make({ kind: s.type, title: `${p.title}: ${s.name}`, name: gives(s) === 'model' ? p.title : `${p.title} ${s.name}`, prompt: words, image: s.type === 'image' ? null : image?.id, mesh: s.type === 'texture' ? mesh.id : null, profile: p.profile_id }, { pipe: p.id }).id;
        savePipe(p);
    }
    catch (e) {
        stuck(p, errors(e));
    }
}
function advance(p) {
    if (p.at + 1 < p.steps.length) {
        p.at++;
        return runStep(p);
    }
    p.status = 'done';
    p.note = 'Finished';
    p.run_id = null;
    savePipe(p);
    tell(p, 'done');
}
// A step has its result: stop for you, or go on.
function settle(p) {
    const s = p.steps[p.at];
    if (!s.ask)
        return advance(p);
    p.status = 'you';
    p.note = s.said || (s.type === 'image' ? 'Is this the right picture?' : 'Does it look right?');
    savePipe(p);
    if (s.type === 'app')
        tell(p, 'done');
}
export function startPipe(b) {
    const title = text(b.title, 60), idea = text(b.idea, 2000);
    if (!title || !idea)
        throw err('Give it a name and describe the object');
    const image = b.image ? needAsset(b.image, 'image') : null, model = b.model ? needAsset(b.model, 'model') : null, prof = profile(b.profile);
    const steps = cleanSteps(b.steps ?? PRESETS[0].steps, new Set([...(image ? ['image'] : []), ...(model ? ['model'] : [])]));
    if (!steps.length)
        throw err('Add at least one step');
    if (text(b.saveAs, 60))
        saveRecipe(text(b.saveAs, 60), steps);
    const id = Number(q("INSERT INTO studio_pipes (title, idea, profile_id, steps, threads, at, start_image, start_model) VALUES (?,?,?,?,'{}',0,?,?)").run(title, idea, prof.id, JSON.stringify(steps), image?.id || null, model?.id || null).lastInsertRowid);
    runStep(pipe(id));
    return pipeView(pipe(id));
}
function saveRecipe(name, steps) {
    if (PRESETS.some((p) => p.name.toLowerCase() === name.toLowerCase()))
        throw err('That name is taken by a built-in order. Choose another.');
    q('DELETE FROM studio_recipes WHERE name=? COLLATE NOCASE').run(name);
    q('INSERT INTO studio_recipes (name, steps) VALUES (?,?)').run(name, JSON.stringify(steps));
}
function pipeJob(j) {
    const p = isWorking(j.pipe_id), s = p?.steps[p.at];
    if (!p || !s || s.job !== j.id)
        return;
    if (j.status === 'cancelled')
        return stuck(p, 'The job was cancelled.', false);
    if (j.status === 'error')
        return stuck(p, j.note, false); // the queue already said so
    const a = j.assets[0];
    if (!a)
        return stuck(p, 'The job finished without a file.');
    s.asset = a.id;
    settle(p);
}
const TOOL = () => `node ${path.resolve(path.dirname(new URL(import.meta.url).pathname), 'bin', 'studio.mjs')}`;
function rulesText(id) { const p = profile(id), r = p.rules; return `Project “${p.name}”: made for ${r.engine}, ${r.units} units, ${r.up} up, at most ${r.maxTriangles.toLocaleString('en-US')} triangles, ${r.maxMaterials} materials, ${r.maxTexture}px textures, ${r.minSize}–${r.maxSize} m in size${r.needUv ? ', UVs on every mesh' : ''}${r.pivotAtBase ? ', pivot at the base centre' : ''}${r.needLods ? ', LOD meshes' : ''}${r.needCollision ? ', a collision mesh' : ''}${r.namePattern ? `, name matching ${r.namePattern}` : ''}.${p.notes ? ' ' + p.notes : ''}`; }
// A profile can be deleted while a pipeline uses it: the default one takes over.
const pipeProfile = (p) => profiles().find((x) => x.id === p.profile_id) || profile();
function botStep(p, s, asked, before) {
    const no = mayRun(s.bot, s.app);
    if (no)
        throw err(no);
    const bot = q('SELECT name FROM bots WHERE id=?').get(s.bot).name, app = studioApp(s.app)?.name;
    const model = asked && before && gives(s) === 'model' ? before : source(p, 'model'), image = source(p, 'image'), c = model?.checked, hand = `${TOOL()} submit ${p.id}`;
    const files = [model && `The model: asset ${model.id}, ${model.file.name}`, image && `The picture: asset ${image.id}, ${image.file.name}`].filter(Boolean);
    p.threads[s.bot] ||= createThread({ botId: s.bot, title: `3D: ${p.title}` });
    p.note = `${bot} is working${app ? ` in ${app}` : ''}: ${s.name}`;
    savePipe(p);
    p.run_id = runBot({ botId: s.bot, thread: p.threads[s.bot], source: '3D Studio', prompt: `You are on step ${p.at + 1} of ${p.steps.length}, “${s.name}”, of the 3D pipeline “${p.title}” (#${p.id}).${app ? ` Work in ${app}.` : ''} Do only this step.
What it should be: ${p.idea}
${rulesText(pipeProfile(p).id)}
${files.length ? `${files.join('\n')}\nGet a file with ${TOOL()} asset <id>  (saves a copy in your folder${app ? '; put it on the PC with pc.mjs write' : ''}).\n` : ''}${c ? 'Automatic check of the model:\n' + report(model.file.name, c) + '\n' : ''}What to do: ${s.prompt}
${asked ? `The user asked for this change: ${asked}\n` : ''}Don’t delete or save over anything else in the project.
When it is done, hand it in:
${s.out === 'model' ? `${hand} <file.glb>    (export a GLB${app ? ' and bring it back with pc.mjs read' : ''})${s.check ? '\nIt is checked at once. If it needs work, fix what it says and hand it in again (at most 3 times).' : ''}`
            : s.out === 'none' ? `${TOOL()} done ${p.id} "<one sentence about the result>"` : `${hand} <picture.png>    (${s.out === 'shot' ? 'a picture that shows the result, such as the viewport' : 'the picture the next steps work from'}${app ? '; bring it back with pc.mjs read' : ''})`}
Your last message should say what you did and where it is.` });
    savePipe(p);
}
const waiting = (p) => { const s = p.steps[p.at]; if (p.status !== 'working' || s.type !== 'app')
    throw err('This pipeline isn’t waiting for you'); return s; };
export function submit(p, file, name, bot) {
    const s = waiting(p), from = source(p, 'model'), prof = pipeProfile(p), label = studioApp(s.app)?.name || 'Made by a bot';
    if (s.out === 'none')
        throw err(`This step has no file to hand in. Use: done ${p.id} "<what you did>"`);
    if (s.out !== 'model') {
        if (!/\.(png|jpe?g|webp)$/i.test(name))
            throw err('Hand in a picture (.png, .jpg or .webp)');
        s.asset = keep(`${p.title} ${s.name}${path.extname(name)}`, file, { source: label, prompt: p.idea, tags: s.out === 'shot' ? 'pipeline, screenshot' : 'pipeline' }, `bot:${bot}`).id;
        savePipe(p);
        return { ok: true, text: 'Handed in.' };
    }
    if (!/\.glb$/i.test(name))
        throw err('Hand in a .glb file');
    const r = checkFile(file, name, prof);
    s.tries = (s.tries || 0) + 1;
    if (s.check && !r.ok && s.tries < 3) {
        savePipe(p);
        return { ok: false, text: report(name, r) + `\nFix these and hand it in again (${3 - s.tries} left).` };
    }
    s.asset = keep(name, file, { source: label, prompt: p.idea, profile: prof.id, parent: from?.id || null, license: from?.license || '', model: from?.model || '', tags: 'pipeline' }, `bot:${bot}`).id;
    if (s.check && !r.ok) {
        p.status = 'you';
        p.note = 'It still doesn’t pass the project’s checks after three tries. Use it anyway, or ask for a change.';
    }
    savePipe(p);
    return { ok: r.ok || !s.check, text: report(name, r) + (r.ok || !s.check ? '\nHanded in.' : '\nNot passing after three tries: the user decides. Stop here and say what is left.') };
}
export function said(p, note) { const s = waiting(p); if (s.out !== 'none')
    throw err(`This step hands in a file. Use: submit ${p.id} <file>`); s.said = note || 'Done'; savePipe(p); }
// What you press on the page.
function pipeDo(p, b) {
    const act = b.do, note = text(b.note, 2000), s = p.steps[p.at];
    if (act === 'stop') {
        if (p.status !== 'working')
            return;
        const run = p.run_id, job = s.job;
        p.status = 'stopped';
        p.note = 'Stopped';
        savePipe(p);
        if (run)
            stopRun(run);
        if (job)
            cancelJob(job);
        return;
    }
    if (act === 'steps') { // steps that haven't started can change at any time, also on a finished pipeline
        const has = new Set([...(p.start_image ? ['image'] : []), ...(p.start_model ? ['model'] : [])]);
        p.steps.slice(0, p.at + 1).forEach((x, i) => { if (gives(x) && !x.skipped && (x.asset || i === p.at))
            has.add(gives(x)); });
        const next = cleanSteps(b.steps, has, p.at + 1);
        if (b.at !== undefined && Number(b.at) !== p.at)
            throw err('The pipeline moved on while you were editing. Open the steps again.', 409);
        p.steps = [...p.steps.slice(0, p.at + 1), ...next];
        if (p.status === 'done' && next.length) {
            p.status = 'you';
            p.note = 'Steps added. Continue when you’re ready.';
        }
        return savePipe(p);
    }
    if (p.status === 'working')
        throw err('It’s still working on this step', 409);
    if (act === 'ok' && p.status !== 'done' && (s.asset || s.said || s.skipped))
        return advance(p);
    if (act === 'skip' && p.status !== 'done') {
        wipe(s);
        s.skipped = true;
        return advance(p);
    }
    if (act === 'again') {
        const to = b.step === undefined || b.step === '' ? p.at : Number(b.step);
        if (!Number.isInteger(to) || to < 0 || to > p.at)
            throw err('Choose a step that has already run');
        p.at = to;
        return runStep(p, note);
    }
    throw err('That isn’t possible at this step', 409);
}
function runEnded(p, why) { const s = p.steps[p.at]; if (s.asset || s.said)
    settle(p);
else
    stuck(p, why); }
afterRun.push(({ runId, stopped }) => { const p = pipeRow(q("SELECT * FROM studio_pipes WHERE run_id=? AND status='working'").get(runId)); if (p)
    runEnded(p, stopped ? 'The bot was stopped.' : 'The bot finished without handing anything in. See its chat, then try again.'); });
// A run that fails posts no reply, so afterRun never hears of it.
setInterval(() => { for (const x of q("SELECT p.* FROM studio_pipes p JOIN runs r ON r.id=p.run_id WHERE p.status='working' AND r.status NOT IN ('running','queued') AND r.ended_at<unixepoch()-20").all())
    runEnded(pipeRow(x), 'The bot’s run ended without handing anything in. See its chat, then try again.'); }, 5000).unref();
// Pipelines from before steps could change: picture, 3D model, Blender, and Unreal if it was on.
for (const o of q('SELECT * FROM studio_pipes WHERE steps IS NULL').all()) {
    const steps = PRESETS[o.unreal ? 0 : 1].steps.map((s) => ({ ...s, bot: s.type === 'app' ? o.bot_id : null }));
    [o.concept_id, o.model_id, o.final_id].forEach((id, i) => { steps[i].asset = id; });
    const at = Math.min(steps.length - 1, { concept: 0, model: 1, cleanup: 2 }[o.stage] ?? 3);
    steps[at].job = q('SELECT MAX(id) AS id FROM studio_jobs WHERE pipe_id=?').get(o.id).id;
    if (o.shot && steps[3])
        steps[3].said = 'It’s in Unreal.';
    q('UPDATE studio_pipes SET steps=?, threads=?, at=? WHERE id=?').run(JSON.stringify(steps), JSON.stringify({ [o.bot_id]: o.thread }), at, o.id);
}
q("UPDATE studio_pipes SET status='stuck', note='Nimbus restarted during this step. Try it again.' WHERE status='working' AND run_id IS NOT NULL").run();
// ---------- version control ----------
const BINARY = ['uasset', 'umap', 'blend', 'fbx', 'glb', 'usd', 'usdc', 'usdz', 'abc', 'vdb', 'hip', 'hipnc', 'ma', 'mb', 'spp', 'sbsar', 'ztl', 'psd', 'exr', 'hdr', 'tga', 'tif', 'png', 'jpg', 'wav', 'mp4'];
export const lfsHelp = () => `# .gitattributes: big binary files go to Git LFS, and only one person or bot can edit each at a time
${BINARY.map((x) => `*.${x} filter=lfs diff=lfs merge=lfs -text lockable`).join('\n')}

# In the project folder (needs Git LFS and a server that supports locking, e.g. GitHub):
#   git lfs install
#   save the lines above as .gitattributes, then: git add .gitattributes
#   before editing a file:  git lfs lock Content/Props/SM_Chair.uasset
#   after pushing it:       git lfs unlock Content/Props/SM_Chair.uasset
#   who has what:           git lfs locks
# Files already committed stay as they are until you run git lfs migrate, which rewrites history: ask first.
#
# Perforce instead: add these to the typemap (p4 typemap), which makes them exclusive-checkout
${BINARY.slice(0, 18).map((x) => `#   binary+l //....${x}`).join('\n')}`;
// ---------- routes ----------
const THUMBS = path.join(DATA_DIR, 'studio-thumbs');
fs.mkdirSync(THUMBS, { recursive: true });
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const publicChecks = (b, f) => ({ report: report(f.name, b), ...b });
export function registerStudio(route, { json, body, hookRun }) {
    Folder.setRules(() => { const p = profile(); return { name: p.name, rules: p.rules }; });
    registerAssetSetup(route, { json, body });
    registerShots(route, { json, body });
    registerUnreal(route, { json, body });
    const on = (m, p, fn) => route(m, p, async (req, res, params, url) => { try {
        json(res, 200, (await fn(m === 'GET' ? null : await body(req), params, url)) ?? { ok: true });
    }
    catch (e) {
        json(res, e.status || 500, { error: errors(e) });
    } });
    const upload = (id) => { const f = /^[a-f0-9]{24}$/.test(String(id)) && readUpload(String(id)); if (!f)
        throw err('No such file', 404); return f; };
    // .blend files used to be listed as 3D models. They got their own type, once.
    if (!getSetting('studio_blend_kind')) {
        setSetting('studio_blend_kind', '1');
        q("UPDATE studio_assets SET kind='blend' WHERE kind='model' AND doc_id IN (SELECT id FROM file_docs WHERE name LIKE '%.blend')").run();
        for (const r of q("SELECT id, tags FROM studio_assets WHERE kind='blend' AND tags LIKE '%3d model%'").all())
            q('UPDATE studio_assets SET tags=? WHERE id=?').run(String(r.tags).split(', ').filter((t) => !/^3d models?$/i.test(t)).join(', '), Number(r.id));
    }
    // Quick previews of FBX files used to be black where a texture was missing. They are made again, once.
    if (!getSetting('studio_fbx_previews')) {
        setSetting('studio_fbx_previews', '2');
        for (const n of fs.readdirSync(THUMBS))
            try {
                if (/\.fbx$/i.test(readUpload(n.slice(0, 24))?.name || ''))
                    fs.rmSync(path.join(THUMBS, n));
            }
            catch { /* it stays */ }
    }
    route('GET', '/api/studio/thumb/:id', (req, res, p) => {
        const f = /^[a-f0-9]{24}$/.test(p.id) && path.join(THUMBS, p.id + '.png');
        if (!f || !fs.existsSync(f))
            return json(res, 404, { error: 'No picture yet' });
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' });
        fs.createReadStream(f).pipe(res);
    });
    on('POST', '/api/studio/thumb/:id', (b, p) => { const f = upload(p.id), buf = Buffer.from(String(b.data || '').replace(/^data:image\/png;base64,/, ''), 'base64'); if (!(isModel(f.name) || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name)) || buf.length > 600_000 || !buf.subarray(0, 8).equals(PNG))
        throw err('Not a small PNG'); fs.writeFileSync(path.join(THUMBS, p.id + '.png'), buf); });
    // A .gltf in the asset folder with the files it names, as one GLB for the viewer.
    route('GET', '/api/studio/packed/:id', async (req, res, p) => {
        try {
            const f = upload(p.id);
            if (!f.at || f.missing || !/\.gltf$/i.test(f.name))
                throw err('Not a glTF file in the asset folder', 404);
            const main = uploadPath(f), dir = path.dirname(main), json3d = JSON.parse(await fs.promises.readFile(main, 'utf8')), files = new Map();
            let total = 0;
            for (const x of [...(json3d.buffers || []), ...(json3d.images || [])])
                if (typeof x.uri === 'string' && !/^data:/.test(x.uri)) {
                    const name = decodeURIComponent(x.uri), real = await fs.promises.realpath(path.resolve(dir, name)).catch(() => { throw err(`A file it needs is missing: ${name}`, 404); });
                    if (!real.startsWith(path.resolve(assetDisk.dir) + path.sep) || !/\.(bin|png|jpe?g|webp|ktx2)$/i.test(real))
                        throw err('It names a file outside the asset folder');
                    total += (await fs.promises.stat(real)).size;
                    if (total > 400e6)
                        throw err('Too big to show here', 413);
                    files.set(name, await fs.promises.readFile(real));
                }
            const glb = packGltf(json3d, files);
            res.writeHead(200, { 'content-type': 'model/gltf-binary', 'content-length': glb.length, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
            res.end(glb);
        }
        catch (e) {
            json(res, e.status || 500, { error: errors(e) });
        }
    });
    on('GET', '/api/studio/check/:id', (_b, p, url) => { const f = upload(p.id); if (!isModel(f.name))
        throw err('Not a 3D model'); return publicChecks(checkFile(uploadPath(f), f.name, profile(url.searchParams.get('profile'))), f); });
    // .blend or USD → GLB with Blender on the PC. The GLB joins the same chat or folder.
    on('POST', '/api/studio/convert/:id', async (_b, p) => {
        const f = upload(p.id);
        if (!CONVERT_RE.test(f.name))
            throw err('Only .blend and USD files are converted');
        const name = f.name.replace(/\.[^.]+$/, '.glb'), got = await Apps.convertOnPc(uploadPath(f), f.name);
        try {
            const doc = f.doc && getDoc(f.doc), nf = saveUploadFile(name, got.file);
            if (!doc)
                return { file: nf };
            const v = addVersion(doc.thread, nf, 'user:0');
            if (doc.folder_id)
                q('UPDATE file_docs SET folder_id=? WHERE id=?').run(doc.folder_id, v.doc);
            broadcast('docs_changed', { thread: doc.thread, drive: true });
            return { file: v };
        }
        finally {
            fs.rmSync(got.file, { force: true });
        }
    });
    on('GET', '/api/studio', () => ({ pcs: Apps.studioPcs(), apps: STUDIO_APPS.map(({ heavy: _h, ...a }) => ({ ...a, bots: q('SELECT b.id, b.name FROM bot_plugins bp JOIN bots b ON b.id=bp.bot_id WHERE bp.plugin_id=?').all(a.id) })), pcBots: PC.pcBots().map(Number), jobs: jobs(), pipes: pipes(), pipeKit: pipeKit(), profiles: profiles(), checkpoints: Apps.checkpoints(), vram: vram() }));
    on('POST', '/api/studio/settings', (b) => { if (b.saveAll !== undefined) {
        setSetting('studio_save_all', b.saveAll ? '1' : '0');
        changed();
        return;
    } const n = Number(b.vram); if (!(n >= 0 && n <= 256))
        throw err('Use a number of GB from 0 to 256'); setSetting('studio_vram_gb', String(n)); changed(); setImmediate(tick); });
    // Switching an app on for a bot also lets it ask to use the PC. The PC still asks you the first time.
    on('POST', '/api/studio/bots', (b) => {
        const a = studioApp(b.app), id = Number(b.bot);
        if (!a || !q('SELECT 1 FROM bots WHERE id=?').get(id))
            throw err('No such app or bot', 404);
        if (b.on) {
            q("INSERT OR IGNORE INTO plugins (id, secrets) VALUES (?, '{}')").run(a.id);
            q('INSERT OR IGNORE INTO bot_plugins VALUES (?,?)').run(id, a.id);
            if (!PC.pcBots().includes(String(id)))
                setSetting('pc_bots', [...PC.pcBots(), id].join(','));
        }
        else
            q('DELETE FROM bot_plugins WHERE bot_id=? AND plugin_id=?').run(id, a.id);
        broadcast('state_changed', {});
        changed();
    });
    on('POST', '/api/studio/profiles', (b) => saveProfile(b, null));
    on('POST', '/api/studio/profiles/:id', (b, p) => saveProfile(b, Number(p.id)));
    on('DELETE', '/api/studio/profiles/:id', (_b, p) => { if (profiles().length < 2)
        throw err('Keep at least one profile'); const was = profile(p.id); q('DELETE FROM studio_profiles WHERE id=?').run(was.id); if (was.isDefault)
        q('UPDATE studio_profiles SET is_default=1 WHERE id=(SELECT MIN(id) FROM studio_profiles)').run(); changed(); });
    on('GET', '/api/studio/library', (_b, _p, url) => assetPage(url.searchParams));
    on('GET', '/api/studio/assets/:id', (_b, p) => needAsset(p.id));
    on('GET', '/api/studio/assets', (_b, _p, url) => ({ assets: assets(url.searchParams.get('q') || '', url.searchParams.get('kind') || '') }));
    on('POST', '/api/studio/assets', (b) => { const f = upload(b.file); if (!f.doc)
        return keep(f.name, uploadPath(f), { source: 'Uploaded', ...b.record }); const old = q('SELECT id FROM studio_assets WHERE doc_id=?').get(f.doc); return old && asset(old.id) ? asset(old.id) : record3d(Number(f.doc), { source: 'Uploaded', ...b.record }); });
    on('POST', '/api/studio/assets/:id', (b, p) => { const a = needAsset(p.id); if (b.kind !== undefined) {
        if (!ASSET_KINDS.includes(b.kind))
            throw err('Unknown type');
        q('UPDATE studio_assets SET kind=? WHERE id=?').run(b.kind, a.id);
    } for (const [k, n] of [['tags', 300], ['license', 200], ['source', 80], ['prompt', 4000], ['model', 200], ['seed', 40]])
        if (b[k] !== undefined)
            q(`UPDATE studio_assets SET ${k}=? WHERE id=?`).run(text(b[k], n), a.id); q('UPDATE studio_assets SET auto=0 WHERE id=?').run(a.id); changed(); return asset(a.id); });
    on('DELETE', '/api/studio/assets/:id', (_b, p) => { q('UPDATE studio_assets SET hidden=1 WHERE id=?').run(needAsset(p.id).id); changed(); }); // the file stays in Files
    on('POST', '/api/studio/assets/:id/open', (b, p) => openBlend(needAsset(p.id), b.file));
    on('POST', '/api/studio/assets/:id/check', (b, p) => { const a = needAsset(p.id, 'model'), c = checkFile(pathOf(a), a.file.name, profile(b.profile)); q('UPDATE studio_assets SET checked=?, profile_id=? WHERE id=?').run(JSON.stringify(c), profile(b.profile).id, a.id); changed(); return asset(a.id); });
    on('GET', '/api/studio/polyhaven', async (_b, _p, url) => ({ items: await phSearch(url.searchParams.get('type') || 'models', url.searchParams.get('q') || '') }));
    on('POST', '/api/studio/polyhaven', (b) => phImport(String(b.type), String(b.id), String(b.res || '2k')));
    route('GET', '/api/studio/polyhaven/thumb/:id', async (req, res, p) => {
        if (!/^[\w-]{1,100}$/.test(p.id))
            return json(res, 404, { error: 'No picture' });
        try {
            const b = await phGet(`https://cdn.polyhaven.com/asset_img/thumbs/${p.id}.png?width=256&height=256`, 2e6);
            if (!b.subarray(0, 8).equals(PNG))
                throw err('Not a picture', 502);
            res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'private, max-age=604800', 'x-content-type-options': 'nosniff' });
            res.end(b);
        }
        catch (e) {
            json(res, e.status || 502, { error: errors(e) });
        }
    });
    on('GET', '/api/studio/templates/:kind', async (_b, p) => { if (!Object.hasOwn(TASKS, p.kind))
        throw err('Unknown kind', 404); const r = await wan('wangp_templates', { task: TASKS[p.kind] }), list = r.templates || r.items || []; return { templates: (Array.isArray(list) ? list : []).slice(0, 60).map((t) => ({ name: String(t.name || t.template || t), info: text(t.description || t.model_name || t.model || '', 200) })) }; });
    // What a WanGP model starts from, read from WanGP over MCP (which starts it if the PC allows that).
    on('GET', '/api/studio/wangp/model/:id', async (_b, p) => {
        const model_type = decodeURIComponent(p.id);
        if (!/^[A-Za-z0-9][\w.+-]{0,119}$/.test(model_type))
            throw err('Unknown model');
        const read = (action) => wan('wangp_model', { model_type, action, arguments: {} }), some = (action) => read(action).catch(() => ({})), name = (x) => text(typeof x === 'string' ? x : x?.name || x?.id, 160);
        const d = await read('defaults'), about = await some('capabilities'), prof = await some('profiles'), lo = await some('loras'), v = d.defaults || d.settings || d.content || d;
        return { about: text(about.metadata?.description, 1000), profiles: (prof.profiles || []).map(name).filter(Boolean).slice(0, 40), loras: (lo.loras || []).map(name).filter(Boolean).slice(0, 80),
            defaults: Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== null && x !== '' && !['prompt', 'status', 'model_type'].includes(k) && JSON.stringify(x).length < 400).slice(0, 80)) };
    });
    on('POST', '/api/studio/jobs', (b) => make(b));
    on('POST', '/api/studio/jobs/:id/cancel', (_b, p) => cancelJob(p.id));
    on('POST', '/api/studio/jobs/:id/hold', (b, p) => holdJob(p.id, b?.restart === true));
    on('POST', '/api/studio/jobs/:id/continue', (_b, p) => continueJob(p.id));
    on('POST', '/api/studio/jobs/:id/next', (b, p) => nextJob(p.id, b?.now === true));
    on('POST', '/api/studio/jobs/:id/again', (_b, p) => { const j = job(p.id); if (!j)
        throw err('No such job', 404); return addJob(j.app, j.kind, j.title, j.args, null, { bot: j.bot_id, thread: j.thread }); });
    on('DELETE', '/api/studio/jobs', () => { q("DELETE FROM studio_jobs WHERE status IN ('done','error','cancelled')").run(); changed(); });
    on('POST', '/api/studio/pipes', (b) => startPipe(b));
    on('POST', '/api/studio/pipes/:id', (b, p) => { pipeDo(pipe(p.id), b); return pipeView(pipe(p.id)); });
    on('DELETE', '/api/studio/recipes/:id', (_b, p) => { q('DELETE FROM studio_recipes WHERE id=?').run(Number(p.id)); changed(); });
    on('DELETE', '/api/studio/pipes/:id', (_b, p) => { const x = pipe(p.id); if (x.status === 'working')
        throw err('Stop it first', 409); q('DELETE FROM studio_pipes WHERE id=?').run(x.id); changed(); });
    on('POST', '/api/studio/checkpoints/:id/restore', (_b, p) => Apps.restoreCheckpoint(Number(p.id)));
    // ---------- bots ----------
    const runOf = (req) => { const id = hookRun(req); return id == null ? null : q("SELECT * FROM runs WHERE id=? AND status='running'").get(id); };
    route('POST', '/api/hook/studio/mcp', async (req, res) => {
        const run = runOf(req);
        if (!run)
            return json(res, 403, { error: 'That run isn’t active' });
        let b;
        try {
            b = await body(req, 40e6);
        }
        catch {
            return json(res, 400, { error: 'Unreadable message' });
        }
        if (!b?.message || typeof b.message !== 'object')
            return json(res, 400, { error: 'No message' });
        const stop = new AbortController();
        res.on('close', () => { if (!res.writableFinished)
            stop.abort(); });
        const m = b.message, over = usingPc(run, m.method !== 'tools/call' ? null : studioReads(`mcp__${b.app}__${m.params?.name || ''}`, m.params?.arguments ?? {}) ? 'look' : 'use');
        const replies = await Apps.relay(run, String(b.app), m, stop.signal).finally(over);
        if (!res.destroyed)
            json(res, 200, { replies });
    });
    route('POST', '/api/hook/studio', async (req, res) => {
        const run = runOf(req);
        if (!run)
            return json(res, 403, { error: 'That run isn’t active' });
        try {
            json(res, 200, await botCmd(run, await body(req)));
        }
        catch (e) {
            json(res, e.status || 500, { error: errors(e) });
        }
    });
}
// A file from the bot's own folder, the temp folder or a chat upload; never anything else on the server.
function botFile(run, p) {
    let real;
    try {
        real = fs.realpathSync(String(p));
    }
    catch {
        throw err(`There is no file ${p}`, 404);
    }
    if (![botDir(run.bot_id), os.tmpdir(), UPLOADS].some((d) => real.startsWith(fs.realpathSync(d) + path.sep)) || !fs.statSync(real).isFile())
        throw err('Put the file in your workspace folder (or /tmp) first');
    return real;
}
const line = (a) => `#${a.id} ${a.file.name} (${a.kind === 'texture' && a.parts.length ? `texture set: ${[mapOf(a.file.name)?.map || 'Color', ...a.parts.map((p) => p.label)].join(', ')}` : a.kind}, ${(a.file.size / 1048576).toFixed(1)} MB)${a.checked ? (a.checked.ok ? ' passes' : ' needs work') : ''}${a.source ? ' · ' + a.source : ''}${a.license ? ' · ' + a.license : ''}`;
const jobLine = (j) => `#${j.id} ${j.status}${j.note ? ` (${j.note})` : ''}: ${j.title}${j.assets.length ? ' → ' + j.assets.map((a) => `asset #${a.id} ${a.file.name}`).join(', ') : ''}`;
async function botCmd(run, { cmd, args }) {
    const a = args && typeof args === 'object' ? args : {};
    const who = { bot: run.bot_id, thread: run.thread }, mayUse = (app) => { if (!PC.pcBots().includes(String(run.bot_id)) || !q('SELECT 1 FROM bot_plugins WHERE bot_id=? AND plugin_id=?').get(run.bot_id, app))
        throw err(`${studioApp(app)?.name || app} isn’t switched on for you, or you may not use the PC. The user sets both.`, 403); };
    const image = (v) => { if (!v)
        return null; if (/^#?\d+$/.test(v))
        return Number(String(v).replace('#', '')); const f = botFile(run, v); return keep(path.basename(f), f, { source: 'Added by a bot' }, `bot:${run.bot_id}`).id; };
    const own = (id) => { const p = pipe(id); if (p.run_id !== run.id)
        throw err('That pipeline step isn’t yours', 403); return p; };
    switch (cmd) {
        case 'check': {
            const f = botFile(run, a.file), r = checkFile(f, path.basename(f), profile(a.profile));
            return { ok: r.ok, text: `Profile: ${r.profile}\n${report(path.basename(f), r)}` };
        }
        case 'profiles': return { text: profiles().map((p) => rulesText(p.id) + (p.isDefault ? ' (default)' : '')).join('\n') };
        case 'assets': return { text: assets(text(a.q, 200), text(a.kind, 20), 40).map(line).join('\n') || 'Nothing found.' };
        case 'asset': {
            const x = needAsset(a.id), dir = path.join(botDir(run.bot_id), 'studio');
            fs.mkdirSync(dir, { recursive: true });
            fs.chmodSync(dir, 0o2770);
            const to = path.join(dir, safeName(x.file.name));
            if (fs.lstatSync(to, { throwIfNoEntry: false })?.isSymbolicLink())
                throw err('That name is a link in your folder');
            fs.copyFileSync(pathOf(x), to);
            fs.chmodSync(to, 0o660);
            return { text: `${line(x)}\nSaved to ${to}${x.prompt ? '\nPrompt: ' + x.prompt : ''}` };
        }
        case 'add': {
            const f = botFile(run, a.file);
            if (!text(a.source, 80) || !text(a.license, 200))
                throw err('Say where it came from and its licence: --source "…" --license "…"');
            const x = keep(path.basename(f), f, { source: a.source, license: a.license, prompt: a.prompt, model: a.model, seed: a.seed, url: a.url, tags: a.tags, kind: ASSET_KINDS.includes(a.kind) ? a.kind : undefined, project: projectOf(run.thread) }, `bot:${run.bot_id}`);
            return { text: ['Added ' + line(x), ...inChat(run.id, x)].join('\n') };
        }
        case 'show': {
            const ids = a.id != null, x = ids ? needAsset(a.id) : null, file = x ? [x.file, ...x.parts].map((f) => readUpload(f.id)).find((f) => f && !f.missing && MODEL_RE.test(f.name)) : null;
            if (ids && !file)
                throw err('That asset has no file the 3D view can open. Save or export it as GLB first.');
            const real = ids ? '' : botFile(run, a.file);
            if (!ids && !MODEL_RE.test(real))
                throw err('The 3D view opens GLB, glTF, OBJ, STL, PLY and FBX. Export it as GLB first.');
            if (!ids && fs.statSync(real).size > botFileLimit(real))
                throw err('That file is too big for the chat', 413);
            const f = file || addVersion(run.thread, saveUploadFile(path.basename(real), real), `bot:${run.bot_id}`);
            addMessage(run.thread, run.bot_id, 'text', text(a.caption, 500), run.id, [f]);
            broadcast('docs_changed', { thread: run.thread });
            return { text: `${f.name} is in the chat as a live 3D view the user can turn, zoom and relight.` };
        }
        case 'make':
            mayUse('wangp');
            return { text: 'Queued ' + jobLine(make({ ...a, image: image(a.image), mesh: image(a.mesh) }, who)) + '\nThe result is posted in this chat when it is done; don’t wait for it.' };
        case 'queue': {
            mayUse(String(a.app));
            return { text: 'Queued ' + jobLine(queueCall(a, who)) };
        }
        case 'jobs': return { text: jobs(25).map(jobLine).join('\n') || 'The queue is empty.' };
        case 'job': {
            const j = job(a.id);
            if (!j)
                throw err('No such job', 404);
            return { text: jobLine(j) + (j.result ? '\n' + j.result : '') };
        }
        case 'cancel': {
            const j = job(a.id);
            if (!j)
                throw err('No such job', 404);
            if (j.bot_id !== run.bot_id)
                throw err('You can only cancel your own jobs', 403);
            return { text: jobLine(cancelJob(a.id)) };
        }
        case 'find': return { text: (await phSearch(a.type || 'models', text(a.q, 100))).slice(0, 20).map((x) => `${x.id}: ${x.name}${x.polycount ? `, ${x.polycount} polygons` : ''}`).join('\n') || 'Nothing found.' };
        case 'get': return { text: 'Added ' + line(await phImport(a.type || 'models', String(a.id), a.res || '2k', `bot:${run.bot_id}`)) };
        case 'submit':
        case 'imported': {
            const f = botFile(run, a.file);
            return submit(own(a.id), f, path.basename(f), run.bot_id);
        }
        case 'done':
            said(own(a.id), text(a.note, 600));
            return { text: 'Handed in.' };
        case 'versioning': return { text: lfsHelp() };
        default: throw err('Unknown command');
    }
}
