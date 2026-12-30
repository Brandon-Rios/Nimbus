// Generated from src/codeide.ts by npm run build. Edit the TypeScript source.
// Nimbus Code, the rest of the IDE: pull requests with checks and review comments and issues as tasks (githost.js: GitHub, GitLab, Forgejo, Bitbucket, Azure DevOps, Linear, Jira),
// search in files, history (commit diff, revert, blame), merge-conflict helper, problems (lint/type errors),
// setup command and secrets per project, tests after every turn, best-of-2 attempts.
// All local git work and calls to the Git site: no Claude usage, except the buttons that send work to the bot.
import fs from 'node:fs';
import path from 'node:path';
import { q, getSetting, setSetting, Capped } from './db.js';
import { addMessage } from './runner.js';
import { broadcast } from './events.js';
import { runCommand } from './command.js';
import { settled } from './checks.js';
import * as TH from './threads.js';
import * as Code from './code.js';
import { HOSTS, ISSUE_KEY, oops } from './githost.js';
import { hostFor, issuesFrom, registerGitAccounts, setIssuesFrom, tracker } from './gitaccounts.js';
const err = (msg, status = 400) => Object.assign(new Error(msg), { status });
const need = (key) => { const c = Code.threadCode(key); if (!c)
    throw err('Not a code thread', 404); return c; };
const git = (cwd, args, o) => Code.git(cwd, args, o);
const tryGit = (cwd, args, o) => Code.git(cwd, args, o).catch(() => '');
const clip = (s, n) => (s.length > n ? s.slice(-n) : s);
const sh = (cmd, cwd, env, timeout = 180_000) => runCommand(cmd, { cwd, env, timeout, max: 400_000 }).done;
// ---------- project settings: setup command, secrets, tests after every turn, lint ----------
function getSettings(pid) {
    const s = Code.codeSettings(pid);
    let env = {};
    try {
        env = JSON.parse(s.env || '{}');
    }
    catch (e) {
        console.error('code env of project', pid, e.message);
    }
    return { setup_cmd: s.setup_cmd || '', auto_test: !!s.auto_test, lint_cmd: s.lint_cmd || '', env: Object.keys(env), issues_from: issuesFrom(pid) }; // values never go back to the browser
}
function putSettings(pid, b) {
    if (typeof b.issues_from === 'string')
        setIssuesFrom(pid, b.issues_from);
    const cur = Code.codeSettings(pid);
    let env = {};
    try {
        env = JSON.parse(cur.env || '{}');
    }
    catch (e) {
        console.error('code env of project', pid, e.message);
    }
    // env: { NAME: "value" } sets, { NAME: null } removes, a missing name is left as it was.
    for (const [k, v] of Object.entries(b.env || {})) {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k))
            throw err(`Bad variable name: ${k}`);
        if (v === null)
            delete env[k];
        else
            env[k] = String(v);
    }
    q(`INSERT INTO code_settings (project_id, setup_cmd, env, auto_test, lint_cmd) VALUES (?,?,?,?,?)
     ON CONFLICT(project_id) DO UPDATE SET setup_cmd=excluded.setup_cmd, env=excluded.env, auto_test=excluded.auto_test, lint_cmd=excluded.lint_cmd`)
        .run(pid, String(b.setup_cmd ?? cur.setup_cmd ?? '').trim(), JSON.stringify(env), b.auto_test === undefined ? cur.auto_test : b.auto_test ? 1 : 0, String(b.lint_cmd ?? cur.lint_cmd ?? '').trim());
    return getSettings(pid);
}
// A new branch folder has no installed packages: run the project's setup command there (or a sensible default).
const setups = new Capped(300); // thread -> { running, ok, cmd, out, at }
function defaultSetup(dir) {
    const has = (f) => fs.existsSync(path.join(dir, f));
    if (has('package.json'))
        return has('pnpm-lock.yaml') ? 'pnpm install --frozen-lockfile' : has('yarn.lock') ? 'yarn install --frozen-lockfile' : has('package-lock.json') ? 'npm ci --no-audit --no-fund' : 'npm install --no-audit --no-fund';
    if (has('requirements.txt'))
        return 'python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt';
    if (has('pyproject.toml'))
        return 'python3 -m venv .venv && .venv/bin/pip install -q -e .';
    return '';
}
async function runSetup(key, dir, p) {
    const cmd = Code.codeSettings(p.id).setup_cmd || defaultSetup(dir);
    if (!cmd || setups.get(key)?.running)
        return setups.get(key) || null;
    const st = { running: true, cmd, out: '', at: Date.now() };
    setups.set(key, st);
    broadcast('code_changed', { thread: key });
    const r = await sh(cmd, dir, Code.codeEnv(p.id, { CI: '1' }), 15 * 60_000);
    Object.assign(st, { running: false, ok: r.code === 0, out: clip(r.out, 30_000), secs: Math.round((Date.now() - st.at) / 1000) });
    broadcast('code_changed', { thread: key });
    if (!st.ok)
        addMessage(key, 'system', 'note', `⚠ Setup for this branch failed (\`${cmd}\`, exit ${r.code}). Tests and preview may not work until it's fixed. See Code panel → Overview.`);
    return st;
}
Code.hooks.threadReady.push((key, dir, p) => { runSetup(key, dir, p).catch(() => { }); });
// Tests after every turn that changed files (project setting). Free: runs locally.
Code.hooks.turnDone.push((runId) => {
    const cp = q('SELECT thread FROM checkpoints WHERE run_id=?').get(runId);
    if (!cp)
        return;
    const c = Code.threadCode(cp.thread);
    if (!c || !Code.codeSettings(c.p.id).auto_test || !Code.testCommand(c.cwd, c.p))
        return;
    void settled(Code.startTests(cp.thread)).then((r) => {
        if (r.state !== 'passed' && r.state !== 'failed')
            return;
        const tail = r.out.split('\n').slice(-40).join('\n'), ok = r.state === 'passed';
        addMessage(cp.thread, 'system', 'testrun', { ok, code: r.code, secs: r.secs, cmd: r.cmd, out: ok ? '' : clip(tail, 6000), runId });
    }).catch((e) => console.error('tests after turn', e.message));
});
// ---------- search ----------
async function search(key, text, { regex = false, cased = false } = {}) {
    const { cwd } = need(key);
    text = String(text || '');
    if (text.length < 2)
        return { hits: [] };
    const out = await tryGit(cwd, ['grep', '-n', '-I', '--no-color', '--untracked', '--exclude-standard', ...(regex ? ['-E'] : ['-F']), ...(cased ? [] : ['-i']), '-e', text, '--', '.', ':!node_modules', ':!*.min.js', ':!package-lock.json'], { max: 4 << 20, timeout: 20_000 });
    const hits = [];
    for (const l of out.split('\n')) {
        const m = /^(.+?):(\d+):(.*)$/.exec(l);
        if (m)
            hits.push({ file: m[1], line: Number(m[2]), text: m[3].slice(0, 300) });
        if (hits.length >= 500)
            break;
    }
    return { hits, more: hits.length >= 500 };
}
// ---------- history ----------
async function log(key, file) {
    const { cwd } = need(key);
    const out = await tryGit(cwd, ['log', '-n', '200', '--format=%H%x1f%h%x1f%an%x1f%at%x1f%s%x1f%P', ...(file ? ['--follow', '--', file] : [])]);
    return { commits: out.trim().split('\n').filter(Boolean).map((l) => { const [sha, short, author, at, subject, parents] = l.split('\x1f'); return { sha, short, author, at: Number(at), subject, merge: parents.split(' ').length > 1 }; }) };
}
async function revert(key, sha) {
    const { cwd } = need(key);
    if (!/^[0-9a-f]{7,40}$/.test(String(sha)))
        throw err('Bad commit');
    if ((await git(cwd, ['status', '--porcelain', '--untracked-files=no'])).trim())
        throw err('Commit or undo your current changes first', 409);
    const merge = (await git(cwd, ['rev-list', '--parents', '-n', '1', sha])).trim().split(' ').length > 2;
    try {
        await git(cwd, ['revert', '--no-edit', ...(merge ? ['-m', '1'] : []), sha], { env: await Code.authorEnv(cwd) });
    }
    catch {
        await tryGit(cwd, ['revert', '--abort']);
        throw err('That commit can’t be reverted cleanly (later changes touch the same lines). Ask the bot to revert it.', 409);
    }
    Code.changedNow(key);
    return { ok: true };
}
async function blame(key, file) {
    const { cwd } = need(key);
    const out = await git(cwd, ['blame', '--line-porcelain', '--', String(file)], { max: 16 << 20 }).catch(() => { throw err('No history for that file yet'); });
    const lines = [], info = {};
    let cur = null;
    for (const l of out.split('\n')) {
        const h = /^([0-9a-f]{40}) \d+ (\d+)/.exec(l);
        if (h) {
            cur = info[h[1]] ||= { sha: h[1].slice(0, 7) };
            cur.n = Number(h[2]);
            continue;
        }
        if (!cur)
            continue;
        if (l.startsWith('author '))
            cur.author = l.slice(7);
        else if (l.startsWith('author-time '))
            cur.at = Number(l.slice(12));
        else if (l.startsWith('summary '))
            cur.summary = l.slice(8);
        else if (l.startsWith('\t'))
            lines.push({ sha: cur.sha, author: cur.author, at: cur.at, summary: cur.summary, text: l.slice(1) });
    }
    return { file, lines: lines.slice(0, 20000) };
}
// ---------- merge conflicts ----------
// Bring the base branch into this branch's folder; conflicts stay there for you (or the bot) to pick per section.
async function syncBase(key) {
    const c = need(key);
    if (!c.t.branch)
        throw err('This chat works on the main branch');
    if ((await git(c.cwd, ['status', '--porcelain', '--untracked-files=no'])).trim())
        throw err('Commit your changes on this branch first', 409);
    try {
        await git(c.cwd, ['merge', '--no-ff', '-m', `Merge ${c.t.base} into ${c.t.branch}`, c.t.base], { env: await Code.authorEnv(c.cwd) });
        Code.changedNow(key);
        return { ok: true, conflicts: [] };
    }
    catch {
        const files = await conflictFiles(c.cwd);
        if (!files.length) {
            await tryGit(c.cwd, ['merge', '--abort']);
            throw err('The merge failed for another reason');
        }
        Code.changedNow(key);
        return { ok: false, conflicts: files };
    }
}
const conflictFiles = async (cwd) => (await tryGit(cwd, ['diff', '--name-only', '--diff-filter=U'])).trim().split('\n').filter(Boolean);
function parseConflicts(text) {
    const parts = [];
    let buf = [], mode = null, ours = [], theirs = [], labels = {};
    for (const line of text.split('\n')) {
        if (mode === null && line.startsWith('<<<<<<< ')) {
            parts.push({ t: 'text', s: buf.join('\n'), lines: buf });
            buf = [];
            mode = 'ours';
            ours = [];
            theirs = [];
            labels = { ours: line.slice(8) };
            continue;
        }
        if (mode === 'ours' && line.startsWith('||||||| ')) {
            mode = 'base';
            continue;
        }
        if ((mode === 'ours' || mode === 'base') && line.startsWith('=======')) {
            mode = 'theirs';
            continue;
        }
        if (mode === 'theirs' && line.startsWith('>>>>>>> ')) {
            labels.theirs = line.slice(8);
            parts.push({ t: 'conflict', ours: ours.join('\n'), theirs: theirs.join('\n'), o: ours, th: theirs, labels });
            mode = null;
            continue;
        }
        if (mode === 'ours')
            ours.push(line);
        else if (mode === 'theirs')
            theirs.push(line);
        else if (mode === null)
            buf.push(line);
    }
    parts.push({ t: 'text', s: buf.join('\n'), lines: buf });
    return parts;
}
async function conflicts(key) {
    const c = need(key), files = await conflictFiles(c.cwd);
    const merging = fs.existsSync(path.join((await tryGit(c.cwd, ['rev-parse', '--git-dir'])).trim().replace(/^(?!\/)/, c.cwd + '/'), 'MERGE_HEAD'));
    return { merging, base: c.t.base, branch: c.t.branch, files: files.map((f) => { let t = ''; try {
            t = fs.readFileSync(path.join(c.cwd, f), 'utf8');
        }
        catch { } return { file: f, parts: parseConflicts(t).map(({ lines, o, th, ...x }) => x) }; }) };
}
async function resolve(key, file, picks) {
    const c = need(key);
    const full = path.join(c.cwd, file);
    if (!(await conflictFiles(c.cwd)).includes(file))
        throw err('That file has no conflicts');
    const parts = parseConflicts(fs.readFileSync(full, 'utf8'));
    let i = 0;
    const text = parts.flatMap((p) => { if (p.t === 'text')
        return p.lines; const k = picks[i++]; return k === 'theirs' ? p.th : k === 'both' ? [...p.o, ...p.th] : p.o; }).join('\n');
    fs.writeFileSync(full, text);
    await git(c.cwd, ['add', '--', file]);
    Code.changedNow(key, file);
    return { ok: true, left: (await conflictFiles(c.cwd)).length };
}
async function finishMerge(key) {
    const c = need(key);
    if ((await conflictFiles(c.cwd)).length)
        throw err('Some files still have conflicts', 409);
    await git(c.cwd, ['commit', '--no-edit'], { env: await Code.authorEnv(c.cwd) });
    Code.changedNow(key);
    return { ok: true };
}
// ---------- problems (lint / type errors) ----------
async function has(cmd) { return (await sh(`command -v ${cmd}`, '/', process.env, 5000)).code === 0; }
async function lintCommand(cwd, p) {
    const own = Code.codeSettings(p.id).lint_cmd;
    if (own)
        return own;
    const f = (x) => fs.existsSync(path.join(cwd, x));
    let pk = {};
    try {
        pk = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
    }
    catch { }
    const cmds = [];
    if (f('tsconfig.json') && fs.existsSync(path.join(cwd, 'node_modules/.bin/tsc')))
        cmds.push('node_modules/.bin/tsc --noEmit --pretty false -p .');
    if (fs.existsSync(path.join(cwd, 'node_modules/.bin/eslint')))
        cmds.push('node_modules/.bin/eslint -f unix .');
    else if (pk.scripts?.lint)
        cmds.push('npm run -s lint');
    if (f('pyproject.toml') || f('requirements.txt') || f('setup.py')) {
        if (await has('ruff'))
            cmds.push('ruff check --output-format concise .');
        else if ((await sh('python3 -m pyflakes --version', '/', process.env, 5000)).code === 0)
            cmds.push('python3 -m pyflakes .');
    }
    if (f('go.mod') && await has('go'))
        cmds.push('go vet ./...');
    return cmds.join(' ; ');
}
async function problems(key) {
    const c = need(key), cmd = await lintCommand(c.cwd, c.p);
    if (!cmd)
        return { cmd: '', problems: [], note: 'No linter or type checker found. Set a lint command in the project settings (e.g. npx eslint -f unix .).' };
    const r = await sh(cmd, c.cwd, Code.codeEnv(c.p.id, { CI: '1', FORCE_COLOR: '0' }), 5 * 60_000);
    const list = [];
    for (const l of r.out.split('\n')) {
        let m = /^(?:\.\/)?([^\s:(][^:(]*?)\((\d+),(\d+)\):\s*(.+)$/.exec(l) || /^(?:\.\/)?([^\s:][^:]*?):(\d+):(?:(\d+):)?\s*(.+)$/.exec(l);
        if (!m)
            continue;
        const file = m[1].startsWith(c.cwd) ? path.relative(c.cwd, m[1]) : m[1];
        if (!fs.existsSync(path.join(c.cwd, file)))
            continue;
        list.push({ file, line: Number(m[2]), col: Number(m[3] || 0), msg: m[4].slice(0, 400), level: /warn/i.test(m[4]) ? 'warning' : 'error' });
        if (list.length >= 1000)
            break;
    }
    return { cmd, ok: r.code === 0, problems: list, out: list.length ? '' : clip(r.out, 6000) };
}
// ---------- the Git site: pull request, checks, reviews, issues ----------
const siteOf = async (c) => hostFor((await tryGit(c.repo, ['remote', 'get-url', 'origin'])).trim());
async function prInfo(key) {
    const c = need(key), { repo, host } = await siteOf(c), branch = c.t.branch || (await git(c.cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
    const site = { slug: repo.slug, host: repo.host, site: HOSTS[repo.kind].name, word: HOSTS[repo.kind].pr, can: host.can, branch, base: c.t.base };
    const pr = await host.find(branch, c.t.base);
    if (!pr)
        return { ...site, pr: null };
    const [checks, talk, mine] = await Promise.all([host.checks(pr), host.talk(pr), tryGit(c.cwd, ['rev-parse', 'HEAD'])]);
    const { node, ...shown } = pr;
    void node;
    // unpushed: the pull request doesn't have the commits here yet.
    return { ...site, pr: shown, checks, comments: talk.comments, reviews: talk.reviews, unpushed: !!pr.sha && !!mine.trim() && !mine.trim().startsWith(pr.sha) };
}
async function openPr(key, { title, body, draft }) {
    const c = need(key);
    if (!c.t.branch)
        throw err('Pull requests need a chat with its own branch');
    const { host } = await siteOf(c);
    if ((await git(c.cwd, ['status', '--porcelain', '--untracked-files=no'])).trim())
        throw err('Commit your changes first', 409);
    await Code.push(key);
    return host.open({ title: String(title || c.t.title || c.t.branch).slice(0, 200), body: String(body || ''), head: c.t.branch, base: c.t.base, draft: !!draft });
}
// What you press on the pull request: reply, merge, close, reopen, or take it out of draft. The page sends the pull
// request it was showing, so nothing happens to one you haven't seen.
async function prAct(key, b) {
    const c = need(key), { repo, host } = await siteOf(c), branch = c.t.branch || (await git(c.cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
    const pr = await host.find(branch, c.t.base);
    if (!pr)
        throw err('No pull request yet');
    const name = `${HOSTS[repo.kind].pr} #${pr.number}`;
    if (pr.number !== Number(b.number))
        throw err('Another pull request is open for this branch now. Refresh first.', 409);
    if (b.do === 'comment') {
        const t = String(b.text || '').trim();
        if (!t)
            throw err('Write something first');
        await host.comment(pr, t.slice(0, 60_000));
        return { ok: true };
    }
    if (b.do === 'merge') {
        if (pr.state !== 'open')
            throw err(`It’s already ${pr.state}`, 409);
        if (pr.draft)
            throw err('It’s still a draft', 409);
        if (!pr.sha || pr.sha !== b.sha)
            throw oops('The branch has new commits since you looked. Refresh and check them first.', 409);
        if (!host.can.merge.includes(b.how))
            throw err('Pick how to merge');
        await host.merge(pr, b.how);
        addMessage(key, 'system', 'note', `Merged ${name} into ${pr.base}.`);
        return { ok: true };
    }
    if (b.do === 'close' || b.do === 'reopen') {
        if (pr.state === 'merged')
            throw err('It’s already merged', 409);
        await host.state(pr, b.do === 'reopen');
        addMessage(key, 'system', 'note', `${b.do === 'close' ? 'Closed' : 'Reopened'} ${name}.`);
        return { ok: true };
    }
    if (b.do === 'ready') {
        await host.ready(pr);
        return { ok: true };
    }
    throw err('Unknown action');
}
function fixMessage(info, which) {
    const bad = info.checks.filter((x) => ['failure', 'timed_out', 'cancelled', 'action_required', 'error'].includes(x.state)), open = info.comments.filter((x) => !x.resolved);
    const parts = [`${info.word[0].toUpperCase() + info.word.slice(1)} #${info.pr.number} (${info.pr.url}) needs work.`];
    if (which !== 'comments' && bad.length)
        parts.push('Failing checks:\n' + bad.map((x) => `- ${x.name}: ${x.summary.slice(0, 1500) || '(no summary)'}${x.url ? ` (${x.url})` : ''}`).join('\n'));
    if (which !== 'checks' && open.length)
        parts.push('Review comments:\n' + open.slice(-20).map((x) => `- ${x.who}${x.file ? ` on ${x.file}${x.line ? ':' + x.line : ''}` : ''}: ${x.body.slice(0, 1200)}`).join('\n'));
    parts.push('Fix them on this branch and run the tests. Reply with what you changed for each item. Don’t push; I’ll push from Nimbus.');
    return parts.join('\n\n');
}
// A project's issues: from its Git site, or from the Linear team or Jira project picked in its settings.
async function source(c) {
    const [name, team] = issuesFrom(c.p.id).split(':');
    if (team) {
        const t = tracker(name);
        return { name: name === 'linear' ? 'Linear' : 'Jira', slug: team, list: () => t.issues(team), one: (id) => t.issue(id) };
    }
    const { repo, host } = await siteOf(c);
    return { name: HOSTS[repo.kind].name, slug: repo.slug, list: () => host.issues(), one: (id) => host.issue(id) };
}
async function issues(key) { const s = await source(need(key)); return { from: s.name, slug: s.slug, issues: await s.list() }; }
// ---------- start a task: from an issue, or a second attempt at the same task ----------
async function newTask(c, botId, title, text, postToThread) {
    const key = TH.createThread({ botId, title, projectId: c.p.id });
    try {
        await Code.setupThread(Number(key.slice(2)), true);
    }
    catch (e) {
        TH.deleteThread(Number(key.slice(2)));
        throw err(`Couldn't make the branch: ${e.message}`);
    }
    broadcast('state_changed', {});
    postToThread(key, text);
    return key;
}
async function issueTask(key, id, botId, postToThread) {
    const c = need(key);
    id = String(id || '').trim();
    if (!/^\d{1,12}$/.test(id) && !ISSUE_KEY.test(id))
        throw err('Which issue?');
    const s = await source(c), i = await s.one(id), ref = /^\d+$/.test(i.id) ? '#' + i.id : i.id;
    const text = `Work on ${s.name} issue ${ref}: ${i.title}\n${i.url}\n\n${(i.body || '(no description)').slice(0, 12000)}${i.talk.length ? '\n\nComments:\n' + i.talk.map((x) => `- ${x.who}: ${x.body.slice(0, 1500)}`).join('\n') : ''}\n\nFix it on this branch, add or update tests, and reply with what you changed. When I open the pull request from Nimbus I'll mention "Fixes ${ref}".`;
    return { key: await newTask(c, botId || c.t.bot_id, `${ref} ${i.title}`.slice(0, 80), text, postToThread) };
}
async function another(key, botId, postToThread) {
    const c = need(key);
    const first = q("SELECT body FROM messages WHERE thread=? AND author='user' ORDER BY id LIMIT 1").get(key);
    if (!first?.body)
        throw err('This chat has no task to try again');
    const nk = await newTask(c, botId || c.t.bot_id, `${(c.t.title || 'task').replace(/ \(try \d\)$/, '')} (try 2)`.slice(0, 80), first.body, postToThread);
    setSetting('code_pair:' + nk, key);
    setSetting('code_pair:' + key, nk);
    return { key: nk };
}
async function branchSummary(key) {
    const c = Code.threadCode(key);
    if (!c)
        return null;
    const range = c.t.base ? `${c.t.base}...HEAD` : 'HEAD';
    const [committed, working] = await Promise.all([tryGit(c.cwd, ['diff', '--numstat', range]), tryGit(c.cwd, ['diff', '--numstat', 'HEAD'])]);
    const files = new Map();
    for (const l of (committed + '\n' + working).split('\n').filter(Boolean)) {
        const [a, d, ...f] = l.split('\t');
        const k = f.join('\t'), o = files.get(k) || { file: k, add: 0, del: 0 };
        o.add += Number(a) || 0;
        o.del += Number(d) || 0;
        files.set(k, o);
    }
    const t = q('SELECT title, bot_id FROM threads WHERE id=?').get(c.t.id);
    const run = q("SELECT status, cost_usd FROM runs WHERE thread=? ORDER BY id DESC LIMIT 1").get(key);
    const cost = q('SELECT SUM(cost_usd) AS c FROM runs WHERE thread=?').get(key).c || 0;
    return { key, title: t.title, bot: t.bot_id, branch: c.t.branch, files: [...files.values()], add: [...files.values()].reduce((s, f) => s + f.add, 0), del: [...files.values()].reduce((s, f) => s + f.del, 0), busy: ['queued', 'running'].includes(run?.status), cost: Math.round(cost * 100) / 100 };
}
// ---------- routes ----------
export function registerCodeIde(route, { json, body, postToThread }) {
    registerGitAccounts(route, { json, body, remotes: Code.allRemotes });
    const T = (fn) => async (req, res, p, url) => { try {
        json(res, 200, await fn(decodeURIComponent(p.thread || ''), req, url, p));
    }
    catch (e) {
        json(res, e.status || 500, { error: e.message });
    } };
    route('GET', '/api/code2/project/:id/settings', (req, res, p) => json(res, 200, getSettings(Number(p.id))));
    route('PUT', '/api/code2/project/:id/settings', async (req, res, p) => { try {
        json(res, 200, putSettings(Number(p.id), await body(req)));
    }
    catch (e) {
        json(res, e.status || 500, { error: e.message });
    } });
    route('GET', '/api/code2/:thread/status', T(async (k) => { const c = need(k); return { conflicts: (await conflictFiles(c.cwd)).length, setup: setups.get(k) || null, setupCmd: Code.codeSettings(c.p.id).setup_cmd || defaultSetup(c.cwd), settings: getSettings(c.p.id), pair: getSetting('code_pair:' + k) || null }; }));
    route('POST', '/api/code2/:thread/setup', T(async (k) => { const c = need(k); runSetup(k, c.cwd, c.p); return { ok: true }; }));
    route('GET', '/api/code2/:thread/search', T((k, req, url) => search(k, url.searchParams.get('q'), { regex: url.searchParams.get('regex') === '1', cased: url.searchParams.get('case') === '1' })));
    route('GET', '/api/code2/:thread/log', T((k, req, url) => log(k, url.searchParams.get('file') || '')));
    route('POST', '/api/code2/:thread/revert', T(async (k, req) => revert(k, (await body(req)).sha)));
    route('GET', '/api/code2/:thread/blame', T((k, req, url) => blame(k, url.searchParams.get('path'))));
    route('POST', '/api/code2/:thread/sync-base', T((k) => syncBase(k)));
    route('GET', '/api/code2/:thread/conflicts', T((k) => conflicts(k)));
    route('POST', '/api/code2/:thread/conflicts/resolve', T(async (k, req) => { const b = await body(req); return resolve(k, String(b.file), b.picks || []); }));
    route('POST', '/api/code2/:thread/conflicts/finish', T((k) => finishMerge(k)));
    route('POST', '/api/code2/:thread/conflicts/abort', T(async (k) => { await git(need(k).cwd, ['merge', '--abort']); Code.changedNow(k); return { ok: true }; }));
    route('GET', '/api/code2/:thread/problems', T((k) => problems(k)));
    route('GET', '/api/code2/:thread/pr', T((k) => prInfo(k)));
    route('POST', '/api/code2/:thread/pr', T(async (k, req) => openPr(k, await body(req))));
    route('POST', '/api/code2/:thread/pr/fix', T(async (k, req) => { const info = await prInfo(k); if (!info.pr)
        throw err('No pull request yet'); postToThread(k, fixMessage(info, (await body(req)).which)); return { ok: true }; }));
    route('POST', '/api/code2/:thread/pr/act', T(async (k, req) => prAct(k, await body(req))));
    route('GET', '/api/code2/:thread/issues', T((k) => issues(k)));
    route('POST', '/api/code2/:thread/issue-task', T(async (k, req) => { const b = await body(req); return issueTask(k, b.id ?? b.number, b.botId, postToThread); }));
    // "Host this app": a new chat with the server bot about this project. It proposes a container on the
    // LAN and waits for your OK on its approval card before creating anything.
    route('POST', '/api/code2/:thread/host', T(async (k) => {
        const c = need(k);
        const key = TH.createThread({ botId: 4, title: `Host ${c.p.name}`.slice(0, 80) });
        const preview = c.p.preview_cmd || '(not set: ask the Code agent to work out how to run it)';
        postToThread(key, [
            `Please host the Nimbus Code project "${c.p.name}" on its own container.`,
            `Folder of the working branch: ${c.cwd}`,
            `Preview command: ${preview}`,
            'Access: LAN only (no public DNS record, no internet exposure).',
            'Propose the container first (CT ID, hostname, IP, cores/RAM/disk, storage, the LAN URL and the preview command), then wait for my OK on your approval card. Create nothing before that. After it runs, reply with the URL and record the address in team memory.',
        ].join('\n'));
        return { key };
    }));
    route('POST', '/api/code2/:thread/another', T(async (k, req) => another(k, (await body(req)).botId, postToThread)));
    route('GET', '/api/code2/:thread/compare', T(async (k) => { const o = getSetting('code_pair:' + k); return { a: await branchSummary(k), b: o ? await branchSummary(o) : null }; }));
    route('POST', '/api/code2/:thread/keep', T(async (k) => {
        const o = getSetting('code_pair:' + k);
        if (!o)
            throw err('No other attempt');
        TH.updateThread(Number(o.slice(2)), { archived: true });
        setSetting('code_pair:' + k, '');
        setSetting('code_pair:' + o, '');
        addMessage(k, 'system', 'note', 'Kept this attempt; the other one was archived (its branch is still there).');
        broadcast('state_changed', {});
        return { ok: true };
    }));
}
// Injected into the app preview (server.js proxy). Reports console errors, uncaught errors and failed requests to
// the Nimbus code panel, and when asked, lets you click an element to describe it to the bot.
export const PROBE = `(()=>{if(window.parent===window||window.__nimbusProbe)return;window.__nimbusProbe=1;
const send=(d)=>{try{parent.postMessage(Object.assign({nimbusProbe:1,page:location.pathname},d),'*')}catch{}};
const fmt=(a)=>a.map((x)=>{try{return x instanceof Error?(x.stack||x.message):typeof x==='object'?JSON.stringify(x).slice(0,600):String(x)}catch{return String(x)}}).join(' ').slice(0,2000);
for(const lv of ['error','warn']){const o=console[lv];console[lv]=function(...a){send({kind:'console',level:lv,text:fmt(a)});return o.apply(this,a)}}
addEventListener('error',(e)=>{const t=e.target;if(t&&t!==window&&(t.src||t.href))send({kind:'network',level:'error',text:'Failed to load '+(t.src||t.href)});else send({kind:'error',level:'error',text:(e.message||'Error')+(e.filename?' ('+e.filename.replace(location.origin,'')+':'+e.lineno+')':'')+(e.error&&e.error.stack?'\\n'+e.error.stack:'')})},true);
addEventListener('unhandledrejection',(e)=>send({kind:'error',level:'error',text:'Unhandled promise rejection: '+fmt([e.reason])}));
if(window.fetch){const f=window.fetch;window.fetch=async function(...a){const u=String(a[0]&&a[0].url||a[0]);try{const r=await f.apply(this,a);if(r.status>=400)send({kind:'network',level:'error',text:r.status+' '+((a[1]&&a[1].method)||'GET')+' '+u});return r}catch(err){send({kind:'network',level:'error',text:'Failed '+u+': '+err.message});throw err}}}
const xo=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){this.addEventListener('loadend',()=>{if(this.status>=400||this.status===0)send({kind:'network',level:'error',text:(this.status||'Failed')+' '+m+' '+u})});return xo.apply(this,arguments)};
let pick=false,box=null;const off=()=>{pick=false;document.documentElement.style.cursor='';if(box){box.remove();box=null}};
addEventListener('message',(e)=>{if(e.data&&'nimbusPick' in e.data){if(e.data.nimbusPick){pick=true;document.documentElement.style.cursor='crosshair'}else off()}});
const sel=(el)=>{const p=[];for(let n=el;n&&n.nodeType===1&&p.length<5;n=n.parentElement){let s=n.tagName.toLowerCase();if(n.id){p.unshift(s+'#'+n.id);break}const c=[...n.classList].filter((x)=>!/^(css|sc|jsx)-/.test(x)).slice(0,2);if(c.length)s+='.'+c.join('.');p.unshift(s)}return p.join(' > ')};
addEventListener('mousemove',(e)=>{if(!pick)return;const r=e.target.getBoundingClientRect();if(!box){box=document.createElement('div');box.style.cssText='position:fixed;pointer-events:none;border:2px solid #3b82f6;background:rgba(59,130,246,.15);z-index:2147483647;border-radius:3px'}if(!box.isConnected)document.body.append(box);Object.assign(box.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'})},true);
addEventListener('click',(e)=>{if(!pick)return;e.preventDefault();e.stopPropagation();const el=e.target;send({kind:'pick',selector:sel(el),html:el.outerHTML.slice(0,1500),text:(el.innerText||'').trim().slice(0,300)});off()},true);
addEventListener('keydown',(e)=>{if(pick&&e.key==='Escape')off()},true);
let rec=null;const recSend=(st)=>send({kind:'rec',step:st});
const isSecret=(el)=>el.type==='password'||/password|one-time-code|cc-/.test(el.autocomplete||'')||/pass|secret|token|otp|cvv|card/i.test((el.name||'')+' '+(el.id||''));
const sel2=(el)=>{if(el.id)return '#'+CSS.escape(el.id);for(const a of ['data-testid','data-test','name','aria-label']){const v=el.getAttribute&&el.getAttribute(a);if(v){const q=el.tagName.toLowerCase()+'['+a+'="'+CSS.escape(v)+'"]';if(document.querySelectorAll(q).length===1)return q}}return sel(el)};
const typed=(el)=>recSend({kind:'type',selector:sel2(el),value:isSecret(el)?'':String(el.value).slice(0,2000),secret:isSecret(el),name:el.name||'',inputType:el.type||''});
const field=(el)=>el&&(el.tagName==='TEXTAREA'||el.tagName==='SELECT'||(el.tagName==='INPUT'&&!/^(button|submit|checkbox|radio|reset|image)$/.test(el.type)));
addEventListener('message',(e)=>{const d=e.data;if(!d||!('nimbusRecord' in d))return;if(d.nimbusRecord==='start'){rec={assert:null};if(!d.resume)recSend({kind:'go',path:location.pathname+location.search})}else if(d.nimbusRecord==='stop')rec=null;else if(rec&&(d.nimbusRecord==='see'||d.nimbusRecord==='count')){rec.assert=d.nimbusRecord;document.documentElement.style.cursor='crosshair'}});
addEventListener('click',(e)=>{if(!rec||pick)return;const el=e.target;if(rec.assert){e.preventDefault();e.stopPropagation();if(rec.assert==='see')recSend({kind:'see',selector:sel2(el),text:(el.innerText||el.textContent||'').trim().slice(0,120)});else{const q=el.parentElement?sel(el.parentElement)+' > '+el.tagName.toLowerCase():el.tagName.toLowerCase();recSend({kind:'count',selector:q,count:document.querySelectorAll(q).length})}rec.assert=null;document.documentElement.style.cursor='';return}if(field(el))return;recSend({kind:'click',selector:sel2(el),text:(el.innerText||'').trim().slice(0,60)})},true);
addEventListener('change',(e)=>{if(rec&&field(e.target))typed(e.target)},true);
addEventListener('keydown',(e)=>{if(rec&&e.key==='Enter'&&field(e.target)&&e.target.tagName!=='TEXTAREA'){typed(e.target);recSend({kind:'key',selector:sel2(e.target),key:'Enter'})}},true);
send({kind:'load'});})();`;
