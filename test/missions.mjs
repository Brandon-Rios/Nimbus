// Generated from src/test/missions.mts by npm run build. Edit the TypeScript source.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGate } from '../gate.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-missions-'));
process.env.NIMBUS_DATA = dir;
process.env.NIMBUS_CODE_DIR = path.join(dir, 'code');
try {
    const { q } = await import('../db.js');
    const { advance, createMission, parsePlan, registerMissions } = await import('../missions.js');
    const { recoverQueue } = await import('../recovery.js');
    const team = ['One', 'Two', 'Three'].map((name) => q('INSERT INTO bots(name) VALUES (?)').run(name).lastInsertRowid);
    const base = {
        team,
        goal: 'Build sample',
        minutes: 20,
        cap: 0,
        kind: 'plan',
        mode: 'ask',
        route: 'default',
        review: true,
        repair: true,
    };
    const plan = JSON.stringify([
        { bot: team[0], title: 'First' },
        { bot: team[1], title: 'Second' },
        { bot: team[1], title: 'Third', deps: [1, 2] },
    ]);
    assert.throws(() => parsePlan('[{"title":"x","bot":1,"deps":[1]}]', team));
    assert.throws(() => parsePlan('[{"title":"x","bot":999}]', team));
    assert.throws(() => createMission({ ...base, route: 'local' }));
    const calls = [], stopped = [];
    const api = {
        runBot(job) {
            calls.push(job);
            return q("INSERT INTO runs(bot_id,thread,status,source) VALUES (?,?,'running',?)").run(job.botId, job.thread, job.source).lastInsertRowid;
        },
        stopRun: (id) => stopped.push(id),
        body: async (b) => b,
        json: (res, status, data) => Object.assign(res, { status, data }),
    };
    const routes = {};
    // This test moves missions along itself. The module's own timer would do the same to the saved copies, and both would start tests.
    const every = globalThis.setInterval;
    globalThis.setInterval = (() => ({ unref() { } }));
    registerMissions((method, url, fn) => (routes[method + url] = fn), api);
    globalThis.setInterval = every;
    const resume = async (m) => {
        const res = {};
        await routes['POST/api/missions']({ id: m.id, state: m.state, action: 'resume' }, res);
        assert.equal(res.status, 200);
        return res.data;
    };
    function finish(s, text, status = 'done', reason = null) {
        q('UPDATE runs SET status=?,cost_usd=.2,fail_reason=? WHERE id=?').run(status, reason, s.run);
        q("INSERT INTO messages(thread,run_id,author,kind,body) VALUES (?,?,?,'text',?)").run(s.thread, s.run, String(s.bot), text);
    }
    let m = createMission(base);
    const tick = () => advance(m, api);
    tick();
    assert.match(calls[0].source, /^mission:off:/);
    finish(m.steps[0], plan);
    tick();
    tick();
    assert.equal(m.state, 'proposed');
    assert.equal(calls.length, 1);
    // Persist the result just as the scheduler does.
    const persist = () => q('UPDATE missions SET state=?, data=? WHERE id=?').run(m.state, JSON.stringify(m), m.id);
    persist();
    m = await resume(m);
    tick();
    assert.deepEqual(m.steps.map((s) => s.status), ['running', 'running', 'waiting']);
    finish(m.steps[0], 'evidence\nCOMPLETE');
    tick();
    persist();
    recoverQueue();
    m = JSON.parse(q('SELECT data FROM missions WHERE id=?').get(m.id).data);
    tick();
    assert.equal(m.state, 'blocked');
    assert.equal(calls.length, 3);
    persist();
    m = await resume(m);
    tick();
    assert.equal(m.steps[0].attempts, 1);
    assert.equal(m.steps[1].attempts, 2);
    finish(m.steps[1], 'COMPLETE');
    tick();
    assert.match(calls.at(-1).prompt, /evidence/);
    finish(m.steps[2], 'COMPLETE');
    tick();
    assert.equal(calls.at(-1).botId, team[2]);
    finish(m.steps.at(-1), 'FAIL');
    tick();
    assert.equal(m.repaired, true);
    finish(m.steps.at(-1), 'COMPLETE');
    tick();
    finish(m.steps.at(-1), 'PASS');
    tick();
    assert.equal(m.state, 'done');
    m = createMission({ ...base, kind: 'compare', expected: '42', cap: 0.1 });
    tick();
    finish(m.steps[0], '42');
    tick();
    assert.equal(m.state, 'limit');
    assert.equal(m.steps[0].pass, true);
    m = createMission({ ...base, kind: 'direct' });
    tick();
    finish(m.steps[0], '', 'error', 'rate_limit');
    tick();
    assert.equal(m.state, 'blocked');
    m = createMission({ ...base, kind: 'compare' });
    tick();
    finish(m.steps[0], '', 'error', 'rate_limit');
    tick();
    assert.ok(m.steps[0].after > Date.now());
    m.start = 0;
    tick();
    assert.equal(stopped.length, 2);
    assert.throws(() => createMission({ ...base, kind: 'direct', mode: 'off', verify: 'npm test' }));
    for (const state of ['done', 'error']) {
        m = createMission({ ...base, kind: 'direct', verify: 'npm test', review: false });
        tick();
        const s = m.steps[0];
        q("INSERT INTO messages(thread,run_id,author,kind,body) VALUES (?,?,?,'trace',?)").run(s.thread, s.run, String(s.bot), JSON.stringify({ steps: [{ tool: 'Bash', cmd: 'npm test', state }] }));
        finish(s, 'COMPLETE');
        tick();
        assert.equal(m.state, state === 'done' ? 'done' : 'blocked');
    }
    const gate = createGate({
        nimbusDir: dir,
        ownDir: () => dir + '/one',
        trusted: () => false,
        journal() { },
        ask: () => 42,
        planAllows: () => false,
        autoApprove: () => ({ allow: false }),
        runStatus: () => "running",
    });
    const decide = async (mode, tool) => (await gate.decide({ id: 1, approval_rules: [], allow_rules: [] }, { id: 1, thread: 'test', source: 'mission:' + mode }, tool, {}))
        .decision;
    assert.equal(await decide('off', 'Read'), 'deny');
    assert.equal(await decide('observe', 'Write'), 'deny');
    assert.equal(await decide('ask', 'Read'), 'ask');
    {
        // Crash after runBot inserted a run but before the mission saved it: adopt, never redispatch.
        const m = createMission({ ...base, kind: 'direct', review: false, repair: false });
        let crashed = 0;
        const crashing = { ...api, runBot(job) { api.runBot(job); crashed++; throw Error('crash'); } };
        assert.throws(() => advance(m, crashing));
        const saved = JSON.parse(q('SELECT data FROM missions WHERE id=?').get(m.id).data);
        assert.equal(saved.steps[0].status, 'starting');
        const before = calls.length;
        advance(saved, api);
        assert.equal(calls.length, before, 'no duplicate dispatch');
        assert.equal(saved.steps[0].status, 'running');
        assert.ok(saved.steps[0].run);
        // No run created at all: stop for review.
        const lost = { ...saved, steps: [{ ...saved.steps[0], status: 'starting', thread: 't:999999', run: 0 }] };
        advance(lost, api);
        assert.equal(lost.steps[0].status, 'blocked');
        assert.equal(lost.state, 'blocked');
        // Deleting the chat drops the copied report.
        const { forgetMissionThreads } = await import('../threads.js');
        saved.steps[0].result = 'secret report';
        q('UPDATE missions SET data=? WHERE id=?').run(JSON.stringify(saved), m.id);
        forgetMissionThreads([saved.steps[0].thread]);
        const after = JSON.parse(q('SELECT data FROM missions WHERE id=?').get(m.id).data);
        assert.equal(after.steps[0].result, undefined);
        assert.equal(after.steps[0].deleted, true);
    }
    {
        // Codex/Gemini: only modes the CLI enforces; never weaken "tools off" for planners or reviewers.
        const { buildCommand, missionSupports } = await import('../providers.js');
        const cx = Number(q("INSERT INTO bots(name,provider) VALUES ('Cx','openai')").run().lastInsertRowid);
        const gm = Number(q("INSERT INTO bots(name,provider) VALUES ('Gm','gemini')").run().lastInsertRowid);
        assert.ok(!missionSupports('openai', 'off') && !missionSupports('gemini', 'ask'));
        assert.throws(() => createMission({ ...base, team: [cx, team[0]], kind: 'plan', mode: 'observe', review: false }), /tools off/);
        assert.throws(() => createMission({ ...base, team: [team[0], cx], kind: 'plan', mode: 'ask', review: false }), /access mode/);
        assert.throws(() => createMission({ ...base, team: [gm], kind: 'compare', mode: 'observe', review: false }), /tools off/);
        const cmd = buildCommand('openai', { prompt: 'x', cwd: '/tmp', missionMode: 'observe' });
        assert.equal(cmd.args[cmd.args.indexOf('-s') + 1], 'read-only');
        const g = buildCommand('gemini', { prompt: 'x', cwd: '/tmp', missionMode: 'observe' });
        assert.equal(g.args[g.args.indexOf('--mode') + 1], 'plan');
        assert.ok(!g.args.includes('--disable-slash-commands'));
        assert.throws(() => buildCommand('gemini', { prompt: 'x', cwd: '/tmp', networkOff: true }), /network off/);
        assert.throws(() => buildCommand('openai', { prompt: 'x', cwd: '/tmp', missionMode: 'off' }));
        const k = buildCommand('grok', { prompt: 'x', cwd: '/tmp', missionMode: 'observe', boxed: true });
        assert.equal(k.args[k.args.indexOf('--tools') + 1], 'read_file,grep,list_dir');
        assert.ok(!k.args.includes('--always-approve') && !missionSupports('grok', 'off') && !missionSupports('grok', 'ask'));
        assert.throws(() => buildCommand('grok', { prompt: 'x', cwd: '/tmp', networkOff: true }), /network off/);
    }
    {
        // Server-side checks gate COMPLETE: file, loopback health, and refusals for unsafe inputs.
        const http = await import('node:http');
        let healthy = 500;
        const srv = http.createServer((req, res) => res.writeHead(healthy).end()).listen(0, '127.0.0.1');
        await new Promise((r) => srv.once('listening', r));
        const url = 'http://127.0.0.1:' + srv.address().port + '/health';
        assert.throws(() => createMission({ ...base, kind: 'direct', review: false, health: 'http://example.com/' }), /loopback/);
        assert.throws(() => createMission({ ...base, kind: 'direct', review: false, files: '../etc/passwd' }), /inside/);
        assert.throws(() => createMission({ ...base, kind: 'direct', review: false, tests: true }), /code project/);
        const v = createMission({ ...base, kind: 'direct', review: false, files: 'out.txt', health: url });
        const go = async () => { advance(v, api); await new Promise((r) => setTimeout(r, 150)); advance(v, api); };
        advance(v, api);
        finish(v.steps[0], 'did it\nCOMPLETE');
        await go();
        assert.equal(v.steps[0].status, 'blocked');
        assert.match(v.steps[0].reason, /file out\.txt.*health/);
        const { botDir } = await import('../db.js');
        fs.writeFileSync(path.join(botDir(team[0]), 'out.txt'), 'x');
        healthy = 200;
        q('UPDATE missions SET state=?,data=? WHERE id=?').run(v.state, JSON.stringify(v), v.id);
        const again = await resume(v);
        advance(again, api);
        assert.match(calls.at(-1).prompt, /serverChecks/);
        finish(again.steps[0], 'fixed\nCOMPLETE');
        advance(again, api);
        assert.equal(again.steps[0].status, 'verifying');
        await new Promise((r) => setTimeout(r, 150));
        advance(again, api);
        assert.equal(again.steps[0].status, 'done');
        assert.ok(again.steps[0].evidence.every((x) => x.ok));
        advance(again, api);
        assert.equal(again.state, 'done');
        srv.close();
    }
    {
        // Code project, isolated branches: setup, test gate, artifacts handed to the dependent step.
        const { execFileSync } = await import('node:child_process');
        const repo = path.join(dir, 'code', 'demo');
        fs.mkdirSync(repo, { recursive: true });
        const g = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: repo });
        g('init', '-q', '-b', 'main');
        fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ scripts: { test: `echo run >> "${path.join(dir, 'test-runs')}"; sleep 1; test -f done.txt` } }));
        g('add', '.');
        g('commit', '-qm', 'init');
        const pid = Number(q("INSERT INTO projects(name,kind,repo) VALUES ('Demo','code','demo')").run().lastInsertRowid);
        const iso = createMission({ ...base, kind: 'plan', review: false, mode: 'normal', project: pid, workspace: 'isolated', tests: true });
        advance(iso, api);
        finish(iso.steps[0], JSON.stringify([{ bot: team[0], title: 'Build' }, { bot: team[1], title: 'Use', deps: [1] }]));
        advance(iso, api);
        q('UPDATE missions SET state=?,data=? WHERE id=?').run(iso.state, JSON.stringify(iso), iso.id);
        const run = await resume(iso);
        advance(run, api);
        assert.equal(run.steps[0].status, 'preparing');
        for (let i = 0; i < 50 && run.steps[0].status === 'preparing'; i++) {
            await new Promise((r) => setTimeout(r, 100));
            advance(run, api);
        }
        assert.equal(run.steps[0].status, 'running');
        const { threadCode } = await import('../code.js');
        const wt = threadCode(run.steps[0].thread).cwd;
        assert.ok(wt.includes('.branches') && wt.startsWith(path.join(dir, 'code')));
        fs.writeFileSync(path.join(wt, 'done.txt'), 'ok');
        execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '.'], { cwd: wt });
        execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'work'], { cwd: wt });
        finish(run.steps[0], 'built\nCOMPLETE');
        advance(run, api);
        assert.equal(run.steps[0].status, 'verifying');
        for (let i = 0; i < 100 && run.steps[0].status === 'verifying'; i++) {
            await new Promise((r) => setTimeout(r, 100));
            advance(run, api);
        }
        assert.equal(run.steps[0].status, 'done', JSON.stringify(run.steps[0].evidence));
        // Tests slower than a scheduler tick run once; later ticks wait for them instead of starting them again.
        assert.equal(fs.readFileSync(path.join(dir, 'test-runs'), 'utf8').trim().split('\n').length, 1);
        assert.deepEqual(run.steps[0].artifacts.files, ['done.txt']);
        {
            // The Tests panel shows the same check, and says so when a restart cut it off.
            const { info } = await import('../code.js');
            const last = (await info(run.steps[0].thread)).test.last;
            assert.deepEqual([last.state, last.ok, last.running, last.moved], ['passed', true, false, false]);
            q("UPDATE checks SET state='interrupted' WHERE id=(SELECT check_id FROM code_tests WHERE thread=?)").run(run.steps[0].thread);
            const cut = (await info(run.steps[0].thread)).test.last;
            assert.deepEqual([cut.state, cut.ok, cut.running], ['interrupted', false, false]);
        }
        {
            // A task that waits for its tests: what a restart, moving files and cancelling do to it.
            const slow = (name, test) => {
                const at = path.join(dir, 'code', name);
                fs.mkdirSync(at);
                const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: at });
                git('init', '-q', '-b', 'main');
                fs.writeFileSync(path.join(at, 'x'), '');
                git('add', '.');
                git('commit', '-qm', 'i');
                const p = Number(q("INSERT INTO projects(name,kind,repo,test_cmd) VALUES (?,'code',?,?)").run(name, name, test).lastInsertRowid);
                const x = createMission({ ...base, kind: 'direct', review: false, mode: 'normal', project: p, tests: true });
                advance(x, api);
                finish(x.steps[0], 'did it\nCOMPLETE');
                advance(x, api);
                assert.equal(x.steps[0].status, 'verifying');
                return x;
            };
            const settle = async (x) => { for (let i = 0; i < 100 && x.steps[0].status === 'verifying'; i++) {
                await new Promise((r) => setTimeout(r, 50));
                advance(x, api);
            } return x.steps[0]; };
            const { lookup, settled } = await import('../checks.js');
            const restarted = slow('restarted', 'sleep 0.3');
            const old = restarted.steps[0].tests.id;
            await settled(old);
            q("UPDATE checks SET state='interrupted' WHERE id=?").run(old); // what starting Nimbus again does to it
            advance(restarted, api);
            assert.notEqual(restarted.steps[0].tests.id, old);
            assert.equal((await settle(restarted)).status, 'done');
            const count = path.join(dir, 'moving-runs');
            const moving = await settle(slow('moving', `echo run >> "${count}"; date +%N > stamp`));
            assert.equal(moving.status, 'done');
            assert.match(moving.evidence[0].note, /Files changed/);
            assert.equal(fs.readFileSync(count, 'utf8').trim().split('\n').length, 2, 'once more, not forever');
            const none = await settle(slow('none', ''));
            assert.match(none.evidence[0].detail, /No tests found/);
            const stop = slow('stop', 'sleep 30');
            const id = stop.steps[0].tests.id;
            q('UPDATE missions SET state=?,data=? WHERE id=?').run(stop.state, JSON.stringify(stop), stop.id);
            const res = {};
            await routes['POST/api/missions']({ id: stop.id, action: 'cancel' }, res);
            assert.equal(res.data.steps[0].status, 'cancelled');
            assert.equal(lookup(id).state, 'cancelled');
        }
        for (let i = 0; i < 50 && run.steps[1].status !== 'running'; i++) {
            await new Promise((r) => setTimeout(r, 100));
            advance(run, api);
        }
        assert.match(calls.at(-1).prompt, /done\.txt/);
        assert.match(calls.at(-1).prompt, /nimbus\//);
    }
    {
        // Quality: verified needs passing server checks; benchmarks start isolated, reproducible repos.
        const { qualityStats, startBenchmark, benchmarks } = await import('../missions.js');
        const qs = qualityStats();
        assert.ok(qs.some((a) => a.verified >= 1 && a.costPerVerified > 0));
        assert.ok(qs.every((a) => a.score >= 0 && a.score <= 1));
        const { execSync } = await import('node:child_process');
        for (const fx of benchmarks()) {
            const bm = startBenchmark({ fixture: fx.id, team: [team[0]] });
            assert.equal(bm.workspace, 'isolated');
            assert.equal(bm.benchmark, fx.id);
            const p = q('SELECT * FROM projects WHERE id=?').get(bm.project);
            const cwd = path.join(dir, 'code', p.repo);
            assert.throws(() => execSync(fx.test, { cwd, stdio: 'ignore' }), 'fixture starts failing: ' + fx.id);
            if (fx.id === 'fizzbuzz')
                fs.writeFileSync(path.join(cwd, 'fizzbuzz.js'), "export const fizzbuzz = (n) => n % 15 === 0 ? 'FizzBuzz' : n % 3 === 0 ? 'Fizz' : n % 5 === 0 ? 'Buzz' : String(n);\n");
            if (fx.id === 'report')
                fs.writeFileSync(path.join(cwd, 'summary.json'), '{"total":245.5,"rows":4}');
            execSync(fx.test, { cwd, stdio: 'ignore' });
        }
        assert.ok(benchmarks().length >= 2);
    }
    {
        const { bwrapWorks } = await import('../sandbox.js');
        if (bwrapWorks()) {
            const sb = createMission({ ...base, kind: 'direct', review: false, sandbox: true });
            advance(sb, api);
            assert.match(calls.at(-1).source, /:box$/);
        }
        else
            assert.throws(() => createMission({ ...base, kind: 'direct', review: false, sandbox: true }), /sandbox/);
    }
    {
        // Board mirror, plan editing, portable team config.
        const room = Number(q("INSERT INTO rooms(name) VALUES ('Ops')").run().lastInsertRowid);
        q('INSERT INTO room_members(room_id,bot_id) VALUES (?,?)').run(room, team[0]);
        const bm = createMission({ ...base, review: false, room });
        advance(bm, api);
        finish(bm.steps[0], JSON.stringify([{ bot: team[0], title: 'A' }, { bot: team[1], title: 'B', deps: [1] }]));
        advance(bm, api);
        q('UPDATE missions SET state=?,data=? WHERE id=?').run(bm.state, JSON.stringify(bm), bm.id);
        const post = async (b) => { const res = {}; await routes['POST/api/missions']({ id: bm.id, ...b }, res); return res; };
        let r = await post({ action: 'assign', step: 2, bot: team[0], title: 'B edited' });
        assert.equal(r.status, 200, JSON.stringify(r.data));
        assert.equal(r.data.steps[1].title, 'B edited');
        assert.equal((await post({ action: 'assign', step: 2, bot: 99999 })).status, 400);
        const ran = await resume(r.data);
        advance(ran, api);
        const { syncBoard } = await import('../missions.js');
        syncBoard(ran);
        const tasks = q('SELECT * FROM room_tasks WHERE room_id=? ORDER BY id').all(room);
        assert.deepEqual(tasks.map((t) => t.status), ['working', 'todo']);
        assert.equal(tasks[0].owner, team[0]);
        assert.match(tasks[1].title, /B edited/);
        assert.equal((await post({ action: 'assign', step: 2, title: 'nope' })).status, 400, 'no edits while running');
        // Team config: no ids or secrets out; routines come back disabled; skill names are sanitised.
        const { botDir } = await import('../db.js');
        fs.mkdirSync(path.join(botDir(team[0]), '.claude', 'skills', 'deploy'), { recursive: true });
        fs.writeFileSync(path.join(botDir(team[0]), '.claude', 'skills', 'deploy', 'SKILL.md'), '# Deploy');
        q("INSERT INTO routines(bot_id,cron,prompt,enabled) VALUES (?,'0 9 * * 1','Morning check',1)").run(team[0]);
        const res = {};
        routes['GET/api/team-config']({}, res, {}, new URL('http://x/?bots=' + team[0]));
        assert.equal(res.status, 200);
        assert.equal(res.data.bots[0].id, undefined);
        assert.equal(res.data.bots[0].skills[0].name, 'deploy');
        res.data.bots[0].skills.push({ name: '../evil', text: 'x' });
        const imp = {};
        await routes['POST/api/team-config'](res.data, imp);
        const nid = imp.data.bots[0];
        assert.equal(q('SELECT name FROM bots WHERE id=?').get(nid).name, 'One');
        assert.equal(q('SELECT enabled FROM routines WHERE bot_id=?').get(nid).enabled, 0);
        assert.ok(fs.existsSync(path.join(botDir(nid), '.claude', 'skills', 'deploy', 'SKILL.md')));
        assert.ok(!fs.existsSync(path.join(botDir(nid), '.claude', 'evil')));
        const bad = {};
        await routes['POST/api/team-config']({ format: 'other' }, bad);
        assert.equal(bad.status, 400);
    }
    {
        // Unreported cost under a cap stops the mission instead of counting as free.
        const c = createMission({ ...base, kind: 'direct', review: false, cap: 5 });
        advance(c, api);
        finish(c.steps[0], 'ok\nCOMPLETE');
        q('UPDATE runs SET cost_usd=0 WHERE id=?').run(c.steps[0].run);
        advance(c, api);
        assert.equal(c.state, 'blocked');
        assert.match(c.error, /reported no cost/);
        assert.equal(c.steps[0].status, 'done');
        // Steering now: stop the running task, then restart it with the update; no block, prompt carries it.
        const st = createMission({ ...base, kind: 'direct', review: false });
        advance(st, api);
        q('UPDATE missions SET state=?,data=? WHERE id=?').run(st.state, JSON.stringify(st), st.id);
        const res = {};
        await routes['POST/api/missions']({ id: st.id, action: 'steer', note: 'Use port 9000', now: true }, res);
        assert.equal(res.status, 200);
        assert.ok(stopped.includes(res.data.steps[0].run));
        const sm = res.data;
        q("UPDATE runs SET status='stopped' WHERE id=?").run(sm.steps[0].run);
        advance(sm, api);
        assert.equal(sm.steps[0].status, 'running');
        assert.equal(sm.state, 'running');
        assert.match(calls.at(-1).prompt, /Use port 9000/);
        assert.match(calls.at(-1).prompt, /stopped mid-action/);
        // Network off: Gemini refused; Codex keeps network off in its own sandbox.
        const { buildCommand } = await import('../providers.js');
        const gm2 = Number(q("INSERT INTO bots(name,provider) VALUES ('Gm2','gemini')").run().lastInsertRowid);
        assert.throws(() => createMission({ ...base, team: [team[0], gm2], kind: 'plan', mode: 'normal', review: false, network: 'off' }), /Gemini/);
        const cx = buildCommand('openai', { prompt: 'x', cwd: '/tmp', missionMode: 'normal', networkOff: true });
        assert.ok(cx.args.includes('sandbox_workspace_write.network_access=false'));
        assert.throws(() => buildCommand('gemini', { prompt: 'x', cwd: '/tmp', networkOff: true }));
    }
    {
        // Live steering: when the run takes input, nothing is stopped.
        const routes2 = {}, said = [], stops = [];
        registerMissions((method, url, fn) => (routes2[method + url] = fn), { ...api, stopRun: (id) => stops.push(id), steerRun: (id, t) => (said.push([id, t]), true) });
        const lv = createMission({ ...base, kind: 'direct', review: false });
        advance(lv, api);
        q('UPDATE missions SET state=?,data=? WHERE id=?').run(lv.state, JSON.stringify(lv), lv.id);
        const r = {};
        await routes2['POST/api/missions']({ id: lv.id, action: 'steer', note: 'Prefer port 9100', now: true }, r);
        assert.equal(r.status, 200);
        assert.deepEqual(said, [[lv.steps[0].run, 'Prefer port 9100']]);
        assert.equal(stops.length, 0);
        assert.equal(r.data.steps[0].live, 1);
        assert.equal(r.data.steps[0].steered, undefined);
    }
    console.log('Mission planning, dependencies, restart, review, limits and permissions passed');
}
finally {
    fs.rmSync(dir, { recursive: true, force: true });
}
