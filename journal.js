// Generated from src/journal.ts by npm run build. Edit the TypeScript source.
// Change journal and plan-first approvals, all local (no Claude):
// before a bot edits a file, keep a copy so the change can be undone; a plan you approve runs its commands without asking.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { db, q, getSetting, setSetting, DATA_DIR, Capped } from './db.js';
import { addMessage } from './runner.js';
import { broadcast } from './events.js';
import { featureOn } from './features.js';
db.exec(`
CREATE TABLE IF NOT EXISTS journal (id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id INTEGER, run_id INTEGER, thread TEXT, tool TEXT, path TEXT NOT NULL,
  existed INTEGER, size INTEGER, at INTEGER DEFAULT (unixepoch()), restored_at INTEGER);
`);
const JDIR = path.join(DATA_DIR, 'journal');
fs.mkdirSync(JDIR, { recursive: true, mode: 0o700 });
// ---------- change journal ----------
// Before a bot's Edit/Write/MultiEdit/NotebookEdit runs, keep a copy of the file so it can be undone.
// (Edits a bot makes over ssh or with shell commands aren't seen here.)
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const MAX_SNAP = 2 * 1024 * 1024;
export function journalBefore(run, tool, input) {
    try {
        if (!EDIT_TOOLS.has(tool) || !featureOn('infra'))
            return;
        const file = input?.file_path || input?.notebook_path;
        if (!file || !path.isAbsolute(file))
            return;
        let existed = 0, size = 0, buf = null;
        // Never through a symlink (the file or a folder above it): a bot could point one at a server file, so the snapshot
        // would copy it, and undo would write it into the bot's folder or over the target.
        if (!sameRealDir(file))
            return;
        try {
            const st = fs.lstatSync(file);
            if (!st.isFile())
                return;
            size = st.size;
            if (size > MAX_SNAP)
                return;
            buf = readNoFollow(file);
            existed = 1;
        }
        catch { }
        const r = q('INSERT INTO journal (bot_id, run_id, thread, tool, path, existed, size) VALUES (?,?,?,?,?,?,?)').run(run.bot_id, run.id, run.thread, tool, file, existed, size);
        const id = Number(r.lastInsertRowid);
        if (buf)
            fs.writeFileSync(path.join(JDIR, String(id)), buf, { mode: 0o600 });
        broadcast('extras', { what: 'journal' });
    }
    catch (e) {
        console.error('journal', e.message);
    }
}
const NOFOLLOW = fs.constants.O_NOFOLLOW || 0;
const readNoFollow = (f) => { const fd = fs.openSync(f, fs.constants.O_RDONLY | NOFOLLOW); try {
    return fs.readFileSync(fd);
}
finally {
    fs.closeSync(fd);
} };
// The folder holding f, with no symlink anywhere in its path.
const sameRealDir = (f) => { try {
    const d = path.dirname(path.resolve(f));
    return fs.realpathSync(d) === d;
}
catch {
    return false;
} };
// Put a journaled file back (or remove one the bot created). Throws if it can't.
export function undoJournal(j, note = true) {
    const snap = path.join(JDIR, String(j.id));
    // The bot may have swapped the file or a folder above it for a symlink since: then undo would write or delete elsewhere.
    if (!sameRealDir(j.path))
        throw new Error(`${j.path} is no longer in the same place (a folder was moved or linked), so it wasn’t touched`);
    let cur = null;
    try {
        cur = fs.lstatSync(j.path);
    }
    catch { }
    if (cur && !cur.isFile())
        throw new Error(`${j.path} isn’t a plain file any more (it may be a link), so it wasn’t touched`);
    if (j.existed) {
        if (!fs.existsSync(snap))
            throw new Error('No saved copy');
        const fd = fs.openSync(j.path, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | NOFOLLOW, 0o644);
        try {
            fs.writeFileSync(fd, fs.readFileSync(snap));
        }
        finally {
            fs.closeSync(fd);
        }
    }
    else if (cur)
        fs.unlinkSync(j.path); // the bot created it: undo removes it (unlink never follows a link)
    q('UPDATE journal SET restored_at=unixepoch() WHERE id=?').run(j.id);
    if (note && j.thread)
        addMessage(j.thread, 'system', 'note', `↶ You undid a change to ${j.path} (${j.existed ? 'restored the earlier copy' : 'removed the file the bot created'}).`);
}
function pruneJournal() {
    for (const r of q('SELECT id FROM journal WHERE at < unixepoch() - 30*86400 OR id <= (SELECT MAX(id) FROM journal) - 3000').all()) {
        try {
            fs.unlinkSync(path.join(JDIR, String(r.id)));
        }
        catch { }
        q('DELETE FROM journal WHERE id=?').run(r.id);
    }
}
function diffOf(id, file) {
    return new Promise((ok) => {
        const snap = path.join(JDIR, String(id)), a = fs.existsSync(snap) ? snap : '/dev/null', b = fs.existsSync(file) ? file : '/dev/null';
        execFile('diff', ['-u', '--label', 'before', '--label', 'now', a, b], { maxBuffer: 4e6 }, (e, out) => ok(String(out || '').slice(0, 200000)));
    });
}
// ---------- plan first ----------
// You approve a bot's plan once; the commands written in it then run without asking again in that chat for an hour.
const plans = new Capped(300); // thread -> { cmds: Set, until }
const norm = (c) => String(c || '').replace(/\s+/g, ' ').trim();
export function planCommands(text) {
    const out = [];
    const re = /```(?:sh|bash|shell|console|zsh)?\n([\s\S]*?)```/g;
    let m;
    while ((m = re.exec(text)))
        for (const line of m[1].split('\n')) {
            const l = line.replace(/^\s*\$\s+/, '').trim();
            if (l && !l.startsWith('#'))
                out.push(norm(l));
        }
    return out;
}
export function planAllows(thread, tool, input) {
    const p = plans.get(thread);
    if (!p || p.until < Date.now() || tool !== 'Bash')
        return false;
    return p.cmds.has(norm(input?.command));
}
// ---------- routes ----------
export function registerJournal(route, { json, body, postToThread }) {
    route('GET', '/api/extras/journal', (req, res, _p, url) => {
        const bot = url.searchParams.get('bot');
        json(res, 200, { items: (bot ? q('SELECT * FROM journal WHERE bot_id=? ORDER BY id DESC LIMIT 200').all(Number(bot)) : q('SELECT * FROM journal ORDER BY id DESC LIMIT 200').all())
                .map((j) => ({ ...j, snap: fs.existsSync(path.join(JDIR, String(j.id))) })) });
    });
    route('GET', '/api/extras/journal/:id/diff', async (req, res, p) => {
        const j = q('SELECT * FROM journal WHERE id=?').get(Number(p.id));
        if (!j)
            return json(res, 404, { error: 'not found' });
        json(res, 200, { diff: await diffOf(j.id, j.path), exists: fs.existsSync(j.path) });
    });
    route('POST', '/api/extras/journal/:id/undo', async (req, res, p) => {
        const j = q('SELECT * FROM journal WHERE id=?').get(Number(p.id));
        if (!j)
            return json(res, 404, { error: 'not found' });
        try {
            undoJournal(j);
            broadcast('extras', { what: 'journal' });
            json(res, 200, { ok: true });
        }
        catch (e) {
            json(res, 500, { error: `Couldn’t undo: ${e.code === 'EACCES' ? 'Nimbus isn’t allowed to write that file' : e.message}` });
        }
    });
    route('POST', '/api/extras/plan-approve', async (req, res) => {
        const b = await body(req), m = q('SELECT * FROM messages WHERE id=?').get(Number(b.msgId));
        if (!m || m.thread !== b.thread)
            return json(res, 404, { error: 'Plan not found' });
        const cmds = planCommands(m.body);
        plans.set(m.thread, { cmds: new Set(cmds), until: Date.now() + 3600e3 });
        try {
            postToThread(m.thread, `Plan approved. Carry it out exactly as written${cmds.length ? `; the ${cmds.length} command${cmds.length === 1 ? '' : 's'} in it won’t ask again for the next hour` : ''}. Stop and tell me if anything differs from the plan.`);
        }
        catch (e) {
            return json(res, e.status || 500, { error: e.message });
        }
        json(res, 200, { ok: true, commands: cmds.length });
    });
    const MODELS = ['', 'haiku', 'sonnet', 'opus'];
    route('GET', '/api/extras/routing', (req, res) => json(res, 200, { auto: getSetting('route_auto') || '', short: getSetting('route_short') || '' }));
    route('PUT', '/api/extras/routing', async (req, res) => {
        const b = await body(req);
        if (!MODELS.includes(b.auto ?? '') || !MODELS.includes(b.short ?? ''))
            return json(res, 400, { error: 'Unknown model' });
        setSetting('route_auto', b.auto || '');
        setSetting('route_short', b.short || '');
        json(res, 200, { ok: true });
    });
    // Phone widget: one small summary.
}
export function startJournal() {
    setInterval(pruneJournal, 10 * 60000).unref();
}
