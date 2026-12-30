// Generated from src/unreal.ts by npm run build. Edit the TypeScript source.
// The link with Unreal Editor on your PC, both ways: a model or texture set from Assets into the open project, and meshes,
// materials and textures from the project into Assets. A small helper in Unreal (bin/nimbus_unreal.py) does the work there.
// Jobs and files pass through %APPDATA%\Nimbus\assets, which the Windows app allows without asking; setting the helper up asks you.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { q } from './db.js';
import { broadcast } from './events.js';
import { addVersion, getDoc, readUpload, saveUploadFile, uploadPath } from './files.js';
import { MAP_LABELS, PC_FOLDER } from './assettools.js';
import { mapOf } from './assetwalk.js';
import * as Folder from './assetscan.js';
import * as Apps from './pcapps.js';
import * as PC from './pc.js';
import { prepare, ready as canPrepare } from './shots.js';
let T;
export const linkUnreal = (t) => { T = t; };
const err = (m, status = 400) => Object.assign(new Error(m), { status }), wait = (ms) => new Promise((r) => setTimeout(r, ms)), hex = () => crypto.randomBytes(12).toString('hex');
const HELPER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'nimbus_unreal.py'), VERSION = () => Number(/^VERSION = (\d+)/m.exec(fs.readFileSync(HELPER, 'utf8'))?.[1] || 0), NOBODY = 'Nimbus';
const NONE = 'Unreal isn’t linked. Open your project in Unreal. If you haven’t set up the link yet, press Get from Unreal on the Assets page.';
const pcFor = () => { const all = PC.pcList().filter((p) => p.online), pc = Apps.appPc('unreal') || all[0]; if (!pc)
    throw err(PC.pcList().length ? 'Your PC is offline. Start the Nimbus app there.' : 'No PC is linked. Link one in Settings → Your PC.', 409); return pc; };
// ---------- one job in Unreal ----------
async function onDisk(text, fn) { const f = path.join(os.tmpdir(), 'nimbus-' + hex()); fs.writeFileSync(f, text, { mode: 0o600 }); try {
    return await fn(f);
}
finally {
    fs.rmSync(f, { force: true });
} }
async function ask(pc, job, ms) {
    return Apps.inLine(`${pc.id}:unreal-link`, async () => {
        const id = hex();
        await onDisk(JSON.stringify(job), (f) => Apps.pcWriteBig(pc, f, { path: `${PC_FOLDER}\\unreal\\jobs\\${id}.json` }, NOBODY));
        for (const end = Date.now() + ms; Date.now() < end; await wait(400)) {
            let got;
            try {
                got = await Apps.pcReadBig(pc, `${PC_FOLDER}\\unreal\\out\\${id}\\result.json`, NOBODY);
            }
            catch (e) {
                if (/paused|didn’t answer|didn't allow/i.test(e.message))
                    throw e;
                continue;
            } // not there yet
            let a;
            try {
                a = JSON.parse(fs.readFileSync(got.file, 'utf8'));
            }
            finally {
                fs.rmSync(got.file, { force: true });
            }
            if (!a.ok)
                throw err(a.error || 'Unreal couldn’t do that', 502);
            return a;
        }
        throw Object.assign(err('Unreal didn’t answer', 504), { silent: true });
    });
}
let seen = null;
async function hello(pc, fresh = false) { if (!fresh && seen?.pc === pc.id && Date.now() - seen.at < 20_000)
    return seen.hello; try {
    const h = await ask(pc, { op: 'hello' }, 7000);
    seen = { pc: pc.id, at: Date.now(), hello: h };
    return h;
}
catch (e) {
    seen = null;
    if (e.silent)
        return null;
    throw e;
} }
const need = async () => { const pc = pcFor(), h = await hello(pc); if (!h)
    throw err(NONE, 409); return { pc, hello: h }; };
export const linked = async () => { try {
    return !!(await hello(pcFor()));
}
catch {
    return false;
} };
// ---------- into Unreal ----------
const NAMES = Object.fromEntries(Object.entries(MAP_LABELS).map(([k, v]) => [v, k])), PIC = /\.(png|jpe?g|tga|bmp|exr|hdr|tiff?|psd)$/i;
// Packed maps differ in what each channel holds. One Nimbus can't tell is imported, but not connected.
const packed = (n) => (/(^|[_\-. ])rma([_\-. ]|$)/i.test(n) ? 'RMA' : /(^|[_\-. ])mra([_\-. ]|$)/i.test(n) ? 'MRA' : /(^|[_\-. ])(orm|arm)([_\-. ]|$)|occlusionroughnessmetallic/i.test(n) ? 'ORM' : 'Mask');
export const unrealName = (n) => { const words = n.replace(/\.[^.]+$/, '').replace(/^(S[MK]|MI?|T)_/, '').normalize('NFKD').split(/[^A-Za-z0-9]+/).filter(Boolean); return words.map((w, i) => (i && /^\d+$/.test(w) ? '_' + w.padStart(2, '0') : w[0].toUpperCase() + w.slice(1))).join('').slice(0, 50) || 'Asset'; };
// Meters in, words out: 28 × 18 × 20 cm
const sizeOf = (s) => { if (!Array.isArray(s) || s.length !== 3 || !s.every((v) => Number.isFinite(v)))
    return ''; const big = Math.max(...s) >= 3, k = big ? 1 : 100; return s.map((v) => +(v * k).toPrecision(v * k >= 100 ? 3 : 2)).join(' × ') + (big ? ' m' : ' cm'); };
export async function sendToUnreal(id, say = () => { }) {
    const a = T.needAsset(id), main = readUpload(a.file.id);
    if (!main || main.missing)
        throw err('That file isn’t there right now', 404);
    const ext = path.extname(a.file.name).toLowerCase();
    if (ext === '.uasset')
        throw err('This is already an Unreal file. It only works in the project it was made in, at the place it had there. Open that project and use Get from Unreal.');
    const pics = [{ ...a.file, label: '' }, ...a.parts].filter((x) => PIC.test(x.name)), flat = PIC.test(a.file.name);
    if (!flat && a.kind === 'material')
        throw err('Blender materials can’t move to Unreal as they are. Ask a bot to bake this one to textures, then send the texture set.');
    if (!flat && a.kind !== 'model' && a.kind !== 'blend')
        throw err('Only models, textures and images can go to Unreal');
    const { pc, hello: h } = await need(), place = `in\\${hex()}`, copy = (file, name) => Apps.pcWriteBig(pc, file, { path: `${PC_FOLDER}\\${place}\\${name}` }, NOBODY);
    if (flat) {
        const maps = {};
        let gl = false, stem = mapOf(a.file.name)?.stem || a.file.name;
        for (const x of pics) {
            const u = readUpload(x.id);
            if (!u || u.missing)
                continue;
            const known = NAMES[mapOf(x.name)?.map || ''], role = (known === 'ORM' ? packed(x.name) : known) || (x.id === a.file.id ? (a.kind === 'texture' ? 'BaseColor' : 'Picture') : '');
            if (!role || maps[role])
                continue;
            if (role === 'Normal')
                gl = /gl(?![a-z])|opengl/i.test(x.name) || /poly ?haven|blender/i.test(String(a.source));
            const name = `${role}${path.extname(x.name).toLowerCase()}`;
            say(`Copying ${x.name}`);
            await copy(uploadPath(u), name);
            maps[role] = `${place}\\${name}`;
        }
        if (!Object.keys(maps).length)
            throw err('Unreal can’t read this kind of picture');
        if (a.kind === 'image')
            stem = a.file.name;
        say(`Importing into ${h.project}`);
        return { ...(await ask(pc, { op: 'textures', name: unrealName(stem), maps, gl, material: Object.keys(maps).length > 1 }, 10 * 60_000)), project: h.project, size: '', notes: [] };
    }
    const name = unrealName(a.file.name), notes = [], made = path.join(os.tmpdir(), `nimbus-${hex()}.glb`);
    let size = '', file = uploadPath(main), beside = a.parts.filter((x) => PIC.test(x.name) && x.label !== 'Picture').map((x) => readUpload(x.id)).filter((u) => u && !u.missing).map((u) => uploadPath(u)), use = ext;
    try {
        if (canPrepare()) {
            say('Getting the model ready');
            const r = await prepare(file, made, 'SM_' + name);
            size = sizeOf(r.size);
            if (r.ok && r.keep)
                beside = [...new Set([...r.files, ...beside])];
            else if (r.ok) {
                file = made;
                use = r.ext === '.fbx' ? '.fbx' : '.glb';
                beside = r.files || [];
                if (r.procedural)
                    notes.push('Some of its materials are procedural and only work in Blender, so they look plain in Unreal. Bake them to textures first.');
                if (r.missing)
                    notes.push(`${r.missing} of its textures couldn’t be found`);
            }
            else if (!/^\.(fbx|glb|obj)$/.test(ext))
                throw err(`This model couldn’t be made ready: ${r.error}`);
        }
        else if (!/^\.(fbx|glb|obj)$/.test(ext))
            throw err('This file has to be converted first. Install the renderer in Settings → Asset storage, then try again.');
        say('Copying it to your PC');
        await copy(file, name + use);
        const had = new Set([name + use]);
        for (const f of beside.slice(0, 60)) {
            const n = path.basename(f);
            if (had.has(n))
                continue;
            had.add(n);
            await copy(f, n);
        }
        say(`Importing into ${h.project}`);
        return { ...(await ask(pc, { op: 'model', name, file: `${place}\\${name}${use}` }, 20 * 60_000)), project: h.project, size, notes };
    }
    finally {
        fs.rmSync(made, { force: true });
    }
}
// ---------- out of Unreal ----------
export async function getFromUnreal(at, author = 'user:0', rec = {}) {
    if (!/^\/Game\/[^.:\\]{1,400}$/.test(at) || at.includes('..'))
        throw err('That isn’t an asset in the project');
    const { pc, hello: h } = await need(), r = await ask(pc, { op: 'export', path: at }, 15 * 60_000);
    if (!/^unreal\/out\/[a-f0-9]{24}\/asset\.(glb|png|exr|tga)$/.test(String(r.file)) || !['model', 'material', 'texture'].includes(r.kind))
        throw err('Unreal gave an answer Nimbus doesn’t know', 502);
    const got = await Apps.pcReadBig(pc, `${PC_FOLDER}\\${r.file.replaceAll('/', '\\')}`, NOBODY), ext = path.extname(r.file), key = `unreal:${h.project}:${at}`;
    try {
        // The same asset again is a new version of the one you have.
        const old = q("SELECT a.id, a.doc_id FROM studio_assets a JOIN file_docs d ON d.id=a.doc_id WHERE a.pc_key=? AND COALESCE(a.hidden,0)=0 AND d.trashed_at IS NULL").get(key), d = old && getDoc(old.doc_id);
        if (old && d && path.extname(String(d.name)) === ext) {
            if (!Folder.replaceFile(Number(old.doc_id), got.file, author))
                addVersion(d.thread, saveUploadFile(String(d.name), got.file), author);
            T.recheck(Number(old.id));
            return T.needAsset(old.id);
        }
        return T.keep(`${at.split('/').pop().replace(/[^\p{L}\p{N}_ .-]/gu, '_')}${ext}`, got.file, { kind: r.kind, source: 'Unreal Engine', tags: h.project, prompt: `From ${at} in ${h.project}`, key, ...rec }, author);
    }
    finally {
        fs.rmSync(got.file, { force: true });
    }
}
// ---------- the page ----------
const state = { running: false, what: '', note: '', done: 0, total: 0, failed: [], said: '', added: [] };
function start(what, total, work) {
    if (state.running)
        throw err('Nimbus is still busy with Unreal. Try again when it’s done.', 409);
    Object.assign(state, { running: true, what, note: '', done: 0, total, failed: [], said: '', added: [] });
    work().then((s) => { state.said = s; }, (e) => { state.failed.push(String(e.message || e)); }).finally(() => { state.running = false; state.note = ''; broadcast('studio_changed', {}); });
    return state;
}
const SETUP = (from) => `$d = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'UnrealEngine\\Python'
New-Item -ItemType Directory -Force $d | Out-Null
Copy-Item -Force (Join-Path $env:APPDATA 'Nimbus\\assets\\${from}\\nimbus_unreal.py') $d
$i = Join-Path $d 'init_unreal.py'
if (!(Test-Path $i) -or !(Select-String -Quiet -SimpleMatch 'import nimbus_unreal' $i)) { Add-Content -Encoding ascii $i "\`r\`nimport nimbus_unreal" }
"Nimbus link installed in $d"`;
export function registerUnreal(route, { json, body }) {
    const on = (m, p, fn) => route(m, p, async (req, res, _p, url) => { try {
        json(res, 200, (await fn(m === 'GET' ? null : await body(req), url)) ?? { ok: true });
    }
    catch (e) {
        json(res, e.status || 500, { error: String(e.message || e).slice(0, 400) });
    } });
    on('GET', '/api/studio/unreal', async (_b, url) => { if (url.searchParams.get('state'))
        return state; const pc = pcFor(), h = await hello(pc, true); return { pc: pc.name, linked: !!h, old: !!h && h.version < VERSION(), ...(h || {}), state }; });
    on('GET', '/api/studio/unreal/list', async (_b, url) => { const { pc } = await need(); return ask(pc, { op: 'list', q: String(url.searchParams.get('q') || '').slice(0, 100) }, 30_000); });
    on('POST', '/api/studio/unreal/setup', async () => { const pc = pcFor(), from = `in\\${hex()}`; await Apps.pcWriteBig(pc, HELPER, { path: `${PC_FOLDER}\\${from}\\nimbus_unreal.py` }, NOBODY); const r = await Apps.pcRun(pc, SETUP(from), NOBODY); if (!/Nimbus link installed/.test(String(r.text)))
        throw err(`It couldn’t be installed: ${String(r.text || '').slice(0, 200)}`, 502); seen = null; });
    on('POST', '/api/studio/unreal/send', (b) => { const a = T.needAsset(b.id); return start(`Sending ${a.file.name}`, 1, async () => { const r = await sendToUnreal(a.id, (n) => { state.note = n; }); state.done = 1; return [`It’s in ${r.project} at ${r.asset}${r.size ? `, ${r.size}` : ''}`, ...r.notes].join('. '); }); });
    on('POST', '/api/studio/unreal/get', (b) => {
        const list = [...new Set((Array.isArray(b.paths) ? b.paths : []).map(String))].slice(0, 100);
        if (!list.length)
            throw err('Choose at least one');
        return start(`Getting ${list.length === 1 ? list[0].split('/').pop() : `${list.length} assets`} from Unreal`, list.length, async () => {
            for (const p of list) {
                state.note = p.split('/').pop();
                try {
                    state.added.push((await getFromUnreal(p)).id);
                }
                catch (e) {
                    state.failed.push(`${state.note}: ${e.message}`);
                    if (/isn’t linked|didn’t answer|offline/.test(e.message))
                        break;
                }
                state.done++;
            }
            return state.added.length ? `${state.added.length} asset${state.added.length === 1 ? '' : 's'} added to Assets` : '';
        });
    });
}
