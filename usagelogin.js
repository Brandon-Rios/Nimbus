// Generated from src/usagelogin.ts by npm run build. Edit the TypeScript source.
// A separate Claude sign-in used only to read the plan's usage. The pasted token the bots run on may not read it.
// Claude Code does the signing in and the renewing; its login lives in data/usage-login, which bots can't reach,
// and is never passed to a run.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './db.js';
import { stripAnsi } from './signin.js';
const DIR = path.join(DATA_DIR, 'usage-login'), FILE = path.join(DIR, '.credentials.json');
const BIN = () => process.env.CLAUDE_BIN || 'claude';
// Only what the CLI needs: no Claude token or API key from the server's own environment.
const env = () => ({ PATH: process.env.PATH, HOME: process.env.HOME, CLAUDE_CONFIG_DIR: DIR, BROWSER: 'true', NO_COLOR: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', DISABLE_AUTOUPDATER: '1' });
let run = null;
function saved() {
    try {
        const c = JSON.parse(fs.readFileSync(FILE, 'utf8')).claudeAiOauth;
        return c?.accessToken ? c : null;
    }
    catch {
        return null;
    }
}
export const hasUsageLogin = () => !!saved();
export function usageLoginState() {
    return { signedIn: hasUsageLogin(), status: run?.status || 'idle', url: run?.url || null, message: run?.message || '' };
}
export function startUsageLogin() {
    if (run?.child)
        return usageLoginState();
    fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
    const child = spawn(BIN(), ['auth', 'login', '--claudeai'], { cwd: DIR, env: env(), stdio: ['pipe', 'pipe', 'pipe'] });
    const me = run = { status: 'starting', url: null, message: '', out: '', child };
    const timer = setTimeout(() => child.kill(), 15 * 60_000); // an abandoned sign-in doesn't stay open
    timer.unref();
    const onData = (d) => {
        me.out = (me.out + String(d)).slice(-8000);
        // Wait for the whole line, so a link that arrives in pieces is never shown cut short.
        const url = stripAnsi(me.out).match(/(https:\/\/\S+)\s/)?.[1];
        if (url && me.status === 'starting') {
            me.url = url;
            me.status = 'code';
        }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.stdin.on('error', () => { });
    child.on('error', (e) => { clearTimeout(timer); me.child = null; me.status = 'failed'; me.message = e.message; });
    child.on('exit', (code) => {
        clearTimeout(timer);
        if (run !== me || me.status === 'failed')
            return;
        if (code === 0 && hasUsageLogin()) {
            run = null;
            return;
        }
        me.child = null;
        me.url = null;
        me.status = 'failed';
        me.message = stripAnsi(me.out).match(/Login failed: (.+)/)?.[1] || 'The sign-in ended before it finished.';
    });
    return usageLoginState();
}
export function sendUsageLoginCode(code) {
    const clean = String(code || '').trim();
    if (!run?.child || run.status !== 'code')
        throw new Error('Nothing is waiting for a code right now');
    if (!clean || clean.length > 1000 || /\s/.test(clean))
        throw new Error('Paste the code from the sign-in page');
    run.child.stdin.write(clean + '\n');
    run.status = 'checking';
    return usageLoginState();
}
export function cancelUsageLogin() {
    const child = run?.child;
    run = null;
    child?.kill();
    return usageLoginState();
}
// Sign out: tell Claude, then forget the login here even if that fails.
export async function removeUsageLogin() {
    cancelUsageLogin();
    if (hasUsageLogin())
        await new Promise((ok) => execFile(BIN(), ['auth', 'logout'], { cwd: DIR, env: env(), timeout: 15_000 }, () => ok()));
    fs.rmSync(DIR, { recursive: true, force: true });
    return usageLoginState();
}
// The login to read usage with. It lasts hours, so Claude Code renews it when it is about to run out:
// its /usage command does that by itself and calls no model.
let renewing = null;
export async function usageLogin() {
    const c = saved();
    if (!c || !c.expiresAt || c.expiresAt > Date.now() + 5 * 60_000)
        return c;
    renewing ||= new Promise((ok) => { execFile(BIN(), ['-p', '/usage'], { cwd: DIR, env: env(), timeout: 30_000 }, () => ok()).stdin?.end(); }).finally(() => { renewing = null; });
    await renewing;
    const now = saved();
    if (!now || (now.expiresAt && now.expiresAt < Date.now()))
        throw new Error('The live usage sign-in ran out. Sign in again in Settings → Usage');
    return now;
}
