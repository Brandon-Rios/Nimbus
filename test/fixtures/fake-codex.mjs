// Generated from src/test/fixtures/fake-codex.mts by npm run build. Edit the TypeScript source.
// Stands in for the Codex CLI in tests: same flags, recorded JSON lines. Never calls OpenAI.
import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
// Says whether it can see the Nimbus code, so the sandbox test can tell it ran inside the box.
const seesCode = fs.existsSync(path.join(process.env.HOME || '', 'nimbus', 'server.js'));
if (args[0] === 'login' && args[1] === 'status') {
    console.log('Logged in using ChatGPT');
    process.exit(0);
}
let prompt = '';
process.stdin.on('data', (d) => (prompt += d));
process.stdin.on('end', () => {
    const out = [
        { type: 'thread.started', thread_id: 't1' },
        { type: 'turn.started' },
        { type: 'item.started', item: { id: 'c1', type: 'command_execution', command: 'echo hi', status: 'in_progress' } },
        { type: 'item.completed', item: { id: 'c1', type: 'command_execution', command: 'echo hi', aggregated_output: 'hi\n', exit_code: 0, status: 'completed' } },
        { type: 'item.completed', item: { id: 'm1', type: 'agent_message', text: `Fake Codex got: ${prompt.trim()} [can see nimbus code: ${seesCode ? 'yes' : 'no'}]` } },
        { type: 'turn.completed', usage: { input_tokens: 11, output_tokens: 5 } },
    ];
    for (const e of out)
        console.log(JSON.stringify(e));
});
