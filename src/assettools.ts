// The asset tools bots get inside every 3D app (nimbus_save_asset, nimbus_find_assets, nimbus_use_asset), and the scripts
// that run in Blender for them. Nimbus writes these scripts itself, so they don't ask; a bot only fills in names.
// Files pass through %APPDATA%\Nimbus\assets on the PC (out: to Nimbus, in: from it), which the Windows app allows without asking.
import { isCraft } from './craftapps.js';
export const KINDS = ['model', 'blend', 'material', 'texture', 'image', 'video', 'audio', 'light', 'other'];
export const PC_FOLDER = '%APPDATA%\\Nimbus\\assets';
// The maps of a texture set, as they are named in files and as the library labels them.
export const MAP_LABELS: { [name: string]: string } = { BaseColor: 'Color', Normal: 'Normal', Roughness: 'Roughness', Metallic: 'Metallic', AO: 'Ambient occlusion', Height: 'Height', Opacity: 'Opacity', Emissive: 'Emission', ORM: 'Packed', Gloss: 'Gloss', Specular: 'Specular' }, MAP_NAMES = Object.keys(MAP_LABELS);
const text = (description: string) => ({ type: 'string', description });
const FIND = { name: 'nimbus_find_assets', description: 'Search the user’s saved assets (3D models, Blender files, materials, textures, images, videos, audio) from every bot and project. Look here before you make something from scratch.',
  inputSchema: { type: 'object', properties: { query: text('Words from the name, tags or prompt. Leave out for the newest.'), kind: { type: 'string', enum: KINDS } } }, annotations: { readOnlyHint: true } };
const ABOUT = { tags: text('A few words to find it by, separated by commas: what it is, its style, its material.'), description: text('What it is, in one sentence.'), asset_id: { type: 'number', description: 'Save a new version of this asset of yours instead of a new one.' } };
export function assetTools(app: string, name: string, home = '') {
  const blender = app === 'blender';
  const save = blender ? { name: 'nimbus_save_asset', description: 'Save a FINISHED model, material or texture from the open Blender scene to the user’s Assets page, where they can view it and other bots and projects can reuse it. Call it once for each thing that is done; don’t save tests or half-done work. Models are saved as GLB and .blend, materials as a .blend with a preview, a texture as an image, or as a set with its maps.' + (home ? ` The files go to ${home} on the PC, in their own folder and with the right names; you don’t export them yourself.` : ''),
    inputSchema: { type: 'object', required: ['kind', 'name'], properties: { kind: { type: 'string', enum: ['model', 'material', 'texture'], description: 'material: the shader. texture: images only, with maps for a set.' }, name: text('A clear name for the thing itself, such as “Oak barrel”. Nimbus turns it into SM_OakBarrel, M_… or T_….'), objects: { type: 'array', items: { type: 'string' }, description: 'For a model: the names of its objects in the scene. Their children come along.' }, source_name: text('For a material or a single texture: its name in Blender, if it differs from name.'), maps: { type: 'object', description: 'For a texture set: the name in Blender of the image for each map, such as {"BaseColor": "oak col", "Normal": "oak nrm"}. Saved together as T_OakWood_BaseColor, T_OakWood_Normal…', additionalProperties: false, properties: Object.fromEntries(MAP_NAMES.map((m) => [m, { type: 'string' }])) }, ...ABOUT } } }
    : { name: 'nimbus_save_asset', description: `Save a FINISHED file made with ${name} (a model, material, texture, image, video or sound) to the user’s Assets page, where other bots and projects can reuse it. Export it to a file on the PC first. Don’t save tests or half-done work.`,
      inputSchema: { type: 'object', required: ['file', 'kind', 'name'], properties: { file: text(`${app === 'unreal' ? 'The asset’s place in the open project, such as /Game/Props/SM_Chair: Nimbus exports it for you. Or the full' : 'Full'} path of the file on the PC. Files in ${isCraft(app) ? 'this app’s own folder' : PC_FOLDER} are read without asking the user.`), kind: { type: 'string', enum: KINDS }, name: text('A clear name, such as “Oak barrel”.'), ...ABOUT } } };
  const use = { name: 'nimbus_use_asset', description: blender ? 'Bring a saved asset into the open Blender scene: a model is added, a material or image is loaded and ready to assign.' : app === 'unreal' ? 'Bring a saved model, texture or texture set into the open Unreal project, under /Game/Nimbus. Gives you its place there. If the Nimbus link isn’t set up in Unreal, it copies the file to the PC instead.' : `Copy a saved asset to the PC, so you can import it into ${name}. Gives you its path there.`,
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'number', description: 'The number from nimbus_find_assets.' }, ...(blender ? {} : { format: text('A file ending, such as .blend, when the asset has more than one file.') }) } } };
  return app === 'wangp' ? [FIND] : [FIND, save, use];
}
// How everything saved from Blender is named, whatever the bot called it (proper() in the script below does it).
const NAMES = 'Name things the way Unreal does, in English, each word with a capital and no spaces: SM_OakBarrel for a model, SK_Knight for a rigged one, M_OakWood for a material, T_OakWood_BaseColor (or _Normal, _Roughness, _Metallic, _Height, _AO, _ORM, _Emissive, _Opacity) for a texture, and _01, _02 for variants.';
export const assetTell = (app: string, home: string) => app === 'wangp' ? '' : [ASSET_TELL, KIND, app === 'blender' ? NAMES : '', app === 'blender' && home ? `The user keeps everything made in Blender in ${home} on this PC. nimbus_save_asset puts finished work there. If a file of your own is really needed, such as a working .blend or a baked texture, save it in ${home}\\Work\\<name of the thing>, never anywhere else. If the tool says it couldn’t save there, tell the user.` : ''].filter(Boolean).join('\n');
const KIND = 'A material and a texture are different things. A texture is an image; the maps of one surface (base color, normal, roughness and so on) are one texture set. A material is the shader that decides how the surface looks, and may use textures. A model can hold both. A Blender file (kind blend) is a working .blend with a whole scene, not a finished model.';
export const ASSET_TELL = 'When a model, material or texture is finished, save it with nimbus_save_asset, so the user sees it on their Assets page and other bots can reuse it. Before you make something from scratch, look for it with nimbus_find_assets.';

// ---------- scripts for Blender ----------
// The arguments travel as JSON inside a string, and the answer comes back as base64: some servers escape what a script prints.
const script = (args: object, body: string) => `import bpy, os, json, base64, re, shutil, time
A = json.loads(${JSON.stringify(JSON.stringify(args).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')))})
ROOT = os.path.join(os.environ.get('APPDATA') or os.path.expanduser('~'), 'Nimbus', 'assets')
def give(**o):
    print('NIMBUS_ASSET=' + base64.b64encode(json.dumps(o).encode()).decode() + ';END')
def object_mode():
    if bpy.context.view_layer.objects.active and bpy.context.view_layer.objects.active.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
${body}`;
export function answer(out: string): any { const m = /NIMBUS_ASSET=([A-Za-z0-9+/=]+);END/.exec(out); if (!m) throw new Error('Blender gave no answer: ' + out.slice(-300)); return JSON.parse(Buffer.from(m[1], 'base64').toString('utf8')); }

// home: the user's folder for finished work on this PC. taken: names Nimbus already has. stem and at: set for a new version.
export const saveScript = (a: { kind: string; name: string; title: string; folder: string; objects?: string[]; home?: string; taken?: string[]; stem?: string; maps?: { [map: string]: string } }) => script(a, `import unicodedata
MAPS = [('BaseColor', 'base ?colou?r|albedo|diffuse|diff|colou?r|col'), ('Normal', 'normal|nrm|nor'), ('Roughness', 'roughness|rough'), ('Metallic', 'metallic|metalness|metal'), ('Height', 'height|displacement|disp'), ('AO', 'ambient ?occlusion|ao'), ('ORM', 'orm|arm'), ('Emissive', 'emissive|emission|emit'), ('Opacity', 'opacity|alpha'), ('Gloss', 'gloss|glossiness'), ('Specular', 'specular|spec')]
def proper(n, pre):
    n = unicodedata.normalize('NFKD', n).encode('ascii', 'ignore').decode()
    n = re.sub('^(S[MK]|MI?|T)_', '', n)
    if pre == 'T_':
        n = re.sub('[.](png|jpe?g|exr|tga|tiff?|webp|bmp|hdr)$', '', n, flags=re.I)
    n = re.sub('([a-z0-9])(?=[A-Z][a-z])', '\\\\1 ', n)
    words, end = [w for w in re.split('[^A-Za-z0-9]+', n) if w], ''
    if pre == 'T_':
        for size in (2, 1):
            tail = ' '.join(words[-size:]).lower()
            hit = next((m for m, pat in MAPS if len(words) > size and re.fullmatch(pat, tail)), '')
            if hit:
                words, end = words[:-size], '_' + hit
                break
    out = ''
    for w in words:
        out += '_' + w.zfill(2) if w.isdigit() and out else '_' + w.upper() if re.fullmatch('lod[0-9]+', w, flags=re.I) and out else w[0].upper() + w[1:]
    return pre + (out[:50].strip('_') or 'Asset') + end
def geometry(o):
    return o.type in ('MESH', 'CURVE', 'SURFACE', 'FONT', 'META')
HOME = os.path.normpath(A['home']) if A.get('home') else ''
PLACE = {'model': 'Models', 'material': 'Materials', 'texture': 'Textures'}[A['kind']]
STEM = A.get('stem') or ''
def settle(pre):
    # The name of the files: one nobody uses yet, here or in Nimbus.
    global STEM
    if STEM:
        return
    base = proper(A['title'], pre)
    if A.get('maps'):
        base = re.sub('_(' + '|'.join(m for m, _ in MAPS) + ')$', '', base)
    STEM = base
    n, own = 1, re.search('_([0-9]{2})$', base)
    if own:
        base, n = base[:-3], int(own.group(1))
    def used(s):
        return s in A['taken'] or any(s + '_' + m.lower() in A['taken'] for m in A.get('maps') or {})
    while used(STEM.lower()) or (HOME and os.path.exists(os.path.join(HOME, PLACE, STEM))):
        n += 1
        STEM = base + '_%02d' % n
renamed = []
def rename(x, n, pool, group):
    # Only while exporting: the scene gets its own names back. Something else in the scene with that name steps aside;
    # two exported things never share one.
    if x.library:
        return x.name
    base, k = n, 1
    while pool.get(n) and pool.get(n) != x:
        other = pool.get(n)
        if other not in group and not other.library:
            renamed.append((other, other.name))
            other.name = 'nimbus_aside_%d' % len(renamed)
            break
        k += 1
        n = base + '_%02d' % k
    if x.name != n:
        renamed.append((x, x.name))
        x.name = n
    return n
def textures(mats):
    for m in mats:
        for t in (m.node_tree.nodes if m.node_tree else []):
            if t.type == 'TEX_IMAGE' and t.image:
                yield t.image
packed = []
def tidy(objs, mats):
    if objs:
        shapes = [o for o in objs if geometry(o)]
        tops = [o for o in shapes if o.parent not in objs]
        was = {}
        for o in sorted(shapes, key=lambda o: o is not tops[0] if tops else 0):
            if re.match('U(CX|BX|SP|CP)_', o.name):
                continue
            own = o.name
            was[own] = rename(o, STEM if tops and o is tops[0] else proper(own, 'SK_' if STEM.startswith('SK_') else 'SM_'), bpy.data.objects, objs)
            if o.type == 'MESH' and o.data.users == 1:
                rename(o.data, was[own], bpy.data.meshes, [s.data for s in shapes])
        for o in shapes:
            c = re.match('(U(?:CX|BX|SP|CP)_)(.+?)((?:_[0-9]+)?)$', o.name)
            if c and c.group(2) in was:
                rename(o, c.group(1) + was[c.group(2)] + (c.group(3) or '_01'), bpy.data.objects, objs)
    for m in mats:
        rename(m, STEM if A['kind'] == 'material' else proper(m.name, 'M_'), bpy.data.materials, mats)
    pics = list(dict.fromkeys(textures(mats)))
    for i in pics:
        rename(i, proper(i.name, 'T_'), bpy.data.images, pics)
        # The .blend carries its textures, so it still works when it is moved.
        if not i.packed_file and not i.library and i.source in ('FILE', 'GENERATED') and i.size[0]:
            try:
                from_disk = i.source == 'FILE' and not i.is_dirty
                i.pack()
                if from_disk:
                    packed.append(i)
            except Exception:
                notes.append('The texture ' + i.name + ' could not be packed into the .blend')
def restore():
    for i in packed:
        try:
            i.unpack(method='REMOVE')
        except Exception:
            pass
    for x, n in reversed(renamed):
        x.name = n
def deliver():
    # Whole files only, and never over a file you may have changed: the old ones go to _Versions first.
    if not HOME:
        return ''
    to = os.path.join(HOME, PLACE, STEM)
    try:
        os.makedirs(to, exist_ok=True)
        old = os.path.join(HOME, '_Versions', STEM, time.strftime('%Y-%m-%d_%H%M%S'))
        for f in files:
            end = os.path.join(to, os.path.basename(f))
            shutil.copyfile(f, end + '.part')
            if os.path.exists(end):
                os.makedirs(old, exist_ok=True)
                os.replace(end, os.path.join(old, os.path.basename(f)))
            os.replace(end + '.part', end)
        return to
    except OSError as e:
        notes.append('IT IS NOT IN ' + HOME + ' (' + str(e.strerror or e) + '). Nimbus only has its own copy. Tell the user.')
        return ''
out_root = os.path.join(ROOT, 'out')
D = os.path.join(out_root, A['folder'])
os.makedirs(D, exist_ok=True)
for old in os.listdir(out_root):
    p = os.path.join(out_root, old)
    if len(old) == 24 and os.path.isdir(p) and time.time() - os.path.getmtime(p) > 86400:
        shutil.rmtree(p, ignore_errors=True)
files, notes = [], []
def path(ext):
    p = os.path.join(D, STEM + ext)
    files.append(p)
    return p
def glb(objs):
    vl = bpy.context.view_layer
    object_mode()
    was, active = [o for o in vl.objects if o.select_get()], vl.objects.active
    hidden = [o for o in objs if o.name in vl.objects and o.hide_get()]
    try:
        for o in vl.objects:
            o.select_set(False)
        for o in hidden:
            o.hide_set(False)
        for o in objs:
            if o.name in vl.objects:
                o.select_set(True)
        got = [o for o in objs if o.name in vl.objects and o.select_get()]
        if not got:
            raise Exception('Those objects are not visible in this scene, so they cannot be exported')
        vl.objects.active = got[0]
        keys = any(getattr(o.data, 'shape_keys', None) for o in got)
        bpy.ops.export_scene.gltf(filepath=path('.glb'), export_format='GLB', use_selection=True, export_apply=not keys)
    finally:
        for o in hidden:
            o.hide_set(True)
        for o in vl.objects:
            o.select_set(o in was)
        vl.objects.active = active
def blend(ids):
    bpy.data.libraries.write(path('.blend'), set(ids), path_remap='ABSOLUTE', fake_user=True, compress=True)
def procedural(m):
    tree = m.node_tree
    if not tree:
        return False
    for n in tree.nodes:
        if n.type.startswith('TEX_') and n.type not in ('TEX_IMAGE', 'TEX_COORD') or n.type == 'VALTORGB':
            return any(s.is_linked for s in n.outputs)
    return False
if A['kind'] == 'model':
    objs = []
    for n in A['objects']:
        o = bpy.data.objects.get(n)
        if not o:
            raise Exception('There is no object called ' + n + '. The scene has: ' + ', '.join(x.name for x in bpy.context.scene.objects)[:400])
        for x in [o] + list(o.children_recursive):
            if x not in objs:
                objs.append(x)
    if not any(o.type in ('MESH', 'CURVE', 'SURFACE', 'FONT', 'META') for o in objs):
        raise Exception('None of those objects has any geometry')
    settle('SK_' if any(o.type == 'ARMATURE' or any(m.type == 'ARMATURE' for m in o.modifiers) for o in objs) else 'SM_')
    try:
        tidy(objs, list({s.material: 1 for o in objs for s in o.material_slots if s.material}))
        glb(objs)
        blend(objs)
    finally:
        restore()
    if any(s.material and procedural(s.material) for o in objs for s in o.material_slots):
        notes.append('It has procedural materials. They stay in the .blend, but not in the GLB: bake them to textures for other apps.')
elif A['kind'] == 'material':
    m = bpy.data.materials.get(A['name'])
    if not m:
        raise Exception('There is no material called ' + A['name'] + '. The file has: ' + ', '.join(x.name for x in bpy.data.materials)[:400])
    settle('M_')
    import bmesh
    me, b = bpy.data.meshes.new('nimbus_preview'), bmesh.new()
    b.loops.layers.uv.new('UVMap')
    bmesh.ops.create_uvsphere(b, u_segments=64, v_segments=32, radius=0.5, calc_uvs=True)
    for f in b.faces:
        f.smooth = True
    b.to_mesh(me)
    b.free()
    me.materials.append(m)
    o = bpy.data.objects.new('nimbus_preview', me)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.update()
    try:
        tidy([], [m])
        glb([o])
        blend([m])
    finally:
        bpy.data.objects.remove(o)
        bpy.data.meshes.remove(me)
        restore()
    if procedural(m):
        notes.append('It is procedural, so the preview shows only its plain colours, and only Blender can use it fully. Bake it to textures for other apps.')
else:
    want = {k: bpy.data.images.get(n) for k, n in (A.get('maps') or {'': A['name']}).items()}
    for k, n in (A.get('maps') or {'': A['name']}).items():
        i = want[k]
        if not i or i.type not in ('IMAGE', 'UV_TEST'):
            raise Exception('There is no image called ' + n + '. The file has: ' + ', '.join(x.name for x in bpy.data.images if x.type in ('IMAGE', 'UV_TEST'))[:400])
        if i.source == 'TILED':
            raise Exception('UDIM textures are not supported. Save the tiles one by one.')
    settle('T_')
    def picture(i, end):
        disk = bpy.path.abspath(i.filepath_from_user()) if i.filepath else ''
        ext = os.path.splitext(disk)[1].lower()
        if i.packed_file and not i.is_dirty:
            data = i.packed_file.data
            ext = '.png' if data[:4] == b'\\x89PNG' else '.jpg' if data[:2] == b'\\xff\\xd8' else '.exr' if data[:4] == b'\\x76\\x2f\\x31\\x01' else '.webp' if data[8:12] == b'WEBP' else ext or '.png'
            with open(path(end + ext), 'wb') as f:
                f.write(data)
        elif i.source == 'FILE' and not i.is_dirty and os.path.isfile(disk):
            shutil.copyfile(disk, path(end + ext))
        else:
            if not i.has_data and not i.size[0]:
                raise Exception('The image ' + i.name + ' is empty')
            raw, form = i.filepath_raw, i.file_format
            try:
                i.file_format = 'OPEN_EXR' if i.is_float else 'PNG'
                i.save(filepath=path(end + ('.exr' if i.is_float else '.png')), save_copy=True)
            finally:
                i.filepath_raw, i.file_format = raw, form
    for k, i in want.items():
        picture(i, '_' + k if k else '')
    sizes = sorted({tuple(i.size) for i in want.values()})
    notes.append(' and '.join('%d × %d' % s for s in sizes) + ' pixels')
give(files=files, notes=notes, stem=STEM, at=deliver())`);

export const listScript = () => script({}, `made = {'MESH', 'CURVE', 'SURFACE', 'FONT', 'META'}
give(objects=[[o.name, o.parent.name if o.parent else '', o.type in made] for o in bpy.context.scene.objects], materials=[m.name for m in bpy.data.materials if m.users and not m.is_grease_pencil],
    images=[i.name for i in bpy.data.images if i.type in ('IMAGE', 'UV_TEST') and i.users and i.size[0] and i.source in ('FILE', 'GENERATED')])`);

export const useScript = (a: { kind: string; name: string; file: string; id: number; maps?: { [map: string]: string } }) => script(a, `p = os.path.expandvars(A['file'])
ext = os.path.splitext(p)[1].lower()
object_mode()
before = set(bpy.data.objects), set(bpy.data.materials)
got = ''
if A.get('maps'):
    # Loose texture files: built into one material.
    m = bpy.data.materials.new(A['name'])
    m.use_nodes = True
    m.use_fake_user = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    def tex(k, y):
        f = A['maps'].get(k)
        if not f:
            return None
        n = nt.nodes.new('ShaderNodeTexImage')
        n.location = (-700, y)
        n.image = bpy.data.images.load(os.path.expandvars(f))
        n.image.pack()
        if k not in ('Color', 'Emission'):
            n.image.colorspace_settings.name = 'Non-Color'
        return n
    def put(k, y, sock):
        n = tex(k, y)
        if n and sock in bsdf.inputs:
            nt.links.new(n.outputs['Color'], bsdf.inputs[sock])
        return n
    put('Color', 500, 'Base Color')
    put('Metallic', 200, 'Metallic')
    put('Roughness', -100, 'Roughness')
    put('Opacity', -400, 'Alpha')
    if put('Emission', -700, 'Emission Color') and 'Emission Strength' in bsdf.inputs:
        bsdf.inputs['Emission Strength'].default_value = 1
    if 'Roughness' not in A['maps'] and 'Gloss' in A['maps']:
        inv = nt.nodes.new('ShaderNodeInvert')
        nt.links.new(tex('Gloss', -100).outputs['Color'], inv.inputs['Color'])
        nt.links.new(inv.outputs['Color'], bsdf.inputs['Roughness'])
    if 'Packed' in A['maps'] and re.search(r'(arm|orm)', os.path.basename(A['maps']['Packed']).lower()):
        sep = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(tex('Packed', 50).outputs['Color'], sep.inputs['Color'])
        for o, i in (('Green', 'Roughness'), ('Blue', 'Metallic')):
            if not bsdf.inputs[i].is_linked:
                nt.links.new(sep.outputs[o], bsdf.inputs[i])
    n = tex('Normal', -1000)
    if n:
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nm.location = (-350, -1000)
        src = n.outputs['Color']
        if re.search(r'(normal|nor)[_-]?(dx|directx)', os.path.basename(A['maps']['Normal']).lower()):
            sep, com, inv = nt.nodes.new('ShaderNodeSeparateColor'), nt.nodes.new('ShaderNodeCombineColor'), nt.nodes.new('ShaderNodeMath')
            inv.operation = 'SUBTRACT'
            inv.inputs[0].default_value = 1
            nt.links.new(src, sep.inputs['Color'])
            nt.links.new(sep.outputs['Red'], com.inputs['Red'])
            nt.links.new(sep.outputs['Green'], inv.inputs[1])
            nt.links.new(inv.outputs[0], com.inputs['Green'])
            nt.links.new(sep.outputs['Blue'], com.inputs['Blue'])
            src = com.outputs['Color']
        nt.links.new(src, nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    n = tex('Height', -1300)
    if n:
        d = nt.nodes.new('ShaderNodeDisplacement')
        d.inputs['Scale'].default_value = 0.02
        nt.links.new(n.outputs['Color'], d.inputs['Height'])
        nt.links.new(d.outputs['Displacement'], out.inputs['Displacement'])
    got = 'Material ready to assign: ' + m.name
elif A['kind'] == 'material' and ext == '.blend':
    with bpy.data.libraries.load(p, link=False) as (src, dst):
        dst.materials = list(src.materials)
    for m in dst.materials:
        m.use_fake_user = True
    got = 'Material ready to assign: ' + ', '.join(m.name for m in dst.materials)
elif ext == '.blend':
    with bpy.data.libraries.load(p, link=False) as (src, dst):
        dst.objects = list(src.objects)
    for o in dst.objects:
        bpy.context.scene.collection.objects.link(o)
elif ext in ('.glb', '.gltf'):
    bpy.ops.import_scene.gltf(filepath=p)
elif ext == '.fbx':
    bpy.ops.import_scene.fbx(filepath=p)
elif ext == '.obj':
    bpy.ops.wm.obj_import(filepath=p)
elif ext == '.stl':
    bpy.ops.wm.stl_import(filepath=p)
elif ext == '.ply':
    bpy.ops.wm.ply_import(filepath=p)
elif ext in ('.png', '.jpg', '.jpeg', '.webp', '.exr', '.hdr', '.tga', '.tif', '.tiff', '.bmp'):
    i = bpy.data.images.load(p)
    i.pack()
    i.use_fake_user = True
    got = 'Image ready to use: ' + i.name
else:
    got = 'Copied to ' + p
objs = [o for o in bpy.data.objects if o not in before[0]]
if A['kind'] == 'material' and objs:
    mats = [m for m in bpy.data.materials if m not in before[1]]
    for m in mats:
        m.use_fake_user = True
    for o in objs:
        bpy.data.objects.remove(o)
    got = 'Material ready to assign: ' + ', '.join(m.name for m in mats)
elif objs:
    got = 'Added to the scene: ' + ', '.join(o.name for o in objs)[:600]
give(text=got)`);
