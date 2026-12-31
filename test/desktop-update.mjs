// Generated from src/test/desktop-update.mts by npm run build. Edit the TypeScript source.
// The Windows app's own updater (desktop/Updater.cs) against a stand-in server. Needs that code built first, and is skipped without it:
//   dotnet build desktop/update-test -o /tmp/ut && NIMBUS_UPDATER=/tmp/ut/UpdateTest.dll node test/desktop-update.mjs
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
const DLL = process.env.NIMBUS_UPDATER;
if (!DLL) {
    console.log('desktop-update: skipped (set NIMBUS_UPDATER)');
    process.exit(0);
}
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-upd-')), PORT = 8896, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const S = { version: '1.0.6', body: Buffer.alloc(3 << 20, 'a'), sha: '', status: 200, cut: false, downloads: 0, key: '' };
const web = http.createServer(async (req, res) => {
    if (req.url === '/api/desktop/version') {
        res.writeHead(S.status);
        return res.end(JSON.stringify({ version: S.version, size: S.body.length, sha256: S.sha || createHash('sha256').update(S.body).digest('hex') }));
    }
    S.downloads++;
    S.key = String(req.headers['x-nimbus-pc']);
    res.writeHead(200, { 'content-length': S.body.length });
    for (let i = 0; i < S.body.length; i += 1 << 19) {
        if (S.cut && i > 1 << 20)
            return res.destroy();
        res.write(S.body.subarray(i, i + (1 << 19)));
        await sleep(25);
    }
    res.end();
});
await new Promise((r) => { web.listen(PORT, '127.0.0.1', r); });
let pass = 0, failed = 0;
const eq = (a, b, what = '') => { if (a !== b)
    throw new Error(`${what}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}`); };
async function test(name, scope, fn) {
    Object.assign(S, { version: '1.0.6', body: Buffer.alloc(3 << 20, 'a'), sha: '', status: 200, cut: false, downloads: 0 });
    const dir = fs.mkdtempSync(path.join(TMP, 'app-'));
    fs.writeFileSync(path.join(dir, 'Nimbus.exe'), 'old');
    fs.writeFileSync(path.join(dir, 'Nimbus.exe.new'), 'half a download');
    const p = spawn('dotnet', [DLL, `http://127.0.0.1:${PORT}`, dir, scope], { env: { ...process.env, TMPDIR: dir } }), lines = createInterface({ input: p.stdout })[Symbol.asyncIterator]();
    const next = async () => (await Promise.race([lines.next(), sleep(15000).then(() => { throw new Error('no answer'); })])).value;
    try {
        eq(await next(), 'READY 1.0.5');
        await fn(async (c) => { p.stdin.write(c + '\n'); return JSON.parse(await next()); }, dir);
        pass++;
        console.log('  ok  ', name);
    }
    catch (e) {
        failed++;
        console.log('  FAIL', name, '-', e.message);
    }
    finally {
        p.kill();
    }
}
const exe = (d) => fs.readFileSync(path.join(d, 'Nimbus.exe')), waiting = (d) => fs.existsSync(path.join(d, 'Nimbus.exe.new'));
await test('downloads with progress, then swaps the app in place', 'me', async (say, d) => {
    eq(waiting(d), false, 'an unfinished download is cleared');
    const g = await say('get');
    eq(g.phase, 'ready');
    eq(g.ready, true);
    eq(g.percent, 100);
    if (!(g.seen > 0 && g.seen < 100))
        throw new Error('no progress');
    eq(S.key, 'key');
    eq(exe(d).toString(), 'old', 'not before it is applied');
    const a = await say('apply');
    eq(a.result, 'True');
    eq(a.ready, false);
    eq(a.registered, '1.0.6');
    eq(exe(d).equals(S.body), true, 'new app');
    eq(fs.readFileSync(path.join(d, 'Nimbus.old.exe'), 'utf8'), 'old');
    eq((await say('apply')).result, 'False', 'only once');
});
await test('says when it is up to date, and never goes back a version', 'me', async (say) => { S.version = '1.0.5'; let r = await say('get'); eq(r.phase, 'current'); if (!(r.checked > 0))
    throw new Error('no time'); S.version = '1.0.4'; r = await say('get'); eq(r.phase, 'current'); eq(S.downloads, 0); });
await test('refuses a download that does not match', 'me', async (say, d) => { S.sha = 'f'.repeat(64); let r = await say('get'); eq(r.phase, 'error'); if (!/match/.test(r.error))
    throw new Error(r.error); eq(waiting(d), false, 'left over'); eq((await say('apply')).result, 'False'); eq(exe(d).toString(), 'old'); S.sha = ''; r = await say('get'); eq(r.phase, 'ready', 'then works'); });
await test('survives a cut connection and a server without the app', 'me', async (say, d) => { S.cut = true; eq((await say('get')).phase, 'error'); eq(waiting(d), false); S.cut = false; S.status = 404; const r = await say('get'); eq(r.phase, 'error'); if (!/no Windows app/.test(r.error))
    throw new Error(r.error); });
await test('downloads once, and again only for a newer version', 'me', async (say, d) => { eq((await say('twice')).result, 'False,True'); eq(S.downloads, 1); eq((await say('get')).phase, 'ready'); eq(S.downloads, 1); S.version = '1.0.7'; S.body = Buffer.alloc(1 << 20, 'b'); eq((await say('get')).latest, '1.0.7'); await say('apply'); eq(exe(d).equals(S.body), true); });
await test('a new version Windows did not open is not downloaded again, and the next one still installs', 'me', async (say, d) => {
    await say('get');
    await say('apply');
    let r = await say('failed');
    eq(r.phase, 'error');
    if (!/1\.0\.6 is installed.*open it again.*blocked/.test(r.error))
        throw new Error(r.error);
    r = await say('get');
    eq(r.phase, 'error');
    eq(S.downloads, 1, 'no second download');
    // A folder with that name can't be deleted or replaced, like an exe that is still running on Windows.
    fs.rmSync(path.join(d, 'Nimbus.old.exe'));
    fs.mkdirSync(path.join(d, 'Nimbus.old.exe'));
    S.version = '1.0.7';
    S.body = Buffer.alloc(1 << 20, 'b');
    eq((await say('get')).phase, 'ready');
    eq((await say('apply')).result, 'True');
    eq(exe(d).equals(S.body), true);
});
await test('a copy for everyone only looks, and is never swapped in place', 'everyone', async (say, d) => { const r = await say('check'); eq(r.phase, 'available'); eq(r.shared, true); eq(S.downloads, 0); eq((await say('get')).ready, true); eq((await say('apply')).result, 'False'); eq(exe(d).toString(), 'old'); eq(waiting(d), false); });
web.closeAllConnections();
web.close();
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
