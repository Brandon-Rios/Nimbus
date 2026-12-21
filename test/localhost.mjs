// Generated from src/test/localhost.mts by npm run build. Edit the TypeScript source.
// localhost.js: finds Anthropic-compatible hosts, flags OpenAI-only ones, and reads this machine's networks.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-probe-'));
process.env.NIMBUS_DATA = temp;
const { probe, scan, localSubnets } = await import('../localhost.js');
test.after(async () => {
    const { db } = await import('../db.js');
    db.close();
    fs.rmSync(temp, { recursive: true, force: true });
});
function serve(handler) {
    return new Promise((resolve) => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(s)); });
}
const models = (res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: [{ id: 'qwen-coder' }] })); };
test('probe accepts an Anthropic-compatible host and flags an OpenAI-only one', async () => {
    const anth = await serve((req, res) => {
        if (req.url.startsWith('/v1/models'))
            return models(res);
        if (req.url === '/v1/messages') {
            res.statusCode = 400;
            return res.end('{"type":"error"}');
        }
        res.statusCode = 404;
        res.end();
    });
    const oai = await serve((req, res) => { if (req.url.startsWith('/v1/models'))
        return models(res); res.statusCode = 404; res.end(); });
    try {
        const ports = [anth, oai].map(server => server.address().port);
        const [compatible, openAIOnly] = ports.map(port => `http://127.0.0.1:${port}`);
        assert.deepEqual(await probe(compatible + '/'), { url: compatible, models: ['qwen-coder'] });
        assert.deepEqual(await probe(openAIOnly), { url: openAIOnly, models: ['qwen-coder'], noAnthropic: true });
        assert.equal(await probe('http://127.0.0.1:1'), null);
        const found = await scan({ subnets: [], ports });
        assert.deepEqual(found.map(f => f.url).sort(), [compatible, openAIOnly].sort());
        assert.deepEqual(found.filter(f => !f.noAnthropic).map(f => f.url), [compatible]);
    }
    finally {
        anth.close();
        oai.close();
    }
});
test('localSubnets keeps private IPv4 networks only', () => {
    const nets = localSubnets({
        lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
        eth0: [{ family: 'IPv4', address: '10.23.42.5', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }],
        wan: [{ family: 'IPv4', address: '8.8.8.8', internal: false }],
    });
    assert.deepEqual(nets, ['10.23.42']);
});
