// Generated from src/test/computers.mts by npm run build. Edit the TypeScript source.
// Bots' computers, end to end: opening a screen at Nimbus's own address, what keeps it apart from Nimbus, and the
// one-paste setup of a machine. Real server, throwaway data, a stand-in for the helper and for a bot's desktop.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createControl } from '../deskcontrol.js';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), PORT = Number(process.env.NIMBUS_TEST_PORT) || 8861, BASE = `http://127.0.0.1:${PORT}`, PW = 'computers-test-pw';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-computers-')), HOME = path.join(TMP, 'home'), TOKEN = 'helper-token-1234567890', HOOK = 'hook-secret-for-tests-123456';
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
} }
const eq = (a, b, what = '') => { if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`${what} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }, ok = (v, what) => { if (!v)
    throw new Error(what); };
fs.mkdirSync(HOME, { recursive: true });
// The desktop: its page answers at once, its live screen only a moment after waking.
let recipe = '', awake = false, wokenAt = 0, pictures = 0, oldHelper = false;
const WEBP = Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP'), Buffer.alloc(40, 7)]);
const seen = [];
const live = () => awake && Date.now() - wokenAt > 1200;
const desk = http.createServer((req, res) => {
    seen.push(req.headers);
    if (!awake)
        return void req.socket.destroy();
    if (req.url === '/api/websockets') {
        res.writeHead(404);
        return void res.end();
    }
    res.writeHead(200, { 'content-type': req.url === '/' ? 'text/html' : 'text/javascript', 'set-cookie': 'nimbus_session=evil; Path=/', 'clear-site-data': '"*"', 'service-worker-allowed': '/' });
    res.end(req.url === '/' ? '<!doctype html><html><head><title>Desk</title></head></html>' : 'desk()');
});
desk.on('upgrade', (req, s) => { s.on('error', () => { }); if (!live())
    return void s.end('HTTP/1.1 404 Not Found\r\n\r\n'); s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n'); s.on('data', (d) => s.write('echo:' + d)); });
await new Promise((r) => desk.listen(0, '127.0.0.1', r));
const deskPort = desk.address().port;
const ran = []; // what the helper was told to run
const helper = http.createServer((req, res) => {
    const send = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.headers.authorization !== 'Bearer ' + TOKEN)
        return send(401, { error: 'bad token' });
    if (req.url === '/health')
        return send(200, { ok: true, docker: '99' });
    if (req.url === '/computers')
        return send(200, { computers: [{ bot: 1, running: awake }] });
    if (req.url === '/update' && req.method === 'POST') {
        let b = '';
        req.on('data', (d) => { b += d; });
        return void req.on('end', () => { recipe = JSON.parse(b).dockerfile; send(200, { running: true }); });
    }
    if (req.url.endsWith('/stop')) {
        awake = false;
        return send(200, {});
    }
    if (req.url.endsWith('/picture')) {
        if (oldHelper)
            return send(404, { error: 'not found' });
        if (!awake)
            return send(409, { error: 'no picture' });
        pictures++;
        res.writeHead(200, { 'content-type': 'image/webp' });
        return void res.end(WEBP);
    }
    if (req.url.endsWith('/run')) {
        let b = '';
        req.on('data', (d) => { b += d; });
        return void req.on('end', () => { ran.push(JSON.parse(b)); res.end('{"t":"exit","code":0}\n'); });
    }
    if (req.method === 'POST' && !awake) {
        awake = true;
        wokenAt = Date.now();
    }
    send(200, { exists: true, running: awake, port: deskPort, user: 'nimbus', password: 'pw' });
});
await new Promise((r) => helper.listen(0, '127.0.0.1', r));
const HELPER = `http://127.0.0.1:${helper.address().port}`;
let cookie = '', log = '';
const server = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME, PORT: String(PORT), NIMBUS_HTTPS_PORT: String(PORT + 1), NIMBUS_DESKTOP_PORT: String(PORT + 2), NIMBUS_DATA: path.join(TMP, 'data'), NIMBUS_PASSWORD: PW, NIMBUS_HOOK_TOKEN: HOOK, CLAUDE_BIN: '/bin/false', NIMBUS_CLAUDE_PROXY_PORT: '0', NIMBUS_UPDATE_CHECK: 'off' } });
for (const s of [server.stdout, server.stderr])
    s.on('data', (d) => { log += d; });
for (let i = 0; !/Nimbus HTTPS/.test(log); i++) {
    if (i > 150)
        throw new Error('server start\n' + log);
    await sleep(100);
}
async function req(method, p, body, headers = {}, signedIn = true) {
    const r = await fetch(BASE + p, { method, redirect: 'manual', headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie && signedIn ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.get('set-cookie');
    if (set?.startsWith('nimbus_session') && p.startsWith('/api/log'))
        cookie = set.split(';')[0];
    const text = await r.text();
    let json = text;
    try {
        json = JSON.parse(text);
    }
    catch { }
    return { status: r.status, json, headers: r.headers };
}
const socket = (p) => new Promise((resolve, reject) => { const s = net.connect(PORT, '127.0.0.1', () => s.write(`GET ${p} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`)); s.once('data', (d) => resolve({ first: String(d).split('\r\n')[0], s })); s.on('error', reject); });
const login = () => req('POST', '/api/login', { password: PW });
console.log('Bot computers');
try {
    let command = '', code = '';
    await test('setup starts only for someone signed in', async () => { eq((await req('POST', '/api/computers/setup', {})).status, 401); eq((await login()).status, 200); });
    await test('the command names the key of Nimbus’s certificate, and works only with that key', async () => {
        const r = await req('POST', '/api/computers/setup', {});
        eq(r.status, 200, JSON.stringify(r.json));
        command = r.json.command;
        code = /setup\/([a-f0-9]{48})/.exec(command)[1];
        const get = command.replace(/ \| sudo bash$/, '');
        ok(/ -fsSk --pinnedpubkey 'sha256\/\/[\w+/=]{44}' https:/.test(get), command);
        const script = execFileSync('bash', ['-c', get], { encoding: 'utf8' });
        ok(script.trimEnd().endsWith('}\nmain'), 'runs only when complete');
        execFileSync('bash', ['-n'], { input: script });
        ok(script.includes(fs.readFileSync(path.join(ROOT, 'deploy/computer/Dockerfile')).toString('base64').slice(0, 60)), 'has the files');
        let refused = false;
        try {
            execFileSync('bash', ['-c', get.replace(/sha256\/\/.{44}/, 'sha256//' + 'A'.repeat(43) + '=')], { stdio: 'pipe' });
        }
        catch {
            refused = true;
        }
        ok(refused, 'another key must be refused');
        eq((await req('GET', '/api/computers/setup')).json.step, 'started');
    });
    await test('a wrong code gets nothing, and says no secrets', async () => { eq((await req('GET', '/computers/setup/' + '0'.repeat(48), undefined, {}, false)).status, 404); eq((await req('POST', '/computers/setup/' + '0'.repeat(48), { url: HELPER, token: TOKEN }, {}, false)).status, 404); });
    await test('progress and problems reach the Settings page', async () => {
        await req('POST', '/computers/setup/' + code, { step: 'image' }, {}, false);
        eq((await req('GET', '/api/computers/setup')).json.step, 'image');
        await req('POST', '/computers/setup/' + code, { error: 'no Docker' }, {}, false);
        eq((await req('GET', '/api/computers/setup')).json.error, 'no Docker');
    });
    await test('a machine can only connect itself, with a helper that works', async () => {
        const say = async (b) => (await req('POST', '/computers/setup/' + code, b, {}, false));
        ok(/reaches Nimbus from 127\.0\.0\.1/.test((await say({ url: 'http://192.0.2.7:8788', token: TOKEN })).json.error), 'another address');
        eq((await say({ url: 'file:///etc/passwd', token: TOKEN })).status, 400);
        eq((await say({ url: HELPER, token: 'wrong-token-1234567890' })).status, 400, 'wrong token');
        eq((await req('GET', '/api/computers')).json, { on: false }, 'nothing saved yet');
    });
    await test('it connects by itself, once', async () => {
        eq((await req('POST', '/computers/setup/' + code, { url: HELPER, token: TOKEN }, {}, false)).json, { ok: true });
        eq((await req('GET', '/api/computers/setup')).json.done, true);
        eq((await req('GET', '/api/computers')).json.on, true);
        eq((await req('POST', '/computers/setup/' + code, { url: HELPER, token: TOKEN }, {}, false)).status, 404, 'used');
        const s = (await req('GET', '/api/settings')).json;
        eq([s.agent_url, s.agent_token], [HELPER, '__saved__']);
        ok(/^http:\/\/[\d.]+:\d+$/.test(s.callback_url), s.callback_url);
    });
    const pic = (q = '') => fetch(BASE + '/api/bots/1/computer/picture' + q, { headers: { cookie } });
    await test('looking at a sleeping computer’s picture doesn’t wake it', async () => { eq((await pic()).status, 204); ok(!awake, 'woke up'); eq((await req('GET', '/api/bots/1/computer/picture', undefined, {}, false)).status, 401); });
    let src = '';
    await test('opening a sleeping computer waits until its screen works', async () => {
        eq((await req('POST', '/api/bots/1/computer/screen', {}, {}, false)).status, 401);
        const t = Date.now(), r = await req('POST', '/api/bots/1/computer/screen', {});
        eq(r.status, 200, JSON.stringify(r.json));
        src = r.json.src;
        ok(live(), 'opened too early');
        ok(Date.now() - t < 10_000, 'too slow');
        ok(/^\/screen\/[a-f0-9]{48}\/$/.test(src), src);
    });
    await test('Update computers sends the desktop inside the recipe, so any helper can build it', async () => {
        eq((await req('POST', '/api/computers/update', {})).status, 200);
        const file = fs.readFileSync(path.join(ROOT, 'deploy/computer/desktop.sh'));
        execFileSync('bash', ['-n'], { input: file });
        const copies = recipe.match(/^COPY .*$/gm);
        eq(copies, ['COPY hooks/approval-hook.js /opt/nimbus/approval-hook.js'], 'files a helper has');
        ok(Buffer.from(/echo ([\w+/=]+) \| base64 -d > \/tmp\/desktop\.sh/.exec(recipe)[1], 'base64').equals(file), 'the script');
        ok(/^FROM \S+@sha256:[a-f0-9]{64}$/m.test(recipe), 'the base desktop is one exact version');
        ok(Math.max(...recipe.split('\n').map((l) => l.length)) < 100_000, 'too long for a command');
    });
    await test('its picture comes at once, once for many viewers, and stays when it sleeps', async () => {
        const all = await Promise.all([pic(), pic(), pic()]);
        eq(all.map((r) => [r.status, r.headers.get('x-picture-live'), r.headers.get('content-type')]), Array(3).fill([200, '1', 'image/webp']));
        eq(pictures, 1, 'asked the helper');
        ok(Buffer.from(await all[0].arrayBuffer()).equals(WEBP), 'the picture');
        ok(/^sandbox/.test(all[0].headers.get('content-security-policy') || ''), 'boxed in');
        awake = false;
        await sleep(1600);
        const r = await pic();
        eq([r.status, r.headers.get('x-picture-live')], [200, '0'], 'asleep');
        ok(!awake, 'woke up');
        awake = true;
        wokenAt = 0;
        oldHelper = true;
        eq((await pic()).headers.get('x-picture-live'), '0', 'older helper');
        oldHelper = false;
        const f = path.join(TMP, 'data', 'computer-pictures', '1.webp'), dir = fs.existsSync(f) ? f : execFileSync('find', [TMP, '-name', '1.webp'], { encoding: 'utf8' }).trim();
        eq(fs.statSync(dir).mode & 0o77, 0, 'private file');
    });
    await test('typing to the bot wakes its computer', async () => {
        const made = await req('POST', '/api/bots', { name: 'Desk', computer: true });
        eq([made.status, made.json.id], [200, 1], JSON.stringify(made.json));
        awake = false;
        await req('POST', '/api/threads/bot%3A1/warm', { draft: 'a' });
        await sleep(300);
        ok(!awake, 'one letter is too soon');
        await req('POST', '/api/threads/bot%3A1/warm', { draft: 'open the site' });
        for (let i = 0; i < 20 && !awake; i++)
            await sleep(50);
        ok(awake, 'still asleep');
        wokenAt = 0;
    });
    // A task of bot 1, and what runs inside it: the real approval hook and the real step-in script.
    const db = new DatabaseSync(execFileSync('find', [TMP, '-name', 'nimbus.db'], { encoding: 'utf8' }).trim());
    db.exec('PRAGMA busy_timeout=3000');
    const task = (bot) => Number(db.prepare("INSERT INTO runs (bot_id, thread, status, started_at) VALUES (?,?,'running',unixepoch())").run(bot, 'bot:' + bot).lastInsertRowid);
    const run = task(1), inTask = (id) => ({ PATH: process.env.PATH, NIMBUS_URL: BASE, NIMBUS_RUN_ID: String(id), NIMBUS_HOOK_TOKEN: `${id}.${crypto.createHmac('sha256', HOOK).update(String(id)).digest('hex')}` });
    function start(file, args, id = run, input = '') {
        const c = spawn(process.execPath, [path.join(ROOT, file), ...args], { env: inTask(id) }), o = { out: '', over: false, kill: () => c.kill(), done: null };
        c.stdout.on('data', (d) => { o.out += d; });
        c.stderr.on('data', (d) => { o.out += d; });
        o.done = new Promise((ok) => c.on('close', () => { o.over = true; ok(o.out); }));
        c.stdin.end(input);
        return o;
    }
    const step = (tool, id = run) => start('hooks/approval-hook.js', [], id, JSON.stringify({ tool_name: tool, tool_input: { url: 'https://example.com' } }));
    const ctl = (action, more = {}) => req('POST', '/api/bots/1/computer/control', { action, ...more });
    const until = async (fn, what) => { for (let i = 0; i < 80; i++) {
        if (await fn())
            return;
        await sleep(50);
    } throw new Error(what); };
    await test('taking control pauses the bot before its next step, and only that bot', async () => {
        eq((await req('POST', '/api/bots/1/computer/control', { action: 'take' }, {}, false)).status, 401);
        eq(await step('mcp__browser__browser_click').done, '', 'not paused yet');
        const { key, paused } = (await ctl('take')).json;
        eq(paused, false, 'still on a step');
        const held = step('mcp__browser__browser_click'), read = step('Read');
        await until(async () => (await ctl('beat', { key })).json.paused, 'never paused');
        await sleep(300);
        ok(!held.over && !read.over, 'went on');
        const free = await req('POST', '/api/bots', { name: 'Free', computer: true });
        eq(await step('Read', task(free.json.id)).done, '', 'another bot must go on');
        eq((await ctl('release', { key: 'wrong' })).json.ok, false);
        ok(!held.over, 'a wrong key handed it back');
        const second = (await ctl('take')).json;
        eq((await ctl('beat', { key })).status, 409, 'the first window lost it');
        eq((await ctl('release', { key: second.key, note: 'signed "in"' })).json.ok, true);
        eq(await read.done, '', 'other steps just go on');
        const said = JSON.parse(await held.done).hookSpecificOutput;
        eq(said.permissionDecision, 'deny');
        ok(/handed it back.*signed "in".*new snapshot/.test(said.permissionDecisionReason), said.permissionDecisionReason);
        eq(await step('mcp__browser__browser_click').done, '', 'told once');
    });
    await test('a bot asks you to step in and hears when you’re done', async () => {
        const ask = start('bin/step-in.mjs', ['Sign in to', 'example.com']);
        const card = () => db.prepare("SELECT id, body FROM messages WHERE kind='stepin' ORDER BY id DESC LIMIT 1").get();
        await until(card, 'no card');
        eq(JSON.parse(card().body).text, 'Sign in to example.com');
        const bots = (await req('GET', '/api/state')).json.bots;
        eq(bots.find((b) => b.id === 1).status.label, 'Waiting on you');
        ok(!ask.over, 'did not wait');
        const { key } = (await ctl('take')).json;
        await ctl('release', { key });
        ok(/handed your computer back/.test(await ask.done), ask.out);
        eq(JSON.parse(card().body).status, 'done');
        eq(await step('mcp__browser__browser_click').done, '', 'told twice');
        const no = start('bin/step-in.mjs', ['Enter the code']);
        await until(() => JSON.parse(card().body).status === 'waiting', 'no second card');
        const id = card().id;
        eq((await req('POST', '/api/stepins/' + id, { status: 'done' }, {}, false)).status, 401);
        eq((await req('POST', '/api/stepins/' + id, { status: 'declined', note: 'later' })).json.ok, true);
        ok(/can't do this now.*later/.test(await no.done), no.out);
        eq((await req('POST', '/api/stepins/' + id, { status: 'done' })).json.ok, false, 'answered already');
        ok(/forbidden/.test(await start('bin/step-in.mjs', ['--wait', String(id)], task(2)).done), 'another bot read the answer');
    });
    await test('a bot sends a web page from its computer, whole, without files from elsewhere', async () => {
        const site = path.join(TMP, 'desk', 'site'), last = () => db.prepare("SELECT body, files FROM messages WHERE files LIKE '%index.html%' ORDER BY id DESC LIMIT 1").get();
        fs.mkdirSync(path.join(site, 'img'), { recursive: true });
        fs.mkdirSync(path.join(site, '.keys'));
        const put = (f, t) => fs.writeFileSync(path.join(site, f), t);
        put('../key.css', 'TOP-SECRET');
        put('.keys/a.css', 'TOP-SECRET');
        fs.symlinkSync('../key.css', path.join(site, 'link.css'));
        put('img/cup é.png', 'CUP');
        put('base.css', 'b{color:red}');
        put('app.js', 'go("é")');
        put('styles.css', '@import "base.css"; body{background:url(img/cup%20é.png)} i{background:url("https://x.test/a.png")}');
        put('index.html', `<head><link rel="stylesheet" href="styles.css?v=2"><link rel=stylesheet href=../key.css><link rel="stylesheet" href="link.css"><link rel="stylesheet" href="/.keys/a.css"><link rel="stylesheet" href="https://fonts.test/f.css"></head><a href="styles.css">a</a><img alt=x src='/img/cup é.png'><script defer src="app.js"></script>`);
        const out = await start('bin/share-file.mjs', [path.join(site, 'index.html'), 'Your', 'site']).done;
        ok(/^Sent index.html/.test(out) && /Not in the page.*key.css.*link.css.*a.css/.test(out), out);
        eq(last().body, 'Your site');
        const f = JSON.parse(last().files)[0], got = await req('GET', `/api/files/${f.id}/index.html?sandbox`), page = String(got.json), un = (b) => Buffer.from(b, 'base64').toString();
        ok(/^sandbox /.test(got.headers.get('content-security-policy')), 'not boxed in');
        const packed = [...page.matchAll(/data:([^;]+)[^,]*;base64,([^"]+)"/g)].map((m) => [m[1], un(m[2])]);
        eq(packed.map((p) => p[0]), ['text/css', 'image/png', 'text/javascript']);
        eq([packed[1][1], packed[2][1]], ['CUP', 'go("é")']);
        const css = packed[0][1];
        ok(css.includes(Buffer.from('b{color:red}').toString('base64')) && css.includes('url(data:image/png;base64,' + Buffer.from('CUP').toString('base64') + ')') && css.includes('https://x.test/a.png'), css);
        ok(page.includes('<script defer src="data:') && page.includes('<a href="styles.css">') && page.includes('https://fonts.test/f.css'), page);
        ok(![page, ...packed.map((p) => p[1])].join().includes('TOP-SECRET'), 'took a file from elsewhere');
        await start('bin/share-file.mjs', [path.join(site, 'index.html')]).done;
        eq(JSON.parse(last().files)[0].version, 2);
        const raw = { 'content-type': 'application/octet-stream' };
        for (const h of [raw, { ...raw, 'x-nimbus-hook': '1.' + 'a'.repeat(64) }])
            ok([403, 415].includes((await req('POST', '/api/hook/share-file?name=a.txt', 'x', h)).status), 'sent without a task');
        const plain = (await req('POST', '/api/bots', { name: 'Plain' })).json.id;
        ok(/own computer/.test(await start('bin/share-file.mjs', [path.join(site, 'app.js')], task(plain)).done), 'a bot on the server sent any file');
        fs.writeFileSync(path.join(site, 'big.bin'), '');
        fs.truncateSync(path.join(site, 'big.bin'), 51 * 1024 * 1024);
        ok(/up to 50 MB/.test(await start('bin/share-file.mjs', [path.join(site, 'big.bin')]).done), 'size');
    });
    await test('a page the bot made but didn’t send is sent when it is done, once, and not one it only downloaded', async () => {
        const dir = path.join(TMP, 'desk', 'made'), log = path.join(dir, 'chat.jsonl');
        fs.mkdirSync(dir, { recursive: true });
        for (const f of ['old', 'index', 'about', 'got', 'sent', 'heredoc'])
            fs.writeFileSync(path.join(dir, f + '.html'), f);
        const said = (content) => ({ type: 'user', message: { content } }), did = (name, input) => ({ type: 'assistant', cwd: dir, message: { content: [{ type: 'tool_use', name, input }] } }), result = said([{ type: 'tool_result', content: 'ok' }]);
        const finish = async (...lines) => { fs.writeFileSync(log, lines.map((l) => JSON.stringify(l)).join('\n')); const was = Number(db.prepare('SELECT max(id) AS n FROM messages').get().n); await start('bin/share-file.mjs', ['--finished'], run, JSON.stringify({ transcript_path: log })).done; return db.prepare("SELECT files FROM messages WHERE id>? AND files LIKE '%html%' ORDER BY id").all(was).map((m) => JSON.parse(String(m.files))[0].name); };
        const write = (f) => did('Write', { file_path: path.join(dir, f) }), bash = (command) => did('Bash', { command });
        eq(await finish(said('first'), write('old.html'), said('make a site'), write('about.html'), result, write('index.html'), result, bash('curl -o got.html https://x.test; cat got.html'), bash("cat > heredoc.html <<'E'\nhi\nE"), write('sent.html'), bash('node /config/work/send-file.mjs sent.html "Here"'), write('gone.html')), ['index.html', 'about.html', 'heredoc.html']);
        eq(await finish(said('hi'), bash('ls')), [], 'nothing made');
        eq(await finish(said('a'), write('sent.html'), bash('node send-file.mjs sent.html'), did('Edit', { file_path: path.join(dir, 'sent.html') })), ['sent.html'], 'changed after sending');
    });
    db.prepare("UPDATE runs SET status='done'").run();
    db.close();
    await test('a page that went away hands the computer back, and old requests close', async () => {
        const asks = new Map(), going = new Set([7]);
        let n = 0;
        const c = createControl({ running: () => [...going], isRunning: (r) => going.has(r), clock: () => { }, changed: () => { }, lost: 1000, poll: 60, asks: { waiting: () => [...asks.values()].filter((a) => JSON.parse(a.body).status === 'waiting'), get: (id) => asks.get(id), add: (r, a) => { asks.set(++n, { id: n, run_id: r.id, author: String(r.bot_id), body: JSON.stringify(a) }); return n; }, save: (id, a) => { asks.get(id).body = JSON.stringify(a); } } });
        const r = { id: 7, bot_id: 3, thread: 'bot:3' };
        c.take(3);
        eq(await c.before(r, 'Read', () => false), 'again', 'long wait');
        c.tidy();
        ok(c.has(3), 'too soon');
        c.tidy(Date.now() + 1500);
        ok(!c.has(3), 'kept for nobody');
        eq(await c.before(r, 'mcp__browser__browser_snapshot', () => false), 'go', 'a look needs no telling');
        const id = c.ask(r, 'x');
        eq(c.ask(r, 'y'), id, 'one card');
        going.clear();
        c.tidy();
        eq(JSON.parse(asks.get(id).body).status, 'expired');
    });
    await test('the screen’s page is boxed in, and can’t set cookies on Nimbus', async () => {
        seen.length = 0;
        for (const p of [src, src + 'app.js', '/screen/nope/']) {
            const r = await req('GET', p, undefined, { 'x-nimbus-admin': 'secret' });
            const csp = r.headers.get('content-security-policy') || '';
            ok(/^sandbox /.test(csp) && !/allow-same-origin|allow-top-navigation|allow-popups/.test(csp), p + ': ' + csp);
            for (const h of ['set-cookie', 'clear-site-data', 'service-worker-allowed'])
                eq(r.headers.get(h), null, h);
        }
        ok(/<head><script>.*<title>Desk/s.test((await req('GET', src)).json), 'page');
        eq((await req('GET', src + 'app.js')).json, 'desk()');
        ok(seen.length > 1 && seen.every((h) => !h.cookie && !h['x-nimbus-admin'] && h.authorization?.startsWith('Basic ')), 'your sign-in must not reach the bot’s computer');
    });
    await test('Nimbus’s own pages can’t load a script from it', async () => { eq((await req('GET', src + 'app.js', undefined, { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'script' })).status, 403); eq((await req('GET', src, undefined, { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'iframe' })).status, 200); });
    await test('the live connection goes through Nimbus’s normal port', async () => {
        const { first, s } = await socket(src + 'api/websockets');
        ok(/ 101 /.test(first), first);
        const back = new Promise((r) => s.once('data', (d) => r(String(d))));
        s.write('hi');
        eq(await back, 'echo:hi');
        s.destroy();
        for (const p of ['/screen/' + '0'.repeat(48) + '/api/websockets', '/computer/1/api/websockets', '/']) {
            const x = await socket(p);
            ok(/ 404 /.test(x.first), p + ' ' + x.first);
            x.s.destroy();
        }
    });
    await test('a Local bot with its own computer runs on the model host, and on Claude only when that is down', async () => {
        const host = http.createServer((q, r) => { r.writeHead(q.url.startsWith('/v1/models') || q.url === '/props' ? 200 : 400, { 'content-type': 'application/json' }); r.end(q.url === '/props' ? '{"build_info":"b1"}' : '{"data":[{"id":"Ajax","max_model_len":40000}]}'); });
        await new Promise((r) => host.listen(0, '127.0.0.1', r));
        const url = `http://127.0.0.1:${host.address().port}`;
        const go = async (bot) => { const n = ran.length; eq((await req('POST', `/api/threads/bot%3A${bot}/messages`, { text: 'hi' })).status, 200); for (let i = 0; i < 100 && ran.length === n; i++)
            await sleep(50); ok(ran.length > n, 'never ran'); const { args, env } = ran[n]; return { model: args.includes('--model') ? args[args.indexOf('--model') + 1] : null, base: env.ANTHROPIC_BASE_URL || null, env, search: !args.join(' ').includes('--disallowedTools WebSearch') }; };
        try {
            eq((await req('PUT', '/api/settings', { local_model_url: url, local_model_auto: '0' })).status, 200);
            eq((await req('POST', '/api/local-models/check', {})).json.active, url);
            const made = (await req('POST', '/api/bots', { name: 'Loc', computer: true, provider: 'local', model: 'Ajax' })).json.id, a = await go(made);
            eq([a.model, a.base, a.env.CLAUDE_CODE_OAUTH_TOKEN, a.env.CLAUDE_CODE_MAX_CONTEXT_TOKENS], ['Ajax', url, '', '40000']);
            eq(a.search, false, 'llama.cpp can’t search the web');
            const c = await go(1);
            eq([c.base, c.search], [null, true], 'a Claude bot stays on Claude');
            host.closeAllConnections();
            host.close();
            eq((await req('POST', '/api/local-models/check', {})).json.active, '');
            await sleep(300);
            const b = await go(made);
            eq([b.model, b.base, b.search], [null, null, true], 'host down');
        }
        finally {
            host.closeAllConnections();
            host.close();
        }
    });
    await test('a bot with its own computer gets its skills and those of installed plugins, and nothing a link points at', async () => {
        const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
        const own = path.join(path.dirname(execFileSync('find', [TMP, '-name', 'nimbus.db'], { encoding: 'utf8' }).trim()), 'bots', '1', '.claude', 'skills'), cc = path.join(HOME, '.claude'), plug = (n) => path.join(cc, 'plugins', 'cache', n);
        put(path.join(own, 'menu', 'SKILL.md'), 'own menu');
        put(path.join(own, 'menu', 'ref', 'é.md'), 'more');
        put(path.join(own, 'huge', 'SKILL.md'), 'x'.repeat(6 << 20));
        put(path.join(own, 'notes', 'README.md'), 'not a skill');
        put(path.join(TMP, 'private', 'SKILL.md'), 'TOP-SECRET');
        fs.symlinkSync(path.join(TMP, 'private'), path.join(own, 'linked'));
        fs.symlinkSync(path.join(TMP, 'private', 'SKILL.md'), path.join(own, 'menu', 'leak.md'));
        for (const n of ['on', 'off']) {
            put(path.join(plug(n), 'skills', 'design-' + n, 'SKILL.md'), n);
            put(path.join(plug(n), 'hooks', 'hooks.json'), '{}');
        }
        put(path.join(plug('on'), 'skills', 'menu', 'SKILL.md'), 'plugin menu');
        put(path.join(cc, 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: Object.fromEntries(['on', 'off'].map((n) => [n + '@m', [{ scope: 'user', installPath: plug(n) }]])) }));
        put(path.join(cc, 'settings.json'), JSON.stringify({ enabledPlugins: { 'on@m': true, 'off@m': false } }));
        const go = async () => { const n = ran.length; eq((await req('POST', '/api/threads/bot%3A1/messages', { text: 'hi' })).status, 200); for (let i = 0; i < 100 && ran.length === n; i++)
            await sleep(50); ok(ran.length > n, 'never ran'); const { args, uploads: all } = ran[n], uploads = Object.fromEntries(Object.entries(all).filter(([k]) => k.endsWith('/skills.zip'))); return { dirs: args.filter((_, i) => args[i - 1] === '--plugin-dir'), uploads }; };
        const { dirs, uploads } = await go();
        eq(dirs, Object.keys(uploads).map((k) => '/config/work/uploads/' + k));
        ok(Object.keys(uploads).every((k) => /^[a-f0-9]{24}\/skills\.zip$/.test(k)), 'names every helper takes');
        const file = path.join(TMP, 'skills.zip'), open = (b64) => { fs.writeFileSync(file, Buffer.from(b64, 'base64')); return JSON.parse(execFileSync('python3', ['-I', '-c', 'import json,sys,zipfile\nz=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None\nprint(json.dumps({n: z.read(n).decode() for n in z.namelist()}))', file], { encoding: 'utf8' })); };
        const got = Object.values(uploads).map(open), named = (g) => JSON.parse(g['.claude-plugin/plugin.json']).name;
        eq(got.map(named), ['nimbus', 'on'], 'each plugin keeps its name');
        eq(Object.keys(got[0]).sort(), ['.claude-plugin/plugin.json', 'skills/menu/SKILL.md', 'skills/menu/ref/é.md']);
        eq(got[0]['skills/menu/SKILL.md'], 'own menu');
        eq([got[1]['skills/menu/SKILL.md'], got[1]['skills/design-on/SKILL.md']], ['plugin menu', 'on']);
        ok(!JSON.stringify(got).includes('TOP-SECRET'), 'a link leaked a file');
        const ask = async (text) => { const n = ran.length; await req('POST', '/api/threads/bot%3A1/messages', { text }); for (let i = 0; i < 100 && ran.length === n; i++)
            await sleep(50); return ran[n]; };
        const first = await ask('/menu for a bar'), hook = JSON.parse(first.args[first.args.indexOf('--settings') + 1]).hooks.Stop[0].hooks[0].command;
        ok(first.prompt.startsWith('/menu for a bar'), first.prompt);
        ok((await ask('/on:design-on a bar')).prompt.startsWith('/on:design-on a bar'), 'a plugin’s skill');
        ok(first.files[path.basename(hook.split(' ')[1])]?.includes('--finished'), hook);
        const other = (await ask('/tmp is full')).prompt;
        ok(other.endsWith('/tmp is full'), other);
        eq((await go()).dirs, dirs, 'the same skills keep their place');
        ok(/left out, too big: huge/.test(log), 'says what it left out');
        await req('PUT', '/api/features/connectors', { on: false, yes: true });
        eq((await go()).dirs, dirs.slice(0, 1), 'plugins stay out while Connectors is off');
        await req('PUT', '/api/features/connectors', { on: true, yes: true });
    });
    await test('switching the feature off or signing out closes the screen', async () => {
        await req('PUT', '/api/features/computers', { on: false, yes: true });
        eq((await req('GET', src)).status, 404, 'off');
        await req('PUT', '/api/features/computers', { on: true, yes: true });
        eq((await req('GET', src)).status, 200, 'on again');
        await req('POST', '/api/logout', {});
        eq((await req('GET', src)).status, 404, 'signed out');
        ok(/ 404 /.test((await socket(src + 'api/websockets')).first), 'live connection');
    });
}
finally {
    server.kill();
    desk.closeAllConnections();
    desk.close();
    helper.closeAllConnections();
    helper.close();
    await sleep(300);
    fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed.length} failed`);
if (failed.length)
    console.log('failed:', failed.join(', '), '\n' + log.slice(-1500));
process.exit(failed.length ? 1 : 0);
