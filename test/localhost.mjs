// localhost.js: finds Anthropic-compatible hosts, skips OpenAI-only ones, and reads this machine's networks.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { probe, scan, localSubnets } from '../localhost.js';

function serve(handler) {
  return new Promise((resolve) => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(s)); });
}
const models = (res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ data: [{ id: 'qwen-coder' }] })); };

test('probe accepts an Anthropic-compatible host and rejects an OpenAI-only one', async () => {
  const anth = await serve((req, res) => {
    if (req.url.startsWith('/v1/models')) return models(res);
    if (req.url === '/v1/messages') { res.statusCode = 400; return res.end('{"type":"error"}'); }
    res.statusCode = 404; res.end();
  });
  const oai = await serve((req, res) => { if (req.url.startsWith('/v1/models')) return models(res); res.statusCode = 404; res.end(); });
  try {
    const a = await probe(`http://127.0.0.1:${anth.address().port}/`);
    assert.deepEqual(a, { url: `http://127.0.0.1:${anth.address().port}`, models: ['qwen-coder'] });
    assert.equal(await probe(`http://127.0.0.1:${oai.address().port}`), null);
    assert.equal(await probe('http://127.0.0.1:1'), null);
    const found = await scan({ subnets: [], ports: [anth.address().port, oai.address().port] });
    assert.deepEqual(found.map((f) => f.url), [`http://127.0.0.1:${anth.address().port}`]);
  } finally { anth.close(); oai.close(); }
});

test('localSubnets keeps private IPv4 networks only', () => {
  const nets = localSubnets({
    lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    eth0: [{ family: 'IPv4', address: '192.0.2.148', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }],
    wan: [{ family: 'IPv4', address: '8.8.8.8', internal: false }],
  });
  assert.deepEqual(nets, ['192.168.1']);
});
