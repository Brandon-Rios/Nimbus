// Generated from src/aiusage.ts by npm run build. Edit the TypeScript source.
// Plan usage for the other AI services: ChatGPT (Codex CLI), Google (Antigravity CLI) and Grok (Grok CLI). Each CLI reads the limits
// with its own login, so Nimbus never touches those logins, and none of these calls uses a model.
import { execFile, spawn } from 'node:child_process';
import os from 'node:os';
import { localOnly } from './db.js';
import { PROVIDERS, GROK_PRIVACY } from './providers.js';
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
// The answer to Grok's x.ai/billing, which its own /usage screen reads. A zero is left out of it.
export function parseGrokUsage(result) {
    const r = result?.result || result, c = r?.config, p = c?.currentPeriod, type = String(p?.type || '');
    const resets = p?.end || c?.billingPeriodEnd || null, limit = Number(c?.monthlyLimit?.val) || 0;
    const used = typeof c?.creditUsagePercent === 'number' ? c.creditUsagePercent : limit ? 100 * (Number(c.used?.val) || 0) / limit : p ? 0 : null;
    if (used === null)
        return { ok: false, error: 'Grok sent no usage limits' };
    const weekly = /WEEKLY/.test(type), span = p?.start && p?.end ? Math.round((Date.parse(p.end) - Date.parse(p.start)) / 60000) : 0;
    return { ok: true, plan: r.subscription_tier || '', windows: [{ label: weekly ? 'Weekly limit' : /MONTHLY/.test(type) || limit ? 'Monthly limit' : 'Limit', used, resets, mins: span || (weekly ? 10080 : 43200) }] };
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
function readGrok() {
    return new Promise((resolve, reject) => {
        const child = spawn(PROVIDERS.grok.bin, ['--no-auto-update', 'agent', 'stdio'], { cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, ...GROK_PRIVACY } });
        const end = (fn) => { clearTimeout(timer); child.kill(); fn(); };
        const timer = setTimeout(() => end(() => reject(new Error('Grok took too long to answer'))), 15_000);
        const ask = (id, method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
        let buf = '';
        child.on('error', (e) => end(() => reject(e)));
        child.on('exit', () => end(() => reject(new Error('Grok stopped before it answered'))));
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
                if (m.method || !m.id)
                    continue;
                if (m.error)
                    return end(() => reject(new Error(m.id === 3 ? String(m.error.data || m.error.message || 'Grok sent no usage limits').slice(0, 200) : 'Not signed in')));
                if (m.id === 1) {
                    if (!(m.result?.authMethods || []).some((a) => a.id === 'cached_token'))
                        return end(() => reject(new Error('Not signed in')));
                    ask(2, 'authenticate', { methodId: 'cached_token', _meta: { headless: true } });
                }
                else if (m.id === 2)
                    ask(3, '_x.ai/billing', {});
                else if (m.id === 3)
                    return end(() => resolve(parseGrokUsage(m.result)));
            }
        });
        ask(1, 'initialize', { protocolVersion: 1, clientCapabilities: {} });
    });
}
// Newest answer for each, checked again at most every minute (Google: every 5, it starts slowly and only has a weekly limit).
const SOURCES = { openai: { read: readCodex, every: 55_000 }, gemini: { read: readAgy, every: 5 * 60_000 }, grok: { read: readGrok, every: 55_000 } };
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
export function forgetAiUsage(id) { delete cache[id]; }
export async function getAiUsage() {
    if (localOnly())
        return {};
    const [openai, gemini, grok] = await Promise.all([one('openai'), one('gemini'), one('grok')]);
    return { openai, gemini, grok };
}
