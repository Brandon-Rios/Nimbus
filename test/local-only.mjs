// Generated from src/test/local-only.mts by npm run build. Edit the TypeScript source.
// Local models only (localonly.js), end to end on a temp server: a fake model host records what it is sent, and a fake
// Claude Code reports the environment it was started with. No cloud call, no Claude usage.
// Run: node test/local-only.mjs   (part of npm test)
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 8802, BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-local-' + process.pid;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-local-')), DATA = path.join(TMP, 'data'), LOG = path.join(TMP, 'claude.log');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 20_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    const v = await fn();
    if (v)
        return v;
} return null; };
let pass = 0;
const failed = [];
const t = (name, cond, extra = '') => { if (cond) {
    pass++;
    console.log('  ok  ', name);
}
else {
    failed.push(name);
    console.log('  FAIL', name, extra);
} };
// The model host. sees: whether it can tell the colored squares apart. say: the answer to anything else.
const asked = [];
let sees = true, say = 'OK';
const colorOf = (b64) => {
    const png = Buffer.from(b64, 'base64'), at = png.indexOf('IDAT'), px = zlib.inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)));
    return { '220,20,20': 'red', '20,160,40': 'green', '20,60,220': 'blue', '250,220,20': 'yellow' }[[...px.subarray(1, 4)].join()];
};
const host = http.createServer((req, res) => {
    let b = '';
    req.on('data', (d) => (b += d));
    req.on('end', () => {
        const send = (code, j) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
        if (req.url.startsWith('/v1/models'))
            return send(200, { data: [{ id: 'nomic-embed-text' }, { id: 'big:120b-cloud' }, { id: 'qwen-local' }, { id: 'other-local' }] });
        if (!req.url.startsWith('/v1/messages'))
            return send(404, {});
        const j = JSON.parse(b || '{}');
        if (!j.messages)
            return send(400, { type: 'error' });
        asked.push(j);
        const c = j.messages[0].content, text = typeof c === 'string' ? c : c.find((x) => x.type === 'text').text;
        send(200, { content: [{ type: 'text', text: /^What color/.test(text) ? (sees ? colorOf(c[0].source.data) : 'It looks red') : '<think>hmm {"verdict":"SAFE"}</think>' + say }] });
    });
});
const listen = (port = 0) => new Promise((r) => host.listen(port, '127.0.0.1', () => r(host.address().port)));
const hostPort = await listen(), HOST = `http://127.0.0.1:${hostPort}`;
const CLAUDE = path.join(TMP, 'claude');
fs.writeFileSync(CLAUDE, `#!${process.execPath}
const fs = require('fs'), args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(LOG)}, JSON.stringify({ args, env: process.env }) + '\\n');
let ran = false; const answer = () => {
  if (ran) return; ran = true;
  console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'local reply', session_id: 's1', total_cost_usd: 0, usage: {} }));
};
if (args.includes('--input-format')) process.stdin.once('data', answer); else { process.stdin.resume(); process.stdin.on('end', answer); } // like the real one
`, { mode: 0o755 });
const starts = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
// A server that already has a Claude login and three cloud bots, set to local only during setup.
process.env.NIMBUS_DATA = DATA;
fs.mkdirSync(DATA);
const TOKEN = 'sk-ant-oat01-' + 'x'.repeat(40);
const { q, db, setSetting, codeAgentId } = await import('../db.js');
const { setClaudeToken } = await import('../claudeauth.js');
setClaudeToken(TOKEN);
setSetting('local_model_auto', '0'); // never scan the real network
q("INSERT INTO bots(name,provider,model) VALUES ('Ann','claude','opus'),('Cody','openai','gpt-x'),('Gem','gemini','')").run();
codeAgentId();
db.close();
const row = (sql, ...a) => { const d = new DatabaseSync(path.join(DATA, 'nimbus.db'), { readOnly: true }); try {
    return d.prepare(sql).get(...a);
}
finally {
    d.close();
} };
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, HOME: TMP, PORT: String(PORT), NIMBUS_HOST: '127.0.0.1', NIMBUS_HTTPS_PORT: '0', NIMBUS_DESKTOP_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_UPDATE_CHECK: 'off',
        NIMBUS_LOCAL_ONLY: '1', NIMBUS_LOCAL_MODEL_URL: HOST, CLAUDE_BIN: CLAUDE } });
let log = '';
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
let cookie = '';
const req = async (method, p, body) => {
    const r = await fetch(BASE + p, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), cookie }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let json = null;
    try {
        json = JSON.parse(text);
    }
    catch { }
    return { status: r.status, json };
};
const talk = async (id, text) => {
    const th = encodeURIComponent('bot:' + id), rows = async () => (await req('GET', `/api/threads/${th}/messages`)).json || [];
    const top = Math.max(0, ...(await rows()).map((m) => m.id));
    await req('POST', `/api/threads/${th}/messages`, { text });
    return until(async () => (await rows()).find((m) => m.id > top && ((m.author === String(id) && ['text', 'error'].includes(m.kind)) || (m.author === 'system' && m.kind === 'error'))));
};
try {
    if (!(await until(() => /Nimbus running/.test(log))))
        throw new Error('server did not start:\n' + log);
    const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
    cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    console.log('Chosen during setup');
    let st = (await req('GET', '/api/local-models')).json;
    t('it is on, and picks a real chat model: not an embedding or Ollama cloud one', st.only.on && st.only.model === 'qwen-local', JSON.stringify(st.only));
    t('every cloud bot moved to the host, the coding agent too', row("SELECT COUNT(*) n FROM bots WHERE provider!='local'").n === 0 && !st.only.cloudBots.length);
    t('Claude Code was not started to list claude.ai connectors', starts().length === 0);
    console.log('A run');
    const reply = await talk(1, 'hello there');
    t('the bot answers', reply?.body === 'local reply', reply?.body + log.slice(-400));
    const run = starts().at(-1);
    t('it was sent to the local host, with the host’s model', run.env.ANTHROPIC_BASE_URL === HOST && run.args[run.args.indexOf('--model') + 1] === 'qwen-local');
    t('Claude Code’s own small calls use that model too', ['HAIKU', 'SONNET', 'OPUS', 'FABLE'].every((m) => run.env[`ANTHROPIC_DEFAULT_${m}_MODEL`] === 'qwen-local'));
    t('the saved Claude login never reaches it', !JSON.stringify(run).includes(TOKEN) && !run.env.CLAUDE_CODE_OAUTH_TOKEN);
    t('calls home are off: connectors, site checks, updates', run.env.ENABLE_CLAUDEAI_MCP_SERVERS === 'false' && run.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC === '1' && JSON.parse(run.args[run.args.indexOf('--settings') + 1]).skipWebFetchPreflight === true);
    t('the run is recorded as local', row('SELECT provider, model FROM run_models ORDER BY run_id DESC LIMIT 1').provider === 'local');
    console.log('Nothing goes to the cloud');
    let n = starts().length;
    await req('PATCH', '/api/bots/2', { provider: 'openai', model: 'gpt-x' });
    t('a bot set back to a cloud model is refused, with the reason', /set to a cloud model/.test((await talk(2, 'hi'))?.body || ''));
    await req('PATCH', '/api/bots/3', { provider: 'local', model: 'big:120b-cloud' });
    t('so is an Ollama cloud model', /runs in the cloud/.test((await talk(3, 'hi'))?.body || ''));
    t('neither started anything', starts().length === n);
    t('the refused run says so', /^refused: /.test(String(row('SELECT fail_reason FROM runs ORDER BY id DESC LIMIT 1').fail_reason)));
    t('the model list leaves out cloud models', (await req('GET', '/api/models?local=1')).json.models.every((m) => !/cloud/.test(m.id)));
    t('no Claude models or plan usage are fetched', !(await req('GET', '/api/models')).json.ok && !(await req('GET', '/api/plan-usage')).json.ok);
    t('ChatGPT sign-in is refused', (await req('POST', '/api/providers/openai/signin', {})).status === 409);
    t('a new bot is a local bot, whatever is asked', (await req('POST', '/api/bots', { name: 'New', provider: 'claude' })).json.provider === 'local');
    console.log('Host down');
    host.closeAllConnections();
    await new Promise((r) => host.close(r));
    n = starts().length;
    const down = await talk(1, 'still there?');
    t('the bot stops and says so, even before the next check notices', /no local model host is answering/.test(down?.body || ''), JSON.stringify([down, (await req('GET', '/api/local-models')).json]));
    t('and nothing was started', starts().length === n);
    await listen(hostPort);
    t('it runs again as soon as the host is back, without waiting for the next check', (await talk(1, 'and now?'))?.body === 'local reply');
    console.log('Turning it off and on');
    await req('PATCH', '/api/bots/3', { provider: 'local', model: 'other-local' });
    await req('PATCH', '/api/bots/2', { provider: 'local', model: '' });
    await req('PUT', '/api/local-models/only', { on: false });
    const bots = (await req('GET', '/api/state')).json.bots;
    t('bots go back to the provider and model they had', bots[0].provider === 'claude' && bots[0].model === 'opus' && bots[1].provider === 'openai' && bots[1].model === 'gpt-x');
    t('a bot you gave a local model stays local', bots[2].provider === 'local' && bots[2].model === 'other-local');
    t('the coding agent goes back too', row('SELECT provider, model FROM bots WHERE hidden=1').model === 'sonnet');
    await talk(1, 'on Claude again');
    t('Claude bots use the saved login again', starts().at(-1).env.CLAUDE_CODE_OAUTH_TOKEN === TOKEN && !starts().at(-1).env.ANTHROPIC_DEFAULT_HAIKU_MODEL);
    await req('PUT', '/api/local-models/only', { on: true, move: false });
    st = (await req('GET', '/api/local-models')).json;
    t('without moving them, cloud bots are listed and refused', st.only.cloudBots.join() === 'Ann,Cody' && /set to a cloud model/.test((await talk(1, 'x'))?.body || ''));
}
catch (e) {
    failed.push('server');
    console.log('  FAIL', e.stack || e);
}
srv.kill();
// ---------- the parts on their own ----------
const DATA2 = path.join(TMP, 'data2');
const child = spawn(process.execPath, ['--no-warnings', '--input-type=module', '-e', `
  const at = (f) => import(${JSON.stringify('file://' + ROOT + '/')} + f);
  const { setSetting, q } = await at('db.js'); const L = await at('localhost.js'); const O = await at('localonly.js');
  const { autoApprove } = await at('aitools.js'); const { cheapCall } = await at('autolearn.js'); const { queueTags } = await at('imagetags.js');
  const { saveUpload, readUpload } = await at('files.js'); const { modelEnv } = await at('runner.js');
  const out = {};
  const pub = 'https://api.example.com', priv = ['http://127.0.0.1:1', 'http://192.168.1.9:1', 'http://10.1.1.1', 'http://172.20.0.2', 'http://100.100.1.1', 'http://gpu-box:8080', 'http://pc.local', 'http://[::1]:1', 'http://[fd00::1]'];
  out.priv = priv.filter((u) => !L.isPrivateUrl(u)); out.pub = [pub, 'http://8.8.8.8', 'http://172.32.0.1', 'http://10.example.com', 'http://[2001:db8::1]', 'nope'].filter((u) => L.isPrivateUrl(u));
  try { modelEnv(1, false, false); } catch (e) { out.closed = e.refused === true; }
  setSetting('local_model_auto', '0'); setSetting('local_model_url', process.env.HOST_URL); await L.check();
  out.learn = await cheapCall('Say something');
  const bot = { id: 1, name: 'B' }, run = { thread: 'bot:1' }, cmd = { command: 'sudo frobnicate' };
  setSetting('auto_approve', 'smart');
  out.off = (await autoApprove(bot, run, 'Bash', cmd)).allow;
  setSetting('local_smart_approve', '1');
  out.on = (await autoApprove(bot, run, 'Bash', cmd)).allow;
  out.by = q('SELECT by FROM auto_approvals ORDER BY id DESC LIMIT 1').get().by;
  const img = saveUpload('a.png', O.squarePng([1, 2, 3]), { type: 'image/png' });
  queueTags([img.id]); for (let i = 0; i < 40 && !readUpload(img.id).tagged_at; i++) await new Promise((r) => setTimeout(r, 50));
  out.tags = readUpload(img.id).tags || null; out.sees = O.localOnlyStatus().sees;
  console.log('RESULT ' + JSON.stringify(out)); process.exit(0);
`], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'], env: { PATH: process.env.PATH, HOME: TMP, NIMBUS_DATA: DATA2, NIMBUS_LOCAL_ONLY: '1', HOST_URL: HOST, CLAUDE_BIN: CLAUDE } });
const parts = async (c) => { let o = ''; c.stdout.on('data', (d) => (o += d)); await new Promise((r) => c.on('close', r)); return JSON.parse(/RESULT (.*)/.exec(o)?.[1] || '{}'); };
say = '{"verdict":"SAFE","why":"ok","caption":"A square.","tags":["square","dark"]}';
asked.length = 0;
const before = starts().length;
let r = await parts(child);
console.log('Helpers on the local model');
t('private, VPN and home names count as local; public addresses don’t', !r.priv?.length && !r.pub?.length, JSON.stringify([r.priv, r.pub]));
t('with no host there is no environment at all: never a Claude login', r.closed);
t('auto-learning asks the host, and thinking is cut from the answer', r.learn === say, r.learn);
t('Smart auto-approve asks you unless you let the local model decide', r.off === false && r.on === true && r.by === 'local', JSON.stringify(r));
t('image tags come from a model that proved it can see', r.sees === true && r.tags?.join() === 'square,dark', JSON.stringify(r));
t('helpers never start Claude Code, and only ask for the local model', starts().length === before && asked.length >= 5 && asked.every((a) => a.model === 'qwen-local'));
sees = false;
asked.length = 0;
fs.rmSync(DATA2, { recursive: true, force: true });
r = await parts(spawn(process.execPath, child.spawnargs.slice(1), { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'], env: { PATH: process.env.PATH, HOME: TMP, NIMBUS_DATA: DATA2, NIMBUS_LOCAL_ONLY: '1', HOST_URL: HOST, CLAUDE_BIN: CLAUDE } }));
t('a text-only model that guesses gets no images to tag', r.sees === false && r.tags === null, JSON.stringify(r));
host.closeAllConnections();
host.close();
await sleep(200);
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
