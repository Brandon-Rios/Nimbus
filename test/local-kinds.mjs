// Generated from src/test/local-kinds.mts by npm run build. Edit the TypeScript source.
// Local model hosts: Nimbus recognises Ollama, LM Studio, llama.cpp and vLLM from what each serves, lists an
// outdated one as "needs an update" instead of using it, and the connection test gives advice for that app.
// Fake servers stand in for each app; a temp NIMBUS_DATA keeps the real settings untouched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-localkinds-'));
process.env.NIMBUS_DATA = tmp;
const { identify, probe, testHost, MIN_CONTEXT } = await import('../localhost.js');
let pass = 0;
const failed = [];
const t = (name, cond) => { if (cond) {
    pass++;
    console.log('  ok  ', name);
}
else {
    failed.push(name);
    console.log('  FAIL', name);
} };
// A fake host: `routes` maps 'GET /path' to a JSON body; /v1/messages answers like Anthropic unless anthropic is false.
function fake(routes, { anthropic = true } = {}) {
    const srv = http.createServer((req, res) => {
        const p = req.url.split('?')[0], k = `${req.method} ${p}`;
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
            if (k === 'POST /v1/messages') {
                if (!anthropic) {
                    res.writeHead(404);
                    return res.end('{"error":"not found"}');
                }
                const j = JSON.parse(body || '{}');
                if (!j.model) {
                    res.writeHead(400);
                    return res.end('{"type":"error","error":{"message":"model required"}}');
                }
                res.writeHead(200, { 'content-type': 'application/json' });
                return res.end(JSON.stringify({ type: 'message', content: [{ type: 'text', text: 'OK' }] }));
            }
            if (k in routes) {
                res.writeHead(200, { 'content-type': 'application/json' });
                return res.end(JSON.stringify(routes[k]));
            }
            if (p === '/') {
                res.writeHead(200);
                return res.end('running');
            }
            res.writeHead(404);
            res.end('{}');
        });
    });
    return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, url: `http://127.0.0.1:${srv.address().port}` })));
}
const models = (...ids) => ({ object: 'list', data: ids.map((id) => ({ id })) });
const hosts = {
    ollama: await fake({ 'GET /api/version': { version: '0.15.2' }, 'GET /v1/models': models('qwen3-coder:30b') }),
    ollamaOld: await fake({ 'GET /api/version': { version: '0.12.6' }, 'GET /v1/models': models('llama3.2') }, { anthropic: false }),
    lms: await fake({ 'GET /api/v0/models': { data: [{ id: 'qwen/qwen3-coder-30b', type: 'llm', state: 'loaded', loaded_context_length: 8192 }, { id: 'nomic-embed', type: 'embeddings', state: 'not-loaded' }] }, 'GET /v1/models': models('qwen/qwen3-coder-30b') }),
    llama: await fake({ 'GET /props': { default_generation_settings: { n_ctx: 65536 }, build_info: 'b7100-abc', model_path: '/models/glm-4.7-flash-Q4_K_M.gguf' }, 'GET /v1/models': models('glm-4.7-flash') }),
    vllm: await fake({ 'GET /version': { version: '0.29.0' }, 'GET /v1/models': { data: [{ id: 'Qwen/Qwen3-Coder-30B', max_model_len: 131072 }] } }),
    openaiOnly: await fake({ 'GET /v1/models': models('some-model') }, { anthropic: false }),
};
const id = {};
for (const [k, h] of Object.entries(hosts))
    id[k] = await identify(h.url);
t('Ollama is recognised, with its version', id.ollama.kind === 'Ollama' && id.ollama.version === '0.15.2' && !id.ollama.tooOld);
t('an Ollama older than 0.14 is marked too old', id.ollamaOld.kind === 'Ollama' && id.ollamaOld.tooOld === true);
t('LM Studio is recognised, with the loaded model and its context', id.lms.kind === 'LM Studio' && id.lms.model === 'qwen/qwen3-coder-30b' && id.lms.context === 8192);
t('llama.cpp is recognised, with its context and model file', id.llama.kind === 'llama.cpp' && id.llama.context === 65536 && id.llama.model === 'glm-4.7-flash-Q4_K_M.gguf');
t('vLLM is recognised, with its context', id.vllm.kind === 'vLLM' && id.vllm.version === '0.29.0' && id.vllm.context === 131072);
t('an unknown server is a "Compatible server"', id.openaiOnly.kind === 'Compatible server');
const pOk = await probe(hosts.ollama.url, 2000), pOld = await probe(hosts.ollamaOld.url, 2000), pOai = await probe(hosts.openaiOnly.url, 2000);
t('the scan counts a host with the Anthropic API as usable', pOk && !pOk.noAnthropic && pOk.models[0] === 'qwen3-coder:30b');
t('the scan keeps a host without it, marked as not usable', pOld?.noAnthropic === true && pOai?.noAnthropic === true);
const steps = async (url) => (await testHost(url)).steps;
const s1 = await steps(hosts.ollama.url);
t('a good Ollama passes every step, with a reply', s1.every((s) => s.ok) && s1.at(-1).id === 'reply' && /OK/.test(s1.at(-1).text));
t('Ollama gets its context tip (it does not report one)', s1.some((s) => s.id === 'context' && s.warn && /OLLAMA_CONTEXT_LENGTH/.test(s.fix)));
const s2 = await steps(hosts.ollamaOld.url);
t('an old Ollama stops at the version step, telling you to update', s2.at(-1).id === 'version' && !s2.at(-1).ok && /0\.14/.test(s2.at(-1).fix));
const s3 = await steps(hosts.lms.url);
t(`LM Studio with ${8192} context passes with a warning to raise it`, s3.find((s) => s.id === 'context')?.warn === true && /LM Studio/.test(s3.find((s) => s.id === 'context').fix) && s3.every((s) => s.ok));
const s4 = await steps(hosts.llama.url);
t(`llama.cpp with ${MIN_CONTEXT * 2} context passes with no warning`, s4.every((s) => s.ok && !s.warn));
const s5 = await steps(hosts.openaiOnly.url);
t('an OpenAI-only server fails at the API step', s5.at(-1).id === 'api' && !s5.at(-1).ok && /\/v1\/messages/.test(s5.at(-1).text));
const port = (() => { const s = http.createServer(); return new Promise((ok) => s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); })); });
const dead = await steps(`http://127.0.0.1:${await port()}`);
t('a host that is down fails at the reach step', dead.length === 1 && dead[0].id === 'reach' && !dead[0].ok);
for (const h of Object.values(hosts))
    h.srv.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
