// Generated from src/test/codeteam.mts by npm run build. Edit the TypeScript source.
// Phases 3–5 release gates (codeteam.js), all on throwaway repositories:
// compare from one checkpoint with unknown cost kept unknown and optional blinding; combine chosen hunks with
// provenance and fresh checks; cancel keeps evidence; collisions (files, symbols, schema, trial merge + checks);
// handoff respects local-only; decisions by file; rules only after confirmation; editions with privacy block,
// no source ancestry, idempotent rebuild and push.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import * as T from '../codetask.js';
import * as C from '../codeteam.js';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-team-'));
const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: ENV }).trim();
const w = (dir, f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); };
let pass = 0;
const step = async (name, fn) => { await fn(); pass++; console.log('  ok  ', name); };
try {
    const db = new DatabaseSync(':memory:');
    T.initTasks(db);
    C.initTeam(db);
    const repo = path.join(root, 'app');
    fs.mkdirSync(repo);
    g(repo, 'init', '-q', '-b', 'main');
    const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i}`).join('\n') + '\n';
    w(repo, 'a.txt', lines(30));
    w(repo, 'b.txt', lines(30));
    w(repo, 'lib.js', 'export function total(x) { return x; }\n');
    g(repo, 'add', '-A');
    g(repo, 'commit', '-qm', 'base');
    const base = g(repo, 'rev-parse', 'HEAD');
    const branch = (name, edits) => { g(repo, 'checkout', '-q', '-b', name, base); for (const [f, t] of edits)
        w(repo, f, t); g(repo, 'add', '-A'); g(repo, 'commit', '-qm', name); const c = g(repo, 'rev-parse', 'HEAD'); g(repo, 'checkout', '-q', 'main'); return c; };
    const one = branch('one', [['a.txt', lines(30).replace('line 2\n', 'ONE fixed top\n')], ['b.txt', lines(30).replace('line 25\n', 'ONE bottom\n')]]);
    const two = branch('two', [['a.txt', lines(30).replace('line 27\n', 'TWO fixed end\n')]]);
    const task = T.taskFor('t:1', 'x').id;
    const cmds = ['grep -q fixed a.txt'];
    await step('compare: same checkpoint, same checks, unknown cost stays unknown, blind hides names', async () => {
        const r = await C.compare(task, repo, base, [{ name: 'Claude', commit: one, cost: 0.12 }, { name: 'Codex', commit: two }], cmds, { blind: true });
        assert.equal(r.state, 'done');
        assert.deepEqual(r.rows.map((x) => x.name), ['A', 'B']);
        assert.equal(r.rows[0].commit, undefined);
        assert.equal(r.rows[1].cost, null);
        assert.equal(r.rows[0].passed, 1);
        assert.deepEqual(C.comparison(r.id, true).rows.map((x) => x.name), ['Claude', 'Codex']);
        const other = g(repo, 'commit-tree', g(repo, 'rev-parse', `${base}^{tree}`), '-m', 'orphan');
        await assert.rejects(C.compare(task, repo, base, [{ name: 'x', commit: one }, { name: 'y', commit: other }], cmds), /same checkpoint/);
    });
    await step('combine: chosen hunks from both, provenance kept, checks rerun on the result', async () => {
        const h1 = (await C.hunksOf(repo, base, one, 'Claude')).filter((h) => h.file === 'a.txt');
        const h2 = await C.hunksOf(repo, base, two, 'Codex');
        const r = await C.combine(task, repo, base, [{ name: 'Claude', commit: one, hunks: h1.map((h) => h.id) }, { name: 'Codex', commit: two, hunks: h2.map((h) => h.id) }], ['grep -q "ONE fixed top" a.txt && grep -q "TWO fixed end" a.txt && ! grep -q "ONE bottom" b.txt']);
        assert.equal(r.state, 'passed', JSON.stringify(r));
        assert.deepEqual(r.provenance.map((p) => p.from), ['Claude', 'Codex']);
        assert.match(g(repo, 'log', '-1', '--format=%B', r.commit), /Nimbus-From: a.txt .* Codex/);
        const failing = await C.combine(task, repo, base, [{ name: 'Codex', commit: two, hunks: h2.map((h) => h.id) }], ['grep -q "ONE fixed top" a.txt']);
        assert.equal(failing.state, 'failed', 'a parent passing proves nothing about the combination');
        assert.equal(g(repo, 'status', '--porcelain'), '');
        assert.equal(g(repo, 'worktree', 'list').split('\n').length, 1);
    });
    await step('cancel stops the running command and keeps what finished', async () => {
        const p = C.compare(task, repo, base, [{ name: 'a', commit: one }, { name: 'b', commit: two }], ['true', 'sleep 30']);
        await new Promise((r) => setTimeout(r, 1500));
        const id = Number(db.prepare("SELECT max(id) AS m FROM code_compares WHERE kind='compare'").get().m);
        const t0 = Date.now();
        assert.ok(C.cancel(id));
        const r = await p;
        assert.ok(Date.now() - t0 < 10_000);
        assert.equal(r.state, 'cancelled');
        assert.equal(r.rows[0].checks[0].ok, true);
        assert.equal(r.rows[0].checks[1].cancelled, true);
    });
    await step('a compare cut off by a restart is interrupted; results saved before the Checks module still show', async () => {
        const add = (state, data) => Number(db.prepare("INSERT INTO code_compares (task, kind, state, data) VALUES (?, 'compare', ?, ?)").run(task, state, JSON.stringify(data)).lastInsertRowid);
        const cut = add('running', { rows: [] }), old = add('done', { rows: [{ name: 'x', checks: [{ cmd: 'true', ok: true, out: 'saved before' }] }] });
        C.initTeam(db);
        assert.equal(C.comparison(cut).state, 'interrupted');
        assert.equal(C.comparison(old).rows[0].checks[0].out, 'saved before');
    });
    await step('collisions: shared file, symbol and schema found; conflicting merge is high risk', async () => {
        const x = branch('x', [['lib.js', 'export function total(x) { return x * 2; }\n'], ['db/schema.sql', 'create table a(id int);\n']]);
        const y = branch('y', [['lib.js', 'export function total(x) { return x + 1; }\n'], ['db/migrations/2.sql', 'alter table a add b int;\n']]);
        const z = branch('z', [['use.js', "import { total } from './lib.js';\nconsole.log(total(2));\n"]]);
        const pairs = await C.predictCollisions(repo, base, [{ name: 'x', commit: x }, { name: 'y', commit: y }, { name: 'z', commit: z }], ['test -f lib.js']);
        const xy = pairs.find((p) => p.a === 'x' && p.b === 'y'), xz = pairs.find((p) => p.a === 'x' && p.b === 'z');
        assert.equal(xy.risk, 'high');
        assert.deepEqual(xy.conflicts, ['lib.js']);
        assert.equal(xy.schema, true);
        assert.equal(xz.mergesCleanly, true);
        assert.ok(xz.symbols.includes('total'));
        assert.equal(xz.risk, 'medium');
        assert.equal(xz.checks[0].ok, true);
    });
    await step('permitted paths and local-only handoff', async () => {
        assert.deepEqual(await C.outOfBounds(repo, base, one, ['a.txt']), ['b.txt']);
        assert.ok(C.matchAny('src/x/y.ts', ['src/**/*.ts']) && !C.matchAny('test/y.ts', ['src/']));
        const link = C.linkTask({ task, mission: 7, depends: [], paths: ['src/'], cmds: [], budget: 2, localOnly: true });
        const b = { title: 'Fix', request: 'Fix it. token=abcd1234secret', reqs: [{ text: 'tests pass', state: 'fail' }], files: ['a.txt'], decisions: [], failing: [{ cmd: 'npm test', out: 'api_key: sk-abcdefghijklmnop' }], link };
        const cloud = C.handoff({ ...b, to: { provider: 'codex', local: false } });
        assert.equal(cloud.blocked, true);
        assert.ok(!cloud.text.includes('abcd1234secret') && !cloud.text.includes('sk-abcdefghijklmnop'));
        const local = C.handoff({ ...b, to: { provider: 'local', local: true } });
        assert.equal(local.blocked, false);
        assert.deepEqual(local.leaves, []);
    });
    await step('decisions are found by file; rules apply only once confirmed', async () => {
        C.addDecision(task, { text: 'Keep dates in UTC', why: 'reports compare across zones', files: ['src/dates/'], rev: 'abc' });
        assert.equal(C.decisionsFor('src/dates/fmt.ts')[0].text, 'Keep dates in UTC');
        assert.equal(C.decisionsFor('src/other.ts').length, 0);
        C.recordCorrection(1, 'Use tabs for indentation in Makefiles');
        C.recordCorrection(2, 'please use tabs for Makefiles indentation');
        C.recordCorrection(3, 'Rename the button');
        const s = C.suggestRules();
        assert.equal(s.length, 1);
        assert.equal(s[0].state, 'suggested');
        assert.deepEqual(C.confirmedRules(), []);
        C.setRule(s[0].id, 'confirmed');
        assert.equal(C.confirmedRules().length, 1);
        assert.ok(!C.guidanceFor('t:1').includes('Rename the button'));
        const gd = C.guidanceFor('t:1');
        assert.match(gd, /tabs/i);
        assert.match(gd, /Only change files matching: src\//);
        assert.match(gd, /Keep dates in UTC/);
    });
    await step('editions: private content blocked, no source ancestry, rebuild is a no-op, push is idempotent', async () => {
        w(repo, 'src/app.js', 'const NAME = "Acme Private";\n');
        w(repo, 'fixtures/private/users.json', '[]');
        w(repo, 'notes.txt', 'INTERNAL-ONLY plan\n');
        g(repo, 'add', '-A');
        g(repo, 'commit', '-qm', 'more');
        const pub = path.join(root, 'pub'), bare = path.join(root, 'pub.git');
        g(root, 'init', '-q', '--bare', bare);
        fs.mkdirSync(pub);
        g(pub, 'init', '-q', '-b', 'main');
        w(pub, 'LICENSE', 'MIT\n');
        g(pub, 'add', '-A');
        g(pub, 'commit', '-qm', 'public base');
        const pubBase = g(pub, 'rev-parse', 'HEAD');
        let e = C.saveEdition(C.cleanEdition({ name: 'public', dest: pub, branch: 'main', remote: bare, include: ['**'], exclude: [], replacements: [{ from: 'Acme Private', to: 'Example' }], privateMarkers: ['INTERNAL-ONLY'], checks: ['grep -q Example src/app.js'] }));
        const blocked = await C.buildEdition(repo, 'main', e);
        assert.equal(blocked.ok, false);
        assert.ok(blocked.blocked.some((b) => b.startsWith('fixtures/private/')));
        assert.ok(blocked.blocked.some((b) => b.startsWith('notes.txt')));
        assert.equal(g(pub, 'rev-parse', 'main'), pubBase, 'nothing was written');
        e = C.saveEdition({ ...e, exclude: ['fixtures/', 'notes.txt'] });
        const r = await C.buildEdition(repo, 'main', e);
        assert.equal(r.ok, true, JSON.stringify(r));
        assert.equal(g(pub, 'rev-parse', `${r.commit}^`), pubBase, 'built on the public base');
        assert.equal(fs.readFileSync(path.join(pub, 'src/app.js'), 'utf8'), 'const NAME = "Example";\n');
        assert.ok(!g(pub, 'rev-list', '--all').includes(base));
        assert.throws(() => g(pub, 'cat-file', '-t', base));
        assert.ok(!fs.existsSync(path.join(pub, 'LICENSE')), 'the edition is exactly the chosen files');
        const again = await C.buildEdition(repo, 'main', e);
        assert.equal(again.unchanged, true);
        assert.equal(again.commit, r.commit);
        const p1 = await C.pushEdition(e);
        assert.equal(p1.ok, true);
        assert.equal(g(bare, 'rev-parse', 'main'), r.commit);
        const p2 = await C.pushEdition(e);
        assert.equal(p2.already, true);
    });
    console.log(`Code team: ${pass} passed`);
}
finally {
    fs.rmSync(root, { recursive: true, force: true });
}
