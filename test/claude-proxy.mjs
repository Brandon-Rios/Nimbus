// Generated from src/test/claude-proxy.mts by npm run build. Edit the TypeScript source.
// Claude proxy (claudeproxy.js + runner.js boxedAuthEnv): a boxed run never gets the real Claude token, and the proxy
// only forwards for a live run's signed dummy token. Run: node test/claude-proxy.mjs   (part of npm test; no Claude calls)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-cproxy-'));
process.env.NIMBUS_DATA = path.join(tmp, 'data'); // an empty database, never the real one
const { setClaudeToken } = await import('../claudeauth.js');
const { startClaudeProxy, DUMMY_PREFIX, scrubBody } = await import('../claudeproxy.js');
const { getModels, getPlanUsage, notePlanHeaders } = await import('../planusage.js');
const http = await import('node:http');
const { claudeRunOf, runToken, boxedAuthEnv, holdBoxedAuth, releaseBoxedAuth, modelEnv, routedModel } = await import('../runner.js');
const { setSetting } = await import('../db.js');
const { check: checkLocal } = await import('../localhost.js');
// A local model host that answers like Anthropic's API: localhost.js only sends runs to a host that is up.
const localHost = http.createServer((req, res) => {
    if (req.url.startsWith('/v1/models')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end('{"data":[{"id":"qwen-coder"}]}');
    }
    res.writeHead(req.url === '/v1/messages' ? 400 : 404);
    res.end('{"type":"error"}');
});
await new Promise((r) => localHost.listen(0, '127.0.0.1', r));
const LOCAL = `http://127.0.0.1:${localHost.address().port}`;
let pass = 0;
const failed = [];
const t = async (name, fn) => { try {
    await fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    failed.push(name);
    console.log('  FAIL', name, '-', e.message);
} };
const eq = (a, b, what = '') => { if (a !== b)
    throw new Error(`${what} expected ${b}, got ${a}`); };
const REAL = 'sk-ant-oat01-' + 'REALTOKEN'.repeat(4);
console.log('Claude proxy');
await t('with no Claude token, a boxed run gets no login at all', () => {
    eq(Object.keys(boxedAuthEnv(7)).length, 0, 'env keys');
});
setClaudeToken(REAL);
const port = await startClaudeProxy(Number(process.env.NIMBUS_TEST_PROXY_PORT || 8196), claudeRunOf);
const base = `http://127.0.0.1:${port}`;
const call = (auth, p = '/v1/messages') => fetch(base + p, { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: '{}' });
await t('a boxed run gets the proxy address and a dummy token, never the real token', () => {
    const env = boxedAuthEnv(7);
    eq(env.ANTHROPIC_BASE_URL, base, 'base url');
    eq(env.CLAUDE_CODE_OAUTH_TOKEN, DUMMY_PREFIX + runToken(7), 'dummy token');
    if (JSON.stringify(env).includes(REAL))
        throw new Error('real token in the box env');
});
await t('the proxy refuses a run that is not live (no request is forwarded)', async () => {
    eq((await call('Bearer ' + DUMMY_PREFIX + runToken(7))).status, 401, 'run 7 not running');
});
await t('the proxy refuses the real token and any token that is not signed for a run', async () => {
    eq((await call('Bearer ' + REAL)).status, 401, 'real token');
    eq((await call('Bearer ' + DUMMY_PREFIX + '8.' + '0'.repeat(64))).status, 401, 'forged signature');
    eq((await call('')).status, 401, 'no header');
});
await t('a context check gets its own dummy token while it runs, and loses it when done', async () => {
    holdBoxedAuth('c900');
    eq(claudeRunOf(runToken('c900')), true, 'held');
    releaseBoxedAuth('c900');
    eq(claudeRunOf(runToken('c900')), false, 'released');
});
await t('the proxy only forwards Claude API paths', async () => {
    holdBoxedAuth('c901');
    eq((await call('Bearer ' + DUMMY_PREFIX + runToken('c901'), '/admin/keys')).status, 404, 'other path');
    releaseBoxedAuth('c901');
});
await t('with a pasted token, plan usage comes from the headers of Claude replies', async () => {
    eq((await getPlanUsage()).ok, false, 'nothing seen yet');
    const soon = Math.floor(Date.now() / 1000) + 3600;
    notePlanHeaders({ 'content-type': 'application/json' });
    eq((await getPlanUsage()).ok, false, 'other headers are ignored');
    notePlanHeaders({ 'anthropic-ratelimit-unified-5h-utilization': '0.42', 'anthropic-ratelimit-unified-5h-reset': String(soon), 'anthropic-ratelimit-unified-7d-utilization': '0.9', 'anthropic-ratelimit-unified-7d-reset': String(soon - 7200) });
    const u = await getPlanUsage();
    eq(u.windows.map((w) => `${w.label}=${Math.round(w.used)}`).join(), '5-hour limit=42,Weekly limit=0', 'windows (a passed reset counts as empty)');
    eq(u.windows[0].resets, new Date(soon * 1000).toISOString(), 'reset time');
    setSetting('claude_token_at', String(soon));
    eq((await getPlanUsage()).ok, false, 'numbers from before a new token are dropped');
    setClaudeToken(REAL);
});
await t('request bodies: secrets are masked, ordinary text and JSON structure are kept', () => {
    const body = { model: 'claude-opus-5-5', messages: [{ role: 'user', content: [{ type: 'tool_result', content: 'password=hunter2hunter2 and key sk-ant-api03-abcdefghijklmnop' }] }] };
    const out = JSON.parse(scrubBody(Buffer.from(JSON.stringify(body))).toString('utf8'));
    eq(out.model, 'claude-opus-5-5', 'model kept');
    eq(out.messages[0].content[0].type, 'tool_result', 'structure kept');
    const text = out.messages[0].content[0].content;
    if (text.includes('hunter2') || text.includes('abcdefghijklmnop'))
        throw new Error('secret left in: ' + text);
    if (!text.includes('[REDACTED]'))
        throw new Error('nothing masked: ' + text);
});
await t('request bodies that are not JSON pass through unchanged', () => {
    const raw = Buffer.from('not json token=abcdefghijk');
    eq(scrubBody(raw).toString(), raw.toString(), 'raw body');
});
await t('a local model host gets the runs of Local bots, with no Claude token, boxed or not; Claude bots stay on Claude', async () => {
    setSetting('local_model_url', LOCAL + '/');
    await checkLocal();
    for (const inBox of [false, true]) {
        const env = modelEnv(7, inBox, true);
        eq(env.ANTHROPIC_BASE_URL, LOCAL, 'base url (trailing slash removed)');
        if (modelEnv(7, inBox, false).ANTHROPIC_BASE_URL === LOCAL)
            throw new Error('a Claude bot was sent to the local host');
        eq(env.CLAUDE_CODE_OAUTH_TOKEN, '', 'no OAuth token');
        if (JSON.stringify(env).includes(REAL))
            throw new Error('real token sent to the local host');
    }
    setSetting('local_model_url', '');
    setSetting('local_model_auto', '0');
    await checkLocal();
    eq(modelEnv(7, true).ANTHROPIC_BASE_URL, `http://127.0.0.1:${port}`, 'cleared: boxed runs go back to the proxy');
});
await t('with a local model host, the model picker lists the host\'s models', async () => {
    const fake = http.createServer((req, res) => {
        if (req.url.startsWith('/v1/models')) {
            res.writeHead(200, { 'content-type': 'application/json' });
            return res.end(JSON.stringify({ data: [{ id: 'qwen-coder', display_name: 'Qwen Coder' }, { id: 'llama-3' }] }));
        }
        res.writeHead(404);
        res.end();
    });
    await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
    try {
        const r = await getModels(null, `http://127.0.0.1:${fake.address().port}`);
        eq(r.ok, true, 'ok');
        eq(r.models.map((m) => m.id).join(','), 'qwen-coder,llama-3', 'ids');
        eq(r.models[0].name, 'Qwen Coder', 'display name');
    }
    finally {
        fake.close();
    }
});
await t('a local model host that is down is skipped: runs use Claude', async () => {
    setSetting('local_model_url', 'http://127.0.0.1:1');
    await checkLocal();
    eq(modelEnv(7, true).ANTHROPIC_BASE_URL, `http://127.0.0.1:${port}`, 'down host: boxed runs go to the Claude proxy');
    setSetting('local_model_url', '');
});
await t('a Local bot never has its model swapped for a Claude one; Claude bots still route', async () => {
    setSetting('local_model_url', LOCAL);
    await checkLocal();
    eq(routedModel({ id: 7, provider: 'local' }, 'user', 'hi'), null, 'short question keeps the model');
    eq(routedModel({ id: 7, provider: 'local' }, 'routine', 'check'), null, 'automatic run keeps the model');
    eq(routedModel({ id: 7 }, 'user', 'hi'), 'haiku', 'a Claude bot routes as before, host or not');
    setSetting('local_model_url', '');
    await checkLocal();
    eq(routedModel({ id: 7 }, 'user', 'hi'), 'haiku', 'without a host, routing works as before');
});
localHost.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${failed.length} failed`);
if (failed.length) {
    console.log('failed:', failed.join(', '));
    process.exit(1);
}
process.exit(0);
