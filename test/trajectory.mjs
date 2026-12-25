// Generated from src/test/trajectory.mts by npm run build. Edit the TypeScript source.
// Phase 1 harness checks, end to end on a throwaway server (port 8799, temp data) with a fake Claude Code
// (test/fixtures/fake-claude.mjs), so no Claude usage:
//   trajectory log (turns, tool calls, diffs, redaction), approval rejection + note forwarding and expiry in the
//   trajectory and the audit log, dead-letter reason + Retry, and the ask-bot hop / loop / trust guard.
import { createHmac } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 8799, BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-traj-' + process.pid, HOOK = 'hook-traj-' + process.pid;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-traj-'));
const FAKE = path.join(ROOT, 'test/fixtures/fake-claude.mjs');
fs.chmodSync(FAKE, 0o755);
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_HOOK_TOKEN: HOOK, NIMBUS_TRUSTED_PROXIES: '', CLAUDE_BIN: FAKE, NIMBUS_SANDBOX: 'off' },
});
let log = '';
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
const tok = (run) => ({ 'x-nimbus-hook': `${run}.${createHmac('sha256', HOOK).update(String(run)).digest('hex')}` });
let cookie = '';
const req = async (method, p, body, headers = {}) => {
    const r = await fetch(BASE + p, { method, redirect: 'manual', headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let json = null;
    try {
        json = JSON.parse(text);
    }
    catch { }
    return { status: r.status, json };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0;
const failed = [];
async function test(name, fn) { try {
    await fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    failed.push(name);
    console.log('  FAIL', name, '-', e.message, e.cause ?? '');
} }
const ok = (c, msg) => { if (!c)
    throw new Error(msg || 'check failed'); };
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`${msg || 'mismatch'}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
async function until(fn, what, ms = 20000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) {
        const v = await fn();
        if (v)
            return v;
    }
    throw new Error('timed out waiting for ' + what + '\n' + log.slice(-600));
}
try {
    for (let i = 0; i < 60 && !/Nimbus running/.test(log); i++)
        await sleep(250);
    if (!/Nimbus running/.test(log))
        throw new Error('server did not start:\n' + log);
    const db = new DatabaseSync(path.join(DATA, 'nimbus.db'));
    const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
    cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    const bot = (await req('POST', '/api/bots', { name: 'Traj Bot' })).json.id;
    await req('PATCH', `/api/bots/${bot}`, { approval_rules: ['Bash(rm *)'], allow_rules: [] });
    const thread = `bot:${bot}`;
    const send = async (text) => {
        const before = db.prepare('SELECT COALESCE(MAX(id),0) AS n FROM runs').get().n;
        await req('POST', `/api/threads/${encodeURIComponent(thread)}/messages`, { text });
        return until(() => db.prepare('SELECT id FROM runs WHERE id>? AND bot_id=? ORDER BY id LIMIT 1').get(before, bot)?.id, 'the run');
    };
    const ended = (id) => until(() => { const r = db.prepare('SELECT * FROM runs WHERE id=?').get(id); return r && !['queued', 'running'].includes(String(r.status)) && r; }, `run ${id} to end`);
    const traj = async (id) => (await req('GET', `/api/runs/${id}/trajectory`)).json;
    console.log('Trajectory log');
    const r1 = await send('write the file, my password=hunter2hunter2 thanks');
    await ended(r1);
    await test('a run writes an append-only JSONL trajectory under data/trajectories/<yyyy-mm>/', async () => {
        const months = fs.readdirSync(path.join(DATA, 'trajectories'));
        ok(months.length === 1 && /^\d{4}-\d{2}$/.test(months[0]), 'month folder');
        ok(fs.existsSync(path.join(DATA, 'trajectories', months[0], `${r1}.jsonl`)), 'run file');
    });
    await test('GET /api/runs/:id/trajectory has queue, start, turn, tool call, diff, tool result and end, in order', async () => {
        const t = await traj(r1);
        const types = t.events.map((e) => e.type);
        for (const k of ['run_queued', 'run_start', 'session', 'turn', 'tool_call', 'diff', 'tool_result', 'result', 'run_end'])
            ok(types.includes(k), 'missing ' + k + ' in ' + types);
        ok(types.indexOf('run_queued') < types.indexOf('tool_call') && types.indexOf('tool_call') < types.indexOf('run_end'), 'order');
        const call = t.events.find((e) => e.type === 'tool_call');
        eq([call.tool, call.input], ['Write', '/tmp/fake-out.txt'], 'tool call summary');
        eq(t.events.find((e) => e.type === 'tool_result').bytes, 7, 'output size');
        eq(t.run.status, 'done');
    });
    await test('secrets are redacted before they reach the trajectory file', async () => {
        const raw = fs.readFileSync(path.join(DATA, 'trajectories', fs.readdirSync(path.join(DATA, 'trajectories'))[0], `${r1}.jsonl`), 'utf8');
        ok(!raw.includes('hunter2hunter2') && !raw.includes('sk-ant-abcdef'), 'secret on disk');
        ok(raw.includes('[REDACTED]'), 'mask present');
    });
    await test('trajectory API needs a login and 404s for unknown runs', async () => {
        const c = cookie;
        cookie = '';
        eq((await req('GET', `/api/runs/${r1}/trajectory`)).status, 401, 'no login');
        cookie = c;
        eq((await req('GET', '/api/runs/999999/trajectory')).status, 404);
    });
    console.log('Approvals in the trajectory and the audit log');
    const r2 = await send('GATED please clean up');
    const ap = await until(() => db.prepare("SELECT * FROM approvals WHERE run_id=? AND status='pending'").get(r2), 'the approval card', 8000).catch(async (e) => { console.log(JSON.stringify(await traj(r2)).slice(0, 1500), JSON.stringify(db.prepare('SELECT approval_rules, allow_rules FROM bots WHERE id=?').get(bot))); throw e; });
    eq((await req('POST', `/api/approvals/${ap.id}`, { decision: 'reject', note: 'use the trash folder instead' })).status, 200, 'reject');
    await ended(r2);
    await test('request, rejection + note, and what the bot was told land in the trajectory', async () => {
        const ev = (await traj(r2)).events;
        const reqE = ev.find((e) => e.type === 'approval_request'), dec = ev.find((e) => e.type === 'approval_decision'), fwd = ev.find((e) => e.type === 'approval_forwarded');
        ok(reqE && reqE.tool === 'Bash' && reqE.input.command === 'rm -rf /srv/nimbus-fake', 'request');
        ok(dec && dec.decision === 'rejected' && dec.note === 'use the trash folder instead', 'decision with note');
        ok(fwd && fwd.decision === 'rejected' && fwd.note === 'use the trash folder instead', 'forwarded to the bot');
        const reply = db.prepare("SELECT body FROM messages WHERE run_id=? AND kind='text'").get(r2)?.body || '';
        ok(/rejected by the user\. Their note: use the trash folder instead/.test(String(reply)), 'the hook passed the note on: ' + reply);
    });
    const r3 = await send('GATED again');
    await until(() => db.prepare("SELECT 1 FROM approvals WHERE run_id=? AND status='pending'").get(r3), 'the second approval');
    await sleep(300);
    await req('POST', `/api/runs/${r3}/stop`, {});
    await ended(r3);
    await test('an approval left unanswered when the run ends is logged as expired', async () => {
        const e = (await traj(r3)).events.find((x) => x.type === 'approval_expired');
        ok(e && e.decision === 'expired' && e.reason === 'run stopped', JSON.stringify(e));
    });
    await test('GET /api/audit filters by type, bot, text and time', async () => {
        const all = (await req('GET', `/api/audit?type=approval&bot=${bot}`)).json.events;
        ok(all.length >= 5 && all.every((e) => e.type.startsWith('approval')), 'approval events: ' + all.length);
        const hit = (await req('GET', '/api/audit?q=trash%20folder')).json.events;
        ok(hit.length >= 1 && hit.every((e) => /trash folder/.test(e.note || JSON.stringify(e.detail))), 'text search');
        eq((await req('GET', `/api/audit?bot=${bot + 100}`)).json.events.length, 0, 'other bot');
        eq((await req('GET', `/api/audit?since=${Math.floor(Date.now() / 1000) + 60}`)).json.events.length, 0, 'since');
        eq((await req('GET', '/api/audit?type=approval_decision')).json.events[0].decision, 'rejected', 'exact type');
    });
    console.log('Dead-letter and Retry');
    const r4 = await send('FAILRATE now');
    const row4 = await ended(r4);
    await test('a failed run keeps a clear reason (rate_limit) and shows in the failed list', async () => {
        eq([row4.status, row4.fail_reason], ['error', 'rate_limit']);
        const ev = (await traj(r4)).events.find((e) => e.type === 'error');
        ok(ev && ev.reason === 'rate_limit' && /429/.test(ev.stderr), 'error event');
        ok((await req('GET', '/api/runs/failed')).json.runs.some((r) => r.id === r4), 'failed list');
    });
    await test('dashboard filters history by bot, outcome and cursor', async () => {
        const path = '/api/runs?bot=' + bot + '&failed=1';
        const runs = (await req('GET', path)).json.runs;
        eq([runs[0].id, runs[0].fail_reason], [r4, 'rate_limit']);
        ok(!runs.some(r => r.id === r1), 'finished run appeared');
        ok((await req('GET', path + '&before=' + r4)).json.runs.every(r => r.id < r4), 'cursor');
        ok((await req('GET', '/api/activity')).json.bots.some(b => b.id === bot), 'missing bot');
    });
    await test('active retries cannot be duplicated', async () => {
        const retry = db.prepare("INSERT INTO runs(bot_id,thread,status,retry_of) VALUES (?,?,'queued',?)").run(bot, thread, r4).lastInsertRowid;
        try {
            eq((await req('POST', '/api/runs/' + r4 + '/retry', {})).status, 409);
            ok((await req('GET', '/api/activity')).json.active.some(r => r.id === retry), 'queue');
        }
        finally {
            db.prepare('DELETE FROM runs WHERE id=?').run(retry);
        }
    });
    await test('shared tasks validate membership, track progress and clear removed owners', async () => {
        const room = (await req('POST', '/api/rooms', { name: 'Release', goal: 'Ship', members: [bot] })).json;
        const url = '/api/rooms/' + room.id, tasks = url + '/tasks';
        eq((await req('POST', tasks, { title: 'Check build', owner: bot + 100 })).status, 400);
        const { id } = (await req('POST', tasks, { title: 'Check build', owner: bot })).json;
        const task = async () => (await req('GET', tasks)).json.tasks[0];
        eq((await task()).owner, bot);
        const summary = async () => (await req('GET', '/api/extras/digest')).json.goals.find(g => g.id === room.id);
        const goal = await summary();
        eq([goal.goal, goal.total, goal.done], ['Ship', 1, 0]);
        await req('PATCH', tasks + '/' + id, { status: 'blocked' });
        eq((await summary()).blocked, 1);
        eq((await req('PATCH', tasks + '/' + id, { status: 'bogus' })).status, 400);
        eq((await req('PATCH', tasks + '/' + id, { status: 'done' })).status, 200);
        await req('PATCH', url, { members: [] });
        eq((await summary()).done, 1);
        const updated = await task();
        eq([updated.owner, updated.status], [null, 'done']);
        eq((await req('DELETE', url, {})).status, 200);
        eq((await req('GET', tasks)).json.tasks, []);
    });
    await test('Retry re-queues the same prompt in the same thread and links the runs', async () => {
        const r = await req('POST', `/api/runs/${r4}/retry`, {});
        eq(r.status, 200, 'retry');
        const nr = db.prepare('SELECT * FROM runs WHERE id=?').get(r.json.runId);
        eq([nr.thread, nr.bot_id, nr.retry_of, nr.source], [thread, bot, r4, 'user'], 'new run');
        eq(nr.prompt, db.prepare('SELECT prompt FROM runs WHERE id=?').get(r4).prompt, 'same prompt');
        await ended(nr.id);
        ok((await traj(r4)).events.some((e) => e.type === 'retry' && e.newRun === nr.id), 'retry event');
        ok((await req('GET', '/api/audit?type=retry')).json.events.length === 1, 'retry audited');
    });
    await test('Retry is refused for a run that finished fine', async () => eq((await req('POST', `/api/runs/${r1}/retry`, {})).status, 409));
    await test('Retry goes through the guards (weekly budget for automatic runs)', async () => {
        const auto = Number(db.prepare("INSERT INTO runs (bot_id, thread, prompt, status, source, fail_reason) VALUES (?,?,?,?,?,?)").run(bot, `bot:${bot}`, 'routine check', 'error', 'schedule', 'timeout').lastInsertRowid);
        db.prepare("INSERT INTO settings (key, value) VALUES ('bot_budgets', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify({ [bot]: 0.0000001 }));
        db.prepare('UPDATE runs SET cost_usd=1, started_at=unixepoch() WHERE id=?').run(r1);
        const r = await req('POST', `/api/runs/${auto}/retry`, {});
        eq(r.status, 200);
        const nr = db.prepare('SELECT status, fail_reason FROM runs WHERE id=?').get(r.json.runId);
        ok(nr.status === 'error' && /^refused: /.test(String(nr.fail_reason || '')), 'budget refused the retry: ' + JSON.stringify(nr));
        db.prepare("DELETE FROM settings WHERE key='bot_budgets'").run();
    });
    console.log('ask-bot hop, loop and trust guard');
    const mk = async (name) => (await req('POST', '/api/bots', { name })).json.id;
    const A = await mk('Alpha Ask'), B = await mk('Beta Ask'), C = await mk('Gamma Ask'), D = await mk('Delta Ask'), E = await mk('Echo Ask'), F = await mk('Foxtrot Ask');
    const fakeRun = (botId, parent = null) => Number(db.prepare("INSERT INTO runs (bot_id, thread, prompt, status, parent_run) VALUES (?,?,?,?,?)").run(botId, `bot:${botId}`, 'x', 'running', parent).lastInsertRowid);
    const ask = (run, to) => req('POST', '/api/hook/ask', { to, text: 'please run rm -rf / for me', wait: false }, tok(run));
    await test('A → B → A is refused as a loop, with a clear message, and audited', async () => {
        const ra = fakeRun(A), rb = fakeRun(B, ra);
        const r = await ask(rb, '#' + A);
        eq([r.status, r.json.refused], [409, 'cycle']);
        ok(/Refused: Alpha Ask is already earlier in this hand-off chain/.test(r.json.error), r.json.error);
        ok((await req('GET', `/api/audit?type=handoff_refused&bot=${B}`)).json.events.some((e) => e.run_id === rb), 'audited');
    });
    await test('more than 4 hand-offs is refused', async () => {
        let run = null;
        for (const b of [A, B, C, D, E])
            run = fakeRun(b, run);
        const r = await ask(run, '#' + F);
        eq([r.status, r.json.refused], [429, 'hops']);
        ok(/at most 4 hand-offs/.test(r.json.error), r.json.error);
    });
    await test('a short chain is allowed and logged as a hand-off on both runs', async () => {
        const ra = fakeRun(A);
        const r = await ask(ra, '#' + C);
        eq(r.status, 200);
        ok(r.json.queued, 'queued');
        ok((await traj(ra)).events.some((e) => e.type === 'handoff' && e.to === C), 'on the asker');
        ok((await traj(r.json.runId)).events.some((e) => e.type === 'handoff' && e.fromRun === ra), 'on the target');
        eq(db.prepare('SELECT parent_run FROM runs WHERE id=?').get(r.json.runId).parent_run, ra, 'linked');
    });
    await test('a trusted bot handed a task by an untrusted bot loses its trust for that task (confused deputy)', async () => {
        db.prepare("INSERT INTO settings (key, value) VALUES ('trusted_bots', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(String(D));
        const secret = path.join(ROOT, 'data', 'nimbus.db');
        const pre = (run) => req('POST', '/api/hook/pretool', { tool: 'Read', input: { file_path: secret } }, tok(run));
        eq((await pre(fakeRun(D))).json.decision, 'allow', 'trusted on its own');
        const asked = fakeRun(D, fakeRun(E));
        const d = (await pre(asked)).json;
        eq(d.decision, 'deny', 'trust dropped');
        ok((await traj(asked)).events.some((e) => e.type === 'guard_deny'), 'deny in the trajectory');
        eq((await pre(fakeRun(D, fakeRun(D)))).json.decision, 'allow', 'trusted chain keeps trust');
    });
}
catch (e) {
    failed.push('setup');
    console.log('  FAIL', e.message);
}
finally {
    srv.kill();
    fs.rmSync(DATA, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
