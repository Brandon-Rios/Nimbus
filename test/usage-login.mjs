// Generated from src/test/usage-login.mts by npm run build. Edit the TypeScript source.
// Live usage sign-in (usagelogin.js): start, code, renewal, fallback and sign-out, with a stand-in `claude`. No Claude calls.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-ulogin-'));
process.env.NIMBUS_DATA = path.join(tmp, 'data');
process.env.CLAUDE_CODE_OAUTH_TOKEN = 'must-not-leak';
const bin = path.join(tmp, 'claude');
process.env.CLAUDE_BIN = bin;
fs.writeFileSync(bin, `#!${process.execPath}
const fs = require('fs'), f = process.env.CLAUDE_CONFIG_DIR + '/.credentials.json', a = process.argv.slice(2).join(' ');
if (process.env.CLAUDE_CODE_OAUTH_TOKEN) process.exit(9);
const save = (t, ms) => fs.writeFileSync(f, JSON.stringify({ claudeAiOauth: { accessToken: t, expiresAt: Date.now() + ms, subscriptionType: 'max' } }));
if (a === 'auth login --claudeai') {
  console.log("If the browser didn't open, visit: https://claude.com/cai/oauth/authorize?code=true&state=x");
  process.stdin.once('data', (d) => { if (String(d).trim() === 'good#1') { save('first', 60000); process.exit(0); } console.log('Login failed: That code was not accepted.'); process.exit(1); });
} else if (a === '-p /usage') save('renewed', 8 * 3600e3);
`, { mode: 0o755 });
const L = await import('../usagelogin.js');
const { setClaudeToken } = await import('../claudeauth.js');
const { getPlanUsage, notePlanHeaders, forgetLiveUsage } = await import('../planusage.js');
let pass = 0, bad = 0;
const t = async (name, fn) => { try {
    await fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    bad++;
    console.log('  FAIL', name, '-', e.message);
} };
const eq = (a, b, what = '') => { if (a !== b)
    throw new Error(`${what} expected ${b}, got ${a}`); };
const until = async (fn) => { for (let i = 0; i < 200 && !fn(); i++)
    await new Promise((r) => setTimeout(r, 25)); if (!fn())
    throw new Error('timed out: ' + JSON.stringify(L.usageLoginState())); };
let status = 200, asked = '';
globalThis.fetch = (async (_u, o) => { asked = o.headers.authorization; return new Response(JSON.stringify({ five_hour: { utilization: 31, resets_at: null }, seven_day: { utilization: 12, resets_at: null } }), { status }); });
setClaudeToken('sk-ant-oat01-' + 'BOTTOKEN'.repeat(4));
console.log('Live usage sign-in');
await t('a wrong code fails with the reason and can be retried', async () => {
    L.startUsageLogin();
    await until(() => L.usageLoginState().status === 'code');
    if (!L.usageLoginState().url?.startsWith('https://claude.com/'))
        throw new Error('no link');
    L.sendUsageLoginCode('nope');
    await until(() => L.usageLoginState().status === 'failed');
    eq(L.usageLoginState().message, 'That code was not accepted.');
});
await t('the right code signs in', async () => {
    L.startUsageLogin();
    await until(() => L.usageLoginState().status === 'code');
    L.sendUsageLoginCode('good#1');
    await until(() => L.usageLoginState().signedIn && L.usageLoginState().status === 'idle');
});
await t('a login about to run out is renewed, then read with its own token, not the bots’ token', async () => {
    const u = await getPlanUsage();
    eq(u.ok, true, u.error);
    eq(u.windows[0].used, 31);
    eq(asked, 'Bearer renewed');
});
await t('when a check fails, numbers from bot replies fill in', async () => {
    forgetLiveUsage();
    status = 429;
    notePlanHeaders({ 'anthropic-ratelimit-unified-5h-utilization': '0.5' });
    const u = await getPlanUsage();
    eq(u.windows[0].used, 50);
    eq(u.note, 'Usage check failed (429)');
});
await t('turning it off deletes the login and goes back to bot replies', async () => {
    await L.removeUsageLogin();
    forgetLiveUsage();
    eq(fs.existsSync(path.join(process.env.NIMBUS_DATA, 'usage-login')), false);
    eq((await getPlanUsage()).windows[0].used, 50);
});
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
