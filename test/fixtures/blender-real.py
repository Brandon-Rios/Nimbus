# Runs scripts in Blender's own engine for test/studio.mjs (NIMBUS_BPY = a Python that has the bpy package). One JSON per line in and out.
import bpy, contextlib, io, json, os, sys
plain = os.path.expandvars
os.path.expandvars = lambda p: plain(p.replace('%APPDATA%', os.environ['APPDATA']).replace('\\', '/') if '%APPDATA%' in p else p)
real = os.dup(1)
os.dup2(2, 1)  # exporters print to stdout too
bpy.ops.wm.read_factory_settings(use_empty=True)
for line in sys.stdin:
    out = io.StringIO()
    try:
        with contextlib.redirect_stdout(out):
            exec(compile(json.loads(line), 'script', 'exec'), {'__name__': 'script'})
        r = {'text': out.getvalue()}
    except Exception as e:
        r = {'error': str(e)}
    os.write(real, (json.dumps(r) + '\n').encode())
