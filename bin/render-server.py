# Render shots for the Assets page: a small photo studio in the Blender engine (Cycles).
# Reads one job per line on stdin: {"id", "file", "out", "root": the library, "width", "height", "samples"}
# and answers one line each: {"id", "ok", "error", "ms", "missing", "tris"}. Opens files, never changes them.
import sys, os, json, time, math, re, traceback
OUT = os.fdopen(os.dup(1), 'w', buffering=1)
os.dup2(2, 1)  # Blender prints a lot: the answers have stdout to themselves
import bpy
from mathutils import Matrix, Vector

ROLES = [('color', r'base_?colou?r|albedo|diffuse|diff|colou?r|col|bc'), ('normal', r'normal(?:_?(?:gl|dx|opengl|directx))?|nrm|nor|nor_gl'), ('rough', r'roughness|rough|rgh'), ('metal', r'metallic|metalness|metal|mtl')]
TAIL = re.compile(r'^(.*?)[ _.\-](?:' + '|'.join(f'(?P<{k}>{r})' for k, r in ROLES) + r')(?:[ _.\-]?\d+k)?$', re.I)
PIC = re.compile(r'\.(png|jpe?g|tga|tiff?|exr|webp|bmp)$', re.I)
key = lambda s: re.sub(r'[^a-z0-9]', '', re.sub(r'\.\d{3}$', '', re.sub(r'^(M|MI|MAT|T|SM|SK)_', '', s)).lower())


PLACES = re.compile(r'tex|map|bake|image|material|\.fbm$', re.I); seen_dirs, seen_blends = {}, {}
def near(file, root):  # the model's folder and three above it, never outside the library
    d = os.path.dirname(os.path.realpath(file)); root = os.path.realpath(root) if root else d; out = []
    while len(out) < 4 and (d == root or d.startswith(root + os.sep)):
        out.append(d); d = os.path.dirname(d)
    return out


def listing(d):
    if d not in seen_dirs:
        pics, sets, subs, blends = {}, {}, [], []
        try: items = sorted(os.scandir(d), key=lambda e: e.name)[:6000]
        except OSError: items = []
        for e in items:
            if e.name.startswith('.'): continue
            if e.is_dir(): subs += [e.path] if PLACES.search(e.name) else []; continue
            if e.name.lower().endswith('.blend') and e.stat().st_size < 350e6: blends.append((-e.stat().st_mtime, e.path))
            if not PIC.search(e.name): continue
            pics[e.name.lower()] = e.path; m = TAIL.match(PIC.sub('', e.name))
            if m: sets.setdefault(key(re.sub(r'^c__', '', m.group(1))), {}).setdefault(next(k for k, _ in ROLES if m.group(k)), e.path)
        seen_dirs[d] = pics, sets, subs, [b for _, b in sorted(blends)[:6]]
    return seen_dirs[d]


def pictures(dirs):
    pics, sets = {}, {}
    for d in dirs:
        for x in [d] + listing(d)[2]:
            for k, v in listing(x)[0].items(): pics.setdefault(k, v)
            for k, v in listing(x)[1].items(): sets.setdefault(k, v)
    return pics, sets


def borrow(name, dirs, file):  # the real material, from the .blend this model was exported from
    for d in dirs:
        for b in listing(d)[3]:
            if b not in seen_blends:
                try:
                    with bpy.data.libraries.load(b) as (src, _): seen_blends[b] = {key(n): n for n in src.materials}
                except Exception: seen_blends[b] = {}
            n = seen_blends[b].get(key(name))
            if n and b != file:
                with bpy.data.libraries.load(b, link=False) as (_, dst): dst.materials = [n]
                if dst.materials[0]: return dst.materials[0]


def load(file):
    ext = file.lower().rsplit('.', 1)[-1]
    if ext == 'blend': bpy.ops.wm.open_mainfile(filepath=file, load_ui=False, use_scripts=False); return
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if ext == 'fbx':
        try: bpy.ops.wm.fbx_import(filepath=file, use_anim=False)
        except Exception: bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.preferences.addon_enable(module='io_scene_fbx'); bpy.ops.import_scene.fbx(filepath=file, use_anim=False)
    elif ext in ('glb', 'gltf'): bpy.ops.preferences.addon_enable(module='io_scene_gltf2'); bpy.ops.import_scene.gltf(filepath=file)
    elif ext == 'obj': bpy.ops.wm.obj_import(filepath=file)
    elif ext == 'stl': bpy.ops.wm.stl_import(filepath=file)
    elif ext == 'ply': bpy.ops.wm.ply_import(filepath=file)
    elif ext in ('usd', 'usda', 'usdc', 'usdz'): bpy.ops.wm.usd_import(filepath=file)
    elif ext == 'abc': bpy.ops.wm.alembic_import(filepath=file, as_background_job=False)
    else: raise ValueError('Not a model this can open')


SOLID = {'MESH', 'CURVE', 'SURFACE', 'META', 'FONT', 'CURVES'}
def subjects(scene):
    seen = [o for o in scene.objects if o.type in SOLID and not o.hide_render and o.visible_get()] or [o for o in scene.objects if o.type in SOLID]
    seen = [o for o in seen if not re.match(r'(UCX|UBX|USP|UCP)_|WGT-', o.name) and o.display_type not in ('WIRE', 'BOUNDS')] or seen
    lod = lambda o: (re.search(r'_?LOD(\d+)', o.name, re.I) or [0, '0'])[1]
    return [o for o in seen if int(lod(o)) == 0] or seen


def bounds(objs):
    deps, pts = bpy.context.evaluated_depsgraph_get(), []
    for i in deps.object_instances:
        o = i.object.original; src = i.parent.original if i.is_instance and i.parent else o
        if o in objs or src in objs:
            if i.object.type in SOLID: pts += [i.matrix_world @ Vector(c) for c in i.object.bound_box]
    pts = [p for p in pts if all(math.isfinite(v) and abs(v) < 1e7 for v in p)]
    if not pts: raise ValueError('Nothing to show: the file has no visible shapes')
    return pts


on_disk = lambda i: bool(i.packed_file) or i.source not in ('FILE', 'TILED') or i.source == 'TILED' or os.path.exists(bpy.path.abspath(i.filepath, library=i.library))
def bare(m):  # only the exporter's default: no picture, no color, no nodes
    if not m or not m.node_tree: return True
    b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if any(n.type not in ('BSDF_PRINCIPLED', 'OUTPUT_MATERIAL', 'NORMAL_MAP', 'MAPPING', 'TEX_COORD', 'UVMAP', 'TEX_IMAGE', 'FRAME') or (n.type == 'TEX_IMAGE' and n.image and on_disk(n.image)) for n in m.node_tree.nodes): return False
    c = b.inputs['Base Color'].default_value if b else (.8, .8, .8); return max(c[:3]) - min(c[:3]) < .02 and (.7 < c[0] < .9 or c[0] > .98)


def dress(objs, dirs, file):
    pics, sets = pictures(dirs); base, missing, taken = os.path.basename(file).rsplit('.', 1)[0], 0, {}
    def find_lost():
        for img in bpy.data.images:
            if not on_disk(img):
                at = pics.get(re.split(r'[\\/]', img.filepath)[-1].lower())
                if at: img.filepath = at; img.reload()
    find_lost()
    for o in objs:
        if o.type != 'MESH': continue
        uv = len(o.data.uv_layers) > 0; slots = list(o.data.materials) or [None]
        for i, m in enumerate(slots):
            if m and not bare(m): continue
            name = m.name if m else ''; k = (name, o.name if uv else '')
            if k not in taken:
                s = uv and (sets.get(key(name) + key(o.name)) or (name and sets.get(key(name))) or (len(slots) == 1 and (sets.get(key(o.name)) or sets.get(key(base)))))
                x = None
                if s: x = bpy.data.materials.new(name or base); wire(x, s)
                elif name and not file.lower().endswith('.blend'): x = borrow(name, dirs, file)
                if not x: x = bpy.data.materials.new('Plain'); wire(x, {}); soft(x)
                taken[k] = x
            if len(o.data.materials) > i: o.data.materials[i] = taken[k]
            else: o.data.materials.append(taken[k])
    find_lost()
    for t in [m.node_tree for m in bpy.data.materials if m.node_tree] + list(bpy.data.node_groups):
        for n in [n for n in t.nodes if n.type == 'TEX_IMAGE' and n.image and not on_disk(n.image)]:  # a lost picture is bright pink in Blender: show a plain color instead
            missing += 1
            for l in [l for s in n.outputs for l in s.links]:
                if l.to_socket.type == 'RGBA': l.to_socket.default_value = (.42, .42, .43, 1)
                t.links.remove(l)
    return missing


def soft(m):
    b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if b: b.inputs['Base Color'].default_value = (.36, .36, .37, 1); b.inputs['Roughness'].default_value = .55


def wire(m, s):
    m.use_nodes = True; t = m.node_tree; t.nodes.clear(); out = t.nodes.new('ShaderNodeOutputMaterial'); b = t.nodes.new('ShaderNodeBsdfPrincipled'); t.links.new(b.outputs[0], out.inputs[0]); b.inputs['Roughness'].default_value = .55
    for role, at in s.items():
        n = t.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(at, check_existing=True)
        if role != 'color': n.image.colorspace_settings.name = 'Non-Color'
        if role == 'normal': k = t.nodes.new('ShaderNodeNormalMap'); t.links.new(n.outputs[0], k.inputs['Color']); t.links.new(k.outputs[0], b.inputs['Normal'])
        else: t.links.new(n.outputs[0], b.inputs[{'color': 'Base Color', 'rough': 'Roughness', 'metal': 'Metallic'}[role]])


def studio(scene, objs, pts, wide, high, samples):
    keep = set(objs)
    for o in scene.objects:
        if o not in keep: o.hide_render = True
    lo = Vector(min(p[i] for p in pts) for i in range(3)); hi = Vector(max(p[i] for p in pts) for i in range(3)); mid = (lo + hi) / 2; r = max((hi - lo).length / 2, 1e-4); col = scene.collection
    # Camera: a three-quarter view from slightly above, as close as the shape allows.
    cam = bpy.data.cameras.new('nimbus'); co = bpy.data.objects.new('nimbus_cam', cam); col.objects.link(co); cam.lens = 70; cam.sensor_width = 36
    d = hi - lo; turn = math.radians(-58 if d.x >= d.y * .6 else -32); up = math.radians(24 if d.z > .25 * max(d.x, d.y) else 38)
    look = Vector((math.cos(turn) * math.cos(up), math.sin(turn) * math.cos(up), math.sin(up))); q = (-look).to_track_quat('-Z', 'Y'); co.rotation_euler = q.to_euler()
    cam.sensor_fit = 'HORIZONTAL'; tan = cam.sensor_width / 2 / cam.lens * .84; right, top = q @ Vector((1, 0, 0)), q @ Vector((0, 1, 0)); aim = mid.copy(); dist = 0
    for _ in range(12):
        dist = max((abs((p - aim).dot(a)) / (tan * f) + (p - aim).dot(look)) for p in pts for a, f in ((right, 1), (top, high / wide))); eye = aim + look * dist
        at = lambda a: [(p - eye).dot(a) / max(1e-9, -(p - eye).dot(look)) for p in pts]; x, y = at(right), at(top); aim += (right * (max(x) + min(x)) + top * (max(y) + min(y))) / 2 * dist
    co.location = aim + look * dist; cam.clip_start = dist / 1000; cam.clip_end = dist * 100 + r * 100; scene.camera = co; cam.dof.use_dof = False
    # Light: big soft key, weaker fill, bright edge from behind. Size and power follow the model, so all look alike.
    front = math.atan2(look.y, look.x)
    for name, a, e, dst, broad, power in (('key', 50, 48, 4, 3.2, 300), ('fill', -60, 22, 4.5, 4.5, 70), ('rim', 172, 42, 4, 2.4, 330)):
        l = bpy.data.lights.new(name, 'AREA'); l.shape = 'DISK'; l.size = broad * r; l.energy = power * r * r; o = bpy.data.objects.new(name, l); col.objects.link(o); a = front + math.radians(a); e = math.radians(e)
        v = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e))); o.location = mid + v * dst * r; o.rotation_euler = (-v).to_track_quat('-Z', 'Y').to_euler()
        if hasattr(o, 'visible_camera'): o.visible_camera = False
    # Backdrop: a floor that bends up into a wall, turned to the camera.
    prof = [(-9, 0), (5, 0)] + [(5 + 4 * math.sin(t), 4 - 4 * math.cos(t)) for t in [math.pi / 2 * i / 24 for i in range(1, 25)]] + [(9, 40)]; me = bpy.data.meshes.new('backdrop')
    me.from_pydata([(x * r, w * r, z * r) for x, z in prof for w in (-60, 60)], [], [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(len(prof) - 1)]); me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    fl = bpy.data.objects.new('backdrop', me); col.objects.link(fl); fl.location = (mid.x, mid.y, lo.z - r * .001); fl.rotation_euler = (0, 0, front + math.pi)
    bm = bpy.data.materials.new('backdrop'); bm.use_nodes = True; b = bm.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (.05, .053, .06, 1); b.inputs['Roughness'].default_value = .75; me.materials.append(bm)
    w = bpy.data.worlds.new('nimbus'); w.use_nodes = True; g = w.node_tree.nodes['Background']; g.inputs[0].default_value = (.8, .87, 1, 1); g.inputs[1].default_value = .35; scene.world = w
    s = scene.render; s.engine = 'CYCLES'; c = scene.cycles; c.device = 'CPU'; c.samples = samples; c.use_adaptive_sampling = True; c.adaptive_threshold = .04; c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'
    c.max_bounces = 6; c.diffuse_bounces = 3; c.glossy_bounces = 3; c.transmission_bounces = 6; c.volume_bounces = 0; c.sample_clamp_indirect = 8; c.caustics_reflective = c.caustics_refractive = False; c.texture_limit_render = '2048'
    s.use_simplify = True; s.simplify_subdivision_render = 1; s.resolution_x = wide; s.resolution_y = high; s.resolution_percentage = 100; s.use_border = False; s.film_transparent = False; s.use_compositing = False; s.use_sequencer = False; s.use_motion_blur = False; s.use_freestyle = False
    s.image_settings.file_format = 'WEBP'; s.image_settings.quality = 88; s.image_settings.color_mode = 'RGB'; s.threads_mode = 'FIXED'; s.threads = int(os.environ.get('NIMBUS_RENDER_THREADS') or max(1, (os.cpu_count() or 2) // 2))
    v = scene.view_settings; v.view_transform = 'AgX'; v.look = 'AgX - Medium High Contrast'; v.exposure = 0; v.gamma = 1; v.use_curve_mapping = False


# Unreal reads the numbers in a file as centimeters and skips the scale kept beside them. Blender writes meters with a scale
# of 100, so those arrived 100 times too small. True: the numbers in this file are centimeters already.
def in_cm(ext, objs, size):
    if ext == 'glb': return True  # always meters, and read that way
    if ext in ('obj', 'stl'): return max(size) >= 10  # no unit in the file: nobody makes props of 10 meters
    return all(abs(v - .01) < .0002 for o in objs for v in o.matrix_world.to_scale())


def remade_fbx(scene, out):  # with its collision shapes, in centimeters
    v = bpy.context.view_layer; meshes = [o for o in scene.objects if o.type == 'MESH']
    for o in scene.objects: o.hide_set(False); o.hide_viewport = False; o.select_set(o in meshes)
    v.objects.active = meshes[0]; bpy.ops.object.make_single_user(object=True, obdata=True); bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in meshes: o.data.transform(Matrix.Scale(100, 4))
    scene.unit_settings.scale_length = .01; bpy.ops.preferences.addon_enable(module='io_scene_fbx')
    bpy.ops.export_scene.fbx(filepath=out, use_selection=True, global_scale=1, apply_unit_scale=True, apply_scale_options='FBX_SCALE_NONE', bake_space_transform=True, object_types={'MESH'}, use_custom_props=False, bake_anim=False)


# For another 3D program: the file as it is when it is complete by itself, else one tidy GLB with its textures and materials.
def prepare(job):
    file = job['file']; ext = file.lower().rsplit('.', 1)[-1]; load(file); scene = bpy.context.scene; objs = subjects(scene); dirs = near(file, job.get('root'))
    if not objs: raise ValueError('Nothing to send: the file has no visible shapes')
    special = any(o.type == 'ARMATURE' or re.search(r'^(UCX|UBX|USP|UCP)_|_LOD\d', o.name) for o in scene.objects)
    mats = [m for o in objs if o.type == 'MESH' for m in (list(o.data.materials) or [None])]; pics = pictures(dirs)[0]; files = []
    pts = bounds(set(objs)); size = [max(p[i] for p in pts) - min(p[i] for p in pts) for i in range(3)]; right = in_cm(ext, objs, size); rig = any(o.type == 'ARMATURE' for o in scene.objects)
    if ext in ('obj', 'stl') and right: size = [v / 100 for v in size]
    remake = special and not right and not rig and ext == 'fbx' and all(o.type == 'MESH' for o in scene.objects)
    if ext in ('fbx', 'glb', 'obj', 'stl') and (special or (right and len(objs) == 1 and not any(bare(m) for m in mats))):
        for i in bpy.data.images:
            at = i.source == 'FILE' and not i.packed_file and (bpy.path.abspath(i.filepath) if on_disk(i) else pics.get(re.split(r'[\\/]', i.filepath)[-1].lower()))
            if at and os.path.isfile(at) and at not in files: files.append(os.path.realpath(at))
        if remake: remade_fbx(scene, job['out']); return {'keep': False, 'ext': '.fbx', 'files': files[:60], 'size': size}
        return {'keep': True, 'files': files[:60], 'size': size}
    missing = dress(objs, dirs, file); plain = any(n.type.startswith('TEX_') and n.type not in ('TEX_IMAGE', 'TEX_COORD') for o in objs for s in o.material_slots if s.material and s.material.node_tree for n in s.material.node_tree.nodes)
    for o in scene.objects: o.select_set(False)
    for o in objs: o.hide_set(False); o.hide_viewport = False; o.select_set(True)
    if not special:
        v = bpy.context.view_layer; v.objects.active = next((o for o in objs if o.type == 'MESH'), objs[0]); bpy.ops.object.make_single_user(object=True, obdata=True); bpy.ops.object.convert(target='MESH')
        if len(bpy.context.selected_objects) > 1: bpy.ops.object.join()
        o = v.objects.active; o.parent = None if not o.parent else o.parent; bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        c = [Vector(p) for p in o.bound_box]; lo = Vector(min(p[i] for p in c) for i in range(3)); hi = Vector(max(p[i] for p in c) for i in range(3)); mid = (lo + hi) / 2
        if mid.length > 2 * max((hi - lo).length, 1e-6): o.location = -Vector((mid.x, mid.y, lo.z)); bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)  # far from its pivot: put that under it
        o.name = o.data.name = job.get('name') or 'Model'
    bpy.ops.preferences.addon_enable(module='io_scene_gltf2'); bpy.ops.export_scene.gltf(filepath=job['out'], export_format='GLB', use_selection=True)
    if not os.path.exists(job['out']): raise RuntimeError('No file came out')
    return {'keep': False, 'missing': missing, 'procedural': plain, 'size': size}


# For the live 3D view: the model as the picture shows it, with its textures inside, small enough for a browser.
def look(job):
    file = job['file']; load(file); scene = bpy.context.scene; objs = subjects(scene)
    if not objs: raise ValueError('Nothing to show: the file has no visible shapes')
    missing = dress(objs, near(file, job.get('root')), file)
    pics = {n.image for o in objs for s in o.material_slots if s.material and s.material.node_tree for n in s.material.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and on_disk(n.image)}
    if not pics: return {'none': True, 'missing': missing}
    most = 2048 if len(pics) <= 8 else 1024
    for i in pics:
        w, h = i.size
        if max(w, h) > most: i.scale(max(1, round(w * most / max(w, h))), max(1, round(h * most / max(w, h))))
    for o in scene.objects: o.select_set(False)
    for o in objs: o.hide_set(False); o.hide_viewport = False; o.select_set(True)
    bpy.context.view_layer.objects.active = next((o for o in objs if o.type == 'MESH'), objs[0]); bpy.ops.object.make_single_user(object=True, obdata=True); bpy.ops.object.convert(target='MESH')
    bpy.ops.preferences.addon_enable(module='io_scene_gltf2'); bpy.ops.export_scene.gltf(filepath=job['out'], export_format='GLB', use_selection=True, export_animations=False, export_image_format='WEBP', export_image_quality=88)
    if not os.path.exists(job['out']): raise RuntimeError('No file came out')
    return {'missing': missing}


# Small JPEG copies of pictures, whatever their format.
def shrink(job):
    if bpy.data.filepath or 'nimbus_shrink' not in bpy.data.scenes: bpy.ops.wm.read_factory_settings(use_empty=True); bpy.context.scene.name = 'nimbus_shrink'
    sc = bpy.context.scene; f = sc.render.image_settings; f.file_format = 'JPEG'; f.quality = 80; f.color_mode = 'RGB'; sc.view_settings.view_transform = 'Standard'; made = 0
    for x in job['files']:
        i = None
        try:
            i = bpy.data.images.load(x['file']); w, h = i.size; k = 448 / max(w, h, 1)
            if not w or not h: continue
            if k < 1: i.scale(max(1, round(w * k)), max(1, round(h * k)))
            i.save_render(x['out'], scene=sc); made += 1
        except Exception: traceback.print_exc()
        finally:
            if i: bpy.data.images.remove(i)
    return {'made': made}


def shoot(job):
    file = job['file']; load(file); scene = bpy.context.scene; objs = subjects(scene)
    if not objs: raise ValueError('Nothing to show: the file has no visible shapes')
    missing = dress(objs, near(file, job.get('root')), file); pts = bounds(set(objs))
    studio(scene, objs, pts, job.get('width', 800), job.get('height', 600), job.get('samples', 24)); scene.render.filepath = job['out']; bpy.ops.render.render(write_still=True)
    if not os.path.exists(job['out']): raise RuntimeError('No picture came out')
    return {'missing': missing}


import warnings; warnings.simplefilter('ignore')
print(json.dumps({'ready': bpy.app.version_string}), file=OUT)
for line in sys.stdin:
    job = json.loads(line); t = time.time()
    try: a = {'ok': True, **{'prepare': prepare, 'shrink': shrink, 'look': look}.get(job.get('op'), shoot)(job)}
    except Exception as e: traceback.print_exc(); a = {'ok': False, 'error': str(e).strip().splitlines()[-1][:300] if str(e).strip() else type(e).__name__}
    print(json.dumps({'id': job['id'], 'ms': round((time.time() - t) * 1000), **a}), file=OUT)
