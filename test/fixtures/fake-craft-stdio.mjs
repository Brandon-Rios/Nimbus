// Generated from src/test/fixtures/fake-craft-stdio.mts by npm run build. Edit the TypeScript source.
// A stand-in for an ArtCraft helper ("gridcraft-cli mcp"): answers every call with how it was started and what it was sent.
import { createInterface } from 'node:readline';
const say = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
createInterface({ input: process.stdin }).on('line', (line) => {
    const m = JSON.parse(line);
    if (m.id === undefined)
        return;
    if (m.method === 'initialize')
        return say(m.id, { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fake' }, instructions: 'Fake app.' });
    if (m.method === 'tools/list')
        return say(m.id, { tools: [{ name: 'save_workbook', inputSchema: { type: 'object' } }] });
    say(m.id, { content: [{ type: 'text', text: JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), ran: m.params.name }) }] });
});
