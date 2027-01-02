// Generated from src/test/switch-provider.mts by npm run build. Edit the TypeScript source.
// Switching a bot to another AI account in the middle of a chat: the next one knows what was said, each tool resumes its
// own conversation, and starting fresh forgets all of them. Uses fake claude and codex tools on port 8841, so no AI usage.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 8841, BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-switch-' + process.pid;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-switch-'));
const LOG = path.join(DATA, 'calls.jsonl');
// Both fakes write down what they were given and answer "<tool> answer <n>".
const fake = (name, body) => {
    const f = path.join(DATA, name);
    fs.writeFileSync(f, `#!${process.execPath}
const fs = require('fs'), args = process.argv.slice(2); let input = '';
const save = (resume) => fs.appendFileSync(${JSON.stringify(LOG)}, JSON.stringify({ tool: ${JSON.stringify(name)}, resume, input, model: args[args.indexOf(${JSON.stringify(name === 'codex' ? '-m' : '--model')}) + 1] }) + '\\n');
const count = () => fs.readFileSync(${JSON.stringify(LOG)}, 'utf8').trim().split('\\n').length;
const say = (o) => console.log(JSON.stringify(o));
// Claude gets its message as a line of JSON and answers while stdin is still open; Codex reads to the end.
let ran = false; const lines = args.includes('--input-format'), run = () => { if (ran) return; ran = true; ${body} };
process.stdin.on('data', (d) => { input += d; if (lines && !ran && input.includes('\\n')) { input = JSON.parse(input.split('\\n')[0]).message.content; run(); } }).on('end', run);
`, { mode: 0o755 });
    return f;
};
const claude = fake('claude', `if (!args.includes('--resume') && !args.includes('-p')) return; const i = args.indexOf('--resume'); save(i < 0 ? '' : args[i + 1]);
  say({ type: 'system', subtype: 'init', session_id: 'claude-1', model: 'x' });
  say({ type: 'result', subtype: 'success', is_error: false, result: 'claude answer ' + count(), session_id: 'claude-1', total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 } });`);
const codex = fake('codex', `const gone = ${JSON.stringify(path.join(DATA, 'codex-signed-out'))}; if (args[0] === 'logout') return fs.writeFileSync(gone, ''); if (args[0] !== 'exec') { console.log(fs.existsSync(gone) ? 'Not logged in' : 'Logged in using ChatGPT'); return; } save(args[1] === 'resume' ? args[args.length - 2] : '');
  if (/break now/.test(input)) { say({ type: 'turn.failed', error: { message: 'no such conversation' } }); process.exit(1); }
  say({ type: 'thread.started', thread_id: 'codex-1' });
  say({ type: 'item.completed', item: { id: 'm', type: 'agent_message', text: 'codex answer ' + count() } });
  say({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } });`);
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, HOME: DATA, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_TRUSTED_PROXIES: '', CODEX_BIN: codex, CLAUDE_BIN: claude },
});
let log = '';
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
let cookie = '';
const req = async (method, p, body) => {
    const r = await fetch(BASE + p, { method, redirect: 'manual', headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await r.text();
    try {
        return JSON.parse(text);
    }
    catch {
        return null;
    }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
const ok = (c, msg) => { if (!c)
    throw new Error(msg || 'check failed'); };
try {
    for (let i = 0; i < 120 && !/Nimbus running/.test(log); i++)
        await sleep(250);
    if (!/Nimbus running/.test(log))
        throw new Error('server did not start:\n' + log);
    const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
    cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    const bot = await req('POST', '/api/bots', { name: 'Switcher' }), thread = `bot:${bot.id}`, msgs = `/api/threads/${encodeURIComponent(thread)}/messages`;
    const calls = () => { try {
        return fs.readFileSync(LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((c) => !c.input.includes('/context') && !c.input.startsWith('[nimbus-'));
    }
    catch {
        return [];
    } };
    // Sends a message, waits for the answer, and returns what the tool was given.
    const send = async (text) => {
        const rows = async () => ((await req('GET', msgs)) || []).filter((m) => m.author === String(bot.id) && ['text', 'error'].includes(m.kind)).length;
        const before = await rows();
        await req('POST', msgs, { text });
        for (let i = 0; i < 120 && await rows() === before; i++)
            await sleep(150);
        await sleep(200);
        const c = calls().filter((x) => x.input.includes(text)).pop();
        if (!c)
            throw new Error(`no run for "${text}"\n` + log.slice(-600));
        return c;
    };
    const to = (provider, model) => req('PATCH', `/api/bots/${bot.id}`, { provider, ...(model === undefined ? {} : { model }) });
    console.log('Switching provider mid-chat');
    await test('one provider: no recap, and it resumes', async () => {
        const a = await send('my cat is called Biscuit'), b = await send('second question');
        ok(a.tool === 'claude' && !a.resume && !a.input.includes('<chat_so_far>'), 'a new chat has no recap');
        ok(b.resume === 'claude-1' && !b.input.includes('<chat_so_far>'), 'the next message resumes without a recap');
    });
    await test('switching gives the new provider the chat so far', async () => {
        await to('openai', 'gpt-x');
        const c = await send('what is my cat called');
        ok(c.tool === 'codex' && c.model === 'gpt-x' && !c.resume, 'codex answers on the picked model: ' + JSON.stringify(c).slice(0, 200));
        ok(/<chat_so_far>[^]*User: my cat is called Biscuit[^]*You: claude answer[^]*<\/chat_so_far>/.test(c.input), 'it gets both sides of the chat');
        ok(c.input.split('what is my cat called').length === 2, 'the new message is not repeated in the recap');
    });
    await test('it then continues its own conversation', async () => {
        const c = await send('and my dog is called Waffle');
        ok(c.resume === 'codex-1' && !c.input.includes('<chat_so_far>'), 'codex resumes, no recap: ' + JSON.stringify(c).slice(0, 700));
    });
    await test('switching back passes on only what was missed', async () => {
        const saved = await to('claude');
        ok(saved.model === '', 'a model name does not follow the bot to another provider');
        const c = await send('what is my dog called');
        ok(c.tool === 'claude' && c.resume === 'claude-1', 'claude resumes its own conversation');
        ok(/<chat_so_far>[^]*Waffle[^]*codex answer/.test(c.input) && !c.input.split('</chat_so_far>')[0].split('<chat_so_far>')[1].includes('called Biscuit'), 'only the part it missed');
        ok(!(await send('thanks')).input.includes('<chat_so_far>'), 'told once');
    });
    await test('a failed resume starts over with the chat so far', async () => {
        await to('openai');
        await send('break now please');
        const c = await send('still there');
        ok(!c.resume && c.input.includes('Waffle'), 'a new conversation that knows the chat');
    });
    await test('starting fresh forgets every provider’s conversation', async () => {
        await req('POST', `/api/bots/${bot.id}/reset`, { thread });
        const c = await send('hello again openai');
        ok(!c.resume && !c.input.includes('<chat_so_far>'), 'codex starts clean');
        await to('claude');
        const d = await send('hello again claude');
        ok(!d.resume && d.input.includes('hello again openai') && !/<chat_so_far>[^]*Waffle[^]*<\/chat_so_far>/.test(d.input), 'claude gets only what came after');
    });
    await test('disconnecting signs out and moves its bots to Claude', async () => {
        await to('openai', 'gpt-x');
        fs.mkdirSync(path.join(DATA, '.claude'), { recursive: true });
        fs.writeFileSync(path.join(DATA, '.claude', '.credentials.json'), '{}');
        const r = await req('DELETE', '/api/providers/openai/login', {});
        ok(r.signedIn === false && r.moved.join() === 'Switcher', JSON.stringify(r));
        const b = (await req('GET', '/api/state')).bots.find((x) => x.id === bot.id);
        ok(b.provider === 'claude' && b.model === '', 'the bot is on Claude: ' + b.provider);
        ok((await send('are you there')).tool === 'claude', 'and it still answers');
    });
}
finally {
    srv.kill();
    await sleep(300);
    fs.rmSync(DATA, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed.length} failed`);
if (failed.length)
    process.exit(1);
