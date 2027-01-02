// Generated from src/test/model-switch.mts by npm run build. Edit the TypeScript source.
// localhost.js: lists a PolyStrata host's models, switches between them, and moves the bots that used the old one.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-switch-'));
process.env.NIMBUS_DATA = temp;
const { check, cleanOptions, contextEnv, hostModels, modelOptions, optionsEnv, realWindow, toolsLeftOut, saveModelOptions, status, switchModel } = await import('../localhost.js');
const { db, q, setSetting } = await import('../db.js');
let current = 'big', strata = true, fail = '', hold = null;
const loads = [], keys = new Set();
const server = http.createServer(async (req, res) => {
    const send = (code, j) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
    if (req.url.startsWith('/v1/models'))
        return send(200, { data: [{ id: current, max_model_len: current === 'big' ? 65536 : 32768 }] });
    if (req.url === '/v1/messages')
        return send(400, {});
    if (req.url === '/health' && strata)
        return send(200, { service: 'strata', model: current, max_context: current === 'big' ? 65536 : 32768 });
    if (!strata)
        return send(404, {});
    if (req.url.startsWith('/api/models'))
        keys.add(req.headers['x-api-key']);
    if (req.url === '/api/models')
        return send(200, { models: [
                { id: 'big', display_name: 'Big', context: 65536, aliases: ['big-alias'], status: 'loaded' },
                { id: 'small', display_name: 'Small', context: 32768, aliases: [], status: 'available' },
                { id: 'broken', display_name: null, aliases: [], status: 'unavailable', problem: 'the model file is missing' }
            ].map((m) => ({ ...m, config: 'E:\\secret\\path.json', current: m.id === current })) });
    if (req.url === '/api/models/load' && req.method === 'POST') {
        let b = '';
        for await (const c of req)
            b += c;
        loads.push(JSON.parse(b).model);
        if (hold)
            await hold;
        if (fail)
            return send(500, { error: { message: fail } });
        current = JSON.parse(b).model;
        return send(200, {});
    }
    send(404, {});
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}`;
setSetting('local_model_url', url);
setSetting('local_model_auto', '0');
setSetting('local_model_key', 'k1');
const cols = q('PRAGMA table_info(bots)').all().filter((c) => c.notnull && c.dflt_value === null && !c.pk && !['name', 'provider', 'model'].includes(c.name)).map((c) => c.name);
const add = (name, provider, model) => q(`INSERT INTO bots (name, provider, model${cols.map((c) => ', ' + c).join('')}) VALUES (?,?,?${cols.map(() => ',?').join('')})`).run(name, provider, model, ...cols.map((c) => name + c));
add('Uses big', 'local', 'big');
add('Uses alias', 'local', 'big-alias');
add('Other', 'local', 'elsewhere');
add('Cloud', 'claude', 'big');
const modelOf = (name) => q('SELECT model FROM bots WHERE name=?').get(name).model;
await check();
test.after(() => { server.close(); db.close(); fs.rmSync(temp, { recursive: true, force: true }); });
test('lists the installed models without the host’s file paths', async () => {
    const h = await hostModels();
    assert.equal(h.ok, true);
    assert.deepEqual(h.models.map((m) => [m.id, m.current, !!m.problem]), [['big', true, false], ['small', false, false], ['broken', false, true]]);
    assert.deepEqual(h.bots, ['Uses big', 'Uses alias']);
    assert(!JSON.stringify(h).includes('secret'));
    assert.deepEqual([...keys], ['k1']);
});
// One tool result may fill an eighth of a small context.
const parts = (n) => ({ CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS: String(n / 8), MAX_MCP_OUTPUT_TOKENS: String(n / 8), BASH_MAX_OUTPUT_LENGTH: String(n / 8 * 3) });
test('a small context leaves room to work: Claude Code compacts later, and the chat still shows the real size', () => {
    const e = contextEnv(url, 'big'), at = Number(e.CLAUDE_CODE_MAX_CONTEXT_TOKENS) - Number(e.CLAUDE_CODE_MAX_OUTPUT_TOKENS) - 13000;
    assert(at + 65536 / 8 + 1500 + 8192 <= 65536, 'a full tool result and the summary still fit: ' + at);
    assert.equal(realWindow(url, 'big', 68844), 65536);
    assert.equal(realWindow(url, 'big', 200000), 200000);
    assert.deepEqual(toolsLeftOut(url, 'big'), []);
});
test('runs are told the context size, also under a name the host doesn’t list', () => {
    const want = { CLAUDE_CODE_MAX_CONTEXT_TOKENS: '68844', CLAUDE_CODE_MAX_OUTPUT_TOKENS: '8192', ...parts(65536) };
    assert.deepEqual(contextEnv(url, 'big'), want);
    assert.deepEqual(contextEnv(url, ''), want);
    assert.deepEqual(contextEnv('http://127.0.0.1:1', 'big'), {});
});
test('model settings: limits only go down, and the rest goes along with each request', () => {
    const body = (quiet = false) => { const e = optionsEnv(url, 'big', quiet).CLAUDE_CODE_EXTRA_BODY; return e ? JSON.parse(e) : null; };
    assert.equal(body(), null);
    saveModelOptions({ temperature: '0', top_p: '0.9', top_k: '', context: '999999', reply: '60000', thinking: 'limit', thinkingTokens: '50000' });
    assert.deepEqual(status().options, { temperature: 0, top_p: 0.9, context: 999999, reply: 60000, thinking: 'limit', thinkingTokens: 50000 });
    assert.deepEqual(contextEnv(url, 'big'), { CLAUDE_CODE_MAX_CONTEXT_TOKENS: '68844', CLAUDE_CODE_MAX_OUTPUT_TOKENS: '32768', ...parts(65536) });
    assert.deepEqual(body(), { temperature: 0, top_p: 0.9, thinking: { type: 'enabled', budget_tokens: 24576 } });
    assert.deepEqual(body(true), { temperature: 0, top_p: 0.9 });
    saveModelOptions({ context: 20000, thinking: 'off', thinkingTokens: 5000 });
    assert.deepEqual(contextEnv(url, 'big'), { CLAUDE_CODE_MAX_CONTEXT_TOKENS: '29000', CLAUDE_CODE_MAX_OUTPUT_TOKENS: '5000', ...parts(20000) });
    assert.equal(contextEnv('http://127.0.0.1:1', 'x').CLAUDE_CODE_MAX_CONTEXT_TOKENS, '29000');
    assert.deepEqual(body(), { thinking: { type: 'disabled' } });
    for (const bad of [{ temperature: 3 }, { temperature: 'hot' }, { top_p: 0 }, { top_k: 1.5 }, { context: 100 }, { thinking: 'x' }, { thinking: 'limit' }, { temperature: [1] }, null, []])
        assert.throws(() => cleanOptions(bad), Error, JSON.stringify(bad));
    saveModelOptions({});
    assert.deepEqual(modelOptions(), {});
});
test('refuses a wrong host, an unknown model and one that can’t run', async () => {
    await assert.rejects(switchModel('http://127.0.0.1:1', 'small'), /changed/);
    await assert.rejects(switchModel(url, 'nope'), /doesn’t have/);
    await assert.rejects(switchModel(url, 'broken'), /missing/);
    assert.deepEqual(loads, []);
});
test('a failed switch keeps the bots and reports the reason', async () => {
    fail = 'small did not start; big is loaded again';
    assert.equal(await (await switchModel(url, 'small')).done, false);
    fail = '';
    const h = await hostModels();
    assert.equal(h.error, 'small did not start; big is loaded again');
    assert.equal(h.switching, '');
    assert.equal(modelOf('Uses big'), 'big');
});
test('switches once at a time and moves only the bots on the old model', async () => {
    let release;
    hold = new Promise((r) => { release = r; });
    const { done } = await switchModel(url, 'small');
    assert.equal((await hostModels()).switching, 'small');
    await assert.rejects(switchModel(url, 'small'), /already/);
    release();
    hold = null;
    assert.equal(await done, true);
    const h = await hostModels();
    assert.deepEqual([h.switching, h.error, h.models.find((m) => m.current).id], ['', '', 'small']);
    assert.equal(contextEnv(url, 'small').CLAUDE_CODE_MAX_CONTEXT_TOKENS, '40172');
    assert.equal(contextEnv(url, 'small').CLAUDE_CODE_MAX_OUTPUT_TOKENS, '8192');
    assert(toolsLeftOut(url, 'small').includes('Agent'), 'a small context goes without the big tools');
    assert.deepEqual(['Uses big', 'Uses alias', 'Other', 'Cloud'].map(modelOf), ['small', 'small', 'elsewhere', 'big']);
});
test('a host without a model switcher says so', async () => {
    strata = false;
    assert.equal((await hostModels()).ok, false);
});
