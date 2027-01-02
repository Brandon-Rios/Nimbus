// Generated from src/signin.ts by npm run build. Edit the TypeScript source.
// Sign-in for the OpenAI (Codex CLI), Gemini (Antigravity CLI) and Grok (Grok CLI) plans, started from Settings → Account. Each CLI keeps its own login
// (ChatGPT for Codex, Google for Gemini, xAI for Grok). This module starts the CLI's own sign-in, reads the link and code it prints,
// passes the pasted code back to it, and reports when the login is saved. Nothing secret is stored here.
import { execFile, spawn } from 'node:child_process';
import os from 'node:os';
import { PROVIDERS, GROK_PRIVACY, signedIn, geminiSignedIn, forgetGeminiSignIn, forgetGrokSignIn, forgetProvider } from './providers.js';
const runs = new Map(); // provider id -> { status, url, code, message, out, child }
const ANSI = /\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07/g;
export const stripAnsi = (s) => String(s).replace(ANSI, '').replace(/\r/g, '');
// The sign-in link and the one-time code in a CLI's printed text. Pure, so it can be tested with recorded output.
export function parseSignInText(text) {
    const t = stripAnsi(text);
    const url = (t.match(/https:\/\/[^\s<>"']+/) || [])[0] || null;
    const code = (t.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4,}\b/) || [])[0] || null;
    const asksCode = /Enter the authorization code|paste the authorization code/i.test(t);
    return { url, code, asksCode };
}
// Stops the whole group, so Gemini's own process under `script` ends too.
function stopChild(child) { try {
    process.kill(-child.pid, 'SIGTERM');
}
catch {
    child.kill();
} }
function refresh(run, id) {
    const p = parseSignInText(run.out);
    run.url = p.url;
    run.code = p.code;
    if (id === 'gemini' && p.asksCode && !(run.status === 'checking' && !/Enter the authorization code|paste the authorization code/i.test(stripAnsi(run.out.slice(run.sentAt || 0)))))
        run.status = 'code';
    else if (run.url)
        run.status = 'waiting';
}
// Starts the CLI's sign-in. Codex and Grok print a link and a code to confirm there. Antigravity (Gemini), asked for one short answer while
// signed out, prints a Google link and asks for the code shown after you sign in; it runs under `script` to get a terminal.
export function startSignIn(id) {
    if (!PROVIDERS[id] || id === 'claude')
        throw new Error('This provider has no sign-in here');
    const cur = runs.get(id);
    if (cur?.child)
        return signInState(id);
    let child;
    if (id === 'openai')
        child = spawn(PROVIDERS.openai.bin, ['login', '--device-auth'], { detached: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1' } });
    else if (id === 'grok') {
        forgetGrokSignIn();
        child = spawn(PROVIDERS.grok.bin, ['login', '--device-auth'], { detached: true, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1', ...GROK_PRIVACY } });
    }
    else {
        forgetGeminiSignIn();
        child = spawn('script', ['-qfc', `${JSON.stringify(PROVIDERS.gemini.bin)} -p "Reply with OK" --print-timeout 900s`, '/dev/null'], { detached: true, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, NO_BROWSER: 'true' } });
    }
    const run = { status: 'starting', url: null, code: null, message: '', out: '', child };
    runs.set(id, run);
    // Output after the run ended (a CLI printing as it shuts down) must not move a finished sign-in back a step.
    const onData = (d) => { if (run.child !== child)
        return; run.out = (run.out + String(d)).slice(-8000); refresh(run, id); };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (e) => { if (run.child === child) {
        run.child = null;
        run.status = 'failed';
        run.message = e.message;
    } });
    child.on('exit', () => {
        if (run.child !== child)
            return; // cancelled or replaced
        run.child = null;
        if (id === 'gemini')
            forgetGeminiSignIn();
        if (id === 'grok')
            forgetGrokSignIn();
        if (signedIn(id) === true) {
            run.status = 'done';
            return;
        }
        run.status = 'failed';
        run.message = stripAnsi(run.out).split('\n').map((l) => l.trim()).filter(Boolean).pop() || 'Sign-in did not finish. Try again.';
    });
    return signInState(id);
}
export function submitSignInCode(id, code) {
    const run = runs.get(id);
    if (!run?.child || run.status !== 'code')
        throw new Error('Nothing is waiting for a code right now');
    const clean = String(code || '').trim();
    if (!clean || clean.length > 200)
        throw new Error('Paste the code from the sign-in page');
    run.child.stdin.write(clean + '\n');
    run.status = 'checking';
    run.sentAt = run.out.length;
    return signInState(id);
}
// Signs out with the CLI's own command (all three have `logout`), which removes the login it saved on this server.
export async function signOut(id) {
    cancelSignIn(id);
    const err = await new Promise((done) => execFile(PROVIDERS[id].bin, ['logout'], { cwd: os.tmpdir(), timeout: 30_000, env: { ...process.env, NO_COLOR: '1', ...(id === 'grok' ? GROK_PRIVACY : {}) } }, (e, out, stderr) => done(e ? String(stderr || out || e.message).trim().split('\n').pop() : '')).stdin?.end());
    forgetProvider(id);
    if (signedIn(id) === true)
        throw new Error(`Couldn’t disconnect${err ? ': ' + stripAnsi(err).slice(0, 200) : ''}`);
}
export function cancelSignIn(id) {
    const run = runs.get(id);
    if (run?.child)
        stopChild(run.child);
    runs.delete(id);
}
// What Settings shows. A login that finished while the CLI was still open (Gemini stays in its prompt) ends the run here.
export function signInState(id) {
    const ok = signedIn(id) === true;
    const run = runs.get(id);
    if (run?.child && ok) {
        stopChild(run.child);
        run.child = null;
        run.status = 'done';
    }
    return { id, signedIn: ok, status: run?.status || (ok ? 'done' : 'idle'), url: run?.url || null, code: run?.code || null, message: run?.message || '' };
}
