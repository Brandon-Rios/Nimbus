// Generated from src/test/fixtures/fake-mcp-stdio.mts by npm run build. Edit the TypeScript source.
// A stand-in for a stdio MCP server (such as mcp-for-blender): passes each line to the test's fake app over HTTP.
import { createInterface } from 'node:readline';
console.log('plain text before the protocol starts'); // some real servers do this
createInterface({ input: process.stdin }).on('line', async (line) => {
    const r = await fetch(process.argv[2], { method: 'POST', body: line });
    const t = await r.text();
    for (const m of t.matchAll(/^data: (.*)$/gm))
        process.stdout.write(m[1] + '\n');
});
