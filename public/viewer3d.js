// Generated from src/public/viewer3d.ts by npm run build. Edit the TypeScript source.
// The 3D viewer: GLB, glTF, OBJ, STL, PLY and FBX in the side pane, Files and the 3D Studio page.
// three.js (public/vendor/three) loads only when a model is opened. Everything runs in the browser.
// mountViewer(el, file, opts) draws the viewer into el and stops by itself when el leaves the page.
import { closestHtml } from './dom.js';
const V = '/vendor/three/';
const load = (p) => import(V + p);
export const is3d = (name) => /\.(glb|gltf|obj|stl|ply|fbx)$/i.test(name || '');
export const is3dSource = (name) => /\.(blend|usd|usda|usdc|usdz)$/i.test(name || '');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
const url = (f) => `/api/files/${f.id}/${encodeURIComponent(f.name)}`;
const num = (n) => n.toLocaleString();
const mb = (n) => (n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
let three = null;
async function libs() {
    if (three)
        return three;
    const [T, C] = await Promise.all([load('three.module.js'), load('controls/OrbitControls.js')]);
    return (three = { T, OrbitControls: C.OrbitControls });
}
// Downloads with progress, so a big model shows how far it is.
async function bytes(f, signal, onPart) {
    const r = await fetch(url(f), { signal });
    if (!r.ok)
        throw new Error(r.status === 404 ? 'This file is gone' : 'Couldn’t download the model');
    if (!r.body || !onPart)
        return r.arrayBuffer();
    const parts = [];
    let got = 0;
    const rd = r.body.getReader();
    for (;;) {
        const { done, value } = await rd.read();
        if (done)
            break;
        parts.push(value);
        got += value.length;
        onPart(got);
    }
    const out = new Uint8Array(got);
    let at = 0;
    for (const p of parts) {
        out.set(p, at);
        at += p.length;
    }
    return out.buffer;
}
let ktx2 = null, draco = null;
// A decoder that stops answering must not leave the viewer waiting for ever, or hold up every picture after it.
// Pictures get a small copy too, drawn from the full one the first time a card shows it.
export async function shrink(img, id) {
    const big = Math.max(img.naturalWidth, img.naturalHeight), k = Math.min(1, 384 / big), c = document.createElement('canvas');
    if (big < 700 || saved.has(id))
        return;
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    await saveThumb(id, await toBlob(c));
}
const inTime = (p, ms) => new Promise((yes, no) => { const t = setTimeout(() => no(new Error('This model took too long to open')), ms); p.then(yes, no).finally(() => clearTimeout(t)); });
async function parse(f, buf, renderer) {
    const { T } = await libs(), ext = f.name.split('.').pop().toLowerCase();
    const plain = (geo) => {
        if (!geo.attributes.normal && geo.index !== undefined && geo.attributes.position && (geo.index || ext === 'stl'))
            geo.computeVertexNormals();
        const colors = !!geo.attributes.color;
        if (ext === 'ply' && !geo.index)
            return new T.Points(geo, new T.PointsMaterial({ size: 0.01, vertexColors: colors, color: colors ? 0xffffff : 0x9aa4b2 }));
        return new T.Mesh(geo, new T.MeshStandardMaterial({ color: colors ? 0xffffff : 0xb8c0cc, vertexColors: colors, roughness: 0.7, side: T.DoubleSide }));
    };
    // Files are parsed from memory and never fetch what they point at: a model can't make your browser call another address.
    const manager = new T.LoadingManager();
    let missing = 0;
    manager.setURLModifier((u) => { if (/^(blob:|data:)/.test(u) || u.startsWith(V))
        return u; missing++; return NO_PICTURE; });
    const missed = () => (missing ? `${missing} linked file${missing === 1 ? ' is' : 's are'} missing. Export as GLB to keep textures inside the file.` : undefined);
    if (ext === 'glb' || ext === 'gltf') {
        const [{ GLTFLoader }, { DRACOLoader }, { KTX2Loader }, { MeshoptDecoder }] = await Promise.all([load('loaders/GLTFLoader.js'), load('loaders/DRACOLoader.js'), load('loaders/KTX2Loader.js'), load('libs/meshopt_decoder.module.js')]);
        draco ||= new DRACOLoader().setDecoderPath(V + 'draco/');
        ktx2 ||= new KTX2Loader().setTranscoderPath(V + 'basis/').detectSupport(renderer);
        const loader = new GLTFLoader(manager).setDRACOLoader(draco).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
        if (ext === 'gltf') {
            const j = JSON.parse(new TextDecoder().decode(buf));
            if ([...(j.buffers || []), ...(j.images || [])].some((b) => b.uri && !/^data:/.test(b.uri))) {
                const r = await fetch(`/api/studio/packed/${f.id}`);
                if (r.ok)
                    buf = await r.arrayBuffer();
                else if ((j.buffers || []).some((b) => b.uri && !/^data:/.test(b.uri)))
                    throw new Error('This .gltf keeps its geometry in a separate .bin file. Export it as one .glb instead.');
            }
        }
        const g = await inTime(loader.parseAsync(buf, ''), 60_000);
        return { root: g.scene || g.scenes[0], clips: g.animations || [], note: missed() };
    }
    if (ext === 'obj') {
        const { OBJLoader } = await load('loaders/OBJLoader.js');
        const root = new OBJLoader(manager).parse(new TextDecoder().decode(buf));
        root.traverse((o) => { if (o.isMesh) {
            if (!o.geometry.attributes.normal)
                o.geometry.computeVertexNormals();
            o.material = new T.MeshStandardMaterial({ color: 0xb8c0cc, roughness: 0.7, side: T.DoubleSide, name: [o.material].flat()[0]?.name || '' });
        } });
        return { root, clips: [] };
    }
    if (ext === 'stl') {
        const { STLLoader } = await load('loaders/STLLoader.js');
        return { root: plain(new STLLoader().parse(buf)), clips: [] };
    }
    if (ext === 'ply') {
        const { PLYLoader } = await load('loaders/PLYLoader.js');
        return { root: plain(new PLYLoader().parse(buf)), clips: [] };
    }
    if (ext === 'fbx') {
        const { FBXLoader } = await load('loaders/FBXLoader.js');
        let started = false;
        const settled = new Promise((r) => { manager.onStart = () => { started = true; }; manager.onLoad = () => r(); }), root = new FBXLoader(manager).parse(buf, '');
        if (started)
            await inTime(settled, 15_000).catch(() => { });
        // A texture that isn't there would paint the model black: show plain grey instead.
        const lost = (t) => t?.isTexture && (!(t.image || t.mipmaps?.length) || String(t.image?.src || '').startsWith(NO_PICTURE));
        root.traverse((o) => { for (const m of [o.material].flat())
            if (m)
                for (const k of Object.keys(m))
                    if (lost(m[k])) {
                        m[k] = null;
                        if (k === 'map' && m.color)
                            m.color.set(0xb8c0cc);
                        m.needsUpdate = true;
                    } });
        modern(T, root, new TextDecoder('latin1').decode(buf).includes('ReflectionFactor'));
        return { root, clips: root.animations || [], note: missed() };
    }
    throw new Error('This kind of 3D file can’t be shown');
}
// FBX materials are of an old kind that room light doesn't reach, so dark paint and metal came out as a black shape.
// Gloss and metal are read the way Blender writes them.
const KEEP = ['name', 'map', 'alphaMap', 'aoMap', 'emissiveMap', 'emissiveIntensity', 'normalMap', 'bumpMap', 'bumpScale', 'displacementMap', 'displacementScale', 'displacementBias', 'opacity', 'transparent', 'alphaTest', 'side', 'vertexColors', 'flatShading'];
function modern(T, root, tellsMetal) {
    const done = new Map(), swap = (m) => {
        if (!m?.isMeshPhongMaterial && !m?.isMeshLambertMaterial)
            return m;
        if (done.has(m))
            return done.get(m);
        const gloss = m.isMeshPhongMaterial ? Number(m.shininess) || 0 : 4, r = Number(m.reflectivity) || 0;
        // 1 is also what a file that says nothing gets
        const metal = m.isMeshPhongMaterial && tellsMetal ? (r < 1 ? Math.max(0, r) : gloss !== 30 ? 1 : 0) : 0;
        const x = new T.MeshStandardMaterial({ metalness: metal, roughness: Math.min(1, Math.max(0.05, 1 - Math.sqrt(gloss) / 10)) });
        for (const k of KEEP)
            if (m[k] !== undefined)
                x[k] = m[k];
        x.color.copy(m.color);
        x.emissive.copy(m.emissive);
        x.normalScale.copy(m.normalScale);
        m.specularMap?.dispose();
        m.envMap?.dispose();
        m.dispose();
        done.set(m, x);
        return x;
    };
    root.traverse((o) => { if (o.material)
        o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material); });
}
const NO_PICTURE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
function free(root) {
    root?.traverse?.((o) => { o.geometry?.dispose?.(); for (const m of [o.material].flat())
        if (m) {
            for (const v of Object.values(m))
                if (v?.isTexture)
                    v.dispose();
            m.dispose?.();
        } });
}
const LIGHTS = {
    studio: { name: 'Studio', env: 1, sun: 1.2, at: [3, 5, 4], bg: 0x23262d },
    day: { name: 'Daylight', env: 0.8, sun: 3, at: [2, 6, 1], bg: 0x8fb3d9 },
    dark: { name: 'Night', env: 0.15, sun: 0.7, at: [-4, 3, -2], bg: 0x0b0d12 },
    side: { name: 'Side light', env: 0.1, sun: 4, at: [6, 1, 0], bg: 0x1a1c21 },
    flat: { name: 'White', env: 1.6, sun: 0.3, at: [0, 5, 5], bg: 0xf2f3f5 },
};
const VIEWS = { front: [0, 0, 1], right: [1, 0, 0], back: [0, 0, -1], left: [-1, 0, 0], top: [0, 1, 0.0001], bottom: [0, -1, 0.0001], corner: [0.8, 0.55, 1] };
async function makeScene(renderer) {
    const { T } = await libs(), { RoomEnvironment } = await load('environments/RoomEnvironment.js');
    const scene = new T.Scene(), pm = new T.PMREMGenerator(renderer), env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    scene.environment = env;
    const sun = new T.DirectionalLight(0xffffff, 1.2);
    scene.add(sun);
    // turn: the light goes around the model by this many degrees, from where the set-up puts it.
    const light = (k, turn = 0) => { const l = LIGHTS[k] || LIGHTS.studio; scene.environmentIntensity = l.env; sun.intensity = l.sun; sun.position.set(...l.at).applyAxisAngle(new T.Vector3(0, 1, 0), (turn * Math.PI) / 180); scene.environmentRotation.y = (turn * Math.PI) / 180; scene.background = new T.Color(l.bg); };
    light('studio');
    return { scene, light, env };
}
function frame(T, cam, box, dir, target) {
    const c = box.getCenter(new T.Vector3()), r = Math.max(box.getSize(new T.Vector3()).length() / 2, 1e-4);
    const fov = Math.min(cam.fov, 2 * Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect) * 180 / Math.PI), d = (r / Math.sin((fov * Math.PI) / 360)) * 1.05;
    cam.position.copy(c).add(new T.Vector3(...dir).normalize().multiplyScalar(d));
    cam.near = d / 1000;
    cam.far = d * 100;
    cam.updateProjectionMatrix();
    cam.lookAt(c);
    target?.copy(c);
}
const toBlob = (canvas) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('Couldn’t take a picture'))), 'image/png'));
function measure(T, root) {
    const mats = new Set(), tex = new Set(), bones = new Set();
    let triangles = 0, vertices = 0, meshes = 0, largest = 0;
    root.traverse((o) => {
        if (o.isBone)
            bones.add(o);
        if (!o.isMesh && !o.isPoints)
            return;
        meshes++;
        const g = o.geometry, n = o.isInstancedMesh ? o.count : 1, v = g.attributes.position?.count || 0;
        vertices += v * n;
        if (o.isMesh)
            triangles += Math.floor((g.index ? g.index.count : v) / 3) * n;
        for (const m of [o.material].flat()) {
            mats.add(m);
            for (const t of Object.values(m))
                if (t?.isTexture) {
                    tex.add(t.source || t);
                    largest = Math.max(largest, t.image?.width || 0, t.image?.height || 0);
                }
        }
    });
    return { triangles, vertices, meshes, materials: mats.size, textures: tex.size, bones: bones.size, size: new T.Box3().setFromObject(root).getSize(new T.Vector3()).toArray(), largest };
}
// A person-sized figure (1.8 m), so a wrong scale is obvious.
function person(T) {
    const g = new T.Group(), m = new T.MeshStandardMaterial({ color: 0x4c8dff, transparent: true, opacity: 0.55 });
    const body = new T.Mesh(new T.CapsuleGeometry(0.21, 1.02, 6, 16), m), head = new T.Mesh(new T.SphereGeometry(0.13, 16, 12), m);
    body.position.y = 0.78;
    head.position.y = 1.67;
    g.add(body, head);
    return g;
}
function uvTexture(T) {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const x = c.getContext('2d');
    for (let i = 0; i < 8; i++)
        for (let j = 0; j < 8; j++) {
            x.fillStyle = (i + j) % 2 ? `hsl(${i * 45} 65% 62%)` : `hsl(${i * 45} 55% 38%)`;
            x.fillRect(i * 64, j * 64, 64, 64);
            x.fillStyle = '#fff';
            x.font = '600 22px sans-serif';
            x.fillText('ABCDEFGH'[i] + (j + 1), i * 64 + 17, j * 64 + 40);
        }
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.wrapS = t.wrapT = T.RepeatWrapping;
    return t;
}
export async function mountViewer(el, file, opts = {}) {
    const stop = new AbortController();
    let dead = false;
    const undo = [];
    const dispose = () => { if (dead)
        return; dead = true; stop.abort(); for (const f of undo.reverse())
        try {
            f();
        }
        catch { /* already gone */ } opts.onEnd?.(); };
    const others = (opts.versions || []).filter((v) => v.id !== file.id && is3d(v.name));
    el.innerHTML = `<div class="v3d${opts.compact ? ' compact' : ''}${opts.inline ? ' inline' : ''}"><div class="v3d-bar" role="toolbar" aria-label="3D view">
      <select data-v3="view" aria-label="Camera angle"><option value="">Angle</option>${Object.keys(VIEWS).map((k) => `<option value="${k}">${k[0].toUpperCase() + k.slice(1)}</option>`).join('')}</select>
      <select data-v3="shade" aria-label="Surface"><option value="full">Textured</option><option value="clay">Clay</option><option value="wire">Wireframe</option><option value="normal">Normals</option><option value="uv">UV checker</option></select>
      <select data-v3="light" aria-label="Lighting">${Object.entries(LIGHTS).map(([k, l]) => `<option value="${k}">${l.name}</option>`).join('')}</select>
      <label class="v3d-sun" title="Move the light around the model">Light <input type="range" data-v3="sun" min="-180" max="180" step="1" value="0" aria-label="Light direction"></label>
      <button type="button" data-v3="scale" aria-pressed="false" title="Show a 1.8 m person and a 1 m grid">Scale</button>
      <button type="button" data-v3="spin" aria-pressed="false" title="Let the model turn slowly by itself">Auto-spin</button>
      ${others.length ? `<select data-v3="compare" aria-label="Compare with another version"><option value="">Compare</option>${others.map((v) => `<option value="${esc(v.id)}">v${v.version || '?'}</option>`).join('')}</select>` : ''}
      ${opts.onNote ? '<button type="button" data-v3="note" aria-pressed="false" title="Click a spot on the model and tell the bot what to change there">Mark a spot</button>' : ''}
      ${opts.onSnapshot ? '<button type="button" data-v3="shots" title="Send pictures from four fixed angles to the chat">4 angles</button>' : ''}
      <span class="v3d-anim" hidden><button type="button" data-v3="play" aria-pressed="true">Pause</button><select data-v3="clip" aria-label="Animation"></select><input type="range" data-v3="time" min="0" max="1" step="0.001" value="0" aria-label="Animation position"></span>
    </div><div class="v3d-stage" tabindex="0" aria-label="3D model ${esc(file.name)}. Drag to turn, scroll to zoom, right-drag to move."><div class="v3d-wait" role="status">Loading model…</div></div>
    <form class="v3d-note" hidden><b></b><textarea rows="2" maxlength="2000" placeholder="What should change here?" aria-label="Note for the bot"></textarea><div><button type="submit" class="btn small primary">Add to message</button><button type="button" class="btn small ghost" data-v3="note-x">Cancel</button></div></form>
    <div class="v3d-stats" aria-live="polite"></div></div>`;
    const find = (s) => el.querySelector(s), stage = find('.v3d-stage'), wait = find('.v3d-wait');
    const fail = (e) => { if (dead)
        return; wait.hidden = false; wait.className = 'v3d-wait err'; wait.textContent = e?.message || 'Couldn’t open this model'; };
    let T, OrbitControls, renderer;
    try {
        ({ T, OrbitControls } = await libs());
        if (dead || !el.isConnected) {
            dispose();
            return dispose;
        }
        renderer = new T.WebGLRenderer({ antialias: true });
    }
    catch (e) {
        fail(/webgl/i.test(e?.message) ? new Error('3D needs WebGL, which this browser has turned off') : e);
        return dispose;
    }
    undo.push(() => { renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.setScissorTest(true);
    stage.prepend(renderer.domElement);
    const { scene, light, env } = await makeScene(renderer);
    undo.push(() => env.dispose());
    const cam = new T.PerspectiveCamera(40, 1, 0.01, 1000), ctl = new OrbitControls(cam, renderer.domElement);
    ctl.enableDamping = true;
    undo.push(() => ctl.dispose());
    const sides = [];
    let helper = null, before = null, action = null, playing = true, marker = null, picked = null, seq = 0, dirty = true;
    const temp = [];
    undo.push(() => { for (const s of sides) {
        for (const [o, m] of s.mats)
            o.material = m;
        free(s.root);
    } temp.forEach((m) => m.dispose()); if (helper)
        free(helper); if (marker)
        free(marker); });
    const uv = uvTexture(T);
    undo.push(() => uv.dispose());
    async function open(f) {
        if ((f.size || 0) > 150 * 1048576 && !confirm(`${f.name} is ${mb(f.size)}. Opening it may be slow. Continue?`))
            throw new Error('Not opened. It is a large file.');
        const buf = await bytes(f, stop.signal, (n) => { wait.textContent = f.size ? `Loading model… ${Math.min(100, Math.round((n / f.size) * 100))}%` : `Loading model… ${mb(n)}`; });
        wait.textContent = 'Preparing model…';
        await new Promise((r) => setTimeout(r));
        const { root, clips, note } = await parse(f, buf, renderer);
        if (dead) {
            free(root);
            throw new Error('closed');
        }
        root.updateMatrixWorld(true);
        const box = new T.Box3().setFromObject(root);
        if (box.isEmpty())
            throw new Error('This file has no visible geometry');
        const mats = new Map();
        root.traverse((o) => { if (o.isMesh)
            mats.set(o, o.material); if (o.isSkinnedMesh)
            o.frustumCulled = false; if (o.isPoints)
            o.material.size = box.getSize(new T.Vector3()).length() / 400; });
        if (note)
            stage.insertAdjacentHTML('beforeend', `<div class="v3d-warn">${esc(note)}</div>`);
        return { f, root, clips, mixer: clips.length ? new T.AnimationMixer(root) : null, box, stats: measure(T, root), mats };
    }
    // A file without its textures: Nimbus finds them and makes a complete copy, which takes this one's place without moving the camera.
    async function complete(s) {
        const lost = !!stage.querySelector('.v3d-warn');
        if (!/\.(fbx|obj|stl)$/i.test(s.f.name) || s.clips.length || (s.stats.textures && !lost))
            return;
        let say = null;
        try {
            for (let i = 0; i < 160; i++) {
                const r = await fetch(`/api/studio/look/${s.f.id}`, { signal: stop.signal });
                if (dead || !sides.includes(s) || !r.ok)
                    return;
                if (r.status === 202) {
                    if (!say) {
                        stage.querySelectorAll('.v3d-warn').forEach((x) => { x.hidden = true; });
                        stage.insertAdjacentHTML('beforeend', '<div class="v3d-warn" role="status">Finding this model’s textures…</div>');
                        say = stage.lastElementChild;
                    }
                    await new Promise((ok) => setTimeout(ok, 1500));
                    continue;
                }
                if (!/gltf/.test(r.headers.get('content-type') || ''))
                    return;
                const { root } = await parse({ id: s.f.id, name: 'look.glb' }, await r.arrayBuffer(), renderer);
                if (dead || !sides.includes(s))
                    return free(root);
                root.updateMatrixWorld(true);
                const box = new T.Box3().setFromObject(root), was = s.box.getSize(new T.Vector3()), now = box.getSize(new T.Vector3());
                if (box.isEmpty())
                    return free(root);
                const fit = new T.Group();
                fit.add(root);
                fit.scale.setScalar(was.length() / now.length());
                fit.position.copy(s.box.getCenter(new T.Vector3())).sub(box.getCenter(new T.Vector3()).multiplyScalar(fit.scale.x));
                fit.updateMatrixWorld(true);
                const got = measure(T, root);
                for (const [o, m] of s.mats)
                    o.material = m;
                scene.remove(s.root);
                free(s.root);
                s.root = fit;
                s.mats = new Map();
                root.traverse((o) => { if (o.isMesh)
                    s.mats.set(o, o.material); });
                scene.add(fit);
                s.stats = { ...s.stats, textures: got.textures, materials: got.materials, largest: got.largest };
                shade(find('[data-v3="shade"]').value);
                drawStats();
                stage.querySelectorAll('.v3d-warn').forEach((x) => { if (x !== say)
                    x.remove(); });
                return;
            }
        }
        catch { /* the plain one stays */ }
        finally {
            say?.remove();
            stage.querySelectorAll('.v3d-warn').forEach((x) => { x.hidden = false; });
        }
    }
    const cell = (k, a, b) => `<span><small>${k}</small>${a}${b !== undefined && b !== a ? ` → ${b}` : ''}</span>`;
    function drawStats() {
        const [a, b] = sides;
        if (!a)
            return;
        const unit = /\.(glb|gltf)$/i.test(a.f.name) ? 'm' : 'units';
        const row = (k, g) => cell(k, g(a), b && g(b));
        find('.v3d-stats').innerHTML = row('Triangles', (s) => num(s.stats.triangles)) + row('Vertices', (s) => num(s.stats.vertices)) + row('Meshes', (s) => num(s.stats.meshes)) + row('Materials', (s) => num(s.stats.materials))
            + row('Textures', (s) => num(s.stats.textures) + (s.stats.largest ? ` (${s.stats.largest}px)` : '')) + (a.stats.bones || b?.stats.bones ? row('Bones', (s) => num(s.stats.bones)) : '')
            + row(`Size (${unit})`, (s) => s.stats.size.map((v) => +v.toPrecision(3)).join(' × ')) + (a.f.size ? row('File', (s) => (s.f.size ? mb(s.f.size) : '?')) : '');
    }
    function shade(mode) {
        temp.splice(0).forEach((m) => m.dispose());
        const make = (old) => {
            const side = [old].flat()[0]?.side ?? T.FrontSide;
            const m = mode === 'wire' ? new T.MeshBasicMaterial({ color: 0x7fd1ff, wireframe: true }) : mode === 'normal' ? new T.MeshNormalMaterial({ side }) : mode === 'uv' ? new T.MeshStandardMaterial({ map: uv, roughness: 1, side }) : new T.MeshStandardMaterial({ color: 0xb8b4ae, roughness: 0.9, side });
            temp.push(m);
            return m;
        };
        for (const s of sides)
            for (const [o, m] of s.mats)
                o.material = mode === 'full' ? m : Array.isArray(m) ? m.map(make) : make(m);
        dirty = true;
    }
    const whole = () => sides.reduce((b, s) => b.union(s.box), new T.Box3());
    function clip(i) {
        for (const s of sides)
            if (s.mixer) {
                s.mixer.stopAllAction();
                const c = s.clips[i];
                if (c) {
                    const a = s.mixer.clipAction(c);
                    a.play();
                    if (s === sides[0])
                        action = a;
                }
            }
    }
    const resize = () => { const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h)
        return; renderer.setSize(w, h, false); dirty = true; };
    function render() {
        const c = renderer.domElement, w = c.clientWidth, h = c.clientHeight, n = sides.length || 1;
        // Two versions share one camera and sit side by side, so they turn together.
        sides.forEach((s, i) => { for (const o of sides)
            o.root.visible = o === s; const x = Math.floor((w / n) * i), cw = Math.floor(w / n); renderer.setViewport(x, 0, cw, h); renderer.setScissor(x, 0, cw, h); cam.aspect = cw / h; cam.updateProjectionMatrix(); renderer.render(scene, cam); });
        for (const s of sides)
            s.root.visible = true;
    }
    // In a chat: it turns slowly until you touch it, rests while scrolled away, and the wheel or a swipe up and down keeps
    // scrolling the chat until you have clicked into the view.
    let seen = true;
    if (opts.inline) {
        ctl.enableZoom = false;
        renderer.domElement.style.touchAction = 'pan-y';
        ctl.autoRotateSpeed = 1.4;
        ctl.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
        find('[data-v3="spin"]').setAttribute('aria-pressed', String(ctl.autoRotate));
        stage.addEventListener('pointerdown', () => { ctl.enableZoom = true; ctl.autoRotate = false; find('[data-v3="spin"]').setAttribute('aria-pressed', 'false'); }, true);
        stage.addEventListener('pointerleave', () => { ctl.enableZoom = false; });
        const eye = new IntersectionObserver((l) => { seen = l[l.length - 1].isIntersecting; if (seen)
            dirty = true; });
        eye.observe(stage);
        undo.push(() => eye.disconnect());
    }
    const clock = new T.Clock();
    let raf = 0;
    const tick = () => {
        if (dead)
            return;
        if (!el.isConnected || !stage.isConnected)
            return dispose();
        raf = requestAnimationFrame(tick);
        const dt = clock.getDelta(), moved = ctl.update(dt);
        if (playing && action) {
            for (const s of sides)
                s.mixer?.update(dt);
            const t = find('[data-v3="time"]');
            if (document.activeElement !== t)
                t.value = String(action.time / (action.getClip().duration || 1));
            dirty = true;
        }
        if (seen && (moved || dirty || ctl.autoRotate)) {
            dirty = false;
            render();
        }
    };
    undo.push(() => cancelAnimationFrame(raf));
    const ro = new ResizeObserver(resize);
    ro.observe(stage);
    undo.push(() => ro.disconnect());
    async function shots(size = 768) {
        const taken = [], base = file.name.replace(/\.[^.]+$/, ''), c = new T.PerspectiveCamera(35, 1, 0.01, 1000), ratio = renderer.getPixelRatio(), hid = [helper, marker].filter((x) => x?.visible);
        hid.forEach((x) => { x.visible = false; });
        renderer.setPixelRatio(1);
        renderer.setSize(size, size, false);
        renderer.setViewport(0, 0, size, size);
        renderer.setScissor(0, 0, size, size);
        if (sides[1])
            sides[1].root.visible = false;
        try {
            for (const k of ['corner', 'front', 'right', 'back']) {
                frame(T, c, sides[0].box, VIEWS[k]);
                renderer.render(scene, c);
                const pic = document.createElement('canvas');
                pic.width = pic.height = size;
                pic.getContext('2d').drawImage(renderer.domElement, 0, 0);
                taken.push({ name: `${base}-${k}.png`, pic });
            }
        }
        finally {
            hid.forEach((x) => { x.visible = true; });
            if (sides[1])
                sides[1].root.visible = true;
            renderer.setPixelRatio(ratio);
            resize();
            render();
        }
        // All drawn in one go and the view put back before the screen updates, so nobody sees it jump.
        return Promise.all(taken.map(async (t) => ({ name: t.name, blob: await toBlob(t.pic) })));
    }
    const press = (k, on) => find(`[data-v3="${k}"]`)?.setAttribute('aria-pressed', String(on));
    const spin = (on) => { ctl.autoRotate = on; press('spin', on); };
    ctl.addEventListener('start', () => { find('[data-v3="view"]').value = ''; }); // dragged: no longer that angle
    let noting = false;
    const noteForm = find('.v3d-note');
    const note = (on) => { noting = on; press('note', on); stage.classList.toggle('noting', on); if (!on) {
        noteForm.hidden = true;
        if (marker)
            marker.visible = false;
        dirty = true;
    } };
    el.addEventListener('change', async (e) => {
        const t = e.target, k = t.dataset?.v3;
        if (!k || !sides[0])
            return;
        // Stop the spin and what is left of a drag first, or the model turns away from the angle you picked.
        if (k === 'view' && VIEWS[t.value]) {
            spin(false);
            before = null;
            if (helper) {
                helper.visible = false;
                press('scale', false);
            }
            ctl.enableDamping = false;
            ctl.update();
            ctl.enableDamping = true;
            cam.aspect = stage.clientWidth / sides.length / stage.clientHeight;
            frame(T, cam, whole(), VIEWS[t.value], ctl.target);
            dirty = true;
        }
        if (k === 'shade')
            shade(t.value);
        if (k === 'light') {
            light(t.value, Number(find('[data-v3="sun"]').value));
            dirty = true;
        }
        if (k === 'clip')
            clip(Number(t.value));
        if (k === 'compare') {
            const mine = ++seq, old = sides[1];
            if (old) {
                sides.length = 1;
                for (const [o, m] of old.mats)
                    o.material = m;
                scene.remove(old.root);
                free(old.root);
            }
            const v = others.find((x) => x.id === t.value);
            if (v) {
                wait.hidden = false;
                try {
                    const s = await open(v);
                    if (mine !== seq) {
                        free(s.root);
                        return;
                    }
                    sides[1] = s;
                    scene.add(s.root);
                    shade(find('[data-v3="shade"]').value);
                    complete(s);
                }
                catch (err) {
                    t.value = '';
                    fail(err);
                    return;
                }
                wait.hidden = true;
            }
            stage.dataset.split = sides[1] ? `v${file.version || '?'}|v${v?.version || '?'}` : '';
            find('.v3d-tags')?.remove();
            if (sides[1])
                stage.insertAdjacentHTML('beforeend', `<div class="v3d-tags"><span>v${file.version || '?'}</span><span>v${v?.version || '?'}</span></div>`);
            cam.aspect = stage.clientWidth / sides.length / stage.clientHeight;
            frame(T, cam, whole(), VIEWS.corner, ctl.target);
            drawStats();
            dirty = true;
        }
    });
    el.addEventListener('input', (e) => { const t = e.target; if (t.dataset?.v3 === 'sun') {
        light(find('[data-v3="light"]').value, Number(t.value));
        dirty = true;
        return;
    } if (t.dataset?.v3 === 'time' && action) {
        const at = Number(t.value) * action.getClip().duration;
        for (const s of sides)
            if (s.mixer)
                s.mixer.setTime(at);
        playing = false;
        press('play', false);
        find('[data-v3="play"]').textContent = 'Play';
        dirty = true;
    } });
    el.addEventListener('click', async (e) => {
        const b = closestHtml(e.target, 'button[data-v3]');
        if (!b || !sides[0])
            return;
        const k = b.dataset.v3;
        if (k === 'spin') {
            spin(!ctl.autoRotate);
            if (ctl.autoRotate)
                find('[data-v3="view"]').value = '';
            dirty = true;
        }
        if (k === 'play') {
            playing = !playing;
            press('play', playing);
            b.textContent = playing ? 'Pause' : 'Play';
            if (action)
                action.paused = false;
        }
        if (k === 'scale') {
            if (!helper) {
                helper = new T.Group();
                const box = whole(), s = box.getSize(new T.Vector3()), span = Math.max(4, Math.ceil(Math.max(s.x, s.z) * 1.5)), p = person(T);
                p.position.set(box.max.x + 0.5, box.min.y, box.getCenter(new T.Vector3()).z);
                const g = new T.GridHelper(span, Math.min(200, span), 0x5b6675, 0x3a414c);
                g.position.y = box.min.y;
                helper.add(p, g);
                helper.visible = false;
                scene.add(helper);
            }
            helper.visible = !helper.visible;
            press('scale', helper.visible);
            // On: step back so the person fits. Off: return to the view you had, or a small model stays a dot in the distance.
            if (helper.visible) {
                find('[data-v3="view"]').value = '';
                before = { at: cam.position.clone(), look: ctl.target.clone(), near: cam.near, far: cam.far };
                frame(T, cam, whole().union(new T.Box3().setFromObject(helper.children[0])), VIEWS.corner, ctl.target);
            }
            else if (before) {
                cam.position.copy(before.at);
                ctl.target.copy(before.look);
                cam.near = before.near;
                cam.far = before.far;
                cam.updateProjectionMatrix();
                cam.lookAt(before.look);
                before = null;
            }
            dirty = true;
        }
        if (k === 'note')
            note(!noting);
        if (k === 'note-x')
            note(false);
        if (k === 'shots') {
            b.disabled = true;
            try {
                opts.onSnapshot?.(await shots());
            }
            catch (err) {
                fail(err);
            }
            b.disabled = false;
        }
    });
    let down = [0, 0];
    renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    renderer.domElement.addEventListener('click', (e) => {
        if (!noting || !sides[0] || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5)
            return;
        const r = renderer.domElement.getBoundingClientRect(), cw = r.width / sides.length, i = Math.min(sides.length - 1, Math.floor((e.clientX - r.left) / cw));
        const ray = new T.Raycaster();
        cam.aspect = cw / r.height;
        cam.updateProjectionMatrix();
        ray.params.Points.threshold = sides[i].box.getSize(new T.Vector3()).length() / 200;
        ray.setFromCamera(new T.Vector2((((e.clientX - r.left) % cw) / cw) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam);
        const hit = ray.intersectObject(sides[i].root, true)[0];
        if (!hit)
            return;
        if (!marker) {
            marker = new T.Mesh(new T.SphereGeometry(1, 16, 12), new T.MeshBasicMaterial({ color: 0xff3b6b, depthTest: false }));
            marker.renderOrder = 9;
            scene.add(marker);
        }
        marker.scale.setScalar(sides[i].box.getSize(new T.Vector3()).length() / 90);
        marker.position.copy(hit.point);
        marker.visible = true;
        dirty = true;
        const orig = [sides[i].mats.get(hit.object) || hit.object.material].flat(), m = orig[hit.face?.materialIndex || 0] || orig[0];
        let node = hit.object;
        while (node && !node.name && node !== sides[i].root)
            node = node.parent;
        picked = { f: sides[i].f, mesh: node?.name || 'unnamed', material: m?.name || 'unnamed', at: hit.point.toArray().map((v) => +v.toFixed(4)) };
        noteForm.hidden = false;
        noteForm.querySelector('b').textContent = `${picked.mesh} · ${picked.material}`;
        noteForm.querySelector('textarea').focus();
    });
    noteForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const ta = noteForm.querySelector('textarea'), said = ta.value.trim();
        if (!said || !picked)
            return ta.focus();
        render();
        const image = await toBlob(renderer.domElement);
        const { f, mesh, material, at } = picked;
        opts.onNote?.({ text: `On ${f.name}${f.version ? ` (v${f.version})` : ''}, mesh “${mesh}”, material “${material}”, at x ${at[0]}, y ${at[1]}, z ${at[2]} (the pink dot in the picture; Y is up): ${said}`, image });
        ta.value = '';
        note(false);
    });
    stage.addEventListener('keydown', (e) => {
        const step = 0.12;
        const turn = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key], zoom = { '+': 0.88, '=': 0.88, '-': 1.14 }[e.key];
        if (!turn && !zoom)
            return;
        e.preventDefault();
        e.stopPropagation();
        const s = new T.Spherical().setFromVector3(cam.position.clone().sub(ctl.target));
        if (turn) {
            s.theta += turn[0];
            s.phi += turn[1];
        }
        if (zoom)
            s.radius *= zoom;
        s.makeSafe();
        cam.position.setFromSpherical(s).add(ctl.target);
        dirty = true;
    });
    try {
        const s = await open(file);
        sides.push(s);
        scene.add(s.root);
        wait.hidden = true;
        resize();
        cam.aspect = stage.clientWidth / Math.max(1, stage.clientHeight);
        frame(T, cam, s.box, VIEWS.corner, ctl.target);
        drawStats();
        if (s.clips.length) {
            find('.v3d-anim').hidden = false;
            find('[data-v3="clip"]').innerHTML = s.clips.map((c, i) => `<option value="${i}">${esc(c.name || `Animation ${i + 1}`)}</option>`).join('');
            clip(0);
        }
        tick();
        // The first person to open a model makes its picture for chats and Files.
        complete(s).then(() => (dead ? [] : shots(512))).then(([p]) => p && saveThumb(file.id, p.blob)).catch(() => { });
    }
    catch (e) {
        if (e?.name !== 'AbortError' && e?.message !== 'closed')
            fail(e);
    }
    return dispose;
}
// ---------- pictures for file cards ----------
const saved = new Set();
async function saveThumb(id, blob) {
    if (saved.has(id))
        return;
    saved.add(id);
    const data = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(blob); });
    await fetch(`/api/studio/thumb/${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ data }) });
}
// Cards show the saved picture, else draw the model once in the background: one at a time, only when scrolled into view.
let queue = Promise.resolve();
async function drawThumb(f) {
    const { T } = await libs(), r = new T.WebGLRenderer({ antialias: true });
    let root, env;
    try {
        r.setSize(512, 512, false);
        r.toneMapping = T.ACESFilmicToneMapping;
        const s = await makeScene(r);
        env = s.env;
        ({ root } = await parse(f, await bytes(f, AbortSignal.timeout(60_000)), r));
        s.scene.add(root);
        root.updateMatrixWorld(true);
        const c = new T.PerspectiveCamera(35, 1, 0.01, 1000);
        frame(T, c, new T.Box3().setFromObject(root), VIEWS.corner);
        r.render(s.scene, c);
        return await toBlob(r.domElement);
    }
    finally {
        free(root);
        env?.dispose();
        if (ktx2) {
            ktx2.dispose();
            ktx2 = null;
        }
        r.dispose();
        r.forceContextLoss();
    }
}
// Render shots, made on the server: slots on the screen ask together, and those still waiting ask again.
const asking = new Map();
let ask = null;
export const shotOf = (id, show, state) => new Promise((first) => { const was = asking.get(id); asking.set(id, { show: () => { was?.show(); show(); }, state: (now) => { was?.state?.(now); state?.(now); }, first: (s) => { was?.first?.(s); first(s); } }); if (ask)
    clearTimeout(ask); ask = setTimeout(askShots, 60); });
async function askShots() {
    ask = null;
    const onScreen = new Set([...document.querySelectorAll('[data-m3d]')].map((x) => x.dataset.m3d));
    for (const [id, a] of asking)
        if (!a.first && !onScreen.has(id))
            asking.delete(id);
    if (!asking.size)
        return;
    const ids = [...asking.keys()].slice(-100), r = document.hidden && ![...asking.values()].some((a) => a.first) ? null : await fetch('/api/studio/shots', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }) }).then((x) => (x.ok ? x.json() : { have: [], waiting: [] })).catch(() => null);
    if (r)
        for (const id of ids) {
            const a = asking.get(id);
            if (!a)
                continue;
            const s = r.have.includes(id) ? 'have' : r.waiting.includes(id) ? 'waiting' : 'none';
            if (s !== 'waiting')
                asking.delete(id);
            if (s === 'have')
                a.show();
            if (s === 'waiting')
                a.state?.(r.now === id);
            a.first?.(s);
            delete a.first;
        }
    if (asking.size && !ask)
        ask = setTimeout(askShots, 2500);
}
const near = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((list) => { for (const it of list)
    if (it.isIntersecting) {
        near.unobserve(it.target);
        fill(it.target);
    } }, { rootMargin: '150px' });
async function fill(el) {
    const f = { id: el.dataset.m3d, name: el.dataset.m3dName, size: Number(el.dataset.m3dSize) || 0 };
    const show = (src) => { const i = new Image(); i.alt = `Preview of ${f.name}`; i.onload = () => el.replaceChildren(i); i.src = src; };
    const first = await shotOf(f.id, () => { if (el.isConnected)
        show(`/api/studio/shot/${f.id}`); }, (now) => { if (el.querySelector('img'))
        return; const t = now ? 'Rendering now' : 'In line to render'; if (el.dataset.wait !== t) {
        el.dataset.wait = t;
        el.innerHTML = `${CUBE}<i class="m3d-wait${now ? ' now' : ''}">${t}</i>`;
    } });
    if (first !== 'none')
        return; // the picture is there, or on its way
    const have = await fetch(`/api/studio/thumb/${f.id}`).catch(() => null);
    if (have?.ok)
        return show(URL.createObjectURL(await have.blob()));
    if (asking.has(f.id) || !is3d(f.name) || f.size > 40 * 1048576 || saved.has(f.id))
        return; // big ones get their picture when someone opens them
    queue = queue.then(async () => { if (!el.isConnected)
        return; try {
        const b = await drawThumb(f);
        show(URL.createObjectURL(b));
        await saveThumb(f.id, b);
    }
    catch { /* keeps the plain icon */ } });
}
const CUBE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.8 20 7.2v9.6l-8 4.4-8-4.4V7.2z"/><path d="M4 7.2l8 4.4 8-4.4M12 11.6v9.6"/></svg>';
export { CUBE };
export const thumbSlot = (f) => `<span class="m3d-thumb" data-m3d="${esc(f.id)}" data-m3d-name="${esc(f.name)}" data-m3d-size="${f.size || 0}">${CUBE}</span>`;
const cards = new Map(), closed = new Set();
const small = () => matchMedia('(max-width: 700px), (pointer: coarse)').matches;
export const chatModel = (f, key) => `<div class="m3d-chat" data-m3d-chat="${esc(key)}" data-id="${esc(f.id)}" data-name="${esc(f.name)}" data-size="${f.size || 0}" data-version="${f.version || ''}"><button type="button" class="m3d-start" data-m3d-start aria-label="Show ${esc(f.name)} in 3D">${thumbSlot(f)}<span class="m3d-go">${CUBE} View in 3D</span></button></div>`;
let chatOpts = {};
const asCard = (c) => ({ id: c.dataset.id, name: c.dataset.name, size: Number(c.dataset.size) || 0, version: Number(c.dataset.version) || undefined });
function rest(key) { const c = cards.get(key); if (!c)
    return; cards.delete(key); c.stop(); if (c.el.isConnected) {
    closed.add(key);
    c.el.outerHTML = chatModel(asCard(c.el), key);
} }
async function start(el) {
    const key = el.dataset.m3dChat;
    if (cards.has(key))
        return;
    const me = { el, stop: () => { }, at: Date.now() };
    cards.set(key, me);
    closed.delete(key);
    for (const [k, c] of cards)
        if (!c.el.isConnected) {
            cards.delete(k);
            c.stop();
        }
    while (cards.size > (small() ? 1 : 3))
        rest([...cards].filter(([k]) => k !== key).sort((a, b) => a[1].at - b[1].at)[0][0]);
    const stop = await mountViewer(el, asCard(el), { inline: true, onNote: chatOpts.onNote, onEnd: () => { if (cards.get(key) === me)
            cards.delete(key); } });
    if (cards.get(key) === me)
        me.stop = stop;
    else
        stop();
}
const chatEye = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((list) => {
    for (const it of list) {
        const el = it.target, key = el.dataset.m3dChat;
        if (!it.isIntersecting || !el.isConnected)
            continue;
        chatEye.unobserve(el);
        if (!closed.has(key) && Number(el.dataset.size) <= (small() ? 15 : 60) * 1048576)
            start(el); // big ones wait for a click
    }
}, { threshold: 0.35 });
export function watchChatModels(opts) {
    chatOpts = opts;
    document.addEventListener('click', (e) => { const b = closestHtml(e.target, '[data-m3d-start]'), c = b && closestHtml(b, '[data-m3d-chat]'); if (c) {
        e.preventDefault();
        start(c);
    } });
    document.addEventListener('pointerdown', (e) => { const c = closestHtml(e.target, '[data-m3d-chat]'), on = c && cards.get(c.dataset.m3dChat); if (on)
        on.at = Date.now(); }, true);
    const scan = (n) => n.querySelectorAll('[data-m3d-chat]:not([data-on])').forEach((x) => {
        // The chat was drawn again: the view you were turning moves over as it is.
        const on = cards.get(x.dataset.m3dChat);
        if (on && on.el !== x && !on.el.isConnected) {
            x.replaceWith(on.el);
            return;
        }
        x.dataset.on = '1';
        chatEye?.observe(x);
    });
    scan(document);
    new MutationObserver((ms) => { for (const m of ms)
        for (const n of m.addedNodes)
            if (n instanceof Element && n.parentNode)
                scan(n.parentNode); }).observe(document.body, { childList: true, subtree: true });
}
// Any slot added anywhere on the page fills itself.
export function watchThumbs() {
    const scan = (n) => n.querySelectorAll('[data-m3d]:not([data-m3d-on])').forEach((x) => { x.dataset.m3dOn = '1'; near?.observe(x); });
    scan(document);
    new MutationObserver((ms) => { for (const m of ms)
        for (const n of m.addedNodes)
            if (n instanceof Element) {
                if (n.parentNode)
                    scan(n.parentNode);
            } }).observe(document.body, { childList: true, subtree: true });
}
