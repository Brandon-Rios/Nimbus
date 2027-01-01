// Generated from src/files.ts by npm run build. Edit the TypeScript source.
// Files people and bots work on together: uploads, versions, previews, sharing and in-browser editing.
// Every file is an upload (data/uploads/<id>/). Uploads that belong to a chat are grouped into a "doc":
// the same name in the same chat is one doc, and each change is a new version, so nothing is overwritten.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { db, q, DATA_DIR, botDir } from './db.js';
import { MODEL_TYPES, isModel } from './models3d.js';
import * as Store from './assetdir.js';
// Single-user Nimbus: whoever is signed in owns everything.
const canSeeThread = (_user, _thread) => true, isAdmin = (_user) => true, getAccount = (_id) => null, toStored = (u, t) => t;
export const UPLOADS = path.join(DATA_DIR, 'uploads');
export const MAX_UPLOAD = 500 * 1024 * 1024; // chat attachments and text edits
const MAX_BOT_FILE = 100 * 1024 * 1024;
export const safeName = (n) => String(n || 'file').replace(/[\/\\\0]/g, '_').replace(/^\.+/, '_').slice(0, 120) || 'file';
// at: the file is in the asset folder (assetdir.ts), and only its meta.json, previews and thumbnails are here.
export const uploadPath = (f) => (f.at ? Store.full(f.at) : path.join(UPLOADS, f.id, f.name));
export function readUpload(id) {
    if (!/^[a-f0-9]{24}$/.test(String(id)))
        return null;
    try {
        const f = JSON.parse(fs.readFileSync(path.join(UPLOADS, id, 'meta.json'), 'utf8'));
        delete f.missing;
        if (f.at && !Store.store.online)
            f.missing = true; // no look at the disk here: a network disk that hangs would hold up everything
        return f;
    }
    catch {
        return null;
    }
}
// Sends a stored file. One in the asset folder can disappear or change at any moment, which must never stop Nimbus.
export async function fileSize(f) { if (!f.at)
    return f.size; if (f.missing)
    return null; try {
    return (await fs.promises.stat(uploadPath(f))).size;
}
catch {
    return null;
} }
export const pipeFile = (f, res, range = {}) => { const s = fs.createReadStream(uploadPath(f), range); s.on('error', (e) => { console.error('read file', f.id, e.message); res.destroy(); }); res.on('close', () => s.destroy()); s.pipe(res); };
export const writeMeta = (f) => fs.writeFileSync(path.join(UPLOADS, f.id, 'meta.json'), JSON.stringify(f));
const TYPES = {
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.doc': 'application/msword', '.xls': 'application/vnd.ms-excel', '.ppt': 'application/vnd.ms-powerpoint',
    '.odt': 'application/vnd.oasis.opendocument.text', '.ods': 'application/vnd.oasis.opendocument.spreadsheet', '.odp': 'application/vnd.oasis.opendocument.presentation',
    '.pdf': 'application/pdf', '.csv': 'text/csv', '.txt': 'text/plain', '.md': 'text/markdown', '.json': 'application/json',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.html': 'text/html',
    '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/mp4',
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.flac': 'audio/flac',
    '.zip': 'application/zip', '.avif': 'image/avif', ...MODEL_TYPES
};
export const typeFor = (name) => TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream';
const OFFICE = /\.(docx?|xlsx?|pptx?|od[tsp]|rtf)$/i;
const EDITABLE = /\.(docx?|xlsx?|pptx?|od[tsp]|rtf|csv|txt)$/i;
// Old Office formats are converted to the modern one the first time someone edits them.
const LEGACY = { doc: 'docx', xls: 'xlsx', ppt: 'pptx', rtf: 'docx' };
export const isOffice = (name) => OFFICE.test(name);
// Streams a raw request body to disk (no base64 in memory). Rejects with { status, message }.
export function saveUploadStream(req, name, extra = {}, max = MAX_UPLOAD) {
    return new Promise((resolve, reject) => {
        const f = { id: crypto.randomBytes(12).toString('hex'), name: safeName(name), type: extra.type || typeFor(name), size: 0, ...extra };
        const dir = path.join(UPLOADS, f.id);
        fs.mkdirSync(dir, { recursive: true });
        const out = fs.createWriteStream(uploadPath(f));
        let failed = false;
        const fail = (status, message) => { if (failed)
            return; failed = true; out.destroy(); fs.rm(dir, { recursive: true, force: true }, () => { }); reject({ status, message }); };
        req.on('data', (c) => { f.size += c.length; if (f.size > max) {
            fail(413, 'Files can be up to ' + Math.round(max / 1048576) + ' MB');
            req.destroy();
        } });
        req.on('aborted', () => fail(400, 'Upload stopped'));
        req.on('error', () => fail(400, 'Upload stopped'));
        out.on('error', (e) => fail(507, 'code' in e && e.code === 'ENOSPC' ? 'The server is out of space' : 'Couldn’t save the file'));
        req.pipe(out);
        out.on('finish', () => {
            if (failed)
                return;
            if (!f.size)
                return fail(400, 'Empty file');
            writeMeta(f);
            resolve(f);
        });
    });
}
export function saveUpload(name, buf, extra = {}) {
    const f = { id: crypto.randomBytes(12).toString('hex'), name: safeName(name), type: extra.type || typeFor(name), size: buf.length, ...extra };
    fs.mkdirSync(path.join(UPLOADS, f.id), { recursive: true });
    fs.writeFileSync(uploadPath(f), buf);
    writeMeta(f);
    return f;
}
// Copies a file already on this server into the uploads, without reading it into memory (3D models can be big).
export function saveUploadFile(name, from, extra = {}) {
    const f = { id: crypto.randomBytes(12).toString('hex'), name: safeName(name), type: extra.type || typeFor(name), size: fs.statSync(from).size, ...extra };
    fs.mkdirSync(path.join(UPLOADS, f.id), { recursive: true });
    fs.copyFileSync(from, uploadPath(f));
    writeMeta(f);
    return f;
}
// Keeps the record of a file that is in the asset folder; the file stays where it is.
export function saveUploadAt(name, at, size, extra = {}) {
    const f = { id: crypto.randomBytes(12).toString('hex'), name: safeName(name), type: extra.type || typeFor(name), size, ...extra, at };
    fs.mkdirSync(path.join(UPLOADS, f.id), { recursive: true });
    writeMeta(f);
    return f;
}
// How big a file a bot may hand over: 3D models get the same room as your own uploads.
export const botFileLimit = (name) => (isModel(name) ? MAX_UPLOAD : MAX_BOT_FILE);
db.exec(`
CREATE TABLE IF NOT EXISTS file_docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, thread TEXT NOT NULL, name TEXT NOT NULL, owner_id INTEGER,
  latest TEXT, created_at INTEGER DEFAULT (unixepoch()), updated_at INTEGER DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX IF NOT EXISTS file_docs_thread_name ON file_docs(thread, name);
CREATE TABLE IF NOT EXISTS file_versions (
  doc_id INTEGER, upload_id TEXT PRIMARY KEY, version INTEGER, author TEXT, created_at INTEGER DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS file_shares (doc_id INTEGER, user_id INTEGER, shared_by INTEGER, created_at INTEGER DEFAULT (unixepoch()), PRIMARY KEY (doc_id, user_id));
CREATE TABLE IF NOT EXISTS share_links (
  token TEXT PRIMARY KEY, doc_id INTEGER, created_by INTEGER, expires_at INTEGER, revoked INTEGER DEFAULT 0,
  downloads INTEGER DEFAULT 0, created_at INTEGER DEFAULT (unixepoch())
);
`);
// The file manager (drive.js): folders, stars, trash, and the latest version's size and type kept on the doc so
// listing thousands of files is one query instead of a file read each.
{
    const cols = q('PRAGMA table_info(file_docs)').all().map((c) => c.name);
    for (const [c, t] of [['folder_id', 'INTEGER'], ['starred', 'INTEGER DEFAULT 0'], ['trashed_at', 'INTEGER'], ['size', 'INTEGER'], ['mime', 'TEXT'], ['opened_at', 'INTEGER']])
        if (!cols.includes(c))
            db.exec(`ALTER TABLE file_docs ADD COLUMN ${c} ${t}`);
    db.exec(`CREATE INDEX IF NOT EXISTS file_docs_folder ON file_docs(folder_id);
CREATE INDEX IF NOT EXISTS file_versions_doc ON file_versions(doc_id, version);`);
    for (const d of q('SELECT id, latest FROM file_docs WHERE size IS NULL').all()) {
        const f = readUpload(d.latest);
        q('UPDATE file_docs SET size=?, mime=? WHERE id=?').run(f?.size || 0, f?.type || '', d.id);
    }
}
// Adds an upload to a chat as a new version of the doc with that name (or as a new doc).
// author: 'user:<id>', 'bot:<id>' or 'editor:<id>'.
export function addVersion(thread, f, author, ownerId = null) {
    let doc = q('SELECT * FROM file_docs WHERE thread=? AND name=?').get(thread, f.name);
    if (!doc) {
        const r = q('INSERT INTO file_docs (thread, name, owner_id) VALUES (?,?,?)').run(thread, f.name, ownerId);
        doc = q('SELECT * FROM file_docs WHERE id=?').get(Number(r.lastInsertRowid));
    }
    const version = (q('SELECT MAX(version) AS v FROM file_versions WHERE doc_id=?').get(doc.id).v || 0) + 1;
    q('INSERT OR IGNORE INTO file_versions (doc_id, upload_id, version, author) VALUES (?,?,?,?)').run(doc.id, f.id, version, author);
    // A new version brings a file back from the trash (a bot sending it again means it's in use).
    q('UPDATE file_docs SET latest=?, updated_at=unixepoch(), size=?, mime=?, trashed_at=NULL WHERE id=?').run(f.id, f.size, f.type, doc.id);
    Object.assign(f, { doc: doc.id, version });
    writeMeta(f);
    return f;
}
export const getDoc = (id) => q('SELECT * FROM file_docs WHERE id=?').get(Number(id));
export function canOpenDoc(u, doc) {
    if (!doc)
        return false;
    return isAdmin(u) || doc.owner_id === u.id || canSeeThread(u, doc.thread) || !!q('SELECT 1 FROM file_shares WHERE doc_id=? AND user_id=?').get(doc.id, u.id);
}
// Uploads that aren't in a chat yet are private to whoever uploaded them. Older uploads (no owner) stay as they were.
export function canOpenUpload(u, f) {
    if (!f)
        return false;
    if (f.doc)
        return canOpenDoc(u, getDoc(f.doc));
    return f.owner == null || isAdmin(u) || f.owner === u.id;
}
export function docView(doc) {
    const versions = q('SELECT v.*, v.created_at AS at FROM file_versions v WHERE doc_id=? ORDER BY version DESC').all(doc.id)
        .map((v) => ({ ...readUpload(v.upload_id), version: v.version, author: v.author, at: v.at, authorName: authorName(v.author) })).filter((v) => v.id);
    const shares = [], links = []; // no sharing in single-user Nimbus
    return { ...doc, versions, latest: versions[0] || null, shares, links, editable: EDITABLE.test(doc.name) && !!office(), wordEdit: WORD.test(doc.name) && !office() };
}
export function authorName(a) {
    const [kind, id] = String(a).split(':');
    if (kind === 'bot')
        return q('SELECT name FROM bots WHERE id=?').get(Number(id))?.name || 'A bot';
    if (kind === 'user' || kind === 'editor')
        return 'You';
    return '';
}
// ---------- bots: chat files in, outbox out ----------
// Before each run, the latest version of every file in the chat is copied into the bot's workspace at
// chats/<chat>/<name>, so the bot always sees what people uploaded or edited. Anything it saves to outbox/,
// or changes in that folder, becomes a new version attached to its reply.
const threadKey = (thread) => String(thread).replace(/[^a-z0-9@]+/gi, '_');
export function chatFolder(botId, thread) {
    const dir = path.join(botDir(botId), 'chats', threadKey(thread));
    for (const d of [path.dirname(dir), dir])
        if (!fs.existsSync(d)) {
            fs.mkdirSync(d, { recursive: true });
            fs.chmodSync(d, 0o2770);
        }
    return dir;
}
export function outbox(botId) {
    const dir = path.join(botDir(botId), 'outbox');
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
        fs.chmodSync(dir, 0o2770);
    }
    return dir;
}
const STAMP = '.nimbus-versions.json';
export function prepareChatFiles(botId, thread) {
    const docs = q('SELECT * FROM file_docs WHERE thread=? AND trashed_at IS NULL ORDER BY updated_at DESC LIMIT 50').all(thread);
    if (!docs.length)
        return { dir: null, files: [] };
    const dir = chatFolder(botId, thread);
    let stamp = {};
    try {
        stamp = JSON.parse(fs.readFileSync(path.join(dir, STAMP), 'utf8'));
    }
    catch { }
    const files = [];
    for (const d of docs) {
        const f = readUpload(d.latest);
        if (!f)
            continue;
        const dest = path.join(dir, d.name);
        if (stamp[d.name]?.upload !== f.id || !fs.existsSync(dest)) {
            fs.copyFileSync(uploadPath(f), dest);
            try {
                fs.chmodSync(dest, 0o660);
            }
            catch { }
            const st = fs.statSync(dest);
            stamp[d.name] = { upload: f.id, size: st.size, mtime: st.mtimeMs };
        }
        files.push({ path: dest, name: d.name, version: f.version || 1 });
    }
    fs.writeFileSync(path.join(dir, STAMP), JSON.stringify(stamp));
    try {
        fs.chmodSync(path.join(dir, STAMP), 0o660);
    }
    catch { }
    return { dir, files };
}
export function clearOutbox(botId) {
    const dir = outbox(botId);
    for (const n of fs.readdirSync(dir))
        fs.rmSync(path.join(dir, n), { recursive: true, force: true });
}
// After a run: collect what the bot made or changed. Returns the uploads to attach to its reply.
export function collectBotFiles(botId, thread, ownerId) {
    const out = [];
    const take = (file, name) => {
        try {
            const st = fs.statSync(file);
            if (!st.isFile() || st.size === 0 || st.size > botFileLimit(name) || out.length >= 20)
                return;
            out.push(addVersion(thread, saveUploadFile(name, file, { owner: ownerId }), `bot:${botId}`, ownerId));
        }
        catch (e) {
            console.error('collect file:', e.message);
        }
    };
    const box = outbox(botId);
    for (const n of fs.readdirSync(box))
        if (!n.startsWith('.')) {
            take(path.join(box, n), n);
            fs.rmSync(path.join(box, n), { recursive: true, force: true });
        }
    // Files the bot edited in place in the chat folder.
    const dir = path.join(botDir(botId), 'chats', threadKey(thread));
    if (fs.existsSync(dir)) {
        let stamp = {};
        try {
            stamp = JSON.parse(fs.readFileSync(path.join(dir, STAMP), 'utf8'));
        }
        catch { }
        const taken = new Set(out.map((f) => f.name));
        for (const n of fs.readdirSync(dir)) {
            if (n.startsWith('.') || taken.has(n) || n.startsWith('~$') || n.startsWith('.~lock'))
                continue;
            const st = fs.statSync(path.join(dir, n));
            if (!st.isFile())
                continue;
            const s = stamp[n];
            if (s && s.size === st.size && s.mtime === st.mtimeMs)
                continue;
            take(path.join(dir, n), n);
            const f = out.find((x) => x.name === safeName(n));
            if (f)
                stamp[n] = { upload: f.id, size: st.size, mtime: st.mtimeMs };
        }
        fs.writeFileSync(path.join(dir, STAMP), JSON.stringify(stamp));
    }
    return out;
}
export function chatFilesPrompt({ dir, files }, botId) {
    const box = outbox(botId);
    return `\n\n---\n${files.length ? `Files in this chat (latest versions):\n${files.map((f) => `- ${f.path} (v${f.version})`).join('\n')}\n` : ''}
To give the user a file (new, or an edited version), save it to ${box}/ — it is attached to your reply and the user can preview, download and share it. To edit a file from this chat, edit it in place or save the new version to the outbox with the same file name; earlier versions are kept.`;
}
// ---------- previews (LibreOffice → PDF) ----------
const SOFFICE = process.env.NIMBUS_SOFFICE || (process.platform === 'win32' ? 'soffice.exe' : 'soffice');
let convertQueue = Promise.resolve();
// Convert an upload to another format with LibreOffice (queued, one at a time); resolves to the new file's bytes.
function convertTo(f, ext) {
    const job = convertQueue.then(() => new Promise((resolve, reject) => {
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-conv-'));
        const src = path.join(tmp, 'in' + path.extname(f.name).toLowerCase());
        fs.copyFileSync(uploadPath(f), src);
        execFile(SOFFICE, [`-env:UserInstallation=file://${tmp}/profile`, '--headless', '--norestore', '--convert-to', ext, '--outdir', path.join(tmp, 'out'), src], { timeout: 120_000 }, (err) => {
            const out = path.join(tmp, 'out', 'in.' + ext);
            if (!err && fs.existsSync(out))
                resolve(fs.readFileSync(out));
            else
                reject(new Error('Couldn’t convert this file to .' + ext + ' for editing.'));
            fs.rmSync(tmp, { recursive: true, force: true });
        });
    }));
    convertQueue = job.catch(() => { });
    return job;
}
function toPdf(f) {
    const out = path.join(UPLOADS, f.id, 'preview.pdf');
    if (fs.existsSync(out))
        return Promise.resolve(out);
    const job = convertQueue.then(() => new Promise((resolve, reject) => {
        if (fs.existsSync(out))
            return resolve(out);
        const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-pdf-'));
        const src = path.join(tmp, 'in' + path.extname(f.name).toLowerCase());
        fs.copyFileSync(uploadPath(f), src);
        // A private LibreOffice profile per conversion, so a stuck or running LibreOffice can't block it.
        execFile(SOFFICE, [`-env:UserInstallation=file://${tmp}/profile`, '--headless', '--norestore', '--convert-to', 'pdf', '--outdir', tmp, src], { timeout: 120_000 }, (err) => {
            const pdf = path.join(tmp, 'in.pdf');
            if (!err && fs.existsSync(pdf)) {
                fs.copyFileSync(pdf, out);
                resolve(out);
            }
            else
                reject(new Error(err?.code === 'ENOENT' ? 'Previews need LibreOffice on the server (sudo apt-get install libreoffice-core libreoffice-writer libreoffice-calc libreoffice-impress).' : 'Couldn’t convert this file for preview.'));
            fs.rmSync(tmp, { recursive: true, force: true });
        });
    }));
    convertQueue = job.catch(() => { });
    return job;
}
// ---------- Word documents without LibreOffice or ONLYOFFICE ----------
// pandoc turns .docx/.odt/.rtf into self-contained HTML for preview and the built-in editor, and edited HTML back
// into .docx with the previous version as the style reference. Layout details pandoc can't model are simplified.
const WORD = /\.(docx|odt|rtf)$/i;
export const isWord = (name) => WORD.test(name);
const pandoc = (args, opts = {}) => new Promise((resolve, reject) => execFile('pandoc', args, { timeout: 60_000, maxBuffer: 64 << 20, ...opts }, (err, out) => (err ? reject(new Error(err.code === 'ENOENT' ? 'Word previews need pandoc on the server.' : 'Couldn’t read this document.')) : resolve(out))));
export async function wordHtml(f) {
    const out = path.join(UPLOADS, f.id, 'preview.html');
    if (fs.existsSync(out))
        return fs.readFileSync(out, 'utf8');
    const from = { docx: 'docx', odt: 'odt', rtf: 'rtf' }[path.extname(f.name).slice(1).toLowerCase()];
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-word-'));
    try {
        const body = await pandoc(['-f', from, '-t', 'html5', '--extract-media', path.join(tmp, 'media'), uploadPath(f)]);
        // Inline images as data: URLs so the page needs nothing else from the server.
        const html = String(body).replace(/src="([^"]+)"/g, (m, src) => {
            const full = path.resolve(src);
            if (!full.startsWith(tmp + path.sep) || !fs.existsSync(full))
                return 'src=""';
            return `src="data:${typeFor(full)};base64,${fs.readFileSync(full).toString('base64')}"`;
        });
        fs.writeFileSync(out, html);
        return html;
    }
    finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}
export async function htmlToDocx(html, reference) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-word-'));
    try {
        fs.writeFileSync(path.join(tmp, 'in.html'), String(html));
        const args = ['-f', 'html', '-t', 'docx', '-o', path.join(tmp, 'out.docx'), path.join(tmp, 'in.html')];
        if (reference && /\.docx$/i.test(reference.name))
            args.push('--reference-doc', uploadPath(reference));
        await pandoc(args, { cwd: tmp });
        return fs.readFileSync(path.join(tmp, 'out.docx'));
    }
    finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}
// ---------- ONLYOFFICE (optional in-browser editing) ----------
// NIMBUS_ONLYOFFICE_URL: where Nimbus reaches the Document Server (e.g. http://127.0.0.1:8088). Browsers reach it
// through Nimbus at /office/, so it needs no port of its own. NIMBUS_ONLYOFFICE_SECRET: its JWT secret.
// NIMBUS_ONLYOFFICE_CALLBACK: how the Document Server reaches Nimbus (default https://host.docker.internal:8443).
function office() {
    const url = process.env.NIMBUS_ONLYOFFICE_URL;
    return url ? { url: url.replace(/\/$/, ''), secret: process.env.NIMBUS_ONLYOFFICE_SECRET || '', back: (process.env.NIMBUS_ONLYOFFICE_CALLBACK || `https://host.docker.internal:${process.env.NIMBUS_HTTPS_PORT || 8443}`).replace(/\/$/, '') } : null;
}
const b64url = (b) => Buffer.from(b).toString('base64url');
function jwtSign(payload, secret) {
    const head = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' })), body = b64url(JSON.stringify(payload));
    return `${head}.${body}.${crypto.createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`;
}
function jwtVerify(token, secret) {
    const [h, b, s] = String(token || '').split('.');
    if (!s)
        return null;
    const want = crypto.createHmac('sha256', secret).update(`${h}.${b}`).digest('base64url');
    if (want.length !== s.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(s)))
        return null;
    try {
        return JSON.parse(Buffer.from(b, 'base64url').toString());
    }
    catch {
        return null;
    }
}
// Short-lived signed links the Document Server uses to fetch a file and report saves (it has no login).
const LINK_KEY = crypto.randomBytes(32);
const sign = (s) => crypto.createHmac('sha256', LINK_KEY).update(s).digest('hex').slice(0, 32);
const signed = (s, ttl = 12 * 3600) => { const exp = Math.floor(Date.now() / 1000) + ttl; return `exp=${exp}&sig=${sign(`${s}:${exp}`)}`; };
const checkSigned = (s, url) => { const exp = Number(url.searchParams.get('exp')); return exp > Date.now() / 1000 && url.searchParams.get('sig') === sign(`${s}:${exp}`); };
function fetchBuffer(u) {
    return new Promise((resolve, reject) => {
        (u.startsWith('https:') ? https : http).get(u, { rejectUnauthorized: false }, (r) => {
            if (r.statusCode !== 200) {
                r.resume();
                return reject(new Error(`HTTP ${r.statusCode}`));
            }
            const chunks = [];
            r.on('data', (c) => chunks.push(c));
            r.on('end', () => resolve(Buffer.concat(chunks)));
        }).on('error', reject);
    });
}
// Proxies /office/* (including websockets) to the Document Server so the editor works on Nimbus's own address.
export function officeProxy(req, res, url) {
    const o = office();
    if (!o) {
        res.writeHead(404);
        return res.end();
    }
    const target = new URL(o.url + url.pathname.replace(/^\/office/, '') + url.search);
    const headers = { ...req.headers, host: target.host, 'x-forwarded-host': `${req.headers.host}/office`, 'x-forwarded-proto': req.socket.encrypted ? 'https' : 'http' };
    delete headers.cookie; // Nimbus's session stays with Nimbus
    const p = http.request(target, { method: req.method, headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    p.on('error', () => { if (!res.headersSent)
        res.writeHead(502); res.end('Document editor isn’t reachable'); });
    req.pipe(p);
}
export function officeUpgrade(req, socket, head) {
    const o = office();
    if (!o)
        return socket.destroy();
    const target = new URL(o.url + req.url.replace(/^\/office/, ''));
    const headers = { ...req.headers, host: target.host, 'x-forwarded-host': `${req.headers.host}/office`, 'x-forwarded-proto': req.socket.encrypted ? 'https' : 'http' };
    delete headers.cookie;
    const p = http.request(target, { headers });
    p.on('upgrade', (r, up, upHead) => {
        socket.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(r.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`);
        if (upHead?.length)
            socket.write(upHead);
        if (head?.length)
            up.write(head);
        up.pipe(socket);
        socket.pipe(up);
        up.on('error', () => socket.destroy());
        socket.on('error', () => up.destroy());
    });
    p.on('error', () => socket.destroy());
    p.end();
}
// ---------- routes ----------
// Deletes uploads for good: their files, the bots' chat copies, and their place in the chat's Files.
export function deleteUploads(ids, threadBot) {
    // Same-name attachments are versions of one chat file (pasted images are all "image.png"): drop just this
    // version and point the file at the previous one; the file goes only when no version is left.
    ids = ids.filter((id) => /^[a-f0-9]{24}$/.test(String(id)));
    const copies = [];
    db.exec('BEGIN');
    try {
        for (const id of ids) {
            const v = q('SELECT doc_id FROM file_versions WHERE upload_id=?').get(id);
            q('DELETE FROM file_versions WHERE upload_id=?').run(id);
            const d = v && q('SELECT * FROM file_docs WHERE id=?').get(v.doc_id);
            if (!d || d.latest !== id)
                continue;
            const prev = q('SELECT upload_id FROM file_versions WHERE doc_id=? ORDER BY version DESC LIMIT 1').get(d.id);
            if (prev)
                q('UPDATE file_docs SET latest=? WHERE id=?').run(prev.upload_id, d.id);
            else
                q('DELETE FROM file_docs WHERE id=?').run(d.id);
            const bid = threadBot(d.thread); // the bot's copy; an older version is copied back on its next turn
            if (bid)
                copies.push(path.join(botDir(bid), 'chats', threadKey(d.thread), safeName(d.name)));
        }
        db.exec('COMMIT');
    }
    catch (e) {
        db.exec('ROLLBACK');
        throw e;
    }
    for (const id of ids) {
        const f = readUpload(id);
        if (f?.at)
            try {
                Store.recycle(f.at);
            }
            catch (e) {
                console.error('delete file', f.at, e.message);
            }
    }
    for (const f of [...ids.map((id) => path.join(UPLOADS, id)), ...copies])
        try {
            fs.rmSync(f, { recursive: true, force: true });
        }
        catch (e) {
            console.error('delete file', f, e.message);
        }
}
export function registerFiles(route, { json, body, broadcast, addNote }) {
    const docOr403 = (req, res, id) => {
        const doc = getDoc(id);
        if (!doc) {
            json(res, 404, { error: 'No such file' });
            return null;
        }
        if (!canOpenDoc(req.user, doc)) {
            json(res, 403, { error: 'This file isn’t shared with you' });
            return null;
        }
        return doc;
    };
    const canChange = (u, doc) => isAdmin(u) || doc.owner_id === u.id || canSeeThread(u, doc.thread);
    // The Files tab of a chat, and files shared with me.
    route('GET', '/api/filedocs', (req, res, p, url) => {
        const thread = url.searchParams.get('thread');
        let rows;
        if (thread) {
            const t = toStored(req.user, thread);
            if (!canSeeThread(req.user, t))
                return json(res, 403, { error: 'Not your chat' });
            rows = q('SELECT * FROM file_docs WHERE thread=? AND trashed_at IS NULL ORDER BY updated_at DESC').all(t);
        }
        else
            rows = [];
        json(res, 200, rows.map(docView));
    });
    route('GET', '/api/filedocs/:id', (req, res, p) => { const d = docOr403(req, res, p.id); if (d)
        json(res, 200, docView(d)); });
    // Preview: a PDF of any Office file (made once per version, then cached), or the file itself.
    route('GET', '/api/preview/:id', async (req, res, p, url) => {
        const f = readUpload(p.id);
        if (!f || !canOpenUpload(req.user, f))
            return json(res, 404, { error: 'not found' });
        try {
            const pdf = f.type === 'application/pdf' ? uploadPath(f) : await toPdf(f);
            const name = f.name.replace(/\.[^.]+$/, '') + '.pdf';
            res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': fs.statSync(pdf).size, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=31536000, immutable',
                'content-disposition': `${url.searchParams.has('download') ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}` });
            fs.createReadStream(pdf).pipe(res);
        }
        catch (e) {
            json(res, 501, { error: e.message });
        }
    });
    // Word documents as HTML: the fallback preview when LibreOffice can't make a PDF, and the built-in editor's source.
    route('GET', '/api/preview-html/:id', async (req, res, p) => {
        const f = readUpload(p.id);
        if (!f || !canOpenUpload(req.user, f))
            return json(res, 404, { error: 'not found' });
        if (!WORD.test(f.name))
            return json(res, 400, { error: 'Only Word documents' });
        try {
            json(res, 200, { html: await wordHtml(f) });
        }
        catch (e) {
            json(res, 501, { error: e.message });
        }
    });
    // Save from the built-in Word editor: edited HTML becomes a new .docx version (an .odt/.rtf becomes a .docx).
    route('POST', '/api/filedocs/:id/word', async (req, res, p) => {
        const doc = docOr403(req, res, p.id);
        if (!doc)
            return;
        if (!canChange(req.user, doc))
            return json(res, 403, { error: 'Not yours to change' });
        if (!WORD.test(doc.name))
            return json(res, 400, { error: 'Only Word documents' });
        const { html, base } = await body(req, MAX_UPLOAD + 1000);
        if (base && base !== doc.latest)
            return json(res, 409, { error: 'A newer version was saved meanwhile. Reopen it to keep both changes.' });
        try {
            const prev = readUpload(doc.latest);
            const buf = await htmlToDocx(String(html || ''), prev);
            const name = doc.name.replace(/\.(odt|rtf)$/i, '.docx');
            const nf = addVersion(doc.thread, saveUpload(name, buf, { owner: doc.owner_id }), 'user:0', doc.owner_id);
            broadcast('docs_changed', { thread: doc.thread });
            json(res, 200, docView(getDoc(nf.doc)));
        }
        catch (e) {
            json(res, 500, { error: e.message });
        }
    });
    // Restore an older version: it becomes the newest one.
    route('POST', '/api/filedocs/:id/restore', async (req, res, p) => {
        const doc = docOr403(req, res, p.id);
        if (!doc)
            return;
        if (!canChange(req.user, doc))
            return json(res, 403, { error: 'Not yours to change' });
        const v = readUpload((await body(req)).uploadId);
        if (!v || v.doc !== doc.id)
            return json(res, 400, { error: 'No such version' });
        addVersion(doc.thread, saveUpload(doc.name, fs.readFileSync(uploadPath(v)), { owner: v.owner }), 'user:0');
        broadcast('docs_changed', { thread: doc.thread });
        json(res, 200, docView(getDoc(doc.id)));
    });
    // ONLYOFFICE editor config for the latest version of a doc.
    // Save edited text (the HTML/text editor in the side pane) as a new version.
    route('POST', '/api/filedocs/:id/content', async (req, res, p) => {
        const doc = docOr403(req, res, p.id);
        if (!doc)
            return;
        if (!canChange(req.user, doc))
            return json(res, 403, { error: 'Not yours to change' });
        if (!/\.(html?|css|js|md|txt|csv|json|svg)$/i.test(doc.name))
            return json(res, 400, { error: 'Only text files can be edited here' });
        const { text } = await body(req, MAX_UPLOAD + 1000);
        const buf = Buffer.from(String(text ?? ''), 'utf8');
        if (buf.length > MAX_UPLOAD)
            return json(res, 413, { error: 'Too big' });
        addVersion(doc.thread, saveUpload(doc.name, buf, { owner: doc.owner_id }), 'user:0');
        broadcast('docs_changed', { thread: doc.thread });
        json(res, 200, docView(getDoc(doc.id)));
    });
    route('GET', '/api/filedocs/:id/editor', async (req, res, p) => {
        let doc = docOr403(req, res, p.id);
        if (!doc)
            return;
        const o = office();
        if (!o)
            return json(res, 501, { error: 'In-browser editing isn’t set up on this server. See deploy/OFFICE.md.' });
        if (!canChange(req.user, doc))
            return json(res, 403, { error: 'You can view this file but not edit it' });
        let f = readUpload(doc.latest);
        const old = LEGACY[path.extname(f.name).slice(1).toLowerCase()];
        if (old) {
            // e.g. quote.xls → quote.xlsx, a new file in the same chat (the original stays as it was).
            let buf;
            try {
                buf = await convertTo(f, old);
            }
            catch (e) {
                return json(res, 500, { error: e.message });
            }
            const name = f.name.replace(/\.[^.]+$/, '.' + old);
            f = addVersion(doc.thread, saveUpload(name, buf, { owner: doc.owner_id }), 'user:0', doc.owner_id);
            doc = getDoc(f.doc);
            broadcast('docs_changed', { thread: doc.thread });
        }
        const ext = path.extname(f.name).slice(1).toLowerCase();
        const documentType = /^(xlsx?|ods|csv)$/.test(ext) ? 'cell' : /^(pptx?|odp)$/.test(ext) ? 'slide' : 'word';
        const config = {
            document: { fileType: ext, key: f.id, title: f.name, url: `${o.back}/api/office/file/${f.id}?${signed(f.id)}`, permissions: { edit: true, download: true, print: true } },
            documentType,
            editorConfig: {
                callbackUrl: `${o.back}/api/office/callback/${doc.id}?${signed('cb' + doc.id)}`,
                user: { id: '0', name: 'You' },
                customization: { forcesave: true, autosave: true }, lang: 'en'
            }
        };
        if (o.secret)
            config.token = jwtSign(config, o.secret);
        json(res, 200, { config, api: '/office/web-apps/apps/api/documents/api.js', doc: old ? docView(doc) : undefined });
    });
    // Live saving: while someone edits, the page asks for a save now and then, so the bot sees changes without
    // waiting for the editor to close. The Document Server answers via the callback (status 6) only if something changed.
    route('POST', '/api/filedocs/:id/forcesave', async (req, res, p) => {
        const doc = docOr403(req, res, p.id);
        if (!doc)
            return;
        const o = office();
        if (!o)
            return json(res, 501, { error: 'Editing isn’t set up' });
        if (!canChange(req.user, doc))
            return json(res, 403, { error: 'Not yours to change' });
        const { key } = await body(req);
        const cmd = { c: 'forcesave', key: String(key || '') };
        if (o.secret)
            cmd.token = jwtSign(cmd, o.secret);
        try {
            const r = await fetch(`${o.url}/coauthoring/CommandService.ashx`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cmd), signal: AbortSignal.timeout(10_000) });
            const j = await r.json().catch(() => ({}));
            json(res, 200, { error: j.error ?? 0 }); // 4 = nothing changed since the last save
        }
        catch (e) {
            json(res, 502, { error: e.message });
        }
    });
    // Called by the Document Server (no login; checked by signature and JWT).
    route('GET', '/api/office/file/:id', (req, res, p, url) => {
        const f = readUpload(p.id);
        if (!f || !checkSigned(f.id, url))
            return json(res, 403, { error: 'bad link' });
        res.writeHead(200, { 'content-type': 'application/octet-stream', ...(f.at ? {} : { 'content-length': f.size }) });
        pipeFile(f, res);
    });
    route('POST', '/api/office/callback/:doc', async (req, res, p, url) => {
        const o = office();
        const doc = getDoc(p.doc);
        if (!o || !doc || !checkSigned('cb' + doc.id, url))
            return json(res, 403, { error: 1 });
        let b = await body(req, 1e6);
        if (o.secret) {
            b = jwtVerify(b.token || String(req.headers.authorization || '').replace(/^Bearer /, ''), o.secret);
            if (!b)
                return json(res, 403, { error: 1 });
            b = b.payload || b;
        }
        // 2 = all editors closed with changes, 6 = force-save while open.
        if ((b.status === 2 || b.status === 6) && b.url) {
            try {
                const local = new URL(b.url); // fetch from the Document Server directly, not through the browser's address
                const buf = await fetchBuffer(o.url + local.pathname.replace(/^\/office/, '') + local.search);
                const editor = Number(b.users?.[0]) || null;
                const f = addVersion(doc.thread, saveUpload(doc.name, buf, { owner: doc.owner_id }), `editor:${editor ?? ''}`);
                if (b.status === 2)
                    addNote(doc.thread, `✏️ ${(editor && getAccount(editor)?.name) || 'Someone'} edited ${doc.name} (v${f.version}).`, [f]);
                broadcast('docs_changed', { thread: doc.thread });
            }
            catch (e) {
                console.error('office save:', e.message);
                return json(res, 200, { error: 1 });
            }
        }
        json(res, 200, { error: 0 });
    });
}
