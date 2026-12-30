// Generated from src/drive.ts by npm run build. Edit the TypeScript source.
// The file manager: every file in Nimbus in one place, like a cloud drive. Folders, recent, starred, trash,
// search, rename, move, copy, big streamed uploads, folder/multi-file zip downloads and PDF thumbnails.
// Files are the same docs as in files.js (versions and all). A file uploaded here lives in the thread
// "drive:<folder>" (0 = My files), so a same-name upload in a folder is a new version, as in a chat.
// A chat's files stay in their chat (the bot still sees them); filing one in a folder only sets folder_id.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFile } from 'node:child_process';
import { db, q } from './db.js';
import { featureOn } from './features.js';
import { queueTags, tagQueueSize } from './imagetags.js';
import { UPLOADS, safeName, uploadPath, readUpload, addVersion, deleteUploads, typeFor, docView, authorName } from './files.js';
import { renamed } from './assetdir.js';
import { threadBot, threadRow } from './threads.js';
export const MAX_DRIVE_FILE = 4 * 1024 ** 3; // 4 GB, the zip limit without zip64
const TRASH_DAYS = 30;
db.exec(`CREATE TABLE IF NOT EXISTS drive_folders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, parent_id INTEGER, starred INTEGER DEFAULT 0, trashed_at INTEGER,
  created_at INTEGER DEFAULT (unixepoch()), updated_at INTEGER DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS drive_folders_parent ON drive_folders(parent_id);`);
const driveThread = (folder) => 'drive:' + (Number(folder) || 0);
const isDrive = (thread) => /^drive:\d+$/.test(String(thread));
// Where a file came from, for the Location column: a chat's name, or nothing for files uploaded here.
const chatNames = new Map();
function chatName(key) {
    if (isDrive(key))
        return null;
    if (chatNames.has(key))
        return chatNames.get(key);
    let n = key;
    const bid = threadBot(key), b = bid && q('SELECT name FROM bots WHERE id=?').get(bid);
    const t = threadRow(key), room = /^room:(\d+)$/.exec(key);
    if (room)
        n = q('SELECT name FROM rooms WHERE id=?').get(Number(room[1]))?.name || 'Group chat';
    else if (b)
        n = t && t.title ? `${b.name} · ${t.title}` : b.name;
    chatNames.set(key, n);
    setTimeout(() => chatNames.delete(key), 60_000);
    return n;
}
const FILE_SQL = `SELECT d.id, d.thread, d.name, d.folder_id, d.starred, d.trashed_at, d.size, d.mime, d.latest, d.created_at, d.updated_at, d.opened_at,
  (SELECT COUNT(*) FROM file_versions v WHERE v.doc_id=d.id) AS versions, (SELECT author FROM file_versions v WHERE v.upload_id=d.latest) AS author
  FROM file_docs d`;
const fileItem = (d) => ({
    type: 'file', id: d.id, name: d.name, size: d.size || 0, mime: d.mime || typeFor(d.name), upload: d.latest, folder: d.folder_id ?? null,
    starred: !!d.starred, trashed: d.trashed_at || null, created: d.created_at, updated: d.updated_at, opened: d.opened_at || null,
    versions: d.versions, by: authorName(d.author || ''), chat: isDrive(d.thread) ? null : { key: d.thread, name: chatName(d.thread) }
});
const folderItem = (f) => ({ type: 'folder', id: f.id, name: f.name, folder: f.parent_id ?? null, starred: !!f.starred, trashed: f.trashed_at || null, created: f.created_at, updated: f.updated_at,
    count: q('SELECT (SELECT COUNT(*) FROM drive_folders WHERE parent_id=? AND trashed_at IS NULL) + (SELECT COUNT(*) FROM file_docs WHERE folder_id=? AND trashed_at IS NULL) AS n').get(f.id, f.id).n });
const getFolder = (id) => (id == null ? null : q('SELECT * FROM drive_folders WHERE id=?').get(Number(id)));
const getFile = (id) => q('SELECT * FROM file_docs WHERE id=?').get(Number(id));
function crumbs(folderId) {
    const out = [];
    let f = getFolder(folderId);
    while (f && out.length < 50) {
        out.unshift({ id: f.id, name: f.name });
        f = getFolder(f.parent_id);
    }
    return out;
}
// Every folder under this one (itself included).
function subtree(id) {
    const ids = [Number(id)];
    for (let i = 0; i < ids.length && ids.length < 10000; i++)
        for (const c of q('SELECT id FROM drive_folders WHERE parent_id=?').all(ids[i]))
            ids.push(c.id);
    return ids;
}
// "report.pdf" taken here → "report (2).pdf".
function freeName(name, taken) {
    if (!taken(name))
        return name;
    const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
    for (let i = 2; i < 1000; i++) {
        const n = `${base} (${i})${ext}`;
        if (!taken(n))
            return n;
    }
    return `${base} ${crypto.randomBytes(3).toString('hex')}${ext}`;
}
const fileTaken = (thread, skip = 0) => (n) => !!q('SELECT 1 FROM file_docs WHERE thread=? AND name=? AND id<>?').get(thread, n, skip);
const folderTaken = (parent, skip = 0) => (n) => !!q('SELECT 1 FROM drive_folders WHERE parent_id IS ? AND name=? AND id<>? AND trashed_at IS NULL').get(parent ?? null, n, skip);
const cleanFolderName = (n) => String(n || '').replace(/[\/\\\0]/g, '_').trim().slice(0, 120);
// Renames a file and every version of it on disk (downloads use the version's own name).
function renameFile(d, name) {
    for (const v of q('SELECT upload_id FROM file_versions WHERE doc_id=?').all(d.id)) {
        const f = readUpload(v.upload_id);
        if (!f || f.name === name)
            continue;
        try {
            if (f.at)
                f.at = renamed(f.at, name);
            else
                fs.renameSync(uploadPath(f), path.join(UPLOADS, f.id, name));
            f.name = name;
            f.type = typeFor(name);
            fs.writeFileSync(path.join(UPLOADS, f.id, 'meta.json'), JSON.stringify(f));
        }
        catch (e) {
            console.error('rename file', f.id, e.message);
        }
    }
    q('UPDATE file_docs SET name=?, mime=?, updated_at=unixepoch() WHERE id=?').run(name, typeFor(name), d.id);
}
// Moves a file into a folder. Files uploaded here move with their thread; chat files stay in their chat.
function moveFile(d, to) {
    if (isDrive(d.thread)) {
        const t = driveThread(to), name = freeName(d.name, fileTaken(t, d.id));
        if (name !== d.name)
            renameFile(d, name);
        q('UPDATE file_docs SET thread=?, folder_id=? WHERE id=?').run(t, to, d.id);
    }
    else
        q('UPDATE file_docs SET folder_id=? WHERE id=?').run(to, d.id);
}
function trash(files, folders) {
    const now = Math.floor(Date.now() / 1000);
    for (const id of files)
        q('UPDATE file_docs SET trashed_at=? WHERE id=? AND trashed_at IS NULL').run(now, id);
    for (const id of folders)
        for (const f of subtree(id)) {
            q('UPDATE drive_folders SET trashed_at=? WHERE id=? AND trashed_at IS NULL').run(now, f);
            q('UPDATE file_docs SET trashed_at=? WHERE folder_id=? AND trashed_at IS NULL').run(now, f);
        }
}
// Restoring a folder brings back what was trashed with it; something whose folder is gone goes to My files.
function restore(files, folders) {
    for (const id of folders) {
        const top = getFolder(id);
        if (!top?.trashed_at)
            continue;
        const parent = getFolder(top.parent_id);
        const to = parent && !parent.trashed_at ? top.parent_id : null;
        q('UPDATE drive_folders SET parent_id=?, name=? WHERE id=?').run(to, freeName(top.name, folderTaken(to, top.id)), top.id);
        for (const f of subtree(id)) {
            const row = getFolder(f);
            if (row.trashed_at !== top.trashed_at)
                continue;
            q('UPDATE drive_folders SET trashed_at=NULL WHERE id=?').run(f);
            q('UPDATE file_docs SET trashed_at=NULL WHERE folder_id=? AND trashed_at=?').run(f, top.trashed_at);
        }
    }
    for (const id of files) {
        const d = getFile(id);
        if (!d?.trashed_at)
            continue;
        const fo = getFolder(d.folder_id);
        if (d.folder_id != null && (!fo || fo.trashed_at))
            moveFile(d, null);
        q('UPDATE file_docs SET trashed_at=NULL WHERE id=?').run(id);
    }
}
// Deletes for good: every version of every file, and the folders.
function destroy(files, folders) {
    const docs = new Set(files.map(Number)), dirs = [];
    for (const id of folders)
        for (const f of subtree(id)) {
            dirs.push(f);
            for (const d of q('SELECT id FROM file_docs WHERE folder_id=?').all(f))
                docs.add(d.id);
        }
    const ups = [...docs].flatMap((id) => q('SELECT upload_id FROM file_versions WHERE doc_id=?').all(id).map((v) => v.upload_id));
    deleteUploads(ups, threadBot);
    for (const id of docs)
        q('DELETE FROM file_docs WHERE id=? AND NOT EXISTS (SELECT 1 FROM file_versions WHERE doc_id=?)').run(id, id);
    for (const id of dirs)
        q('DELETE FROM drive_folders WHERE id=?').run(id);
}
function emptyOldTrash() {
    if (!featureOn('files'))
        return; // nothing is deleted while you can't see it
    const cut = Math.floor(Date.now() / 1000) - TRASH_DAYS * 86400;
    const files = q('SELECT id FROM file_docs WHERE trashed_at < ?').all(cut).map((r) => r.id);
    const folders = q('SELECT id FROM drive_folders WHERE trashed_at < ?').all(cut).map((r) => r.id);
    if (files.length || folders.length)
        try {
            destroy(files, folders);
        }
        catch (e) {
            console.error('empty trash', e.message);
        }
}
setTimeout(emptyOldTrash, 60_000).unref?.();
setInterval(emptyOldTrash, 6 * 3600_000).unref?.();
// ---------- zip (stored, streamed: no temp file, starts at once) ----------
function dosTime(sec) {
    const d = new Date(sec * 1000);
    return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}
async function streamZip(res, entries) {
    const central = [];
    let off = 0;
    const write = (b) => new Promise((ok) => (res.write(b) ? ok() : res.once('drain', ok)));
    for (const e of entries) {
        const name = Buffer.from(e.path, 'utf8'), { time, date } = dosTime(e.at || Date.now() / 1000);
        const h = Buffer.alloc(30);
        h.writeUInt32LE(0x04034b50, 0);
        h.writeUInt16LE(20, 4);
        h.writeUInt16LE(0x0808, 6);
        h.writeUInt16LE(0, 8);
        h.writeUInt16LE(time, 10);
        h.writeUInt16LE(date, 12);
        h.writeUInt16LE(name.length, 26);
        await write(Buffer.concat([h, name]));
        let crc = 0, size = 0;
        if (e.file)
            for await (const chunk of fs.createReadStream(e.file)) {
                crc = zlib.crc32(chunk, crc);
                size += chunk.length;
                await write(chunk);
            }
        const dd = Buffer.alloc(16);
        dd.writeUInt32LE(0x08074b50, 0);
        dd.writeUInt32LE(crc >>> 0, 4);
        dd.writeUInt32LE(size, 8);
        dd.writeUInt32LE(size, 12);
        await write(dd);
        const c = Buffer.alloc(46);
        c.writeUInt32LE(0x02014b50, 0);
        c.writeUInt16LE(20, 4);
        c.writeUInt16LE(20, 6);
        c.writeUInt16LE(0x0808, 8);
        c.writeUInt16LE(time, 12);
        c.writeUInt16LE(date, 14);
        c.writeUInt32LE(crc >>> 0, 16);
        c.writeUInt32LE(size, 20);
        c.writeUInt32LE(size, 24);
        c.writeUInt16LE(name.length, 28);
        c.writeUInt32LE(e.file ? 0 : 0x10, 38);
        c.writeUInt32LE(off, 42);
        central.push(Buffer.concat([c, name]));
        off += 30 + name.length + size + 16;
    }
    const cd = Buffer.concat(central), end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(cd.length, 12);
    end.writeUInt32LE(off, 16);
    await write(cd);
    res.end(end);
}
function zipEntries(files, folders) {
    const out = [], used = new Set();
    const add = (p, file, at) => { let n = p, i = 2; while (used.has(n)) {
        const ext = path.extname(p);
        n = `${p.slice(0, p.length - ext.length)} (${i++})${ext}`;
    } used.add(n); out.push({ path: n, file, at }); };
    const addFile = (d, dir) => { const f = readUpload(d.latest); if (f && !f.missing && (!f.at || fs.existsSync(uploadPath(f))))
        add(dir + d.name, uploadPath(f), d.updated_at); };
    const walk = (id, dir) => {
        const fo = getFolder(id);
        if (!fo || out.length > 20000)
            return;
        const here = `${dir}${fo.name}/`;
        add(here, null, fo.updated_at);
        for (const d of q('SELECT * FROM file_docs WHERE folder_id=? AND trashed_at IS NULL').all(id))
            addFile(d, here);
        for (const c of q('SELECT id FROM drive_folders WHERE parent_id=? AND trashed_at IS NULL').all(id))
            walk(c.id, here);
    };
    for (const id of folders)
        walk(id, '');
    for (const id of files) {
        const d = getFile(id);
        if (d)
            addFile(d, '');
    }
    return out;
}
// ---------- thumbnails: first page of a PDF (or of an Office file's cached preview), made once ----------
let thumbQueue = Promise.resolve();
function thumb(f) {
    const out = path.join(UPLOADS, f.id, 'thumb.png');
    if (fs.existsSync(out))
        return Promise.resolve(out);
    const pdf = f.type === 'application/pdf' ? uploadPath(f) : path.join(UPLOADS, f.id, 'preview.pdf');
    if (!fs.existsSync(pdf))
        return Promise.resolve(null);
    const job = thumbQueue.then(() => new Promise((ok) => {
        execFile('pdftoppm', ['-png', '-f', '1', '-l', '1', '-scale-to', '480', '-singlefile', pdf, out.slice(0, -4)], { timeout: 20_000 }, () => ok(fs.existsSync(out) ? out : null));
    }));
    thumbQueue = job.catch(() => { });
    return job;
}
export function registerDrive(route, { json, body, broadcast }) {
    const changed = () => broadcast('docs_changed', { drive: true });
    const ids = (a) => (Array.isArray(a) ? a : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 5000);
    // One list for every view. view: files (a folder), recent, starred, trash, chats (one chat or the list of chats).
    route('GET', '/api/drive/list', (req, res, p, url) => {
        const v = url.searchParams.get('view') || 'files', s = url.searchParams.get('q')?.trim(), sp = url.searchParams;
        const folder = sp.get('folder') ? Number(sp.get('folder')) : null;
        let folders = [], files = [], chats = null;
        if (s) {
            const like = '%' + s.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
            folders = q("SELECT * FROM drive_folders WHERE trashed_at IS NULL AND name LIKE ? ESCAPE '\\' ORDER BY updated_at DESC LIMIT 200").all(like);
            files = q(`${FILE_SQL} WHERE d.trashed_at IS NULL AND d.name LIKE ? ESCAPE '\\' ORDER BY d.updated_at DESC LIMIT 1000`).all(like);
        }
        else if (v === 'recent') {
            files = q(`${FILE_SQL} WHERE d.trashed_at IS NULL ORDER BY MAX(d.updated_at, IFNULL(d.opened_at, 0)) DESC LIMIT 200`).all();
        }
        else if (v === 'starred') {
            folders = q('SELECT * FROM drive_folders WHERE starred=1 AND trashed_at IS NULL ORDER BY name').all();
            files = q(`${FILE_SQL} WHERE d.starred=1 AND d.trashed_at IS NULL ORDER BY d.updated_at DESC`).all();
        }
        else if (v === 'trash') {
            // Only what was trashed itself, not everything inside a trashed folder.
            folders = q('SELECT f.* FROM drive_folders f LEFT JOIN drive_folders p ON p.id=f.parent_id WHERE f.trashed_at IS NOT NULL AND (p.id IS NULL OR p.trashed_at IS NULL OR p.trashed_at<>f.trashed_at) ORDER BY f.trashed_at DESC').all();
            files = q(`${FILE_SQL} LEFT JOIN drive_folders p ON p.id=d.folder_id WHERE d.trashed_at IS NOT NULL AND (p.id IS NULL OR p.trashed_at IS NULL OR p.trashed_at<>d.trashed_at) ORDER BY d.trashed_at DESC`).all();
        }
        else if (v === 'chats') {
            const chat = sp.get('chat');
            if (chat)
                files = q(`${FILE_SQL} WHERE d.thread=? AND d.trashed_at IS NULL ORDER BY d.updated_at DESC`).all(chat);
            else
                chats = q("SELECT thread, COUNT(*) AS n, MAX(updated_at) AS at, SUM(size) AS size FROM file_docs WHERE trashed_at IS NULL AND thread NOT LIKE 'drive:%' GROUP BY thread ORDER BY at DESC").all()
                    .map((c) => ({ key: c.thread, name: chatName(c.thread), count: c.n, updated: c.at, size: c.size || 0 }));
        }
        else {
            if (folder != null && !getFolder(folder))
                return json(res, 404, { error: 'That folder doesn’t exist any more' });
            folders = q('SELECT * FROM drive_folders WHERE parent_id IS ? AND trashed_at IS NULL ORDER BY name COLLATE NOCASE').all(folder);
            files = q(`${FILE_SQL} WHERE d.trashed_at IS NULL AND ${folder == null ? "d.thread='drive:0' AND d.folder_id IS NULL" : 'd.folder_id=?'} ORDER BY d.name COLLATE NOCASE`).all(...(folder == null ? [] : [folder]));
        }
        json(res, 200, { folders: folders.map(folderItem), files: files.map(fileItem), chats, path: v === 'files' && !s ? crumbs(folder) : [] });
    });
    route('GET', '/api/drive/folders', (req, res) => json(res, 200, q('SELECT id, name, parent_id AS parent FROM drive_folders WHERE trashed_at IS NULL ORDER BY name COLLATE NOCASE').all()));
    route('GET', '/api/drive/file/:id', (req, res, p) => { const d = getFile(p.id); if (!d)
        return json(res, 404, { error: 'No such file' }); json(res, 200, { ...fileItem(q(`${FILE_SQL} WHERE d.id=?`).get(d.id)), path: crumbs(d.folder_id), history: docView(d).versions }); });
    route('GET', '/api/drive/usage', (req, res) => {
        const u = q('SELECT COALESCE(SUM(size),0) AS latest, COUNT(*) AS files FROM file_docs WHERE trashed_at IS NULL').get();
        const t = q('SELECT COALESCE(SUM(size),0) AS n FROM file_docs WHERE trashed_at IS NOT NULL').get().n;
        let free = null, total = null;
        try {
            const s = fs.statfsSync(UPLOADS);
            free = s.bavail * s.bsize;
            total = s.blocks * s.bsize;
        }
        catch { }
        json(res, 200, { used: u.latest, files: u.files, trash: t, free, total });
    });
    route('POST', '/api/drive/folders', async (req, res) => {
        const b = await body(req), parent = b.parent == null ? null : Number(b.parent);
        if (parent != null && !getFolder(parent))
            return json(res, 404, { error: 'That folder doesn’t exist any more' });
        const name = cleanFolderName(b.name);
        if (!name)
            return json(res, 400, { error: 'Give the folder a name' });
        const r = q('INSERT INTO drive_folders (name, parent_id) VALUES (?,?)').run(freeName(name, folderTaken(parent)), parent);
        changed();
        json(res, 200, folderItem(getFolder(Number(r.lastInsertRowid))));
    });
    route('POST', '/api/drive/opened', async (req, res) => { const { id } = await body(req); q('UPDATE file_docs SET opened_at=unixepoch() WHERE id=?').run(Number(id)); json(res, 200, { ok: true }); });
    // Changes to a selection: rename, move, copy, star, trash, restore, delete (for good), empty-trash.
    route('POST', '/api/drive/items', async (req, res) => {
        const b = await body(req), files = ids(b.files), folders = ids(b.folders);
        let result = { ok: true };
        db.exec('BEGIN');
        try {
            switch (b.op) {
                case 'rename': {
                    if (files.length + folders.length !== 1)
                        throw Object.assign(new Error('Rename one item at a time'), { status: 400 });
                    if (files[0]) {
                        const d = getFile(files[0]);
                        if (!d)
                            throw Object.assign(new Error('No such file'), { status: 404 });
                        const name = safeName(String(b.name || '').trim());
                        if (!String(b.name || '').trim())
                            throw Object.assign(new Error('Give it a name'), { status: 400 });
                        if (fileTaken(d.thread, d.id)(name))
                            throw Object.assign(new Error(`There’s already a file named “${name}” there`), { status: 409 });
                        renameFile(d, name);
                    }
                    else {
                        const f = getFolder(folders[0]), name = cleanFolderName(b.name);
                        if (!f || !name)
                            throw Object.assign(new Error('Give it a name'), { status: 400 });
                        if (folderTaken(f.parent_id, f.id)(name))
                            throw Object.assign(new Error(`There’s already a folder named “${name}” there`), { status: 409 });
                        q('UPDATE drive_folders SET name=?, updated_at=unixepoch() WHERE id=?').run(name, f.id);
                    }
                    break;
                }
                case 'move': {
                    const to = b.to == null ? null : Number(b.to);
                    if (to != null && !getFolder(to))
                        throw Object.assign(new Error('That folder doesn’t exist any more'), { status: 404 });
                    for (const id of folders) {
                        if (to != null && subtree(id).includes(to))
                            throw Object.assign(new Error('A folder can’t go inside itself'), { status: 400 });
                        const f = getFolder(id);
                        if (!f)
                            continue;
                        q('UPDATE drive_folders SET parent_id=?, name=?, updated_at=unixepoch() WHERE id=?').run(to, freeName(f.name, folderTaken(to, f.id)), id);
                    }
                    for (const id of files) {
                        const d = getFile(id);
                        if (d)
                            moveFile(d, to);
                    }
                    break;
                }
                case 'copy': {
                    const made = [];
                    for (const id of files) {
                        const d = getFile(id), f = d && readUpload(d.latest);
                        if (!f)
                            continue;
                        const to = d.folder_id ?? null, t = driveThread(to);
                        const name = freeName(`Copy of ${d.name}`, fileTaken(t));
                        const nf = { id: crypto.randomBytes(12).toString('hex'), name, type: f.type, size: f.size, owner: f.owner };
                        fs.mkdirSync(path.join(UPLOADS, nf.id), { recursive: true });
                        fs.copyFileSync(uploadPath(f), path.join(UPLOADS, nf.id, name));
                        fs.writeFileSync(path.join(UPLOADS, nf.id, 'meta.json'), JSON.stringify(nf));
                        const v = addVersion(t, nf, 'user:0');
                        q('UPDATE file_docs SET folder_id=? WHERE id=?').run(to, v.doc);
                        made.push(v.doc);
                    }
                    result = { ok: true, files: made };
                    break;
                }
                case 'star':
                case 'unstar': {
                    const on = b.op === 'star' ? 1 : 0;
                    for (const id of files)
                        q('UPDATE file_docs SET starred=? WHERE id=?').run(on, id);
                    for (const id of folders)
                        q('UPDATE drive_folders SET starred=? WHERE id=?').run(on, id);
                    break;
                }
                case 'trash':
                    trash(files, folders);
                    break;
                case 'restore':
                    restore(files, folders);
                    break;
                case 'delete': {
                    // Only from the trash, so nothing is lost by one click.
                    const f = files.filter((id) => getFile(id)?.trashed_at), fo = folders.filter((id) => getFolder(id)?.trashed_at);
                    db.exec('COMMIT');
                    destroy(f, fo);
                    db.exec('BEGIN');
                    break;
                }
                case 'empty-trash': {
                    const f = q('SELECT id FROM file_docs WHERE trashed_at IS NOT NULL').all().map((r) => r.id);
                    const fo = q('SELECT id FROM drive_folders WHERE trashed_at IS NOT NULL').all().map((r) => r.id);
                    db.exec('COMMIT');
                    destroy(f, fo);
                    db.exec('BEGIN');
                    break;
                }
                default: throw Object.assign(new Error('Unknown change'), { status: 400 });
            }
            db.exec('COMMIT');
        }
        catch (e) {
            try {
                db.exec('ROLLBACK');
            }
            catch { }
            return json(res, e.status || 500, { error: e.message });
        }
        changed();
        json(res, 200, result);
    });
    // Upload: the raw file as the body (no base64, no size blow-up), streamed to disk. Same name in the folder = new version.
    route('POST', '/api/drive/upload', (req, res, p, url) => {
        const name = safeName(url.searchParams.get('name')), folderQ = url.searchParams.get('folder');
        const folder = folderQ ? Number(folderQ) : null;
        if (folder != null && !getFolder(folder))
            return json(res, 404, { error: 'That folder doesn’t exist any more' });
        const len = Number(req.headers['content-length'] || 0);
        if (len > MAX_DRIVE_FILE)
            return json(res, 413, { error: 'Files can be up to 4 GB' });
        const f = { id: crypto.randomBytes(12).toString('hex'), name, type: typeFor(name), size: 0 };
        const dir = path.join(UPLOADS, f.id);
        fs.mkdirSync(dir, { recursive: true });
        const out = fs.createWriteStream(path.join(dir, name));
        let failed = false;
        const fail = (code, msg) => { if (failed)
            return; failed = true; out.destroy(); fs.rm(dir, { recursive: true, force: true }, () => { }); if (!res.headersSent)
            json(res, code, { error: msg }); };
        req.on('data', (c) => { f.size += c.length; if (f.size > MAX_DRIVE_FILE) {
            fail(413, 'Files can be up to 4 GB');
            req.destroy();
        } });
        req.on('aborted', () => fail(400, 'Upload stopped'));
        req.on('error', () => fail(400, 'Upload stopped'));
        out.on('error', (e) => fail(507, 'code' in e && e.code === 'ENOSPC' ? 'The server is out of space' : 'Couldn’t save the file'));
        req.pipe(out);
        out.on('finish', () => {
            if (failed)
                return;
            if (!f.size && len)
                return fail(400, 'Upload stopped');
            fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(f));
            const v = addVersion(driveThread(folder), f, 'user:0');
            q('UPDATE file_docs SET folder_id=? WHERE id=?').run(folder, v.doc);
            changed();
            json(res, 200, fileItem(q(`${FILE_SQL} WHERE d.id=?`).get(v.doc)));
        });
    });
    // Download several files and folders as one zip, built while it downloads.
    route('GET', '/api/drive/zip', async (req, res, p, url) => {
        const list = (k) => ids(String(url.searchParams.get(k) || '').split(',').filter(Boolean));
        const entries = zipEntries(list('files'), list('folders'));
        if (!entries.length)
            return json(res, 404, { error: 'Nothing to download' });
        const total = entries.reduce((s, e) => s + (e.file ? fs.statSync(e.file).size : 0), 0);
        if (total >= 4 * 1024 ** 3 || entries.length > 65000)
            return json(res, 413, { error: 'That’s too much for one zip (4 GB). Download fewer at a time.' });
        const name = safeName(url.searchParams.get('name') || 'Nimbus files').replace(/\.zip$/i, '') + '.zip';
        res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' });
        try {
            await streamZip(res, entries);
        }
        catch (e) {
            console.error('zip', e.message);
            res.destroy();
        }
    });
    // Images (the gallery page): the pictures in your chats, newest first: the ones you sent and the ones bots sent back.
    // The messages say which are which. Pictures that were never in a chat (assets, textures, My files) stay out, and every
    // picture counts, also when many have the same name. view: sent, made (from bots) or all. Filters: bot (id), q. Pages of 60.
    route('GET', '/api/drive/images', (req, res, p, url) => {
        const sp = url.searchParams, view = ['sent', 'made'].includes(sp.get('view') || '') ? sp.get('view') : 'all';
        const want = sp.get('bot') ? Number(sp.get('bot')) : null, s = (sp.get('q') || '').trim().toLowerCase();
        const offset = Math.max(0, Number(sp.get('offset')) || 0), limit = 60, seen = new Set();
        const gone = new Set(q('SELECT v.upload_id AS id FROM file_versions v JOIN file_docs d ON d.id=v.doc_id WHERE d.trashed_at IS NOT NULL').all().map((r) => r.id)), chats = new Map();
        const all = [];
        for (const r of q("SELECT id, thread, author, files, created_at FROM messages WHERE files<>'[]' AND kind='text' ORDER BY id").all()) {
            let files;
            try {
                files = JSON.parse(r.files);
            }
            catch {
                continue;
            }
            const bot = /^\d+$/.test(r.author) ? Number(r.author) : null;
            if (bot == null && !/^user\b/.test(r.author))
                continue;
            for (const f of Array.isArray(files) ? files : []) {
                if (!f?.id || seen.has(f.id) || gone.has(f.id) || !(/^image\//.test(f.type || '') || /\.(png|jpe?g|webp|gif)$/i.test(f.name || '')))
                    continue;
                seen.add(f.id);
                const m = readUpload(f.id);
                if (!m || m.missing)
                    continue; // seen: sent on again later, it still counts for whoever sent it first
                if (!chats.has(r.thread))
                    chats.set(r.thread, chatName(r.thread));
                all.push({ id: f.doc ?? null, upload: f.id, name: f.name, size: f.size || m.size || 0, thread: r.thread, chat: chats.get(r.thread),
                    from: bot == null ? 'you' : 'bot', bot, generated: !!m.generated, prompt: m.prompt || '', via: m.via || '', at: r.created_at,
                    tags: Array.isArray(m.tags) ? m.tags : [], caption: m.caption || '', tagged: !!m.tagged_at });
            }
        }
        all.reverse();
        const counts = { all: all.length, sent: all.filter((i) => i.from === 'you').length, made: all.filter((i) => i.from === 'bot').length };
        let items = view === 'all' ? all : all.filter((i) => (i.from === 'you') === (view === 'sent'));
        const bots = [...new Set(items.map((i) => i.bot).filter((b) => b != null))];
        if (want)
            items = items.filter((i) => i.bot === want);
        // Popular tags in this view (before the search narrows it), for the tag chips above the grid.
        const tally = new Map();
        for (const i of items)
            for (const t of i.tags)
                tally.set(t, (tally.get(t) || 0) + 1);
        const tags = [...tally].filter(([, n]) => n > 1 || items.length < 6).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 18).map(([t, n]) => ({ tag: t, n }));
        // Search: every word must match the name, description, caption, chat or a tag.
        if (s) {
            const words = s.split(/\s+/);
            items = items.filter((i) => { const hay = `${i.name} ${i.prompt} ${i.caption} ${i.chat || ''} ${i.tags.join(' ')}`.toLowerCase(); return words.every((w) => hay.includes(w)); });
        }
        // Images not tagged yet get tagged in the background (this page first), and the page refreshes as tags arrive.
        queueTags([...items.slice(offset, offset + limit), ...all.filter((i) => i.generated)].filter((i) => !i.tagged).map((i) => i.upload));
        json(res, 200, { items: items.slice(offset, offset + limit), total: items.length, offset, counts, bots, tags, tagging: tagQueueSize() });
    });
    route('GET', '/api/drive/thumb/:upload', async (req, res, p) => {
        const f = readUpload(p.upload);
        if (!f)
            return json(res, 404, { error: 'not found' });
        const t = await thumb(f).catch(() => null);
        if (!t) {
            res.writeHead(204, { 'cache-control': 'private, max-age=300' });
            return res.end();
        }
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' });
        fs.createReadStream(t).pipe(res);
    });
}
