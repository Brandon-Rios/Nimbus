// Generated from src/checks.ts by npm run build. Edit the TypeScript source.
// Checks: a command run against a specific set of files that either passes or fails.
//   request()  asks for checks and returns one id per command straight away
//   lookup()   says where one stands; settled() waits until it is finished
//   withdraw() says this caller no longer needs it
// Inside: one check at a time per folder, sharing a run that is still going, time limits, stopping whole process
// groups, hiding secrets, and keeping every outcome in the database so it survives a restart.
import path from 'node:path';
import { runCommand } from './command.js';
import { serial, snapshot, treeOf, withWorktree } from './revisions.js';
const KEEP = 60_000;
let D = null;
const q = (sql) => { if (!D)
    throw new Error('checks: database not set'); return D.prepare(sql); };
const jobs = new Set();
const listeners = new Map();
const waiters = new Map();
export function initChecks(db) {
    if (D === db)
        return;
    D = db;
    db.exec(`CREATE TABLE IF NOT EXISTS checks (id INTEGER PRIMARY KEY AUTOINCREMENT, cmd TEXT NOT NULL, folder TEXT NOT NULL, state TEXT NOT NULL,
    rev TEXT, moved INTEGER NOT NULL DEFAULT 0, code INTEGER, out TEXT NOT NULL DEFAULT '', secs INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL)`);
    q("UPDATE checks SET state='interrupted' WHERE state IN ('waiting','running')").run();
    // Outcomes stay for good; long output is only useful for a while.
    q('UPDATE checks SET out=substr(out, -2000) WHERE at < ? AND length(out) > 2000').run(Date.now() - 30 * 86_400_000);
}
const isOver = (s) => s !== 'waiting' && s !== 'running';
export function lookup(id) {
    const r = q('SELECT * FROM checks WHERE id=?').get(id);
    return r ? { id, cmd: String(r.cmd), state: r.state, rev: r.rev == null ? null : String(r.rev), moved: !!r.moved,
        code: r.code == null ? null : Number(r.code), out: String(r.out), secs: Number(r.secs), at: Number(r.at) } : null;
}
export function settled(id) {
    const r = lookup(id);
    if (!r)
        return Promise.reject(new Error('No such check'));
    if (isOver(r.state))
        return Promise.resolve(r);
    return new Promise((resolve) => waiters.set(id, [...(waiters.get(id) || []), resolve]));
}
// The command running on a folder's own files, if any: undo, restore and approval wait for it.
export function runningIn(folder) {
    const f = path.resolve(folder);
    return [...jobs].find((j) => j.folder === f && !j.copy && j.state === 'running')?.cmd ?? null;
}
export function request({ folder, commit, cmds, env, timeout = 10 * 60_000, onChange }) {
    const dir = path.resolve(folder);
    // Without an environment a command gets the basics only, never the server's own (it holds passwords and tokens).
    const full = { ...(env || { PATH: process.env.PATH, HOME: process.env.HOME, LANG: process.env.LANG || 'C.UTF-8' }), CI: '1', FORCE_COLOR: '0' };
    const mine = [];
    const ids = cmds.map((cmd) => {
        const id = Number(q("INSERT INTO checks (cmd, folder, state, at) VALUES (?, ?, 'waiting', ?)").run(cmd, dir, Date.now()).lastInsertRowid);
        if (onChange)
            listeners.set(id, onChange);
        const job = { folder: dir, copy: !!commit, cmd, env: full, same: JSON.stringify([cmd, timeout, full]), timeout, ids: new Set([id]), state: 'waiting', rev: null };
        if (commit) {
            jobs.add(job);
            mine.push(job);
        } // never shared: earlier commands may have changed that copy
        else
            queue(job);
        return id;
    });
    if (commit)
        void inCopy(dir, commit, mine);
    return ids;
}
function queue(job) {
    const alike = [...jobs].filter((j) => !j.copy && j.folder === job.folder && j.same === job.same);
    // One that hasn't started will see the files as they are now, or newer.
    const next = alike.find((j) => j.state === 'waiting');
    if (next)
        return join(job, next);
    const going = alike.find((j) => j.state === 'running' && j.ids.size); // without callers it is being stopped
    jobs.add(job);
    void serial(job.folder, async () => {
        if (!job.ids.size)
            return;
        job.rev = await snapshot(job.folder).then((s) => s.tree, () => null);
        await execute(job, job.folder, async () => !!job.rev && (await snapshot(job.folder).then((s) => s.tree, () => null)) !== job.rev);
    }).catch((e) => finish(job, 'failed', { out: String(e.message) })).finally(() => jobs.delete(job));
    // One already going counts only if it started on exactly these files.
    if (going?.rev)
        snapshot(job.folder).then((now) => {
            if (now.tree === going.rev && going.state === 'running' && going.ids.size && job.state === 'waiting')
                join(job, going);
        }, () => { });
}
function join(from, to) {
    for (const id of from.ids) {
        to.ids.add(id);
        if (to.state === 'running') {
            q("UPDATE checks SET state='running', rev=? WHERE id=?").run(to.rev, id);
            notify(id);
        }
    }
    from.ids.clear();
}
async function inCopy(folder, commit, list) {
    try {
        const rev = await treeOf(folder, commit);
        await withWorktree(folder, commit, async (dir) => {
            for (const job of list) {
                job.rev = rev;
                await execute(job, dir, async () => false);
            }
        }, { linkDeps: true });
    }
    catch (e) {
        for (const job of list)
            finish(job, 'failed', { out: e.message });
    }
    finally {
        for (const job of list)
            jobs.delete(job);
    }
}
async function execute(job, dir, moved) {
    if (!job.ids.size)
        return; // everyone withdrew before it started
    job.state = 'running';
    for (const id of job.ids) {
        q("UPDATE checks SET state='running', rev=? WHERE id=?").run(job.rev, id);
        notify(id);
    }
    job.command = runCommand(job.cmd, { cwd: dir, env: job.env, timeout: job.timeout });
    const r = await job.command.done;
    finish(job, r.code === 0 ? 'passed' : 'failed', { ...r, moved: job.ids.size > 0 && await moved() });
}
function finish(job, state, r) {
    if (job.state === 'over')
        return;
    job.state = 'over';
    for (const id of job.ids)
        close(id, state, r);
}
function close(id, state, r) {
    q('UPDATE checks SET state=?, code=?, out=?, secs=?, moved=?, at=? WHERE id=?').run(state, r.code ?? null, r.out.slice(-KEEP), r.secs ?? 0, r.moved ? 1 : 0, Date.now(), id);
    const done = waiters.get(id) || [];
    waiters.delete(id);
    notify(id);
    listeners.delete(id);
    const result = lookup(id);
    for (const f of done)
        f(result);
}
function notify(id) { try {
    listeners.get(id)?.();
}
catch (e) {
    console.error('check listener', e.message);
} }
// Stops the command once nobody is waiting for it. What it printed so far is kept.
export function withdraw(id) {
    const job = [...jobs].find((j) => j.ids.has(id));
    if (!job || job.state === 'over')
        return false;
    job.ids.delete(id);
    close(id, 'cancelled', { out: job.command?.output() || '' });
    if (!job.ids.size)
        job.command?.stop();
    return true;
}
// Nimbus is closing: stop the processes. The next start marks their checks as interrupted.
export function stopAllChecks() { for (const j of jobs)
    j.command?.stop(); }
