#!/usr/bin/env node
// Generated from src/bin/connector.mts by npm run build. Edit the TypeScript source.
// Stands between a ChatGPT, Gemini or Grok bot and one connector (MCP server). Those tools start this instead of the
// connector itself, and every tool call first goes through Nimbus's approval check, as it does for Claude bots
// (hooks/approval-hook.js). A call goes through only on a clear yes: if the check can't be made, it is refused.
// What the connector needs (address, keys) comes from Nimbus, so none of it is in the tool's settings or command line.
// Usage, inside a Nimbus run: connector.mjs <connector id>
import { spawn } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import { createInterface } from 'node:readline';
const connector = process.argv[2], { NIMBUS_RUN_ID: runId, NIMBUS_HOOK_TOKEN: token, NIMBUS_URL: base = 'http://127.0.0.1:8787' } = process.env;
if (!connector || !runId || !token) {
    console.error('Not inside a Nimbus bot run.');
    process.exit(2);
}
const open = new Set(); // requests the bot's tool still waits for
let service = null;
const out = (m) => { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n'); if (!m.method)
    open.delete(m.id); };
const fail = (id, message, code = -32000) => { if (id !== undefined)
    out({ id, error: { code, message } }); };
const say = (id, text) => { if (id !== undefined)
    out({ id, result: { content: [{ type: 'text', text }], isError: true } }); };
function quit(code) { service?.close(); process.exit(code); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (e) => e?.message || String(e);
async function nimbus(path, body) {
    const res = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-nimbus-hook': token }, body: body ? JSON.stringify(body) : undefined });
    const j = await res.json().catch(() => ({}));
    if (!res.ok)
        throw Object.assign(new Error(j.error || 'HTTP ' + res.status), { status: res.status });
    return j;
}
// Returns '' when the call may go ahead, otherwise what to tell the bot.
async function refused(tool, input) {
    let first;
    for (let i = 0;; i++) {
        try {
            first = await nimbus('/api/hook/pretool', { runId, tool, input, cwd: process.cwd() });
            break;
        }
        catch (e) {
            if (e.status === 403 || i >= 20)
                return 'Nimbus: the approval check failed, so this was not done. Try again later.';
            await sleep(3000);
        }
    }
    if (first.decision === 'allow')
        return '';
    if (first.decision !== 'ask' || !first.approvalId)
        return first.reason || 'Nimbus: not allowed.';
    for (;;) {
        let r;
        try {
            r = await nimbus(`/api/hook/approval/${first.approvalId}`);
        }
        catch (e) {
            if (e.status === 403)
                return 'Nimbus: this task is no longer running.';
            await sleep(3000);
            continue;
        }
        if (r.status === 'approved')
            return '';
        if (r.status === 'rejected')
            return `Nimbus: rejected by the user.${r.note ? ' Their note: ' + r.note : ''} Do not retry the same action; adjust or ask.`;
        if (r.status === 'expired')
            return 'Nimbus: approval expired.';
    }
}
// ---------- the connector: a command ----------
function command(cfg) {
    const env = { ...process.env, ...cfg.env };
    if (!cfg.own)
        for (const k of ['NIMBUS_HOOK_TOKEN', 'NIMBUS_RUN_ID', 'NIMBUS_URL'])
            delete env[k]; // only Nimbus's own helpers act for the run
    const child = spawn(cfg.command, cfg.args || [], { stdio: ['pipe', 'pipe', 'inherit'], env });
    const gone = (why) => { for (const id of [...open])
        fail(id, why); process.exit(1); };
    child.on('error', (e) => gone(`The connector couldn’t start: ${e.message}`));
    child.on('exit', (code) => gone(`The connector stopped (exit ${code}).`));
    child.stdin.on('error', () => { });
    createInterface({ input: child.stdout }).on('line', (l) => { let m; try {
        m = JSON.parse(l);
    }
    catch {
        return;
    } for (const x of [].concat(m))
        out(x); });
    return { send: (m) => { child.stdin.write(JSON.stringify(m) + '\n'); }, close: () => { child.removeAllListeners('exit'); child.kill(); } };
}
// ---------- the connector: a web address ----------
// http.request and not fetch: fetch gives up after five minutes, and some tools take longer.
function request(url, headers, data, onRes, onErr) {
    const u = new URL(url);
    const req = (u.protocol === 'https:' ? https : http).request(u, { method: data === null ? 'GET' : 'POST', headers: { ...headers, ...(data === null ? {} : { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(data)) }) } }, onRes);
    req.on('error', onErr);
    req.end(data ?? undefined);
    return req;
}
function events(res, on) {
    let event = '', data = [];
    createInterface({ input: res }).on('line', (l) => {
        if (!l) {
            if (data.length)
                on(event || 'message', data.join('\n'));
            event = '';
            data = [];
        }
        else if (l.startsWith('event:'))
            event = l.slice(6).trim();
        else if (l.startsWith('data:'))
            data.push(l.slice(5).replace(/^ /, ''));
    });
}
const pass = (json) => { let m; try {
    m = JSON.parse(json);
}
catch {
    return;
} for (const x of [].concat(m))
    out(x); };
const answer = (code) => code === 401 || code === 403 ? `The service refused the sign-in (HTTP ${code}). Check this connector’s key in Nimbus.` : `The service answered HTTP ${code}.`;
function web(cfg) {
    let session = '', version = '';
    const send = (m) => {
        const headers = { ...cfg.headers, accept: 'application/json, text/event-stream', ...(session ? { 'mcp-session-id': session } : {}), ...(version ? { 'mcp-protocol-version': version } : {}) };
        const lost = (why) => { if (m.method && m.id !== undefined && open.has(m.id))
            fail(m.id, why); };
        request(cfg.url, headers, JSON.stringify(m), (res) => {
            const code = res.statusCode || 0;
            if (code < 200 || code > 299) {
                res.resume();
                return lost(answer(code));
            }
            if (m.method === 'initialize')
                session = String(res.headers['mcp-session-id'] || '');
            const got = (json) => {
                if (m.method === 'initialize')
                    try {
                        version = JSON.parse(json).result?.protocolVersion || '';
                    }
                    catch { /* passed on as it is */ }
                pass(json);
            };
            const done = () => lost('The service ended the connection without an answer.');
            res.on('error', (e) => lost(e.message));
            if (/event-stream/.test(res.headers['content-type'] || '')) {
                events(res, (_e, d) => got(d));
                res.on('close', () => setImmediate(done));
                return;
            }
            const parts = [];
            res.on('data', (c) => parts.push(c));
            res.on('end', () => { const s = Buffer.concat(parts).toString('utf8'); if (s.trim())
                got(s); done(); });
        }, (e) => lost(`The service can’t be reached: ${e.message}`));
    };
    return { send, close: () => { } };
}
// Old-style SSE servers: one long stream for the answers, whose first event says where to post.
function sse(cfg) {
    return new Promise((resolve, reject) => {
        const stream = request(cfg.url, { ...cfg.headers, accept: 'text/event-stream' }, null, (res) => {
            if (res.statusCode !== 200) {
                res.resume();
                return reject(new Error(answer(res.statusCode || 0)));
            }
            const lost = () => { for (const id of [...open])
                fail(id, 'The service ended the connection.'); process.exit(1); };
            res.on('close', lost);
            events(res, (event, data) => {
                if (event !== 'endpoint')
                    return pass(data);
                const to = new URL(data, cfg.url);
                if (to.origin !== new URL(cfg.url).origin)
                    return reject(new Error('The service gave an address on another site.')); // the key goes along
                resolve({ close: () => { res.off('close', lost); stream.destroy(); }, send: (m) => { request(to.href, cfg.headers || {}, JSON.stringify(m), (r) => { r.resume(); if ((r.statusCode || 0) > 299)
                        fail(m.method ? m.id : undefined, answer(r.statusCode || 0)); }, (e) => fail(m.method ? m.id : undefined, e.message)); } });
            });
        }, reject);
    });
}
const ready = (async () => {
    try {
        const cfg = await nimbus('/api/hook/connector', { connector });
        return (service = cfg.url ? cfg.type === 'sse' ? await sse(cfg) : web(cfg) : command(cfg));
    }
    catch (e) {
        return `This connector isn’t available: ${text(e)}`;
    }
})();
async function handle(m) {
    const asks = !!m.method && m.id !== undefined;
    if (asks)
        open.add(m.id);
    // Newer tools first ask this to skip the handshake. Saying no keeps to the handshake every server knows.
    if (m.method === 'server/discover')
        return fail(m.id, 'Method not found', -32601);
    const s = await ready;
    if (typeof s === 'string')
        return fail(asks ? m.id : undefined, s);
    if (m.method === 'tools/call') {
        const no = await refused(`mcp__${connector}__${m.params?.name}`, m.params?.arguments ?? {}).catch((e) => `Nimbus: the approval check failed (${text(e)}), so this was not done.`);
        if (no)
            return say(m.id, no);
    }
    s.send(m);
}
const lines = createInterface({ input: process.stdin });
let order = Promise.resolve();
lines.on('line', (l) => {
    let m;
    try {
        m = JSON.parse(l);
    }
    catch {
        return;
    }
    // In order, except that a call waiting for approval must not hold up the others.
    for (const x of [].concat(m))
        order = order.then(() => { const p = handle(x); return x?.method === 'tools/call' ? undefined : p; });
});
lines.on('close', () => quit(0)); // the bot's tool is gone: a call still waiting for approval must not happen later
for (const sig of ['SIGTERM', 'SIGINT'])
    process.on(sig, () => quit(0));
