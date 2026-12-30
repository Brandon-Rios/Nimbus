// Generated from src/test/gallery.mts by npm run build. Edit the TypeScript source.
// The Images page: only pictures from chats, sent and received apart, each picture once.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-gallery-')), DATA = path.join(TMP, 'data'), PORT = 21000 + Math.floor(Math.random() * 9000), BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-for-test-1';
fs.mkdirSync(DATA);
let pass = 0, fail = 0, log = '', cookie = '';
const eq = (a, b, what = '') => { if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`${what} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const test = async (n, f) => { try {
    await f();
    pass++;
    console.log('  ok  ', n);
}
catch (e) {
    fail++;
    console.log('  FAIL', n, '-', e.message);
} };
const p = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, env: { PATH: process.env.PATH, HOME: TMP, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DESKTOP_PORT: '0', NIMBUS_CLAUDE_PROXY_PORT: '0', NIMBUS_PREVIEW_PORT: String(PORT + 90), NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, CLAUDE_BIN: '/bin/false' } });
for (const o of [p.stdout, p.stderr])
    o.on('data', (d) => { log += d; });
const get = async (query = '') => { const r = await fetch(`${BASE}/api/drive/images${query}`, { headers: { cookie } }); if (!r.ok)
    throw new Error(await r.text()); return r.json(); }, names = (d) => d.items.map((i) => i.upload[0] + ':' + i.from);
try {
    for (let i = 0; !/Nimbus running/.test(log); i++) {
        if (i > 300)
            throw new Error('server start');
        await new Promise((r) => setTimeout(r, 100));
    }
    cookie = (await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) })).headers.get('set-cookie').split(';')[0];
    const db = new DatabaseSync(path.join(DATA, 'nimbus.db')), bot = Number(db.prepare("INSERT INTO bots (name) VALUES ('Painter')").run().lastInsertRowid), chat = 'bot:' + bot;
    // A picture as Nimbus keeps it: marked as already tagged, so nothing is sent to a model.
    const file = (c, name = 'image.png', more = {}) => { const f = { id: c.repeat(24), name, type: name.endsWith('.png') ? 'image/png' : 'text/plain', size: 3 }, d = path.join(DATA, 'uploads', f.id); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, name), 'png'); fs.writeFileSync(path.join(d, 'meta.json'), JSON.stringify({ ...f, tagged_at: 1, ...more })); return f; };
    const doc = (thread, name, ...ids) => { const id = Number(db.prepare("INSERT INTO file_docs (thread, name, latest, mime) VALUES (?,?,?,'image/png')").run(thread, name, ids.at(-1)).lastInsertRowid); ids.forEach((u, i) => db.prepare("INSERT INTO file_versions (doc_id, upload_id, version, author) VALUES (?,?,?,'user:0')").run(id, u, i + 1)); return id; };
    const say = (author, at, ...files) => db.prepare("INSERT INTO messages (thread, author, kind, body, files, created_at) VALUES (?,?,'text','x',?,?)").run(chat, author, JSON.stringify(files), at);
    const a = file('a'), b = file('b'), c = file('c', 'cat.png', { generated: true, prompt: 'a red cat', by: bot }), t = file('d', 'T_Wall_BaseColor.png'), n = file('e', 'notes.txt'), x = file('f', 'gone.png');
    doc(chat, 'image.png', a.id, b.id);
    doc(chat, 'cat.png', c.id);
    doc('drive:9', 'T_Wall_BaseColor.png', t.id);
    const gone = doc(chat, 'gone.png', x.id);
    db.prepare('UPDATE file_docs SET trashed_at=1 WHERE id=?').run(gone);
    say('user', 100, a, n);
    say('user', 200, b, x);
    say(String(bot), 300, c);
    say('user', 400, c);
    await test('only pictures from chats, newest first; pasted pictures with the same name all show', async () => { const d = await get(); eq(names(d), ['c:bot', 'b:you', 'a:you']); eq(d.counts, { all: 3, sent: 2, made: 1 }); });
    await test('sent and received apart; one sent back to a bot still counts as the bot’s', async () => { eq(names(await get('?view=sent')), ['b:you', 'a:you']); eq(names(await get('?view=made')), ['c:bot']); eq(names(await get('?bot=' + bot)), ['c:bot']); });
    await test('search, and a broken message does no harm', async () => { db.prepare("INSERT INTO messages (thread, author, kind, body, files) VALUES (?,'user','text','x','oops')").run(chat); eq(names(await get('?q=red+cat')), ['c:bot']); eq((await get('?q=wall')).total, 0); });
    db.close();
}
catch (e) {
    fail++;
    console.log('  FAIL setup -', e.message, log.slice(-600));
}
finally {
    p.kill();
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
