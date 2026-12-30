// Generated from src/models3d.ts by npm run build. Edit the TypeScript source.
// 3D models: what a file holds (triangles, materials, textures, bones, size) and whether it meets a project's rules.
// Reads GLB, glTF, OBJ, STL and PLY without any library or GPU, so bots, the asset library and the pipeline can check
// a model on the server. FBX, .blend and USD are recognised but not measured here (convert them to GLB first).
import fs from 'node:fs';
import path from 'node:path';
export const MODEL_RE = /\.(glb|gltf|obj|stl|ply|fbx)$/i; // opens in the viewer
export const CONVERT_RE = /\.(blend|usd|usda|usdc|usdz)$/i; // needs Blender on a linked PC first
export const isModel = (name) => MODEL_RE.test(name) || CONVERT_RE.test(name);
export const MODEL_TYPES = {
    '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.obj': 'model/obj', '.stl': 'model/stl', '.ply': 'model/ply',
    '.fbx': 'application/octet-stream', '.blend': 'application/x-blender', '.usd': 'model/vnd.usd', '.usda': 'model/vnd.usd', '.usdc': 'model/vnd.usd', '.usdz': 'model/vnd.usdz+zip',
};
// Measuring reads the file into memory: past this size only the name and size are reported.
const MAX_INSPECT = 400 * 1024 * 1024;
const empty = (format, bytes) => ({ format, bytes, measured: false, triangles: 0, vertices: 0, meshes: [], materials: [], textures: [],
    bones: 0, animations: [], uv: false, normals: false, min: null, max: null, size: null, missing: [], units: 'unknown', up: 'unknown' });
export function readGlb(buf) {
    if (buf.length < 20 || buf.toString('latin1', 0, 4) !== 'glTF')
        throw new Error('Not a GLB file');
    if (buf.readUInt32LE(4) !== 2)
        throw new Error('Only glTF 2.0 files are supported');
    let at = 12, json = null, bin = null;
    while (at + 8 <= buf.length) {
        const len = buf.readUInt32LE(at), type = buf.readUInt32LE(at + 4), end = at + 8 + len;
        if (end > buf.length)
            throw new Error('This GLB is cut short');
        if (type === 0x4e4f534a)
            json = JSON.parse(buf.toString('utf8', at + 8, end));
        else if (type === 0x004e4942 && !bin)
            bin = buf.subarray(at + 8, end);
        at = end + ((4 - (len % 4)) % 4);
    }
    if (!json)
        throw new Error('This GLB has no scene data');
    return { json, bin };
}
export function writeGlb(json, bin) {
    const pad = (b, fill) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), fill)]) : b);
    const j = pad(Buffer.from(JSON.stringify(json)), 0x20), b = pad(bin, 0);
    const head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
    head.write('glTF', 0, 'latin1');
    head.writeUInt32LE(2, 4);
    head.writeUInt32LE(12 + 8 + j.length + (b.length ? 8 + b.length : 0), 8);
    jh.writeUInt32LE(j.length, 0);
    jh.writeUInt32LE(0x4e4f534a, 4);
    bh.writeUInt32LE(b.length, 0);
    bh.writeUInt32LE(0x004e4942, 4);
    return Buffer.concat(b.length ? [head, jh, j, bh, b] : [head, jh, j]);
}
const dataUri = (uri) => {
    const m = /^data:([^,]*),/.exec(uri);
    if (!m)
        return null;
    return /;base64$/i.test(m[1]) ? Buffer.from(uri.slice(m[0].length), 'base64') : Buffer.from(decodeURIComponent(uri.slice(m[0].length)));
};
// Packs a .gltf and the files it names into one GLB. files: relative path in the glTF -> bytes.
export function packGltf(json, files) {
    const out = structuredClone(json), parts = [], views = [];
    let at = 0;
    const add = (b) => { const start = at; parts.push(b); at += b.length; const p = (4 - (at % 4)) % 4; if (p) {
        parts.push(Buffer.alloc(p));
        at += p;
    } return start; };
    const load = (uri) => { const b = dataUri(uri) || files.get(decodeURIComponent(uri)); if (!b)
        throw new Error(`Missing file: ${uri}`); return b; };
    const starts = (out.buffers || []).map((b) => add(load(String(b.uri))));
    for (const v of out.bufferViews || [])
        views.push({ ...v, buffer: 0, byteOffset: (v.byteOffset || 0) + starts[v.buffer] });
    for (const img of out.images || [])
        if (img.uri) {
            const b = load(String(img.uri));
            views.push({ buffer: 0, byteOffset: add(b), byteLength: b.length });
            img.mimeType ||= b[0] === 0x89 ? 'image/png' : b[0] === 0xff ? 'image/jpeg' : b.toString('latin1', 0, 4) === 'RIFF' ? 'image/webp' : 'image/ktx2';
            img.name ||= path.posix.basename(decodeURIComponent(img.uri)).slice(0, 80);
            img.bufferView = views.length - 1;
            delete img.uri;
        }
    out.bufferViews = views;
    out.buffers = at ? [{ byteLength: at }] : [];
    return writeGlb(out, Buffer.concat(parts));
}
// Pixel size from an image's first bytes (PNG, JPEG, WebP, KTX2); 0×0 when unknown.
export function imageSize(b) {
    if (!b || b.length < 30)
        return [0, 0];
    if (b.readUInt32BE(0) === 0x89504e47)
        return [b.readUInt32BE(16), b.readUInt32BE(20)];
    if (b[0] === 0xab && b.toString('latin1', 1, 4) === 'KTX')
        return [b.readUInt32LE(20), b.readUInt32LE(24)];
    if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
        const k = b.toString('latin1', 12, 16);
        if (k === 'VP8X')
            return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
        if (k === 'VP8L') {
            const n = b.readUInt32LE(21);
            return [(n & 0x3fff) + 1, ((n >> 14) & 0x3fff) + 1];
        }
        return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    }
    if (b[0] === 0xff && b[1] === 0xd8)
        for (let i = 2; i + 9 < b.length;) {
            if (b[i] !== 0xff) {
                i++;
                continue;
            }
            const m = b[i + 1];
            if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m))
                return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
            i += m === 0xff || (m >= 0xd0 && m <= 0xd9) ? 2 : 2 + b.readUInt16BE(i + 2);
        }
    return [0, 0];
}
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
        for (let k = 0; k < 4; k++)
            o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
function local(n) {
    if (n.matrix)
        return n.matrix;
    const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], [tx, ty, tz] = n.translation || [0, 0, 0];
    return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
        2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
}
class Box {
    min = [Infinity, Infinity, Infinity];
    max = [-Infinity, -Infinity, -Infinity];
    add(p) { for (let i = 0; i < 3; i++) {
        if (p[i] < this.min[i])
            this.min[i] = p[i];
        if (p[i] > this.max[i])
            this.max[i] = p[i];
    } }
    into(info) { if (this.min[0] === Infinity || ![...this.min, ...this.max].every(Number.isFinite))
        return; info.min = this.min; info.max = this.max; info.size = this.max.map((v, i) => v - this.min[i]); }
}
function gltfInfo(json, bin, info, dir) {
    const acc = json.accessors || [], views = json.bufferViews || [], box = new Box(), usedMeshes = new Set();
    // A .gltf that sits alone in Nimbus has lost the files it names; those are the "missing" ones.
    const beside = (uri) => { if (dir == null)
        return null; const f = path.resolve(dir, decodeURIComponent(uri)); if (!f.startsWith(path.resolve(dir) + path.sep))
        return null; try {
        return fs.readFileSync(f);
    }
    catch {
        return null;
    } };
    const outside = (uri) => dataUri(uri) || beside(uri);
    for (const b of json.buffers || [])
        if (b.uri && !/^data:/.test(b.uri) && !outside(b.uri))
            info.missing.push(b.uri);
    const bytesOf = (view) => { const v = views[view], b = json.buffers?.[v?.buffer]; if (!v || !b)
        return null; const src = b.uri ? outside(b.uri) : bin; return src ? src.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength) : null; };
    let uv = true, normals = true, parts = 0;
    const tri = (p) => { const n = acc[p.indices ?? p.attributes?.POSITION]?.count || 0; return (p.mode ?? 4) === 4 ? Math.floor(n / 3) : p.mode === 5 || p.mode === 6 ? Math.max(0, n - 2) : 0; };
    const seen = new Set();
    const visit = (i, parent) => {
        const n = json.nodes?.[i];
        if (!n || seen.has(i))
            return;
        seen.add(i);
        const m = mul(parent, local(n)), mesh = json.meshes?.[n.mesh];
        if (mesh) {
            usedMeshes.add(n.name || mesh.name || `mesh ${n.mesh}`);
            const copies = acc[n.extensions?.EXT_mesh_gpu_instancing?.attributes?.TRANSLATION]?.count || 1;
            for (const p of mesh.primitives || []) {
                parts++;
                info.triangles += tri(p) * copies;
                info.vertices += (acc[p.attributes?.POSITION]?.count || 0) * copies;
                if (p.attributes?.TEXCOORD_0 == null)
                    uv = false;
                if (p.attributes?.NORMAL == null)
                    normals = false;
                const a = acc[p.attributes?.POSITION];
                if (a?.min && a?.max)
                    for (let c = 0; c < 8; c++) {
                        const v = [c & 1 ? a.max[0] : a.min[0], c & 2 ? a.max[1] : a.min[1], c & 4 ? a.max[2] : a.min[2]];
                        // A quantized position is a whole number standing for 0..1 (or -1..1).
                        const q = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] || 1 : 1;
                        box.add([0, 1, 2].map((r) => (m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2]) / q + m[12 + r]));
                    }
            }
        }
        for (const c of n.children || [])
            visit(c, m);
    };
    const scene = json.scenes?.[json.scene ?? 0];
    const children = new Set((json.nodes || []).flatMap((n) => n.children || []));
    for (const i of scene?.nodes || (json.nodes || []).map((_, k) => k).filter((k) => !children.has(k)))
        visit(i, IDENT);
    info.meshes = [...usedMeshes];
    info.uv = parts > 0 && uv;
    info.normals = parts > 0 && normals;
    info.materials = (json.materials || []).map((m, i) => String(m.name || `material ${i}`));
    info.textures = (json.images || []).map((im, i) => {
        const b = im.uri ? outside(im.uri) : bytesOf(im.bufferView), [width, height] = imageSize(b);
        if (im.uri && !b)
            info.missing.push(im.uri);
        return { name: String(im.name || (im.uri && !/^data:/.test(im.uri) ? im.uri : `texture ${i}`)), width, height, ...(b ? {} : { missing: true }) };
    });
    info.bones = new Set((json.skins || []).flatMap((s) => s.joints || [])).size;
    info.animations = (json.animations || []).map((a, i) => ({ name: String(a.name || `animation ${i}`), seconds: Math.max(0, ...(a.samplers || []).map((s) => acc[s.input]?.max?.[0] || 0)) }));
    info.units = 'metres';
    info.up = 'Y';
    box.into(info);
}
// ---------- plain formats ----------
function objInfo(text, info) {
    const box = new Box(), mats = new Set(), names = new Set();
    let faces = 0, noUv = 0, vn = 0;
    for (let at = 0; at < text.length;) {
        let e = text.indexOf('\n', at);
        if (e < 0)
            e = text.length;
        const l = text.slice(at, e).trim();
        at = e + 1;
        if (l.startsWith('v ')) {
            info.vertices++;
            box.add(l.split(/\s+/).slice(1, 4).map(Number));
        }
        else if (l.startsWith('vn '))
            vn++;
        else if (l.startsWith('f ')) {
            const c = l.split(/\s+/).slice(1);
            faces++;
            info.triangles += Math.max(0, c.length - 2);
            if (!/^-?\d+\/-?\d+/.test(c[0] || ''))
                noUv++;
        }
        else if (l.startsWith('usemtl '))
            mats.add(l.slice(7).trim());
        else if (l.startsWith('o ') || l.startsWith('g '))
            names.add(l.slice(2).trim());
        else if (l.startsWith('mtllib '))
            info.missing.push(l.slice(7).trim());
    }
    info.uv = faces > 0 && !noUv;
    info.normals = vn > 0;
    info.materials = [...mats];
    info.meshes = [...names];
    box.into(info);
}
function stlInfo(b, info) {
    const box = new Box(), n = b.length >= 84 ? b.readUInt32LE(80) : 0;
    if (n && 84 + n * 50 === b.length) {
        info.triangles = n;
        info.vertices = n * 3;
        for (let i = 0; i < n; i++)
            for (let v = 0; v < 3; v++) {
                const o = 84 + i * 50 + 12 + v * 12;
                box.add([b.readFloatLE(o), b.readFloatLE(o + 4), b.readFloatLE(o + 8)]);
            }
    }
    else {
        const t = b.toString('latin1');
        if (!/^\s*solid/.test(t))
            throw new Error('This STL is damaged');
        for (const m of t.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) {
            info.vertices++;
            box.add([+m[1], +m[2], +m[3]]);
        }
        info.triangles = Math.floor(info.vertices / 3);
    }
    info.normals = true;
    info.meshes = ['solid'];
    box.into(info);
}
function plyInfo(b, info) {
    const end = b.indexOf('end_header');
    if (b.toString('latin1', 0, 3) !== 'ply' || end < 0)
        throw new Error('Not a PLY file');
    const head = b.toString('latin1', 0, end), num = (n) => Number(new RegExp(`element ${n} (\\d+)`).exec(head)?.[1] || 0);
    info.vertices = num('vertex');
    info.triangles = num('face');
    info.uv = /property \w+ (s|u|texture_u)\b/.test(head);
    info.normals = /property \w+ nx\b/.test(head);
    info.meshes = ['mesh'];
    if (!info.triangles && /property \w+ (f_dc_0|scale_0)\b/.test(head))
        info.note = 'A Gaussian splat, not a mesh: it has points instead of triangles.';
}
export function inspect(file, name = path.basename(file), dir = null) {
    const ext = path.extname(name).toLowerCase(), bytes = fs.statSync(file).size, info = empty(ext.slice(1), bytes);
    if (CONVERT_RE.test(name))
        return { ...info, note: 'Convert it to GLB to view and measure it.' };
    if (ext === '.fbx')
        return { ...info, note: 'FBX files open in the viewer, which measures them. Convert to GLB for automatic checks.' };
    if (bytes > MAX_INSPECT)
        return { ...info, note: 'Too big to measure on the server.' };
    const b = fs.readFileSync(file);
    if (ext === '.glb') {
        const g = readGlb(b);
        gltfInfo(g.json, g.bin, info, null);
    }
    else if (ext === '.gltf')
        gltfInfo(JSON.parse(b.toString('utf8')), null, info, dir);
    else if (ext === '.obj')
        objInfo(b.toString('utf8'), info);
    else if (ext === '.stl')
        stlInfo(b, info);
    else if (ext === '.ply')
        plyInfo(b, info);
    else
        throw new Error('Not a 3D model Nimbus can read');
    info.measured = true;
    info.missing = [...new Set(info.missing)];
    return info;
}
export const DEFAULT_RULES = { units: 'cm', up: 'Z', engine: 'unreal', exportFormat: 'glb', minSize: 0.01, maxSize: 50, maxTriangles: 100_000, maxMaterials: 4, maxTexture: 4096, maxBones: 256, maxMB: 200,
    powerOfTwo: true, needUv: true, needLods: false, needCollision: false, pivotAtBase: true, namePattern: '^(SM|SK)_[A-Za-z0-9_]+$' };
// Saved or bot-written rules: known keys only, right types, and a name pattern that compiles.
export function cleanRules(r) {
    const src = (r && typeof r === 'object' ? r : {}), out = { ...DEFAULT_RULES };
    for (const [k, d] of Object.entries(DEFAULT_RULES)) {
        const v = src[k];
        if (v === undefined)
            continue;
        if (typeof d === 'number') {
            const n = Number(v);
            if (Number.isFinite(n) && n >= 0)
                out[k] = n;
        }
        else if (typeof d === 'boolean')
            out[k] = v === true || v === 'true' || v === 1;
        else
            out[k] = String(v).slice(0, 200);
    }
    if (!['m', 'cm'].includes(String(out.units)))
        out.units = 'cm';
    if (!['Y', 'Z'].includes(String(out.up)))
        out.up = 'Z';
    if (!['unreal', 'unity', 'godot', 'blender', 'web', 'other'].includes(String(out.engine)))
        out.engine = 'other';
    if (!/^[a-z0-9]{2,5}$/.test(String(out.exportFormat)))
        out.exportFormat = 'glb';
    if (out.namePattern)
        try {
            new RegExp(String(out.namePattern));
        }
        catch {
            throw Object.assign(new Error('The naming pattern isn’t a valid regular expression'), { status: 400 });
        }
    return out;
}
const count = (n) => n.toLocaleString('en-US');
const pow2 = (n) => n > 0 && (n & (n - 1)) === 0;
export function check(info, name, rules) {
    const f = [], base = name.replace(/\.[^.]+$/, '');
    const add = (id, level, text) => f.push({ id, level, text });
    if (rules.namePattern)
        new RegExp(rules.namePattern).test(base) ? add('name', 'ok', `Name ${base} follows the pattern`) : add('name', 'warn', `Name “${base}” doesn’t match ${rules.namePattern}`);
    const mb = info.bytes / 1048576;
    if (rules.maxMB)
        add('bytes', mb > rules.maxMB ? 'warn' : 'ok', `${mb.toFixed(1)} MB (limit ${rules.maxMB} MB)`);
    if (!info.measured) {
        add('measure', 'skip', info.note || 'Not measured');
        return { ok: false, findings: f };
    }
    if (!info.triangles)
        add('mesh', 'fail', info.note || 'No triangles found: the file is empty or holds only points');
    else if (rules.maxTriangles)
        add('triangles', info.triangles > rules.maxTriangles ? 'fail' : 'ok', `${count(info.triangles)} triangles (budget ${count(rules.maxTriangles)})`);
    if (info.size) {
        const big = Math.max(...info.size), dims = info.size.map((v) => +v.toPrecision(3)).join(' × ');
        if (info.units === 'unknown')
            add('scale', 'skip', `${info.format.toUpperCase()} files don’t say their units. Largest side: ${+big.toPrecision(4)} units`);
        else if (big < rules.minSize || big > rules.maxSize) {
            const hint = big / 100 >= rules.minSize && big / 100 <= rules.maxSize ? ' It looks 100× too big (centimetres saved as metres).' : big * 100 >= rules.minSize && big * 100 <= rules.maxSize ? ' It looks 100× too small (metres saved as centimetres).' : '';
            add('scale', 'fail', `${dims} m is outside ${rules.minSize}–${rules.maxSize} m.${hint}`);
        }
        else
            add('scale', 'ok', `${dims} m`);
        if (rules.pivotAtBase && info.up === 'Y' && info.min && info.max) {
            const off = Math.abs(info.min[1]), side = Math.max(Math.abs(info.min[0] + info.max[0]), Math.abs(info.min[2] + info.max[2])) / 2;
            add('pivot', off > big * 0.02 || side > big * 0.1 ? 'warn' : 'ok', off > big * 0.02 ? 'The pivot isn’t at the base: the model floats or sinks when placed' : side > big * 0.1 ? 'The pivot is off-centre' : 'Pivot at the base, centred');
        }
        if (info.size.some((v) => v < big * 1e-5))
            add('flat', 'warn', 'One side has no thickness. Fine for a card or decal, wrong for a solid object');
    }
    add('orientation', 'skip', 'Which way it faces can’t be measured. Check the front view');
    if (rules.needUv)
        add('uv', info.uv ? 'ok' : 'fail', info.uv ? 'Every mesh has UVs' : 'Some meshes have no UVs, so textures and baked light won’t work');
    if (!info.normals)
        add('normals', 'warn', 'No stored normals; the engine will calculate them');
    if (info.missing.length)
        add('missing', 'fail', `Missing files: ${info.missing.slice(0, 5).join(', ')}${info.missing.length > 5 ? ` and ${info.missing.length - 5} more` : ''}`);
    if (rules.maxMaterials)
        add('materials', info.materials.length > rules.maxMaterials ? 'warn' : 'ok', `${info.materials.length} material${info.materials.length === 1 ? '' : 's'} (limit ${rules.maxMaterials})`);
    const known = info.textures.filter((t) => t.width), over = known.filter((t) => Math.max(t.width, t.height) > rules.maxTexture), odd = known.filter((t) => !pow2(t.width) || !pow2(t.height));
    if (rules.maxTexture && over.length)
        add('textures', 'fail', `Textures over ${rules.maxTexture}px: ${over.slice(0, 4).map((t) => `${t.name} ${t.width}×${t.height}`).join(', ')}`);
    else if (known.length)
        add('textures', 'ok', `${known.length} texture${known.length === 1 ? '' : 's'}, up to ${Math.max(...known.map((t) => Math.max(t.width, t.height)))}px`);
    if (rules.powerOfTwo && odd.length)
        add('pow2', 'warn', `Sizes that aren’t a power of two: ${odd.slice(0, 4).map((t) => `${t.name} ${t.width}×${t.height}`).join(', ')}`);
    if (info.bones && rules.maxBones)
        add('bones', info.bones > rules.maxBones ? 'fail' : 'ok', `${info.bones} bones (limit ${rules.maxBones})`);
    if (rules.needLods) {
        const n = info.meshes.filter((m) => /_LOD\d+$/i.test(m)).length;
        add('lods', n > 1 ? 'ok' : 'fail', n > 1 ? `${n} LOD meshes` : 'No LOD meshes (names ending in _LOD0, _LOD1 …)');
    }
    if (rules.needCollision) {
        const has = info.meshes.some((m) => /^(UCX|UBX|USP|UCP)_/i.test(m) || /-(col|convcol)$/i.test(m));
        add('collision', has ? 'ok' : 'fail', has ? 'Has a collision mesh' : 'No collision mesh (UCX_ for Unreal, -col for Godot)');
    }
    return { ok: !f.some((x) => x.level === 'fail'), findings: f };
}
export const MARK = { fail: '✗', warn: '!', ok: '✓', skip: '·' };
export const report = (name, r) => `${name}: ${r.ok ? 'passes' : 'needs work'}\n${r.findings.map((x) => `  ${MARK[x.level]} ${x.text}`).join('\n')}`;
