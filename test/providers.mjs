// Generated from src/test/providers.mts by npm run build. Edit the TypeScript source.
// Provider adapters (providers.js): the command each provider's own CLI is run with, and what its JSON lines mean.
// Pure: no processes, no network. Expected values are the recorded output shapes written out by hand.
import { parseSignInText } from '../signin.js';
import { buildCommand, parseLine, providerIds, PROVIDERS, signedInFromStatus, createProviderReader } from '../providers.js';
let pass = 0;
const failed = [];
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`${msg || 'mismatch'}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
function test(name, fn) { try {
    fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    failed.push(name);
    console.log('  FAIL', name, '-', e.message);
} }
console.log('Providers');
test('the providers are registered, Claude first, Local next', () => {
    eq(providerIds(), ['claude', 'local', 'openai', 'gemini', 'grok']);
    eq(PROVIDERS.openai.name.length > 0, true, 'openai has a name');
});
test('Codex runs non-interactively, JSON out, prompt on stdin, in the bot folder', () => {
    const c = buildCommand('openai', { prompt: 'hi', cwd: '/tmp/bot' });
    eq(c.args.slice(0, 2), ['exec', '--json'], 'subcommand');
    eq(c.args.includes('-'), true, 'reads the prompt from stdin');
    eq(c.args[c.args.indexOf('-C') + 1], '/tmp/bot', 'working folder');
    eq(c.args[c.args.indexOf('-s') + 1], 'workspace-write', 'sandbox mode');
    eq(c.stdin, 'hi', 'prompt goes to stdin');
});
test('Codex passes the model when a bot picks one', () => {
    const c = buildCommand('openai', { prompt: 'x', cwd: '/tmp/bot', model: 'gpt-5' });
    eq(c.args[c.args.indexOf('-m') + 1], 'gpt-5');
});
test('Gemini runs through Antigravity headless with stream JSON, resuming its conversation', () => {
    const c = buildCommand('gemini', { prompt: 'hi', cwd: '/tmp/bot', model: 'gemini-2.5-pro', resume: 'conv-1' });
    eq(c.args[c.args.indexOf('--output-format') + 1], 'stream-json');
    eq(c.args[c.args.indexOf('-p') + 1], 'hi', 'prompt');
    eq(c.args[c.args.indexOf('--conversation') + 1], 'conv-1');
    eq(c.args.includes('--mode'), false, 'default mode');
    eq(c.args.includes('--disable-slash-commands'), false, 'that flag would switch plan mode off');
    eq(c.args.includes('--model'), false, 'an old Gemini CLI model id falls back to the default');
});
test('Grok runs headless with streaming JSON, resuming its session', () => {
    const c = buildCommand('grok', { prompt: '-hi', cwd: '/tmp/bot', model: 'grok-4.6', resume: 's-1', boxed: true });
    eq(c.args[c.args.indexOf('--output-format') + 1], 'streaming-json');
    eq(c.args.at(-1), '--single=-hi', 'a message starting with "-" stays a message');
    eq(c.args[c.args.indexOf('--resume') + 1], 's-1');
    eq(c.args[c.args.indexOf('-m') + 1], 'grok-4.6');
    eq(c.args.includes('--always-approve'), true);
    eq(c.args.includes('--sandbox'), false, 'already in the box');
});
test('Grok never runs unconfined: without the box it uses its own sandbox', () => {
    const c = buildCommand('grok', { prompt: 'x', cwd: '/tmp/bot' });
    eq(c.args[c.args.indexOf('--sandbox') + 1], 'workspace');
});
test('Claude is not built here (runner.js still owns it)', () => {
    let threw = false;
    try {
        buildCommand('claude', { prompt: 'x', cwd: '/tmp' });
    }
    catch {
        threw = true;
    }
    eq(threw, true);
});
test('Codex: a reply becomes a text event', () => {
    const ev = parseLine('openai', '{"type":"item.completed","item":{"id":"i1","type":"agent_message","text":"Hello"}}');
    eq(ev, [{ kind: 'text', text: 'Hello' }]);
});
test('Codex: a shell command becomes a Bash tool event, and its result', () => {
    const start = parseLine('openai', '{"type":"item.started","item":{"id":"c1","type":"command_execution","command":"ls -la","status":"in_progress"}}');
    eq(start, [{ kind: 'tool', id: 'c1', name: 'Bash', input: { command: 'ls -la' } }]);
    const done = parseLine('openai', '{"type":"item.completed","item":{"id":"c1","type":"command_execution","command":"ls -la","aggregated_output":"total 0\\n","exit_code":0,"status":"completed"}}');
    eq(done, [{ kind: 'tool_result', id: 'c1', ok: true, text: 'total 0\n' }]);
});
test('Codex: turn end is a done event with token counts', () => {
    const ev = parseLine('openai', '{"type":"turn.completed","usage":{"input_tokens":120,"output_tokens":34}}');
    eq(ev, [{ kind: 'done', ok: true, usage: { input: 120, output: 34 } }]);
});
test('Codex: a failed turn or an error line is an error event', () => {
    eq(parseLine('openai', '{"type":"turn.failed","error":{"message":"quota exceeded"}}'), [{ kind: 'error', message: 'quota exceeded' }]);
    eq(parseLine('openai', '{"type":"error","message":"Reconnecting... 2/5"}'), [{ kind: 'error', message: 'Reconnecting... 2/5' }]);
});
test('Codex: session start gives its id (where images are saved); turn start is ignored', () => {
    eq(parseLine('openai', '{"type":"thread.started","thread_id":"t1"}'), [{ kind: 'session', id: 't1' }]);
    eq(parseLine('openai', '{"type":"turn.started"}'), []);
});
test('Gemini: the init event carries the conversation to resume', () => {
    eq(parseLine('gemini', '{"event":"init","conversation_id":"c1","init":{"cwd":"/tmp"}}'), [{ kind: 'session', id: 'c1' }]);
});
test('Gemini: text arrives in pieces on agent_response steps', () => {
    eq(parseLine('gemini', '{"event":"step_update","step_update":{"conversation_id":"c1","step_index":1,"state":"ACTIVE","step_type":"agent_response","text_delta":"PO"}}'), [{ kind: 'text', text: 'PO' }]);
    eq(parseLine('gemini', '{"event":"step_update","step_update":{"conversation_id":"c1","step_index":0,"state":"DONE","step_type":"user_input"}}'), []);
});
test('Gemini: a tool step, and a refused one', () => {
    eq(parseLine('gemini', '{"event":"step_update","step_update":{"conversation_id":"c1","step_index":2,"state":"DONE","step_type":"tool","tool_name":"run_command","tool_info":{"name":"run_command","parameters":{"CommandLine":"pwd"}}}}'), [{ kind: 'tool', id: 'c1:2', name: 'Bash', input: { command: 'pwd' } }, { kind: 'tool_result', id: 'c1:2', ok: true, text: '' }]);
    const ev = parseLine('gemini', '{"event":"step_update","step_update":{"conversation_id":"c1","step_index":3,"state":"ERROR","step_type":"tool","tool_name":"write_file","tool_info":{"name":"write_file","parameters":{"Path":"/x"},"error":{"message":"denied"}}}}');
    eq(ev[0].kind === 'tool' && ev[0].name, 'Write');
    eq(ev[1], { kind: 'tool_result', id: 'c1:3', ok: false, text: 'denied' });
});
test('Gemini: the result is the done event with token counts', () => {
    eq(parseLine('gemini', '{"event":"result","result":{"status":"SUCCESS","response":"PONG","usage":{"input_tokens":80,"output_tokens":12}}}'), [{ kind: 'done', ok: true, usage: { input: 80, output: 12 } }]);
    eq(parseLine('gemini', '{"event":"result","result":{"status":"ERROR","error":"Rate limit hit"}}')[1], { kind: 'error', message: 'Rate limit hit' });
});
test('Gemini: the reader shows each tool once and joins the text pieces', () => {
    const trace = { steps: [] }, r = createProviderReader('gemini', trace);
    const step = (o) => JSON.stringify({ event: 'step_update', step_update: { conversation_id: 'c1', ...o } }) + '\n';
    const tool = { step_type: 'tool', tool_name: 'run_command', tool_info: { name: 'run_command', parameters: { CommandLine: 'ls' } } };
    r.feed(step({ step_index: 1, state: 'ACTIVE', ...tool }) + step({ step_index: 1, state: 'DONE', ...tool }));
    r.feed(step({ step_index: 2, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'PO' }) + step({ step_index: 2, state: 'DONE', step_type: 'agent_response', text_delta: 'NG' }));
    eq(r.result.finalText, 'PONG');
    eq(trace.steps.length, 1, 'each tool shows once');
    eq([trace.steps[0].cmd, trace.steps[0].state], ['ls', 'done']);
});
// Recorded from grok 1.0.122.
const GROK = [
    '{"type":"text","data":"Let me "}', '{"type":"text","data":"look."}',
    '{"type":"tool_call","toolCallId":"g1","title":"run_terminal_command","kind":"execute","status":"pending","toolName":"run_terminal_command","rawInput":{"command":"pwd","description":"try"},"content":[],"locations":[]}',
    '{"type":"tool_call_update","toolCallId":"g1","status":null,"content":[{"type":"content","content":{"type":"text","text":"try"}}],"rawOutput":null,"locations":[]}',
    '{"type":"tool_call_update","toolCallId":"g1","status":"completed","content":[{"type":"content","content":{"type":"text","text":"/tmp\\n"}}],"rawOutput":{"type":"Bash","exit_code":0},"locations":[]}',
    '{"type":"tool_call","toolCallId":"g2","toolName":"read_file","status":"pending","rawInput":{"target_file":"AGENTS.md"}}',
    '{"type":"tool_call_update","toolCallId":"g2","status":"failed","content":[{"type":"content","content":{"type":"text","text":"no such file"}}],"rawOutput":null}',
    '{"type":"text","data":"All "}', '{"type":"text","data":"done."}',
    '{"type":"end","stopReason":"end_turn","sessionId":"s1","usage":{"input_tokens":60,"cache_read_input_tokens":40,"cache_creation_input_tokens":0,"output_tokens":5}}',
];
test('Grok: a whole run fills the steps, the text, the tokens and the session', () => {
    const trace = { steps: [] }, r = createProviderReader('grok', trace);
    r.feed(GROK.join('\n') + '\n');
    eq(r.result.finalText, 'Let me look.\n\nAll done.');
    eq([r.result.providerSession, r.result.isError], ['s1', false]);
    eq(trace.steps.map((s) => [s.tool, s.state]), [['Bash', 'done'], ['Read', 'error']]);
    eq([trace.steps[0].cmd, trace.steps[0].out, trace.steps[1].text.includes('AGENTS.md')], ['pwd', '/tmp\n', true]);
    eq(trace.tokens, { in: 100, out: 5 }, 'cached input counts');
});
test('Grok: a command that exits with an error is a failed step; an early stop and an error are errors', () => {
    eq(parseLine('grok', '{"type":"tool_call_update","toolCallId":"g","status":"completed","content":[],"rawOutput":{"type":"Bash","exit_code":1}}'), [{ kind: 'tool_result', id: 'g', ok: false, text: '' }]);
    eq(parseLine('grok', '{"type":"end","stopReason":"max_tokens","sessionId":"s"}').map((e) => e.kind), ['session', 'done', 'error']);
    eq(parseLine('grok', '{"type":"error","message":"Not signed in."}'), [{ kind: 'error', message: 'Not signed in.' }]);
    eq(parseLine('grok', '{"type":"thought","data":"hm"}'), []);
});
test('unknown events and non-JSON lines are ignored, never thrown', () => {
    eq(parseLine('openai', '{"type":"something.new"}'), []);
    eq(parseLine('gemini', 'not json at all'), []);
    eq(parseLine('openai', ''), []);
});
test('sign-in: "Not logged in" is signed out, "Logged in using ChatGPT" is signed in', () => {
    eq(signedInFromStatus('Not logged in'), false);
    eq(signedInFromStatus('Logged in using ChatGPT'), true);
    eq(signedInFromStatus(''), false);
});
test('reader: a Codex run fills the trace steps and the final text, across split chunks', () => {
    const trace = { steps: [] };
    let changes = 0;
    const r = createProviderReader('openai', trace, { onChange: () => changes++ });
    const lines = [
        '{"type":"thread.started","thread_id":"t1"}',
        '{"type":"item.started","item":{"id":"c1","type":"command_execution","command":"ls","status":"in_progress"}}',
        '{"type":"item.completed","item":{"id":"c1","type":"command_execution","command":"ls","aggregated_output":"a.txt\\n","exit_code":0}}',
        '{"type":"item.completed","item":{"id":"m1","type":"agent_message","text":"Found one file."}}',
        '{"type":"turn.completed","usage":{"input_tokens":10,"output_tokens":3}}',
    ].join('\n') + '\n';
    r.feed(lines.slice(0, 40));
    r.feed(lines.slice(40));
    eq(trace.steps.length, 1, 'one step');
    eq(trace.steps[0].tool, 'Bash');
    eq(trace.steps[0].text, 'Bash(ls)');
    eq(trace.steps[0].state, 'done');
    eq(trace.steps[0].out, 'a.txt\n');
    eq(r.result.finalText, 'Found one file.');
    eq(r.result.isError, false);
    eq(r.result.sessionId, null, 'no resume for providers');
    eq(changes > 0, true, 'the trace is saved as it changes');
});
test('reader: a failed command is an error step; a turn failure is an error result', () => {
    const trace = { steps: [] };
    const r = createProviderReader('gemini', trace, {});
    r.feed('{"event":"step_update","step_update":{"conversation_id":"c1","step_index":1,"state":"ERROR","step_type":"tool","tool_name":"run_command","tool_info":{"name":"run_command","parameters":{"CommandLine":"false"},"error":{"message":"exit 1"}}}}\n');
    r.feed('{"event":"result","result":{"status":"ERROR","error":"Rate limit hit"}}\n');
    eq(trace.steps[0].state, 'error');
    eq(r.result.isError, true);
    eq(r.result.finalText, 'Rate limit hit', 'the error text is the reply when there is no text');
});
test('sign-in: the Codex device code page gives the link and the code', () => {
    const out = '\x1b[94mhttps://auth.openai.com/codex/device\x1b[0m\n   \x1b[94mA4YX-G4V7A\x1b[0m\n';
    eq(parseSignInText(out), { url: 'https://auth.openai.com/codex/device', code: 'A4YX-G4V7A', asksCode: false });
});
test('sign-in: the Grok page gives the link and the code', () => {
    const out = 'To sign in, open this URL in your browser:\n\n  https://accounts.x.ai/oauth2/device?user_code=929A-8MW2\n\nConfirm this code in your browser:\n\n  929A-8MW2\n';
    eq(parseSignInText(out), { url: 'https://accounts.x.ai/oauth2/device?user_code=929A-8MW2', code: '929A-8MW2', asksCode: false });
});
test('sign-in: the Gemini page gives the link and asks for the pasted code', () => {
    const out = 'Please visit the following URL to authorize the application:\nhttps://accounts.google.com/o/oauth2/v2/auth?client_id=x&state=y\nEnter the authorization code: ';
    const p = parseSignInText(out);
    eq(p.url.startsWith('https://accounts.google.com/'), true, 'google link');
    eq(p.asksCode, true, 'asks for the code');
    eq(p.code, null, 'no device code');
});
console.log(`\n${pass} passed, ${failed.length} failed`);
if (failed.length) {
    console.log('failed:', failed.join(', '));
    process.exit(1);
}
