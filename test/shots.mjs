// Generated from src/test/shots.mts by npm run build. Edit the TypeScript source.
// Render shots, with a stand-in for the Blender engine: what is made, in which order, and what happens when it goes wrong.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), PORT = Number(process.env.NIMBUS_TEST_PORT) || 8871, BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-' + process.pid;
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-shots-'))), DATA = path.join(TMP, 'data'), LIB = path.join(TMP, 'assets'), LOG = path.join(TMP, 'made');
fs.mkdirSync(DATA);
fs.mkdirSync(LIB);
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
const FAKE = path.join(TMP, 'engine');
fs.writeFileSync(FAKE, `#!${process.execPath}
const fs = require('fs'), path = require('path'); console.log('{"ready":"0"}');
require('readline').createInterface({ input: process.stdin }).on('line', (l) => { const j = JSON.parse(l), n = path.basename(j.file); if (j.op === 'shrink') { for (const x of j.files) fs.writeFileSync(x.out, 'small ' + path.basename(x.file)); return console.log(JSON.stringify({ id: j.id, ok: true })); } if (j.op === 'look') return setTimeout(() => { fs.appendFileSync(${JSON.stringify(LOG)} + '.looks', n + '\\n'); if (n.startsWith('bad')) return console.log(JSON.stringify({ id: j.id, ok: false, error: 'no' })); if (n.startsWith('b.')) return console.log(JSON.stringify({ id: j.id, ok: true, none: true })); fs.writeFileSync(j.out, 'glTF of ' + n); console.log(JSON.stringify({ id: j.id, ok: true, missing: 0 })); }, 300); fs.appendFileSync(${JSON.stringify(LOG)}, n + '\\n');
  setTimeout(() => { if (n.startsWith('crash')) process.exit(1); if (n.startsWith('bad')) return console.log(JSON.stringify({ id: j.id, ok: false, error: 'Nothing to show' })); fs.writeFileSync(j.out, 'RIFFpicture of ' + n + ' in ' + path.basename(j.root || 'none')); console.log(JSON.stringify({ id: j.id, ok: true, ms: 150, missing: n.startsWith('lost') ? 2 : 0 })); }, 150); });
`, { mode: 0o755 });
for (const n of ['a.fbx', 'b.fbx', 'crash.fbx', 'bad.obj', 'lost.fbx', 'c.blend', 'M_Oak.blend', 'x.uasset'])
    fs.writeFileSync(path.join(LIB, n), 'model ' + n);
for (let i = 0; i < 12; i++)
    fs.writeFileSync(path.join(LIB, `z${i}.fbx`), 'z' + i);
const CLAUDE = path.join(TMP, 'claude'), ASKED = path.join(TMP, 'asked');
fs.writeFileSync(CLAUDE, `#!${process.execPath}
const fs = require('fs'); let s = ''; process.stdin.on('data', (d) => { s += d; }).on('end', () => { const say = (r) => console.log(JSON.stringify({ type: 'system' }) + '\\n' + JSON.stringify({ type: 'result', ...r }));
  if (fs.existsSync(${JSON.stringify(path.join(TMP, 'limit'))})) return say({ is_error: true, result: 'usage limit reached' });
  const c = JSON.parse(s).message.content, names = c.filter((x) => x.type === 'text').slice(1).map((x) => x.text), pics = c.filter((x) => x.type === 'image').map((x) => Buffer.from(x.source.data, 'base64').toString()); fs.appendFileSync(${JSON.stringify(ASKED)}, JSON.stringify([names, pics]) + '\\n');
  say({ result: 'Here: ' + JSON.stringify(names.map((_, i) => ({ n: i + 1, caption: 'A thing', tags: ['Wooden', 'a<b>', 'seat'] })).filter((_, i) => !/odd/.test(names[i]))) }); });
`, { mode: 0o755 });
fs.writeFileSync(path.join(LIB, 'odd.png'), 'odd picture');
fs.writeFileSync(path.join(LIB, 'wall.tga'), 'a wall');
fs.writeFileSync(path.join(TMP, 'limit'), '');
let log = '', cookie = '';
const p = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, env: { PATH: process.env.PATH, HOME: TMP, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DESKTOP_PORT: '0', NIMBUS_CLAUDE_PROXY_PORT: '0', NIMBUS_PREVIEW_PORT: String(PORT + 90), NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_CODE_DIR: TMP, NIMBUS_BPY: FAKE, CLAUDE_BIN: CLAUDE, NIMBUS_TAG_EVERY: "400" } });
p.stdout.on('data', (d) => { log += d; });
p.stderr.on('data', (d) => { log += d; });
const call = async (m, at, b) => { const r = await fetch(BASE + at, { method: m, headers: { cookie, 'content-type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }), t = await r.text(); if (!r.ok)
    throw Object.assign(new Error(`${m} ${at}: ${r.status} ${t.slice(0, 160)}`), { status: r.status }); try {
    return JSON.parse(t);
}
catch {
    return t;
} };
const until = async (what, fn, ms = 15_000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) {
    const v = await fn();
    if (v)
        return v;
} throw new Error('never: ' + what); }, view = async () => (await call('GET', '/api/studio/store')).shots, idOf = async (n) => (await call('GET', '/api/studio/library?q=' + n)).items.find((x) => x.file.name === n).file.id;
try {
    await until('server', async () => /Nimbus running/.test(log));
    cookie = (await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) })).headers.get('set-cookie').split(';')[0];
    await call('POST', '/api/studio/shots/setup', { on: false });
    await call('POST', '/api/studio/store', { dir: LIB });
    await until('scan', async () => (await call('GET', '/api/studio/library')).counts.model >= 17);
    await test('a .blend is a Blender file, not a model, and still gets a picture', async () => { const c = (await call('GET', '/api/studio/library')).counts; eq([c.model, c.blend, c.material], [17, 1, 1]); eq((await call('GET', '/api/studio/library?kind=blend')).items.map((x) => x.file.name), ['c.blend']); });
    await test('switched off, nothing is rendered and pages use the quick preview', async () => { const id = await idOf('a.fbx'); eq(await call('POST', '/api/studio/shots', { ids: [id] }), { have: [], waiting: [], now: '' }); await sleep(400); ok(!fs.existsSync(LOG), 'rendered while off'); });
    await test('what is on the screen goes first', async () => { const b = await idOf('b.fbx'), a = await idOf('a.fbx'); await call('POST', '/api/studio/shots/setup', { on: true }); eq(await call('POST', '/api/studio/shots', { ids: [b, a] }), { have: [], waiting: [b, a], now: '' }); await until('both', async () => (await call('POST', '/api/studio/shots', { ids: [b, a] })).have.length === 2); eq(fs.readFileSync(LOG, 'utf8').split('\n').slice(0, 2), ['b.fbx', 'a.fbx']); ok(String(await call('GET', '/api/studio/shot/' + b)).startsWith('RIFFpicture of b.fbx in assets'), 'the picture'); });
    await test('the rest follows by itself, past a crash and a file with nothing in it', async () => { const v = await until('all', async () => { const x = await view(); return x.left === 0 && x; }, 25_000); eq([v.total, v.made, v.failed], [18, 16, 2]); const f = await until('full ones', async () => { const x = await view(); return x.small === 0 && x; }, 25_000); eq([f.made, f.left], [16, 0]); const all = fs.readFileSync(LOG, 'utf8'); ok(!/M_Oak|uasset/.test(all), 'only models'); eq(all.split('\n').filter((x) => x === 'crash.fbx').length, 1, 'crash tries'); });
    await test('a failed one says so and is not tried again until you ask', async () => { const id = await idOf('bad.obj'); eq(await call('POST', '/api/studio/shots', { ids: [id] }), { have: [], waiting: [], now: '' }); await call('POST', '/api/studio/shots/setup', { retry: true }); await until('tried again', async () => fs.readFileSync(LOG, 'utf8').split('\n').filter((x) => x === 'bad.obj').length === 2); });
    await test('a changed model gets a new picture', async () => { const was = await idOf('a.fbx'); fs.writeFileSync(path.join(LIB, 'a.fbx'), 'a much better model'); const id = await until('new version', async () => { const x = await idOf('a.fbx'); return x !== was && x; }); await call('POST', '/api/studio/shots', { ids: [id] }); await until('new picture', async () => (await call('POST', '/api/studio/shots', { ids: [id] })).have.length); });
    await test('the live view gets a copy with its textures, made once', async () => {
        const look = (id) => fetch(BASE + '/api/studio/look/' + id, { headers: { cookie } }), id = await idOf('lost.fbx'), first = await Promise.all([look(id), look(id)]);
        eq(first.map((r) => r.status), [202, 202]);
        const r = await until('a copy', async () => { const x = await look(id); return x.status === 200 && x; });
        eq(r.headers.get('content-type'), 'model/gltf-binary');
        eq(await r.text(), 'glTF of lost.fbx');
        eq(await (await look(id)).text(), 'glTF of lost.fbx');
        for (const n of ['b.fbx', 'bad.obj']) {
            const x = await idOf(n), a = await until(n, async () => { const y = await look(x); return y.status === 200 && y; });
            eq(await a.json(), { none: true }, n);
            await look(x);
        }
        eq(fs.readFileSync(LOG + '.looks', 'utf8').trim().split('\n'), ['lost.fbx', 'b.fbx', 'bad.obj'], 'each made once');
        eq(await (await look('f'.repeat(24))).json(), { none: true });
        eq(await (await look('..%2Fx')).json(), { none: true });
        eq((await fetch(BASE + '/api/studio/look/' + id)).status, 401, 'needs a login');
        eq(fs.readdirSync(path.join(DATA, 'studio-looks')).filter((x) => /tmp/.test(x)), []);
    });
    await test('odd ids are ignored', async () => { eq(await call('POST', '/api/studio/shots', { ids: ['../../x', 5, 'f'.repeat(24)] }), { have: [], waiting: [], now: '' }); eq(await call('GET', '/api/studio/shot/' + 'f'.repeat(24)).catch((e) => e.status), 404); });
    await test('AI tags wait for your limit, then a dozen assets go in one question', async () => {
        const work = async () => (await call('GET', '/api/studio/work')).tags;
        await until('waiting', async () => /limit/.test((await work()).why));
        eq((await work()).done, 0);
        fs.rmSync(path.join(TMP, 'limit'));
        await call('POST', '/api/studio/tags/setup', { on: true });
        const v = await until('tagged', async () => { const x = await work(); return x.left === 0 && x; }, 30_000);
        eq([v.failed, v.done], [1, v.total - 1], JSON.stringify(v));
        const asked = fs.readFileSync(ASKED, 'utf8').trim().split('\n').map((x) => JSON.parse(x));
        eq(asked[0][0].length, 12);
        ok(asked.some((x) => x[1].includes('small wall.tga')), 'any format');
        ok(asked[0][1][0].startsWith('RIFFpicture'), 'the render');
    });
    await test('tags are added to yours, and search finds them', async () => { const a = (await call('GET', '/api/studio/library?q=wall')).items[0]; eq(a.tags, 'wall, wooden, ab, seat'); eq(a.prompt, 'A thing'); ok((await call('GET', '/api/studio/library?q=wooden')).all > 10, 'found'); });
}
catch (e) {
    failed.push('setup');
    console.log('  FAIL setup -', e.message, log.slice(-600));
}
finally {
    p.kill();
    await sleep(300);
    fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
