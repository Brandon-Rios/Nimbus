// Generated from src/assetwalk.ts by npm run build. Edit the TypeScript source.
// Looks through the asset folder in a worker thread, so Nimbus keeps answering while thousands of files are read.
// It only reads. assetscan.ts gets the results and keeps the records. Also the rules for what belongs together and for tags.
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { check, imageSize, inspect, isModel } from './models3d.js';
const ext = (p) => path.posix.extname(p).toLowerCase(), stemOf = (p) => { const b = path.posix.basename(p); return b.slice(0, b.length - path.posix.extname(b).length); };
const PICTURE = /\.(png|jpe?g|webp|gif|bmp|avif|tga|tiff?|psd|exr|hdr|dds|ktx2)$/i, VIDEO = /\.(mp4|webm|mov|mkv|avi)$/i, SOUND = /\.(wav|mp3|flac|ogg|m4a|aiff?)$/i, OTHER = /\.(uasset|sbsar|spp|ztl|zpr|m[ab]|max|c4d|hip|hiplc|hipnc|unitypackage|mat|tres|sbs|abc|vdb|cube|mtlx|3mf)$/i, SIDE = /\.(mtl|bin)$/i;
export const WANTED = (n) => isModel(n) || [PICTURE, VIDEO, SOUND, OTHER, SIDE].some((r) => r.test(n));
export const skipName = (n) => /^[.~$@#]|^(System Volume Information|lost\+found|Thumbs\.db|desktop\.ini|node_modules|site-packages|dist-packages|__pycache__|__MACOSX|RECYCLER)$/i.test(n) || /\.(dist|egg)-info$/i.test(n) || /\.(blend\d+|nimbus-part|crdownload|part|tmp)$/i.test(n);
// ---------- texture maps: Wood_BaseColor.png, Wood_Normal_2K.png, wood_nor_gl_4k.exr… ----------
const MAPS = [['Color', /^(base_?colou?r|albedo|diffuse|diff|colou?r|col|basecolou?rmap|bc|d)$/], ['Normal', /^(normal|normals|normalmap|nor|nrm|norm|normal_?(gl|dx|opengl|directx)|nor_?(gl|dx)|n)$/], ['Roughness', /^(roughness|rough|rgh|r)$/], ['Metallic', /^(metallic|metalness|metal|mtl|met|m)$/],
    ['Ambient occlusion', /^(ao|ambient_?occlusion|occlusion|occ)$/], ['Height', /^(height|displacement|disp|bump|h)$/], ['Opacity', /^(opacity|alpha|mask|transparency)$/], ['Emission', /^(emissive|emission|emit|e)$/], ['Specular', /^(specular|spec|specularity)$/], ['Gloss', /^(gloss|glossiness|smoothness)$/], ['Packed', /^(arm|orm|rma|mra|occlusionroughnessmetallic|metallicsmoothness|maskmap)$/]];
export function mapOf(name) {
    const s = stemOf(name).replace(/[_\-. ](1[0-9]{3})$/, '').replace(/[_\-. ]((?:1|2|4|8|16)k|\d{3,5}(x\d{3,5})?)$/i, '');
    for (const n of [2, 1]) { // two words first: "nor_gl", "base_color"
        const m = (n === 2 ? /^(.+?)[_\-. ]([a-z]+[_\-. ][a-z]+)$/i : /^(.+)[_\-. ]([a-z]+)$/i).exec(s) || (n === 1 ? /^(.*[a-z0-9])((?:Base|Ambient)?[A-Z][a-z]+)$/.exec(s) : null);
        if (!m)
            continue;
        const word = m[2].toLowerCase().replace(/[\-. ]/g, '_'), hit = MAPS.find(([, r]) => r.test(word));
        if (hit)
            return { stem: m[1], map: hit[0], sure: word.length > 1 };
    }
    return null;
}
const RANK = ['.glb', '.gltf', '.fbx', '.obj', '.stl', '.ply', '.usdz', '.usd', '.usdc', '.usda', '.blend'], rank = (p) => { const i = RANK.indexOf(ext(p)); return i < 0 ? 99 : i; };
const label = (p) => (ext(p) === '.blend' ? 'Blender file' : ext(p).slice(1).toUpperCase());
const TEX_DIR = /^(textures?|tex|maps?|materials?|images?)$/i;
// A material says how a surface looks: a shader or node graph (.sbsar, .mtl, .mtlx, Unity .mat, Unreal M_ and MI_, a .blend
// made for one). A .blend by itself is a working file, not a model; beside a model of the same name it is that model's source. A texture is an image a material uses, and a texture set is the maps of one surface. A model may hold both.
const isMaterial = (p) => /\.(sbsar|sbs|mtlx|mtl|mat|tres)$/i.test(p) || (/\.uasset$/i.test(p) && (/^(M|MI|MF|MT|MPC)_/.test(path.posix.basename(p)) || (/^materials?$/i.test(path.posix.basename(path.posix.dirname(p))) && !/^[A-Z]{1,4}_/.test(path.posix.basename(p)))));
// Which files are one asset: a texture set, a model in several formats, a model with the files it names.
export function groupFiles(all) {
    const out = [], used = new Set(), has = new Set(all.map((f) => f.path)), dirs = new Map();
    for (const f of all) {
        const d = path.posix.dirname(f.path);
        if (!dirs.has(d))
            dirs.set(d, []);
        dirs.get(d).push(f.path);
    }
    const refs = new Map(all.filter((f) => f.refs.length).map((f) => [f.path, f.refs.filter((r) => has.has(r))]));
    for (const [dir, list] of dirs) {
        const byStem = new Map();
        for (const p of list)
            if (isModel(p)) {
                const k = stemOf(p).toLowerCase();
                byStem.set(k, [...(byStem.get(k) || []), p]);
            }
        for (const [stem, same] of byStem) {
            same.sort((a, b) => rank(a) - rank(b));
            const g = { main: same[0], kind: /^MI?_/.test(stemOf(same[0])) ? 'material' : ext(same[0]) === '.blend' ? 'blend' : 'model', parts: same.slice(1).map((p) => ({ path: p, label: label(p) })) };
            same.forEach((p) => used.add(p));
            const add = (p, l) => { if (!used.has(p) || SIDE.test(p) || PICTURE.test(p) && !g.parts.some((x) => x.path === p) && p !== g.main) {
                if (!g.parts.some((x) => x.path === p))
                    g.parts.push({ path: p, label: l });
                used.add(p);
            } };
            const follow = (p) => { for (const r of refs.get(p) || []) {
                if (!g.parts.some((x) => x.path === r)) {
                    add(r, SIDE.test(r) ? label(r) : mapOf(r)?.map || 'Texture');
                    follow(r);
                }
            } };
            for (const p of same)
                follow(p);
            const pic = list.find((p) => PICTURE.test(p) && stemOf(p).toLowerCase() === stem && !used.has(p));
            if (pic)
                add(pic, 'Picture');
            if (byStem.size === 1)
                for (const [d, l] of dirs)
                    if ((d === dir && dir !== '.' && l.filter((p) => PICTURE.test(p)).length <= 16) || (d !== dir && path.posix.dirname(d) === dir && TEX_DIR.test(path.posix.basename(d))))
                        for (const p of l)
                            if (PICTURE.test(p) && !used.has(p))
                                add(p, mapOf(p)?.map || 'Texture');
            out.push(g);
        }
    }
    for (const list of dirs.values()) {
        const sets = new Map();
        for (const p of list)
            if (PICTURE.test(p) && !used.has(p)) {
                const m = mapOf(p);
                if (m) {
                    const k = m.stem.toLowerCase();
                    sets.set(k, [...(sets.get(k) || []), { path: p, map: m.map, sure: m.sure }]);
                }
            }
        for (const s of sets.values()) {
            const maps = new Set(s.map((x) => x.map));
            if (maps.size < 2 || !(maps.has('Color') || maps.has('Normal')) || !s.some((x) => x.sure))
                continue; // "photo_a.png" and "photo_d.png" are just pictures
            const order = MAPS.map((m) => m[0]);
            s.sort((a, b) => order.indexOf(a.map) - order.indexOf(b.map) || a.path.localeCompare(b.path));
            s.forEach((x) => used.add(x.path));
            out.push({ main: s[0].path, kind: 'texture', parts: s.slice(1).map((x) => ({ path: x.path, label: x.map })) });
        }
        for (const p of list)
            if (!used.has(p) && !/\.bin$/i.test(p)) {
                const inTex = p.split('/').slice(0, -1).some((d) => /^(textures?|tex|maps|decals?|trims?)$/i.test(d));
                out.push({ main: p, kind: isMaterial(p) ? 'material' : /\.3mf$/i.test(p) || /^(SM|SK|SKM)_.*\.uasset$/.test(path.posix.basename(p)) ? 'model' : VIDEO.test(p) ? 'video' : SOUND.test(p) ? 'audio' : mapOf(p)?.sure || (PICTURE.test(p) && inTex) || /^T_/.test(path.posix.basename(p)) ? 'texture' : /\.(hdr|exr)$/i.test(p) ? 'light' : PICTURE.test(p) ? 'image' : 'other', parts: [] });
            }
    }
    return out;
}
// ---------- tags from the folder and file names ----------
const NOISE = new Set('sm sk bp mi tex map maps and the for with of a an in on to by my new old copy final low high poly lowpoly highpoly lod mesh meshes file files asset assets model models material materials texture textures image images picture pictures video videos audio sound sounds light lights other imported import export exports source src fbx obj glb gltf blend png jpg jpeg exr hdr wav mp3 mp4 basecolor base color colour albedo diffuse diff normal nor nrm roughness rough metallic metalness ao height disp displacement opacity ambient occlusion gl dx opengl directx untitled scene project v'.split(' '));
export function nameTags(p) {
    const out = [];
    for (const part of p.replace(/\.[^./]+$/, '').split('/').reverse())
        for (const w of part.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').split(/[^\p{L}\p{N}]+/u)) {
            const t = w.toLowerCase();
            if (t.length < 3 || /^\d+$/.test(t) || NOISE.has(t) || out.includes(t))
                continue;
            out.push(t.slice(0, 30));
            if (out.length >= 12)
                return out;
        }
    return out;
}
// A licence file beside the assets. Only a known name is taken from it, never its text.
const licence = (t, name) => (/\bCC[ -]?0\b|creative commons zero|public domain/i.test(t) ? 'CC0 (public domain)' : /\bCC[ -]BY((?:-(?:NC|SA|ND))*)/i.exec(t)?.[0].toUpperCase().replace('CC ', 'CC-') || (/\bMIT License\b/i.test(t) ? 'MIT' : `See ${name}`)).slice(0, 80);
// ---------- the worker ----------
const MB = 1024 * 1024;
async function hash(file, size, whole = false) {
    const h = crypto.createHash('sha256').update(String(size)), f = await fsp.open(file);
    try {
        const b = Buffer.allocUnsafe(MB), read = async (at) => { const { bytesRead } = await f.read(b, 0, MB, at); h.update(b.subarray(0, bytesRead)); return bytesRead; };
        if (whole || size <= 8 * MB)
            for (let at = 0, n = 1; n; at += n)
                n = await read(at);
        else
            for (const at of [0, Math.floor(size / 4), Math.floor(size / 2), Math.floor(size * 0.75), size - MB])
                await read(at);
    }
    finally {
        await f.close();
    }
    return h.digest('hex').slice(0, 40);
}
// Are two big files really the same? Stops at the first difference.
async function same(a, b) {
    const [x, y] = await Promise.all([fsp.open(a), fsp.open(b)]), p = Buffer.allocUnsafe(4 * MB), r = Buffer.allocUnsafe(4 * MB);
    try {
        for (let at = 0;; at += 4 * MB) {
            const [m, n] = await Promise.all([x.read(p, 0, 4 * MB, at), y.read(r, 0, 4 * MB, at)]);
            if (m.bytesRead !== n.bytesRead || !p.subarray(0, m.bytesRead).equals(r.subarray(0, n.bytesRead)))
                return false;
            if (m.bytesRead < 4 * MB)
                return true;
        }
    }
    finally {
        await Promise.all([x.close(), y.close()]);
    }
}
// Files a .gltf, .obj or .mtl names, as paths in the asset folder. Never outside it.
async function namedIn(file, at) {
    const e = ext(at);
    if (!['.gltf', '.obj', '.mtl'].includes(e))
        return [];
    const names = [];
    try {
        if (e === '.gltf') {
            const j = JSON.parse(await fsp.readFile(file, 'utf8'));
            for (const x of [...(j.buffers || []), ...(j.images || [])])
                if (typeof x.uri === 'string' && !x.uri.startsWith('data:'))
                    names.push(decodeURIComponent(x.uri));
        }
        else {
            const f = await fsp.open(file);
            let t = '';
            try {
                const b = Buffer.alloc(e === '.obj' ? 65536 : 4 * MB), { bytesRead } = await f.read(b, 0, b.length, 0);
                t = b.toString('utf8', 0, bytesRead);
            }
            finally {
                await f.close();
            }
            for (const m of t.matchAll(/^\s*(?:mtllib|map_\w+|bump|disp|norm|refl)\s+(.+?)\s*$/gim))
                names.push(m[1].replace(/^(?:-\w+(?:\s+[\d.-]+)*\s+)+/, ''));
        }
    }
    catch { /* unreadable: it names nothing */ }
    return [...new Set(names.map((n) => path.posix.normalize(path.posix.join(path.posix.dirname(at), n.replace(/\\/g, '/')))).filter((p) => !p.startsWith('..') && !p.startsWith('/')))].slice(0, 500);
}
// .mat is also what MATLAB calls its data, and .tres is any Godot resource.
async function shader(file) { try {
    const f = await fsp.open(file);
    try {
        const b = Buffer.alloc(300), { bytesRead } = await f.read(b, 0, 300, 0), s = b.toString('latin1', 0, bytesRead);
        return s.startsWith('%YAML') || /^\[gd_resource[^\]]*type="\w*Material/.test(s);
    }
    finally {
        await f.close();
    }
}
catch {
    return true; /* unreadable now: leave it as it is */
} }
// only: read just these folders (something changed in them), and new ones below. dirs: the folders the library knows.
async function scan() {
    const { dir, known, rules, profile, only, dirs } = workerData, old = new Set(dirs), read = new Set(), lost = [], busyIn = new Set(), had = new Map(known.map((k) => [k.path, k])), prints = new Map(known.filter((k) => k.print).map((k) => [k.print, k.path]));
    const files = [], bad = [], drop = [], dirsLicence = new Map();
    let ignored = 0, busy = 0;
    const LICENCE = /^(licen[cs]e|copying)[\w .-]*\.?(txt|md)?$/i, readLicence = async (rel, name) => { try {
        const p = path.join(dir, rel, name), s = await fsp.stat(p);
        if (s.size < 200_000)
            dirsLicence.set(rel, licence(await fsp.readFile(p, 'utf8'), name));
    }
    catch { /* unreadable */ } };
    const childrenOf = new Map();
    if (only)
        for (const d of dirs)
            if (d) {
                const up = path.posix.dirname(d), k = up === '.' ? '' : up;
                childrenOf.set(k, [...(childrenOf.get(k) || []), d]);
            }
    const walk = async (rel, deep) => {
        if (deep > 40 || files.length > 500_000)
            return;
        if (read.has(rel))
            return;
        read.add(rel);
        let list;
        try {
            list = await fsp.readdir(path.join(dir, rel), { withFileTypes: true });
        }
        catch (e) {
            read.delete(rel);
            if (only && rel && ['ENOENT', 'ENOTDIR'].includes(e.code))
                lost.push(rel + '/');
            else
                bad.push(rel);
            return;
        }
        if (only) {
            const now = new Set(list.filter((d) => d.isDirectory()).map((d) => (rel ? `${rel}/${d.name}` : d.name)));
            for (const d of childrenOf.get(rel) || [])
                if (!now.has(d))
                    lost.push(d + '/');
        }
        if (list.some((d) => d.isDirectory() && /\.(dist|egg)-info$/i.test(d.name))) {
            drop.push(rel + '/');
            return;
        } // a Python library: its test pictures and sounds aren't assets
        for (const d of list) {
            if (skipName(d.name) || d.isSymbolicLink())
                continue;
            const at = rel ? `${rel}/${d.name}` : d.name;
            if (d.isDirectory()) {
                if (!only || !old.has(at))
                    await walk(at, deep + 1);
                continue;
            }
            if (!d.isFile())
                continue;
            if (LICENCE.test(d.name)) {
                await readLicence(rel, d.name);
                continue;
            }
            if (!WANTED(d.name) || (/\.(mat|tres)$/i.test(d.name) && !(await shader(path.join(dir, at))))) {
                ignored++;
                if (had.has(at))
                    drop.push(at);
                continue;
            }
            try {
                const s = await fsp.stat(path.join(dir, at));
                if (s.size)
                    files.push({ path: at, size: s.size, mtime: Math.floor(s.mtimeMs) });
            }
            catch {
                bad.push(at);
            }
        }
    };
    if (!only)
        await walk('', 0);
    else {
        for (const d of only)
            await walk(d, d ? d.split('/').length : 0);
        const under = (p) => lost.some((l) => p.startsWith(l)) || drop.some((l) => l.endsWith('/') && p.startsWith(l)), dirOf = (p) => { const d = path.posix.dirname(p); return d === '.' ? '' : d; };
        for (const k of known)
            if (!read.has(dirOf(k.path)) && !under(k.path))
                files.push({ path: k.path, size: k.size, mtime: k.mtime });
        // Licence files further up count too.
        for (const r of [...read])
            for (let d = r; d;) {
                d = dirOf(d);
                if (read.has(d) || dirsLicence.has(d))
                    continue;
                dirsLicence.set(d, '');
                for (const n of await fsp.readdir(path.join(dir, d)).catch(() => []))
                    if (LICENCE.test(n))
                        await readLicence(d, n);
            }
    }
    const isNew = files.filter((f) => { const k = had.get(f.path); return !k || k.size !== f.size || k.mtime !== f.mtime || !k.print; }), refs = new Map(known.map((k) => [k.path, k.refs])), waiting = new Set();
    let batch = [], done = 0;
    const send = (n) => { parentPort.postMessage({ files: batch, done: n, total: isNew.length }); batch = []; };
    // Several at a time: a disk and a network answer faster that way.
    const one = async (f) => {
        const real = path.join(dir, f.path);
        let claimed = '';
        try {
            if (f.size > 4 * MB && Math.abs(Date.now() - f.mtime) < 1000)
                throw new Error('still being copied'); // looked at again in a moment
            let print = await hash(real, f.size);
            const twin = prints.get(print);
            if (!twin) {
                prints.set(print, f.path);
                claimed = print;
            }
            if (twin && twin !== f.path && f.size > 8 * MB) {
                let equal = false;
                try {
                    equal = await same(real, path.join(dir, twin));
                }
                catch {
                    equal = true; /* it moved here: nothing left to compare with */
                }
                if (!equal)
                    print = await hash(real, f.size, true);
            }
            const r = await namedIn(real, f.path);
            let checked = null;
            const tags = nameTags(f.path);
            if (isModel(f.path))
                try {
                    const n = path.posix.basename(f.path), info = inspect(real, n, path.dirname(real));
                    checked = { profile, info, ...check(info, n, rules) };
                    if (info.bones)
                        tags.push('rigged');
                    if (info.animations.length)
                        tags.push('animated');
                }
                catch { /* unreadable: no check */ }
            else if (/\.(png|jpe?g|webp)$/i.test(f.path)) {
                const h = await fsp.open(real);
                try {
                    const b = Buffer.alloc(65536), { bytesRead } = await h.read(b, 0, b.length, 0);
                    const big = Math.max(...imageSize(b.subarray(0, bytesRead)));
                    if (big >= 1024)
                        tags.push(big >= 8192 ? '8k' : big >= 4096 ? '4k' : big >= 2048 ? '2k' : '1k');
                }
                finally {
                    await h.close();
                }
            }
            const after = await fsp.stat(real);
            if (after.size !== f.size || Math.floor(after.mtimeMs) !== f.mtime)
                throw new Error('still being copied');
            let lic = '';
            for (let d = path.posix.dirname(f.path); !lic; d = path.posix.dirname(d)) {
                lic = dirsLicence.get(d === '.' ? '' : d) || '';
                if (d === '.')
                    break;
            }
            prints.set(print, f.path);
            refs.set(f.path, r);
            batch.push({ ...f, print, refs: r, checked, tags, license: lic });
        }
        catch {
            if (claimed)
                prints.delete(claimed);
            busy++;
            waiting.add(f.path);
            busyIn.add(path.posix.dirname(f.path) === '.' ? '' : path.posix.dirname(f.path));
        }
        done++;
        if (batch.length >= 50)
            send(done);
    };
    let at = 0;
    await Promise.all(Array.from({ length: 6 }, async () => { while (at < isNew.length)
        await one(isNew[at++]); }));
    send(isNew.length);
    const here = files.filter((f) => !waiting.has(f.path));
    let groups = groupFiles(here.map((f) => ({ path: f.path, refs: refs.get(f.path) || [] })));
    if (only) {
        const near = (p) => { const d = path.posix.dirname(p); return read.has(d === '.' ? '' : d); };
        groups = groups.filter((g) => near(g.main) || g.parts.some((p) => near(p.path)));
    }
    parentPort.postMessage({ end: true, paths: files.map((f) => f.path), groups, dirs: [...read].filter((d) => !drop.includes(d + '/')), lost, busyIn: [...busyIn], bad, drop, ignored, busy });
}
if (!isMainThread && workerData?.assetScan)
    scan().catch((e) => parentPort.postMessage({ error: String(e?.message || e) }));
