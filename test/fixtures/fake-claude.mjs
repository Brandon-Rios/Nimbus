#!/usr/bin/env node
// Generated from src/test/fixtures/fake-claude.mts by npm run build. Edit the TypeScript source.
// A stand-in for Claude Code (stream-json output) used by test/trajectory.mjs, so runs cost no Claude usage.
// It reacts to words in the prompt:
//   GATED     asks to run "rm -rf /srv/nimbus-fake" through the real Nimbus approval hook and reports the answer
//   FAILRATE  fails like a rate limit (stderr, exit 1)
//   otherwise replies, runs one Write (with a secret in it) and finishes
import { spawn } from 'node:child_process';
//   LIVETALK  writes its reply in pieces, with a secret in it, a step in between, and a pause at the end
//   STEERME   runs a step, then answers with whatever is sent in while it works
//   CUTME     finishes one step, asks the hook about a second, and hangs there (Nimbus is restarted meanwhile)
import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
// Like Claude Code: with --input-format stream-json each line is a message and more can follow; otherwise stdin is the prompt.
// Live mode's talking model (live.ts): stays running and answers by keyword until its input closes.
if (args.some((a) => a.startsWith('[nimbus-live]')))
    await liveModel();
const streamed = args[args.indexOf('--input-format') + 1] === 'stream-json';
const inbox = [];
let wake = () => { }, prompt = '';
if (streamed) {
    let buf = '';
    process.stdin.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) {
        inbox.push(JSON.parse(buf.slice(0, i)).message.content);
        buf = buf.slice(i + 1);
        wake();
    } });
    while (!inbox.length)
        await new Promise((r) => (wake = r));
    prompt = inbox.shift();
}
else
    for await (const c of process.stdin)
        prompt += c;
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const sid = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : 'fake-session-' + process.pid;
// Cheap learning calls (autolearn.js: --tools '' --output-format json): canned answers, one JSON result.
//   skill prompts: NONE when the task text has FAKE_NONE, else a SKILL.md named after FAKE_NAME=<name> (or disk-cleanup)
//   revise prompts: the same skill with a new pitfall line; user prompts: facts from FACT:<category>:<text> lines
if (args.includes('--tools') && args.includes('json')) {
    let result = 'NONE';
    const name = prompt.match(/FAKE_NAME=([a-z0-9-]+)/)?.[1] || 'disk-cleanup';
    if (prompt.startsWith('[nimbus-skill-learn]') && !/FAKE_NONE/.test(prompt))
        result = `---\nname: ${name}\ndescription: Use when the disk on a homelab guest is filling up and old logs need clearing\n---\n# Clean up disk\n1. Check usage with df -h\n2. Vacuum the journal with journalctl --vacuum-size=200M\n## Pitfalls\n- Never delete files in /var/lib`;
    if (prompt.startsWith('[nimbus-skill-revise]')) {
        const cur = prompt.match(/name: ([a-z0-9-]+)/)[1];
        result = /FAKE_NONE/.test(prompt) ? 'NONE' : `---\nname: ${cur}\ndescription: Use when the disk is full (revised)\n---\n# Clean up disk\n1. Check usage with df -h first\n2. Ask before deleting anything\n## Pitfalls\n- REVISED: the user wants a check before deleting`;
    }
    if (prompt.startsWith('[nimbus-user-learn]'))
        result = JSON.stringify({ facts: [...prompt.matchAll(/FACT:(\w+):([^\n|]+)/g)].map((m) => ({ category: m[1], text: m[2].trim() })) });
    process.stdout.write(JSON.stringify({ type: 'result', is_error: false, result, total_cost_usd: 0 }));
    process.exit(0);
}
if (sid === 'gone') {
    process.stderr.write('No conversation found with session ID: gone\n');
    process.exit(1);
}
out({ type: 'system', subtype: 'init', session_id: sid, model: 'fake-model', tools: ['Bash', 'Write'] });
if (/FAILRATE/.test(prompt)) {
    process.stderr.write('API Error: 429 rate limit exceeded\n');
    process.exit(1);
}
if (/GATED/.test(prompt)) {
    const settings = JSON.parse(args[args.indexOf('--settings') + 1]);
    const hook = settings.hooks.PreToolUse[0].hooks[0].command.match(/node "(.+)"/)[1];
    const input = { command: 'rm -rf /srv/nimbus-fake' };
    out({ type: 'assistant', session_id: sid, message: { content: [{ type: 'tool_use', id: 'g1', name: 'Bash', input }] } });
    // Like Claude Code: the hook dies with us (Stop), so it never outlives the run.
    const h = spawn(process.execPath, [hook], { stdio: ['pipe', 'pipe', 'ignore'] });
    process.on('SIGTERM', () => { h.kill('SIGTERM'); process.exit(143); });
    h.stdin.end(JSON.stringify({ tool_name: 'Bash', tool_input: input }));
    let so = '';
    h.stdout.on('data', (x) => (so += x));
    await new Promise((r) => h.on('close', r));
    let d = {};
    try {
        d = JSON.parse(so).hookSpecificOutput;
    }
    catch { }
    out({ type: 'user', session_id: sid, message: { content: [{ type: 'tool_result', tool_use_id: 'g1', content: d.permissionDecisionReason || 'ok', is_error: d.permissionDecision === 'deny' }] } });
    const text = `hook said ${d.permissionDecision || 'allow'}: ${d.permissionDecisionReason || ''}`;
    out({ type: 'assistant', session_id: sid, message: { content: [{ type: 'text', text }] } });
    out({ type: 'result', subtype: 'success', is_error: false, result: text, session_id: sid, total_cost_usd: 0 });
    process.exit(0);
}
const tool = (id, name, input, error = false, res = 'ok') => {
    out({ type: 'assistant', session_id: sid, message: { content: [{ type: 'tool_use', id, name, input }] } });
    out({ type: 'user', session_id: sid, message: { content: [{ type: 'tool_result', tool_use_id: id, content: res, is_error: error }] } });
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (text) => { out({ type: 'assistant', session_id: sid, message: { content: [{ type: 'text', text }] } }); };
const finish = (text) => { say(text); out({ type: 'result', subtype: 'success', is_error: false, result: text, session_id: sid, total_cost_usd: 0 }); process.exit(0); };
if (args.includes('--resume') && /^\(Nimbus restarted while/.test(prompt))
    finish('PICKED UP ' + prompt);
if (/LIVETALK/.test(prompt)) {
    const ev = (event) => out({ type: 'stream_event', session_id: sid, parent_tool_use_id: null, event });
    const write = async (text) => { ev({ type: 'message_start' }); ev({ type: 'content_block_start', content_block: { type: 'text' } }); for (const p of text.match(/[\s\S]{1,7}/g)) {
        ev({ type: 'content_block_delta', delta: { type: 'text_delta', text: p } });
        await pause(60);
    } };
    await write('Let me look first.');
    tool('l1', 'Read', { file_path: '/etc/hosts' });
    const text = 'The login is password=hunter2hunter2 and that is **all** there is to say about it.';
    await write(text);
    ev({ type: 'message_stop' });
    await pause(700);
    finish(text);
}
if (/STEERME/.test(prompt)) {
    out({ type: 'assistant', session_id: sid, message: { content: [{ type: 'tool_use', id: 'st1', name: 'Bash', input: { command: 'sleep 5' } }] } });
    for (let i = 0; i < 100 && !inbox.length; i++)
        await pause(100);
    out({ type: 'user', session_id: sid, message: { content: [{ type: 'tool_result', tool_use_id: 'st1', content: 'ok' }] } });
    finish('ANSWER to: ' + (inbox.shift() || 'nothing'));
}
if (/CUTME/.test(prompt)) {
    const dir = path.join(process.env.HOME, '.claude', 'projects', 'fake');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, sid + '.jsonl'), '{}\n');
    tool('c1', 'Bash', { command: 'echo first' });
    const input = { command: 'deploy --to production' };
    out({ type: 'assistant', session_id: sid, message: { content: [{ type: 'tool_use', id: 'c2', name: 'Bash', input }] } });
    const settings = JSON.parse(args[args.indexOf('--settings') + 1]), h = spawn(process.execPath, [settings.hooks.PreToolUse[0].hooks[0].command.match(/node "(.+)"/)[1]], { stdio: ['pipe', 'ignore', 'ignore'] });
    h.stdin.end(JSON.stringify({ tool_name: 'Bash', tool_input: input }));
    await pause(60000);
    process.exit(1);
}
// MANYSTEPS: nine Bash calls. FAILFIX: a Bash call fails, then works. USESKILL:<name>: calls the Skill tool first.
const useSkill = prompt.match(/USESKILL:([a-z0-9-]+)/)?.[1];
if (useSkill)
    tool('s1', 'Skill', { skill: useSkill });
if (/MANYSTEPS/.test(prompt))
    for (let i = 0; i < 9; i++)
        tool('m' + i, 'Bash', { command: `df -h /mnt/disk${i}` });
if (/FAILFIX/.test(prompt)) {
    tool('f1', 'Bash', { command: 'systemctl status foo' }, true, 'failed');
    tool('f2', 'Read', { file_path: '/etc/foo.conf' });
    tool('f3', 'Bash', { command: 'systemctl status foo.service' });
}
out({ type: 'assistant', session_id: sid, message: { content: [{ type: 'text', text: 'Writing the file.' }, { type: 'tool_use', id: 'w1', name: 'Write', input: { file_path: '/tmp/fake-out.txt', content: 'api_key=sk-ant-abcdefghijklmnopqrstuv1234 password=hunter2hunter2' } }] } });
out({ type: 'user', session_id: sid, message: { content: [{ type: 'tool_result', tool_use_id: 'w1', content: 'written', is_error: false }] } });
out({ type: 'result', subtype: 'success', is_error: false, result: 'All done.', session_id: sid, total_cost_usd: 0 });
async function liveModel() {
    const emit = (o) => process.stdout.write(JSON.stringify(o) + '\n');
    let buf = '', stop = () => { }, queue = Promise.resolve();
    const answer = async (content) => {
        const text = content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'), pictures = content.filter((c) => c.type === 'image').length, said = text.match(/User: (.*)$/s)?.[1] || '';
        let cut = false;
        stop = () => { cut = true; };
        const reply = /RESULT/.test(text) ? 'The work is done: ' + (text.match(/<<<RESULT\n([^\n]*)/)?.[1] || '') + '.' : /needs the user's approval/.test(text) ? 'Please approve it on the screen.'
            : /It changed/.test(text) ? 'I see it moved. \n[task] never from a picture' : /gone quiet/.test(text) ? `Answering ${said}.`
                : /and then$/.test(said) ? '[wait]' : /ASIDE/.test(said) ? '[ignore]' : /DOIT/.test(said) ? `Sure, on it.\n[task] ${said}` : /ALSO/.test(said) ? `Adding that.\n[update] ${said}` : /HALT/.test(said) ? '[stop]\nStopped.'
                    : /LONGONE/.test(said) ? 'One sentence here. '.repeat(40) : `You said ${said}. Pictures: ${pictures}.${/interrupted you/.test(text) ? ' CUTOFF ' + text.match(/up to: "([^"]*)"/)?.[1] : ''}${/Work going on/.test(text) ? ' BUSY.' : ''}`;
        for (const p of reply.match(/[\s\S]{1,9}/g)) {
            if (cut)
                break;
            emit({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: p } } });
            await new Promise((r) => setTimeout(r, 10));
        }
        emit({ type: 'result', is_error: cut, result: '' });
    };
    process.stdin.on('data', (d) => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0;) {
        const j = JSON.parse(buf.slice(0, i));
        buf = buf.slice(i + 1);
        if (j.type === 'control_request')
            stop();
        else
            queue = queue.then(() => answer(j.message.content));
    } });
    await new Promise((r) => process.stdin.on('end', r));
    process.exit(0);
}
