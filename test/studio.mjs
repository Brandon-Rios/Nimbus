// Generated from src/test/studio.mts by npm run build. Edit the TypeScript source.
// 3D Studio, end to end on this machine: model checks, approval rules, the MCP relay, the queue, the library, pipelines.
// The PC and its apps are stand-ins. To run the same test through the Windows app's own relay code (desktop/StudioBridge.cs):
//   dotnet build desktop/bridge-test -o /tmp/bt && NIMBUS_BRIDGE=/tmp/bt/BridgeTest.dll node test/studio.mjs
import { createHmac, createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { inspect, check, writeGlb, packGltf, readGlb, cleanRules, DEFAULT_RULES } from '../models3d.js';
import { studioAsk, studioReads, studioHeavy } from '../studioapps.js';
import { isGated, rememberRule } from '../gate.js';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), HERE = path.dirname(fileURLToPath(import.meta.url)), PORT = Number(process.env.NIMBUS_TEST_PORT) || 8871, APPS = PORT + 1, BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-' + process.pid, HOOK = 'hook-' + process.pid;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-studio-')), DATA = path.join(TMP, 'data');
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
const eq = (a, b, what = '') => { if (a !== b)
    throw new Error(`${what} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }, ok = (v, what) => { if (!v)
    throw new Error(what); };
async function until(fn, what, ms = 15000) { const end = Date.now() + ms; for (;;) {
    const v = await fn();
    if (v)
        return v;
    if (Date.now() > end)
        throw new Error('timed out: ' + what);
    await sleep(100);
} }
// ---------- a 1 m box as GLB ----------
function boxGlb(size = 1, uv = true) {
    const p = [], idx = [];
    for (const y of [0, size])
        for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]])
            p.push(x * size / 2, y, z * size / 2);
    for (const [a, b, c, d] of [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]])
        idx.push(a, b, c, a, c, d);
    const pos = Buffer.from(new Float32Array(p).buffer), uvs = Buffer.from(new Float32Array(16).buffer), ind = Buffer.from(new Uint16Array(idx).buffer), bin = Buffer.concat([pos, uvs, ind]);
    return writeGlb({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'Box' }], meshes: [{ name: 'Box', primitives: [{ attributes: { POSITION: 0, ...(uv ? { TEXCOORD_0: 1 } : {}) }, indices: 2, material: 0 }] }], materials: [{ name: 'Wood' }],
        buffers: [{ byteLength: bin.length }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 96 }, { buffer: 0, byteOffset: 96, byteLength: 64 }, { buffer: 0, byteOffset: 160, byteLength: 72 }],
        accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-size / 2, 0, -size / 2], max: [size / 2, size, size / 2] }, { bufferView: 1, componentType: 5126, count: 8, type: 'VEC2' }, { bufferView: 2, componentType: 5123, count: 36, type: 'SCALAR' }] }, bin);
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
// ---------- the fake apps: Blender and WanGP over MCP, with WanGP's file links ----------
const calls = [], jobs = new Map(), gallery = new Map();
let slowCancelled = 0, wanN = 0, active = 0, maxActive = 0;
const tool = (name, props = []) => ({ name, inputSchema: { type: 'object', properties: Object.fromEntries(props.map((p) => [p, { type: 'string' }])), required: props } });
const TOOLS = { blender: [tool('get_scene_info'), tool('execute_blender_code', ['code']), tool('delete_object', ['name']), tool('slow_edit')], wangp: [tool('wangp_generate'), tool('wangp_session')], unreal: [tool('ListActors')] };
// Blender's side of the asset tools: files it “exports” wait in pcFiles, where the stand-in PC reads them. With NIMBUS_BPY, Blender's own engine does the work.
const pcFiles = new Map(), APPDATA = path.join(TMP, 'appdata'), scene = { objects: [['Cube', '', true]], materials: ['Old'], images: [] };
let bpy = null;
const bpyRun = (code) => new Promise((done) => { bpy ??= (() => { const p = spawn(process.env.NIMBUS_BPY, [path.join(HERE, 'fixtures', 'blender-real.py')], { env: { ...process.env, APPDATA }, stdio: ['pipe', 'pipe', 'ignore'] }), wait = []; createInterface({ input: p.stdout }).on('line', (l) => wait.shift()(JSON.parse(l))); return { p, ask: (c, f) => { wait.push(f); p.stdin.write(JSON.stringify(c) + '\n'); } }; })(); bpy.ask(code, (r) => done({ isError: !!r.error, content: [{ type: 'text', text: r.error || r.text || 'ok' }] })); });
function assetScript(code) {
    const a = JSON.parse(JSON.parse(/A = json\.loads\((".*")\)/.exec(code)[1])), give = (o) => ({ content: [{ type: 'text', text: `Code executed: NIMBUS_ASSET=${Buffer.from(JSON.stringify(o)).toString('base64')};END` }] });
    if (/^give\(objects=/m.test(code))
        return give(scene);
    if (a.file)
        return give({ text: 'Added to the scene: ' + a.name });
    if (a.name === 'Missing')
        return { isError: true, content: [{ type: 'text', text: 'There is no object called Missing' }] };
    const pre = { model: 'SM_', material: 'M_', texture: 'T_' }[a.kind], base = pre + a.title.replace(/^(S[MK]|M|T)_/, '').split(/[^A-Za-z0-9]+/).map((w) => w[0].toUpperCase() + w.slice(1)).join('');
    let stem = a.stem || base;
    for (let i = 2; !a.stem && a.taken.includes(stem.toLowerCase()); i++)
        stem = `${base}_0${i}`;
    if (a.maps && !a.stem)
        stem = stem.replace(/BaseColor$/, '');
    const files = (a.maps ? Object.keys(a.maps).map((k) => `_${k}.png`) : a.kind === 'texture' ? ['.png'] : ['.glb', '.blend']).map((x) => { const f = `C:\\Users\\me\\AppData\\Roaming\\Nimbus\\assets\\out\\${a.folder}\\${stem}${x}`; pcFiles.set(f, x.endsWith('.png') ? PNG : x === '.glb' ? boxGlb() : Buffer.from('BLENDER')); return f; });
    return give({ files, notes: a.name === 'Wood' ? ['It is procedural'] : [], stem, at: a.home ? `${a.home}/${{ model: 'Models', material: 'Materials', texture: 'Textures' }[a.kind]}/${stem}` : '' });
}
function run(app, name, args) {
    if (app === 'blender' && name === 'execute_blender_code' && !/nimbus_checkpoints/.test(args.code)) {
        if (process.env.NIMBUS_BPY && /bpy/.test(args.code))
            return bpyRun(args.code);
        if (/NIMBUS_ASSET=/.test(args.code))
            return assetScript(args.code);
    }
    if (app === 'blender')
        return { content: [{ type: 'text', text: name === 'execute_blender_code' && /nimbus_checkpoints/.test(args.code) ? 'Code executed: NIMBUS_CHECKPOINT=C:\\Users\\me\\Blender\\scene-1.blend\n' : `ran ${name}` }] };
    const a = args.arguments || {}, j = (v) => ({ content: [{ type: 'text', text: JSON.stringify(v) }], structuredContent: v });
    if (name === 'wangp_templates')
        return j({ templates: [{ name: 'Fast', description: 'Quick' }] });
    if (name === 'wangp_generate') {
        const id = 'job' + ++wanN;
        jobs.set(id, { settings: args.settings, polls: 0 });
        return j({ job_id: id, status: 'timeout', waiting_timed_out: true });
    }
    if (args.action === 'create_gallery_upload')
        return j({ upload_url: `/wangp_api/gallery/upload/${a.filename}`, method: 'PUT' });
    if (args.action === 'create_gallery_download')
        return j({ download_url: `/wangp_api/gallery/download/${a.media_id}`, filename: a.media_id, size: 1 });
    if (args.action === 'cancel_job') {
        jobs.get(a.job_id).cancelled = true;
        return j({ ok: true });
    }
    const w = jobs.get(a.job_id);
    if (++w.polls < 2 || /forever/.test(w.settings.prompt || ''))
        return j({ job_id: a.job_id, status: w.cancelled ? 'interrupted' : 'running', done: !!w.cancelled, progress: { status: 'Denoising', current_step: 3, total_steps: 10 } });
    if (/break/.test(w.settings.prompt || ''))
        return j({ job_id: a.job_id, done: true, status: 'error', result: { errors: [{ message: 'Out of memory' }], gallery_items: [] } });
    const three = String(w.settings.template).startsWith('gen_3d'), id = `${a.job_id}.${three ? 'glb' : 'png'}`;
    gallery.set(id, three ? boxGlb() : PNG);
    return j({ job_id: a.job_id, done: true, status: 'done', result: { success: true, gallery_items: [{ media_id: id, media_type: three ? '3d' : 'image', path: id, seed: 77, model_type: three ? 'trellis2' : 'qwen_image' }] } });
}
const apps = http.createServer(async (req, res) => {
    const parts = [];
    for await (const c of req)
        parts.push(c);
    const data = Buffer.concat(parts), url = req.url;
    if (url.startsWith('/wangp_api/gallery/upload/')) {
        const id = 'up-' + url.split('/').pop();
        gallery.set(id, data);
        res.end(JSON.stringify({ media_id: id }));
        return;
    }
    if (url.startsWith('/wangp_api/gallery/download/')) {
        res.end(gallery.get(decodeURIComponent(url.split('/').pop())));
        return;
    }
    const app = url.split('/')[1], m = JSON.parse(data.toString() || '{}');
    if (req.method === 'DELETE' || m.id === undefined) {
        if (m.method === 'notifications/cancelled')
            slowCancelled++;
        res.writeHead(202).end();
        return;
    }
    if (app !== 'blender' && m.method !== 'initialize' && req.headers['mcp-session-id'] !== 's-' + app) {
        res.writeHead(400).end('no session');
        return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'mcp-session-id': 's-' + app });
    const send = (o) => res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', ...o })}\n\n`);
    if (m.method === 'initialize')
        send({ id: m.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: app } } });
    else if (m.method === 'tools/list')
        send({ id: m.id, result: { tools: TOOLS[app] } });
    else {
        calls.push({ app, name: m.params.name, args: m.params.arguments });
        active++;
        maxActive = Math.max(maxActive, app === 'blender' ? active : 0);
        if (m.params.name === 'slow_edit') {
            send({ method: 'notifications/progress', params: { progress: 1, total: 2 } });
            await sleep(1500);
        }
        send({ id: m.id, result: await run(app, m.params.name, m.params.arguments || {}) });
        active--;
    }
    res.end();
});
// ---------- a stand-in PC, unless the real relay is given ----------
let pcToken = '', stopPc = () => { };
async function startPc() {
    const url = (a) => `http://127.0.0.1:${APPS}/${a}/mcp`, blender = path.join(TMP, 'blender.sh');
    fs.writeFileSync(path.join(TMP, 'made.glb'), boxGlb());
    fs.writeFileSync(blender, `#!/bin/sh\nfor x; do last=$x; done\ncp ${TMP}/made.glb "$last"\n`, { mode: 0o755 });
    if (process.env.NIMBUS_BRIDGE) {
        const cfg = { Blender: blender, Convert: [], Apps: [{ Id: 'blender', Name: 'Blender', Url: '', Command: process.execPath, Arguments: `${path.join(HERE, 'fixtures', 'fake-mcp-stdio.mjs')} ${url('blender')}`, Port: APPS, Bots: [] }, { Id: 'wangp', Name: 'WanGP', Url: url('wangp'), Command: '', Arguments: '', Port: 0, Bots: [] }] };
        const p = spawn(process.env.DOTNET || 'dotnet', [process.env.NIMBUS_BRIDGE, BASE, pcToken, JSON.stringify(cfg), '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
        p.stdout.on('data', (d) => { if (/ERR/.test(String(d)))
            process.stdout.write(d); });
        stopPc = () => p.kill();
        return;
    }
    const head = { 'x-nimbus-pc': pcToken }, state = Buffer.from(JSON.stringify({ apps: [{ id: 'blender', name: 'Blender', open: true }, { id: 'wangp', name: 'WanGP', open: true }], gpu: { name: 'RTX', total: 24000, free: 20000 }, convert: true })).toString('base64'), aborts = new Map(), ids = new Map();
    let on = true;
    stopPc = () => { on = false; };
    const post = (p, b) => fetch(BASE + p, { method: 'POST', headers: { ...head, 'content-type': 'application/json' }, body: JSON.stringify(b) }), up = (t, b) => fetch(`${BASE}/api/pc/blob/${t}`, { method: 'POST', headers: { ...head, 'x-nimbus-upload': '1', 'content-type': 'application/octet-stream' }, body: new Uint8Array(b) });
    const down = async (t) => Buffer.from(await (await fetch(`${BASE}/api/pc/blob/${t}`, { headers: head })).arrayBuffer());
    async function job(j) {
        const a = j.args, stop = new AbortController();
        aborts.set(j.id, stop);
        if (j.cmd === 'job-cancel') {
            aborts.get(a.job)?.abort();
            return {};
        }
        if (j.cmd === 'mcp-close')
            return {};
        if (j.cmd === 'mcp') {
            stop.signal.addEventListener('abort', () => { fetch(url(a.app), { method: 'POST', body: JSON.stringify({ method: 'notifications/cancelled' }) }); });
            const r = await fetch(url(a.app), { method: 'POST', body: JSON.stringify(a.message), headers: ids.has(a.session) ? { 'mcp-session-id': ids.get(a.session) } : {}, signal: stop.signal });
            if (r.headers.get('mcp-session-id'))
                ids.set(a.session, r.headers.get('mcp-session-id'));
            if (r.status === 400)
                throw new Error('The app answered 400');
            const all = [...(await r.text()).matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]));
            for (const m of all)
                if (m.method)
                    await post('/api/pc/progress', { id: j.id, message: m });
            return { replies: all.filter((m) => !m.method) };
        }
        if (j.cmd === 'app-get') {
            await up(a.up, Buffer.from(await (await fetch(`http://127.0.0.1:${APPS}${a.path}`)).arrayBuffer()));
            return {};
        }
        if (j.cmd === 'app-put')
            return { body: await (await fetch(`http://127.0.0.1:${APPS}${a.path}`, { method: 'PUT', body: new Uint8Array(await down(a.down)) })).text() };
        if (j.cmd === 'read') {
            const f = pcFiles.get(a.path) || (process.env.NIMBUS_BPY && a.path.startsWith(APPDATA) ? fs.readFileSync(a.path) : null);
            if (!f)
                throw new Error('No such file');
            await up(a.up, f);
            return {};
        }
        if (j.cmd === 'write') {
            const f = await down(a.down), to = path.join(APPDATA, a.path.replace('%APPDATA%', '').replaceAll('\\', '/'));
            pcFiles.set(a.path, f);
            fs.mkdirSync(path.dirname(to), { recursive: true });
            fs.writeFileSync(to, f);
            return { message: 'Saved ' + a.path };
        }
        if (j.cmd === 'convert') {
            ok((await down(a.down)).length, 'no file');
            await up(a.up, boxGlb());
            return {};
        }
        throw new Error('Unknown command ' + j.cmd);
    }
    (async () => { while (on) {
        const r = await fetch(BASE + '/api/pc/poll', { headers: { ...head, 'x-nimbus-apps': state } }).then((x) => x.json()).catch(() => null);
        if (!r) {
            await sleep(100);
            continue;
        }
        if (r.job)
            job(r.job).then((v) => ({ ok: true, ...v }), (e) => ({ ok: false, error: e.message })).then((v) => post('/api/pc/result', { id: r.job.id, ...v })).catch(() => { });
    } })();
}
// ---------- pure rules ----------
const file = (name, b) => { const f = path.join(TMP, name); fs.writeFileSync(f, b); return f; }, code = (c) => studioAsk('mcp__blender__execute_blender_code', { code: c });
async function rules() {
    console.log('Model checks');
    await test('a good model passes', () => { const r = check(inspect(file('SM_Box.glb', boxGlb())), 'SM_Box.glb', DEFAULT_RULES); eq(r.ok, true, JSON.stringify(r.findings)); eq(inspect(path.join(TMP, 'SM_Box.glb')).triangles, 12); });
    await test('a model 100 times too big, without UVs, fails and says why', () => { const r = check(inspect(file('SM_Big.glb', boxGlb(100, false))), 'SM_Big.glb', DEFAULT_RULES); eq(r.ok, false); ok(/100× too big/.test(JSON.stringify(r.findings)) && /no UVs/.test(JSON.stringify(r.findings)), JSON.stringify(r.findings)); });
    await test('OBJ, STL and PLY are measured', () => { eq(inspect(file('a.obj', 'v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1 2 3 4\n')).triangles, 2); const s = Buffer.alloc(84 + 50); s.writeUInt32LE(1, 80); eq(inspect(file('a.stl', s)).triangles, 1); eq(inspect(file('a.ply', 'ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n0 1 0\n3 0 1 2\n')).triangles, 1); });
    await test('broken files are refused, not crashed on', () => { for (const [n, b] of [['x.glb', 'glTF'], ['y.glb', randomBytes(400)], ['z.gltf', '{'], ['w.stl', Buffer.from('solid')]]) {
        try {
            const i = inspect(file(n, b));
            eq(check(i, n, DEFAULT_RULES).ok, false, n);
        }
        catch (e) {
            ok(e.message.length < 300, n);
        }
    } });
    await test('a glTF and its files pack into one GLB', () => { const g = readGlb(boxGlb()), j = structuredClone(g.json); j.buffers[0].uri = 'box%20a.bin'; j.images = [{ uri: 'tex.png' }]; const out = packGltf(j, new Map([['box a.bin', g.bin.subarray(0, 232)], ['tex.png', PNG]])); const r = readGlb(out); eq(r.json.images[0].mimeType, 'image/png'); eq(inspect(file('p.glb', out)).triangles, 12); });
    await test('project rules only keep known, valid settings', () => { const r = cleanRules({ maxTriangles: '500', units: 'miles', evil: 1 }); eq(r.maxTriangles, 500); eq(r.units, 'cm'); eq('evil' in r, false); });
    console.log('Approval rules');
    await test('looking and plain scene work go ahead', () => { eq(studioAsk('mcp__blender__get_scene_info', {}), null); eq(code('import bpy, math\nbpy.ops.mesh.primitive_cube_add(size=2)\nbpy.context.object.rotation_euler[2] = math.pi*2'), null); eq(studioReads('mcp__blender__get_scene_info', {}), true); eq(studioReads('mcp__blender__execute_blender_code', { code: '1' }), false); });
    await test('scripts that could reach files, programs or the network ask', () => { for (const c of ['import os', 'import bpy, subprocess', 'import bpy; import socket', 'open("/etc/passwd")', 'f = open\nf("x")', '__import__("os")', 'getattr(bpy, "ops")', 'bpy.ops.wm.save_mainfile()', 'bpy.app.handlers.load_post.append(f)', 'eval("1")', 'bpy.ops.export_scene.gltf(filepath="x")', 'bpy.utils.execfile("x")', 'x="\\x6f\\x73"', 'from os import system', 'x=1; from os import system', 'import \\\n os', 'if 1: import os', 'import math, os', 'numpy.load("a")', 'unreal.EditorAssetLibrary.delete_asset("/Game/A")', 'unreal.PythonScriptLibrary.execute_python_command("x")'])
        ok(code(c), 'should ask: ' + c); });
    await test('deleting asks, also through a tool that runs other tools', () => { ok(studioAsk('mcp__blender__delete_object', { name: 'a' }), 'delete_object'); ok(studioAsk('mcp__unreal__CallTool', { tool_name: 'DeleteAsset', arguments: {} }), 'nested'); ok(studioAsk('mcp__wangp__wangp_session', { action: 'cancel_job', arguments: {} }), 'cancel'); eq(studioAsk('mcp__github__delete_repo', {}), null); });
    await test('“Always allow” covers only that exact script', () => { const t = 'mcp__blender__execute_blender_code', input = { code: 'import os\nx = 2*3' }, rule = rememberRule(t, input, 'pattern'), bot = { approval_rules: [], allow_rules: [rule] }; eq(isGated(bot, t, input), false, 'same'); eq(isGated(bot, t, { code: 'import os\nx = 2;os.remove("a")*3' }), true, 'other'); });
    await test('normal work in Unreal goes ahead, one click covers a bot’s scripts there, and dangerous ones always ask', () => {
        const t = 'mcp__unreal__call_tool', py = (content) => ({ toolset_name: 'editor_toolset.toolsets.python_scripting.PythonScriptingTools', tool_name: 'execute_python', arguments: { script: { language: 'Python', content } } }), un = (c) => studioAsk(t, py(c));
        for (const c of ["import asyncio\nawait call_tool('EditorToolset.EditorAppToolset.SetCameraTransform', translation={'x':1})\nawait asyncio.sleep(10)", "import unreal, re\nif not unreal.EditorAssetLibrary.does_asset_exist('/Game/A'): re.compile('a')", "unreal.SystemLibrary.get_console_variable_string_value('r.X')"])
            eq(un(c), null, c);
        eq(studioAsk(t, { tool_name: 'editor_toolset.toolsets.python_scripting.PythonScriptingTools.read_me', arguments: {} }), null, 'help');
        const soft = py("unreal.SystemLibrary.execute_console_command(w, 'r.Shadow.X 4')"), rule = rememberRule(t, soft, 'pattern'), bot = { approval_rules: ['mcp__*delete*'], allow_rules: [rule] };
        eq(rule, '@scripts:unreal');
        eq(isGated({ ...bot, allow_rules: [] }, t, soft), true, 'asks first');
        eq(isGated(bot, t, soft), false);
        eq(isGated(bot, t, py('getattr(a, k)')), false, 'another script');
        eq(isGated(bot, 'mcp__blender__execute_blender_code', { code: 'getattr(a, k)' }), true, 'another app');
        for (const c of ["unreal.EditorAssetLibrary.delete_asset('/Game/A')", "await call_tool('AssetTools.DeleteAsset', path='/Game/A')", "n='AssetTools.DeleteAsset'\nawait call_tool(n)", 'import subprocess', 'import asyncio\nawait asyncio.create_subprocess_shell("x")', 'from asyncio import create_subprocess_exec', 'import random\nrandom._os.system("x")', 'import asyncio\nx = asyncio.events.os', 'open("C:/a.txt","w")', "unreal.SystemLibrary.execute_console_command(w, 'quit')", 'unreal.SystemLibrary.launch_url("http://x")', 'x="\\x6f"', 'getattr(a, k)\nimport os']) {
            eq(isGated(bot, t, py(c)), true, 'must ask: ' + c);
            eq(rememberRule(t, py(c), 'pattern').startsWith('@'), false, 'no wide rule: ' + c);
        }
        eq(isGated(bot, t, { tool_name: 'AssetTools.DeleteAsset', arguments: {} }), true, 'delete tool');
    });
    await test('renders and WanGP jobs count as heavy', () => { eq(studioHeavy('mcp__wangp__wangp_generate', {}), true); eq(studioHeavy('mcp__blender__execute_blender_code', { code: 'bpy.ops.render.render()' }), true); eq(studioHeavy('mcp__blender__get_scene_info', {}), false); });
}
let cookie = '', log = '';
const srv = () => spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_HOOK_TOKEN: HOOK, CLAUDE_BIN: path.join(TMP, 'claude'), NIMBUS_PREVIEW_PORT: '0' } });
let server = srv();
const listen = () => { log = ''; for (const s of [server.stdout, server.stderr])
    s.on('data', (d) => { log += d; }); };
async function req(method, p, body, headers = {}) { const r = await fetch(BASE + p, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); if (r.headers.get('set-cookie'))
    cookie = r.headers.get('set-cookie').split(';')[0]; return { status: r.status, json: await r.json().catch(() => null) }; }
const good = async (method, p, body, headers = {}) => { const r = await req(method, p, body, headers); ok(r.status === 200, `${method} ${p}: ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
async function main() {
    await rules();
    fs.writeFileSync(path.join(TMP, 'claude'), `#!/bin/sh\nwhile [ -f ${TMP}/stay ]; do sleep 0.2; done\nexit 1\n`, { mode: 0o755 });
    listen();
    apps.listen(APPS, '127.0.0.1');
    await until(() => /Nimbus running/.test(log), 'server start\n' + log);
    await req('POST', '/api/login', { password: PW });
    const db = new DatabaseSync(path.join(DATA, 'nimbus.db'));
    db.exec('PRAGMA busy_timeout=5000');
    const newBot = (n) => Number(db.prepare('INSERT INTO bots (name) VALUES (?)').run(n).lastInsertRowid), one = newBot('Modeller'), two = newBot('Other');
    const newRun = (b) => { const id = Number(db.prepare("INSERT INTO runs (bot_id, thread, prompt, status, source) VALUES (?,?,'x','running','user')").run(b, 'bot:' + b).lastInsertRowid); return { id, h: { 'x-nimbus-hook': `${id}.${createHmac('sha256', HOOK).update(String(id)).digest('hex')}` } }; };
    pcToken = 'pc-' + randomBytes(20).toString('hex');
    db.prepare('INSERT INTO pcs (name, token_hash) VALUES (?,?)').run('Workstation', createHash('sha256').update(pcToken).digest('hex'));
    await startPc();
    const state = () => good('GET', '/api/studio'), pre = (r, tool, input) => good('POST', '/api/hook/pretool', { tool, input }, r.h);
    const mcp = async (r, app, message) => (await good('POST', '/api/hook/studio/mcp', { app, message: { jsonrpc: '2.0', id: 1, ...message } }, r.h)).replies[0], call = (r, name, args = {}, app = 'blender') => mcp(r, app, { method: 'tools/call', params: { name, arguments: args } }), txt = (m) => (m.result?.content || []).map((c) => c.text).join('\n');
    const a = newRun(one), b = newRun(two);
    console.log('The PC and its apps');
    await test('the page shows which apps are open', async () => { const p = await until(async () => { const x = (await state()).pcs[0]; return x?.apps.length === 2 && x.apps.every((y) => y.open) && x; }, 'apps'); ok(p.convert, 'convert'); });
    await test('a bot without the app or PC access is refused', async () => { ok(/isn’t allowed to use the PC/.test((await mcp(a, 'blender', { method: 'initialize', params: {} })).error.message), 'refusal'); });
    await good('POST', '/api/studio/bots', { app: 'blender', bot: one, on: true });
    await good('POST', '/api/studio/bots', { app: 'blender', bot: two, on: true });
    await good('POST', '/api/studio/bots', { app: 'wangp', bot: one, on: true });
    await test('the bot reaches Blender through the PC', async () => { for (const r of [a, b]) {
        const i = await mcp(r, 'blender', { method: 'initialize', params: {} });
        ok(/small steps/.test(i.result?.instructions || ''), JSON.stringify(i));
    } eq((await mcp(a, 'blender', { method: 'tools/list' })).result.tools.length, 7); eq(txt(await call(a, 'get_scene_info')), 'ran get_scene_info'); });
    await test('a checkpoint is saved once, before the first change', async () => { calls.length = 0; await call(a, 'execute_blender_code', { code: 'x = 1' }); await call(a, 'execute_blender_code', { code: 'x = 2' }); eq(calls.length, 3); ok(/nimbus_checkpoints/.test(calls[0].args.code), 'first'); const c = (await state()).checkpoints; eq(c.length, 1); eq(c[0].path, 'C:\\Users\\me\\Blender\\scene-1.blend'); });
    await test('one bot at a time may change an app; others may look', async () => { ok(/Modeller is working in Blender/.test(txt(await call(b, 'execute_blender_code', { code: 'x = 1' }))), 'held'); eq(txt(await call(b, 'get_scene_info')), 'ran get_scene_info'); });
    await test('a risky call needs the approval of exactly that call', async () => {
        const input = { code: 'import os\nos.listdir()' }, t = 'mcp__blender__execute_blender_code';
        ok(/needs the user’s approval/.test(txt(await call(a, 'execute_blender_code', input))), 'direct post is refused');
        const d = await pre(a, t, input);
        eq(d.decision, 'ask');
        ok(/needs the user’s approval/.test(txt(await call(a, 'execute_blender_code', input))), 'pending is refused');
        await good('POST', `/api/approvals/${d.approvalId}`, { decision: 'approve' });
        ok(/needs the user’s approval/.test(txt(await call(a, 'execute_blender_code', { code: input.code + '#' }))), 'another script is refused');
        eq(txt(await call(a, 'execute_blender_code', input)), 'ran execute_blender_code');
        ok(/needs the user’s approval/.test(txt(await call(a, 'execute_blender_code', input))), 'used once');
        const n = await pre(a, 'mcp__blender__delete_object', { name: 'x' });
        await good('POST', `/api/approvals/${n.approvalId}`, { decision: 'reject' });
        ok(/needs the user’s approval/.test(txt(await call(a, 'delete_object', { name: 'x' }))), 'rejected');
    });
    await test('changes in one app run one after another', async () => { maxActive = 0; await Promise.all([call(a, 'slow_edit'), call(a, 'slow_edit')]); eq(maxActive, 1); });
    await test('stopping a call reaches the app', async () => { const stop = new AbortController(), p = fetch(BASE + '/api/hook/studio/mcp', { method: 'POST', signal: stop.signal, headers: { ...a.h, 'content-type': 'application/json' }, body: JSON.stringify({ app: 'blender', message: { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'slow_edit', arguments: {} } } }) }).catch(() => { }); await sleep(500); stop.abort(); await p; await until(() => slowCancelled > 0, 'cancel'); });
    await test('the bot-side connector speaks MCP, and offers “connect” when an app can’t be reached', async () => {
        const talk = async (app, msgs) => { const p = spawn(process.execPath, [path.join(ROOT, 'bin', 'pc-mcp.mjs'), app], { env: { ...process.env, NIMBUS_URL: BASE, NIMBUS_RUN_ID: String(a.id), NIMBUS_HOOK_TOKEN: a.h['x-nimbus-hook'] }, stdio: ['pipe', 'pipe', 'inherit'] }), got = []; createInterface({ input: p.stdout }).on('line', (l) => got.push(JSON.parse(l))); for (const [i, m] of msgs.entries()) {
            p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: i, ...m }) + '\n');
            await until(() => got.some((x) => x.id === i), 'answer ' + i);
        } p.stdin.end(); await new Promise((r) => p.on('close', r)); return got; };
        const g = await talk('blender', [{ method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { method: 'tools/list' }, { method: 'tools/call', params: { name: 'get_scene_info', arguments: {} } }]);
        eq(g[1].result.tools.length, 7);
        eq(txt(g[2]), 'ran get_scene_info');
        const u = await talk('unreal', [{ method: 'initialize', params: {} }, { method: 'tools/list' }, { method: 'tools/call', params: { name: 'connect', arguments: {} } }]);
        eq(u[1].result.tools[0].name, 'connect');
        ok(/Unreal Engine/.test(txt(u[2])), txt(u[2]));
    });
    await test('PC-only addresses need the PC’s key', async () => { const id = 'a'.repeat(48); eq((await fetch(`${BASE}/api/pc/blob/${id}`)).status, 401); eq((await fetch(`${BASE}/api/pc/blob/${id}`, { headers: { 'x-nimbus-pc': pcToken } })).status, 404); eq((await fetch(`${BASE}/api/pc/progress`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401); });
    console.log('Queue, library and pipeline');
    const jobEnd = (id) => until(async () => { const j = (await state()).jobs.find((x) => x.id === id); return ['done', 'error', 'cancelled'].includes(j.status) && j; }, 'job ' + id, 25000);
    let pic;
    await test('a picture is made by WanGP and lands in the library with its record', async () => { const j = await jobEnd((await good('POST', '/api/studio/jobs', { kind: 'image', prompt: 'an oak barrel' })).id); eq(j.status, 'done', j.note); pic = j.assets[0]; eq(pic.seed, '77'); eq(pic.model, 'qwen_image'); eq(pic.prompt, 'an oak barrel'); const r = await fetch(`${BASE}/api/files/${pic.file.id}/x`, { headers: { cookie } }); ok(Buffer.from(await r.arrayBuffer()).equals(PNG), 'bytes'); });
    await test('a 3D model is made from that picture and checked', async () => { const j = await jobEnd((await good('POST', '/api/studio/jobs', { kind: 'model', image: pic.id, name: 'Barrel' })).id); eq(j.status, 'done', j.note); eq(j.assets[0].file.name, 'SM_Barrel.glb'); eq(j.assets[0].checked.ok, true); ok(gallery.get([...jobs.values()].at(-1).settings.image_refs[0]).equals(PNG), 'picture reached WanGP'); });
    await test('a failed job says why', async () => { const j = await jobEnd((await good('POST', '/api/studio/jobs', { kind: 'image', prompt: 'break' })).id); eq(j.status, 'error'); eq(j.note, 'Out of memory'); });
    await test('cancelling stops the job in WanGP too', async () => { const j = await good('POST', '/api/studio/jobs', { kind: 'image', prompt: 'forever' }); await until(() => [...jobs.values()].at(-1).settings.prompt === 'forever', 'start'); await good('POST', `/api/studio/jobs/${j.id}/cancel`, {}); eq((await jobEnd(j.id)).status, 'cancelled'); await until(() => [...jobs.values()].at(-1).cancelled, 'WanGP cancel'); });
    await test('jobs wait for their start time and for free video memory', async () => {
        const j = await good('POST', '/api/studio/jobs', { kind: 'image', prompt: 'later', at: new Date(Date.now() + 3600_000).toISOString() });
        await sleep(600);
        eq((await state()).jobs.find((x) => x.id === j.id).status, 'queued');
        await good('POST', `/api/studio/jobs/${j.id}/cancel`, {});
        if (!process.env.NIMBUS_BRIDGE) {
            await good('POST', '/api/studio/settings', { vram: 22 });
            const k = await good('POST', '/api/studio/jobs', { kind: 'image', prompt: 'big' });
            await until(async () => /22 GB/.test((await state()).jobs.find((x) => x.id === k.id).note), 'note');
            await good('POST', '/api/studio/settings', { vram: 0 });
            eq((await jobEnd(k.id)).status, 'done');
        }
    });
    const jobOf = async (id) => (await state()).jobs.find((x) => x.id === id), add = async (prompt) => (await good('POST', '/api/studio/jobs', { kind: 'image', prompt })).id, act = (id, what, b = {}) => req('POST', `/api/studio/jobs/${id}/${what}`, b), sent = (p) => [...jobs.values()].filter((x) => x.settings.prompt === p).length;
    await test('a waiting job can be held and continued', async () => { const on = await add('forever hold'); await until(() => sent('forever hold'), 'start'); const a = await add('held one'), b = await add('free one'); eq((await good('POST', `/api/studio/jobs/${a}/hold`, {})).held, 1); await good('POST', `/api/studio/jobs/${on}/cancel`, {}); eq((await jobEnd(b)).status, 'done'); eq((await jobOf(a)).status, 'queued', 'held'); eq(sent('held one'), 0); await good('POST', `/api/studio/jobs/${a}/continue`, {}); eq((await jobEnd(a)).status, 'done'); eq((await act(a, 'hold')).status, 409, 'a finished job'); });
    await test('Run next goes first and lets the running job finish', async () => { const on = await add('forever first'); await until(() => sent('forever first'), 'start'); const a = await add('line a'), b = await add('line b'); eq((await good('POST', `/api/studio/jobs/${b}/next`, {})).status, 'queued'); eq((await jobOf(on)).status, 'running'); eq((await state()).jobs.filter((x) => x.status === 'queued').map((x) => x.id).join(), `${b},${a}`); await good('POST', `/api/studio/jobs/${on}/cancel`, {}); await jobEnd(a); await jobEnd(b); const order = [...jobs.values()].map((x) => x.settings.prompt); ok(order.indexOf('line b') < order.indexOf('line a'), 'order'); });
    await test('a running WanGP job can be stopped for another, and starts over', async () => {
        const on = await add('forever over');
        await until(async () => (await jobOf(on)).remote_id, 'start');
        const a = await add('urgent');
        eq((await act(on, 'hold')).status, 409, 'needs a yes');
        await good('POST', `/api/studio/jobs/${a}/next`, { now: true });
        eq((await jobEnd(a)).status, 'done');
        ok([...jobs.values()].find((x) => x.settings.prompt === 'forever over').cancelled, 'stopped in WanGP');
        await until(() => sent('forever over') === 2, 'started over');
        await until(async () => (await jobOf(on)).remote_id, 'second start');
        eq((await good('POST', `/api/studio/jobs/${on}/hold`, { restart: true })).held, 1);
        await sleep(700);
        const h = await jobOf(on);
        eq(h.status, 'queued');
        eq(h.remote_id, null);
        ok(/starts over/.test(h.note), h.note);
        await good('POST', `/api/studio/jobs/${on}/cancel`, {});
    });
    await test('a bot can queue safe work, not risky work', async () => { const bad = await req('POST', '/api/hook/studio', { cmd: 'queue', args: { app: 'blender', tool: 'execute_blender_code', args: { code: 'import os' } } }, a.h); eq(bad.status, 403); ok(/is asked/.test(bad.json.error), bad.json.error); await good('POST', '/api/hook/studio', { cmd: 'queue', args: { app: 'blender', tool: 'execute_blender_code', args: { code: 'x = 1' }, title: 'Render' } }, a.h); const held = await until(async () => { const x = (await state()).jobs.find((y) => y.title === 'Render'); return /Modeller to finish/.test(x.note) && x; }, 'waits for the bot'); eq(held.status, 'queued'); db.prepare("UPDATE runs SET status='done', ended_at=unixepoch() WHERE id=?").run(a.id); const j = (await state()).jobs.find((x) => x.title === 'Render'); eq((await jobEnd(j.id)).status, 'done'); db.prepare("UPDATE runs SET status='running' WHERE id=?").run(a.id); });
    await test('a job in another app isn’t done twice', async () => { const e = await good('POST', '/api/hook/studio', { cmd: 'queue', args: { app: 'blender', tool: 'slow_edit', args: {} } }, a.h), id = Number(/#(\d+)/.exec(e.text)[1]); await until(async () => (await jobOf(id)).status === 'running', 'start'); const w = await add('after blender'), r = await act(w, 'next', { now: true }); eq(r.status, 409); ok(/safely/.test(r.json.error), r.json.error); eq((await act(id, 'hold', { restart: true })).status, 409); eq((await jobOf(id)).status, 'running'); await good('POST', `/api/studio/jobs/${id}/cancel`, {}); await jobEnd(w); });
    await test('3D Studio switched off: the running job finishes, waiting ones go on when it is back', async () => {
        const sw = (on) => good('PUT', '/api/features/studio', { on, yes: true }), st = (id) => db.prepare('SELECT status FROM studio_jobs WHERE id=?').get(id).status;
        const q1 = await good('POST', '/api/hook/studio', { cmd: 'queue', args: { app: 'blender', tool: 'slow_edit', args: {} } }, a.h), one = Number(/#(\d+)/.exec(q1.text)[1]);
        await until(() => st(one) === 'running', 'start');
        const two = await add('switch two');
        await sw(false);
        eq(st(one), 'running', 'at the switch');
        eq((await req('GET', '/api/studio')).status, 403);
        await until(() => st(one) === 'done', 'the running job');
        await sleep(5500);
        eq(st(two), 'queued', 'waiting job');
        eq(sent('switch two'), 0);
        await sw(true);
        eq((await jobEnd(two)).status, 'done');
    });
    await test('bots can only hand in files from their own folder', async () => { const r = await req('POST', '/api/hook/studio', { cmd: 'check', args: { file: '/etc/passwd' } }, a.h); eq(r.status, 400); const c = await good('POST', '/api/hook/studio', { cmd: 'check', args: { file: path.join(TMP, 'SM_Box.glb') } }, a.h); eq(c.ok, true, c.text); });
    await test('a .blend becomes a GLB beside it', async () => { const f = await good('POST', '/api/uploads', { name: 'chair.blend', type: '', data: Buffer.from('BLENDER').toString('base64') }), r = await good('POST', `/api/studio/convert/${f.id}`, {}); eq(r.file.name, 'chair.glb'); eq((await good('GET', `/api/studio/check/${r.file.id}`)).info.triangles, 12); });
    await test('thumbnails: only small PNGs, only for models', async () => { const f = await good('POST', '/api/uploads', { name: 'a.glb', type: '', data: boxGlb().toString('base64') }); eq((await req('POST', `/api/studio/thumb/${f.id}`, { data: Buffer.from('<svg>').toString('base64') })).status, 400); await good('POST', `/api/studio/thumb/${f.id}`, { data: PNG.toString('base64') }); eq((await fetch(`${BASE}/api/studio/thumb/${f.id}`, { headers: { cookie } })).headers.get('content-type'), 'image/png'); eq((await req('GET', '/api/studio/thumb/..%2f..%2fnimbus.db')).status, 404); });
    // Pipelines. The fake Claude exits at once, so the test plays the bot: `asBot` takes over the step's run, `ends` finishes it.
    const pipeOf = async (id) => (await state()).pipes.find((x) => x.id === id), kit = async (id) => (await state()).pipeKit.presets.find((x) => String(x.id) === id || x.name === id).steps, press = (id, b) => good('POST', `/api/studio/pipes/${id}`, b);
    const asBot = async (id, at) => {
        const run = (await until(async () => { const p = await pipeOf(id); return p.at === at && p.run_id; }, `step ${at + 1}`, 25000));
        await until(() => !['queued', 'running'].includes(db.prepare('SELECT status FROM runs WHERE id=?').get(run)?.status), 'run start', 15000);
        db.prepare("UPDATE runs SET status='running', ended_at=NULL WHERE id=?").run(run);
        db.prepare("UPDATE studio_pipes SET status='working' WHERE id=?").run(id);
        const h = { 'x-nimbus-hook': `${run}.${createHmac('sha256', HOOK).update(String(run)).digest('hex')}` };
        return { run, h, cmd: (cmd, args) => req('POST', '/api/hook/studio', { cmd, args: { id, ...args } }, h), ends: () => db.prepare("UPDATE runs SET status='done', ended_at=unixepoch()-30 WHERE id=?").run(run) };
    };
    const shot = path.join(TMP, 'view.png'), box = path.join(TMP, 'SM_Box.glb');
    fs.writeFileSync(shot, PNG);
    await test('a pipeline goes from picture to model, asks you, and takes the bot’s cleaned-up file', async () => {
        const p = await good('POST', '/api/studio/pipes', { title: 'Barrel', idea: 'an oak barrel', steps: await kit('blender') });
        await until(async () => (await pipeOf(p.id)).status === 'you', 'picture', 25000);
        let x = await pipeOf(p.id);
        eq(x.at, 0);
        ok(x.steps[0].file, 'picture');
        eq(x.steps[2].bot, one);
        await press(p.id, { do: 'ok' });
        const b = await asBot(p.id, 2);
        eq((await req('POST', '/api/hook/studio', { cmd: 'submit', args: { id: p.id, file: box } }, a.h)).status, 403, 'another run');
        eq((await b.cmd('done', { note: 'x' })).status, 400, 'needs a file');
        eq((await b.cmd('submit', { file: path.join(TMP, 'SM_Big.glb') })).json.ok, false);
        eq((await b.cmd('submit', { file: box })).json.ok, true);
        b.ends();
        await until(async () => (await pipeOf(p.id)).status === 'you', 'your check', 15000);
        x = await pipeOf(p.id);
        eq(x.steps[2].file.parent, x.steps[1].file.id);
        await press(p.id, { do: 'ok' });
        eq((await pipeOf(p.id)).status, 'done');
    });
    await test('your own order: start from a picture, one bot per app, skip, add and go back', async () => {
        const two = Number(db.prepare("INSERT INTO bots (name) VALUES ('Unreal Bot')").run().lastInsertRowid);
        await good('POST', '/api/studio/bots', { app: 'unreal', bot: two, on: true });
        const app = { type: 'app', prompt: 'Do it' }, steps = [{ ...app, app: 'unreal', name: 'Block out', out: 'picture', bot: two }, { type: 'model', name: 'Build it' }, { ...app, app: 'blender', name: 'Tidy', out: 'model', check: false }, { ...app, app: '', bot: two, name: 'Notes', out: 'none', ask: true }];
        const p = await good('POST', '/api/studio/pipes', { title: 'Crate', idea: 'a crate', image: pic.id, steps, saveAs: 'Crates' }), first = await asBot(p.id, 0);
        eq((await kit('Crates')).map((s) => s.name).join(), 'Block out,Build it,Tidy,Notes');
        eq(db.prepare('SELECT bot_id FROM runs WHERE id=?').get(first.run).bot_id, two);
        eq((await first.cmd('submit', { file: box })).status, 400, 'a picture is due');
        eq((await first.cmd('submit', { file: shot })).status, 200);
        first.ends();
        const tidy = await asBot(p.id, 2);
        let x = await pipeOf(p.id);
        eq(x.steps[1].file.parent, x.steps[0].file.id, 'made from the newest picture');
        eq(x.steps[2].bot, one);
        ok(x.steps[2].thread !== x.steps[0].thread, 'its own chat');
        eq((await req('POST', `/api/studio/pipes/${p.id}`, { do: 'skip' })).status, 409);
        eq((await tidy.cmd('submit', { file: path.join(TMP, 'SM_Big.glb') })).json.ok, true, 'checks are off');
        tidy.ends();
        const notes = await asBot(p.id, 3);
        eq((await notes.cmd('done', { note: 'Wrote it up' })).status, 200);
        notes.ends();
        await until(async () => (await pipeOf(p.id)).status === 'you', 'asks', 15000);
        eq((await pipeOf(p.id)).note, 'Wrote it up');
        await press(p.id, { do: 'ok' });
        eq((await pipeOf(p.id)).status, 'done');
        await press(p.id, { do: 'steps', at: 3, steps: [{ type: 'image', name: 'Icon', ask: true }] });
        eq((await pipeOf(p.id)).status, 'you');
        eq((await req('POST', `/api/studio/pipes/${p.id}`, { do: 'steps', at: 1, steps: [] })).status, 409, 'moved on');
        await press(p.id, { do: 'ok' });
        await until(async () => { x = await pipeOf(p.id); return x.at === 4 && x.status === 'you'; }, 'added step', 25000);
        await press(p.id, { do: 'again', step: 1 });
        await until(async () => (await pipeOf(p.id)).at === 2, 'goes on again', 25000);
        x = await pipeOf(p.id);
        ok(x.steps[0].file && x.steps[1].file && !x.steps[3].said && !x.steps[4].file, 'later results are cleared');
        db.prepare("UPDATE studio_pipes SET status='working' WHERE id=?").run(p.id);
        await press(p.id, { do: 'stop' });
        eq((await pipeOf(p.id)).status, 'stopped');
        await press(p.id, { do: 'skip' });
        x = await pipeOf(p.id);
        eq(x.at, 3);
        eq(x.steps[2].skipped, true);
        await press(p.id, { do: 'stop' });
    });
    await test('steps that can’t work are refused with the reason', async () => {
        const start = async (steps, more = {}) => (await req('POST', '/api/studio/pipes', { title: 'T', idea: 'x', steps, ...more })).json.error || '';
        ok(/Step 1, 3D model, needs a picture/.test(await start([{ type: 'model' }])), 'picture');
        ok(/needs a 3D model/.test(await start([{ type: 'texture' }], { image: pic.id })), 'model');
        ok(/needs a bot with Godot/.test(await start([{ type: 'app', app: 'godot', prompt: 'x' }])), 'app');
        ok(/needs instructions/.test(await start([{ type: 'app', app: 'blender' }])), 'instructions');
        ok(/at least one/.test(await start([])), 'empty');
        ok(/at most 20/.test(await start(Array(21).fill({ type: 'image' }))), 'too many');
        ok(/what it does/.test(await start([{ type: 'app', app: 'constructor' }])), 'unknown');
        const loc = Number(db.prepare("INSERT INTO bots (name, provider) VALUES ('Local Bot', 'local')").run().lastInsertRowid);
        await good('POST', '/api/studio/bots', { app: 'blender', bot: loc, on: true });
        ok(/doesn’t run on Claude/.test(await start([{ type: 'app', app: 'blender', prompt: 'x', bot: loc }])), 'local');
        db.prepare('DELETE FROM bots WHERE id=?').run(loc);
        ok(/built-in/.test(await start([{ type: 'image' }], { saveAs: 'idea to unreal' })), 'name');
        const saved = (await state()).pipeKit.presets.find((x) => x.name === 'Crates');
        await good('DELETE', `/api/studio/recipes/${saved.id}`, {});
        ok(!(await state()).pipeKit.presets.some((x) => x.name === 'Crates'), 'deleted');
    });
    if (!process.env.NIMBUS_BRIDGE) {
        console.log('Assets');
        const real = !!process.env.NIMBUS_BPY, lib = (o = {}) => good('GET', '/api/studio/library?' + new URLSearchParams(o)), idOf = (t) => Number(/#(\d+)/.exec(t)?.[1]), code = (r, c) => call(r, 'execute_blender_code', { code: c });
        const proj = Number(db.prepare("INSERT INTO projects (name) VALUES ('Castle')").run().lastInsertRowid), th = Number(db.prepare("INSERT INTO threads (bot_id, title, project_id, kind) VALUES (?, 'Walls', ?, 'chat')").run(one, proj).lastInsertRowid);
        db.prepare("UPDATE runs SET status='done', ended_at=unixepoch() WHERE id IN (?,?)").run(a.id, b.id);
        const w = newRun(one);
        db.prepare('UPDATE runs SET thread=? WHERE id=?').run('t:' + th, w.id);
        let model = 0, wood = 0;
        await test('a finished model is saved with its .blend, tags, bot and project', async () => {
            eq((await pre(w, 'mcp__blender__nimbus_save_asset', { kind: 'model', name: 'Oak barrel' })).decision ?? 'allow', 'allow', 'no question asked');
            if (real)
                ok(!(await code(w, "import bpy\nbpy.ops.mesh.primitive_cube_add(size=1)\nbpy.context.object.name='Barrel'\nm=bpy.data.materials.new('Wood')\nbpy.context.object.data.materials.append(m)\ni=bpy.data.images.new('Bark',64,64)")).result.isError, 'scene');
            const t = txt(await call(w, 'nimbus_save_asset', { kind: 'model', name: 'Oak barrel', objects: ['Barrel'], tags: 'barrel, wood', description: 'An old oak barrel' }));
            ok(/^Saved to Assets/.test(t), t);
            model = idOf(t);
            const x = await good('GET', '/api/studio/assets/' + model);
            eq(x.file.name, 'SM_OakBarrel.glb');
            eq(x.kind, 'model');
            eq(x.bot, 'Modeller');
            eq(x.project, 'Castle');
            eq(x.source, 'Blender');
            eq(x.parts[0].name, 'SM_OakBarrel.blend');
            eq(x.checked.info.triangles, 12);
            const f = await fetch(`${BASE}/api/files/${x.parts[0].id}/x`, { headers: { cookie } });
            ok((await f.arrayBuffer()).byteLength > 5, 'blend');
        });
        await test('materials and textures are saved as their own kinds', async () => {
            const m = txt(await call(w, 'nimbus_save_asset', { kind: 'material', name: 'Wood' })), t = txt(await call(w, 'nimbus_save_asset', { kind: 'texture', name: 'Bark' }));
            wood = idOf(m);
            eq((await good('GET', '/api/studio/assets/' + wood)).kind, 'material', m);
            const x = await good('GET', '/api/studio/assets/' + idOf(t));
            eq(x.kind, 'texture', t);
            eq(x.file.name, 'T_Bark.png');
        });
        await test('a bot can put a model in the chat as a 3D view', async () => {
            const show = (args) => req('POST', '/api/hook/studio', { cmd: 'show', args }, w.h), last = () => db.prepare("SELECT body, files FROM messages WHERE run_id=? AND files<>'[]' ORDER BY id DESC LIMIT 1").get(w.id);
            const r = await show({ id: model, caption: 'The barrel' });
            eq(r.status, 200, JSON.stringify(r.json));
            eq(last().body, 'The barrel');
            eq(JSON.parse(last().files)[0].name, 'SM_OakBarrel.glb');
            eq((await show({ file: shot })).status, 400, 'nor has a picture');
            eq((await show({ file: '/etc/passwd' })).status, 400, 'only its own files');
        });
        await test('saving again as a new version keeps one asset', async () => { const n = (await lib()).all, t = txt(await call(w, 'nimbus_save_asset', { kind: 'model', name: 'Oak barrel', objects: ['Barrel'], asset_id: model })); eq(idOf(t), model, t); eq((await lib()).all, n); eq((await good('GET', '/api/filedocs/' + (await good('GET', '/api/studio/assets/' + model)).doc)).versions.length, 2); });
        await test('what can’t be saved says why', async () => { const no = async (v) => txt(await call(w, 'nimbus_save_asset', v)); ok(/no object called Missing/.test(await no({ kind: 'model', name: 'Missing' })), 'missing'); ok(/what kind/.test(await no({ kind: 'video', name: 'x' })), 'kind'); ok(/a name/.test(await no({ kind: 'model' })), 'name'); });
        await test('another bot finds it and brings it into Blender', async () => {
            db.prepare("UPDATE runs SET status='done', ended_at=unixepoch() WHERE id=?").run(w.id);
            const o = newRun(two);
            ok(new RegExp(`#${model} `).test(txt(await call(o, 'nimbus_find_assets', { query: 'oak wood' })) + ' '), 'find');
            ok(!/Oak/.test(txt(await call(o, 'nimbus_find_assets', { query: 'oak', kind: 'texture' }))), 'kind');
            const t = txt(await call(o, 'nimbus_use_asset', { id: model }));
            ok(/Added to the scene/.test(t), t);
            const m = txt(await call(o, 'nimbus_use_asset', { id: wood }));
            if (real)
                ok(/Material ready to assign: M_Wood/.test(m), m);
            ok([...pcFiles.keys()].some((k) => /^%APPDATA%\\Nimbus\\assets\\in\\\w+\\M_Wood\.blend$/.test(k)), 'the .blend is used');
            ok(/another bot’s/.test(txt(await call(o, 'nimbus_save_asset', { kind: 'model', name: 'Mine', objects: ['Barrel'], asset_id: model }))), 'not another bot’s version');
            db.prepare("UPDATE runs SET status='done', ended_at=unixepoch() WHERE id=?").run(o.id);
        });
        await test('what a bot makes in WanGP itself is saved once', async () => { const r = newRun(one); await mcp(r, 'wangp', { method: 'initialize', params: {} }); ok(!(await call(r, 'wangp_generate', { settings: { prompt: 'direct lantern' } }, 'wangp')).result.isError, 'started'); const x = await until(async () => (await lib({ q: 'direct lantern' })).items[0], 'saved'); eq(x.kind, 'image'); eq(x.bot, 'Modeller'); const id = [...jobs.keys()].at(-1); await call(r, 'wangp_session', { action: 'get_job', arguments: { job_id: id } }, 'wangp'); await sleep(900); eq((await lib({ q: 'direct lantern' })).total, 1); db.prepare("UPDATE runs SET status='done', ended_at=unixepoch() WHERE id=?").run(r.id); });
        await test('the page filters by type, bot, project, source and words', async () => { const all = await lib(); ok(all.counts.model && all.counts.material === 1 && all.counts.texture === 1, JSON.stringify(all.counts)); eq((await lib({ project: proj })).total, 3); eq((await lib({ project: proj, kind: 'material' })).items[0].file.name, 'M_Wood.glb'); eq((await lib({ source: 'Blender', q: 'castle barrel' })).total, 1); eq((await lib({ bot: two })).total, 0); eq((await lib({ q: 'nothing like it' })).total, 0); });
        await test('with an asset folder, bots save there, keep old versions, and use loose textures', async () => {
            const disk = path.join(fs.realpathSync(TMP), 'assets');
            fs.mkdirSync(path.join(disk, 'Walls'), { recursive: true });
            for (const m of ['BaseColor', 'Normal'])
                fs.writeFileSync(path.join(disk, `Walls/Brick_${m}.png`), Buffer.concat([PNG, Buffer.from(m)]));
            const scanned = async () => { await sleep(300); await until(async () => { const s = await good('GET', '/api/studio/store'); return s.scan.at && !s.scan.running; }, 'scan'); };
            await good('POST', '/api/studio/store', { dir: disk });
            await scanned();
            const o = newRun(one), t = txt(await call(o, 'nimbus_save_asset', { kind: 'model', name: 'Cask', objects: ['Barrel'] })), id = idOf(t);
            ok(/^Saved to Assets/.test(t), t);
            for (const x of ['glb', 'blend'])
                ok(fs.existsSync(path.join(disk, `Models/SM_Cask/SM_Cask.${x}`)), x);
            const was = (await good('GET', '/api/studio/assets/' + id)).file.id;
            ok(/^Saved to Assets/.test(txt(await call(o, 'nimbus_save_asset', { kind: 'model', name: 'Cask', objects: ['Barrel'], asset_id: id }))), 'again');
            ok((await good('GET', '/api/studio/assets/' + id)).file.id !== was, 'new version');
            ok(fs.existsSync(path.join(disk, `.nimbus/versions/${was}/SM_Cask.glb`)), 'old version kept');
            eq(fs.readdirSync(path.join(disk, 'Models/SM_Cask')).length, 2);
            const m = (await lib({ q: 'brick' })).items[0];
            eq(m.kind, 'texture');
            eq(m.parts.map((p) => p.label).join(), 'Normal');
            const u = txt(await call(o, 'nimbus_use_asset', { id: m.id }));
            ok(real ? /Material ready to assign: M_Brick/.test(u) : /Added to the scene: M_Brick/.test(u), u);
            ok([...pcFiles.keys()].some((k) => /Brick_Normal\.png$/.test(k)), 'its other maps went along');
            await good('DELETE', '/api/studio/assets/' + m.id, {});
            await good('POST', '/api/studio/store/leave', {});
            db.prepare("UPDATE runs SET status='done', ended_at=unixepoch() WHERE id=?").run(o.id);
        });
        await test('with a folder on the PC, everything from Blender goes there, named right', async () => {
            const pc = (await good('GET', '/api/studio/store')).pcs[0].id, home = path.join(fs.realpathSync(TMP), 'pc', 'Assets'), set = (dir) => req('POST', '/api/studio/store/pc', { pc, dir });
            for (const bad of ['Assets', 'E:', 'E:\\', 'E:\\a\\..\\b', 'C:\\Windows\\x', 'C:\\Program Files\\x', '\\\\nas', 'E:\\a"b', '/etc/x'])
                eq((await set(bad)).status, 400, bad);
            for (const [a, b] of [['E:\\Assets\\', 'E:\\Assets'], ['"E:/Assets"', 'E:\\Assets'], ['\\\\nas\\share\\Art', '\\\\nas\\share\\Art']]) {
                eq((await set(a)).status, 200, a);
                eq((await good('GET', '/api/studio/store')).pcs[0].home, b);
            }
            eq((await set(home)).status, 200);
            const o = newRun(one), save = async (a) => txt(await call(o, 'nimbus_save_asset', a)), saved = [];
            const a = await save({ kind: 'model', name: 'old oak cask 2', objects: ['Barrel'] }), id = idOf(a);
            saved.push(id);
            ok(a.includes(`On this PC it is in ${home}/Models/SM_OldOakCask`), a);
            const x = await good('GET', '/api/studio/assets/' + id);
            ok(x.pcAt.startsWith(home + '/Models/SM_OldOakCask'), x.pcAt);
            ok(/^SM_[A-Za-z0-9_]+\.glb$/.test(x.file.name), x.file.name);
            const b = await save({ kind: 'model', name: 'Old Oak Cask 2', objects: ['Barrel'] });
            saved.push(idOf(b));
            ok((await good('GET', '/api/studio/assets/' + idOf(b))).file.name !== x.file.name, 'its own name');
            if (real) {
                const dir = path.join(home, 'Models/SM_OldOakCask_02'), glb = readGlb(fs.readFileSync(path.join(dir, 'SM_OldOakCask_02.glb'))).json;
                eq(fs.readdirSync(dir).sort().join(), 'SM_OldOakCask_02.blend,SM_OldOakCask_02.glb');
                ok(fs.existsSync(path.join(home, 'Models/SM_OldOakCask_03/SM_OldOakCask_03.glb')), 'the next number');
                ok(glb.nodes.some((n) => n.name === 'SM_OldOakCask_02'), JSON.stringify(glb.nodes));
                ok((glb.materials || []).every((m) => /^M_[A-Za-z0-9_]+$/.test(m.name)), JSON.stringify(glb.materials));
                ok(/'Barrel'/.test(txt(await code(o, "import bpy\nprint([x.name for x in bpy.data.objects])"))), 'the scene keeps its names');
                fs.writeFileSync(path.join(dir, 'SM_OldOakCask_02.blend'), 'my own edit');
                await save({ kind: 'model', name: 'x', objects: ['Barrel'], asset_id: id });
                const v = path.join(home, '_Versions/SM_OldOakCask_02'), when = fs.readdirSync(v)[0];
                eq(fs.readFileSync(path.join(v, when, 'SM_OldOakCask_02.blend'), 'utf8'), 'my own edit', 'kept');
                ok(fs.statSync(path.join(dir, 'SM_OldOakCask_02.blend')).size > 100, 'the new version is there');
                eq(fs.readdirSync(dir).length, 2);
                fs.writeFileSync(path.join(TMP, 'plain'), '');
                await set(path.join(TMP, 'plain/x'));
                const c = await save({ kind: 'model', name: 'Lost', objects: ['Barrel'] });
                saved.push(idOf(c));
                ok(/^Saved to Assets/.test(c) && /IT IS NOT IN/.test(c), c);
            }
            const m = await save({ kind: 'model', name: 'Mine', objects: ['Barrel'], asset_id: 999999 });
            ok(!/^Saved/.test(m), m);
            await set('');
            eq((await good('GET', '/api/studio/store')).pcs[0].home, '');
            const d = await save({ kind: 'model', name: 'only here', objects: ['Barrel'] });
            saved.push(idOf(d));
            ok(!/On this PC/.test(d), d);
            for (const s of saved)
                await good('DELETE', '/api/studio/assets/' + s, {});
            db.prepare("UPDATE runs SET status='done', ended_at=unixepoch() WHERE id=?").run(o.id);
        });
        await test('a texture set is saved as one texture, apart from the material that uses it', async () => {
            const o = newRun(one), save = async (v) => txt(await call(o, 'nimbus_save_asset', v)), home = path.join(fs.realpathSync(TMP), 'pc2'), pc = (await good('GET', '/api/studio/store')).pcs[0].id;
            await good('POST', '/api/studio/store/pc', { pc, dir: home });
            if (real)
                ok(!(await code(o, "import bpy\nfor n in ('oak col','oak nrm','oak rgh'):\n    bpy.data.images.new(n,16,16)")).result.isError, 'images');
            const maps = { Normal: 'oak nrm', BaseColor: 'oak col', Nope: 'x' }, t = await save({ kind: 'texture', name: 'oak wood', maps }), id = idOf(t), x = await good('GET', '/api/studio/assets/' + id);
            ok(/texture set: Color, Normal/.test(t), t);
            eq(x.kind, 'texture');
            eq(x.file.name, 'T_OakWood_BaseColor.png');
            eq(x.parts.map((p) => p.name + p.label).join(), 'T_OakWood_Normal.pngNormal');
            const v = await save({ kind: 'texture', name: 'oak wood', maps: { ...maps, Roughness: 'oak rgh' }, asset_id: id });
            eq(idOf(v), id, v);
            eq((await good('GET', '/api/studio/assets/' + id)).parts.map((p) => p.name).join(), 'T_OakWood_Normal.png,T_OakWood_Roughness.png');
            ok(/texture set/.test(await save({ kind: 'texture', name: 'oak wood', source_name: 'oak col', asset_id: id })), 'needs all maps');
            const two = await save({ kind: 'texture', name: 'Oak wood', maps });
            ok(/T_OakWood_02_BaseColor/.test(two) || !real, two);
            if (real)
                eq(fs.readdirSync(path.join(home, 'Textures/T_OakWood')).sort().join(), 'T_OakWood_BaseColor.png,T_OakWood_Normal.png,T_OakWood_Roughness.png');
            const u = txt(await call(o, 'nimbus_use_asset', { id }));
            ok(real ? /Material ready to assign: M_OakWood/.test(u) : /M_OakWood/.test(u), u);
            eq((await lib({ q: 'oakwood', kind: 'material' })).total, 0, 'no material was made of it');
            const tools = JSON.stringify((await good('POST', '/api/hook/studio/mcp', { app: 'blender', message: { jsonrpc: '2.0', id: 1, method: 'tools/list' } }, o.h).catch(() => ({}))));
            ok(!/result/.test(tools) || /texture set/.test(tools), 'explained');
            await good('POST', '/api/studio/store/pc', { pc, dir: '' });
            for (const s of [id, idOf(two)])
                await good('DELETE', '/api/studio/assets/' + s, {});
            db.prepare("UPDATE runs SET status='done', ended_at=unixepoch() WHERE id=?").run(o.id);
        });
        await test('a removed asset stays away, and its file stays', async () => { await good('DELETE', '/api/studio/assets/' + wood, {}); eq((await lib({ kind: 'material' })).total, 0); eq((await req('GET', '/api/studio/assets/' + wood)).status, 404); });
        await test('“Save everything” saves what is new when the bot is done, and nothing when it is off', async () => {
            const task = async (n) => {
                fs.writeFileSync(path.join(TMP, 'stay'), '');
                await good('POST', `/api/threads/t:${th}/messages`, { text: 'Make a chair' });
                const id = Number(await until(() => db.prepare("SELECT id FROM runs WHERE thread=? AND status='running' ORDER BY id DESC").get('t:' + th)?.id, 'run')), r = { h: { 'x-nimbus-hook': `${id}.${createHmac('sha256', HOOK).update(String(id)).digest('hex')}` } };
                const c = await code(r, real ? `import bpy\nbpy.ops.mesh.primitive_cube_add(size=1)\nbpy.context.object.name='${n}'` : 'x = 1');
                ok(!c.result.isError, txt(c));
                if (!real) {
                    await call(r, 'get_scene_info');
                    scene.objects.push([n, '', true], [n + ' leg', n, true]);
                }
                fs.rmSync(path.join(TMP, 'stay'));
                await until(() => !['queued', 'running'].includes(db.prepare('SELECT status FROM runs WHERE id=?').get(id).status), 'end');
            };
            await task('Stool');
            await sleep(800);
            eq((await lib({ q: 'Stool' })).total, 0, 'off');
            await good('POST', '/api/studio/settings', { saveAll: true });
            eq((await lib()).saveAll, true);
            await task('Chair');
            const x = await until(async () => (await lib({ q: 'Chair' })).items[0], 'saved');
            eq(x.file.name, 'SM_Chair.glb');
            eq(x.tags, 'saved automatically');
            await sleep(500);
            eq((await lib({ q: 'saved automatically', kind: 'model' })).total, 1, 'only what is new');
            await good('POST', '/api/studio/settings', { saveAll: false });
        });
    }
    await test('the guide page opens under Help', async () => { ok(/^# 3D Studio/.test((await good('GET', '/api/help/3d-studio')).text), 'text'); eq((await req('GET', '/api/help/..%2f..%2fREADME')).status, 404); });
    await test('restarting keeps the queue and the library', async () => {
        const n = (await good('GET', '/api/studio/assets')).assets.length;
        const cols = ['bot_id INTEGER', 'thread TEXT', 'unreal INTEGER', 'stage TEXT', 'concept_id INTEGER', 'model_id INTEGER', 'final_id INTEGER', 'shot TEXT'];
        for (const c of cols)
            db.exec(`ALTER TABLE studio_pipes ADD COLUMN ${c}`);
        const old = Number(db.prepare("INSERT INTO studio_pipes (title, idea, bot_id, thread, unreal, stage, status, concept_id) VALUES ('Old', 'x', ?, 't:1', 1, 'concept', 'you', ?)").run(one, pic.id).lastInsertRowid);
        server.kill();
        await new Promise((r) => server.on('close', r));
        server = srv();
        listen();
        await until(() => /Nimbus running/.test(log), 'restart');
        eq((await good('GET', '/api/studio/assets')).assets.length, n);
        const o = await pipeOf(old);
        eq(o.steps.length, 4, 'an old pipeline keeps its steps');
        eq(o.steps[0].file.id, pic.id);
        eq(o.at, 0);
    });
}
try {
    await main();
}
catch (e) {
    failed.push('setup');
    console.log('FAIL', e.stack, log.slice(-1500));
}
stopPc();
bpy?.p.kill();
server.kill();
apps.closeAllConnections();
apps.close();
await sleep(200);
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
