// Generated from src/test/checks.mts by npm run build. Edit the TypeScript source.
// The Checks module through its interface: outcomes, one at a time per folder, sharing, withdrawing, time limits,
// left-over background processes, disposable copies, secrets and restarts. Throwaway repositories only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { initChecks, lookup, request, runningIn, settled, withdraw } from '../checks.js';
import { serial } from '../revisions.js';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-checks-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, f) => { for (let i = 0; i < 200; i++) {
    if (f())
        return;
    await sleep(25);
} assert.fail('never happened: ' + what); };
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }).trim();
let n = 0;
function repo() {
    const dir = path.join(root, 'repo' + ++n);
    fs.mkdirSync(dir);
    git(dir, 'init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'start');
    return dir;
}
const log = (name) => path.join(root, name);
const count = (name) => (fs.existsSync(log(name)) ? fs.readFileSync(log(name), 'utf8').trim().split('\n').length : 0);
const alive = (pid) => { try {
    return !/^\d+ \(.*\) Z/.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8'));
}
catch {
    return false;
} };
const file = path.join(root, 'test.db');
const db = new DatabaseSync(file);
initChecks(db);
const tests = [
    ['passes, fails, records the files and hides secrets', async () => {
            const dir = repo();
            const [a, b] = request({ folder: dir, cmds: ['grep -q one a.txt', 'echo "password=hunter2hunter2"; exit 3'] });
            assert.equal(lookup(a)?.state, 'waiting');
            const x = await settled(a), y = await settled(b);
            assert.deepEqual([x.state, x.code, x.moved, x.rev], ['passed', 0, false, git(dir, 'rev-parse', 'HEAD^{tree}')]);
            assert.deepEqual([y.state, y.code], ['failed', 3]);
            assert.doesNotMatch(y.out, /hunter2/);
            assert.equal(lookup(999_999), null);
            assert.equal(withdraw(a), false, 'a finished check stays as it is');
        }],
    ['the server environment stays out unless it is passed in', async () => {
            process.env.NIMBUS_TEST_SECRET = 'x';
            const [a] = request({ folder: repo(), cmds: ['test -z "$NIMBUS_TEST_SECRET"'] });
            assert.equal((await settled(a)).state, 'passed');
        }],
    ['one at a time in a folder, side by side in different ones; other folder work waits too', async () => {
            const dir = repo(), other = repo();
            const [a, b] = request({ folder: dir, cmds: ['sleep 0.6', 'true'] }), [c] = request({ folder: other, cmds: ['sleep 0.1'] });
            await until('first running', () => lookup(a)?.state === 'running');
            assert.equal(lookup(b)?.state, 'waiting');
            assert.equal(runningIn(dir), 'sleep 0.6');
            let undone = false;
            const undo = serial(dir, async () => { undone = true; });
            await settled(c);
            assert.equal(lookup(a)?.state, 'running');
            assert.equal(undone, false);
            await settled(b);
            await undo;
            assert.equal(runningIn(dir), null);
        }],
    ['a run still going is shared when the files are the same', async () => {
            const dir = repo(), cmd = `echo x >> ${log('shared')}; sleep 1`;
            const [a] = request({ folder: dir, cmds: [cmd] });
            await until('running', () => lookup(a)?.state === 'running');
            const [b] = request({ folder: dir, cmds: [cmd] });
            await until('joined', () => lookup(b)?.state === 'running');
            assert.equal((await settled(a)).state, 'passed');
            assert.equal((await settled(b)).state, 'passed');
            assert.equal(count('shared'), 1);
            const [c] = request({ folder: dir, cmds: [cmd] });
            await settled(c);
            assert.equal(count('shared'), 2, 'a finished pass is never reused');
        }],
    ['changed files, or another environment, get a run of their own', async () => {
            const dir = repo(), cmd = `echo x >> ${log('changed')}; sleep 0.7; grep -q one a.txt`;
            const [a] = request({ folder: dir, cmds: [cmd] });
            await until('running', () => lookup(a)?.state === 'running');
            fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
            const [b] = request({ folder: dir, cmds: [cmd] });
            const [c] = request({ folder: dir, cmds: [cmd], env: { PATH: process.env.PATH, X: '1' } });
            const first = await settled(a), second = await settled(b);
            await settled(c);
            assert.equal(first.moved, true);
            assert.equal(second.moved, false);
            assert.notEqual(first.rev, second.rev);
            assert.equal(second.state, 'failed');
            assert.equal(count('changed'), 3);
        }],
    ['withdrawing one caller leaves the other; the last one stops everything it started', async () => {
            const dir = repo(), cmd = `echo begun; sleep 30 & echo $! > ${log('pid')}; wait`;
            const [a] = request({ folder: dir, cmds: [cmd] });
            await until('child', () => count('pid') && lookup(a)?.state === 'running');
            const [b] = request({ folder: dir, cmds: [cmd] });
            await until('joined', () => lookup(b)?.state === 'running');
            const pid = Number(fs.readFileSync(log('pid'), 'utf8')), t0 = Date.now();
            assert.equal(withdraw(a), true);
            const gone = await settled(a);
            assert.equal(gone.state, 'cancelled');
            assert.match(gone.out, /begun/);
            await sleep(100);
            assert.equal(lookup(b)?.state, 'running');
            assert.ok(alive(pid));
            withdraw(b);
            await until('child stopped', () => !alive(pid));
            const [c] = request({ folder: dir, cmds: ['true'] });
            assert.equal((await settled(c)).state, 'passed');
            assert.ok(Date.now() - t0 < 10_000);
        }],
    ['asking again right after withdrawing starts afresh instead of joining the run being stopped', async () => {
            const dir = repo(), cmd = 'sleep 0.5';
            const [a] = request({ folder: dir, cmds: [cmd] });
            await until('running', () => lookup(a)?.state === 'running');
            withdraw(a);
            const [b] = request({ folder: dir, cmds: [cmd] });
            assert.equal((await settled(b)).state, 'passed');
        }],
    ['a waiting check can be withdrawn and never runs', async () => {
            const dir = repo();
            const [a, b] = request({ folder: dir, cmds: ['sleep 0.4', `echo x >> ${log('never')}`] });
            withdraw(b);
            await settled(a);
            await sleep(200);
            assert.equal(lookup(b)?.state, 'cancelled');
            assert.equal(count('never'), 0);
        }],
    ['a hung check stops at its time limit, children included', async () => {
            const [a] = request({ folder: repo(), cmds: [`sleep 30 & echo $! > ${log('hung')}; wait`], timeout: 500 });
            const r = await settled(a);
            assert.equal(r.state, 'failed');
            assert.match(r.out, /time limit/);
            assert.ok(r.secs < 5);
            await until('child stopped', () => !alive(Number(fs.readFileSync(log('hung'), 'utf8'))));
        }],
    ['something left in the background does not keep a finished check open', async () => {
            const [a] = request({ folder: repo(), cmds: ['sleep 30 & exit 0'] });
            const r = await settled(a);
            assert.equal(r.state, 'passed');
            assert.ok(r.secs < 10);
        }],
    ['a saved revision runs in one disposable copy, in order, without touching the folder', async () => {
            const dir = repo(), commit = git(dir, 'rev-parse', 'HEAD');
            fs.writeFileSync(path.join(dir, 'a.txt'), 'edited\n');
            const ids = request({ folder: dir, commit, cmds: ['grep -q one a.txt && echo built > out.txt', 'grep -q built out.txt'] });
            for (const id of ids) {
                const r = await settled(id);
                assert.equal(r.state, 'passed');
                assert.equal(r.rev, git(dir, 'rev-parse', 'HEAD^{tree}'));
            }
            await until('copy removed', () => git(dir, 'worktree', 'list').split('\n').length === 1);
            assert.ok(!fs.existsSync(path.join(dir, 'out.txt')));
            const [bad] = request({ folder: dir, commit: 'nope', cmds: ['true'] });
            assert.equal((await settled(bad)).state, 'failed');
        }],
    ['listeners hear about start and finish', async () => {
            const seen = [];
            let id = 0;
            [id] = request({ folder: repo(), cmds: ['true'], onChange: () => seen.push(lookup(id)?.state) });
            await settled(id);
            assert.deepEqual(seen, ['running', 'passed']);
        }],
];
try {
    // Each uses folders of its own, so they can all run together.
    const failed = (await Promise.all(tests.map(async ([name, fn]) => { try {
        await fn();
        console.log('  ok  ', name);
        return 0;
    }
    catch (e) {
        console.error('  FAIL', name, e);
        return 1;
    } }))).filter(Boolean).length;
    assert.equal(failed, 0);
    const at = Date.now();
    for (const s of ['running', 'waiting', 'passed'])
        db.prepare("INSERT INTO checks (cmd, folder, state, at) VALUES (?, '/x', ?, ?)").run('was ' + s, s, at);
    db.close();
    const again = new DatabaseSync(file);
    initChecks(again);
    assert.deepEqual(again.prepare("SELECT state FROM checks WHERE folder='/x' ORDER BY id").all().map((r) => r.state), ['interrupted', 'interrupted', 'passed']);
    again.close();
    console.log('  ok   a restart leaves unfinished checks interrupted, neither passed nor failed');
    console.log(`Checks: ${tests.length + 1} passed`);
}
finally {
    fs.rmSync(root, { recursive: true, force: true });
}
