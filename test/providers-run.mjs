// Generated from src/test/providers-run.mts by npm run build. Edit the TypeScript source.
// End to end: a bot set to OpenAI runs the (fake) Codex CLI and its reply and steps land in the chat.
// Uses a temp server on port 8798 and test/fixtures/fake-codex, so no OpenAI call and no Claude usage.
// The fake is copied to ~/.local/share (which the sandbox shows read-only), so the same bot can also run boxed.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 8798, BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-prov-' + process.pid, HOOK = 'hook-prov-' + process.pid;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-prov-'));
const FAKE_DIR = path.join(os.homedir(), '.local', 'share', `nimbus-test-codex-${process.pid}`);
fs.mkdirSync(FAKE_DIR, { recursive: true });
for (const f of ['fake-codex', 'fake-codex.mjs'])
    fs.copyFileSync(path.join(ROOT, 'test/fixtures', f), path.join(FAKE_DIR, f));
fs.chmodSync(path.join(FAKE_DIR, 'fake-codex'), 0o755);
const FAKE = path.join(FAKE_DIR, 'fake-codex');
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_HOOK_TOKEN: HOOK, NIMBUS_TRUSTED_PROXIES: '', CODEX_BIN: FAKE },
});
let log = '';
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
let cookie = '';
const req = async (method, p, body) => {
    const r = await fetch(BASE + p, { method, redirect: 'manual', headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let json = null;
    try {
        json = JSON.parse(text);
    }
    catch { }
    return { status: r.status, json };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0;
const failed = [];
const ok = (c, msg) => { if (!c)
    throw new Error(msg || 'check failed'); };
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`${msg || 'mismatch'}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
try {
    for (let i = 0; i < 60 && !/Nimbus running/.test(log); i++)
        await sleep(250);
    if (!/Nimbus running/.test(log))
        throw new Error('server did not start:\n' + log);
    const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
    cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    console.log('Provider runs');
    const made = await req('POST', '/api/bots', { name: 'Codex test', provider: 'openai' });
    const botId = made.json.id;
    const thread = `bot:${botId}`;
    try {
        eq((await req('POST', '/api/bots', { name: 'Bad', provider: 'nope' })).status, 500, 'an unknown provider is refused');
        eq(made.json.provider, 'openai', 'the provider is saved on the bot');
        await req('POST', `/api/threads/${encodeURIComponent(thread)}/messages`, { text: 'say hello' });
        let reply = null, trace = null;
        for (let i = 0; i < 120 && !reply; i++) {
            await sleep(250);
            const rows = (await req('GET', `/api/threads/${encodeURIComponent(thread)}/messages`)).json || [];
            reply = rows.find((m) => m.author === String(botId) && m.kind === 'text') || null;
            trace = rows.find((m) => m.kind === 'trace') || null;
        }
        if (!reply)
            throw new Error('no reply from the Codex bot:\n' + log.slice(-800));
        // The prompt Codex gets also carries Nimbus's own context (memory, time), so check the message is in it, not equal to it.
        ok(reply.body.startsWith('Fake Codex got:') && reply.body.includes('say hello'), 'the reply is the Codex message');
        const t = JSON.parse(trace.body);
        eq(t.steps.length, 1, 'one step');
        eq(t.steps[0].tool, 'Bash');
        eq(t.steps[0].state, 'done');
        eq(t.steps[0].out, 'hi\n');
        eq(t.status, 'done', 'the run is done');
        pass++;
        console.log('  ok   the Codex reply and its command step reach the chat');
    }
    catch (e) {
        failed.push('codex run');
        console.log('  FAIL codex run -', e.message);
    }
    // The same bot with "Run in the sandbox" on: Codex runs inside bwrap and can't see the Nimbus code.
    const sb = (await req('GET', '/api/sandbox')).json;
    if (!sb?.works)
        console.log('  skip  sandboxed Codex run: bwrap does not work here');
    else
        try {
            await req('PATCH', `/api/bots/${botId}`, { sandbox: true });
            ok((await req('GET', '/api/sandbox')).json.bots.includes(botId), 'the bot switch turns the sandbox on for this bot');
            const before = ((await req('GET', `/api/threads/${encodeURIComponent(thread)}/messages`)).json || []).filter((m) => m.author === String(botId) && m.kind === 'text').length;
            await req('POST', `/api/threads/${encodeURIComponent(thread)}/messages`, { text: 'boxed hello' });
            let reply = null;
            for (let i = 0; i < 120 && !reply; i++) {
                await sleep(250);
                const rows = ((await req('GET', `/api/threads/${encodeURIComponent(thread)}/messages`)).json || []).filter((m) => m.author === String(botId) && m.kind === 'text');
                if (rows.length > before)
                    reply = rows[rows.length - 1];
            }
            if (!reply)
                throw new Error('no reply from the sandboxed Codex bot:\n' + log.slice(-800));
            ok(reply.body.includes('boxed hello'), 'the sandboxed run got the message');
            ok(reply.body.includes('[can see nimbus code: no]'), 'it ran inside the box: ' + reply.body.slice(-60));
            await req('PATCH', `/api/bots/${botId}`, { sandbox: false });
            eq((await req('GET', '/api/sandbox')).json.setting, 'off', 'turning it off again leaves the setting off');
            pass++;
            console.log('  ok   a sandboxed OpenAI bot runs Codex inside the box');
        }
        catch (e) {
            failed.push('sandboxed codex run');
            console.log('  FAIL sandboxed codex run -', e.message);
        }
}
finally {
    srv.kill();
    fs.rmSync(DATA, { recursive: true, force: true });
    fs.rmSync(FAKE_DIR, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed.length} failed`);
if (failed.length)
    process.exit(1);
