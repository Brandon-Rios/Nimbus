// Generated from src/test/sandbox-closed.mts by npm run build. Edit the TypeScript source.
// Fails closed: a bot set to the sandbox doesn't run when bwrap doesn't work (here NIMBUS_BWRAP=/bin/false),
// and the chat says why. Temp server on port 8797, empty data, no Claude.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 8797, BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-sbx-' + process.pid;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-sbx-closed-'));
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_HOOK_TOKEN: 'hook-sbx-' + process.pid, NIMBUS_TRUSTED_PROXIES: '', NIMBUS_BWRAP: '/bin/false', CLAUDE_BIN: '/bin/false' },
});
let log = '';
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
let cookie = '';
const req = async (method, p, body) => {
    const r = await fetch(BASE + p, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    try {
        return await r.json();
    }
    catch {
        return null;
    }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0;
const failed = [];
try {
    for (let i = 0; i < 60 && !/Nimbus running/.test(log); i++)
        await sleep(250);
    if (!/Nimbus running/.test(log))
        throw new Error('server did not start:\n' + log);
    const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
    cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    console.log('Sandbox fails closed');
    try {
        const bot = await req('POST', '/api/bots', { name: 'Boxed', sandbox: true });
        const sb = await req('GET', '/api/sandbox');
        if (sb.works)
            throw new Error('bwrap should not work with /bin/false');
        if (!sb.bots.includes(bot.id))
            throw new Error('the new bot should be set to the sandbox');
        const thread = encodeURIComponent(`bot:${bot.id}`);
        await req('POST', `/api/threads/${thread}/messages`, { text: 'hello' });
        let note = null;
        for (let i = 0; i < 40 && !note; i++) {
            await sleep(250);
            note = ((await req('GET', `/api/threads/${thread}/messages`)) || []).find((m) => m.kind === 'note' && /sandbox/.test(m.body)) || null;
        }
        if (!note)
            throw new Error('no note saying the sandbox stopped the run');
        const runs = (await req('GET', `/api/bots/${bot.id}/runs`)) || [];
        if (Array.isArray(runs) && runs.some((r) => r.status === 'running' || r.status === 'done'))
            throw new Error('the bot ran anyway');
        pass++;
        console.log('  ok   a sandboxed bot does not run without a working bwrap, and the chat says why');
    }
    catch (e) {
        failed.push('fails closed');
        console.log('  FAIL fails closed -', e.message);
    }
}
finally {
    srv.kill();
    fs.rmSync(DATA, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed.length} failed`);
if (failed.length)
    process.exit(1);
