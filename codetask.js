// Generated from src/codetask.ts by npm run build. Edit the TypeScript source.
// Nimbus Code task records: what was asked (requirements), what was proven (checks bound to an exact revision),
// who signed off (approvals bound to that revision and check setup), and undo you can preview before it touches
// anything. A revision is the tree of a snapshot of the work folder (tracked and new files, minus ignored ones),
// so the same files always give the same revision and any edit gives a new one.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { initChecks, request, settled } from './checks.js';
import { git, identity, run, serial, snapshot, treeOf, tryGit, withWorktree } from './revisions.js';
export { git, run, serial, snapshot, treeOf, withWorktree };
const err = (msg, status = 400) => Object.assign(new Error(msg), { status });
// ---------- undo with a preview ----------
// The inverse of a turn (after → before) is applied with a three-way merge onto a copy of the current work, never
// onto the work itself. Later edits to the same file survive when they don't overlap; overlaps come back as
// conflicts and nothing changes.
const textPreview = (s, n = 200_000) => (s.length > n ? s.slice(0, n) + '\n… (cut off)' : s);
export async function planUndo(cwd, before, after) {
    const cur = await snapshot(cwd);
    const patch = await git(cwd, ['diff', '--binary', '--no-renames', after, before]);
    if (!patch.trim())
        return { base: cur.tree, baseCommit: cur.commit, result: cur.commit, files: [], diff: '', conflicts: [], empty: true };
    return withWorktree(cwd, cur.commit, async (wt) => {
        const r = await run('git', ['apply', '--3way', '--binary', '--whitespace=nowarn'], { cwd: wt, input: patch });
        const unmerged = (await tryGit(wt, ['diff', '--name-only', '--diff-filter=U'])).split('\n').filter(Boolean);
        if (unmerged.length || r.code !== 0) {
            const files = unmerged.length ? unmerged : (r.errText.match(/(?:patch failed|does not exist in index|already exists in working directory): ([^\n:]+)/g) || []).map((l) => l.replace(/^[^:]+: /, ''));
            const conflicts = (files.length ? files : ['(the patch)']).map((file) => {
                let preview = '';
                try {
                    preview = fs.readFileSync(path.join(wt, file), 'utf8');
                }
                catch {
                    preview = r.errText.trim();
                }
                return { file, preview: textPreview(preview, 40_000) };
            });
            return { base: cur.tree, baseCommit: cur.commit, result: null, files: [], diff: '', conflicts, empty: false };
        }
        await git(wt, ['add', '-A']);
        const tree = (await git(wt, ['write-tree'])).trim();
        const result = (await git(wt, ['commit-tree', tree, '-p', cur.commit, '-m', 'nimbus undo preview'], { env: identity })).trim();
        const files = (await git(wt, ['diff', '--name-status', '--no-renames', cur.commit, result])).split('\n').filter(Boolean).map((l) => { const [status, ...f] = l.split('\t'); return { status, file: f.join('\t') }; });
        const diff = await git(wt, ['diff', '--no-color', '--no-renames', cur.commit, result]);
        return { base: cur.tree, baseCommit: cur.commit, result, files, diff: textPreview(diff), conflicts: [], empty: false };
    });
}
// Moves the work folder from one snapshot to another by applying their difference to the files only. The index is
// left alone, so staged edits stay staged.
async function moveFiles(cwd, from, to) {
    const patch = await git(cwd, ['diff', '--binary', '--no-renames', from, to]);
    if (!patch.trim())
        return;
    const r = await run('git', ['apply', '--binary', '--whitespace=nowarn'], { cwd, input: patch });
    if (r.code !== 0)
        throw err(`Couldn't apply the change: ${r.errText.trim().split('\n').slice(-2).join(' ')}`, 409);
}
// ---------- storage ----------
let D = null;
const q = (sql) => { if (!D)
    throw new Error('codetask: database not set'); return D.prepare(sql); };
// Versioned, additive migrations: each step runs once, in order, and is recorded.
const MIGRATIONS = [
    `CREATE TABLE IF NOT EXISTS code_tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, thread TEXT UNIQUE NOT NULL, title TEXT DEFAULT '', status TEXT DEFAULT 'open', created_at INTEGER DEFAULT (unixepoch()), updated_at INTEGER DEFAULT (unixepoch()));
   CREATE TABLE IF NOT EXISTS code_reqs (id INTEGER PRIMARY KEY AUTOINCREMENT, task INTEGER NOT NULL, text TEXT NOT NULL, cmd TEXT DEFAULT '', pos INTEGER DEFAULT 0, created_at INTEGER DEFAULT (unixepoch()));
   CREATE TABLE IF NOT EXISTS code_checks (id INTEGER PRIMARY KEY AUTOINCREMENT, task INTEGER NOT NULL, rev TEXT NOT NULL, cmd TEXT NOT NULL, ok INTEGER, code INTEGER, baseline INTEGER DEFAULT 0, base_rev TEXT, out TEXT DEFAULT '', secs INTEGER DEFAULT 0, moved INTEGER DEFAULT 0, at INTEGER DEFAULT (unixepoch()));
   CREATE INDEX IF NOT EXISTS code_checks_task ON code_checks(task, id);
   CREATE TABLE IF NOT EXISTS code_approvals (id INTEGER PRIMARY KEY AUTOINCREMENT, task INTEGER NOT NULL, rev TEXT NOT NULL, config TEXT NOT NULL, note TEXT DEFAULT '', revoked INTEGER DEFAULT 0, at INTEGER DEFAULT (unixepoch()));
   CREATE TABLE IF NOT EXISTS code_recoveries (id INTEGER PRIMARY KEY AUTOINCREMENT, thread TEXT, cwd TEXT NOT NULL, ref TEXT NOT NULL, rev TEXT NOT NULL, reason TEXT DEFAULT '', at INTEGER DEFAULT (unixepoch()));
   CREATE TABLE IF NOT EXISTS code_events (id INTEGER PRIMARY KEY AUTOINCREMENT, task INTEGER NOT NULL, kind TEXT NOT NULL, detail TEXT DEFAULT '', at INTEGER DEFAULT (unixepoch()));`,
    // The commit the task started from: its baseline for checks.
    `ALTER TABLE code_tasks ADD COLUMN start_commit TEXT;`,
    // Outcomes live in checks.js's table; a row here says which requirement command it was for. Older rows hold their own.
    `ALTER TABLE code_checks ADD COLUMN check_id INTEGER;
   CREATE VIEW code_check_results AS SELECT k.id, k.task, k.cmd, k.baseline, k.base_rev, COALESCE(c.rev, k.rev) AS rev,
     CASE WHEN k.check_id IS NOT NULL THEN COALESCE(c.state, 'interrupted') WHEN k.ok IS NULL THEN 'interrupted' WHEN k.ok THEN 'passed' ELSE 'failed' END AS state,
     CASE WHEN k.check_id IS NULL THEN k.ok WHEN c.state='passed' THEN 1 WHEN c.state='failed' THEN 0 END AS ok,
     CASE WHEN k.check_id IS NULL THEN k.code ELSE c.code END AS code, COALESCE(c.out, k.out) AS out, COALESCE(c.secs, k.secs) AS secs,
     COALESCE(c.moved, k.moved) AS moved, COALESCE(c.at / 1000, k.at) AS at
     FROM code_checks k LEFT JOIN checks c ON c.id = k.check_id;`,
];
export function migrate(db, name, steps) {
    db.exec('CREATE TABLE IF NOT EXISTS schema_versions (name TEXT PRIMARY KEY, version INTEGER NOT NULL)');
    const have = Number(db.prepare('SELECT version FROM schema_versions WHERE name=?').get(name)?.version || 0);
    for (let v = have; v < steps.length; v++) {
        db.exec('BEGIN');
        try {
            db.exec(steps[v]);
            db.prepare('INSERT INTO schema_versions (name, version) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET version=excluded.version').run(name, v + 1);
            db.exec('COMMIT');
        }
        catch (e) {
            db.exec('ROLLBACK');
            throw e;
        }
    }
}
export function initTasks(db) {
    D = db;
    initChecks(db);
    migrate(db, 'codetask', MIGRATIONS);
}
export function taskFor(thread, title = '', startCommit = null) {
    let t = q('SELECT * FROM code_tasks WHERE thread=?').get(thread);
    if (!t) {
        q('INSERT INTO code_tasks (thread, title, start_commit) VALUES (?, ?, ?)').run(thread, title, startCommit);
        t = q('SELECT * FROM code_tasks WHERE thread=?').get(thread);
    }
    return t;
}
export const findTask = (thread) => q('SELECT * FROM code_tasks WHERE thread=?').get(thread) || null;
export const reqsOf = (task) => q('SELECT id, text, cmd, pos FROM code_reqs WHERE task=? ORDER BY pos, id').all(task);
export function event(task, kind, detail = '') {
    q('INSERT INTO code_events (task, kind, detail) VALUES (?, ?, ?)').run(task, kind, typeof detail === 'string' ? detail : JSON.stringify(detail));
}
// Replaces the requirement list. Commands are trimmed; an empty command makes it a manual requirement.
export function setReqs(task, list) {
    const clean = list.map((r) => ({ text: String(r.text || '').trim().slice(0, 500), cmd: String(r.cmd || '').trim().slice(0, 500) })).filter((r) => r.text);
    if (clean.length > 40)
        throw err('Keep it to 40 requirements or fewer');
    D.exec('BEGIN');
    try {
        q('DELETE FROM code_reqs WHERE task=?').run(task);
        clean.forEach((r, i) => q('INSERT INTO code_reqs (task, text, cmd, pos) VALUES (?, ?, ?, ?)').run(task, r.text, r.cmd, i));
        q('UPDATE code_tasks SET updated_at=unixepoch() WHERE id=?').run(task);
        D.exec('COMMIT');
    }
    catch (e) {
        D.exec('ROLLBACK');
        throw e;
    }
    event(task, 'requirements', { count: clean.length });
    return reqsOf(task);
}
// What a sign-off covers besides the files: the requirements and their commands. Changing them voids it.
export const configOf = (reqs) => crypto.createHash('sha256').update(JSON.stringify(reqs.map((r) => [r.text, r.cmd]))).digest('hex').slice(0, 16);
// Checks every distinct command on the current files. One that fails is also checked on the starting revision, so a
// failure that was already there is told apart from one this task caused. If the files change while a check runs, its
// result is kept but marked as moved: it proves nothing about either version.
export async function runChecks(task, ce) {
    const cmds = [...new Set(reqsOf(task).map((r) => r.cmd).filter(Boolean))];
    if (!cmds.length)
        throw err('No requirement has a check command yet. Add one, or sign off on manual requirements yourself.');
    const start = await snapshot(ce.cwd);
    const baseRev = ce.baseCommit ? await treeOf(ce.cwd, ce.baseCommit) : null;
    const ask = (list, base) => {
        const ids = request({ folder: ce.cwd, commit: base ? ce.baseCommit : undefined, cmds: list, env: ce.env, timeout: ce.timeoutMs });
        list.forEach((cmd, i) => q('INSERT INTO code_checks (task, rev, cmd, baseline, base_rev, check_id) VALUES (?, ?, ?, ?, ?, ?)').run(task, base ? baseRev : start.tree, cmd, base ? 1 : 0, base ? null : baseRev, ids[i]));
        return Promise.all(ids.map(settled));
    };
    event(task, 'checks-started', { rev: start.tree, count: cmds.length });
    const results = await ask(cmds, false);
    const failed = results.filter((r) => r.state === 'failed').map((r) => r.cmd);
    // Kept per starting revision and command, so it runs there only once.
    const unknown = baseRev ? failed.filter((cmd) => !q('SELECT 1 FROM code_check_results WHERE task=? AND baseline=1 AND rev=? AND cmd=? AND ok IS NOT NULL').get(task, baseRev, cmd)) : [];
    if (unknown.length)
        await ask(unknown, true);
    const moved = results.some((r) => r.moved || r.rev !== start.tree);
    event(task, 'checks-finished', { rev: start.tree, moved, passed: results.filter((r) => r.state === 'passed').length, failed: failed.length });
    return { rev: start.tree, moved, results: results.map((r) => ({ cmd: r.cmd, ok: r.state === 'passed' })) };
}
// Where each requirement stands at a revision. Green only from a check that ran on exactly these files and passed.
// No command means a person has to judge it; no result means untested. Neither is ever green.
export function standing(task, rev) {
    const reqs = reqsOf(task);
    const latest = (cmd) => q('SELECT * FROM code_check_results WHERE task=? AND cmd=? AND baseline=0 ORDER BY id DESC LIMIT 1').get(task, cmd);
    const baseline = (cmd, baseRev) => (baseRev ? q('SELECT ok FROM code_check_results WHERE task=? AND cmd=? AND baseline=1 AND rev=? ORDER BY id DESC LIMIT 1').get(task, cmd, baseRev) : undefined);
    const list = reqs.map((r) => {
        let state, check;
        if (!r.cmd)
            state = 'manual';
        else {
            check = latest(r.cmd);
            if (!check)
                state = 'untested';
            else if (check.state === 'waiting' || check.state === 'running' || check.state === 'interrupted')
                state = check.state;
            else if (check.state === 'cancelled')
                state = 'untested';
            else if (check.rev !== rev || check.moved)
                state = 'stale';
            else if (check.ok)
                state = 'pass';
            else
                state = baseline(r.cmd, check.base_rev)?.ok === 0 ? 'baseline-fail' : 'fail';
        }
        return { ...r, state, check: check ? { id: check.id, ok: check.ok, code: check.code, secs: check.secs, at: check.at, rev: check.rev, moved: !!check.moved } : null };
    });
    const order = ['fail', 'baseline-fail', 'interrupted', 'stale', 'untested', 'running', 'waiting', 'manual', 'pass'];
    list.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.pos - b.pos);
    const auto = list.filter((r) => r.cmd);
    return {
        reqs: list,
        counts: Object.fromEntries(order.map((s) => [s, list.filter((r) => r.state === s).length])),
        verified: auto.length > 0 && auto.every((r) => r.state === 'pass'),
        manual: list.filter((r) => r.state === 'manual').length,
    };
}
// ---------- approvals ----------
export function approval(task, rev) {
    const a = q('SELECT * FROM code_approvals WHERE task=? AND revoked=0 ORDER BY id DESC LIMIT 1').get(task);
    if (!a)
        return { state: 'none' };
    const config = configOf(reqsOf(task));
    const why = a.rev !== rev ? 'The files changed after you approved.' : a.config !== config ? 'The requirements or their checks changed after you approved.' : '';
    return { state: why ? 'stale' : 'valid', why, rev: String(a.rev), at: Number(a.at), note: String(a.note || '') };
}
// Approving names the revision you looked at. If the files moved on since, the approval is refused.
export async function approve(task, cwd, seenRev, note = '') {
    return serial(cwd, async () => {
        const cur = await snapshot(cwd);
        if (!seenRev || cur.tree !== seenRev)
            throw err('The files changed since you looked. Review the current version, then approve it.', 409);
        q('INSERT INTO code_approvals (task, rev, config, note) VALUES (?, ?, ?, ?)').run(task, cur.tree, configOf(reqsOf(task)), String(note).slice(0, 500));
        event(task, 'approved', { rev: cur.tree });
        return approval(task, cur.tree);
    });
}
export function revoke(task) { q('UPDATE code_approvals SET revoked=1 WHERE task=? AND revoked=0').run(task); event(task, 'approval-revoked'); }
// ---------- undo and recovery on the real folder ----------
export async function saveRecovery(cwd, thread, reason) {
    const s = await snapshot(cwd);
    const ref = `refs/nimbus/recovery/${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    await git(cwd, ['update-ref', ref, s.commit]);
    const id = Number(q('INSERT INTO code_recoveries (thread, cwd, ref, rev, reason) VALUES (?, ?, ?, ?, ?)').run(thread, cwd, ref, s.tree, reason).lastInsertRowid);
    return { id, snap: s };
}
// Applies an undo only if the files are exactly as they were when you saw the preview.
export async function applyUndo(cwd, before, after, seenBase, thread = null) {
    return serial(cwd, async () => {
        const plan = await planUndo(cwd, before, after);
        if (plan.base !== seenBase)
            throw err('The files changed since the preview. Look at the new preview before undoing.', 409);
        if (plan.conflicts.length)
            throw err('This undo overlaps later edits. Nothing was changed.', 409);
        if (plan.empty || !plan.result)
            return { files: 0, recovery: null };
        const rec = await saveRecovery(cwd, thread, 'before undo');
        await moveFiles(cwd, plan.baseCommit, plan.result);
        const now = await snapshot(cwd);
        if (now.tree !== await treeOf(cwd, plan.result)) {
            await moveFiles(cwd, now.commit, rec.snap.commit).catch(() => { });
            throw err('The undo did not land as previewed, so the files were put back. A recovery point was saved.', 500);
        }
        return { files: plan.files.length, recovery: rec.id };
    });
}
export const recoveries = (thread) => q('SELECT id, rev, reason, at FROM code_recoveries WHERE thread=? ORDER BY id DESC LIMIT 30').all(thread);
// Puts the files back to a recovery point. Today's files are saved as a new recovery point first.
export async function restoreRecovery(id, thread) {
    const r = q('SELECT * FROM code_recoveries WHERE id=? AND thread=?').get(id, thread);
    if (!r)
        throw err('No such recovery point', 404);
    const cwd = String(r.cwd);
    return serial(cwd, async () => {
        const target = (await git(cwd, ['rev-parse', String(r.ref)])).trim();
        const cur = await saveRecovery(cwd, thread, 'before restoring a recovery point');
        await moveFiles(cwd, cur.snap.commit, target);
        return { restored: id, saved: cur.id };
    });
}
// ---------- review summary ----------
const LABEL = { pass: 'Passed', fail: 'Failed', 'baseline-fail': 'Failed before this task too', stale: 'Checked an older version', untested: 'Not checked', manual: 'Needs a person', running: 'Running', waiting: 'Waiting', interrupted: 'Interrupted before it finished' };
export const stateLabel = (s) => LABEL[s];
// Markdown for a pull request: requirements and what proved each. No command output, paths or logs leave here.
export function prSummary(task, rev) {
    const st = standing(task, rev), ap = approval(task, rev);
    const icon = { pass: '✅', fail: '❌', 'baseline-fail': '⚠️', stale: '⏳', untested: '⬜', manual: '👤', running: '⏳', waiting: '⏳', interrupted: '⬜' };
    const lines = ['## Evidence', '', `Revision \`${rev.slice(0, 12)}\` · ${st.verified ? 'all automated checks pass' : 'not fully verified'}${ap.state === 'valid' ? ' · approved' : ''}`, ''];
    for (const r of st.reqs)
        lines.push(`- ${icon[r.state]} ${r.text}${r.cmd ? ` (\`${r.cmd}\`)` : ''}: ${LABEL[r.state]}`);
    if (!st.reqs.length)
        lines.push('- No requirements were recorded for this change.');
    if (st.manual)
        lines.push('', `${st.manual} requirement${st.manual === 1 ? ' was' : 's were'} judged by a person, not by a check.`);
    return lines.join('\n');
}
// Runs, turns, checks, sign-offs and undos for this task, newest first.
export function timeline(task, thread) {
    const ev = q('SELECT kind, detail, at FROM code_events WHERE task=? ORDER BY id DESC LIMIT 200').all(task);
    let turns = [];
    try {
        turns = q("SELECT r.id AS run, r.status, r.cost_usd AS cost, COALESCE(r.started_at, r.ended_at, 0) AS at, c.after IS NOT NULL AS changed, COALESCE(c.undone, 0) AS undone FROM runs r LEFT JOIN checkpoints c ON c.run_id=r.id WHERE r.thread=? ORDER BY r.id DESC LIMIT 100").all(thread);
    }
    catch { /* no runs table in tests */ }
    return [...ev.map((e) => ({ kind: String(e.kind), detail: safeJson(String(e.detail)), at: Number(e.at) })), ...turns.map((t) => ({ kind: 'turn', detail: { run: t.run, status: t.status, cost: t.cost, changed: !!t.changed, undone: !!t.undone }, at: Number(t.at) }))]
        .sort((a, b) => b.at - a.at);
}
function safeJson(s) { try {
    return JSON.parse(s);
}
catch {
    return s;
} }
