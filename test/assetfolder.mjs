// Generated from src/test/assetfolder.mts by npm run build. Edit the TypeScript source.
// The asset folder, end to end on this machine: choosing it, scanning, tags, groups, moves, changes, duplicates, a disk
// that goes away, uploading a folder, and bots' files landing there.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { writeGlb } from '../models3d.js';
import { groupFiles, mapOf, nameTags, skipName } from '../assetwalk.js';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), PORT = Number(process.env.NIMBUS_TEST_PORT) || 8876, BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-' + process.pid;
const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-assetfolder-'))), DATA = path.join(TMP, 'data'), LIB = path.join(TMP, 'disk', 'assets');
fs.mkdirSync(DATA);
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
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
let uniq = 0;
const pic = () => Buffer.concat([PNG, Buffer.from('n' + ++uniq)]), glb = () => writeGlb({ asset: { version: '2.0' }, extras: { n: ++uniq } }, Buffer.alloc(4));
const put = (at, b) => { const f = path.join(LIB, at); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); };
console.log('What belongs together');
const g = (list, refs = {}) => groupFiles(list.map((p) => ({ path: p, refs: refs[p] || [] }))).map((x) => `${x.kind} ${x.main}${x.parts.length ? ' + ' + x.parts.map((p) => `${path.basename(p.path)}=${p.label}`).join(', ') : ''}`);
await test('texture maps are recognised in the usual spellings', () => {
    for (const [n, m] of [['Wood_BaseColor.png', 'Color'], ['wood_diff_2k.jpg', 'Color'], ['wood_nor_gl_4k.exr', 'Normal'], ['Wood049_2K-PNG_NormalGL.png', 'Normal'], ['Oak-Roughness.png', 'Roughness'], ['metal_plate_arm_1k.png', 'Packed'], ['Tile_AO.1001.png', 'Ambient occlusion'], ['WoodAlbedo.png', 'Color']])
        eq(mapOf(n)?.map, m, n);
    for (const n of ['holiday.png', 'night_sky.jpg', 'IMG_2041.jpg', 'cover-final.png'])
        eq(mapOf(n)?.map, undefined, n);
});
await test('a texture set is one texture asset, not a material', () => eq(g(['T/Oak_Normal.png', 'T/Oak_BaseColor.png', 'T/Oak_Roughness.png']), ['texture T/Oak_BaseColor.png + Oak_Normal.png=Normal, Oak_Roughness.png=Roughness']));
await test('materials are shaders: Substance, MTL, MaterialX, Unity and Unreal files', () => { eq(g(['m/Rust.sbsar', 'm/Oak.mtlx', 'm/old.mtl', 'm/Skin.mat', 'u/M_Wall.uasset', 'u/MI_Wall_Red.uasset', 'u/T_Wall_N.uasset', 'u/SM_Wall.uasset', 'Materials/Glow.uasset', 'Materials/T_x.uasset', 'u/ABP_Man.uasset', 'p/part.3mf']).sort(), ['material Materials/Glow.uasset', 'material m/Oak.mtlx', 'material m/Rust.sbsar', 'material m/Skin.mat', 'material m/old.mtl', 'material u/MI_Wall_Red.uasset', 'material u/M_Wall.uasset', 'model p/part.3mf', 'model u/SM_Wall.uasset', 'other u/ABP_Man.uasset', 'texture Materials/T_x.uasset', 'texture u/T_Wall_N.uasset']); eq(g(['m/M_Oak.blend', 'm/M_Oak.glb']), ['material m/M_Oak.glb + M_Oak.blend=Blender file']); eq(g(['o/a.obj', 'o/a.mtl'], { 'o/a.obj': ['o/a.mtl'] }), ['model o/a.obj + a.mtl=MTL']); });
await test('a .blend by itself is a Blender file, not a model; M_ ones stay materials', () => eq(g(['w/room.blend', 'w/M_Oak.blend', 'x/lamp.blend', 'x/lamp.glb']), ['blend w/room.blend', 'material w/M_Oak.blend', 'model x/lamp.glb + lamp.blend=Blender file']));
await test('a model in several formats is one asset, with its picture', () => eq(g(['p/chair.blend', 'p/chair.fbx', 'p/chair.png', 'p/table.fbx']), ['model p/chair.fbx + chair.blend=Blender file, chair.png=Picture', 'model p/table.fbx']));
await test('a model takes the files it names, and its texture folder', () => { eq(g(['c/a.gltf', 'c/a.bin', 'c/tex/a_col.png', 'c/b.glb'], { 'c/a.gltf': ['c/a.bin', 'c/tex/a_col.png'] }), ['model c/a.gltf + a.bin=BIN, a_col.png=Color', 'model c/b.glb']); eq(g(['r/robot.fbx', 'r/textures/skin.png']), ['model r/robot.fbx + skin.png=Texture']); });
await test('photos beside each other stay photos', () => { eq(g(['trip/photo_a.png', 'trip/photo_d.png']), ['image trip/photo_a.png', 'image trip/photo_d.png']); eq(g(['one.fbx', 'cat.jpg']).length, 2); });
await test('tags come from folders and names, without the noise', () => { eq(nameTags('Medieval Props/Oak barrel/SM_OakBarrel_v2.fbx'), ['oak', 'barrel', 'medieval', 'props']); ok(skipName('.nimbus') && skipName('$RECYCLE.BIN') && skipName('chair.blend1') && !skipName('chair.blend'), 'skips'); });
let log = '';
const start = () => { log = ''; const p = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, env: { PATH: process.env.PATH, HOME: TMP, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DESKTOP_PORT: '0', NIMBUS_CLAUDE_PROXY_PORT: '0', NIMBUS_PREVIEW_PORT: String(PORT + 90), NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_CODE_DIR: TMP }, stdio: ['ignore', 'pipe', 'pipe'] }); p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; }); return p; };
let server = start(), cookie = '';
const up = async () => { for (let i = 0; i < 100 && !/Nimbus running/.test(log); i++)
    await sleep(100); if (!/Nimbus running/.test(log))
    throw new Error('server: ' + log); };
const req = async (method, p, body) => { const r = await fetch(BASE + p, { method, headers: { cookie, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }), t = await r.text(); let json = null; try {
    json = JSON.parse(t);
}
catch { /* a file */ } return { status: r.status, json, text: t }; };
const good = async (m, p, b) => { const r = await req(m, p, b); if (r.status !== 200)
    throw new Error(`${m} ${p}: ${r.status} ${r.text.slice(0, 200)}`); return r.json; };
const store = (b) => (b ? good('POST', '/api/studio/store', b) : good('GET', '/api/studio/store')), lib = (o = {}) => good('GET', '/api/studio/library?' + new URLSearchParams(o));
const settled = async () => { for (let i = 0; i < 200; i++) {
    const s = await store();
    if (!s.scan.running)
        return s;
    await sleep(50);
} throw new Error('the scan never ends'); }, scan = async () => { await settled(); const was = (await store()).scan.at; await good('POST', '/api/studio/store/scan', {}); for (let i = 0; i < 200; i++) {
    const s = await store();
    if (!s.scan.running && s.scan.at !== was) {
        if (s.scan.error)
            throw new Error(s.scan.error);
        return s.scan;
    }
    await sleep(50);
} throw new Error('no scan'); };
const byName = async (n) => (await lib({ q: n })).items.find((x) => x.file.name === n);
try {
    await up();
    const r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
    cookie = r.headers.get('set-cookie').split(';')[0];
    const db = new DatabaseSync(path.join(DATA, 'nimbus.db'));
    console.log('Choosing the folder');
    await test('it finds the setup and the disks', async () => { const s = await store(); ok(['proxmox', 'container', 'docker', 'linux', 'mac', 'windows'].includes(s.where), s.where); ok(s.disks.length && s.disks.every((d) => d.total > 0), 'disks'); eq(s.dir, ''); });
    await test('folders that would do harm are refused', async () => { for (const dir of ['/', '/etc/x', DATA, path.join(DATA, 'in'), ROOT, 'assets', ''])
        eq((await req('POST', '/api/studio/store', { dir })).status, 400, dir); ok(!fs.existsSync(path.join(DATA, '.nimbus')), 'nothing left behind'); });
    if (process.getuid?.() !== 0)
        await test('a folder it can’t use gives the command that fixes it', async () => { const p = path.join(TMP, "it's closed"); fs.mkdirSync(p, { mode: 0o500 }); const x = await req('POST', '/api/studio/store', { dir: path.join(p, 'a') }); eq(x.status, 400); ok(/^sudo bash '.*share-assets\.sh' '.*it'\\''s closed\/a' --owner \w+$/.test(x.json.command), x.json.command); });
    const old = await good('POST', '/api/uploads', { name: 'SM_Old.glb', type: '', data: glb().toString('base64') });
    await good('POST', '/api/studio/assets', { file: old.id, record: { tags: 'before' } });
    put('Medieval/Oak barrel/SM_Barrel.glb', glb());
    put('Medieval/Oak barrel/SM_Barrel.blend', 'BLENDER-file');
    put('Medieval/Oak barrel/License.txt', 'Released under CC0 1.0. <script>alert(1)</script>');
    for (const m of ['BaseColor', 'Normal', 'Roughness'])
        put(`Surfaces/Brick_${m}.png`, pic());
    put('Music/theme song.mp3', 'ID3x');
    put('notes.pdf', 'x');
    put('.hidden/x.png', pic());
    fs.symlinkSync('/etc', path.join(LIB, 'link'));
    fs.writeFileSync(path.join(TMP, 'secret.png'), pic());
    fs.symlinkSync(path.join(TMP, 'secret.png'), path.join(LIB, 'secret.png'));
    const same = glb();
    put('Crates/crate.glb', same);
    put('Copies/crate copy.glb', same);
    await test('choosing a folder scans it', async () => { const s = await store({ dir: LIB }); eq(s.dir, LIB); eq(s.online, true); await sleep(200); const x = (await settled()).scan; eq(x.error, ''); eq([x.added, x.copies, x.ignored], [7, 1, 1]); ok(fs.existsSync(path.join(LIB, '.nimbus/library.json')), 'mark'); });
    await test('files are grouped, tagged and get their licence', async () => {
        const d = await lib();
        eq(d.counts, { audio: 1, model: 3, texture: 1 });
        const b = await byName('SM_Barrel.glb');
        eq(b.tags, 'barrel, oak, medieval');
        eq(b.license, 'CC0 (public domain)');
        eq(b.parts.map((p) => [p.name, p.label]), [['SM_Barrel.blend', 'Blender file']]);
        eq(b.folder, 'Medieval/Oak barrel');
        ok(b.checked, 'checked');
        const m = (await lib({ kind: 'texture' })).items[0];
        eq(m.file.name, 'Brick_BaseColor.png');
        eq(m.parts.map((p) => p.label), ['Normal', 'Roughness']);
        eq((await lib({ q: 'medieval' })).total, 1, 'found by folder');
    });
    await test('nothing in the folder was touched, and links are not followed', async () => { ok(fs.existsSync(path.join(LIB, 'Copies/crate copy.glb')), 'copy stays'); eq((await lib({ q: 'secret' })).total, 0); eq((await lib({ q: 'passwd' })).total, 0); });
    await test('files open and download, in parts too', async () => { const b = await byName('SM_Barrel.glb'), u = `/api/files/${b.file.id}/x`, all = await fetch(BASE + u, { headers: { cookie } }); eq((await all.arrayBuffer()).byteLength, b.file.size); const part = await fetch(BASE + u, { headers: { cookie, range: 'bytes=0-3' } }); eq(part.status, 206); eq(await part.text(), 'glTF'); });
    await test('they show in Files with the same folders', async () => { const top = (await good('GET', '/api/drive/list')).folders.find((f) => f.name === 'Asset library'), in1 = await good('GET', '/api/drive/list?folder=' + top.id); ok(in1.folders.some((f) => f.name === 'Medieval'), 'folders'); });
    console.log('Keeping up with changes');
    await test('a second scan changes nothing', async () => { const n = (await lib()).all, x = await scan(); eq([x.added, x.changed, x.missing], [0, 0, 0]); eq((await lib()).all, n); });
    await test('checks at the same time never call a working disk disconnected', async () => { for (let i = 0; i < 10; i++) {
        const [, ...all] = await Promise.all([good('POST', '/api/studio/store/scan', {}), ...Array.from({ length: 12 }, () => store())]);
        ok(all.every((s) => s.online && !s.why), JSON.stringify(all.find((s) => !s.online)?.why));
    } eq((await settled()).scan.error, ''); });
    await test('a moved and renamed file keeps its id, tags and record', async () => { const a = await byName('SM_Barrel.glb'); await good('POST', '/api/studio/assets/' + a.id, { tags: 'mine' }); fs.mkdirSync(path.join(LIB, 'Props')); fs.renameSync(path.join(LIB, 'Medieval/Oak barrel/SM_Barrel.glb'), path.join(LIB, 'Props/SM_Cask.glb')); const x = await scan(); eq([x.added, x.missing], [0, 0]); const b = await byName('SM_Cask.glb'); eq(b.id, a.id); eq(b.tags, 'mine'); eq(b.folder, 'Props'); eq((await req('GET', `/api/files/${b.file.id}/x`)).status, 200); });
    await test('a changed file gets a new address, same asset', async () => { const a = await byName('SM_Cask.glb'); await sleep(20); const nb = glb(); put('Props/SM_Cask.glb', nb); await scan(); /* Nimbus's own follow-up scan may find it first, so check the result, not one scan's count */ /* Nimbus's own follow-up scan may find it first, so check the result, not one scan's count */ const b = await byName('SM_Cask.glb'); eq(b.id, a.id); ok(b.file.id !== a.file.id, 'new address'); eq(b.file.size, nb.length); eq((await req('GET', `/api/files/${a.file.id}/x`)).status, 404); });
    await test('a map that arrives later joins its set', async () => { put('Surfaces/Brick_Height.png', pic()); await scan(); eq((await lib({ kind: 'texture' })).items[0].parts.length, 3); eq((await lib({ q: 'brick_height' })).total, 0, 'not on its own'); });
    await test('a missing file keeps its record and comes back', async () => { const a = await byName('theme song.mp3'), f = path.join(LIB, 'Music/theme song.mp3'), aside = path.join(TMP, 'aside.mp3'); fs.renameSync(f, aside); eq((await scan()).missing, 1); const m = (await lib({ missing: '1' })).items; eq(m.map((x) => [x.id, x.missing]), [[a.id, true]]); eq((await req('GET', `/api/files/${a.file.id}/x`)).status, 404); fs.renameSync(aside, f); eq((await scan()).missing, 0); eq((await byName('theme song.mp3')).missing, false); });
    await test('when the first of two copies goes, the other takes its place', async () => { const a = await byName('crate.glb') || await byName('crate copy.glb'), first = a.file.name === 'crate.glb', other = first ? 'crate copy.glb' : 'crate.glb'; fs.rmSync(path.join(LIB, first ? 'Crates' : 'Copies', a.file.name)); await scan(); await sleep(1500); await settled(); const x = await scan(); eq(x.missing, 0, 'missing'); eq((await byName(other))?.id, a.id); });
    await test('an asset you removed stays away', async () => { const a = await byName('theme song.mp3'); await good('DELETE', '/api/studio/assets/' + a.id, {}); await scan(); eq((await lib({ q: 'theme' })).total, 0); ok(fs.existsSync(path.join(LIB, 'Music/theme song.mp3')), 'the file stays'); });
    await test('a program’s own test files and MATLAB data are no assets, also when they already were', async () => {
        const n = (await lib()).all;
        put('Tool/lib/snd/beep.wav', 'RIFFbeep');
        put('Tool/data.mat', '%YAML 1.1 x');
        put('Tool/Wall.mat', '%YAML 1.1\nMaterial: wall');
        await scan();
        eq((await lib()).all, n + 3);
        eq((await byName('Wall.mat')).kind, 'material');
        const beep = await byName('beep.wav');
        put('Tool/lib/snd-1.0.dist-info/LICENSE', 'x');
        await sleep(20);
        put('Tool/data.mat', 'MATLAB 5.0 MAT-file');
        const x = await scan();
        eq(x.missing, 0);
        eq((await lib()).all, n + 1);
        eq((await req('GET', `/api/files/${beep.file.id}/x`)).status, 404);
        ok(fs.existsSync(path.join(LIB, 'Tool/lib/snd/beep.wav')) && fs.existsSync(path.join(LIB, 'Tool/data.mat')), 'the files stay');
        eq((await scan()).added, 0);
    });
    console.log('Changes, as they happen');
    const soon = async (what, fn) => { const t = Date.now(); for (;;) {
        if (await fn()) {
            const ms = Date.now() - t;
            console.log(`       ${what}: ${ms} ms`);
            ok(ms < 4000, `${what} took ${ms} ms`);
            return;
        }
        if (Date.now() - t > 8000)
            throw new Error('never noticed: ' + what);
        await sleep(25);
    } };
    await test('a new, changed, moved or deleted file is noticed without a scan', async () => {
        eq((await settled()).scan.live, true);
        put('Surfaces/Moss.sbsar', 'moss');
        await soon('new file', () => byName('Moss.sbsar'));
        const a = await byName('Moss.sbsar');
        eq(a.kind, 'material');
        await sleep(30);
        put('Surfaces/Moss.sbsar', 'moss, but greener');
        await soon('changed file', async () => (await byName('Moss.sbsar')).file.id !== a.file.id);
        put('New/Deep/er/SM_Lamp.glb', glb());
        await soon('new folders', () => byName('SM_Lamp.glb'));
        const l = await byName('SM_Lamp.glb');
        eq(l.folder, 'New/Deep/er');
        put('New/Deep/er/SM_Lamp.blend', 'BLENDER x');
        await soon('its other format', async () => (await byName('SM_Lamp.glb')).parts.length === 1);
        fs.renameSync(path.join(LIB, 'New'), path.join(LIB, 'Newer'));
        await soon('renamed folder', async () => (await byName('SM_Lamp.glb')).folder === 'Newer/Deep/er');
        eq((await byName('SM_Lamp.glb')).id, l.id);
        eq((await byName('SM_Lamp.glb')).missing, false);
        put('Newer/Deep/er/more.wav', 'RIFFmore');
        await soon('a file in the renamed folder', () => byName('more.wav'));
        fs.renameSync(path.join(LIB, 'Newer'), path.join(TMP, 'gone'));
        await soon('deleted folder', async () => (await byName('SM_Lamp.glb')).missing);
        eq((await scan()).missing, 3);
        fs.renameSync(path.join(TMP, 'gone'), path.join(LIB, 'Newer'));
        await soon('folder is back', async () => !(await byName('SM_Lamp.glb')).missing);
        eq((await scan()).missing, 0);
    });
    await test('a big file still being copied is taken when it is whole', async () => { const f = path.join(LIB, 'Surfaces/big.uasset'), h = fs.openSync(f, 'w'), part = Buffer.alloc(3e6, 7); for (let i = 0; i < 6; i++) {
        fs.writeSync(h, part);
        await sleep(250);
    } fs.closeSync(h); await soon('big file', async () => (await byName('big.uasset'))?.file.size === 18e6); await scan(); });
    await test('two big files that differ in one byte are two assets, equal ones are one', async () => { const b = Buffer.alloc(9.5e6, 3); fs.writeFileSync(path.join(LIB, 'Surfaces/one.uasset'), b); b[Math.floor(1.9e6)] = 4; fs.writeFileSync(path.join(LIB, 'Surfaces/two.uasset'), b); fs.writeFileSync(path.join(LIB, 'Surfaces/three.uasset'), b); await sleep(1700); const x = await scan(); ok(await byName('one.uasset'), 'one'); eq([await byName('two.uasset'), await byName('three.uasset')].filter(Boolean).length, 1); eq(x.busy, 0); });
    console.log('Files Nimbus saves');
    await test('a new asset goes there under a readable name, never over another', async () => { for (const _ of [1, 2]) {
        const f = await good('POST', '/api/uploads', { name: 'SM_Chair.glb', type: '', data: glb().toString('base64') });
        await good('POST', '/api/studio/assets', { file: f.id });
    } ok(fs.existsSync(path.join(LIB, 'Models/SM_Chair/SM_Chair.glb')) && fs.existsSync(path.join(LIB, 'Models/SM_Chair 2/SM_Chair 2.glb')), 'places'); const n = (await lib()).all, x = await scan(); eq([x.added, x.changed], [0, 0]); eq((await lib()).all, n); });
    await test('renaming in Files renames the file', async () => { const a = await byName('SM_Chair.glb'), all = await good('POST', '/api/drive/items', { op: 'rename', files: [a.file.doc], name: 'SM_Stool.glb' }).catch(async () => null); ok(all, 'rename call'); ok(fs.existsSync(path.join(LIB, 'Models/SM_Chair/SM_Stool.glb')), 'renamed'); eq((await scan()).added, 0); eq((await byName('SM_Stool.glb')).id, a.id); });
    await test('deleting for good moves the file to the recycle bin', async () => { const a = await byName('SM_Stool.glb'); await good('POST', '/api/drive/items', { op: 'trash', files: [a.file.doc] }); await good('POST', '/api/drive/items', { op: 'delete', files: [a.file.doc] }); ok(!fs.existsSync(path.join(LIB, 'Models/SM_Chair')), 'gone from the folder'); const s = await store(); ok(s.bin > 0, 'in the bin'); eq((await scan()).added, 0, 'not found again'); await good('POST', '/api/studio/store/empty-bin', {}); eq((await store()).bin, 0); });
    await test('older assets move over and keep their record', async () => { eq((await store()).older.files, 1); await good('POST', '/api/studio/store/move', {}); for (let i = 0; i < 50 && (await store()).moving.running; i++)
        await sleep(50); const s = await store(); eq(s.moving.error, ''); eq(s.older.files, 0); ok(fs.existsSync(path.join(LIB, 'Models/SM_Old/SM_Old.glb')), 'there'); eq((await byName('SM_Old.glb')).tags, 'before'); ok(!fs.existsSync(path.join(DATA, 'uploads', (await byName('SM_Old.glb')).file.id, 'SM_Old.glb')), 'not twice'); eq((await scan()).added, 0); });
    console.log('Adding a folder');
    const send = (p, b, time = Date.now()) => fetch(`${BASE}/api/studio/store/file?${new URLSearchParams({ path: p, time: String(time) })}`, { method: 'POST', headers: { cookie, 'x-nimbus-upload': '1' }, body: new Uint8Array(b) });
    await test('a folder is copied in, and adding it again sends nothing', async () => { const a = glb(), t = Date.now() - 86400_000, files = [{ path: 'Pack/ship/ship.glb', size: a.length, time: t }, { path: 'Pack/readme.pdf', size: 5, time: t }, { path: 'Pack/../../x.glb', size: 5, time: t }, { path: 'Pack/.git/x.png', size: 5, time: t }]; const p = await good('POST', '/api/studio/store/plan', { files }); eq([p.send, p.skipped], [[0], 3]); eq((await send('Pack/ship/ship.glb', a, t)).status, 200); await scan(); eq((await byName('ship.glb')).folder, 'Imported/Pack/ship'); const again = await good('POST', '/api/studio/store/plan', { files }); eq([again.send, again.have], [[], 1]); });
    await test('an upload can’t leave the folder or bring other files', async () => { for (const p of ['../x.glb', 'a/../../x.glb', '.nimbus/library.json', 'x.html', 'run.sh', ''])
        ok((await send(p, glb())).status >= 400, p); eq((await send('CON.glb', glb())).status, 200); ok(fs.existsSync(path.join(LIB, 'Imported/_CON.glb')), 'a name Windows accepts'); });
    console.log('When the disk goes away');
    await test('nothing is saved or marked missing, and Nimbus says why', async () => {
        const n = (await lib()).all, away = LIB + '-away';
        fs.renameSync(LIB, away);
        fs.mkdirSync(LIB);
        const s = await store();
        eq(s.online, false);
        ok(s.why, 'a reason');
        eq((await req('POST', '/api/studio/store/scan', {})).status, 409);
        const f = await good('POST', '/api/uploads', { name: 'SM_Late.glb', type: '', data: glb().toString('base64') }), x = await req('POST', '/api/studio/assets', { file: f.id });
        eq(x.status, 503);
        ok(/nothing was saved/.test(x.json.error), x.json.error);
        eq(fs.readdirSync(LIB), [], 'the empty mount point stays empty');
        const d = await lib();
        eq(d.all, n);
        ok(d.items.every((i) => i.missing), 'shown as not there');
        eq((await req('GET', `/api/files/${d.items[0].file.id}/x`)).status, 404);
        fs.rmdirSync(LIB);
        fs.renameSync(away, LIB);
        eq((await store()).online, true);
        await sleep(900);
        eq((await settled()).scan.missing, 0);
    });
    await test('another folder needs your word, and coming back finds everything', async () => { const two = path.join(TMP, 'two'), n = (await lib()).all, x = await req('POST', '/api/studio/store', { dir: two }); eq(x.status, 409); eq(x.json.fresh, true); eq((await store()).dir, LIB); await store({ dir: two, fresh: true }); await sleep(200); await settled(); await store({ dir: LIB, fresh: true }); await sleep(200); eq((await settled()).scan.missing, 0); eq((await lib()).all, n); });
    await test('a library copied to a new place carries on there', async () => { const to = path.join(TMP, 'moved'); fs.cpSync(LIB, to, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true }); const n = (await lib()).all; await store({ dir: to }); await sleep(200); const s = (await settled()).scan; eq([s.added, s.missing], [0, 0]); eq((await lib()).all, n); await store({ dir: LIB }); await sleep(200); await settled(); });
    await test('it is all there after a restart', async () => { const n = (await lib()).all; server.kill(); await new Promise((r2) => server.on('close', r2)); server = start(); await up(); const d = await lib(); eq(d.all, n); eq(d.disk.online, true); ok(d.items.every((i) => !i.missing), 'open'); });
    await test('2,000 files are scanned while Nimbus keeps answering', async () => { for (let i = 0; i < 2000; i++)
        put(`Bulk/${i % 40}/photo ${i}.png`, pic()); let slow = 0; const from = Date.now(); for (;;) {
        const t = Date.now(), d = await good('GET', '/api/studio/library?q=bulk');
        slow = Math.max(slow, Date.now() - t);
        if (d.total === 2000 && !d.disk.scan.running)
            break;
        await sleep(20);
        if (t - from > 30_000)
            throw new Error(`only ${d.total}`);
    } console.log(`       all in after ${Date.now() - from} ms`); eq((await lib({ q: 'bulk' })).total, 2000); ok(slow < 1500, `an answer took ${slow} ms`); console.log(`       slowest answer ${slow} ms`); });
    db.close();
}
catch (e) {
    failed.push('setup');
    console.log(e, log.slice(-1500));
}
finally {
    server.kill();
    await sleep(300);
    try {
        fs.chmodSync(path.join(TMP, "it's closed"), 0o700);
    }
    catch { /* not made */ }
    fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5 });
}
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
