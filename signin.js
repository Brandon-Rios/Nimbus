// Generated from src/signin.ts by npm run build. Edit the TypeScript source.
// Sign-in for the OpenAI (Codex CLI) and Gemini CLIs, started from Settings → Account. Each CLI keeps its own login
// (ChatGPT for Codex, Google for Gemini). This module starts the CLI's own sign-in, reads the link and code it prints,
// passes the pasted code back to it, and reports when the login is saved. Nothing secret is stored here.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PROVIDERS, signedIn, geminiSignedIn } from './providers.js';
const runs = new Map(); // provider id -> { status, url, code, message, out, child }
const ANSI = /\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*\x07/g;
export const stripAnsi = (s) => String(s).replace(ANSI, '').replace(/\r/g, '');
// The sign-in link and the one-time code in a CLI's printed text. Pure, so it can be tested with recorded output.
export function parseSignInText(text) {
    const t = stripAnsi(text);
    const url = (t.match(/https:\/\/[^\s<>"']+/) || [])[0] || null;
    const code = (t.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4,}\b/) || [])[0] || null;
    const asksCode = /Enter the authorization code/i.test(t);
    return { url, code, asksCode };
}
// Gemini reads its settings from its own folder; the OAuth login is the one that works headless.
const GEMINI_DIR = path.join(os.homedir(), '.gemini');
function ensureGeminiOauth() {
    const f = path.join(GEMINI_DIR, 'settings.json');
    let j = {};
    try {
        j = JSON.parse(fs.readFileSync(f, 'utf8'));
    }
    catch { /* new file */ }
    if (j.security?.auth?.selectedType === 'oauth-personal')
        return;
    j.security = { ...j.security, auth: { ...j.security?.auth, selectedType: 'oauth-personal' } };
    fs.mkdirSync(GEMINI_DIR, { recursive: true });
    fs.writeFileSync(f, JSON.stringify(j, null, 2));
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
    if (id === 'gemini' && p.asksCode && !(run.status === 'checking' && !/Enter the authorization code/i.test(stripAnsi(run.out.slice(run.sentAt || 0)))))
        run.status = 'code';
    else if (run.url)
        run.status = 'waiting';
}
// Starts the CLI's sign-in. Codex prints a code to type at its link. Gemini prints a Google link and asks for the code
// it shows after you sign in; it runs under `script` so it gets a terminal, as it needs one.
export function startSignIn(id) {
    if (!PROVIDERS[id] || id === 'claude')
        throw new Error('This provider has no sign-in here');
    const cur = runs.get(id);
    if (cur?.child)
        return signInState(id);
    let child;
    if (id === 'openai')
        child = spawn(PROVIDERS.openai.bin, ['login', '--device-auth'], { detached: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1' } });
    else {
        ensureGeminiOauth();
        child = spawn('script', ['-qfc', PROVIDERS.gemini.bin, '/dev/null'], { detached: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, NO_BROWSER: 'true' } });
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
