#!/usr/bin/env node
// Generated from src/test/fixtures/fake-claude.mts by npm run build. Edit the TypeScript source.
// A stand-in for Claude Code (stream-json output) used by test/trajectory.mjs, so runs cost no Claude usage.
// It reacts to words in the prompt:
//   GATED     asks to run "rm -rf /srv/nimbus-fake" through the real Nimbus approval hook and reports the answer
//   FAILRATE  fails like a rate limit (stderr, exit 1)
//   otherwise replies, runs one Write (with a secret in it) and finishes
import { spawn } from 'node:child_process';
let prompt = '';
for await (const c of process.stdin)
    prompt += c;
const args = process.argv.slice(2);
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const sid = 'fake-session-' + process.pid;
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
// MANYSTEPS: nine Bash calls. FAILFIX: a Bash call fails, then works. USESKILL:<name>: calls the Skill tool first.
const tool = (id, name, input, error = false, res = 'ok') => {
    out({ type: 'assistant', session_id: sid, message: { content: [{ type: 'tool_use', id, name, input }] } });
    out({ type: 'user', session_id: sid, message: { content: [{ type: 'tool_result', tool_use_id: id, content: res, is_error: error }] } });
};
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
