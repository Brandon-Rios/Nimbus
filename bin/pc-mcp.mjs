#!/usr/bin/env node
// Generated from src/bin/pc-mcp.mts by npm run build. Edit the TypeScript source.
// MCP server for the 3D app plugins: passes each message to Nimbus, which relays it to the app on the user's PC
// (pcapps.js). Started by Claude Code inside a Nimbus run (uses the run's NIMBUS_RUN_ID / NIMBUS_HOOK_TOKEN).
// If the app isn't open yet, or you haven't answered the question on the PC, the bot gets one tool, "connect", that
// says so and tries again. Claude Code drops a server that takes longer than 30 seconds to start.
import http from 'node:http';
import https from 'node:https';
import { createInterface } from 'node:readline';
const app = process.argv[2], { NIMBUS_RUN_ID: runId, NIMBUS_HOOK_TOKEN: token, NIMBUS_URL: base = 'http://127.0.0.1:8787' } = process.env;
if (!app || !runId || !token) {
    console.error('Not inside a Nimbus bot run.');
    process.exit(2);
}
const out = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const open = new Map();
let waiting = 0, ended = false, live = false, reason = '', first = null, joining = null;
const finish = () => { if (ended && !waiting)
    process.exit(0); };
// http.request and not fetch: fetch gives up after five minutes, and a render can take longer.
function send(message) {
    const url = new URL('/api/hook/studio/mcp', base), data = JSON.stringify({ app, message }), id = message.id;
    waiting++;
    return new Promise((resolve, reject) => {
        const req = (url.protocol === 'https:' ? https : http).request(url, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), 'x-nimbus-hook': token } }, (res) => {
            const parts = [];
            res.on('data', (c) => parts.push(c));
            res.on('error', reject);
            res.on('end', () => { try {
                const j = JSON.parse(Buffer.concat(parts).toString('utf8'));
                if (res.statusCode === 200)
                    resolve(j.replies || []);
                else
                    reject(new Error(j.error || 'Nimbus refused'));
            }
            catch {
                reject(new Error('Nimbus sent an unreadable answer'));
            } });
        });
        req.on('error', (e) => reject(new Error('Nimbus isn’t answering: ' + e.message)));
        if (id !== undefined)
            open.set(id, req);
        req.end(data);
    }).finally(() => { open.delete(id); waiting--; setImmediate(finish); });
}
async function join() {
    try {
        const m = (await send({ ...first, id: 'nimbus-join' })).find((x) => x.id === 'nimbus-join');
        if (!m?.result)
            throw new Error(m?.error?.message || 'no answer');
        first.result = m.result;
        await send({ jsonrpc: '2.0', method: 'notifications/initialized' });
        live = true;
        return true;
    }
    catch (e) {
        reason = e.message;
        return false;
    }
}
const joined = () => (joining ||= join().finally(() => { joining = null; }));
const inTime = (ms) => Promise.race([joined(), new Promise((r) => setTimeout(() => { reason ||= 'It is still starting, or the user hasn’t answered the question on the PC yet'; r(false); }, ms))]);
const say = (id, text, isError = false) => out({ id, result: { content: [{ type: 'text', text }], isError } });
async function handle(m) {
    if (m.method === 'initialize') {
        first = { ...m };
        const ok = await inTime(20_000), r = first.result;
        if (!ok)
            joining?.then((late) => { if (late)
                out({ method: 'notifications/tools/list_changed' }); });
        out({ id: m.id, result: { ...(ok ? r : { protocolVersion: m.params?.protocolVersion || '2025-06-18', serverInfo: { name: app, version: '1' } }), capabilities: { ...(ok ? r.capabilities : {}), tools: { listChanged: true } } } });
        return;
    }
    if (m.method === 'notifications/initialized')
        return; // sent when the app itself was reached
    if (m.method === 'ping')
        return out({ id: m.id, result: {} });
    if (!live) {
        if (m.method === 'tools/list')
            return out({ id: m.id, result: { tools: [{ name: 'connect', description: `The app on the user’s PC can’t be reached: ${reason}. Tell the user what to do, then call this to try again. Its real tools appear once it works.`, inputSchema: { type: 'object', properties: {} } }] } });
        if (m.method === 'tools/call') {
            reason = '';
            if (await inTime(300_000)) {
                out({ method: 'notifications/tools/list_changed' });
                return say(m.id, 'Connected. The app’s tools are available now.');
            }
            return say(m.id, `Still not reachable: ${reason}`, true);
        }
        if (m.id !== undefined)
            out({ id: m.id, result: { resources: [], prompts: [], resourceTemplates: [] } });
        return;
    }
    if (m.method === 'tools/call' && m.params?.name === 'connect')
        return say(m.id, 'Connected already.');
    try {
        for (const r of await send(m))
            out(r);
    }
    catch (e) {
        if (m.id !== undefined && !gone.delete(m.id))
            out({ id: m.id, error: { code: -32000, message: e.message } });
    }
}
const gone = new Set();
createInterface({ input: process.stdin }).on('line', (line) => {
    if (!line.trim())
        return;
    let m;
    try {
        m = JSON.parse(line);
    }
    catch {
        return;
    }
    if (m.method === 'notifications/cancelled') {
        const id = m.params?.requestId, r = open.get(id);
        if (r) {
            gone.add(id);
            r.destroy();
        }
        return;
    }
    handle(m);
}).on('close', () => { ended = true; for (const r of open.values())
    r.destroy(); finish(); });
