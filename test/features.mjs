// Generated from src/test/features.mts by npm run build. Edit the TypeScript source.
// Settings → Features, end to end: off, on again, features that need each other, refused routes, what bots are given,
// and work that waits. Real server, throwaway data, a stand-in for Claude Code that notes how it was started.
import { createHmac } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { FEATURES } from '../features.js';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), PORT = Number(process.env.NIMBUS_TEST_PORT) || 8893, BASE = `http://127.0.0.1:${PORT}`, PW = 'features-test-pw', HOOK = 'f'.repeat(64);
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-features-')), DATA = path.join(TMP, 'data'), HOME = path.join(TMP, 'home'), SEEN = path.join(TMP, 'seen.jsonl');
let pass = 0;
const failed = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function test(name, fn) { try {
    await fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    failed.push(name);
    console.log('  FAIL', name, '-', e.message);
    await allOn();
} }
const eq = (a, b, what = '') => { if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`${what} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }, ok = (v, what) => { if (!v)
    throw new Error(what); };
async function until(fn, what, ms = 20000) { const end = Date.now() + ms; for (;;) {
    const v = await fn();
    if (v)
        return v;
    if (Date.now() > end)
        throw new Error('timed out: ' + what);
    await sleep(100);
} }
for (const d of [DATA, path.join(DATA, 'shared'), path.join(HOME, '.claude')])
    fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(DATA, 'shared', 'HOMELAB.md'), '| 103 | wiki | CT | 192.0.2.1 | Notes |\n');
fs.writeFileSync(path.join(HOME, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'demo@market': true } }));
// Notes its arguments, then waits while the file "stay" exists, so a run can be caught in the middle.
fs.writeFileSync(path.join(TMP, 'claude'), `#!/usr/bin/env node
const fs = require('fs'); const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
fs.appendFileSync(${JSON.stringify(SEEN)}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }) + '\\n');
process.stdin.resume(); process.stdin.on('data', () => {});
out({ type: 'system', subtype: 'init', session_id: 's' + process.pid, model: 'fake', tools: [] });
const t = setInterval(() => { if (fs.existsSync(${JSON.stringify(path.join(TMP, 'stay'))})) return; clearInterval(t);
  out({ type: 'assistant', session_id: 's', message: { content: [{ type: 'text', text: 'Done.\\nCOMPLETE' }] } });
  out({ type: 'result', subtype: 'success', is_error: false, result: 'Done.\\nCOMPLETE', session_id: 's' + process.pid, total_cost_usd: 0 }); process.exit(0); }, 50);
`, { mode: 0o755 });
let cookie = '', log = '', server;
async function start() {
    log = '';
    server = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_HOOK_TOKEN: HOOK, CLAUDE_BIN: path.join(TMP, 'claude'), NIMBUS_PREVIEW_PORT: '0', NIMBUS_DESK_PORT: '0' } });
    for (const s of [server.stdout, server.stderr])
        s.on('data', (d) => { log += d; });
    await until(() => /Nimbus running/.test(log), 'server start\n' + log);
}
const stop = () => new Promise((r) => { server.once('exit', r); server.kill(); });
async function req(method, p, body, headers = {}) {
    const r = await fetch(BASE + p, { method, redirect: 'manual', headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie && !headers['x-nimbus-admin'] ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.get('set-cookie');
    if (set)
        cookie = set.split(';')[0];
    const text = await r.text();
    let json = text;
    try {
        json = JSON.parse(text);
    }
    catch { }
    return { status: r.status, json };
}
const good = async (method, p, body, headers = {}) => { const r = await req(method, p, body, headers); ok(r.status === 200, `${method} ${p}: ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
const turn = (id, on, yes = true) => good('PUT', '/api/features/' + id, { on, yes });
const allOn = async () => { fs.rmSync(path.join(TMP, 'stay'), { force: true }); for (const f of FEATURES)
    await req('PUT', '/api/features/' + f.id, { on: true, yes: true }).catch(() => { }); };
const isOff = async (id) => !(await good('GET', '/api/state')).features[id];
// One page each feature can't do without, and one other feature's page that must stay.
const ROUTES = {
    missions: [['GET', '/api/missions'], ['GET', '/api/benchmarks']], tasks: [['GET', '/api/rooms/1/tasks']], projects: [['POST', '/api/projects']],
    code: [['GET', '/api/code/repos'], ['GET', '/api/code2/x'], ['POST', '/api/projects/1/github']], files: [['GET', '/api/drive/list?view=files']], docs: [['GET', '/api/docs'], ['POST', '/api/hook/docs']],
    images: [['GET', '/api/drive/images'], ['POST', '/api/hook/make-image']], assets: [['GET', '/api/studio/library'], ['GET', '/api/studio/assets']], assetstorage: [['GET', '/api/studio/store']],
    studio: [['GET', '/api/studio'], ['POST', '/api/studio/jobs'], ['POST', '/api/hook/studio/mcp']], pc: [['GET', '/api/pc'], ['POST', '/api/hook/pc'], ['GET', '/pc/nimbus-pc.ps1']], computers: [['GET', '/api/computers'], ['GET', '/api/bots/1/computer']],
    connectors: [['GET', '/api/marketplace'], ['GET', '/api/extras/connectors'], ['GET', '/api/bots/1/api-tools']], memory: [['GET', '/api/profile'], ['GET', '/api/extras/facts'], ['GET', '/api/extras/skills'], ['POST', '/api/hook/facts']],
    widgets: [['GET', '/api/widgets?bot=1'], ['POST', '/api/hook/widgets']], routines: [['POST', '/api/routines'], ['GET', '/api/extras/scheduled?thread=bot:1']], playbooks: [['GET', '/api/extras/playbooks'], ['GET', '/api/extras/chains']],
    voice: [['POST', '/api/live'], ['GET', '/api/voices'], ['POST', '/api/speak'], ['POST', '/api/transcribe']], infra: [['GET', '/api/extras/watches'], ['GET', '/api/extras/journal']],
};
// Never blocked, whatever is off: chats, files in chats, sign-in, the PC's own link, a bot's own memory, budgets.
const CORE = ['/api/state', '/api/activity', '/api/threads/bot:1/messages', '/api/filedocs?thread=bot:1', '/api/search?q=hello&workspace=1', '/api/insights', '/api/quality', '/api/bots/1/memory', '/api/extras/budgets', '/api/extras/digest', '/api/settings', '/api/usage-login', '/api/ai-usage', '/api/plan-usage', '/api/update', '/api/features', '/'];
async function main() {
    await start();
    await req('POST', '/api/login', { password: PW });
    const db = new DatabaseSync(path.join(DATA, 'nimbus.db'));
    db.exec('PRAGMA busy_timeout=5000');
    const one = Number(db.prepare("INSERT INTO bots (name) VALUES ('Helper')").run().lastInsertRowid);
    db.prepare("INSERT INTO bots (name) VALUES ('Other')").run();
    const room = (await good('POST', '/api/rooms', { name: 'Team', members: [1, 2], goal: 'Ship' })).id;
    const say = (thread, text) => good('POST', `/api/threads/${encodeURIComponent(thread)}/messages`, { text });
    const idle = () => until(() => !db.prepare("SELECT 1 FROM runs WHERE status IN ('queued','running')").get(), 'runs to finish');
    const runOnce = async (text = 'hello', thread = 'bot:1') => { fs.writeFileSync(SEEN, ''); await say(thread, text); await until(() => fs.readFileSync(SEEN, 'utf8').trim(), 'the bot to start'); await idle(); return JSON.parse(fs.readFileSync(SEEN, 'utf8').split('\n')[0]); };
    const brief = () => fs.readFileSync(path.join(DATA, 'bots', String(one), 'CLAUDE.md'), 'utf8');
    await runOnce(); // makes the bot's folder
    console.log('The list');
    await test('after an update everything is on, and every feature explains itself', async () => {
        const { features } = await good('GET', '/api/features');
        eq(features.length, FEATURES.length);
        eq(FEATURES.length, 19);
        ok(features.every((f) => f.on && f.active && f.about && f.off && f.group), 'a feature is off or has no text');
        eq(Object.values((await good('GET', '/api/state')).features).every(Boolean), true);
        eq(Object.keys(ROUTES).sort(), FEATURES.map((f) => f.id).sort(), 'features tested');
    });
    await test('only a signed-in person can switch, never a bot or a stranger', async () => {
        const admin = { 'x-nimbus-admin': fs.readFileSync(path.join(DATA, 'admin.token'), 'utf8').trim() }, keep = cookie;
        eq((await req('PUT', '/api/features/images', { on: false }, admin)).status, 403);
        cookie = '';
        eq((await req('PUT', '/api/features/images', { on: false })).status, 401);
        cookie = keep;
        eq(await isOff('images'), false);
        eq((await req('PUT', '/api/features/nope', { on: false })).status, 404);
        eq((await req('PUT', '/api/features/images', { on: 'no' })).status, 400);
    });
    console.log('Off and on again');
    for (const f of FEATURES)
        await test(`${f.name}: refused while off, nothing else is, and back afterwards`, async () => {
            const before = await Promise.all(ROUTES[f.id].map(([m, p]) => req(m, p, m === 'POST' ? {} : undefined)));
            ok(before.every((r) => !r.json?.feature), 'refused while on');
            await turn(f.id, false);
            eq(await isOff(f.id), true);
            for (const [m, p] of ROUTES[f.id]) {
                const r = await req(m, p, m === 'POST' ? {} : undefined);
                eq(r.status, 403, `${m} ${p}`);
                if (p.startsWith('/api/'))
                    ok(r.json.feature && /switched off/.test(r.json.error), JSON.stringify(r.json));
            }
            const gone = new Set([f.id, ...FEATURES.filter((x) => x.needs.includes(f.id)).map((x) => x.id)]);
            if (gone.has('files'))
                gone.add('docs');
            for (const x of FEATURES)
                if (!gone.has(x.id)) {
                    const [m, p] = ROUTES[x.id][0];
                    ok((await req(m, p, m === 'POST' ? {} : undefined)).json?.feature === undefined, `${x.id} was refused too`);
                }
            for (const p of CORE)
                eq((await req('GET', p)).status, 200, p);
            await turn(f.id, true);
            eq(await isOff(f.id), false);
            eq((await Promise.all(ROUTES[f.id].map(([m, p]) => req(m, p, m === 'POST' ? {} : undefined)))).map((r) => r.status), before.map((r) => r.status), 'answers after');
        });
    await test('the core works with everything off, and the choice survives a restart', async () => {
        for (const f of FEATURES)
            await turn(f.id, false);
        for (const p of CORE)
            eq((await req('GET', p)).status, 200, p);
        await runOnce();
        await stop();
        await start();
        eq(Object.values((await good('GET', '/api/state')).features).some(Boolean), false);
        for (const f of FEATURES)
            await turn(f.id, true);
        eq(Object.values((await good('GET', '/api/state')).features).every(Boolean), true);
    });
    await test('a PC stays linked while Your PC is off', async () => { await turn('pc', false); eq((await req('GET', '/api/pc/poll', undefined, { 'x-nimbus-pc': 'wrong' })).json.feature, undefined); await turn('pc', true); });
    console.log('Features that need each other');
    await test('turning off Assets says what pauses first, and brings it back as it was', async () => {
        const asked = await req('PUT', '/api/features/assets', { on: false });
        eq(asked.status, 409);
        eq(asked.json.ask.sort(), ['assetstorage', 'studio']);
        eq(await isOff('assets'), false);
        await turn('assetstorage', false);
        await turn('assets', false);
        const s = (await good('GET', '/api/state')).features;
        eq([s.assets, s.studio, s.assetstorage, s.pc], [false, false, false, true]);
        const studio = (await good('GET', '/api/features')).features.find((f) => f.id === 'studio');
        eq([studio.on, studio.active, studio.waitsFor], [true, false, ['assets']]);
        ok(/needs Assets/.test((await req('GET', '/api/studio')).json.error), 'the reason');
        await turn('assets', true);
        const t = (await good('GET', '/api/state')).features;
        eq([t.assets, t.studio, t.assetstorage], [true, true, false]);
        await turn('assetstorage', true);
    });
    await test('turning on 3D Studio offers to turn on what it needs', async () => {
        for (const id of ['studio', 'pc', 'assets'])
            await turn(id, false);
        const r = await req('PUT', '/api/features/studio', { on: true });
        eq(r.status, 409);
        eq(r.json.ask.sort(), ['assets', 'pc']);
        await turn('studio', true);
        eq([await isOff('studio'), await isOff('assets'), await isOff('pc')], [false, false, false]);
    });
    console.log('What bots get');
    const parts = { images: /make-image\.mjs/, docs: /doc\.mjs/, widgets: /widget/i, memory: /## Team memory/, infra: /HOMELAB\.md/, projects: /--project P/ };
    await test('switched-off tools leave a bot’s instructions, and come back', async () => {
        await runOnce();
        const full = brief();
        for (const [id, re] of Object.entries(parts))
            ok(re.test(full), `${id} missing while on`);
        for (const [id, re] of Object.entries(parts)) {
            await turn(id, false);
            await runOnce();
            ok(!re.test(brief()), `${id} is still in the instructions`);
            ok(/## Memory\n@MEMORY\.md/.test(brief()), 'own memory went too');
            await turn(id, true);
        }
        await runOnce();
        eq(brief(), full, 'instructions afterwards');
    });
    await test('Connectors off: no connector, claude.ai connector or Claude plugin reaches a bot', async () => {
        await good('POST', '/api/extras/connectors', { name: 'Demo', kind: 'url', url: 'https://example.invalid/mcp', bots: [one] });
        const on = await runOnce();
        ok(on.args.some((a) => /example\.invalid/.test(a)), 'connector missing while on');
        ok(!on.args.includes('--strict-mcp-config'), 'strict while on');
        await turn('connectors', false);
        const off = await runOnce();
        ok(!off.args.some((a) => /example\.invalid/.test(a)), 'connector still there');
        ok(off.args.includes('--strict-mcp-config'), 'not strict');
        eq(JSON.parse(off.args[off.args.indexOf('--settings') + 1]).enabledPlugins, { 'demo@market': false });
        await turn('connectors', true);
        ok((await runOnce()).args.some((a) => /example\.invalid/.test(a)), 'connector did not come back');
    });
    await test('shared skills leave bot folders with Memory off, and the skills themselves stay', async () => {
        await good('PUT', '/api/extras/skills/demo-skill', { description: 'Use when testing features', body: 'Do the thing.' });
        const copy = path.join(DATA, 'bots', String(one), '.claude', 'skills', 'demo-skill');
        ok(fs.existsSync(copy), 'no copy while on');
        await turn('memory', false);
        ok(!fs.existsSync(copy), 'the copy stayed');
        ok(fs.existsSync(path.join(DATA, 'shared', 'skills', 'demo-skill')), 'the skill is gone');
        await turn('memory', true);
        ok(fs.existsSync(copy), 'the copy did not come back');
    });
    await test('a bot with its own computer is held, never moved to the server', async () => {
        for (const [k, v] of [['agent_url', 'http://127.0.0.1:9'], ['agent_token', 't'], ['callback_url', BASE]])
            db.prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);
        db.prepare('UPDATE bots SET computer=1 WHERE id=2').run();
        await turn('computers', false);
        fs.writeFileSync(SEEN, '');
        await say('bot:2', 'hello');
        await sleep(500);
        eq(fs.readFileSync(SEEN, 'utf8'), '', 'it ran');
        ok((await good('GET', '/api/threads/bot:2/messages')).some((m) => /own computer.*switched off/.test(m.body)), 'no note in the chat');
        db.prepare('UPDATE bots SET computer=0 WHERE id=2').run();
        await turn('computers', true);
        db.prepare("DELETE FROM settings WHERE key IN ('agent_url','agent_token','callback_url')").run();
    });
    console.log('Work in progress');
    await test('a reply that was under way keeps its tools; a new one doesn’t', async () => {
        fs.writeFileSync(path.join(TMP, 'stay'), '');
        await say('bot:1', 'long one');
        const id = await until(() => db.prepare("SELECT id FROM runs WHERE status='running'").get()?.id, 'a run');
        const head = (r) => ({ 'x-nimbus-hook': `${r}.${createHmac('sha256', HOOK).update(String(r)).digest('hex')}` });
        await sleep(1100);
        await turn('docs', false);
        ok((await req('POST', '/api/hook/docs', { action: 'list' }, head(id))).json?.feature === undefined, 'the running reply was refused');
        db.prepare('UPDATE runs SET started_at=unixepoch()+5 WHERE id=?').run(id);
        eq((await req('POST', '/api/hook/docs', { action: 'list' }, head(id))).json.feature, 'docs', 'a new reply');
        fs.rmSync(path.join(TMP, 'stay'));
        await idle();
        await turn('docs', true);
    });
    await test('a mission starts no new task while off, and goes on afterwards', async () => {
        fs.writeFileSync(path.join(TMP, 'stay'), '');
        const m = await good('POST', '/api/missions', { goal: 'Two steps', team: [1, 2], kind: 'direct', mode: 'off', route: 'default', minutes: 30, cap: 0, review: true });
        const mid = m.id;
        await until(() => db.prepare("SELECT 1 FROM runs WHERE status='running'").get(), 'its first task');
        const n = () => Number(db.prepare('SELECT COUNT(*) AS n FROM runs').get().n), had = n();
        await turn('missions', false);
        fs.rmSync(path.join(TMP, 'stay'));
        await idle();
        await sleep(4500);
        eq(n(), had, 'tasks started while off');
        await turn('missions', true);
        await until(() => n() > had, 'the review to start ' + db.prepare('SELECT data FROM missions WHERE id=?').get(mid).data);
        await idle();
        await until(() => db.prepare('SELECT state FROM missions WHERE id=?').get(mid).state !== 'running', 'the mission to end');
    });
    await test('messages that came due while Routines was off wait for you', async () => {
        const at = Math.floor(Date.now() / 1000) + 3600;
        await good('POST', '/api/extras/scheduled', { thread: 'bot:1', text: 'send me later', at });
        await good('POST', '/api/extras/scheduled', { thread: 'bot:1', text: 'drop me', at });
        await turn('routines', false);
        db.prepare('UPDATE scheduled SET at=unixepoch()-60').run();
        await turn('routines', true);
        const held = (await good('GET', '/api/features')).held;
        eq(held.map((h) => h.text).sort(), ['drop me', 'send me later']);
        ok(!(await good('GET', '/api/threads/bot:1/messages')).some((m) => m.body === 'send me later'), 'it was sent by itself');
        await good('POST', `/api/extras/scheduled/${held.find((h) => h.text === 'send me later').id}/send`, {});
        await good('DELETE', `/api/extras/scheduled/${held.find((h) => h.text === 'drop me').id}`, {});
        await until(async () => (await good('GET', '/api/threads/bot:1/messages')).some((m) => m.body === 'send me later'), 'the message');
        eq((await good('GET', '/api/features')).held, []);
        await idle();
    });
    console.log('Out of sight');
    await test('search, Home and chats leave out what is off', async () => {
        await good('POST', `/api/rooms/${room}/tasks`, { title: 'zebra task' });
        const kinds = async () => (await good('GET', '/api/search?workspace=1&q=zebra')).extra.map((x) => x.kind);
        eq(await kinds(), ['Task']);
        await turn('tasks', false);
        eq(await kinds(), []);
        eq((await good('GET', '/api/extras/digest')).goals, []);
        await turn('tasks', true);
        eq(await kinds(), ['Task']);
        const p = db.prepare("INSERT INTO projects (name, owner_bot_id) VALUES ('Garden', 1)").run().lastInsertRowid, c = db.prepare("INSERT INTO projects (name, kind, repo) VALUES ('App', 'code', 'app')").run().lastInsertRowid;
        const t = Number(db.prepare("INSERT INTO threads (bot_id, title, project_id) VALUES (1, 'Beds', ?)").run(p).lastInsertRowid), k = Number(db.prepare("INSERT INTO threads (bot_id, title, project_id) VALUES (1, 'Fix', ?)").run(c).lastInsertRowid), see = async () => { const s = await good('GET', '/api/state'); return [s.projects.length, s.threads.find((x) => x.id === t)?.project_id ?? null, !!s.threads.find((x) => x.id === k)]; };
        eq(await see(), [2, Number(p), true]);
        await turn('code', false);
        eq(await see(), [1, Number(p), false]);
        eq((await req('GET', `/api/threads/t:${k}/messages`)).json.feature, 'code');
        eq((await req('POST', `/api/threads/t:${k}/messages`, { text: 'x' })).status, 403);
        ok((await req('GET', '/api/code/bot%3A1/files')).json?.feature === undefined, 'a normal chat lost its folder');
        await turn('projects', false);
        eq(await see(), [0, null, false]);
        await turn('projects', true);
        await turn('code', true);
        eq(await see(), [2, Number(p), true]);
    });
    await test('the public status page closes with Monitoring', async () => { await good('PUT', '/api/extras/status-page', { on: true }); eq((await req('GET', '/status')).status, 200); await turn('infra', false); eq((await req('GET', '/status')).status, 404); await turn('infra', true); eq((await req('GET', '/status')).status, 200); });
    await test('nothing was deleted along the way', async () => { eq(db.prepare("SELECT COUNT(*) AS n FROM projects").get().n, 2); eq((await good('GET', '/api/extras/connectors')).items.length, 1); eq((await good('GET', '/api/extras/skills')).items?.some?.((s) => s.name === 'demo-skill') ?? true, true); });
}
try {
    await main();
}
catch (e) {
    failed.push('setup');
    console.error(e, log.slice(-1500));
}
finally {
    server?.kill('SIGKILL');
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5 });
}
console.log(`${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
