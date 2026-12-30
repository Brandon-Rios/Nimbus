// Generated from src/test/wangp-start.mts by npm run build. Edit the TypeScript source.
// Starting, stopping and setting up WanGP on the PC, with the Windows app's own code (desktop/WanGp.cs, StudioBridge.cs)
// and a stand-in WanGP. Needs that code built first, and is skipped without it:
//   dotnet build desktop/bridge-test -o /tmp/bt && NIMBUS_BRIDGE=/tmp/bt/BridgeTest.dll node test/wangp-start.mjs
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
const DLL = process.env.NIMBUS_BRIDGE;
if (!DLL) {
    console.log('wangp-start: skipped (set NIMBUS_BRIDGE)');
    process.exit(0);
}
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-wangp-')), ROOT = path.join(TMP, 'disk/WanGP'), APP = path.join(ROOT, 'app'), LINK = path.join(TMP, 'WanGP'), PORT = 8893, WAN = 8894, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(path.join(APP, 'shared'), { recursive: true });
fs.mkdirSync(path.join(APP, 'venv/bin'), { recursive: true });
fs.symlinkSync('/usr/bin/python3', path.join(APP, 'venv/bin/python'));
fs.symlinkSync(ROOT, LINK);
fs.writeFileSync(path.join(APP, 'envs.json'), JSON.stringify({ active: 'main', envs: { main: { type: 'venv', path: './venv' } } }));
fs.writeFileSync(path.join(APP, 'wgp_config.json'), JSON.stringify({ video_profile: 4, save_path: 'outputs' }));
fs.writeFileSync(path.join(APP, 'wgp.py'), `
import http.server, json, os, sys, time, uuid
transformer_dtype_policy, server_config, model_types_handlers = '', {}, {'demo': object()}
def get_model_def(m): return {'name': m} if m in ('demo', 'odd') else None
def compute_quantization(o): return 'int8', 'int8'
def get_base_model_type(m): return 'demo'
def get_model_filename(model_type=None, *a, **k): return 'https://x/' + (model_type + '-' if os.path.exists('sized') else '') + ('text.st' if k.get('URLs') else 'main.st')
def get_transformer_dtype(m, p): return 'bf16'
def get_model_recursive_prop(m, prop, **k): return ['https://x/text.st'] if prop == 'text_encoder_URLs' else []
def download_models(name, model, kind, sub, force_path=None, model_def=None, gen=None):
    gen['download_progress_callback']({'filename': name, 'completed': 5, 'total': 10}); time.sleep(.6)
    if model != 'odd': open(os.path.basename(name), 'w').write('x')
if __name__ == '__main__':
    print('starting'); open('card.txt', 'w').write(os.environ.get('CUDA_VISIBLE_DEVICES', '')); open('starts.txt', 'a').write(' '.join(sys.argv[1:]) + '\\n')
    if os.path.exists('broken'): sys.exit('no CUDA here')
    time.sleep(1); live = set()
    class H(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_DELETE(self): self.send_response(200); self.end_headers()
        def do_POST(self):
            m = json.loads(self.rfile.read(int(self.headers['content-length']))); sid = self.headers.get('Mcp-Session-Id')
            if m['method'] == 'initialize': sid = uuid.uuid4().hex; live.add(sid); r = {'protocolVersion': '2025-06-18', 'capabilities': {}, 'serverInfo': {'name': 'wan', 'version': '1'}}
            elif sid not in live: self.send_response(404); self.end_headers(); return
            elif 'id' not in m: self.send_response(202); self.end_headers(); return
            elif m['method'] == 'tools/list': r = {'tools': [{'name': 'wangp_generate', 'inputSchema': {'type': 'object'}}]}
            else: r = {'content': [{'type': 'text', 'text': json.dumps({'status': 'done', 'total_count': int(os.path.exists('busy')), 'tasks': []})}]}
            b = json.dumps({'jsonrpc': '2.0', 'id': m['id'], 'result': r}).encode(); self.send_response(200); self.send_header('content-type', 'application/json'); self.send_header('Mcp-Session-Id', sid); self.send_header('content-length', str(len(b))); self.end_headers(); self.wfile.write(b)
    http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[sys.argv.index('--mcp-port') + 1])), H).serve_forever()
`);
// A graphics card with 12 GB, and model files whose sizes WanGP's own file finder knows.
fs.mkdirSync(path.join(TMP, 'bin'));
fs.writeFileSync(path.join(TMP, 'bin/nvidia-smi'), '#!/bin/sh\necho "GPU-1, NVIDIA GeForce RTX 4070, 12282"\n', { mode: 0o755 });
fs.mkdirSync(path.join(APP, 'shared/utils'), { recursive: true });
fs.writeFileSync(path.join(APP, 'shared/utils/files_locator.py'), `
import os
def get_local_model_filename(name, extra_paths=None): p = os.path.join('sizes', name.split('/')[-1]); return p if os.path.exists(p) else None
`);
fs.writeFileSync(path.join(APP, 'shared/api.py'), `
import os, sys, importlib
class S:
    def ensure_ready(self): print('noise on stdout'); importlib.import_module('wgp')
    def get_model_availability(self, m): return {'status': 'available' if os.path.exists('main.st') and os.path.exists('text.st') and m != 'odd' else 'missing'}
    def list_model_metadata(self, include_availability=False): return [{'model_type': m, 'name': m.title(), 'family': 'Test', 'main_output': ['image'], 'availability': self.get_model_availability(m)} for m in ('demo', 'odd')]
def init(root=None, console_output=True): return S()
`);
const jobs = [], answers = new Map();
let apps = null, n = 0, pass = 0;
const failed = [];
const nimbus = http.createServer((req, res) => {
    const parts = [];
    req.on('data', (c) => parts.push(c));
    req.on('end', async () => {
        if (req.headers['x-nimbus-apps'])
            apps = JSON.parse(Buffer.from(String(req.headers['x-nimbus-apps']), 'base64').toString()).apps[0];
        if (req.url === '/api/pc/poll') {
            for (let i = 0; i < 10 && !jobs.length; i++)
                await sleep(50);
            res.end(JSON.stringify({ job: jobs.shift() || null }));
            return;
        }
        if (req.url === '/api/pc/result') {
            const r = JSON.parse(Buffer.concat(parts).toString());
            answers.get(r.id)?.(r);
        }
        res.end('{}');
    });
}).listen(PORT, '127.0.0.1');
const mcp = (session, method, params = {}) => new Promise((ok) => { const id = 'j' + ++n; answers.set(id, ok); jobs.push({ id, bot: 'Bot', cmd: 'mcp', args: { app: 'wangp', session, message: { jsonrpc: '2.0', id: n, method, params } } }); });
const cfg = { Apps: [{ Id: 'wangp', Name: 'WanGP', Url: `http://127.0.0.1:${WAN}/mcp`, Bots: ['Bot'] }], WanGp: LINK };
const pc = spawn('dotnet', [DLL, `http://127.0.0.1:${PORT}`, 'tok', JSON.stringify(cfg), '0'], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, PATH: path.join(TMP, 'bin') + ':' + process.env.PATH, HOME: TMP, XDG_DATA_HOME: TMP } });
let said = null, ready;
const up = new Promise((r) => { ready = r; });
createInterface({ input: pc.stdout }).on('line', (l) => { if (l === 'READY')
    ready(); if (l.startsWith('STATE '))
    said?.(JSON.parse(l.slice(6))); });
const tell = (line) => new Promise((ok) => { said = ok; pc.stdin.write(line + '\n'); });
const until = async (fn, what, ms = 25_000) => { const end = Date.now() + ms; for (;;) {
    const s = await tell('state');
    if (fn(s))
        return s;
    if (Date.now() > end)
        throw new Error('timed out: ' + what + ' ' + JSON.stringify(s));
    await sleep(200);
} };
const ok = (v, what) => { if (!v)
    throw new Error(what); }, starts = () => fs.readFileSync(path.join(APP, 'starts.txt'), 'utf8').trim().split('\n');
const test = async (name, fn) => { try {
    await fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    failed.push(name);
    console.log('  FAIL', name, '-', e.message);
} };
await up;
await test('says it can be started before it runs', async () => { const s = await tell('state'); ok(s.ready && !s.ours, JSON.stringify(s)); for (let i = 0; i < 60 && !apps; i++)
    await sleep(100); ok(apps.auto && !apps.open, JSON.stringify(apps)); });
await test('two bots at once start it once, without its window', async () => { const r = await Promise.all([mcp('1:wangp', 'initialize'), mcp('2:wangp', 'initialize')]); ok(r.every((x) => x.ok && x.replies[0].result), JSON.stringify(r)); ok(starts().length === 1, starts().join()); ok(starts()[0] === `--mcp --mcp-transport streamable-http --mcp-host 127.0.0.1 --mcp-port ${WAN}`, starts()[0]); });
await test('its tools come through', async () => { const r = await mcp('1:wangp', 'tools/list'); ok(r.replies[0].result.tools[0].name === 'wangp_generate', JSON.stringify(r)); });
await test('is not stopped while it has jobs', async () => { fs.writeFileSync(path.join(APP, 'busy'), ''); await tell('rewind'); await sleep(12_000); ok((await tell('state')).ours, 'it was stopped'); fs.rmSync(path.join(APP, 'busy')); });
await test('is stopped when idle', async () => { await tell('rewind'); await until((s) => !s.ours, 'stop'); });
await test('an open chat carries on after that', async () => { const r = await mcp('1:wangp', 'tools/list'); ok(r.ok && r.replies.length === 1 && r.replies[0].result.tools.length === 1, JSON.stringify(r)); ok(starts().length === 2, 'starts ' + starts().length); });
await test('lists the models', async () => { await tell('models'); const s = await until((x) => !x.job, 'list'); ok(s.models.length === 2 && s.models[0].status === 'missing' && !s.jobError, JSON.stringify(s)); });
await test('downloads one, with progress', async () => { ok((await tell('download demo')).job === 'download', 'not started'); await until((x) => x.progress?.total === 10 && x.progress.file === 'main.st', 'progress', 5000); const s = await until((x) => !x.job, 'download'); ok(s.models[0].status === 'available' && !s.jobError, JSON.stringify(s)); });
await test('says so when files are still missing', async () => { await tell('download odd'); const s = await until((x) => !x.job, 'download'); ok(/still missing/.test(s.jobError), s.jobError); });
await test('one download at a time, and it can be cancelled', async () => { await tell('download odd'); const t = await tell('download demo'); ok(/downloading/.test(t.threw), JSON.stringify(t)); await tell('cancel'); const s = await until((x) => !x.job, 'cancel', 3000); ok(s.jobError === 'Cancelled', JSON.stringify(s)); });
await test('refuses a model name that is not one', async () => { ok((await tell('download ../../x')).threw === 'Unknown model', 'accepted'); });
await test('changes only known settings to known values', async () => {
    ok((await tell('set video_profile 5')).settings.find((x) => x.key === 'video_profile').value === '5', 'not set');
    const f = JSON.parse(fs.readFileSync(path.join(APP, 'wgp_config.json'), 'utf8'));
    ok(f.video_profile === 5 && f.save_path === 'outputs', JSON.stringify(f));
    ok((await tell('set save_path "/etc"')).threw && (await tell('set video_profile 99')).threw, 'accepted a bad one');
});
await test('reads the graphics card and marks what strains it', async () => {
    const s = await until((x) => x.pc, 'hardware'), by = (k) => s.settings.find((x) => x.key === k);
    ok(s.pc.card === 'NVIDIA GeForce RTX 4070' && s.pc.vram === 12 && s.pc.cuda && s.pc.ram > 0 && s.pc.free > 0, JSON.stringify(s.pc));
    ok(by('video_profile').choices.find((c) => c[0] === '1')[2] && !by('video_profile').choices.find((c) => c[0] === '5')[2], 'profile marks');
});
await test('sets WanGP up for this PC in one go', async () => {
    await tell('set keep_models_loaded true');
    ok((await tell('state')).tune, 'nothing to do');
    const s = await tell('tune'), ram = s.pc.ram, f = JSON.parse(fs.readFileSync(path.join(APP, 'wgp_config.json'), 'utf8')), want = ram > 60 ? 2 : ram > 30 ? 4 : 5;
    ok(!s.tune && f.video_profile === want && f.image_profile === want && f.keep_models_loaded === false && f.transformer_quantization === 'int8' && f.save_path === 'outputs', JSON.stringify(f));
});
await test('rates models by their size', async () => {
    fs.mkdirSync(path.join(APP, 'sizes'));
    fs.writeFileSync(path.join(APP, 'sized'), '');
    const big = (n, gb) => { fs.writeFileSync(path.join(APP, 'sizes', n), ''); fs.truncateSync(path.join(APP, 'sizes', n), gb * 2 ** 30); };
    big('demo-main.st', 4);
    big('demo-text.st', 6);
    big('odd-main.st', 900);
    big('odd-text.st', 1);
    await tell('models');
    const s = await until((x) => !x.job, 'list');
    ok(s.models[0].fit === 'good' && /6\.0 GB/.test(s.models[0].why) && s.models[1].fit === 'heavy', JSON.stringify(s.models));
    fs.rmSync(path.join(APP, 'sized'));
});
await test('says why when it can’t start', async () => { await tell('stop'); fs.writeFileSync(path.join(APP, 'broken'), ''); const r = await mcp('3:wangp', 'initialize'); ok(!r.ok && /no CUDA here/.test(r.error), JSON.stringify(r)); });
const HASH = 'a'.repeat(64);
await test('a WanGP Manager install behind a linked folder starts from its real one', async () => {
    fs.rmSync(path.join(APP, 'broken'));
    fs.mkdirSync(path.join(ROOT, '.manager'));
    fs.mkdirSync(path.join(APP, 'installation'));
    fs.writeFileSync(path.join(ROOT, '.manager/installation.json'), JSON.stringify({ root: fs.realpathSync(ROOT), active: { environment: 'app/venv', resolution: HASH } }));
    // Refuses links the way WanGP's installation/state.py does.
    fs.writeFileSync(path.join(APP, 'installation/__main__.py'), `
import pathlib, runpy, sys
root = pathlib.Path(sys.argv[sys.argv.index('--installation') + 1])
for p in (*root.parents, root, pathlib.Path(sys.executable).parent):
    if p.is_symlink(): sys.exit('unsafe_path ' + str(p))
open('managed.txt', 'w').write(str(root)); sys.argv = ['wgp.py'] + sys.argv[sys.argv.index('--') + 1:]; runpy.run_path('wgp.py', run_name='__main__')
`);
    const r = await mcp('4:wangp', 'initialize');
    ok(r.ok && r.replies[0].result, JSON.stringify(r));
    ok(fs.readFileSync(path.join(APP, 'managed.txt'), 'utf8') === fs.realpathSync(ROOT), 'wrong folder');
});
await test('one that was moved, with a link left in its old place, starts without that launcher', async () => {
    await tell('stop');
    fs.rmSync(path.join(APP, 'managed.txt'));
    const at = path.join(ROOT, '.manager/resolutions', HASH);
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(path.join(at, 'resolution.json'), JSON.stringify({ selected_device: { vendor: 'NVIDIA', id: 'GPU-7' } }));
    fs.writeFileSync(path.join(ROOT, '.manager/installation.json'), JSON.stringify({ root: LINK, active: { environment: 'app/venv', resolution: HASH } }));
    const r = await mcp('5:wangp', 'initialize');
    ok(r.ok && r.replies[0].result, JSON.stringify(r));
    ok(!fs.existsSync(path.join(APP, 'managed.txt')), 'used the launcher');
    ok(fs.readFileSync(path.join(APP, 'card.txt'), 'utf8') === 'GPU-7', 'lost the graphics card');
});
await tell('stop');
pc.kill();
nimbus.close();
nimbus.closeAllConnections();
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
