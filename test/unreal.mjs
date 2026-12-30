// Generated from src/test/unreal.mts by npm run build. Edit the TypeScript source.
// The Unreal link: the real helper (bin/nimbus_unreal.py) runs in a stand-in for Unreal's Python, on a stand-in PC.
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { writeGlb } from '../models3d.js';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.dirname(HERE), PORT = Number(process.env.NIMBUS_TEST_PORT) || 8874, BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-' + process.pid, HOOK = 'hook-' + process.pid;
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-unreal-'))), DATA = path.join(TMP, 'data'), PCDIR = path.join(TMP, 'appdata'), LIB = path.join(TMP, 'assets');
for (const d of [DATA, PCDIR, LIB])
    fs.mkdirSync(d);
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
const tri = Buffer.concat([Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer), Buffer.from(new Uint16Array([0, 1, 2, 0]).buffer)]);
const GLB = writeGlb({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }], buffers: [{ byteLength: tri.length }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }] }, tri);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
fs.writeFileSync(path.join(PCDIR, 'made.glb'), GLB);
fs.writeFileSync(path.join(PCDIR, 'made.png'), PNG);
fs.writeFileSync(path.join(LIB, 'old_chair 2.glb'), GLB);
fs.writeFileSync(path.join(LIB, 'thing.stl'), 'solid x');
fs.writeFileSync(path.join(LIB, 'SM_Lost.uasset'), 'x');
for (const m of ['BaseColor', 'Normal_GL', 'ORM', 'Roughness'])
    fs.writeFileSync(path.join(LIB, `T_Oak_${m}.png`), Buffer.concat([PNG, Buffer.from(m)]));
let log = '', cookie = '', token = '', on = true, unreal = null;
const jobs = [];
const p = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, env: { PATH: process.env.PATH, HOME: TMP, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DESKTOP_PORT: '0', NIMBUS_CLAUDE_PROXY_PORT: '0', NIMBUS_PREVIEW_PORT: String(PORT + 90), NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_HOOK_TOKEN: HOOK, NIMBUS_SMB_CONF: path.join(TMP, 'smb.conf'), ...(process.env.NIMBUS_BPY ? { NIMBUS_BPY: process.env.NIMBUS_BPY } : {}) } });
p.stdout.on('data', (d) => { log += d; });
p.stderr.on('data', (d) => { log += d; });
const call = async (m, at, b) => { const r = await fetch(BASE + at, { method: m, headers: { cookie, 'content-type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }), t = await r.text(); if (!r.ok)
    throw Object.assign(new Error(JSON.parse(t).error || t), { status: r.status }); return JSON.parse(t); };
const until = async (what, fn, ms = 20_000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) {
    const v = await fn();
    if (v)
        return v;
} throw new Error('never: ' + what); };
const idOf = async (n) => (await call('GET', '/api/studio/library?q=' + encodeURIComponent(n))).items[0]?.id, state = () => JSON.parse(fs.readFileSync(path.join(PCDIR, 'state.json'), 'utf8')), open = () => { unreal = spawn('python3', ['-I', path.join(HERE, 'fixtures', 'unreal-fake.py'), path.join(ROOT, 'bin')], { env: { PATH: process.env.PATH, APPDATA: PCDIR }, stdio: ['ignore', 'ignore', 'pipe'] }); unreal.stderr.on('data', (d) => { log += d; }); };
const finish = async () => await until('finished', async () => { const s = await call('GET', '/api/studio/unreal?state=1'); return !s.running && s; }, 90_000), fails = async (fn) => { try {
    await fn();
}
catch (e) {
    return String(e.message);
} throw new Error('it should not work'); };
let says = ''; // the shared folder's address that this PC can open
async function pc() {
    const head = { 'x-nimbus-pc': token, 'x-nimbus-apps': Buffer.from(JSON.stringify({ apps: [{ id: 'unreal', name: 'Unreal Engine', open: true }] })).toString('base64') }, at = (s) => path.join(PCDIR, s.replace('%APPDATA%', '').replaceAll('\\', '/'));
    const run = async (j) => {
        const a = j.args;
        jobs.push(j);
        if (j.cmd === 'read') {
            const f = fs.readFileSync(at(a.path));
            await fetch(`${BASE}/api/pc/blob/${a.up}`, { method: 'POST', headers: { ...head, 'x-nimbus-upload': '1', 'content-type': 'application/octet-stream' }, body: new Uint8Array(f) });
            return {};
        }
        if (j.cmd === 'write') {
            const f = Buffer.from(await (await fetch(`${BASE}/api/pc/blob/${a.down}`, { headers: head })).arrayBuffer()), to = at(a.path);
            fs.mkdirSync(path.dirname(to), { recursive: true });
            fs.writeFileSync(to + '.nimbus-part', f);
            fs.renameSync(to + '.nimbus-part', to);
            return {};
        }
        if (j.cmd === 'ls') {
            if (/^\\\\deny/.test(says))
                throw new Error("The user didn't allow access to " + a.path);
            if (!says || !a.path.startsWith(says))
                throw new Error('The network path was not found.');
            return { items: [] };
        }
        if (j.cmd === 'open') {
            if (says.endsWith('!'))
                throw new Error('No application is associated with the specified file for this operation.');
            return { message: 'Opened' };
        }
        if (j.cmd === 'run')
            return { text: 'Nimbus link installed in C:\\Users\\x\\Documents\\UnrealEngine\\Python' };
        throw new Error('Unknown command ' + j.cmd);
    };
    while (on) {
        const r = await fetch(BASE + '/api/pc/poll', { headers: head }).then((x) => x.json()).catch(() => null);
        if (!r) {
            await sleep(100);
            continue;
        }
        if (r.job)
            run(r.job).then((v) => ({ ok: true, ...v }), (e) => ({ ok: false, error: e.message })).then((v) => fetch(BASE + '/api/pc/result', { method: 'POST', headers: { ...head, 'content-type': 'application/json' }, body: JSON.stringify({ id: r.job.id, ...v }) })).catch(() => { });
    }
}
try {
    await until('server', () => /Nimbus running/.test(log));
    cookie = (await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) })).headers.get('set-cookie').split(';')[0];
    await call('POST', '/api/studio/store', { dir: LIB });
    await until('scan', async () => (await call('GET', '/api/studio/library')).all >= 4);
    await test('without a PC it says so', async () => { ok(/No PC is linked/.test(await fails(() => call('GET', '/api/studio/unreal'))), 'message'); });
    const { code } = await call('POST', '/api/pc/code', {});
    token = (await (await fetch(BASE + '/api/pc/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name: 'Desk' }) })).json()).token;
    pc();
    await until('PC', async () => (await call('GET', '/api/studio/unreal').catch(() => null)));
    await test('with Unreal closed nothing is sent, and setting up asks on the PC', async () => {
        eq((await call('GET', '/api/studio/unreal')).linked, false);
        await call('POST', '/api/studio/unreal/send', { id: await idOf('old_chair') });
        ok(/isn’t linked/.test((await finish()).failed[0]), 'closed');
        await call('POST', '/api/studio/unreal/setup', {});
        const r = jobs.find((j) => j.cmd === 'run');
        ok(/UnrealEngine\\Python/.test(r.args.command) && !/Remove-Item|Invoke-/.test(r.args.command), r.args.command);
    });
    await test('Open in Blender opens the file in the shared folder, and saves nothing elsewhere', async () => {
        fs.mkdirSync(path.join(LIB, 'Props/Old room'), { recursive: true });
        fs.writeFileSync(path.join(LIB, 'Props/Old room/room.blend'), 'BLENDER');
        await call('POST', '/api/studio/store/scan', {});
        const id = await until('found', () => idOf('room.blend')), go = (b = {}) => call('POST', `/api/studio/assets/${id}/open`, b), did = () => jobs.splice(0).map((j) => [j.cmd, j.args.path]);
        ok(/isn’t shared yet/.test(await fails(go)), 'not shared');
        fs.writeFileSync(path.join(TMP, 'smb.conf'), `[Assets]\n  path = ${fs.realpathSync(LIB)}\n`);
        did();
        ok(/press Connect drive/.test(await fails(go)), 'not connected');
        ok(did().every((x) => x[0] === 'ls'), 'only looked');
        const name = `\\\\${os.hostname()}\\Assets`;
        says = name;
        eq((await go()).name, 'room.blend');
        eq(did().at(-1), ['open', name + '\\Props\\Old room\\room.blend']);
        await go();
        eq(did(), [['ls', name], ['open', name + '\\Props\\Old room\\room.blend']], 'remembers the address');
        says = '\\\\deny';
        ok(/didn’t allow it/.test(await fails(go)), 'no');
        eq(did().length, 1, 'a no is not asked again');
        says = '';
        const chair = await idOf('old_chair');
        ok(/isn’t a Blender file/.test(await fails(() => call('POST', `/api/studio/assets/${chair}/open`, {}))), 'other files');
        ok(/isn’t a Blender file/.test(await fails(() => go({ file: 'f'.repeat(24) }))), 'other ids');
        did();
    });
    open();
    await test('it finds the open project, and old jobs are not done late', async () => { const u = await until('linked', async () => { const x = await call('GET', '/api/studio/unreal'); return x.linked && x; }); eq([u.project, u.engine, u.old, u.export], ['mhproj', '5.8.0', false, true]); });
    await test('a model lands under /Game/Nimbus with a proper name, and again as a new one', async () => {
        const id = await idOf('old_chair');
        await call('POST', '/api/studio/unreal/send', { id });
        const s = await finish();
        eq(s.failed, []);
        ok(/mhproj at \/Game\/Nimbus\/Models\/OldChair_02\/SM_OldChair_02/.test(s.said), s.said);
        ok(state().calls.some((c) => c[0] === 'save' && /OldChair_02$/.test(c[1])), 'saved');
        await call('POST', '/api/studio/unreal/send', { id });
        ok(/OldChair_02_02\/SM_OldChair_02/.test((await finish()).said), 'second');
    });
    await test('a texture set gets the right settings and one material', async () => {
        const oak = (await call('GET', '/api/studio/library?q=T_Oak')).items;
        eq([oak.length, oak[0].parts.length], [1, 3], JSON.stringify(oak));
        await call('POST', '/api/studio/unreal/send', { id: oak[0].id });
        const s = await finish();
        eq(s.failed, []);
        ok(/Materials\/M_Oak/.test(s.said), s.said);
        const a = state().assets, t = (n) => a['/Game/Nimbus/Textures/T_Oak/T_Oak_' + n];
        eq([t('BaseColor').srgb, t('Normal').srgb, t('Normal').compression_settings, t('Normal').flip_green_channel, t('ORM').compression_settings], [true, false, 'TC_NORMALMAP', true, 'TC_MASKS']);
        eq(a['/Game/Nimbus/Materials/M_Oak'].links.map((l) => l.join()).sort(), ['BaseColor,RGB,MP_BASE_COLOR', 'Normal,RGB,MP_NORMAL', 'ORM,B,MP_METALLIC', 'ORM,R,MP_AMBIENT_OCCLUSION', 'Roughness,R,MP_ROUGHNESS']);
    });
    await test('what cannot go says why', async () => {
        await call('POST', '/api/studio/unreal/send', { id: await idOf('SM_Lost') });
        ok(/already an Unreal file/.test((await finish()).failed[0]), 'uasset');
        if (!process.env.NIMBUS_BPY) {
            await call('POST', '/api/studio/unreal/send', { id: await idOf('thing') });
            ok(/Install the renderer/.test((await finish()).failed[0]), 'stl');
        }
        fs.writeFileSync(path.join(PCDIR, 'playing'), '');
        await call('POST', '/api/studio/unreal/send', { id: await idOf('T_Oak') });
        ok(/game is playing/.test((await finish()).failed[0]), 'playing');
        fs.rmSync(path.join(PCDIR, 'playing'));
    });
    await test('the list shows what Nimbus can take, with your selection first', async () => { const d = await call('GET', '/api/studio/unreal/list'); eq(d.items[0].path, '/Game/Props/SM_Elliot'); eq(d.items[0].chosen, true); ok(!d.items.some((x) => /Maps/.test(x.path)), 'maps'); eq((await call('GET', '/api/studio/unreal/list?q=props+t_')).items.map((x) => x.path), ['/Game/Props/T_Elliot']); });
    await test('meshes, textures and materials come into Assets', async () => {
        await call('POST', '/api/studio/unreal/get', { paths: ['/Game/Props/SM_Elliot', '/Game/Props/T_Elliot', '/Game/Props/M_Elliot', '/Game/Props/Gone', '/Game/../x'] });
        const s = await finish();
        eq([s.added.length, s.failed.length], [3, 2], JSON.stringify(s));
        const [m, t, mat] = await Promise.all(s.added.map((i) => call('GET', '/api/studio/assets/' + i)));
        eq([m.file.name, m.kind, m.source, t.file.name, t.kind, mat.kind], ['SM_Elliot.glb', 'model', 'Unreal Engine', 'T_Elliot.png', 'texture', 'material']);
        eq(m.checked.info.triangles, 1);
        fs.appendFileSync(path.join(PCDIR, 'made.png'), 'new');
        await call('POST', '/api/studio/unreal/get', { paths: ['/Game/Props/T_Elliot'] });
        const again = await finish();
        eq(again.added, [t.id], 'the same one');
        ok((await call('GET', '/api/studio/assets/' + t.id)).file.size > t.file.size, 'new version');
    });
    await test('bots can send and get too, and the asset is theirs', async () => {
        const db = new DatabaseSync(path.join(DATA, 'nimbus.db')), bot = Number(db.prepare("INSERT INTO bots (name) VALUES ('Builder')").run().lastInsertRowid);
        await call('POST', '/api/studio/bots', { app: 'unreal', bot, on: true });
        const run = Number(db.prepare("INSERT INTO runs (bot_id, thread, prompt, status, source) VALUES (?,?,'x','running','user')").run(bot, 'bot:' + bot).lastInsertRowid), h = { 'content-type': 'application/json', 'x-nimbus-hook': `${run}.${createHmac('sha256', HOOK).update(String(run)).digest('hex')}` };
        const use = async (name, args) => { const r = await (await fetch(BASE + '/api/hook/studio/mcp', { method: 'POST', headers: h, body: JSON.stringify({ app: 'unreal', message: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } }) })).json(); return r.replies?.[0]?.result?.content?.[0]?.text || JSON.stringify(r); };
        const t = await use('nimbus_use_asset', { id: await idOf('old_chair') });
        ok(/open project at \/Game\/Nimbus\/Models\/OldChair_02/.test(t), t);
        fs.writeFileSync(path.join(PCDIR, 'made.glb'), GLB);
        const s = await use('nimbus_save_asset', { kind: 'model', name: 'x', file: '/Game/Nimbus/Models/OldChair_02/SM_OldChair_02' });
        ok(/^Saved to Assets/.test(s), s);
        const a = (await call('GET', '/api/studio/library?q=SM_OldChair_02')).items[0];
        eq([a.bot, a.source], ['Builder', 'Unreal Engine']);
        db.close();
    });
    await test('the helper only takes files Nimbus sent, and only the jobs it knows', async () => {
        const go = async (job) => { const id = Math.random().toString(16).slice(2).padEnd(24, 'a').slice(0, 24), dir = path.join(PCDIR, 'Nimbus/assets/unreal'); fs.writeFileSync(path.join(dir, 'jobs', id + '.json'), JSON.stringify(job)); const f = path.join(dir, 'out', id, 'result.json'); await until('answer', () => fs.existsSync(f)); return JSON.parse(fs.readFileSync(f, 'utf8')); };
        ok(/did not come from Nimbus/.test((await go({ op: 'model', name: 'x', file: 'in/../../../made.glb' })).error), 'outside');
        ok(/older than Nimbus/.test((await go({ op: 'python', code: '1' })).error), 'unknown');
        ok(/not an asset/.test((await go({ op: 'export', path: '/Engine/x' })).error), 'engine');
    });
}
catch (e) {
    failed.push('setup');
    console.log('  FAIL setup -', e.message, log.slice(-900));
}
finally {
    on = false;
    unreal?.kill();
    p.kill();
    await sleep(300);
    fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
