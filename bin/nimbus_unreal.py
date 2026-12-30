# Nimbus link for Unreal Editor. Nimbus puts it in Documents\UnrealEngine\Python; Unreal loads it when a project opens.
# It looks for jobs in %APPDATA%\Nimbus\assets\unreal\jobs and does only what is in OPS below: say which project is
# open, list its assets, bring in a model or textures under /Game/Nimbus, and export an asset for Nimbus.
# It never deletes or replaces anything in your project, never runs code from a job, and uses no files outside that folder.
# To remove it, delete this file and the line "import nimbus_unreal" in init_unreal.py beside it.
import json, os, re, shutil, time, traceback
import unreal

VERSION = 1
ROOT = os.path.join(os.environ.get('APPDATA') or os.path.expanduser('~'), 'Nimbus', 'assets')
JOBS, OUT = os.path.join(ROOT, 'unreal', 'jobs'), os.path.join(ROOT, 'unreal', 'out')
HOME = '/Game/Nimbus'
lib = unreal.EditorAssetLibrary
clean = lambda n: re.sub(r'_+', '_', re.sub(r'[^A-Za-z0-9_]', '_', str(n))).strip('_')[:60] or 'Asset'


def given(rel):  # a file Nimbus sent, and nothing else
    base = os.path.realpath(os.path.join(ROOT, 'in')); p = os.path.realpath(os.path.join(ROOT, *str(rel).replace('\\', '/').split('/')))
    if not p.startswith(base + os.sep) or not os.path.isfile(p): raise Exception('That file did not come from Nimbus')
    return p


def new_folder(place, name):  # always a new one: nothing you have is replaced
    at, n = '%s/%s/%s' % (HOME, place, name), 1
    while lib.does_directory_exist(at):
        n += 1; at = '%s/%s/%s_%02d' % (HOME, place, name, n)
    lib.make_directory(at); return at


def inside(folder): return [a for a in (lib.load_asset(str(p)) for p in lib.list_assets(folder, recursive=True)) if a]


def show(assets):
    try: lib.sync_browser_to_objects([a.get_path_name() for a in assets])
    except Exception: pass


def playing():
    try: return unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).is_in_play_in_editor()
    except Exception: return False


def with_task(file, folder, name=''):
    t = unreal.AssetImportTask()
    for k, v in (('filename', file), ('destination_path', folder), ('destination_name', name), ('automated', True), ('replace_existing', False), ('save', False)): t.set_editor_property(k, v)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([t])
    return [a for a in t.get_objects() if a] if hasattr(t, 'get_objects') else [a for a in (lib.load_asset(str(p)) for p in t.get_editor_property('imported_object_paths')) if a]


# ---------- the jobs: each yields while Unreal is still working, so the editor stays usable ----------
def hello(j):
    level = ''
    try: level = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world().get_name()
    except Exception: pass
    yield
    return {'version': VERSION, 'project': unreal.Paths.get_base_filename(unreal.Paths.get_project_file_path()), 'engine': unreal.SystemLibrary.get_engine_version().split('-')[0], 'level': level, 'export': hasattr(unreal, 'GLTFExporter')}


def model(j):
    file, name = given(j['file']), re.sub(r'^S[MK]_', '', clean(j['name'])); folder = new_folder('Models', name); got = []
    try:
        m = unreal.InterchangeManager.get_interchange_manager_scripted(); p = unreal.ImportAssetParameters(); p.set_editor_property('is_automated', True)
        if m.scripted_import_asset_async(folder, unreal.InterchangeManager.create_source_data(file), p):
            end = time.time() + 900; yield
            while m.is_interchange_active() and time.time() < end: yield
        got = inside(folder)
    except AttributeError: pass  # an Unreal without Interchange
    if not any(isinstance(a, (unreal.StaticMesh, unreal.SkeletalMesh)) for a in got):
        with_task(file, folder); yield
        got = inside(folder)
    shapes = [a for a in got if isinstance(a, (unreal.StaticMesh, unreal.SkeletalMesh))]
    if not shapes: raise Exception('Unreal could not read a model from this file. Its Output Log says why.')
    if len(shapes) == 1:
        want = '%s/%s%s' % (folder, 'SK_' if isinstance(shapes[0], unreal.SkeletalMesh) else 'SM_', name)
        if shapes[0].get_path_name().split('.')[0] != want and not lib.does_asset_exist(want): lib.rename_asset(shapes[0].get_path_name(), want)
    lib.save_directory(folder, only_if_is_dirty=False, recursive=True); show(shapes)
    return {'folder': folder, 'asset': shapes[0].get_path_name().split('.')[0], 'meshes': len(shapes), 'materials': sum(isinstance(a, unreal.MaterialInterface) for a in got), 'textures': sum(isinstance(a, unreal.Texture) for a in got)}


# Nimbus's name for a map: (sRGB, compression, how it is read, material inputs as (channel, property))
def maps():
    C, S, P = unreal.TextureCompressionSettings, unreal.MaterialSamplerType, unreal.MaterialProperty; mask = lambda *to: (False, C.TC_MASKS, S.SAMPLERTYPE_MASKS, to)
    return {'BaseColor': (True, C.TC_DEFAULT, S.SAMPLERTYPE_COLOR, [('RGB', P.MP_BASE_COLOR)]), 'Emissive': (True, C.TC_DEFAULT, S.SAMPLERTYPE_COLOR, [('RGB', P.MP_EMISSIVE_COLOR)]), 'Normal': (False, C.TC_NORMALMAP, S.SAMPLERTYPE_NORMAL, [('RGB', P.MP_NORMAL)]),
            'Roughness': mask(('R', P.MP_ROUGHNESS)), 'Metallic': mask(('R', P.MP_METALLIC)), 'Specular': mask(('R', P.MP_SPECULAR)), 'AO': mask(('R', P.MP_AMBIENT_OCCLUSION)), 'Opacity': mask(('R', P.MP_OPACITY_MASK)), 'Gloss': mask(('R', P.MP_ROUGHNESS)), 'Height': mask(),
            'ORM': mask(('R', P.MP_AMBIENT_OCCLUSION), ('G', P.MP_ROUGHNESS), ('B', P.MP_METALLIC)), 'RMA': mask(('R', P.MP_ROUGHNESS), ('G', P.MP_METALLIC), ('B', P.MP_AMBIENT_OCCLUSION)), 'MRA': mask(('R', P.MP_METALLIC), ('G', P.MP_ROUGHNESS), ('B', P.MP_AMBIENT_OCCLUSION)), 'Mask': mask()}


def textures(j):
    know, name = maps(), re.sub(r'^(T|MI?)_', '', clean(j['name'])); folder = new_folder('Textures', 'T_' + name); made = {}
    for role, f in j['maps'].items():
        call = 'T_' + name + ('_' + clean(role) if role in know else ''); got = [a for a in with_task(given(f), folder, call) if isinstance(a, unreal.Texture)]; yield
        if not got: raise Exception('Unreal could not read the picture for ' + str(role))
        t = made[role] = got[0]
        if role in know:
            t.set_editor_property('srgb', know[role][0]); t.set_editor_property('compression_settings', know[role][1])
            if role == 'Normal' and j.get('gl') and hasattr(t, 'flip_green_channel'): t.set_editor_property('flip_green_channel', True)
    lib.save_directory(folder, only_if_is_dirty=False, recursive=True); yield
    use = [r for r in made if r in know and know[r][3]]
    if not j.get('material') or not use: show(list(made.values())); return {'folder': folder, 'asset': next(iter(made.values())).get_path_name().split('.')[0], 'textures': len(made), 'materials': 0}
    at, n, edit = '%s/Materials/M_%s' % (HOME, name), 1, unreal.MaterialEditingLibrary
    while lib.does_asset_exist(at): n += 1; at = '%s/Materials/M_%s_%02d' % (HOME, name, n)
    m = unreal.AssetToolsHelpers.get_asset_tools().create_asset(at.split('/')[-1], HOME + '/Materials', unreal.Material, unreal.MaterialFactoryNew()); taken = set()
    for i, role in enumerate(sorted(use, key=lambda r: r in ('ORM', 'RMA', 'MRA', 'Gloss'))):  # a map of its own wins over a packed one
        x = edit.create_material_expression(m, unreal.MaterialExpressionTextureSampleParameter2D, -500, i * 280)
        x.set_editor_property('parameter_name', role); x.set_editor_property('texture', made[role]); x.set_editor_property('sampler_type', know[role][2])
        for channel, to in know[role][3]:
            if to in taken: continue
            taken.add(to)
            if role == 'Gloss':
                turn = edit.create_material_expression(m, unreal.MaterialExpressionOneMinus, -200, i * 280); edit.connect_material_expressions(x, channel, turn, ''); edit.connect_material_property(turn, '', to)
            else: edit.connect_material_property(x, channel, to)
        if role == 'Opacity': m.set_editor_property('blend_mode', unreal.BlendMode.BLEND_MASKED)
    edit.recompile_material(m); yield
    lib.save_loaded_asset(m); show([m])
    return {'folder': folder, 'asset': at, 'textures': len(made), 'materials': 1}


KINDS = {'StaticMesh': 'model', 'SkeletalMesh': 'model', 'Texture2D': 'texture', 'Material': 'material', 'MaterialInstanceConstant': 'material'}
def listing(j):
    words = str(j.get('q') or '').lower().split(); all_ = unreal.AssetRegistryHelpers.get_asset_registry().get_assets_by_path('/Game', recursive=True); yield
    try: chosen = {a.get_path_name().split('.')[0] for a in unreal.EditorUtilityLibrary.get_selected_assets()}
    except Exception: chosen = set()
    out = []
    for a in all_:
        cls = str(a.asset_class_path.asset_name); path = str(a.package_name)
        if cls in KINDS and all(w in path.lower() for w in words): out.append({'path': path, 'type': cls, 'kind': KINDS[cls], 'chosen': path in chosen})
    out.sort(key=lambda x: (not x['chosen'], x['path'].startswith(HOME + '/'), x['path'].lower())); return {'total': len(out), 'items': out[:400]}


def export(j):
    path = str(j['path'])
    if not re.match(r'^/Game/[^.:]+$', path) or '..' in path: raise Exception('That is not an asset in this project')
    a = lib.load_asset(path); yield
    if not a: raise Exception('That asset is not in the open project')
    d = os.path.join(OUT, j['id']); os.makedirs(d, exist_ok=True); picture = isinstance(a, unreal.Texture2D); file = os.path.join(d, 'asset.png' if picture else 'asset.glb')
    if picture:
        for kind, end in (('TextureExporterPNG', '.png'), ('TextureExporterEXR', '.exr'), ('TextureExporterTGA', '.tga')):
            if not hasattr(unreal, kind): continue
            file = os.path.join(d, 'asset' + end); t = unreal.AssetExportTask()
            for k, v in (('object', a), ('filename', file), ('exporter', getattr(unreal, kind)()), ('automated', True), ('prompt', False), ('replace_identical', True)): t.set_editor_property(k, v)
            if unreal.Exporter.run_asset_export_task(t) and os.path.isfile(file) and os.path.getsize(file): break
    else:
        if not isinstance(a, (unreal.StaticMesh, unreal.SkeletalMesh, unreal.MaterialInterface)): raise Exception('Nimbus can take meshes, materials and textures')
        if not hasattr(unreal, 'GLTFExporter'): raise Exception('Turn on the glTF Exporter plugin in Unreal (Edit > Plugins) and restart it')
        o = unreal.GLTFExportOptions()
        if isinstance(a, unreal.MaterialInterface): o.set_editor_property('export_preview_mesh', True)
        unreal.GLTFExporter.export_to_gltf(a, file, o, set())
    yield
    if not os.path.isfile(file) or not os.path.getsize(file): raise Exception('Unreal could not export it. Its Output Log says why.')
    return {'file': 'unreal/out/%s/%s' % (j['id'], os.path.basename(file)), 'kind': 'texture' if picture else 'material' if isinstance(a, unreal.MaterialInterface) else 'model', 'name': path.split('/')[-1]}


OPS = {'hello': hello, 'model': model, 'textures': textures, 'list': listing, 'export': export}


# ---------- looking for jobs ----------
now = {'job': None, 'work': None, 'next': 0.0}
def answer(job, **a):
    d = os.path.join(OUT, job['id']); os.makedirs(d, exist_ok=True); p = os.path.join(d, 'result.json')
    with open(p + '.part', 'w', encoding='utf-8') as f: json.dump(a, f)
    os.replace(p + '.part', p)


def take():
    for d in (JOBS, OUT): os.makedirs(d, exist_ok=True)
    for n in sorted(os.listdir(JOBS)):
        m = re.match(r'^([a-f0-9]{24})\.json$', n); p = os.path.join(JOBS, n)
        if not m: continue
        old = time.time() - os.path.getmtime(p) > 120; mine = p[:-5] + '.taken'
        try: os.replace(p, mine)  # with two editors open, one gets it
        except OSError: continue
        try:
            if old or os.path.getsize(mine) > 200000: continue  # nobody is waiting for it any more
            with open(mine, encoding='utf-8') as f: j = json.load(f)
        except Exception: continue
        finally: os.remove(mine)
        j['id'] = m.group(1); return j
    for n in os.listdir(OUT):
        p = os.path.join(OUT, n)
        if re.match(r'^[a-f0-9]{24}$', n) and time.time() - os.path.getmtime(p) > 86400: shutil.rmtree(p, ignore_errors=True)


def tick(_=0.0):
    if not now['work']:
        if time.time() < now['next']: return
        now['next'] = time.time() + 0.4
        try: j = take()
        except OSError: return
        if not j: return
        op = OPS.get(j.get('op'))
        if not op: answer(j, ok=False, error='This helper is older than Nimbus. Set it up again.'); return
        if j['op'] in ('model', 'textures') and playing(): answer(j, ok=False, error='The game is playing in the editor. Stop it first.'); return
        now['job'], now['work'] = j, op(j)
    try: next(now['work']); return
    except StopIteration as e: answer(now['job'], ok=True, **e.value)
    except Exception as e: unreal.log_warning('Nimbus: ' + traceback.format_exc()); answer(now['job'], ok=False, error=str(e)[:300] or type(e).__name__)
    now['job'] = now['work'] = None


if not getattr(unreal, 'nimbus_link', None):
    unreal.nimbus_link = unreal.register_slate_post_tick_callback(tick)
    unreal.log('Nimbus is linked to this editor')
