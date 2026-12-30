// Generated from src/test/warm.mts by npm run build. Edit the TypeScript source.
// Early start (warm.ts, runner.ts warmUp): Claude Code waits while you type. A waiting process is used only when it is
// exactly what a normal start would be, opens nothing before you send, and leaves nothing behind when it isn't used.
// On a throwaway server with the fake Claude, so no usage. Run: node test/warm.mjs
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createWarmPool } from '../warm.js';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.NIMBUS_TEST_PORT) || 8819, BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-warm-' + process.pid;
let pass = 0;
const failed = [];
async function test(name, fn) { try {
    await fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    failed.push(name);
    console.log('  FAIL', name, '-', e.message);
} }
const ok = (c, msg) => { if (!c)
    throw new Error(msg || 'check failed'); };
const eq = (a, b, msg = 'mismatch') => { if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
console.log('The waiting room');
const child = () => Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, killed: '', kill(s) { this.killed = s; return true; } });
await test('used once, by its own task, when everything matches', () => {
    const p = createWarmPool(), c = child();
    p.add('1|a', 10, 'h', 'k', c);
    eq(p.claim('1|b'), null, 'another chat');
    eq(p.claim('1|a'), 10);
    eq(p.claim('1|a'), null, 'twice');
    eq(p.take(11, 'k'), null, 'another task');
    ok(p.take(10, 'k') === c);
    eq([c.killed, p.size(), p.take(10, 'k')], ['', 0, null]);
});
await test('anything different, a dead process, or a number that no longer fits: killed, normal start', () => {
    const p = createWarmPool({ max: 9 }), a = child(), b = child(), c = child(), d = child();
    p.add('a', 1, 'h', 'k', a);
    p.claim('a');
    eq([p.take(1, 'other'), a.killed], [null, 'SIGKILL']);
    p.add('b', 2, 'h', 'k', b);
    p.claim('b');
    eq([p.take(2, null), b.killed], [null, 'SIGKILL']);
    p.add('c', 3, 'h', 'k', c);
    p.claim('c');
    c.exitCode = 1;
    eq(p.take(3, 'k'), null);
    p.add('d', 4, 'h', 'k', d);
    eq([p.claim('d', () => false), d.killed, p.size()], [null, 'SIGKILL', 0]);
});
await test('at most two wait, the oldest makes room, and none waits for long', () => {
    let t = 0;
    const p = createWarmPool({ now: () => t }), c = [child(), child(), child()];
    p.add('a', 1, 'h', 'k', c[0]);
    t = 5;
    p.add('b', 2, 'h', 'k', c[1]);
    t = 9;
    ok(p.touch('a', 'h'));
    ok(!p.touch('a', 'changed'));
    p.replace('c');
    eq(c.map((x) => x.killed), ['', 'SIGKILL', '']);
    p.add('c', 3, 'h', 'k', c[2]);
    eq(p.replace('c'), 3, 'its number is used again');
    t = 100_000;
    p.sweep();
    eq([c[0].killed, p.size()], ['SIGKILL', 0]);
});
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-warm-')), DATA = path.join(TMP, 'data'), HOME = path.join(TMP, 'home');
fs.mkdirSync(DATA);
fs.mkdirSync(HOME);
const FAKE = path.join(ROOT, 'test/fixtures/fake-claude.mjs');
fs.chmodSync(FAKE, 0o755);
let log = '';
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, HOME, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DESKTOP_PORT: '0', NIMBUS_CLAUDE_PROXY_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_UPDATE_CHECK: 'off', CLAUDE_BIN: FAKE } });
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
let cookie = '';
const api = async (method, p, body, headers = {}) => {
    const r = await fetch(BASE + p, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    if (p === '/api/login')
        cookie = (r.headers.get('set-cookie') || '').split(';')[0];
    return { status: r.status, json: await r.json().catch(() => null) };
};
async function until(fn, what, ms = 12000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) {
        const v = await fn();
        if (v)
            return v;
    }
    throw new Error('timed out waiting for ' + what + '\n' + log.slice(-500));
}
// The fake Claudes this server started: number -> { pid, token }.
const waiting = () => {
    const m = new Map();
    for (const d of fs.readdirSync('/proc').filter((x) => /^\d+$/.test(x)))
        try {
            if (!fs.readFileSync(`/proc/${d}/cmdline`, 'utf8').includes('fake-claude'))
                continue;
            const env = Object.fromEntries(fs.readFileSync(`/proc/${d}/environ`, 'utf8').split('\0').map((x) => [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)]));
            if (env.NIMBUS_URL === BASE)
                m.set(Number(env.NIMBUS_RUN_ID), { pid: Number(d), token: env.NIMBUS_HOOK_TOKEN });
        }
        catch { }
    return m;
};
try {
    await until(() => /Nimbus running/.test(log), 'the server');
    await api('POST', '/api/login', { password: PW });
    if (process.platform !== 'linux') {
        console.log('  (the rest needs /proc: skipped)');
        throw null;
    }
    const db = new DatabaseSync(path.join(DATA, 'nimbus.db'));
    const mk = async (name) => { const id = (await api('POST', '/api/bots', { name })).json.id; await api('PATCH', `/api/bots/${id}`, { approval_rules: [], allow_rules: [] }); return id; };
    const A = await mk('Early Bot'), B = await mk('Other Bot'), at = (id) => `/api/threads/${encodeURIComponent('bot:' + id)}`;
    const type = async (id, draft) => (await api('POST', at(id) + '/warm', { draft })).json.ready;
    const send = async (id, text) => (await api('POST', at(id) + '/messages', { text })).json;
    const done = (id, after) => until(() => db.prepare("SELECT m.*, r.status FROM messages m JOIN runs r ON r.id=m.run_id WHERE m.thread=? AND m.kind IN ('text','error') AND m.author<>'user' AND m.id>? AND r.status NOT IN ('running','queued')").get('bot:' + id, after), 'a reply');
    const early = (run) => { for (const m of fs.readdirSync(path.join(DATA, 'trajectories'))) {
        const f = path.join(DATA, 'trajectories', m, run + '.jsonl');
        if (fs.existsSync(f))
            return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((e) => e.type === 'early_start')?.used ?? null;
    } return null; };
    const runs = () => Number(db.prepare('SELECT COUNT(*) AS n FROM runs').get().n);
    console.log('On a server');
    await test('typing starts one process that has no task, and its token opens nothing', async () => {
        const n = runs();
        eq(await type(A, 'hello there'), true);
        eq(await type(A, 'hello there my'), true);
        await until(() => waiting().size, 'a process');
        eq([waiting().size, runs()], [1, n]);
        const [[id, w]] = [...waiting()];
        for (const p of ['/api/hook/pretool', '/api/hook/ask', '/api/hook/docs/list'])
            ok([401, 403].includes((await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-nimbus-hook': w.token }, body: '{"tool":"Bash","input":{"command":"ls"}}', redirect: 'manual' })).status), p);
        const m = await send(A, 'hello there my friend'), r = await done(A, m.id);
        eq([r.run_id, r.body, early(r.run_id)], [id, 'All done.', true]);
    });
    await test('the next message carries on in the same conversation, also started early', async () => {
        const s = db.prepare('SELECT session_id FROM sessions WHERE bot_id=?').get(A);
        ok(await type(A, 'and more'));
        const m = await send(A, 'and more'), r = await done(A, m.id);
        eq([early(r.run_id), db.prepare('SELECT session_id FROM runs WHERE id=?').get(r.run_id).session_id], [true, s.session_id]);
    });
    await test('a conversation that grew meanwhile is noticed; a new date alone is not', async () => {
        const sid = db.prepare('SELECT session_id FROM sessions WHERE bot_id=?').get(A).session_id, dir = path.join(HOME, '.claude', 'projects', 'fake'), f = path.join(dir, sid + '.jsonl');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(f, '{}\n');
        ok(await type(A, 'date'));
        await until(() => waiting().size, 'a process');
        fs.utimesSync(f, 1, 1);
        eq(early((await done(A, (await send(A, 'date')).id)).run_id), true, 'date');
        ok(await type(A, 'grew'));
        await until(() => waiting().size, 'a process');
        fs.appendFileSync(f, '{"a":1}\n');
        eq(early((await done(A, (await send(A, 'grew')).id)).run_id), false, 'grew');
        fs.rmSync(f);
    });
    await test('typing in one chat is never used for another', async () => {
        ok(await type(A, 'for A'));
        const [id] = [...(await until(() => waiting().size && waiting(), 'a process')).keys()];
        const b = await done(B, (await send(B, 'for B')).id);
        ok(b.run_id !== id);
        eq(early(b.run_id), null, 'B started normally');
        const a = await done(A, (await send(A, 'for A')).id);
        eq([a.run_id, early(a.run_id)], [id, true]);
    });
    await test('a setting changed after it started: it is killed and the task starts normally', async () => {
        ok(await type(A, 'think'));
        const [id, w] = [...(await until(() => waiting().size && waiting(), 'a process'))][0];
        await api('PATCH', `/api/bots/${A}`, { effort: 'high' });
        const r = await done(A, (await send(A, 'think')).id);
        eq([r.run_id, r.body, early(id)], [id, 'All done.', false]);
        let alive = true;
        try {
            process.kill(w.pid, 0);
        }
        catch {
            alive = false;
        }
        eq(alive, false, 'the old process');
    });
    await test('the same goes for its memory, and for new instructions', async () => {
        for (const change of [() => fs.appendFileSync(path.join(DATA, 'bots', String(A), 'MEMORY.md'), '- new fact\n'), () => api('PATCH', `/api/bots/${A}`, { instructions: 'Be kind.' })]) {
            ok(await type(A, 'hm'));
            await until(() => waiting().size, 'a process');
            await change();
            eq(early((await done(A, (await send(A, 'hm')).id)).run_id), false);
        }
    });
    await test('a different model than expected starts normally', async () => {
        ok(await type(A, 'short'));
        eq(early((await done(A, (await send(A, 'long '.repeat(50))).id)).run_id), false);
        ok(await type(A, 'short'));
        ok(await type(A, 'long '.repeat(40)));
        eq(early((await done(A, (await send(A, 'long '.repeat(50))).id)).run_id), true, 'typing on gets the right one ready');
    });
    await test('approvals still stop it, under the right task', async () => {
        await api('PATCH', `/api/bots/${A}`, { approval_rules: ['Bash(rm *)'] });
        ok(await type(A, 'GATED'));
        const [id] = [...(await until(() => waiting().size && waiting(), 'a process')).keys()];
        const m = await send(A, 'GATED'), ap = await until(() => db.prepare("SELECT * FROM approvals WHERE status='pending'").get(), 'an approval');
        eq([ap.run_id, ap.bot_id], [id, A]);
        await api('POST', `/api/approvals/${ap.id}`, { decision: 'reject' });
        const r = await done(A, m.id);
        ok(/hook said deny/.test(r.body), r.body);
        eq(early(id), true);
    });
    await test('no early start while the bot works, for commands, group chats, unknown chats, or when switched off', async () => {
        const m = await send(A, 'STEERME');
        await until(() => db.prepare("SELECT 1 FROM runs WHERE status='running'").get(), 'a task');
        eq(await type(A, 'next'), false, 'busy');
        await send(A, 'go on').then((q) => api('POST', `/api/messages/${q.id}/queued`, { action: 'steer' }));
        await done(A, m.id);
        eq([await type(A, '/compact'), await type(A, '  '), await type(9999, 'x')], [false, false, false]);
        eq((await api('POST', '/api/threads/room%3A1/warm', { draft: 'x' })).json.ready, false);
        ok(await type(B, 'x'));
        db.prepare("INSERT INTO settings (key, value) VALUES ('early_start','0') ON CONFLICT(key) DO UPDATE SET value='0'").run();
        eq(await type(A, 'x'), false, 'off');
        db.prepare("DELETE FROM settings WHERE key='early_start'").run();
    });
    await test('needs a login', async () => { const c = cookie; cookie = ''; const r = await fetch(BASE + at(A) + '/warm', { method: 'POST', body: '{"draft":"x"}', redirect: 'manual' }); cookie = c; ok(r.status !== 200, String(r.status)); });
    await test('nothing is left running when Nimbus stops', async () => {
        ok(await type(A, 'bye'));
        await until(() => waiting().size, 'a process');
        srv.kill('SIGKILL');
        await until(() => !waiting().size, 'them to end', 5000);
    });
}
catch (e) {
    if (e) {
        failed.push('setup');
        console.log('  FAIL', e.message);
    }
}
finally {
    srv.kill('SIGKILL');
    await sleep(200);
    fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
