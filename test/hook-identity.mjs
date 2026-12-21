// Generated from src/test/hook-identity.mts by npm run build. Edit the TypeScript source.
// Hook identity (runner.js hookRun / runToken): a bot's hook calls count as its own run only, and only the
// per-run token gets through. Run: node test/hook-identity.mjs   (part of npm test; no Claude, no server)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-hook-'));
process.env.NIMBUS_DATA = path.join(tmp, 'data');
const { hookRun, runToken, HOOK_TOKEN } = await import('../runner.js');
const { q } = await import('../db.js');
q("INSERT INTO runs (id, bot_id, status) VALUES (5, 1, 'running'), (6, 1, 'running'), (8, 1, 'done')").run();
let pass = 0;
const failed = [];
const t = (name, fn) => { try {
    fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    failed.push(name);
    console.log('  FAIL', name, '-', e.message);
} };
const eq = (a, b, what = '') => { if (a !== b)
    throw new Error(`${what} expected ${b}, got ${a}`); };
const req = (token, from = '127.0.0.1') => ({ headers: token === undefined ? {} : { 'x-nimbus-hook': token }, socket: { remoteAddress: from } });
console.log('Hook identity');
t('a run\'s own token identifies that run', () => eq(hookRun(req(runToken(5))), 5, 'run 5'));
t('a token can\'t be re-labelled as another run', () => {
    const mine = runToken(5).split('.')[1];
    eq(hookRun(req(`6.${mine}`)), null, 'claim run 6 with run 5\'s signature');
});
t('the shared secret is not accepted as a token', () => eq(hookRun(req(HOOK_TOKEN)), null, 'raw secret'));
t('a malformed or missing token is refused', () => {
    eq(hookRun(req('5')), null, 'no signature');
    eq(hookRun(req(undefined)), null, 'no header');
    eq(hookRun(req(`5.${'0'.repeat(64)}`)), null, 'wrong signature');
});
t('a finished run\'s token no longer works', () => eq(hookRun(req(runToken(8))), null, 'run 8 done'));
t('a token from another address is refused (only this machine or the computer VM may call)', () => {
    eq(hookRun(req(runToken(5), '10.0.0.9')), null, 'remote address');
    eq(hookRun(req(runToken(5), '::ffff:127.0.0.1')), 5, 'IPv4-mapped localhost');
});
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${failed.length} failed`);
if (failed.length) {
    console.log('failed:', failed.join(', '));
    process.exit(1);
}
