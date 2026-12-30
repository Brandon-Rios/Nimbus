// Generated from src/test/live.mts by npm run build. Edit the TypeScript source.
// Live updates end to end, on a throwaway server (temp data and home) with the fake Claude, so no usage:
// the reply as it is written, sending a message into the running task, sending only what changed, catching up after a
// dropped connection, and picking a task up again after Nimbus was killed in the middle of it.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { applySync, applyTrace, applyLive, closeOpen } from '../public/livesync.js';
import { createSync } from '../statesync.js';
import { createTracePatcher } from '../tracepatch.js';
import { readable, createLiveReply } from '../livereply.js';
import { cannotResume, waitForYou, resumePrompt, MAX_AGE } from '../resume.js';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.NIMBUS_TEST_PORT) || 8806, BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-live-' + process.pid;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-live-')), DATA = path.join(TMP, 'data'), HOME = path.join(TMP, 'home');
fs.mkdirSync(DATA);
fs.mkdirSync(HOME);
const FAKE = path.join(ROOT, 'test/fixtures/fake-claude.mjs');
fs.chmodSync(FAKE, 0o755);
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
console.log('Sending only what changed');
await test('a patch turns the old copy into the new one, row by row', () => {
    const sync = createSync();
    const a = { bots: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }, { id: 3, name: 'C' }], last: { 'bot:1': { text: 'x' }, 'bot:2': { text: 'y' } }, n: 1, old: true, empty: [] };
    const first = sync('', a);
    eq(first.full, a);
    const b = { bots: [{ id: 3, name: 'C' }, { id: 1, name: 'A2' }, { id: 4, name: 'D' }], last: { 'bot:1': { text: 'x' }, 'bot:3': { text: 'z' } }, n: 2, empty: [{ id: 1 }] };
    const r = sync(first.tag, b);
    ok(r.patch && !r.full, 'a patch');
    eq(applySync(a, r.patch), b);
    eq(r.patch.lists.bots.set.map((x) => x.id), [1, 4], 'only changed bots');
    eq(Object.keys(r.patch.maps.last.set), ['bot:3']);
    const same = sync(r.tag, structuredClone(b));
    eq(same.patch, {}, 'nothing changed');
    eq(same.tag, r.tag);
    ok(sync('unknown', b).full, 'an unknown copy gets everything');
    eq(sync(first.tag, b).patch, r.patch, 'an app that is behind still gets its own patch');
});
await test('step patches rebuild the card exactly, and a missed one is noticed', () => {
    const patch = createTracePatcher(), body = { v: 0, status: 'running', steps: [] };
    const cards = [JSON.stringify(body)], ps = [];
    eq(patch(7, 't', cards[0]), null, 'nothing to compare yet');
    for (let i = 0; i < 3; i++) {
        body.v++;
        body.steps.push({ id: i, state: 'running' });
        if (i)
            body.steps[i - 1].state = 'done';
        if (i === 1)
            body.context = 5;
        if (i === 2)
            delete body.context;
        cards.push(JSON.stringify(body));
        ps.push(patch(7, 't', cards.at(-1)));
    }
    let have = cards[0];
    for (const p of ps)
        have = applyTrace(have, p);
    eq(JSON.parse(have), JSON.parse(cards.at(-1)));
    eq(applyTrace(cards[0], ps[1]), null, 'missed one');
    eq(applyTrace(cards[2], ps[0]), 'old', 'already newer');
});
await test('budget: a 100-step task sends each step about once, not the whole card every time', () => {
    const patch = createTracePatcher(), body = { v: 0, status: 'running', started: 1, source: 'user', steps: [] };
    let whole = 0, sent = 0;
    const send = () => { body.v++; const s = JSON.stringify(body), p = patch(1, 't:1', s); whole += s.length; sent += p ? JSON.stringify(p).length : s.length; };
    patch(1, 't:1', JSON.stringify(body));
    for (let i = 0; i < 100; i++) {
        body.steps.push({ id: 'toolu_' + i, tool: 'Bash', text: `Bash(${'x'.repeat(80)})`, cmd: 'x'.repeat(400), state: 'running' });
        send();
        body.steps[i].state = 'done';
        body.steps[i].out = 'y'.repeat(300);
        send();
    }
    ok(sent < 200_000, `sent ${sent}`);
    ok(whole / sent > 40, `only ${Math.round(whole / sent)} times less`);
});
console.log('The reply as it is written');
await test('a word that could still become a secret waits; a finished one is masked', () => {
    eq(readable('the key is sk-ant-abcdef'), 'the key is ');
    ok(!readable('password=hunter2hunter2 ok').includes('hunter2'), 'masked');
    eq(readable('all done', true), 'all done');
    eq(readable('正在写'), '正在写', 'no spaces, not held back');
    eq(readable('x\n-----BEGIN PRIVATE KEY-----\nabc def ghi '), 'x\n');
});
await test('pieces join up, and a missing start is noticed', () => {
    const m = new Map(), e = { run: 1, bot: 1, thread: 't' };
    ok(applyLive(m, { ...e, at: 0, text: 'Hello ' }));
    ok(applyLive(m, { ...e, at: 6, text: 'you' }));
    eq(m.get(1).text, 'Hello you');
    ok(applyLive(m, { ...e, at: 0, text: 'New' }));
    eq(m.get(1).text, 'New');
    eq(applyLive(m, { ...e, at: 50, text: 'x' }), false);
    ok(applyLive(m, { ...e, at: 0, text: '' }));
    eq(m.size, 0);
    eq(closeOpen('a\n```js\nx'), 'a\n```js\nx\n```');
});
await test('the first words are sent at once, the rest is gathered', async () => {
    const got = [], l = createLiveReply({ run: 99, bot: 1, thread: 't', send: (e) => got.push(e), every: 30 });
    l.add('Hel');
    eq(got.length, 0, 'an unfinished word waits');
    l.add('lo there');
    eq(got.map((e) => e.text), ['Hello '], 'at once');
    l.add(' you ');
    l.add('all ');
    eq(got.length, 1, 'gathered');
    await sleep(60);
    eq(got.map((e) => e.text), ['Hello ', 'there you all ']);
    l.clear();
    l.add('Next one');
    eq(got.at(-1).text, 'Next ', 'and again after a step');
    l.end();
});
await test('the page asks for every script it needs up front', () => {
    const pub = path.join(ROOT, 'public'), need = new Set(), todo = ['app.js'];
    while (todo.length)
        for (const m of fs.readFileSync(path.join(pub, todo.pop()), 'utf8').matchAll(/^\s*(?:import|export)\s(?:[^;'"]*?\sfrom\s*)?['"]\.?\/([^'"]+)['"]/gm))
            if (!need.has(m[1]) && m[1] !== 'app.js') {
                need.add(m[1]);
                todo.push(m[1]);
            }
    const listed = [...fs.readFileSync(path.join(pub, 'index.html'), 'utf8').matchAll(/rel="modulepreload" href="\/([^"]+)"/g)].map((m) => m[1]);
    ok(need.size > 20, 'found the imports');
    eq(listed.sort(), ['app.js', ...need].sort(), 'modulepreload list in public/index.html');
});
console.log('Rules for picking a task up');
const cut = { source: 'user', startedAt: 0, lastAt: 1000, provider: 'claude', botProvider: 'claude', session: 's', remote: false, compacting: false, alive: false, lost: false, attempts: 0 };
await test('your own tasks and routines are picked up; the unclear ones wait or stay stopped', () => {
    eq([cannotResume(cut), waitForYou(cut, 2000, true)], [null, null]);
    eq(cannotResume({ ...cut, source: 'schedule' }), null);
    for (const c of [{ source: 'Helper Bot' }, { source: 'mission:1:ask' }, { remote: true }, { alive: true }, { botProvider: 'openai' }, { compacting: true }])
        ok(cannotResume({ ...cut, ...c }), JSON.stringify(c));
    ok(waitForYou(cut, 2000, false));
    ok(waitForYou(cut, 1000 + MAX_AGE + 1, true));
    ok(waitForYou({ ...cut, attempts: 2 }, 2000, true));
    ok(waitForYou({ ...cut, lost: true }, 2000, true));
});
await test('the bot is told what finished, what to check first, and what still needs approval', () => {
    const p = resumePrompt({ request: 'Do it', updates: ['and that'], intent: 'Bash(git push)', steps: [{ tool: 'Read', text: 'Read(a)', state: 'done' }, { tool: 'Read', text: 'Read(b)', state: 'running' }, { tool: 'Bash', text: 'Bash(rm x)', cmd: 'rm x', state: 'running' }, { tool: 'Bash', cmd: 'pay', state: 'waiting' }] });
    ok(/1 step had finished/.test(p));
    const check = p.slice(p.indexOf('Running when it stopped'), p.indexOf('Waiting for the user'));
    ok(check.includes('rm x') && check.includes('git push') && !check.includes('Read(b)'), check);
    ok(p.indexOf('- pay') > p.indexOf('Waiting for the user'));
    ok(p.includes('Do it') && p.includes('and that'));
});
let srv, log = '', cookie = '';
async function start() {
    log = '';
    srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
        env: { PATH: process.env.PATH, HOME, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DESKTOP_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_HOOK_TOKEN: 'hook-live', NIMBUS_TRUSTED_PROXIES: '', CLAUDE_BIN: FAKE } });
    srv.stdout.on('data', (d) => (log += d));
    srv.stderr.on('data', (d) => (log += d));
    for (let i = 0; i < 80 && !/Nimbus running/.test(log); i++)
        await sleep(150);
    if (!/Nimbus running/.test(log))
        throw new Error('server did not start:\n' + log);
    const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
    cookie = (login.headers.get('set-cookie') || '').split(';')[0];
}
const kill = async () => { const gone = new Promise((r) => srv.once('close', r)); srv.kill('SIGKILL'); await gone; };
const api = async (method, p, body) => {
    const r = await fetch(BASE + p, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: await r.json().catch(() => null) };
};
async function until(fn, what, ms = 15000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
        const v = await fn();
        if (v)
            return v;
    }
    throw new Error('timed out waiting for ' + what + '\n' + log.slice(-500));
}
// A listener like the browser's: keeps the events, their size and the last number.
function listen(q = '', last = '') {
    const ac = new AbortController(), l = { events: [], bytes: 0, last, of: (t) => l.events.filter((e) => e.type === t).map((e) => e.data), close: () => ac.abort() };
    (async () => {
        const r = await fetch(BASE + '/api/events' + q, { headers: { cookie, ...(last ? { 'last-event-id': last } : {}) }, signal: ac.signal });
        const dec = new TextDecoder();
        let buf = '';
        for await (const c of r.body) {
            l.bytes += c.length;
            buf += dec.decode(c, { stream: true });
            let i;
            while ((i = buf.indexOf('\n\n')) >= 0) {
                const f = Object.fromEntries(buf.slice(0, i).split('\n').map((x) => [x.slice(0, x.indexOf(':')), x.slice(x.indexOf(':') + 2)]));
                buf = buf.slice(i + 2);
                if (f.id)
                    l.last = f.id;
                if (f.event)
                    l.events.push({ type: f.event, data: JSON.parse(f.data) });
            }
        }
    })().catch(() => { });
    return l;
}
try {
    await start();
    const db = new DatabaseSync(path.join(DATA, 'nimbus.db'));
    const bot = (await api('POST', '/api/bots', { name: 'Live Bot' })).json.id, other = (await api('POST', '/api/bots', { name: 'Other Bot' })).json.id;
    for (const b of [bot, other])
        await api('PATCH', `/api/bots/${b}`, { approval_rules: [], allow_rules: [] });
    const T = `bot:${bot}`, O = `bot:${other}`, chat = (t) => `/api/threads/${encodeURIComponent(t)}/messages`;
    const send = async (text, extra = {}, t = T) => (await api('POST', chat(t), { text, ...extra })).json;
    const reply = (after, t = T) => until(() => db.prepare("SELECT * FROM messages WHERE thread=? AND kind IN ('text','error') AND author<>'user' AND id>? ORDER BY id LIMIT 1").get(t, after), 'a reply');
    console.log('On a server');
    const app = listen(`?c=appone11&t=${T}`), away = listen(`?c=apptwo22&t=${O}`), plain = listen();
    await until(() => app.of('sync').length && away.of('sync').length, 'both apps');
    const page0 = (await api('GET', chat(T) + '?c=appone11&since=')).json;
    eq(page0.full.rows, [], 'an empty chat');
    const m1 = await send('LIVETALK please'), r1 = await reply(m1.id);
    await test('the words arrive while it writes, without the secret, and end up as the reply', async () => {
        const live = new Map(), seen = [];
        for (const e of app.of('reply_live')) {
            ok(applyLive(live, e), 'pieces fit');
            if (live.get(e.run))
                seen.push(live.get(e.run).text);
        }
        ok(seen.length > 4, `${seen.length} pieces`);
        ok(seen.some((s) => s.startsWith('Let me')), 'the first words');
        ok(!JSON.stringify(app.of('reply_live')).includes('hunter2'), 'secret');
        eq(seen.at(-1), r1.body, 'the last piece is the reply');
        await until(() => app.of('reply_live').at(-1)?.end, 'the end');
        ok(app.events.findIndex((e) => e.type === 'message' && e.data.id === r1.id) > app.events.findIndex((e) => e.type === 'reply_live'), 'before the reply');
    });
    await test('an app showing another chat gets none of it; other listeners get whole messages as before', () => {
        eq([away.of('reply_live').length, away.of('trace_patch').length, away.of('message_update').length], [0, 0, 0]);
        ok(away.of('message').length >= 2, 'new messages still reach it');
        eq(plain.of('reply_live').length + plain.of('trace_patch').length + plain.of('sync').length, 0);
        ok(plain.of('message_update').some((m) => m.kind === 'trace' && JSON.parse(m.body).status === 'done'), 'whole step card');
    });
    await test('the patched step card is the one in the database', async () => {
        const t0 = app.of('message').find((m) => m.kind === 'trace');
        let b = t0.body;
        for (const p of app.of('trace_patch'))
            b = applyTrace(b, p);
        eq(JSON.parse(b), JSON.parse(String(db.prepare('SELECT body FROM messages WHERE id=?').get(t0.id).body)));
    });
    await test('asking again costs next to nothing when little changed', async () => {
        const s1 = (await api('GET', '/api/state?since=')).json, s2 = (await api('GET', '/api/state?since=' + s1.tag)).json;
        ok(s1.full.bots.length >= 2);
        ok(JSON.stringify(s2).length < 2000, `state patch of ${JSON.stringify(s2).length}`);
        ok(Array.isArray((await api('GET', '/api/state')).json.bots) && Array.isArray((await api('GET', chat(T))).json), 'the plain answers are unchanged');
        const p1 = (await api('GET', chat(T) + '?c=appone11&since=' + page0.tag)).json, p2 = (await api('GET', chat(T) + '?c=appone11&since=' + p1.tag)).json;
        eq(p2.patch, {});
        eq((p1.full || applySync(page0.full, p1.patch)).rows.map((m) => m.id), (await api('GET', chat(T))).json.map((m) => m.id));
    });
    await test('after a dropped connection it gets exactly what it missed; an unknown number means load again', async () => {
        app.close();
        await sleep(100);
        const n = away.of('message').length;
        const m = await send('hello again');
        await reply(m.id);
        await until(() => away.of('message').length >= n + 3, 'the messages elsewhere');
        const back = listen(`?c=appone11&t=${T}`, app.last);
        await until(() => back.of('sync').length, 'the connection');
        eq(back.of('sync')[0].resumed, true);
        await until(() => back.of('message').length >= 3, 'the missed messages');
        eq(back.of('message').map((x) => x.id), away.of('message').slice(n, n + 3).map((x) => x.id));
        ok(back.of('trace_patch').length, 'and the steps');
        back.close();
        const lost = listen(`?c=appone11&t=${T}`, 'deadbeef-5');
        await until(() => lost.of('sync').length, 'sync');
        eq(lost.of('sync')[0].resumed, false);
        lost.close();
    });
    for (const l of [away, plain])
        l.close();
    console.log('Into the running task');
    await test('a waiting message can go into the running task, which answers it', async () => {
        const m = await send('STEERME');
        await until(() => db.prepare("SELECT 1 FROM messages WHERE kind='trace' AND thread=? AND id>? AND body LIKE '%sleep 5%'").get(T, m.id), 'the step');
        const q = await send('use the blue one');
        eq(db.prepare('SELECT queued FROM messages WHERE id=?').get(q.id).queued, 1, 'it waits first');
        eq((await api('POST', `/api/messages/${q.id}/queued`, { action: 'steer' })).status, 200);
        const r = await reply(q.id);
        ok(/^ANSWER to: UPDATE FROM THE USER.*use the blue one/.test(r.body), r.body);
        const row = db.prepare('SELECT queued, steered_run FROM messages WHERE id=?').get(q.id);
        eq([row.queued, row.steered_run], [0, r.run_id]);
        await sleep(400);
        eq(db.prepare("SELECT COUNT(*) AS n FROM runs WHERE thread=? AND status IN ('running','queued')").get(T).n, 0, 'no second task');
    });
    await test('Ctrl+Enter sends straight in; with nothing running it is an ordinary message', async () => {
        const m = await send('STEERME');
        await until(() => db.prepare("SELECT 1 FROM messages WHERE kind='trace' AND thread=? AND id>? AND body LIKE '%sleep 5%'").get(T, m.id), 'the step');
        const cmd = await send('/compact', { steer: true });
        eq(cmd.steered, false, 'a command waits its turn');
        await api('POST', `/api/messages/${cmd.id}/queued`, { action: 'cancel' });
        const q = await send('and quickly', { steer: true });
        eq(q.steered, true);
        ok(/and quickly/.test((await reply(q.id)).body));
        await until(() => !db.prepare("SELECT 1 FROM runs WHERE thread=? AND status IN ('running','queued')").get(T), 'idle');
        const n = await send('plain one', { steer: true });
        eq(n.steered, false);
        eq((await reply(n.id)).body, 'All done.');
    });
    console.log('Killed in the middle');
    const cutRun = async (t) => { const m = await send('CUTME and ship it', {}, t); const r = await until(() => db.prepare("SELECT * FROM runs WHERE thread=? AND status='running' AND json_extract(live_json,'$.intent') LIKE '%deploy%' ORDER BY id DESC LIMIT 1").get(t), 'the second step'); return { m, r, pid: JSON.parse(r.live_json).pid }; };
    await test('the task carries on in its conversation, is told what to check, and the old process is gone', async () => {
        const { m, r, pid } = await cutRun(T), q = await send('and then this');
        await kill();
        process.kill(pid, 0);
        await start();
        const a = await reply(m.id);
        ok(a.body.startsWith('PICKED UP') && a.body.includes('CUTME and ship it') && /may or may not have taken effect[\s\S]*deploy --to production/.test(a.body) && /1 step had finished/.test(a.body), a.body);
        let alive = true;
        try {
            process.kill(pid, 0);
        }
        catch {
            alive = false;
        }
        eq(alive, false, 'old process');
        const row = db.prepare('SELECT status, fail_reason FROM runs WHERE id=?').get(r.id);
        eq(row.status, 'interrupted');
        const again = db.prepare('SELECT * FROM runs WHERE retry_of=?').get(r.id);
        ok(again && again.id > r.id);
        const card = JSON.parse(String(db.prepare("SELECT body FROM messages WHERE run_id=? AND kind='trace'").get(r.id).body));
        eq([card.status, card.resumed], ['interrupted', true]);
        const b = await reply(a.id);
        eq(b.body, 'All done.', 'the waiting message comes after it');
        ok(q.id < b.id);
        eq((await api('POST', `/api/runs/${r.id}/resume`, {})).status, 409, 'not twice');
    });
    await test('switched off, it waits for Continue', async () => {
        eq((await api('PUT', '/api/settings', { resume_runs: 'off' })).status, 200);
        const { m, r } = await cutRun(T);
        await kill();
        await start();
        await sleep(500);
        const card = JSON.parse(String(db.prepare("SELECT body FROM messages WHERE run_id=? AND kind='trace'").get(r.id).body));
        eq([card.canContinue, card.resumed], [true, undefined]);
        ok(!db.prepare('SELECT 1 FROM runs WHERE retry_of=?').get(r.id), 'nothing started');
        eq((await api('POST', `/api/runs/${r.id}/resume`, {})).status, 200);
        const a = await reply(m.id);
        ok(/may or may not have taken effect[\s\S]*deploy --to production/.test(a.body), a.body);
    });
    await test('a chat whose saved conversation is gone fails once, then starts a new one', async () => {
        const id = Number(T.split(':')[1]), key = db.prepare('SELECT bot_id FROM runs WHERE thread=? ORDER BY id DESC LIMIT 1').get(T)?.bot_id ?? id;
        db.prepare('INSERT INTO sessions (bot_id, thread, session_id) VALUES (?,?,?) ON CONFLICT(bot_id, thread) DO UPDATE SET session_id=excluded.session_id').run(key, T, 'gone');
        const saved = () => db.prepare('SELECT session_id FROM sessions WHERE bot_id=? AND thread=?').get(key, T)?.session_id;
        await send('hello');
        for (let i = 0; i < 100 && saved() === 'gone'; i++)
            await sleep(100);
        eq(saved(), undefined, 'forgotten');
        const m = await send('hello again');
        const a = await reply(m.id);
        eq(db.prepare('SELECT status FROM runs WHERE id=?').get(a.run_id)?.status, 'done');
        ok(/^fake-session-/.test(saved()), saved());
    });
    await test('ask-bot keeps --no-wait out of the message, wherever a bot puts it', async () => {
        const got = [], hook = http.createServer((q, r) => { let b = ''; q.on('data', (d) => (b += d)); q.on('end', () => { got.push(JSON.parse(b)); r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ to: 'B', runId: 1, queued: true })); }); });
        await new Promise((r) => hook.listen(0, '127.0.0.1', r));
        const port = hook.address().port;
        const ask = (...a) => new Promise((r) => spawn(process.execPath, [path.join(ROOT, 'bin/ask-bot.mjs'), ...a], { env: { PATH: process.env.PATH, NIMBUS_URL: `http://127.0.0.1:${port}`, NIMBUS_HOOK_TOKEN: 't', NIMBUS_RUN_ID: '1' } }).on('close', () => r()));
        for (const a of [['#2', 'hi'], ['--no-wait', '#2', 'hi'], ['#2', 'hi', '--no-wait=false'], ['#2', 'hi', '--no-wait'], ['--no-wait=true', '#2', 'hi']])
            await ask(...a);
        hook.close();
        eq(got.map((x) => [x.to, x.text, x.wait]), [['#2', 'hi', true], ['#2', 'hi', false], ['#2', 'hi', true], ['#2', 'hi', false], ['#2', 'hi', false]]);
    });
}
catch (e) {
    failed.push('setup');
    console.log('  FAIL', e.message);
}
finally {
    srv?.kill('SIGKILL');
    await sleep(200);
    fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
