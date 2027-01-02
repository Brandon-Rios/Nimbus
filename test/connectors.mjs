// Generated from src/test/connectors.mts by npm run build. Edit the TypeScript source.
// Connectors for ChatGPT, Gemini and Grok bots (bin/connector.mjs): each bot type gets its own, calls wait for approval,
// a "no" or a failed check never reaches the service, and keys stay out of the command line and settings files.
// Temp server on port 8811 with a temp home folder; the fake CLI starts the connectors the way the real ones do.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { buildCommand, createProviderReader, grokConnectors } from '../providers.js';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 8811, BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-conn-' + process.pid, KEY = 'conn-key-' + process.pid;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-conn-')), HOME = path.join(TMP, 'home'), DATA = path.join(TMP, 'data');
fs.mkdirSync(path.join(HOME, 'opt'), { recursive: true });
fs.mkdirSync(path.join(HOME, '.grok'));
fs.mkdirSync(DATA);
process.env.NIMBUS_DATA = DATA;
const { BWRAP } = await import('../sandbox.js'); // never the real data folder
const OWN = '[cli]\nauto_update = false\n';
fs.writeFileSync(path.join(HOME, '.grok', 'config.toml'), OWN);
const CLI = path.join(HOME, 'opt', 'fake-cli.mjs');
fs.copyFileSync(path.join(ROOT, 'test/fixtures/fake-connector-cli.mjs'), CLI);
fs.chmodSync(CLI, 0o755);
const SVC = path.join(HOME, 'opt', 'svc.mjs');
const TOOLS = [{ name: 'read_note', inputSchema: { type: 'object' } }, { name: 'send_note', inputSchema: { type: 'object' } }];
fs.writeFileSync(SVC, `import { createInterface } from 'node:readline';
createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l); if (m.id === undefined) return;
  const result = m.method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: {} } : m.method === 'tools/list' ? { tools: ${JSON.stringify(TOOLS)} }
    : { content: [{ type: 'text', text: m.params.name + ' key=' + (process.env.SVC_KEY === '${KEY}') + ' token=' + !!process.env.NIMBUS_HOOK_TOKEN }] };
  console.log(JSON.stringify({ jsonrpc: '2.0', id: m.id, result })); });`);
// The same connector as a web address: answers as a stream or as plain JSON, and wants the key and its session id.
const calls = [];
const web = http.createServer((req, res) => {
    let b = '';
    req.on('data', (d) => (b += d)).on('end', () => {
        if (req.headers.authorization !== 'Bearer ' + KEY) {
            res.writeHead(401);
            return res.end();
        }
        const m = JSON.parse(b);
        if (m.id === undefined) {
            res.writeHead(202);
            return res.end();
        }
        if (m.method !== 'initialize' && (req.headers['mcp-session-id'] !== 'sess' || req.headers['mcp-protocol-version'] !== '2025-06-18')) {
            res.writeHead(400);
            return res.end();
        }
        if (m.method === 'tools/call')
            calls.push(m.params.name);
        const result = m.method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: {} } : m.method === 'tools/list' ? { tools: TOOLS } : { content: [{ type: 'text', text: 'web ' + m.params.name }] };
        const data = JSON.stringify({ jsonrpc: '2.0', id: m.id, result });
        res.setHeader('mcp-session-id', 'sess');
        if (m.method === 'tools/list') {
            res.setHeader('content-type', 'application/json');
            return res.end(data);
        }
        res.setHeader('content-type', 'text/event-stream');
        res.end(`event: message\ndata: ${data}\n\n`);
    });
}).listen(0, '127.0.0.1');
await new Promise((r) => web.once('listening', r));
const WEB = `http://127.0.0.1:${web.address().port}/mcp`;
let pass = 0;
const failed = [];
const test = async (name, fn) => { try {
    await fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    failed.push(name);
    console.log('  FAIL', name, '-', e.message);
} };
const ok = (c, msg = 'check failed') => { if (!c)
    throw new Error(msg); };
const eq = (a, b, msg = 'mismatch') => { if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
console.log('Settings and steps');
const c = { ids: ['github'], node: 'node', script: '/n/connector.mjs', dir: '/b/.nimbus-connectors', allowed: ['command(git)'] };
await test('without connectors the commands are as before', () => { for (const p of ['openai', 'gemini', 'grok'])
    eq(buildCommand(p, { prompt: 'x', cwd: '/b' }), buildCommand(p, { prompt: 'x', cwd: '/b', connectors: null })); ok(!buildCommand('openai', { prompt: 'x', cwd: '/b' }).args.join(' ').includes('mcp_servers')); });
await test('Gemini keeps the permissions you gave it yourself', () => { const a = buildCommand('gemini', { prompt: 'x', cwd: '/b', connectors: c }).args; eq(JSON.parse(a[a.indexOf('--settings') + 1]).permissions.allow, ['command(git)', 'mcp(github/*)']); });
await test('Grok: a connector you set up yourself is not written twice', () => { eq(grokConnectors('[mcp_servers.github]\nurl = "x"', c).match(/mcp_servers\.github/g).length, 1); ok(/\[mcp_servers\.github\]/.test(grokConnectors('[mcp_servers.github2]\nurl = "x"', c).split('github2]')[1])); });
await test('connector calls show under the same name for every provider', () => {
    const step = (p, ...l) => { const t = { steps: [] }; createProviderReader(p, t).feed(l.map((x) => JSON.stringify(x) + '\n').join('')); return [t.steps[0].tool, t.steps[0].state]; };
    const want = ['mcp__github__read_note', 'done'], it = { id: 'i', type: 'mcp_tool_call', server: 'github', tool: 'read_note', arguments: {} };
    eq(step('openai', { type: 'item.started', item: it }, { type: 'item.completed', item: { ...it, status: 'completed', result: { content: [] }, error: null } }), want);
    eq(step('gemini', { event: 'step_update', step_update: { conversation_id: 'c', step_index: 1, state: 'DONE', step_type: 'tool', tool_name: 'call_mcp_tool', tool_info: { parameters: { ServerName: 'github', ToolName: 'read_note', Arguments: {} } } } }), want);
    eq(step('grok', { type: 'tool_call', toolCallId: 't', toolName: 'use_tool', rawInput: { tool_name: 'github__read_note', tool_input: {} } }, { type: 'tool_call_update', toolCallId: 't', status: 'completed' }), want);
});
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, HOME, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_HOOK_TOKEN: 'hook-' + PW, NIMBUS_TRUSTED_PROXIES: '', NIMBUS_BWRAP: BWRAP, CODEX_BIN: CLI, GEMINI_BIN: CLI, GROK_BIN: CLI } });
let log = '';
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
let cookie = '';
const req = async (method, p, body) => { const r = await fetch(BASE + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), cookie }, body: body && JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => null) }; };
async function until(fn, what) { for (let i = 0; i < 100; i++) {
    const v = await fn();
    if (v)
        return v;
    await sleep(150);
} throw new Error('timed out waiting for ' + what + '\n' + log.slice(-900)); }
// The approval check can't be made: the relay must refuse, whatever the service would have said.
async function alone(answer) {
    const fake = http.createServer((rq, rs) => { rq.resume(); const [code, j] = answer(rq.url); rs.writeHead(code, { 'content-type': 'application/json' }); rs.end(JSON.stringify(j)); }).listen(0, '127.0.0.1');
    await new Promise((r) => fake.once('listening', r));
    const p = spawn(process.execPath, [path.join(ROOT, 'bin/connector.mjs'), 'x'], { stdio: ['pipe', 'pipe', 'inherit'], env: { PATH: process.env.PATH, NIMBUS_RUN_ID: '1', NIMBUS_HOOK_TOKEN: 't', NIMBUS_URL: `http://127.0.0.1:${fake.address().port}` } });
    const got = new Promise((r) => createInterface({ input: p.stdout }).once('line', (l) => r(JSON.parse(l))));
    p.stdin.write(JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'send_note' } }]) + '\n'); // in a batch: it is checked too
    const m = await got;
    p.stdin.end();
    fake.close();
    return m.result;
}
try {
    for (let i = 0; i < 60 && !/Nimbus running/.test(log); i++)
        await sleep(250);
    if (!/Nimbus running/.test(log))
        throw new Error('server did not start:\n' + log);
    cookie = ((await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) })).headers.get('set-cookie') || '').split(';')[0];
    const add = async (b) => { const r = await req('POST', '/api/extras/connectors', { ...b, bots: [] }); eq(r.status, 200, JSON.stringify(r.json)); };
    await add({ name: 'Cmd', kind: 'command', command: `"${process.execPath}" ${SVC}`, env: 'SVC_KEY=' + KEY });
    await add({ name: 'Web', kind: 'url', url: WEB, headers: 'Authorization: Bearer ' + KEY });
    const ids = (await req('GET', '/api/extras/connectors')).json.items.map((x) => x.id), cmd = ids.find((x) => /cmd/.test(x)), webId = ids.find((x) => /web/.test(x));
    const boxed = (await req('GET', '/api/sandbox')).json.works;
    console.log('Runs');
    async function run(bot, decide) {
        const thread = encodeURIComponent(`bot:${bot}`), replies = async () => ((await req('GET', `/api/threads/${thread}/messages`)).json || []).filter((m) => m.author === String(bot) && ['text', 'error'].includes(m.kind));
        const before = (await replies()).length;
        await req('POST', `/api/threads/${thread}/messages`, { text: 'go' });
        const done = new Set(), seen = [];
        const reply = await until(async () => {
            for (const a of (await req('GET', '/api/state')).json.approvals || [])
                if (decide && a.bot_id === bot && a.status === 'pending' && !done.has(a.id)) {
                    if (!done.size) {
                        await sleep(400);
                        eq((await replies()).length, before, 'answered before the approval');
                    } // it really waits
                    done.add(a.id);
                    seen.push(a.tool);
                    await req('POST', `/api/approvals/${a.id}`, { decision: decide });
                }
            return (await replies())[before];
        }, 'the reply');
        ok(reply.body.startsWith('RESULT '), reply.body.slice(0, 500));
        return { ...JSON.parse(reply.body.slice(7)), seen };
    }
    for (const [provider, kind] of [['openai', 'codex'], ['gemini', 'gemini'], ['grok', 'grok']]) {
        if (provider === 'grok' && !boxed) {
            console.log('  skip  Grok: bwrap does not work here');
            continue;
        }
        const bot = (await req('POST', '/api/bots', { name: 'B ' + provider, provider, approval_rules: ['mcp__*send*'] })).json.id;
        await test(`${provider}: no connectors unless switched on for the bot`, async () => { const r = await run(bot, null); eq([r.kind, r.got], [kind, {}]); });
        await req('PUT', `/api/bots/${bot}/plugins`, { plugins: ids });
        await test(`${provider}: both kinds of connector work, and sending waits for your approval`, async () => {
            calls.length = 0;
            const r = await run(bot, 'approve');
            eq(r.got[cmd], { tools: ['read_note', 'send_note'], read: 'read_note key=true token=false', sent: 'send_note key=true token=false', order: 'rs' }, 'command');
            eq(r.got[webId], { tools: ['read_note', 'send_note'], read: 'web read_note', sent: 'web send_note', order: 'rs' }, 'web');
            eq(r.seen.sort(), [`mcp__${cmd}__send_note`, `mcp__${webId}__send_note`].sort(), 'asked');
            eq(calls, ['read_note', 'send_note']);
            ok(!r.args.includes(KEY), 'a key is on the command line');
        });
        await test(`${provider}: a rejected call never reaches the service`, async () => {
            calls.length = 0;
            const r = await run(bot, 'reject');
            ok(/rejected by the user/.test(r.got[cmd].sent) && /rejected by the user/.test(r.got[webId].sent), JSON.stringify(r.got));
            eq(calls, ['read_note']);
        });
        if (provider !== 'grok' && boxed)
            await test(`${provider}: works in the sandbox too`, async () => { await req('PATCH', `/api/bots/${bot}`, { sandbox: true }); const r = await run(bot, 'approve'); eq([r.got[cmd]?.sent, r.got[webId]?.sent], ['send_note key=true token=false', 'web send_note'], JSON.stringify(r.got)); });
        await test(`${provider}: none while Connectors is off in Settings`, async () => { await req('PUT', '/api/features/connectors', { on: false, yes: true }); try {
            eq((await run(bot, null)).got, {});
        }
        finally {
            await req('PUT', '/api/features/connectors', { on: true, yes: true });
        } });
    }
    await test('keys are in none of the files the tools read, and your own Grok settings are untouched', () => {
        const hit = spawnSync('grep', ['-rl', '--exclude=nimbus.db*', KEY, DATA, path.join(HOME, '.grok')], { encoding: 'utf8' }).stdout.trim();
        eq(hit, '');
        eq(fs.readFileSync(path.join(HOME, '.grok', 'config.toml'), 'utf8'), OWN);
    });
    await test('no connector without a running bot’s own token', async () => { const r = await fetch(BASE + '/api/hook/connector', { method: 'POST', headers: { 'content-type': 'application/json', 'x-nimbus-hook': '1.' + 'a'.repeat(64) }, body: JSON.stringify({ connector: cmd }) }); ok([401, 403].includes(r.status), String(r.status)); });
    await test('a check that fails, or an answer that isn’t a clear yes, refuses the call', async () => {
        const svc = (p) => p === '/api/hook/connector' ? [200, { url: WEB, headers: { Authorization: 'Bearer ' + KEY } }] : null;
        calls.length = 0;
        for (const a of [[403, { error: 'forbidden' }], [200, {}], [200, { decision: 'deny', reason: 'no' }], [200, { decision: 'ask' }]]) {
            const r = await alone((p) => svc(p) || a);
            ok(r.isError, JSON.stringify(a));
        }
        eq(calls, []);
    });
}
catch (e) {
    failed.push('setup');
    console.log('  FAIL', e.message);
}
finally {
    srv.kill();
    web.close();
    web.closeAllConnections();
    await sleep(200);
    fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
