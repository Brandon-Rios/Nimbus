#!/usr/bin/env node
// Generated from src/test/fixtures/fake-connector-cli.mts by npm run build. Edit the TypeScript source.
// Stands in for the Codex, Antigravity and Grok CLIs in the connector test: finds its connectors where the real one looks
// for them, starts each, calls its "read_note" and "send_note" tools and answers with what came back. Never calls a model.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
const args = process.argv.slice(2), after = (f) => args[args.indexOf(f) + 1];
const kind = args.includes('exec') ? 'codex' : args.includes('stream-json') ? 'gemini' : 'grok';
const list = {};
if (kind === 'codex') {
    for (const a of args) {
        const m = /^mcp_servers\.([\w-]+)\.(\w+)=(.*)$/.exec(a);
        if (m)
            (list[m[1]] ||= {})[m[2]] = JSON.parse(m[3]);
    }
    for (const s of Object.values(list))
        s.env = Object.fromEntries(['PATH', 'HOME', ...s.env_vars].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
}
else if (kind === 'gemini') {
    if (args.includes('--add-dir'))
        Object.assign(list, JSON.parse(fs.readFileSync(path.join(after('--add-dir'), '.agents', 'mcp_config.json'), 'utf8')).mcpServers);
}
else
    for (const m of fs.readFileSync(path.join(process.env.HOME, '.grok', 'config.toml'), 'utf8').matchAll(/\[mcp_servers\.([\w-]+)\]\ncommand = (.*)\nargs = (.*)/g))
        list[m[1]] = { command: JSON.parse(m[2]), args: JSON.parse(m[3]) };
async function use(s) {
    const child = spawn(s.command, s.args, { stdio: ['pipe', 'pipe', 'inherit'], env: s.env || process.env }), waits = new Map();
    let n = 0;
    createInterface({ input: child.stdout }).on('line', (l) => { const m = JSON.parse(l); waits.get(m.id)?.(m); });
    const ask = (method, params = {}) => new Promise((r) => { waits.set(++n, r); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
    const said = (m) => m.error ? 'ERROR ' + m.error.message : m.result.content[0].text;
    await ask('server/discover');
    const hi = await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fake', version: '1' } });
    if (hi.error) {
        child.stdin.end();
        return { error: hi.error.message };
    }
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const tools = (await ask('tools/list')).result.tools.map((t) => t.name);
    // The one that needs approval goes first: the other must not wait for it.
    let order = '';
    const sent = ask('tools/call', { name: 'send_note', arguments: { to: 'sam' } }).then((m) => { order += 's'; return said(m); });
    const read = said(await ask('tools/call', { name: 'read_note', arguments: {} }));
    order += 'r';
    const res = { tools, read, sent: await sent, order };
    child.stdin.end();
    return res;
}
const got = Object.fromEntries(await Promise.all(Object.entries(list).map(async ([id, s]) => [id, await use(s)])));
const text = 'RESULT ' + JSON.stringify({ kind, args: args.join(' '), got });
const lines = { codex: [{ type: 'thread.started', thread_id: 't1' }, { type: 'item.completed', item: { type: 'agent_message', text } }, { type: 'turn.completed', usage: {} }],
    gemini: [{ event: 'step_update', step_update: { step_type: 'agent_response', text_delta: text } }, { event: 'result', result: { status: 'SUCCESS' } }],
    grok: [{ type: 'text', data: text }, { type: 'end', stopReason: 'end_turn', sessionId: 's1' }] }[kind];
for (const l of lines)
    console.log(JSON.stringify(l));
process.exit(0);
