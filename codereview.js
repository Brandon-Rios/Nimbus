// Generated from src/codereview.ts by npm run build. Edit the TypeScript source.
// Nimbus Code review (server): task records, checks, sign-off and previewable undo for each code chat, on top of
// codetask.js. Routes live under /api/code3/:thread. Everything here is local git work: no AI usage, except
// "Request changes", which posts the evidence to the chat's bot.
import { db, q } from './db.js';
import { broadcast } from './events.js';
import { redact } from './redact.js';
import * as Code from './code.js';
import * as T from './codetask.js';
import * as RP from './codereplay.js';
import * as TM from './codeteam.js';
import { runningIn } from './checks.js';
import { getSetting } from './db.js';
import fs from 'node:fs';
import path from 'node:path';
const err = (msg, status = 400) => Object.assign(new Error(msg), { status });
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'recording';
let ready = false;
function init() { if (!ready) {
    T.initTasks(db);
    RP.initReplay(db);
    TM.initTeam(db);
    ready = true;
} }
export function codeOf(key) { const c = Code.threadCode(key); if (!c)
    throw err('Not a code thread', 404); return c; }
// The task for a code chat, made the first time it's opened. It starts with one requirement when the project has
// tests: the existing tests still pass.
export async function taskOf(key) {
    init();
    const c = codeOf(key);
    let t = T.findTask(key);
    if (!t) {
        const head = (await T.git(c.cwd, ['rev-parse', '--verify', '-q', 'HEAD']).catch(() => '')).trim() || null;
        t = T.taskFor(key, c.t.title || '', head);
        const test = Code.testCommand(c.cwd, c.p);
        T.setReqs(t.id, test ? [{ text: 'The existing tests still pass', cmd: test }] : []);
        T.event(t.id, 'created', { start: head });
    }
    return { c, t };
}
// The starting revision for checks: where this branch left its base, else the commit the task started on.
export async function baseCommit(c, t) {
    if (c.t.base && c.t.branch) {
        const mb = (await T.git(c.cwd, ['merge-base', 'HEAD', c.t.base]).catch(() => '')).trim();
        if (mb)
            return mb;
    }
    return t.start_commit || null;
}
async function changedFiles(cwd, from, to) {
    if (!from)
        return [];
    const out = await T.git(cwd, ['diff', '--numstat', '--no-renames', from, to]).catch(() => '');
    return out.split('\n').filter(Boolean).map((l) => { const [a, d, ...f] = l.split('\t'); return { file: f.join('\t'), add: a === '-' ? 0 : Number(a), del: d === '-' ? 0 : Number(d), binary: a === '-' }; });
}
// Everything the review page and the phone card show, for the files as they are right now.
export async function overview(key) {
    const { c, t } = await taskOf(key);
    const snap = await T.snapshot(c.cwd);
    const base = await baseCommit(c, t);
    const st = T.standing(t.id, snap.tree);
    const run = q("SELECT id, status FROM runs WHERE thread=? AND status IN ('queued','running') ORDER BY id DESC LIMIT 1").get(key);
    const cost = q('SELECT SUM(cost_usd) AS c, COUNT(*) AS n, SUM(CASE WHEN cost_usd > 0 THEN 1 ELSE 0 END) AS priced FROM runs WHERE thread=?').get(key);
    const request = q("SELECT body FROM messages WHERE thread=? AND author='user' ORDER BY id LIMIT 1").get(key)?.body || '';
    const files = await changedFiles(c.cwd, base, snap.commit);
    const decision = run ? 'running' : st.counts.fail || st.counts['baseline-fail'] ? 'fix' : !st.verified && st.reqs.some((r) => r.cmd) ? 'check' : T.approval(t.id, snap.tree).state === 'valid' ? 'done' : 'approve';
    return {
        task: { id: t.id, title: t.title || c.t.title || 'Task', thread: key, created_at: t.created_at },
        request: redact(String(request)).slice(0, 2000),
        rev: snap.tree, base, branch: c.t.branch || null,
        standing: st, approval: T.approval(t.id, snap.tree), decision,
        files, running: run ? { id: run.id, status: run.status } : null,
        // Cost is shown only as far as runs reported it; anything unpriced is counted, not guessed.
        cost: { usd: Math.round((cost?.c || 0) * 100) / 100, runs: cost?.n || 0, unpriced: (cost?.n || 0) - (cost?.priced || 0) },
        timeline: T.timeline(t.id, key).slice(0, 80),
        recoveries: T.recoveries(key),
        recordings: RP.recordingsOf(t.id),
        compares: TM.comparisonsOf(t.id),
        pair: getSetting('code_pair:' + key) || null,
        team: TM.teamOf(t.id),
        decisions: TM.decisions(t.id),
        related: [...new Map(files.flatMap((f) => TM.decisionsFor(f.file)).filter((d) => d.task !== t.id).map((d) => [d.id, d])).values()].slice(0, 10),
        rules: TM.rules(),
        chrome: !!RP.findChrome(),
        checking: runningIn(c.cwd), // undo, restore and approval wait for it
    };
}
// The evidence for one requirement's latest check (its output and the diff it ran on).
function checkDetail(taskId, id) {
    const ch = q('SELECT * FROM code_check_results WHERE id=? AND task=?').get(Number(id), taskId);
    if (!ch)
        throw err('No such check', 404);
    const base = ch.base_rev ? q('SELECT ok, out FROM code_check_results WHERE task=? AND cmd=? AND baseline=1 AND rev=? ORDER BY id DESC LIMIT 1').get(taskId, ch.cmd, ch.base_rev) : null;
    return { ...ch, out: redact(ch.out || ''), baseline: base ? { ok: base.ok, out: redact(base.out || '').slice(-20000) } : null };
}
// What "Request changes" sends: the failing and unchecked requirements with their evidence, for the same bot.
async function requestChanges(key, note) {
    const o = await overview(key);
    const bad = o.standing.reqs.filter((r) => ['fail', 'baseline-fail', 'interrupted', 'stale', 'untested'].includes(r.state));
    const parts = [`Review of revision ${o.rev.slice(0, 12)}: changes requested.`];
    if (String(note || '').trim())
        parts.push(String(note).trim().slice(0, 4000));
    for (const r of bad) {
        const out = r.check ? (q('SELECT out FROM code_check_results WHERE id=?').get(r.check.id)?.out || '') : '';
        parts.push(`- ${r.text}${r.cmd ? ` (\`${r.cmd}\`)` : ''}: ${T.stateLabel(r.state)}${out ? `\n\n\`\`\`\n${redact(out).slice(-3000)}\n\`\`\`` : ''}`);
    }
    parts.push('Fix these on this branch and run the checks again. Reply with what you changed for each one.');
    return parts.join('\n\n');
}
export function registerCodeReview(route, { json, body, postToThread, addMessage, stopRun }) {
    init();
    const R = (fn) => async (req, res, p, url) => { try {
        json(res, 200, await fn(decodeURIComponent(p.thread || ''), req, url, p));
    }
    catch (e) {
        json(res, e.status || 500, { error: e.message });
    } };
    const changed = (k) => { Code.changedNow(k); broadcast('code_review', { thread: k }); };
    route('GET', '/api/code3/:thread/task', R((k) => overview(k)));
    route('PUT', '/api/code3/:thread/task', R(async (k, req) => {
        const { t } = await taskOf(k);
        const b = await body(req);
        if (Array.isArray(b.reqs))
            T.setReqs(t.id, b.reqs);
        if (typeof b.title === 'string')
            q('UPDATE code_tasks SET title=? WHERE id=?').run(b.title.trim().slice(0, 200), t.id);
        changed(k);
        return overview(k);
    }));
    route('POST', '/api/code3/:thread/checks', R(async (k) => {
        const { c, t } = await taskOf(k);
        const r = await T.runChecks(t.id, { cwd: c.cwd, baseCommit: await baseCommit(c, t), env: Code.codeEnv(c.p.id, {}) });
        changed(k);
        return { ...r, overview: await overview(k) };
    }));
    route('GET', '/api/code3/:thread/check/:id', R(async (k, req, url, p) => { const { t } = await taskOf(k); return checkDetail(t.id, p.id); }));
    route('POST', '/api/code3/:thread/approve', R(async (k, req) => {
        const { c, t } = await taskOf(k);
        const b = await body(req);
        const a = await T.approve(t.id, c.cwd, String(b.rev || ''), b.note || '');
        addMessage(k, 'system', 'note', `Approved revision ${String(b.rev).slice(0, 12)}.`);
        changed(k);
        return a;
    }));
    route('POST', '/api/code3/:thread/revoke', R(async (k) => { const { t } = await taskOf(k); T.revoke(t.id); changed(k); return { ok: true }; }));
    route('POST', '/api/code3/:thread/request-changes', R(async (k, req) => { const b = await body(req); postToThread(k, await requestChanges(k, b.note)); const { t } = await taskOf(k); if (b.note) {
        TM.recordCorrection(t.id, String(b.note));
        TM.suggestRules();
    } T.event(t.id, 'changes-requested'); changed(k); return { ok: true }; }));
    route('POST', '/api/code3/:thread/pause', R(async (k) => { const r = q("SELECT id FROM runs WHERE thread=? AND status IN ('queued','running') ORDER BY id DESC LIMIT 1").get(k); if (r)
        stopRun(r.id); return { stopped: !!r }; }));
    route('GET', '/api/code3/:thread/summary', R(async (k) => { const { c, t } = await taskOf(k); const snap = await T.snapshot(c.cwd); return { markdown: T.prSummary(t.id, snap.tree), rev: snap.tree }; }));
    // Undo a turn: first a preview against the files as they are now, then the undo itself, only for that preview.
    route('GET', '/api/code3/:thread/undo/:run', R(async (k, req, url, p) => {
        const { c } = await taskOf(k);
        const cp = q('SELECT * FROM checkpoints WHERE run_id=? AND thread=?').get(Number(p.run), k);
        if (!cp?.after)
            throw err('Nothing to undo for that turn', 404);
        if (cp.undone)
            throw err('That turn was already undone', 409);
        const plan = await T.planUndo(c.cwd, cp.before, cp.after);
        return { ...plan, checking: runningIn(c.cwd), diff: redact(plan.diff), conflicts: plan.conflicts.map((x) => ({ file: x.file, preview: redact(x.preview) })) };
    }));
    route('POST', '/api/code3/:thread/undo/:run', R(async (k, req, url, p) => {
        const { c, t } = await taskOf(k);
        const b = await body(req);
        const cp = q('SELECT * FROM checkpoints WHERE run_id=? AND thread=?').get(Number(p.run), k);
        if (!cp?.after)
            throw err('Nothing to undo for that turn', 404);
        if (cp.undone)
            throw err('That turn was already undone', 409);
        if (q("SELECT 1 FROM runs WHERE thread=? AND status IN ('queued','running')").get(k))
            throw err('The bot is working in this chat. Pause it or wait, then undo.', 409);
        const r = await T.applyUndo(c.cwd, cp.before, cp.after, String(b.base || ''), k);
        q('UPDATE checkpoints SET undone=1 WHERE run_id=?').run(cp.run_id);
        T.event(t.id, 'undo', { run: cp.run_id, files: r.files, recovery: r.recovery });
        addMessage(k, 'system', 'note', `Undid that turn (${r.files} file${r.files === 1 ? '' : 's'}). Later edits were kept; a recovery point was saved first.`);
        changed(k);
        return r;
    }));
    // Reproductions: recorded in the preview, replayed on the starting revision and the current files.
    route('POST', '/api/code3/:thread/recordings', R(async (k, req) => {
        const { t } = await taskOf(k);
        const b = await body(req);
        const rec = RP.saveRecording(t.id, String(b.name || ''), b.viewport, b.steps, b.errors);
        T.event(t.id, 'recorded', { id: rec.id, steps: rec.steps.length });
        changed(k);
        return rec;
    }));
    route('DELETE', '/api/code3/:thread/recordings/:id', R(async (k, req, url, p) => { const { t } = await taskOf(k); RP.deleteRecording(t.id, Number(p.id)); changed(k); return { ok: true }; }));
    route('POST', '/api/code3/:thread/recordings/:id/replay', R(async (k, req, url, p) => {
        const { c, t } = await taskOf(k);
        const rec = RP.recording(Number(p.id));
        if (!rec || rec.task !== t.id)
            throw err('No such recording', 404);
        const pv = Code.detectPreview(c.cwd, c.p);
        if (!pv)
            throw err('Set a preview command in project settings so the app can be started for the replay.');
        const bc = await baseCommit(c, t);
        const r = await T.serial(c.cwd + '#replay', () => RP.replayPair({ cwd: c.cwd, baseCommit: bc, cmd: pv.cmd, dir: pv.dir, recordingId: rec.id, env: Code.codeEnv(c.p.id, {}) }));
        T.event(t.id, 'replayed', { id: rec.id, before: r.base?.ok ?? null, after: r.cand.ok, diverge: r.diverge });
        changed(k);
        return r;
    }));
    route('GET', '/api/code3/:thread/recordings/:id/export', R(async (k, req, url, p) => {
        const { t } = await taskOf(k);
        const rec = RP.recording(Number(p.id));
        if (!rec || rec.task !== t.id)
            throw err('No such recording', 404);
        return { file: slug(rec.name) + '.spec.js', text: RP.toPlaywright(rec.name, rec.steps, rec.viewport) };
    }));
    // Keeps a reproduction as a permanent regression test in the project (tests/nimbus/), as an ordinary file change.
    route('POST', '/api/code3/:thread/recordings/:id/save-test', R(async (k, req, url, p) => {
        const { c, t } = await taskOf(k);
        const rec = RP.recording(Number(p.id));
        if (!rec || rec.task !== t.id)
            throw err('No such recording', 404);
        const rel = path.join('tests', 'nimbus', slug(rec.name) + '.spec.js');
        fs.mkdirSync(path.join(c.cwd, 'tests', 'nimbus'), { recursive: true });
        fs.writeFileSync(path.join(c.cwd, rel), RP.toPlaywright(rec.name, rec.steps, rec.viewport));
        T.event(t.id, 'saved-test', { file: rel });
        changed(k);
        return { file: rel };
    }));
    // ----- compare and combine (phase 3) -----
    // Candidates: this task's current files and, when there is one, the second attempt's (Try another way).
    const candidates = async (k) => {
        const { c, t } = await taskOf(k);
        const bc = await baseCommit(c, t);
        if (!bc)
            throw err('This task has no starting checkpoint to compare from');
        const list = [{ name: 'This attempt', key: k, commit: (await T.snapshot(c.cwd)).commit }];
        const o = getSetting('code_pair:' + k);
        if (o) {
            try {
                const oc = codeOf(o);
                list.push({ name: oc.t.title || 'Second attempt', key: o, commit: (await T.snapshot(oc.cwd)).commit });
            }
            catch { /* gone */ }
        }
        const cost = (key) => { const r = q("SELECT SUM(cost_usd) AS usd, COUNT(*) AS n, SUM(CASE WHEN cost_usd > 0 THEN 1 ELSE 0 END) AS priced FROM runs WHERE thread=?").get(key); return r && r.n && r.priced === r.n ? r.usd : null; };
        return { c, t, bc, list: list.map((x) => ({ ...x, cost: cost(x.key) })) };
    };
    route('POST', '/api/code3/:thread/compare', R(async (k, req) => {
        const b = await body(req);
        const { c, t, bc, list } = await candidates(k);
        if (list.length < 2)
            throw err('Start a second attempt first (Try another way), then compare.');
        const cmds = [...new Set(T.reqsOf(t.id).map((r) => r.cmd).filter(Boolean))];
        if (!cmds.length)
            throw err('Add a check command to a requirement so both attempts can be measured the same way.');
        const p = TM.compare(t.id, c.cwd, bc, list, cmds, { env: Code.codeEnv(c.p.id, {}), blind: !!b.blind }).then(() => changed(k), () => changed(k));
        void p;
        T.event(t.id, 'compare-started', { blind: !!b.blind });
        changed(k);
        return { started: true };
    }));
    route('GET', '/api/code3/:thread/compare/:id', R(async (k, req, url, p) => { const { t } = await taskOf(k); const r = TM.comparison(Number(p.id), url.searchParams.get('reveal') === '1'); if (!r || r.task !== t.id)
        throw err('Not found', 404); return r; }));
    route('POST', '/api/code3/:thread/compare/:id/cancel', R(async (k, req, url, p) => { await taskOf(k); return { cancelled: TM.cancel(Number(p.id)) }; }));
    route('GET', '/api/code3/:thread/hunks', R(async (k) => {
        const { c, bc, list } = await candidates(k);
        return { candidates: await Promise.all(list.map(async (x) => ({ name: x.name, commit: x.commit, hunks: (await TM.hunksOf(c.cwd, bc, x.commit, x.name)).map((h) => ({ id: h.id, file: h.file, text: h.text.slice(0, 6000) })) }))) };
    }));
    route('POST', '/api/code3/:thread/combine', R(async (k, req) => {
        const b = await body(req);
        const { c, t, bc, list } = await candidates(k);
        const picks = list.map((x) => ({ name: x.name, commit: x.commit, hunks: (Array.isArray(b.hunks) ? b.hunks : []).map(String) })).filter((x) => x.hunks.length);
        const cmds = [...new Set(T.reqsOf(t.id).map((r) => r.cmd).filter(Boolean))];
        const r = await TM.combine(t.id, c.cwd, bc, picks, cmds, { env: Code.codeEnv(c.p.id, {}) });
        T.event(t.id, 'combined', { id: r?.id, state: r?.state });
        changed(k);
        return r;
    }));
    // Puts a combined result into this task's files (with a recovery point first). Its checks are not carried over.
    route('POST', '/api/code3/:thread/combine/:id/use', R(async (k, req, url, p) => {
        const { c, t } = await taskOf(k);
        const r = TM.comparison(Number(p.id));
        const cm = r && r.commit;
        if (!r || r.task !== t.id || !cm)
            throw err('Not found', 404);
        if ((await T.git(c.cwd, ['status', '--porcelain'])).trim())
            await T.saveRecovery(c.cwd, k, 'before using a combined result');
        await T.git(c.cwd, ['read-tree', '-u', '--reset', String(cm)]);
        await T.git(c.cwd, ['reset', '-q']);
        T.event(t.id, 'combined-used', { id: r.id });
        changed(k);
        return { ok: true };
    }));
    // ----- team (phase 4) -----
    route('PUT', '/api/code3/:thread/team', R(async (k, req) => {
        const { t } = await taskOf(k);
        const b = await body(req);
        const list = (v) => (Array.isArray(v) ? v : String(v || '').split(/[\n,]/)).map((x) => String(x).trim()).filter(Boolean);
        const r = TM.linkTask({ task: t.id, mission: b.mission ? Number(b.mission) : null, depends: list(b.depends), paths: list(b.paths), cmds: list(b.cmds), budget: b.budget === '' || b.budget == null ? null : Number(b.budget), localOnly: !!b.localOnly });
        T.event(t.id, 'team-linked', { mission: r.mission });
        changed(k);
        return r;
    }));
    // Every open Code task in the same repository, checked pairwise against this one.
    route('GET', '/api/code3/:thread/collisions', R(async (k) => {
        const { c, t } = await taskOf(k);
        const bc = await baseCommit(c, t);
        if (!bc)
            throw err('No starting checkpoint');
        const others = q("SELECT thread FROM code_tasks WHERE thread<>? AND status<>'done' ORDER BY id DESC LIMIT 12").all(k).map((r) => r.thread);
        const br = [{ name: c.t.title || k, commit: (await T.snapshot(c.cwd)).commit }];
        for (const o of others) {
            try {
                const oc = codeOf(o);
                if (oc.repo !== c.repo && oc.p?.id !== c.p?.id)
                    continue;
                br.push({ name: oc.t.title || o, commit: (await T.snapshot(oc.cwd)).commit });
            }
            catch { /* gone */ }
        }
        const team = TM.teamOf(t.id);
        const outside = team?.paths.length ? await TM.outOfBounds(c.cwd, bc, br[0].commit, team.paths) : [];
        if (br.length < 2)
            return { pairs: [], outside };
        const pairs = await TM.predictCollisions(c.cwd, bc, br, team?.cmds || [], { env: Code.codeEnv(c.p.id, {}) });
        return { pairs: pairs.filter((x) => x.a === br[0].name || x.b === br[0].name), outside };
    }));
    route('GET', '/api/code3/:thread/handoff', R(async (k, req, url) => {
        const o = await overview(k);
        const { c, t } = await taskOf(k);
        const provider = url.searchParams.get('provider') || 'claude';
        const failing = q("SELECT cmd, out FROM code_check_results WHERE task=? AND rev=? AND ok=0 AND baseline=0 ORDER BY id DESC LIMIT 5").all(t.id, o.rev);
        void c;
        return TM.handoff({ title: o.task.title || k, request: o.request || '', reqs: o.standing.reqs.map((r) => ({ text: r.text, state: r.state })), files: o.files.map((f) => f.file), decisions: TM.decisions(t.id), failing, to: { provider, local: provider === 'local' }, link: TM.teamOf(t.id) });
    }));
    // ----- decisions and rules (phase 5) -----
    route('POST', '/api/code3/:thread/decisions', R(async (k, req) => {
        const { c, t } = await taskOf(k);
        const b = await body(req);
        const snap = await T.snapshot(c.cwd);
        const checks = q('SELECT id FROM code_check_results WHERE task=? AND rev=? AND ok=1 AND baseline=0').all(t.id, snap.tree).map((r) => Number(r.id));
        const id = TM.addDecision(t.id, { text: b.text, why: b.why, files: Array.isArray(b.files) ? b.files.map(String) : String(b.files || '').split(/[\n,]/).map((x) => x.trim()).filter(Boolean), rev: snap.tree, checks });
        T.event(t.id, 'decided', { id });
        changed(k);
        return { id };
    }));
    route('POST', '/api/code3/:thread/rules/:id', R(async (k, req, url, p) => { await taskOf(k); const b = await body(req); if (!['confirmed', 'dismissed'].includes(b.state))
        throw err('state is confirmed or dismissed'); const r = TM.setRule(Number(p.id), b.state); changed(k); return r; }));
    // ----- editions (phase 5) -----
    route('GET', '/api/code3/:thread/editions', R(async (k) => { await taskOf(k); return TM.editions(); }));
    route('PUT', '/api/code3/:thread/editions', R(async (k, req) => { await taskOf(k); const b = await body(req); return TM.saveEdition(TM.cleanEdition(b)); }));
    route('POST', '/api/code3/:thread/editions/:name/build', R(async (k, req, url, p) => {
        const { c, t } = await taskOf(k);
        const e = TM.editions().find((x) => x.name === p.name);
        if (!e)
            throw err('No such edition', 404);
        const r = await T.serial(e.dest, () => TM.buildEdition(c.cwd, 'HEAD', e, { env: Code.codeEnv(c.p.id, {}) }));
        T.event(t.id, 'edition-built', { name: e.name, ok: r.ok });
        changed(k);
        return r;
    }));
    // Pushing leaves the machine, so it needs an explicit confirm flag from the person, every time.
    route('POST', '/api/code3/:thread/editions/:name/push', R(async (k, req, url, p) => {
        const { t } = await taskOf(k);
        const b = await body(req);
        if (b.confirm !== true)
            throw err('Pushing needs confirm: true', 428);
        const e = TM.editions().find((x) => x.name === p.name);
        if (!e)
            throw err('No such edition', 404);
        const r = await TM.pushEdition(e);
        T.event(t.id, 'edition-pushed', { name: e.name, ok: r.ok });
        changed(k);
        return r;
    }));
    route('POST', '/api/code3/:thread/recoveries/:id', R(async (k, req, url, p) => {
        const { t } = await taskOf(k);
        const r = await T.restoreRecovery(Number(p.id), k);
        T.event(t.id, 'restored', r);
        addMessage(k, 'system', 'note', 'Put the files back to a recovery point. The files from just before were saved as a new one.');
        changed(k);
        return r;
    }));
}
