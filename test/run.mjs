// Generated from src/test/run.mts by npm run build. Edit the TypeScript source.
// Nimbus smoke tests: start a throwaway server on an empty data folder and check the core API (login, lockout,
// hooks, chats, uploads, file delete, redact, skills, settings, security headers). No Claude calls, so no usage.
// Run: npm test   (uses port 8795 and a temp folder, both removed afterwards)
import { createHmac } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// Hook calls carry the run's own token: "<run id>.<HMAC of the run id under the hook secret>" (runner.js runToken).
const tok = (run) => ({ 'x-nimbus-hook': `${run}.${createHmac('sha256', HOOK).update(String(run)).digest('hex')}` });
const PORT = 8795, BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-test-' + process.pid, HOOK = 'hook-test-' + process.pid;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-test-'));
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_HOOK_TOKEN: HOOK, NIMBUS_TRUSTED_PROXIES: '127.0.0.1' },
});
let log = '';
srv.stdout.on('data', (d) => { log += d; });
srv.stderr.on('data', (d) => { log += d; });
let cookie = '', pass = 0;
const failed = [];
async function req(method, p, body, headers = {}) {
    const r = await fetch(BASE + p, { method, redirect: 'manual', headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let json = null;
    try {
        json = JSON.parse(text);
    }
    catch { }
    return { status: r.status, json, text, headers: r.headers };
}
async function test(name, fn) {
    try {
        await fn();
        pass++;
        console.log('  ok  ', name);
    }
    catch (e) {
        failed.push(name);
        console.log('  FAIL', name, '-', e.message);
    }
}
const eq = (a, b, what = '') => { if (a !== b)
    throw new Error(`${what} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const ok = (v, what) => { if (!v)
    throw new Error(what); };
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const upload = async (name = 'a.png', data = PNG, type = 'image/png') => (await req('POST', '/api/uploads', { name, type, data })).json;
async function main() {
    for (let i = 0; i < 60 && !/Nimbus running/.test(log); i++)
        await new Promise((r) => setTimeout(r, 250));
    if (!/Nimbus running/.test(log))
        throw new Error('server did not start:\n' + log);
    const { db } = await import('node:sqlite').then((m) => ({ db: new m.DatabaseSync(path.join(DATA, 'nimbus.db')) }));
    console.log('Login');
    await test('API needs a login', async () => eq((await req('GET', '/api/state')).status, 401));
    await test('wrong password is refused', async () => eq((await req('POST', '/api/login', { password: 'nope' })).status, 401));
    await test('right password signs in (HttpOnly cookie)', async () => {
        const r = await req('POST', '/api/login', { password: PW });
        eq(r.status, 200);
        const c = r.headers.get('set-cookie') || '';
        ok(/HttpOnly/.test(c) && /SameSite=Lax/.test(c), 'cookie flags');
        cookie = c.split(';')[0];
    });
    await test('state loads', async () => { const r = await req('GET', '/api/state'); eq(r.status, 200); ok(Array.isArray(r.json.bots), 'bots list'); });
    await test('changes must be JSON (blocks cross-site forms)', async () => eq((await req('POST', '/api/bots', undefined, { 'content-type': 'application/x-www-form-urlencoded' })).status, 415));
    await test('lockout after 8 wrong tries, per address', async () => {
        for (let i = 0; i < 8; i++)
            await req('POST', '/api/login', { password: 'bad' }, { 'x-forwarded-for': '10.9.9.9' });
        eq((await req('POST', '/api/login', { password: PW }, { 'x-forwarded-for': '10.9.9.9' })).status, 429, 'locked device');
        eq((await req('POST', '/api/login', { password: PW }, { 'x-forwarded-for': '10.9.9.8' })).status, 200, 'other device');
    });
    await test('a made-up X-Forwarded-For hop can’t dodge the lockout', async () => eq((await req('POST', '/api/login', { password: PW }, { 'x-forwarded-for': '1.1.1.1, 10.9.9.9' })).status, 429));
    console.log('Security');
    await test('app pages only run Nimbus scripts (CSP)', async () => { const r = await req('GET', '/'); ok(/script-src 'self'/.test(r.headers.get('content-security-policy') || ''), 'csp header'); });
    await test('static files can’t escape public/', async () => { const r = await req('GET', '/../server.js'); ok(!/registerFiles/.test(r.text), 'leaked server.js'); });
    await test('hooks refuse a wrong token', async () => eq((await req('POST', '/api/hook/pretool', {}, { 'x-nimbus-hook': 'wrong' })).status, 403));
    await test('skills hook needs a running bot', async () => {
        eq((await req('GET', '/api/hook/skill?run=999', undefined, tok(999))).status, 403, 'no run');
        const bot = (await req('POST', '/api/bots', { name: 'Hook Bot' })).json.id;
        const run = Number(db.prepare("INSERT INTO runs (bot_id, thread, status) VALUES (?, ?, 'running')").run(bot, 'bot:' + bot).lastInsertRowid);
        eq((await req('GET', `/api/hook/skill?run=${run}`, undefined, tok(run))).status, 200, 'running run');
        const s = await req('POST', `/api/hook/skill?run=${run}`, { name: 'test-skill', description: 'Use in tests', body: 'Step 1' }, tok(run));
        eq(s.status, 200, 'save');
        const list = (await req('GET', '/api/extras/skills')).json.items;
        ok(list.find((x) => x.name === 'test-skill')?.pending, 'bot skill waits for OK');
        ok(fs.existsSync(path.join(DATA, 'bots', String(bot), '.claude', 'skills', 'test-skill')), 'author has it');
        const other = (await req('POST', '/api/bots', { name: 'Other Bot' })).json.id;
        await req('POST', '/api/extras/skills/test-skill/approve', {});
        ok(fs.existsSync(path.join(DATA, 'bots', String(other), '.claude', 'skills', 'test-skill')), 'shared after OK');
        db.prepare("UPDATE runs SET status='done' WHERE id=?").run(run);
        eq((await req('GET', `/api/hook/skill?run=${run}`, undefined, tok(run))).status, 403, 'finished run');
    });
    await test('skill revision: only bot-written skills, and a change is needed', async () => {
        eq((await req('POST', '/api/extras/skills/no-such-skill/revise', { feedback: 'shorter' })).status, 404, 'missing');
        eq((await req('POST', '/api/extras/skills/test-skill/revise', { feedback: '' })).status, 400, 'no change text');
        eq((await req('PUT', '/api/extras/skills/user-skill', { description: 'Use by hand', body: 'Step 1' })).status, 200, 'user skill');
        eq((await req('POST', '/api/extras/skills/user-skill/revise', { feedback: 'shorter' })).status, 400, 'not a bot skill');
    });
    await test('learning summary is a list (empty on a new install)', async () => {
        const r = await req('GET', '/api/extras/learning');
        eq(r.status, 200, 'status');
        ok(Array.isArray(r.json.items), 'items');
    });
    await test('Nimbus Code has a built-in coding agent that stays out of the bot list', async () => {
        const st = (await req('GET', '/api/state')).json;
        ok(st.codeAgent?.id, 'agent in state');
        eq(st.codeAgent.name, 'Code', 'agent name');
        ok(!st.bots.some((b) => b.id === st.codeAgent.id), 'not in the bot list');
        eq((await req('GET', '/api/state')).json.codeAgent.id, st.codeAgent.id, 'one agent, made once');
        const asker = (await req('POST', '/api/bots', { name: 'Asker' })).json.id;
        const run = Number(db.prepare("INSERT INTO runs (bot_id, thread, status) VALUES (?, ?, 'running')").run(asker, 'bot:' + asker).lastInsertRowid);
        eq((await req('POST', '/api/hook/ask', { fromRun: run, to: '#' + st.codeAgent.id, text: 'hi', wait: false }, tok(run))).status, 404, 'bots can’t message it');
        db.prepare("UPDATE runs SET status='done' WHERE id=?").run(run);
    });
    await test('approval: the hook waits and wakes on the decision, a second decision is refused', async () => {
        db.prepare("INSERT OR IGNORE INTO runs (id, bot_id, thread, status) VALUES (999003, 1, 'bot:1', 'running')").run(); // hook tokens only work for running runs
        const id = Number(db.prepare("INSERT INTO approvals (run_id, bot_id, thread, tool, input) VALUES (999003, 1, 'bot:1', 'Bash', '{\"command\":\"ls\"}')").run().lastInsertRowid);
        const waiting = req('GET', `/api/hook/approval/${id}`, undefined, tok(999003));
        await new Promise((r) => setTimeout(r, 200));
        eq((await req('POST', `/api/approvals/${id}`, { decision: 'approve' })).status, 200, 'decide');
        eq((await waiting).json.status, 'approved', 'hook woke with the decision');
        eq((await req('POST', `/api/approvals/${id}`, { decision: 'reject' })).status, 409, 'second decision refused');
    });
    await test('routes moved into modules still answer: projects, threads and Nimbus Code', async () => {
        const pr = await req('POST', '/api/projects', { name: 'Route check', members: [1] });
        eq(pr.status, 200, 'create project');
        eq((await req('PATCH', `/api/projects/${pr.json.id}`, { name: 'Route check 2' })).status, 200, 'rename project');
        eq((await req('DELETE', `/api/projects/${pr.json.id}`, {})).status, 200, 'delete project');
        eq((await req('GET', '/api/code/repos')).status, 200, 'code repos list');
    });
    await test('team memory: a bot-written fact reads as unverified until the user verifies it', async () => {
        const add = await req('POST', '/api/hook/facts', { text: 'test fact zebra', topic: 't' }, tok(999003));
        eq(add.status, 200, 'add');
        const find = async () => (await req('GET', '/api/hook/facts?q=zebra', undefined, tok(999003))).json.items.find((f) => f.id === add.json.id);
        eq((await find()).unverified, true, 'bot fact');
        eq((await req('PATCH', `/api/extras/facts/${add.json.id}`, { verified: 1 })).status, 200, 'verify');
        eq((await find()).unverified, false, 'after verify');
    });
    await test('sandbox access: the server data can\'t be opened to a bot, the SSH folder can', async () => {
        eq((await req('PUT', '/api/settings', { sandbox_access: JSON.stringify({ 4: [path.join(ROOT, 'data', 'nimbus.db')] }) })).status, 400, 'database'); // this copy's own database
        eq((await req('PUT', '/api/settings', { sandbox_access: JSON.stringify({ 4: ['~/.claude/.credentials.json'] }) })).status, 400, 'claude login');
        eq((await req('PUT', '/api/settings', { sandbox_access: '{bad' })).status, 400, 'bad json');
        eq((await req('PUT', '/api/settings', { sandbox_access: JSON.stringify({ 4: ['~/.ssh'] }) })).status, 200, 'ssh');
    });
    await test('bot web pages are served sandboxed', async () => {
        const f = await upload('page.html', Buffer.from('<script>1</script>').toString('base64'), 'text/html');
        const r = await req('GET', `/api/files/${f.id}/page.html?sandbox`);
        ok(/sandbox allow-scripts/.test(r.headers.get('content-security-policy') || ''), 'sandbox csp');
        const plain = await req('GET', `/api/files/${f.id}/page.html`);
        eq(plain.headers.get('content-type'), 'application/octet-stream', 'download type');
    });
    console.log('Bots and chats');
    let botId;
    await test('create, rename and delete a bot', async () => {
        const b = (await req('POST', '/api/bots', { name: 'Test Bot', role: 'tests' })).json;
        botId = b.id;
        ok(botId, 'id');
        eq((await req('PATCH', `/api/bots/${botId}`, { name: 'Renamed' })).json.name, 'Renamed');
        const tmp = (await req('POST', '/api/bots', { name: 'Throwaway' })).json.id;
        eq((await req("DELETE", `/api/bots/${tmp}`, {})).status, 200);
    });
    await test('unknown routes give 404 JSON', async () => eq((await req('GET', '/api/nope')).status, 404));
    await test('bad JSON gives a plain 400', async () => {
        const r = await fetch(BASE + '/api/bots', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: '{bad' });
        eq(r.status, 400);
    });
    console.log('Files');
    const addMsg = (files, body = '') => Number(db.prepare("INSERT INTO messages (thread, author, kind, body, files) VALUES (?, 'user', 'text', ?, ?)").run('bot:' + botId, body, JSON.stringify(files)).lastInsertRowid);
    await test('Word documents preview as HTML without LibreOffice', async () => {
        const { execFileSync } = await import('node:child_process');
        const docx = execFileSync('pandoc', ['-f', 'markdown', '-t', 'docx', '-o', '-'], { input: '# Quarterly plan\n\nShip the **beta**.' });
        const f = await upload('plan.docx', docx.toString('base64'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        const r = await req('GET', `/api/preview-html/${f.id}`);
        ok(r.status === 200 && /Quarterly plan/.test(r.json.html) && /<strong>beta<\/strong>/.test(r.json.html), 'html preview: ' + r.status);
        ok(!/<script/i.test(r.json.html), 'no scripts in preview');
        const png = await upload();
        ok((await req('GET', `/api/preview-html/${png.id}`)).status === 400, 'only Word documents');
    });
    await test('upload and download an image', async () => {
        const f = await upload();
        const r = await fetch(`${BASE}/api/files/${f.id}/a.png`, { headers: { cookie } });
        eq(r.status, 200);
        eq(r.headers.get('content-type'), 'image/png');
    });
    await test('raw upload streams a file (no base64) and returns it as an upload', async () => {
        const bytes = Buffer.alloc(3 * 1024 * 1024, 7);
        const r = await fetch(`${BASE}/api/uploads/raw?name=big.bin&type=application%2Foctet-stream`, { method: 'POST', headers: { cookie, 'x-nimbus-upload': '1' }, body: bytes });
        eq(r.status, 200);
        const f = await r.json();
        eq(f.size, bytes.length);
        ok(fs.readFileSync(path.join(DATA, 'uploads', f.id, f.name)).equals(bytes), 'same bytes');
    });
    await test('raw upload without the header is refused (cross-site form guard)', async () => {
        const r = await fetch(`${BASE}/api/uploads/raw?name=x.txt`, { method: 'POST', headers: { cookie, 'content-type': 'text/plain' }, body: 'hi' });
        eq(r.status, 415);
    });
    await test('delete one image: message with text stays', async () => {
        const f = await upload();
        const id = addMsg([f], 'look');
        eq((await req('DELETE', `/api/messages/${id}/files/${f.id}`, {})).status, 200);
        ok(!fs.existsSync(path.join(DATA, 'uploads', f.id)), 'file removed');
        eq(JSON.parse(db.prepare('SELECT files FROM messages WHERE id=?').get(id).files).length, 0, 'files left');
    });
    await test('delete the only image: empty message goes too', async () => {
        const f = await upload();
        const id = addMsg([f]);
        await req('DELETE', `/api/messages/${id}/files/all`, {});
        eq(db.prepare('SELECT COUNT(*) AS n FROM messages WHERE id=?').get(id).n, 0);
    });
    await test('deleting a newer same-name image keeps the older one', async () => {
        const a = await upload(), b = await upload();
        const doc = Number(db.prepare("INSERT INTO file_docs (thread, name, latest) VALUES (?, 'image.png', ?)").run('bot:' + botId, b.id).lastInsertRowid);
        db.prepare('INSERT INTO file_versions (doc_id, upload_id, version) VALUES (?,?,1), (?,?,2)').run(doc, a.id, doc, b.id);
        const id = addMsg([b]);
        await req('DELETE', `/api/messages/${id}/files/${b.id}`, {});
        eq(db.prepare('SELECT latest FROM file_docs WHERE id=?').get(doc)?.latest, a.id, 'points at older');
        ok(fs.existsSync(path.join(DATA, 'uploads', a.id)), 'older kept');
    });
    await test('can’t delete files a bot sent', async () => {
        const f = await upload();
        const id = Number(db.prepare("INSERT INTO messages (thread, author, kind, body, files) VALUES (?, ?, 'text', '', ?)").run('bot:' + botId, String(botId), JSON.stringify([f])).lastInsertRowid);
        eq((await req('DELETE', `/api/messages/${id}/files/${f.id}`, {})).status, 403);
    });
    await test('can’t delete while the bot hasn’t started on it', async () => {
        const f = await upload();
        const id = addMsg([f]);
        db.prepare('UPDATE messages SET queued=1 WHERE id=?').run(id);
        eq((await req('DELETE', `/api/messages/${id}/files/${f.id}`, {})).status, 409);
    });
    await test('redact replaces text everywhere', async () => {
        const id = Number(db.prepare("INSERT INTO messages (thread, author, kind, body) VALUES (?, 'user', 'text', 'my code is hunter2-secret ok')").run('bot:' + botId).lastInsertRowid);
        eq((await req('POST', `/api/messages/${id}/redact`, { text: 'hunter2-secret' })).status, 200);
        ok(!/hunter2/.test(db.prepare('SELECT body FROM messages WHERE id=?').get(id).body), 'still there');
    });
    console.log('Files page (drive)');
    const raw = async (name, buf, folder) => { const r = await fetch(`${BASE}/api/drive/upload?name=${encodeURIComponent(name)}${folder ? '&folder=' + folder : ''}`, { method: 'POST', headers: { cookie, 'x-nimbus-upload': '1' }, body: buf }); return { status: r.status, json: await r.json().catch(() => null) }; };
    let dvFolder, dvFile;
    await test('drive: raw upload without the upload header is refused', async () => eq((await fetch(`${BASE}/api/drive/upload?name=x.txt`, { method: 'POST', headers: { cookie }, body: 'x' })).status, 415));
    await test('drive: folder, upload into it, same name makes version 2', async () => {
        dvFolder = (await req('POST', '/api/drive/folders', { name: 'Taxes' })).json.id;
        const a = await raw('plan.txt', Buffer.from('one'), dvFolder);
        eq(a.status, 200);
        dvFile = a.json.id;
        const b = await raw('plan.txt', Buffer.from('two!'), dvFolder);
        eq(b.json.id, dvFile, 'same doc');
        eq(b.json.versions, 2);
        eq(b.json.size, 4);
    });
    await test('drive: a folder can’t move inside itself', async () => {
        const sub = (await req('POST', '/api/drive/folders', { name: 'Sub', parent: dvFolder })).json.id;
        eq((await req('POST', '/api/drive/items', { op: 'move', folders: [dvFolder], to: sub })).status, 400);
    });
    await test('drive: rename refuses a name already taken there', async () => {
        await raw('other.txt', Buffer.from('x'), dvFolder);
        eq((await req('POST', '/api/drive/items', { op: 'rename', files: [dvFile], name: 'other.txt' })).status, 409);
    });
    await test('drive: trash a folder hides it and its files; restore brings both back', async () => {
        await req('POST', '/api/drive/items', { op: 'trash', folders: [dvFolder] });
        eq((await req('GET', '/api/drive/list')).json.folders.length, 0, 'root folders');
        eq((await req('GET', '/api/drive/list?q=plan')).json.files.length, 0, 'search hits');
        const t = (await req('GET', '/api/drive/list?view=trash')).json;
        eq(t.folders.length, 1);
        eq(t.files.length, 0, 'files inside stay under the folder');
        await req('POST', '/api/drive/items', { op: 'restore', folders: [dvFolder] });
        eq((await req('GET', `/api/drive/list?folder=${dvFolder}`)).json.files.length, 2);
    });
    await test('drive: delete forever only works from the trash', async () => {
        await req('POST', '/api/drive/items', { op: 'delete', files: [dvFile] });
        ok((await req('GET', `/api/drive/file/${dvFile}`)).status === 200, 'deleted while not in trash');
    });
    await test('drive: zip of a folder is a valid archive', async () => {
        const r = await fetch(`${BASE}/api/drive/zip?folders=${dvFolder}`, { headers: { cookie } });
        const b = Buffer.from(await r.arrayBuffer());
        eq(r.status, 200);
        eq(b.readUInt32LE(0), 0x04034b50, 'zip signature');
        eq(b.readUInt32LE(b.length - 22), 0x06054b50, 'end record');
        ok(b.includes(Buffer.from('Taxes/plan.txt')), 'path inside');
    });
    await test('drive: download supports ranges', async () => {
        const f = (await req('GET', `/api/drive/file/${dvFile}`)).json;
        const r = await fetch(`${BASE}/api/files/${f.upload}/plan.txt`, { headers: { cookie, range: 'bytes=1-2' } });
        eq(r.status, 206);
        eq(await r.text(), 'wo');
    });
    console.log('Settings');
    await test('settings validate input', async () => eq((await req('PUT', '/api/settings', { thread_limit: '9' })).status, 400));
    await test('settings save all or nothing', async () => {
        eq((await req('PUT', '/api/settings', { usage_guard_pct: '20', thread_limit: '9' })).status, 400);
        ok((await req('GET', '/api/settings')).json.usage_guard_pct !== '20', 'earlier field was saved anyway');
    });
    await test('memory edit refuses to overwrite a newer version', async () => {
        const m = (await req('GET', `/api/bots/${botId}/memory`)).json;
        fs.appendFileSync(path.join(DATA, 'bots', String(botId), 'MEMORY.md'), '- bot learned this meanwhile\n');
        eq((await req('PUT', `/api/bots/${botId}/memory`, { text: 'mine', hash: m.hash })).status, 409);
        ok(fs.readFileSync(path.join(DATA, 'bots', String(botId), 'MEMORY.md'), 'utf8').includes('meanwhile'), 'bot line kept');
        const m2 = (await req('GET', `/api/bots/${botId}/memory`)).json;
        eq((await req('PUT', `/api/bots/${botId}/memory`, { text: m2.text + '- mine\n', hash: m2.hash })).status, 200);
    });
    await test('trusted proxy: real device address is used', async () => {
        eq((await req('PUT', '/api/settings', { trusted_proxies: '127.0.0.1' })).status, 200);
        for (let i = 0; i < 8; i++)
            await req('POST', '/api/login', { password: 'bad' }, { 'x-forwarded-for': '10.7.7.7' });
        eq((await req('POST', '/api/login', { password: PW }, { 'x-forwarded-for': '10.7.7.6' })).status, 200, 'other device still in');
    });
    await test('secret settings are never sent back', async () => {
        await req('PUT', '/api/settings', { agent_token: 'abc-secret' });
        eq((await req('GET', '/api/settings')).json.agent_token, '__saved__');
    });
    await test('widgets: list is empty for a bot with none', async () => { const r = await req('GET', '/api/widgets?bot=1'); eq(r.status, 200); eq(r.json.widgets.length, 0); });
    await test('widgets: pinning a missing widget is a 404', async () => eq((await req('POST', '/api/widgets/999/pin', {})).status, 404));
    await test('widgets: bots must be in a running run to propose one', async () => eq((await req('POST', '/api/hook/widgets', { runId: 1, action: 'list' }, tok(1))).status, 403));
    await test('widgets: the bot hook needs the hook token', async () => eq((await req('POST', '/api/hook/widgets', { runId: 1, action: 'list' })).status, 403));
    // Locks out 127.0.0.1 itself, so it runs last among the login tests.
    await test('X-Forwarded-For is ignored unless the sender is a trusted proxy', async () => {
        eq((await req('PUT', '/api/settings', { trusted_proxies: '192.0.2.1' })).status, 200, 'set proxies');
        for (let i = 0; i < 8; i++)
            await req('POST', '/api/login', { password: 'bad' }, { 'x-forwarded-for': '10.6.6.6' });
        eq((await req('POST', '/api/login', { password: PW }, { 'x-forwarded-for': '10.6.6.5' })).status, 429, 'spoofed address dodged the lockout');
    });
    await test('document library searches past the original 200 rows, sorts and paginates', async () => {
        const d = (await req('POST', '/api/docs', { title: 'A library test', markdown: 'One unusual phrase: Jasmine 12%' })).json;
        const insert = db.prepare("INSERT INTO docs(id,title,updated_at,bot_id) VALUES (?,?,unixepoch()+1,1)");
        for (let i = 0; i < 205; i++)
            insert.run('library_fixture_' + i, 'Report ' + i);
        const list = async (query) => (await req('GET', '/api/docs?library=1&' + query)).json;
        eq((await req('GET', '/api/docs')).json.length, 200);
        const matches = await list('q=jasmine%2012%25');
        eq(matches.total, 1);
        eq(matches.items[0].id, d.id);
        ok(matches.items[0].preview.includes('Jasmine'), 'text preview');
        const page = await list('view=bots&offset=192');
        eq(page.total, 205);
        eq(page.items.length, 13);
        eq((await list('sort=title')).items[0].id, d.id);
        db.prepare("DELETE FROM docs WHERE id GLOB 'library_fixture_*'").run();
    });
    await test('document stars, comments and reversible archive leave content and history intact', async () => {
        const d = (await req('POST', '/api/docs', { title: 'Review draft', markdown: 'Keep this paragraph.' })).json;
        const url = '/api/docs/' + d.id;
        const flag = (field, value) => req('PATCH', url + '/library', { field, value });
        const contains = async (view) => (await req('GET', '/api/docs?library=1&view=' + view)).json.items.some(i => i.id === d.id);
        eq((await flag('title', true)).status, 400);
        eq((await flag('starred', true)).status, 200);
        ok(await contains('starred'), 'star');
        const comment = (await req('POST', url + '/comments', { body: 'Review this' })).json;
        ok(await contains('review'), 'open comment');
        await req('POST', url + '/comments/' + comment.id + '/resolve', {});
        ok(!await contains('review'), 'resolved comment');
        await flag('archived', true);
        ok(await contains('archive') && !await contains('all'), 'archived');
        await flag('archived', false);
        ok(await contains('starred'), 'star preserved');
        const restored = (await req('GET', url)).json;
        eq(restored.rev, d.rev);
        eq(restored.blocks[0].md, 'Keep this paragraph.');
        eq((await req('GET', url + '/export/md')).status, 200);
        await req('DELETE', url, {});
        eq(db.prepare('SELECT count(*) n FROM doc_library WHERE doc_id=?').get(d.id).n, 0);
    });
    await test('Mission Control searches the workspace, forks chat context and copies interrupted runs without launching tools', async () => {
        const bot = (await req('POST', '/api/bots', { name: 'Context bot' })).json.id;
        const thread = 'bot:' + bot;
        const message = db.prepare("INSERT INTO messages(thread,author,kind,body) VALUES (?,'user','text','sample reference')").run(thread).lastInsertRowid;
        const run = db.prepare("INSERT INTO runs(bot_id,thread,prompt,status) VALUES (?,?,'copied run','interrupted')").run(bot, thread).lastInsertRowid;
        eq((await req('GET', '/api/missions')).status, 200);
        eq((await req('POST', '/api/missions', { team: [] })).status, 400);
        eq((await req('POST', '/api/context-note', { thread, note: 'sample reference' })).status, 200);
        for (const request of [{ thread, message, bot }, { run, bot }]) {
            const r = await req('POST', '/api/context-note', request);
            eq(r.status, 200);
            const view = await req('GET', '/api/insights?thread=' + encodeURIComponent(r.json.thread));
            eq(view.status, 200);
            ok(view.json.pin.includes(request.run ? 'copied run' : 'sample reference'), 'copied context');
            eq(db.prepare('SELECT count(*) n FROM runs WHERE thread=?').get(r.json.thread).n, 0);
        }
        db.prepare("INSERT INTO team_facts(text) VALUES ('sample reference')").run();
        const search = await req('GET', '/api/search?workspace=1&q=sample');
        eq(search.status, 200);
        ok(search.json.extra.some(x => x.kind === 'Memory'), 'workspace search');
        eq((await req('POST', '/api/messages/' + message + '/redact', { text: 'sample reference' })).status, 200);
        eq(db.prepare("SELECT count(*) n FROM context_notes WHERE note LIKE '%sample reference%'").get().n, 0);
    });
    await test('sign out ends the session', async () => {
        await req('POST', '/api/logout', {});
        eq((await req('GET', '/api/state')).status, 401);
    });
}
main().catch((e) => { failed.push('setup'); console.error(e.message); }).finally(() => {
    srv.kill();
    fs.rmSync(DATA, { recursive: true, force: true });
    console.log(`\n${pass} passed, ${failed.length} failed${failed.length ? ': ' + failed.join(', ') : ''}`);
    if (/unhandled rejection|uncaught/i.test(log))
        console.log('Server log had errors:\n' + log.split('\n').filter((l) => /unhandled|uncaught|Error/.test(l)).slice(0, 10).join('\n'));
    process.exit(failed.length ? 1 : 0);
});
