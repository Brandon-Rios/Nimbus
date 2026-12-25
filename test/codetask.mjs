// Generated from src/test/codetask.mts by npm run build. Edit the TypeScript source.
// Phase 1 release gate (codetask.js): undo with a preview that keeps later work, stops on conflict, keeps staged
// edits and handles deletes, renames, binary and new files; checks bound to a revision with baseline failures kept
// apart; approvals voided by edits or changed checks; recovery after a restart. Temporary repos only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import * as T from '../codetask.js';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-codetask-'));
const repo = path.join(root, 'repo');
const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
const w = (f, s) => { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), s); };
const r = (f) => fs.readFileSync(path.join(repo, f), 'utf8');
const lines = (n, edits = {}) => Array.from({ length: n }, (_, i) => edits[i + 1] ?? `line ${i + 1}`).join('\n') + '\n';
let pass = 0;
const step = async (name, fn) => { await fn(); pass++; console.log('  ok  ', name); };
try {
    fs.mkdirSync(repo);
    g('init', '-q', '-b', 'main');
    w('a.txt', lines(12));
    w('b.txt', 'keep\n');
    w('gone.txt', 'old\n');
    w('moved.txt', 'moving\n');
    g('add', '-A');
    g('commit', '-qm', 'start');
    const db = new DatabaseSync(path.join(root, 'test.db'));
    T.initTasks(db);
    await step('undo the first of two turns keeps the second turn and a later manual edit to the same file', async () => {
        const s0 = await T.snapshot(repo);
        w('a.txt', lines(12, { 2: 'turn one' }));
        const s1 = await T.snapshot(repo);
        w('a.txt', lines(12, { 2: 'turn one', 8: 'turn two' }));
        w('a.txt', lines(12, { 2: 'turn one', 8: 'turn two', 11: 'by hand' }));
        const plan = await T.planUndo(repo, s0.commit, s1.commit);
        assert.equal(plan.conflicts.length, 0);
        assert.deepEqual(plan.files, [{ status: 'M', file: 'a.txt' }]);
        assert.match(plan.diff, /-turn one\n\+line 2/);
        assert.equal(r('a.txt'), lines(12, { 2: 'turn one', 8: 'turn two', 11: 'by hand' }), 'a preview changes nothing');
        const done = await T.applyUndo(repo, s0.commit, s1.commit, plan.base);
        assert.equal(r('a.txt'), lines(12, { 8: 'turn two', 11: 'by hand' }));
        assert.ok(done.recovery, 'a recovery point is saved first');
    });
    await step('an undo that overlaps a later edit stops with a conflict preview and changes nothing', async () => {
        const s0 = await T.snapshot(repo);
        w('a.txt', lines(12, { 5: 'turn three', 8: 'turn two', 11: 'by hand' }));
        const s1 = await T.snapshot(repo);
        w('a.txt', lines(12, { 5: 'edited again by hand', 8: 'turn two', 11: 'by hand' }));
        const before = r('a.txt');
        const plan = await T.planUndo(repo, s0.commit, s1.commit);
        assert.equal(plan.conflicts[0].file, 'a.txt');
        assert.match(plan.conflicts[0].preview, /<<<<<<<|=======/);
        await assert.rejects(T.applyUndo(repo, s0.commit, s1.commit, plan.base), /overlaps/);
        assert.equal(r('a.txt'), before);
        w('a.txt', lines(12, { 8: 'turn two', 11: 'by hand' }));
    });
    await step('a preview that went stale is refused', async () => {
        const s0 = await T.snapshot(repo);
        w('b.txt', 'keep\nturn\n');
        const s1 = await T.snapshot(repo);
        const plan = await T.planUndo(repo, s0.commit, s1.commit);
        w('a.txt', lines(12, { 8: 'turn two', 11: 'by hand', 12: 'another' }));
        await assert.rejects(T.applyUndo(repo, s0.commit, s1.commit, plan.base), /changed since the preview/);
        assert.equal(r('b.txt'), 'keep\nturn\n');
        w('b.txt', 'keep\n');
    });
    await step('staged edits stay staged through an undo', async () => {
        w('staged.txt', 'staged content\n');
        g('add', 'staged.txt');
        const s0 = await T.snapshot(repo);
        w('b.txt', 'keep\nbot\n');
        const s1 = await T.snapshot(repo);
        const plan = await T.planUndo(repo, s0.commit, s1.commit);
        await T.applyUndo(repo, s0.commit, s1.commit, plan.base);
        assert.equal(r('b.txt'), 'keep\n');
        assert.match(g('diff', '--cached', '--name-only'), /staged\.txt/);
        assert.equal(g('show', ':staged.txt'), 'staged content\n');
    });
    await step('deletes, renames, binary and new untracked files are put back', async () => {
        const s0 = await T.snapshot(repo);
        fs.rmSync(path.join(repo, 'gone.txt'));
        fs.renameSync(path.join(repo, 'moved.txt'), path.join(repo, 'renamed.txt'));
        fs.writeFileSync(path.join(repo, 'pic.bin'), Buffer.from([0, 1, 2, 255, 0, 9]));
        w('dir/new.txt', 'brand new\n');
        const s1 = await T.snapshot(repo);
        const plan = await T.planUndo(repo, s0.commit, s1.commit);
        assert.equal(plan.conflicts.length, 0);
        await T.applyUndo(repo, s0.commit, s1.commit, plan.base);
        assert.equal(r('gone.txt'), 'old\n');
        assert.equal(r('moved.txt'), 'moving\n');
        assert.ok(!fs.existsSync(path.join(repo, 'renamed.txt')) && !fs.existsSync(path.join(repo, 'pic.bin')) && !fs.existsSync(path.join(repo, 'dir/new.txt')));
    });
    await step('a recovery point puts the files back, saving the current ones first', async () => {
        const t = T.taskFor('c:1', 'Task');
        const rec = await T.saveRecovery(repo, 'c:1', 'test');
        w('b.txt', 'changed after\n');
        const out = await T.restoreRecovery(rec.id, 'c:1');
        assert.equal(r('b.txt'), 'keep\n');
        assert.ok(out.saved > rec.id);
        assert.ok(t.id);
    });
    await step('checks: green only on these exact files; no command is never green; old failures kept apart', async () => {
        const t = T.taskFor('c:2', 'Save once');
        g('add', '-A');
        g('commit', '-qm', 'base for checks');
        const base = g('rev-parse', 'HEAD').trim();
        w('flaky.sh', 'exit 1\n');
        g('add', 'flaky.sh');
        g('commit', '-qm', 'already broken'); // a failure that predates the task
        const start = g('rev-parse', 'HEAD').trim();
        T.setReqs(t.id, [{ text: 'File ok exists', cmd: 'test -f ok' }, { text: 'Old check', cmd: 'bash flaky.sh' }, { text: 'b.txt keeps its text', cmd: 'grep -q keep b.txt' }, { text: 'Looks right on a phone', cmd: '' }]);
        w('b.txt', 'broken by the task\n');
        let cur = (await T.snapshot(repo)).tree;
        let st = T.standing(t.id, cur);
        assert.equal(st.verified, false);
        assert.deepEqual(st.reqs.map((x) => x.state).sort(), ['manual', 'untested', 'untested', 'untested']);
        await T.runChecks(t.id, { cwd: repo, baseCommit: start });
        st = T.standing(t.id, cur);
        assert.equal(st.reqs.find((x) => x.cmd === 'grep -q keep b.txt').state, 'fail', 'passed at the start, fails now: a new failure');
        assert.equal(st.reqs[0].state, 'fail', 'new failures are listed first');
        assert.equal(st.reqs.find((x) => x.cmd === 'test -f ok').state, 'baseline-fail');
        w('b.txt', 'keep\n');
        assert.equal(st.reqs.find((x) => x.cmd === 'bash flaky.sh').state, 'baseline-fail', 'it failed on the starting revision too');
        w('ok', '');
        cur = (await T.snapshot(repo)).tree;
        assert.equal(T.standing(t.id, cur).reqs.find((x) => x.cmd === 'test -f ok').state, 'stale', 'a result for other files is not evidence');
        await T.runChecks(t.id, { cwd: repo, baseCommit: start });
        st = T.standing(t.id, cur);
        assert.equal(st.reqs.find((x) => x.cmd === 'test -f ok').state, 'pass');
        assert.equal(st.verified, false, 'a failing check keeps it unverified');
        T.setReqs(t.id, [{ text: 'Only a manual one', cmd: '' }]);
        assert.equal(T.standing(t.id, cur).verified, false, 'no command never produces green');
        await assert.rejects(T.runChecks(t.id, { cwd: repo, baseCommit: base }), /No requirement has a check command/);
    });
    await step('approval binds to the files and the checks; editing either voids it', async () => {
        const t = T.taskFor('c:3', 'Approve');
        T.setReqs(t.id, [{ text: 'File ok exists', cmd: 'test -f ok' }]);
        const cur = (await T.snapshot(repo)).tree;
        await assert.rejects(T.approve(t.id, repo, 'not-the-current-rev'), /changed since you looked/);
        assert.equal((await T.approve(t.id, repo, cur)).state, 'valid');
        w('ok', 'edited');
        const now = (await T.snapshot(repo)).tree;
        assert.equal(T.approval(t.id, now).state, 'stale');
        w('ok', '');
        assert.equal(T.approval(t.id, cur).state, 'valid', 'same files again, same revision');
        T.setReqs(t.id, [{ text: 'File ok exists', cmd: 'test -s ok' }]);
        assert.match(T.approval(t.id, cur).why, /requirements or their checks changed/);
        assert.match(T.prSummary(t.id, cur), /## Evidence/);
        assert.doesNotMatch(T.prSummary(t.id, cur), new RegExp(root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'no local paths in the PR text');
    });
    await step('after a restart the task is still there and a check cut off mid-run is interrupted, not failed', async () => {
        const t = T.taskFor('c:3');
        db.prepare("INSERT INTO code_checks (task, rev, cmd, ok) VALUES (?, 'x', 'sleep 9', NULL)").run(t.id);
        db.close();
        const db2 = new DatabaseSync(path.join(root, 'test.db'));
        T.initTasks(db2);
        assert.equal(T.taskFor('c:3').title, 'Approve');
        T.setReqs(t.id, [{ text: 'Slow one', cmd: 'sleep 9' }]);
        const st = T.standing(t.id, 'x');
        assert.equal(st.reqs[0].state, 'interrupted');
        assert.equal(st.verified, false);
        assert.equal(st.counts.fail, 0);
        db2.prepare("INSERT INTO code_checks (task, rev, cmd, ok, out) VALUES (?, 'x', 'sleep 9', 1, 'saved before')").run(t.id);
        assert.equal(T.standing(t.id, 'x').reqs[0].state, 'pass', 'results from before the Checks module still count');
        assert.equal(db2.prepare("SELECT version FROM schema_versions WHERE name='codetask'").get().version, 3);
        db2.close();
    });
    await step('mutations on one folder run one at a time', async () => {
        const order = [];
        await Promise.all([T.serial(repo, async () => { order.push('a1'); await new Promise((s) => setTimeout(s, 30)); order.push('a2'); }), T.serial(repo, async () => { order.push('b'); })]);
        assert.deepEqual(order, ['a1', 'a2', 'b']);
        assert.equal(execFileSync('git', ['worktree', 'list'], { cwd: repo, encoding: 'utf8' }).trim().split('\n').length, 1, 'disposable worktrees are cleaned up');
    });
    console.log(`Code tasks: ${pass} passed`);
}
finally {
    fs.rmSync(root, { recursive: true, force: true });
}
