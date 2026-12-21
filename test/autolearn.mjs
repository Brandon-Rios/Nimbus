// Generated from src/test/autolearn.mts by npm run build. Edit the TypeScript source.
// Automatic learning (autolearn.js + learnrules.js): the local rules as unit checks, then end to end on a throwaway
// server (port 8801, temp data) with the fake Claude (test/fixtures/fake-claude.mjs) giving canned NONE / SKILL /
// facts answers, so no Claude usage: candidates, daily caps, NONE, drafts stay pending and hidden, revisions when a
// similar skill exists or after a correction, user facts (prefilter, merge, secret refusal, pending not injected,
// confirmed injected within the cap, auto-confirm).
import { createHmac } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { candidateReason, isCorrection, skillsUsed, compressSteps, parseSkill, similarSkill, factPrefilter, parseFacts, looksSecret, sameFact, aboutUserText } from '../learnrules.js';
let pass = 0;
const failed = [];
async function test(name, fn) { try {
    await fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    failed.push(name);
    console.log('  FAIL', name, '-', e.message);
} }
const ok = (c, msg) => { if (!c)
    throw new Error(msg || 'check failed'); };
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`${msg || 'mismatch'}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
console.log('Learning rules (local)');
const call = (i, tool = 'Bash', input = 'ls') => ({ type: 'tool_call', id: 'c' + i, tool, input });
const res = (i, tool = 'Bash', error = false) => ({ type: 'tool_result', id: 'c' + i, tool, error });
const end = (status = 'done') => ({ type: 'run_end', status });
await test('8+ tool calls in a finished run is a candidate; 7 is not; a failed run never is', () => {
    const many = (n) => Array.from({ length: n }, (_, i) => call(i));
    eq(candidateReason({ events: [...many(8), end()], prompt: 'x' }), 'many-steps');
    eq(candidateReason({ events: [...many(7), end()], prompt: 'x' }), null);
    eq(candidateReason({ events: [...many(12), end('error')], prompt: 'x' }), null);
});
await test('a correction followed by a good run is a candidate', () => {
    eq(candidateReason({ events: [call(1), call(2), end()], prompt: 'No, that is wrong — use the other disk instead' }), 'corrected');
    eq(candidateReason({ events: [call(1), call(2), end()], prompt: 'thanks, now check the other disk' }), null);
});
await test('failed-then-fixed (same tool works later) is a candidate', () => {
    eq(candidateReason({ events: [call(1), res(1, 'Bash', true), call(2, 'Read'), res(2, 'Read'), call(3), res(3), end()], prompt: 'x' }), 'fixed');
    eq(candidateReason({ events: [call(1), res(1, 'Bash', true), call(2, 'Read'), res(2, 'Read'), call(3, 'Read'), res(3, 'Read'), end()], prompt: 'x' }), null);
});
await test('corrections are spotted, everyday "no problem" is not', () => {
    for (const t of ['no, the other one', 'Wrong file', "that's not what I asked", 'use port 8080 instead', 'you should have asked first', 'Stop doing that'])
        ok(isCorrection(t), t);
    for (const t of ['no problem, thanks', 'no rush', 'check the disk', 'great work'])
        ok(!isCorrection(t), t);
});
await test('skills used: hint, Skill tool and /name', () => {
    eq(skillsUsed([{ type: 'skill_hint', skills: ['a-b'] }, { type: 'tool_call', tool: 'Skill', input: '{"skill":"c-d"}' }], '/e-f now').sort(), ['a-b', 'c-d', 'e-f']);
    eq(skillsUsed([], '/compact'), []);
});
await test('steps are compressed, redacted and marked when they failed', () => {
    const s = compressSteps([call(1, 'Bash', 'curl -H token=abcdefabcdef1234 x'), res(1, 'Bash', true), ...Array.from({ length: 40 }, (_, i) => call(i + 2))]);
    ok(s.length <= 25 && s[0].includes('[failed]') && !s[0].includes('abcdefabcdef1234'), JSON.stringify(s.slice(0, 2)));
});
await test('Haiku answers: NONE and junk give nothing, a SKILL.md parses', () => {
    eq(parseSkill('NONE'), null);
    eq(parseSkill('sure! here you go'), null);
    const d = parseSkill('```markdown\n---\nname: Fix Plex\ndescription: Use when Plex is down\n---\n# Fix\n1. Check the container\n2. Restart it\n```');
    eq([d.name, d.description], ['fix-plex', 'Use when Plex is down']);
});
await test('a similar skill is found by name or 3+ shared words', () => {
    const skills = [{ name: 'restart-plex', description: 'Use when the Plex media server container is down' }];
    ok(similarSkill({ name: 'restart-plex', description: 'x' }, skills), 'same name');
    ok(similarSkill({ name: 'plex-fix', description: 'When the Plex media container stops' }, skills), 'overlap');
    ok(!similarSkill({ name: 'dns-check', description: 'Use when DNS lookups fail' }, skills), 'unrelated');
});
await test('fact prefilter: preferences and rules pass, plain tasks do not', () => {
    for (const t of ['I prefer short replies', 'From now on always use metric units', "please don't use emojis", 'My homelab runs Proxmox'])
        ok(factPrefilter(t), t);
    for (const t of ['restart the plex container', 'what is the uptime of the web server', 'ok'])
        ok(!factPrefilter(t), t);
});
await test('secrets are refused: words, known key shapes, long random strings', () => {
    for (const t of ['My wifi password is hunter2', 'Uses token ghp_abcdefghijklmnopqrstuvwxyz123456', 'Key is Zx9aQ2LmN8pR4sT6vW1yB3cD5eF7gH'])
        ok(looksSecret(t), t);
    ok(!looksSecret('Prefers short replies without emojis'), 'plain');
    eq(parseFacts('{"facts":[{"text":"The user password is x123456","category":"context"},{"text":"Prefers dark mode","category":"bogus"}]}'), [{ text: 'Prefers dark mode', category: 'preference' }]);
});
await test('duplicate facts match in other words', () => {
    ok(sameFact('Prefers short replies', 'Prefers short, brief replies'), 'same');
    ok(!sameFact('Prefers short replies', 'Uses Proxmox for the homelab'), 'different');
});
await test('About the user: most used first, within the character cap', () => {
    const rows = Array.from({ length: 100 }, (_, i) => ({ text: `Fact number ${i} about the user and their homelab setup`, hits: i, last_seen: 0 }));
    const t = aboutUserText(rows, 1500);
    ok(t.length <= 1500 && t.startsWith('- Fact number 99'), t.slice(0, 40));
});
console.log('End to end (fake Claude)');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 8801, BASE = `http://127.0.0.1:${PORT}`, PW = 'pw-learn-' + process.pid, HOOK = 'hook-learn-' + process.pid;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-learn-e2e-'));
const FAKE = path.join(ROOT, 'test/fixtures/fake-claude.mjs');
fs.chmodSync(FAKE, 0o755);
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_HOOK_TOKEN: HOOK, NIMBUS_TRUSTED_PROXIES: '', CLAUDE_BIN: FAKE, NIMBUS_SANDBOX: 'off' },
});
let log = '';
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
let cookie = '';
const req = async (method, p, body) => {
    const r = await fetch(BASE + p, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let json = null;
    try {
        json = JSON.parse(text);
    }
    catch { }
    return { status: r.status, json };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 20000) {
    for (const stop = Date.now() + ms; Date.now() < stop; await sleep(120)) {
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
    const bot = (await req('POST', '/api/bots', { name: 'Learn Bot' })).json.id;
    const thread = `bot:${bot}`;
    // Recall would paste earlier test messages (with their fake keywords) into later prompts.
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('auto_recall', '0')").run();
    await req('PUT', '/api/learn/settings', { skill_learn_daily: 20 });
    // Send a message, wait for its run to end and for any learning job it queued to finish. Returns { run, jobs }.
    const send = async (text) => {
        const before = db.prepare('SELECT COALESCE(MAX(id),0) AS n FROM runs').get().n;
        await req('POST', `/api/threads/${encodeURIComponent(thread)}/messages`, { text });
        const run = await until(() => db.prepare('SELECT id FROM runs WHERE id>? AND bot_id=? ORDER BY id LIMIT 1').get(before, bot)?.id, 'the run');
        await until(() => { const r = db.prepare('SELECT status FROM runs WHERE id=?').get(run); return r && !['queued', 'running'].includes(String(r.status)); }, 'run end');
        await sleep(300);
        await until(() => !db.prepare("SELECT 1 FROM learn_jobs WHERE status='queued'").get(), 'learning jobs');
        return { run, jobs: db.prepare('SELECT * FROM learn_jobs WHERE run_id=? ORDER BY id').all(run) };
    };
    const skills = async () => (await req('GET', '/api/extras/skills')).json.items;
    const botHas = (name) => fs.existsSync(path.join(DATA, 'bots', String(bot), '.claude', 'skills', name));
    const brief = () => fs.readFileSync(path.join(DATA, 'bots', String(bot), 'CLAUDE.md'), 'utf8');
    await test('an ordinary short run queues nothing (no Claude call)', async () => {
        const { jobs } = await send('check the time');
        eq(jobs.length, 0, 'jobs');
    });
    await test('a many-step run becomes a pending skill draft, hidden from bots, with a note in the chat', async () => {
        const { jobs } = await send('MANYSTEPS clean up the disk on the web server FAKE_NAME=disk-cleanup');
        eq(jobs.map((j) => [j.kind, j.status]), [['skill', 'done']]);
        const s = (await skills()).find((x) => x.name === 'disk-cleanup');
        ok(s && s.pending && s.auto && s.thread === thread && s.reason === 'many-steps', JSON.stringify(s));
        ok(!botHas('disk-cleanup'), 'a pending draft reached a bot');
        ok(db.prepare("SELECT 1 FROM messages WHERE thread=? AND kind='note' AND body LIKE 'I drafted a skill from this: disk-cleanup%'").get(thread), 'note');
    });
    await test('NONE produces nothing', async () => {
        const n = (await skills()).length;
        const { jobs } = await send('MANYSTEPS one-off look around FAKE_NONE');
        eq(jobs.map((j) => j.status), ['none']);
        eq((await skills()).length, n, 'skills');
    });
    await test('failed-then-fixed runs are candidates', async () => {
        const { jobs } = await send('FAILFIX get foo running FAKE_NONE');
        eq(JSON.parse(String(jobs[0].payload)).reason, 'fixed');
    });
    await test('sharing a draft gives it to the bots', async () => {
        eq((await req('POST', '/api/extras/skills/disk-cleanup/approve', {})).status, 200);
        ok(botHas('disk-cleanup'), 'not synced');
    });
    await test('a draft similar to an existing skill becomes a revision proposal, not a new skill', async () => {
        const { jobs } = await send('MANYSTEPS free space again FAKE_NAME=clear-disk-space');
        eq(jobs[0].result, 'revision of disk-cleanup');
        const all = await skills();
        ok(!all.some((x) => x.name === 'clear-disk-space'), 'new skill made');
        const s = all.find((x) => x.name === 'disk-cleanup');
        ok(s.proposal && s.proposal.body && !s.pending, 'proposal');
    });
    await test('rejecting a proposal keeps the skill as it was', async () => {
        const before = (await skills()).find((x) => x.name === 'disk-cleanup').body;
        eq((await req('DELETE', '/api/extras/skills/disk-cleanup/proposal', {})).status, 200);
        const s = (await skills()).find((x) => x.name === 'disk-cleanup');
        ok(!s.proposal && s.body === before, 'changed');
    });
    await test('a correction after a skill was used proposes a revision of that skill; accepting applies it', async () => {
        await send('USESKILL:disk-cleanup tidy the disk');
        const { jobs } = await send("no, that's wrong: you should have checked first");
        ok(jobs.some((j) => j.kind === 'revise' && j.status === 'done'), JSON.stringify(jobs));
        ok(!jobs.some((j) => j.kind === 'skill'), 'also drafted a new skill');
        const s = (await skills()).find((x) => x.name === 'disk-cleanup');
        ok(/REVISED/.test(s.proposal?.body || '') && !/REVISED/.test(s.body), 'proposal only');
        eq((await req('POST', '/api/extras/skills/disk-cleanup/proposal', {})).status, 200);
        ok(/REVISED/.test((await skills()).find((x) => x.name === 'disk-cleanup').body), 'not applied');
        ok(/REVISED/.test(fs.readFileSync(path.join(DATA, 'bots', String(bot), '.claude', 'skills', 'disk-cleanup', 'SKILL.md'), 'utf8')), 'not synced');
    });
    await test('the daily cap stops skill calls (job marked capped)', async () => {
        const cur = (await req('GET', '/api/learn/settings')).json.today.skills;
        await req('PUT', '/api/learn/settings', { skill_learn_daily: cur });
        const { jobs } = await send('MANYSTEPS after the cap');
        eq(jobs.map((j) => j.status), ['capped']);
        await req('PUT', '/api/learn/settings', { skill_learn_daily: 20 });
    });
    await test('the switch turns skill learning off', async () => {
        await req('PUT', '/api/learn/settings', { skill_learn: false });
        const { jobs } = await send('MANYSTEPS while off');
        eq(jobs.length, 0);
        await req('PUT', '/api/learn/settings', { skill_learn: true });
    });
    const profile = async () => (await req('GET', '/api/profile')).json.items;
    await test('a preference becomes a pending fact, not in any bot prompt yet', async () => {
        const { jobs } = await send('I prefer short replies please. FACT:style:Prefers short replies');
        ok(jobs.some((j) => j.kind === 'user' && j.status === 'done'), JSON.stringify(jobs));
        const f = (await profile()).find((x) => x.text === 'Prefers short replies');
        ok(f && f.status === 'pending' && f.category === 'style' && f.source === thread, JSON.stringify(f));
        await send('check the time');
        ok(!brief().includes('Prefers short replies'), 'pending fact injected');
    });
    await test('the same fact again merges (hits go up)', async () => {
        await send('Again, I prefer brief answers. FACT:style:Prefers short, brief replies');
        const fs2 = (await profile()).filter((x) => /short/.test(x.text));
        eq(fs2.length, 1);
        eq(fs2[0].hits, 2);
    });
    await test('secret-looking facts are never stored', async () => {
        await send('I always use the same one. FACT:context:My wifi password is hunter2hunter2');
        ok(!(await profile()).some((x) => /hunter2|password/i.test(x.text)), 'stored');
        ok(!fs.readFileSync(path.join(DATA, 'nimbus.db')).includes('hunter2hunter2 '), 'raw');
        eq((await req('POST', '/api/profile', { text: 'API key is abc' })).status, 400, 'manual add');
    });
    await test('plain task messages skip the user model (no call)', async () => {
        const { jobs } = await send('restart the plex container FACT:context:Uses Plex');
        ok(!jobs.some((j) => j.kind === 'user'), 'queued');
    });
    await test('a confirmed fact is injected as About the user', async () => {
        const f = (await profile()).find((x) => /short/.test(x.text));
        eq((await req('PATCH', `/api/profile/${f.id}`, { status: 'confirmed' })).status, 200);
        await send('check the time');
        ok(/## About the user[\s\S]*Prefers short replies/.test(brief()), 'not injected');
    });
    await test('deleting a fact rejects it, so it is not learned again', async () => {
        const { jobs } = await send('I use Proxmox at home. FACT:context:Uses Proxmox at home');
        ok(jobs.some((j) => j.kind === 'user'));
        const f = (await profile()).find((x) => /Proxmox/.test(x.text));
        await req('DELETE', `/api/profile/${f.id}`, {});
        await send('I use Proxmox at home, remember. FACT:context:Uses Proxmox at home');
        ok(!(await profile()).some((x) => /Proxmox/.test(x.text)), 'came back');
    });
    await test('auto-confirm puts new facts straight in use', async () => {
        await req('PUT', '/api/learn/settings', { user_learn_auto_confirm: true });
        await send('I always want metric units. FACT:preference:Wants metric units');
        eq((await profile()).find((x) => /metric/.test(x.text))?.status, 'confirmed');
    });
    await test('opposite preferences wait for review even with auto-confirm on', async () => {
        await send('I always want imperial units. FACT:preference:Wants imperial units');
        const fact = (await profile()).find(x => x.text === 'Wants imperial units');
        eq([fact?.status, fact?.conflict], ['pending', 'Wants metric units']);
        ok(!sameFact('Always use emojis in messages', 'Never use emojis in messages'), 'opposites merged');
    });
    await test('the user-model daily cap holds', async () => {
        const cur = (await req('GET', '/api/learn/settings')).json.today.user;
        await req('PUT', '/api/learn/settings', { user_learn_daily: cur });
        const { jobs } = await send('I never want emojis. FACT:style:No emojis');
        eq(jobs.filter((j) => j.kind === 'user').map((j) => j.status), ['capped']);
    });
}
catch (e) {
    failed.push('setup');
    console.log('  FAIL setup -', e.message);
}
finally {
    srv.kill('SIGTERM');
    await sleep(300);
    fs.rmSync(DATA, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
