# A stand-in for Unreal Editor's Python: enough of it to run bin/nimbus_unreal.py as it is. Keeps what it is told in state.json.
import json, os, re, sys, time, types
u = types.ModuleType('unreal'); sys.modules['unreal'] = u; HERE = os.environ['APPDATA']; assets, calls, ticks, props = {}, [], [], {}
class Thing:
    def __init__(s, path='', **k): s.path = path; s.p = k
    def set_editor_property(s, k, v): s.p[k] = v
    def get_editor_property(s, k): return s.p.get(k)
    def get_path_name(s): return s.path + '.' + s.path.split('/')[-1]
class StaticMesh(Thing): pass
class SkeletalMesh(Thing): pass
class Texture(Thing):
    def flip(s): pass
class Texture2D(Texture): flip_green_channel = False
class MaterialInterface(Thing): pass
class Material(MaterialInterface): pass
class MaterialInstanceConstant(MaterialInterface): pass
for c in (StaticMesh, SkeletalMesh, Texture, Texture2D, MaterialInterface, Material, MaterialInstanceConstant): setattr(u, c.__name__, c)
def add(cls, path, **k): assets[path] = cls(path, **k); return assets[path]
base = lambda p: str(p).split('.')[0]
class Lib:
    does_directory_exist = staticmethod(lambda d: any(p.startswith(d + '/') for p in assets) or d in props)
    make_directory = staticmethod(lambda d: props.update({d: 1}))
    list_assets = staticmethod(lambda d, recursive=True: [a.get_path_name() for p, a in assets.items() if p.startswith(d + '/')])
    load_asset = staticmethod(lambda p: assets.get(base(p)))
    does_asset_exist = staticmethod(lambda p: base(p) in assets)
    save_directory = staticmethod(lambda d, **k: calls.append(['save', d]))
    save_loaded_asset = staticmethod(lambda a: calls.append(['save', a.path]))
    sync_browser_to_objects = staticmethod(lambda l: calls.append(['show', l]))
    @staticmethod
    def rename_asset(a, b): x = assets.pop(base(a)); x.path = b; assets[b] = x
u.EditorAssetLibrary = Lib
class Task(Thing):
    def __init__(s): super().__init__()
    def get_objects(s): return s.got
u.AssetImportTask = u.AssetExportTask = Task
def bring(file, folder, name):
    size = os.path.getsize(file); assert size, 'empty file'
    n = name or os.path.basename(file).rsplit('.', 1)[0]
    if re.search(r'\.(glb|fbx|obj)$', file): calls.append(['model', os.path.basename(file), size, sorted(os.listdir(os.path.dirname(file)))]); add(Material, folder + '/M_In'); return [add(StaticMesh, folder + '/' + n)]
    return [add(Texture2D, folder + '/' + n)]
class Tools:
    def import_asset_tasks(s, ts):
        for t in ts: t.got = bring(t.p['filename'], t.p['destination_path'], t.p['destination_name'])
    def create_asset(s, n, d, cls, f): return add(cls, d + '/' + n, nodes=[], links=[])
u.AssetToolsHelpers = types.SimpleNamespace(get_asset_tools=lambda: Tools()); u.MaterialFactoryNew = Thing
class Manager:
    left = 0
    @staticmethod
    def get_interchange_manager_scripted(): return Manager()
    @staticmethod
    def create_source_data(f): return f
    def scripted_import_asset_async(s, folder, src, p): assert p.p['is_automated']; Manager.job = (src, folder, ''); Manager.left = 5; return True
    def is_interchange_active(s):
        Manager.left -= 1
        if Manager.left == 0: bring(*Manager.job)
        return Manager.left > 0
u.InterchangeManager = Manager; u.ImportAssetParameters = Thing
class Edit:
    @staticmethod
    def create_material_expression(m, cls, x, y): e = cls(); m.p['nodes'].append(e); return e
    connect_material_expressions = staticmethod(lambda a, b, c, d: True)
    connect_material_property = staticmethod(lambda a, ch, to: assets[list(assets)[-1]].p['links'].append([a.p.get('parameter_name', '1-x'), ch, to]))
    recompile_material = staticmethod(lambda m: None)
u.MaterialEditingLibrary = Edit; u.MaterialExpressionTextureSampleParameter2D = type('S', (Thing,), {}); u.MaterialExpressionOneMinus = type('O', (Thing,), {})
class Names:  # any name Unreal has: gives the name back
    def __getattr__(s, k): return k
u.TextureCompressionSettings = u.MaterialSamplerType = u.MaterialProperty = u.BlendMode = Names()
def data(a): return types.SimpleNamespace(asset_class_path=types.SimpleNamespace(asset_name=type(a).__name__), package_name=a.path, get_path_name=lambda: a.get_path_name())
u.AssetRegistryHelpers = types.SimpleNamespace(get_asset_registry=lambda: types.SimpleNamespace(get_assets_by_path=lambda p, recursive: [data(a) for a in assets.values()]))
u.EditorUtilityLibrary = types.SimpleNamespace(get_selected_assets=lambda: [assets['/Game/Props/SM_Elliot']])
u.TextureExporterPNG = lambda: 'png'
def run_task(t): open(t.p['filename'], 'wb').write(open(os.path.join(HERE, 'made.png'), 'rb').read()); return True
u.Exporter = types.SimpleNamespace(run_asset_export_task=run_task); u.GLTFExportOptions = Thing
def gltf(a, f, o, s): open(f, 'wb').write(open(os.path.join(HERE, 'made.glb'), 'rb').read())
u.GLTFExporter = types.SimpleNamespace(export_to_gltf=gltf)
u.Paths = types.SimpleNamespace(get_project_file_path=lambda: 'C:/mh/mhproj.uproject', get_base_filename=lambda p: 'mhproj'); u.SystemLibrary = types.SimpleNamespace(get_engine_version=lambda: '5.8.0-1+++UE5')
class LevelEditorSubsystem: pass
u.LevelEditorSubsystem = LevelEditorSubsystem; u.UnrealEditorSubsystem = object
u.get_editor_subsystem = lambda c: types.SimpleNamespace(is_in_play_in_editor=lambda: os.path.exists(os.path.join(HERE, 'playing')), get_editor_world=lambda: types.SimpleNamespace(get_name=lambda: 'Main'))
u.log = u.log_warning = lambda m: print(m, file=sys.stderr); u.register_slate_post_tick_callback = lambda f: ticks.append(f) or 1
add(StaticMesh, '/Game/Props/SM_Elliot'); add(Texture2D, '/Game/Props/T_Elliot'); add(Material, '/Game/Props/M_Elliot'); add(Thing, '/Game/Maps/Main')
sys.dont_write_bytecode = True; sys.path.insert(0, sys.argv[1]); import nimbus_unreal
class Enc(json.JSONEncoder):
    def default(s, o): return {k: v for k, v in o.p.items()} if isinstance(o, Thing) else str(o)
last = ''
while os.getppid() != 1:
    for t in ticks: t(0.03)
    now = json.dumps({'calls': calls, 'assets': {p: {'type': type(a).__name__, **a.p} for p, a in assets.items()}}, cls=Enc)
    if now != last: last = now; p = os.path.join(HERE, 'state.json'); open(p + '.t', 'w').write(now); os.replace(p + '.t', p)
    time.sleep(0.03)
