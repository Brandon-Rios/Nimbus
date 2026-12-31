// Generated from src/test/chat-models.mts by npm run build. Edit the TypeScript source.
// A 3D model a bot finishes appears under its reply by itself, once, and "show" puts one in the chat on request.
// A fake claude does what a bot does: it writes a GLB and runs bin/studio.mjs. Port 8843, no AI usage.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { writeGlb } from '../models3d.js';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), PORT = 8843, BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-models-' + process.pid;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-models-')), BOX = path.join(DATA, 'box.glb'), CLAUDE = path.join(DATA, 'claude');
const pos = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
fs.writeFileSync(BOX, writeGlb({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'SM_Mug' }], meshes: [{ name: 'SM_Mug', primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }], bufferViews: [{ buffer: 0, byteLength: pos.length }], buffers: [{ byteLength: pos.length }] }, pos));
fs.writeFileSync(CLAUDE, `#!${process.execPath}
const { execFileSync } = require('child_process'), fs = require('fs'); let input = '', said = '';
const bin = (name, ...a) => { try { said += execFileSync(process.execPath, [${JSON.stringify(path.join(ROOT, 'bin'))} + '/' + name, ...a], { encoding: 'utf8' }); } catch (e) { said += e.stderr || e.message; } };
let ran = false; process.stdin.on('data', (d) => { input += d; if (!ran && input.includes('\\n')) { try { input = JSON.parse(input.split('\\n')[0]).message.content; } catch { return; } run(); } }).on('end', () => run());
function run() {
  if (ran) return; ran = true;
  if (/^\\[nimbus-/.test(input)) return;
  const own = ['--source', 'Blender', '--license', 'Own work'];
  if (/make a mug/.test(input)) { fs.copyFileSync(${JSON.stringify(BOX)}, 'SM_Mug.glb'); bin('studio.mjs', 'add', 'SM_Mug.glb', ...own); }
  if (/make and send/.test(input)) { fs.copyFileSync(${JSON.stringify(BOX)}, 'SM_Cup.glb'); bin('send-file.mjs', 'SM_Cup.glb', 'The cup'); bin('studio.mjs', 'add', 'SM_Cup.glb', ...own); }
  if (/show it/.test(input)) bin('studio.mjs', 'show', '1', '--caption', 'Here it is');
  if (/show text/.test(input)) { fs.writeFileSync('a.txt', 'x'); bin('studio.mjs', 'show', 'a.txt'); }
  console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'done: ' + said, session_id: 's1', total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 } }));
}
`, { mode: 0o755 });
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, HOME: DATA, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DESKTOP_PORT: '0', NIMBUS_CLAUDE_PROXY_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_TRUSTED_PROXIES: '', CLAUDE_BIN: CLAUDE } });
let log = '', cookie = '';
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
const req = async (method, p, body) => { const r = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) }); return r.json().catch(() => null); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), ok = (c, msg) => { if (!c)
    throw new Error(msg); };
let pass = 0;
const failed = [];
const test = async (name, fn) => { try {
    await fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    failed.push(name);
    console.log('  FAIL', name, '-', e.message);
} };
try {
    for (let i = 0; i < 160 && !/Nimbus running/.test(log); i++)
        await sleep(250);
    ok(/Nimbus running/.test(log), 'server did not start:\n' + log);
    const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
    cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    const bot = await req('POST', '/api/bots', { name: 'Modeller' }), at = `/api/threads/${encodeURIComponent('bot:' + bot.id)}/messages`;
    // Sends a message and returns what the bot posted for it: the texts and the names of their files.
    const send = async (text) => {
        const mine = async () => (await req('GET', at)).filter((m) => m.author === String(bot.id) && ['text', 'error'].includes(m.kind)), was = (await mine()).length;
        await req('POST', at, { text });
        let now = [];
        for (let i = 0; i < 160; i++) {
            await sleep(200);
            now = (await mine()).slice(was);
            if (now.some((m) => /^done:/.test(m.body)))
                break;
        }
        ok(now.length, `no reply to “${text}”\n` + log.slice(-500));
        return now.map((m) => ({ body: m.body, files: JSON.parse(m.files || '[]').map((f) => f.name) }));
    };
    console.log('3D models in the chat');
    await test('a finished model is under the reply', async () => { const r = await send('make a mug'); ok(r.length === 1 && r[0].files.join() === 'SM_Mug.glb', JSON.stringify(r)); ok(/live 3D view/.test(r[0].body), 'the bot is told: ' + r[0].body); });
    await test('the next reply doesn’t repeat it', async () => { const r = await send('just talk'); ok(r.length === 1 && !r[0].files.length, JSON.stringify(r)); });
    await test('a model the bot sent itself isn’t shown twice', async () => { const r = await send('make and send'); ok(r.flatMap((m) => m.files).join() === 'SM_Cup.glb', JSON.stringify(r)); });
    await test('a saved model can be shown again', async () => { const r = await send('show it'); ok(r[0].body === 'Here it is' && r[0].files.join() === 'SM_Mug.glb', JSON.stringify(r)); });
    await test('other files are refused with the reason', async () => { const r = await send('show text'); ok(/opens GLB/.test(r[0].body) && !r[0].files.length, JSON.stringify(r)); });
    await test('every open app hears when something you asked for is finished', async () => {
        const stop = new AbortController(), r = await fetch(BASE + '/api/events?c=soundtest1&t=home', { headers: { cookie }, signal: stop.signal });
        let got = '';
        (async () => { for await (const c of r.body)
            got += Buffer.from(c).toString(); })().catch(() => { });
        await send('just talk');
        await sleep(200);
        stop.abort();
        const e = /event: run_end\ndata: (.*)/.exec(got);
        ok(e, 'no run_end');
        const d = JSON.parse(e[1]);
        ok(d.how === 'done' && d.asked === true && d.thread === 'bot:' + bot.id, e[1]);
    });
    await test('bots are told the chat can show 3D', async () => { const brief = fs.readFileSync(path.join(DATA, 'bots', String(bot.id), 'CLAUDE.md'), 'utf8'); ok(/live 3D view/.test(brief), 'brief'); });
}
finally {
    srv.kill();
    await sleep(300);
    fs.rmSync(DATA, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed.length} failed`);
if (failed.length)
    process.exit(1);
