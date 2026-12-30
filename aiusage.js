// Generated from src/aiusage.ts by npm run build. Edit the TypeScript source.
// Plan usage for the other AI services: ChatGPT (Codex CLI) and Google (Antigravity CLI). Each CLI reads the limits
// with its own login, so Nimbus never touches those logins, and neither call uses a model.
import { execFile, spawn } from 'node:child_process';
import os from 'node:os';
import { localOnly } from './db.js';
import { PROVIDERS } from './providers.js';
const iso = (sec) => Number(sec) ? new Date(Number(sec) * 1000).toISOString() : null;
const windowName = (mins) => mins === 10080 ? 'Weekly limit' : mins % 1440 === 0 ? `${mins / 1440}-day limit` : `${Math.round(mins / 60)}-hour limit`;
// The answer to Codex's account/rateLimits/read. Pure, so it can be tested with a recorded answer.
export function parseCodexLimits(result) {
    const l = result?.rateLimits;
    const windows = [l?.primary, l?.secondary].filter((w) => w && typeof w.usedPercent === 'number' && w.windowDurationMins > 0)
        .map((w) => ({ label: windowName(w.windowDurationMins), used: w.usedPercent, resets: iso(w.resetsAt), mins: w.windowDurationMins }));
    return windows.length ? { ok: true, plan: l.planType || '', windows } : { ok: false, error: 'ChatGPT sent no usage limits' };
}
// The answer to `agy usage --json`.
export function parseAgyUsage(json) {
    const groups = json?.command?.data?.groups || [];
    const windows = groups.flatMap((g) => (g.buckets || []).filter((b) => typeof b.remaining_fraction === 'number').map((b) => {
        const h = /^(\d+)h/.exec(b.window || ''), mins = b.window === 'weekly' ? 10080 : b.window === 'daily' ? 1440 : h ? Number(h[1]) * 60 : 0;
        const label = mins ? windowName(mins) : String(b.name || 'Limit').replace(/ Remaining$/, '');
        return { label: groups.length > 1 ? `${g.name} · ${label}` : label, used: 100 * (1 - b.remaining_fraction), resets: b.reset_time || null, mins };
    }));
    return windows.length ? { ok: true, plan: '', windows } : { ok: false, error: 'Google sent no usage limits' };
}
function readCodex() {
    return new Promise((resolve, reject) => {
        const child = spawn(PROVIDERS.openai.bin, ['app-server'], { cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'ignore'] });
        const end = (fn) => { clearTimeout(timer); child.kill(); fn(); };
        const timer = setTimeout(() => end(() => reject(new Error('ChatGPT took too long to answer'))), 15_000);
        let buf = '';
        child.on('error', (e) => end(() => reject(e)));
        child.on('exit', () => end(() => reject(new Error('Codex stopped before it answered'))));
        child.stdin.on('error', () => { });
        child.stdout.on('data', (d) => {
            buf += d;
            for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
                let m;
                try {
                    m = JSON.parse(buf.slice(0, i));
                }
                catch {
                    continue;
                }
                if (m.id === 2)
                    return end(() => m.error ? reject(new Error(String(m.error.message || 'Not signed in').slice(0, 200))) : resolve(parseCodexLimits(m.result)));
            }
        });
        for (const m of [{ id: 1, method: 'initialize', params: { clientInfo: { name: 'nimbus', version: '1' } } }, { method: 'initialized' }, { id: 2, method: 'account/rateLimits/read' }])
            child.stdin.write(JSON.stringify(m) + '\n');
    });
}
function readAgy() {
    return new Promise((resolve, reject) => {
        const child = execFile(PROVIDERS.gemini.bin, ['usage', '--json'], { cwd: os.tmpdir(), timeout: 20_000 }, (err, out) => {
            try {
                resolve(parseAgyUsage(JSON.parse(out)));
            }
            catch {
                reject(err && 'code' in err && err.code === 'ENOENT' ? err : new Error('Not signed in, or Google didn’t answer'));
            }
        });
        child.stdin?.end();
    });
}
// Newest answer for each, checked again at most every minute (Google: every 5, it starts slowly and only has a weekly limit).
const SOURCES = { openai: { read: readCodex, every: 55_000 }, gemini: { read: readAgy, every: 5 * 60_000 } };
const cache = {};
async function one(id) {
    const c = cache[id] ||= { next: 0, data: { ok: false } }, src = SOURCES[id];
    if (Date.now() >= c.next) {
        c.busy ||= src.read().then((d) => { c.data = d.ok ? { ...d, asOf: Math.floor(Date.now() / 1000) } : d; if (d.ok)
            c.good = c.data; }, (e) => { c.data = { ok: false, error: e.code === 'ENOENT' ? 'Not installed on the server' : e.message }; })
            .finally(() => { c.next = Date.now() + (c.data.ok ? src.every : 5 * 60_000); c.busy = undefined; });
        await c.busy;
    }
    // A failed check keeps the last numbers for a while; they carry their own time.
    return !c.data.ok && c.good && Date.now() / 1000 - c.good.asOf < 6 * 3600 ? c.good : c.data;
}
export async function getAiUsage() {
    if (localOnly())
        return {};
    const [openai, gemini] = await Promise.all([one('openai'), one('gemini')]);
    return { openai, gemini };
}
