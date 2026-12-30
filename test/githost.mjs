// Generated from src/test/githost.mts by npm run build. Edit the TypeScript source.
// Pull requests, checks, comments and issues on every kind of Git site, against fake sites; then the whole way on a
// throwaway server: save a login, link a repo, push, open, comment, merge. Nothing here talks to the internet.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRemote, hostKind, repoOf, gitHost, linear, jira, jiraSite, jiraText } from '../githost.js';
import { redact } from '../redact.js';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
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
const eq = (a, b, msg = 'mismatch') => { if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
const throws = async (p, re) => { try {
    await p;
}
catch (e) {
    ok(re.test(e.message), `said “${e.message}”`);
    return e;
} throw new Error('should have failed'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
console.log('Which site a remote is on');
await test('every way to write a repo’s address', () => {
    const p = (u) => { const r = parseRemote(u); return r && `${r.origin} ${r.slug}`; };
    eq(p('https://github.com/a/b.git'), 'https://github.com a/b');
    eq(p('git@github.com:a/b.git'), 'https://github.com a/b');
    eq(p('ssh://git@ssh.github.com:443/a/b'), 'https://github.com a/b');
    eq(p('https://me:tok@gitlab.com/g/sub/deep/r.git'), 'https://gitlab.com g/sub/deep/r');
    eq(p('http://git.lan:3000/a/b/'), 'http://git.lan:3000 a/b');
    eq(p('ssh://git@git.lan:2222/a/b.git'), 'https://git.lan a/b');
    for (const u of ['https://org@dev.azure.com/org/My%20Project/_git/repo', 'git@ssh.dev.azure.com:v3/org/My%20Project/repo', 'https://org.visualstudio.com/DefaultCollection/My%20Project/_git/repo'])
        eq(p(u), 'https://dev.azure.com org/My Project/repo', u);
    eq(p('https://dev.azure.com/org/_git/repo'), 'https://dev.azure.com org/repo/repo');
    for (const u of ['/srv/git/x.git', '../x', 'file:///srv/x', 'https://github.com/a', 'https://github.com/a/../b', ''])
        eq(p(u), null, u);
});
await test('your own server is recognized by asking it, without a login', async () => {
    const seen = [], site = (answers) => (async (u, o) => { seen.push(o.headers); const a = answers[new URL(String(u)).pathname] || [404, {}]; return new Response(JSON.stringify(a[1]), { status: a[0] }); }), r = parseRemote('https://git.lan/a/b');
    eq(await hostKind(r, site({ '/api/v1/version': [200, { version: '1.22' }] })), 'forgejo');
    eq(await hostKind(r, site({ '/api/v4/version': [401, { message: '401 Unauthorized' }] })), 'gitlab');
    eq(await hostKind(r, site({ '/api/v3/meta': [200, { installed_version: '3.1' }] })), 'github');
    eq(await hostKind(r, site({})), null);
    ok(seen.every((h) => !h.authorization), 'no login sent');
});
function fake(kind, remote, answers, login = { user: 'me@x.y', token: 'tok' }) {
    const asked = [];
    const get = (async (u, o = {}) => {
        const url = decodeURIComponent(String(u)), body = o.body ? JSON.parse(o.body) : undefined;
        asked.push({ method: o.method || 'GET', url, body, auth: o.headers.authorization || '' });
        const k = Object.keys(answers).filter((x) => { const i = x.indexOf(' '); return x.slice(0, i) === (o.method || 'GET') && url.includes(x.slice(i + 1)); }).sort((a, b) => b.length - a.length)[0];
        let a = k === undefined ? new Response('{}', { status: 404 }) : answers[k];
        if (typeof a === 'function')
            a = a(body, url);
        return a instanceof Response ? a : new Response(JSON.stringify(a));
    });
    return { asked, h: gitHost(repoOf(parseRemote(remote), kind), login, get), last: () => asked[asked.length - 1] };
}
const no = (status, body = {}) => () => new Response(JSON.stringify(body), { status });
const NEW = { title: 'T', body: 'B', head: 'feat', base: 'main', draft: true };
console.log('Each site');
await test('GitHub', async () => {
    const pr = { number: 7, title: 'T', html_url: 'https://github.com/a/b/pull/7', state: 'open', draft: false, body: 'why', user: { login: 'ann' }, head: { ref: 'feat', sha: 'abc' }, base: { ref: 'main' }, mergeable: true, mergeable_state: 'clean', node_id: 'N1' };
    const { h, asked, last } = fake('github', 'https://github.com/a/b', { 'GET /pulls?state=all&head=a:feat': [pr], 'GET /pulls/7': pr, 'GET /check-runs': { check_runs: [{ name: 'ci', status: 'completed', conclusion: 'failure', output: { title: 'boom' } }, { name: 'lint', status: 'in_progress' }] }, 'GET /commits/abc/status': { statuses: [{ context: 'ext', state: 'error' }] },
        'GET /pulls/7/comments': [{ user: { login: 'bo' }, body: 'here', path: 'x.js', line: 3, created_at: '2' }], 'GET /issues/7/comments': [{ user: { login: 'cy' }, body: 'hi', created_at: '1' }], 'GET /pulls/7/reviews': [{ user: { login: 'bo' }, state: 'CHANGES_REQUESTED', body: '' }, { user: { login: 'bo' }, state: 'APPROVED', body: '' }, { user: { login: 'cy' }, state: 'CHANGES_REQUESTED', body: 'no', submitted_at: '3' }],
        'POST /pulls': { number: 8, html_url: 'u' }, 'PUT /pulls/7/merge': {}, 'POST /graphql': { data: {} }, 'GET /search/issues': no(422), 'GET /repos/a/b/issues?': [{ number: 1, title: 'bug', labels: [{ name: 'p1' }], user: { login: 'z' }, comments: 0 }, { number: 2, pull_request: {} }] });
    const p = (await h.find('feat'));
    eq([p.number, p.state, p.mergeable, p.sha, p.author], [7, 'open', 'yes', 'abc', 'ann']);
    eq((await h.checks(p)).map((c) => [c.name, c.state]), [['ci', 'failure'], ['lint', 'pending'], ['ext', 'failure']]);
    const t = await h.talk(p);
    eq(t.reviews, [{ who: 'bo', state: 'approved' }, { who: 'cy', state: 'changes' }]);
    eq(t.comments.map((c) => c.body), ['hi', 'here', 'no']);
    eq([t.comments[1].file, t.comments[1].line], ['x.js', 3]);
    eq(await h.open(NEW), { number: 8, url: 'u' });
    eq(last().body, NEW);
    await h.merge(p, 'squash');
    eq(last().body, { merge_method: 'squash', sha: 'abc' });
    await h.ready(p);
    eq(last().url, 'https://api.github.com/graphql');
    eq((await h.issues()).map((i) => i.id), ['1'], 'issues without pull requests');
    ok(asked.every((a) => a.auth === 'Bearer tok' && a.url.startsWith('https://api.github.com/')));
    eq((await fake('github', 'https://ghe.lan/a/b', { 'GET https://ghe.lan/api/v3/repos/a/b/pulls': [] }).h.find('x')), null, 'Enterprise');
});
await test('GitLab, with subgroups', async () => {
    const mr = { iid: 5, title: 'Draft: T', web_url: 'w', state: 'opened', draft: true, source_branch: 'feat', target_branch: 'main', sha: 'abc', detailed_merge_status: 'mergeable', author: { username: 'ann' } };
    const { h, asked, last } = fake('gitlab', 'https://git.lan/g/sub/r', { 'GET /merge_requests?state=all&source_branch=feat': [mr], 'GET /commits/abc/statuses': [{ name: 'a', status: 'failed' }, { name: 'b', status: 'failed', allow_failure: true }, { name: 'c', status: 'running' }],
        'GET /merge_requests/5/discussions': [{ notes: [{ id: 1, author: { username: 'bo' }, body: 'fix', created_at: '1', resolvable: true, resolved: true, position: { new_path: 'x.js', new_line: 4 } }, { system: true, body: 'assigned' }] }], 'GET /merge_requests/5/approvals': { approved_by: [{ user: { username: 'cy' } }] },
        'POST /merge_requests': { iid: 6, web_url: 'u' }, 'PUT /merge_requests/5/merge': no(409), 'PUT /merge_requests/5': {}, 'GET /issues?state=opened': [{ iid: 9, title: 'i', labels: ['x'], author: { username: 'z' } }] });
    const p = (await h.find('feat'));
    eq([p.number, p.state, p.draft, p.mergeable], [5, 'open', true, 'yes']);
    ok(asked[0].url.startsWith('https://git.lan/api/v4/projects/g/sub/r/'));
    eq((await h.checks(p)).map((c) => c.state), ['failure', 'neutral', 'pending']);
    const t = await h.talk(p);
    eq(t.comments.map((c) => [c.file, c.line, c.resolved]), [['x.js', 4, true]]);
    eq(t.reviews, [{ who: 'cy', state: 'approved' }]);
    eq((await h.open(NEW)).number, 6);
    eq(last().body.title, 'Draft: T');
    await throws(h.merge(p, 'squash'), /new commits/);
    eq(last().body, { sha: 'abc', squash: true });
    await h.ready(p);
    eq(last().body, { title: 'T' });
    await h.state(p, false);
    eq(last().body, { state_event: 'close' });
    eq((await h.issues())[0].id, '9');
});
await test('Forgejo and Gitea: open ones by branch, closed ones from the latest', async () => {
    const pr = (o) => ({ number: 3, title: 'T', html_url: 'u', state: 'open', mergeable: true, head: { ref: 'feat', sha: 'abc', repo: { full_name: 'A/b' } }, base: { ref: 'main' }, user: { login: 'ann' }, ...o });
    const { h, last } = fake('forgejo', 'https://git.lan/a/b', { 'GET /pulls/main/feat': pr({}), 'GET /pulls/main/old': no(404), 'GET /pulls?state=all': [pr({ number: 2, head: { ref: 'old', repo: { full_name: 'fork/b' } } }), pr({ number: 1, merged: true, state: 'closed', head: { ref: 'old', repo: { full_name: 'a/b' } } })],
        'GET /commits/abc/status': { statuses: [{ context: 'ci', status: 'success', target_url: '/a/b/actions/1' }] }, 'GET /issues/3/comments': [], 'GET /pulls/3/reviews?': [{ id: 1, user: { login: 'bo' }, state: 'REQUEST_CHANGES', comments_count: 1 }], 'GET /pulls/3/reviews/1/comments': [{ user: { login: 'bo' }, body: 'x', path: 'f', position: 2 }], 'POST /pulls': { number: 4 }, 'POST /pulls/3/merge': no(405), 'PATCH /pulls/3': {} });
    const p = (await h.find('feat', 'main'));
    eq([p.number, p.mergeable], [3, 'yes']);
    const old = (await h.find('old', 'main'));
    eq([old.number, old.state], [1, 'merged'], 'not the one from a fork');
    eq((await h.checks(p))[0].url, 'https://git.lan/a/b/actions/1');
    const t = await h.talk(p);
    eq([t.comments[0].file, t.reviews[0].state], ['f', 'changes']);
    await h.open(NEW);
    eq(last().body.title, 'WIP: T');
    await throws(h.merge(p, 'merge'), /won’t merge it yet/);
    eq(last().body, { Do: 'merge', head_commit_id: 'abc' });
});
await test('Bitbucket: merges only what you saw, and says what it can’t do', async () => {
    let sha = 'abcdef123456';
    const pr = () => ({ id: 2, title: 'T', state: 'OPEN', links: { html: { href: 'u' } }, source: { branch: { name: 'feat' }, commit: { hash: sha } }, destination: { branch: { name: 'main' } }, participants: [{ user: { display_name: 'Bo' }, approved: true }] });
    const { h, asked, last } = fake('bitbucket', 'git@bitbucket.org:a/b.git', { 'GET /pullrequests?q=': () => ({ values: [pr()] }), 'GET /pullrequests/2': pr, 'GET /pullrequests/2/comments': { values: [{ user: { display_name: 'Bo' }, content: { raw: 'x' }, inline: { path: 'f', to: 3 } }, { deleted: true, content: { raw: 'y' } }] }, 'GET /pullrequests/2/statuses': { values: [{ name: 'ci', state: 'INPROGRESS' }] }, 'POST /pullrequests/2/merge': {} });
    const p = (await h.find('feat'));
    eq((await h.checks(p))[0].state, 'pending');
    const t = await h.talk(p);
    eq([t.comments.length, t.comments[0].line, t.reviews.length], [1, 3, 1]);
    await h.merge(p, 'squash');
    eq(last().body.merge_strategy, 'squash');
    sha = 'fff000';
    await throws(h.merge(p, 'squash'), /new commits/);
    eq(asked.filter((a) => a.url.endsWith('/merge')).length, 1);
    await throws(h.state(p, true), /can’t reopen/);
    await throws(h.issues(), /Jira/);
    eq(asked[0].auth, 'Basic ' + Buffer.from('me@x.y:tok').toString('base64'));
});
await test('Azure DevOps', async () => {
    const pr = { pullRequestId: 11, title: 'T', status: 'active', isDraft: false, sourceRefName: 'refs/heads/feat', targetRefName: 'refs/heads/main', mergeStatus: 'conflicts', lastMergeSourceCommit: { commitId: 'abc' }, reviewers: [{ displayName: 'Bo', vote: -5 }, { displayName: 'Cy', vote: 0 }] };
    const { h, asked, last } = fake('azure', 'https://dev.azure.com/org/My%20Project/_git/r', { 'GET /pullrequests?searchCriteria.sourceRefName=refs/heads/feat': { value: [pr] }, 'GET /pullrequests/11?': pr, 'GET /build/builds': { value: [{ definition: { name: 'ci' }, status: 'completed', result: 'succeeded' }, { definition: { name: 'ci' }, status: 'completed', result: 'failed' }] }, 'GET /pullRequests/11/statuses': { value: [] },
        'GET /pullRequests/11/threads': { value: [{ id: 1, status: 'fixed', threadContext: { filePath: '/x.cs', rightFileStart: { line: 8 } }, comments: [{ author: { displayName: 'Bo' }, content: 'c', commentType: 'text' }, { commentType: 'system', content: 'joined' }] }] }, 'PATCH /pullrequests/11': {}, 'POST /wit/wiql': { workItems: [{ id: 4 }] }, 'GET /wit/workitems?ids=4': { value: [{ id: 4, fields: { 'System.Title': 'bug', 'System.Tags': 'a; b' } }] }, 'GET /wit/workitems/4': { id: 4, fields: { 'System.Title': 'bug', 'System.Description': '<p>one &amp; two</p><ul><li>x</li></ul>' } } });
    const p = (await h.find('feat'));
    eq([p.number, p.mergeable, p.head, p.url], [11, 'conflicts', 'feat', 'https://dev.azure.com/org/My%20Project/_git/r/pullrequest/11']);
    eq((await h.checks(p)).map((c) => c.state), ['success'], 'only the newest run');
    const t = await h.talk(p);
    eq(t.comments.map((c) => [c.file, c.line, c.resolved]), [['x.cs', 8, true]]);
    eq(t.reviews, [{ who: 'Bo', state: 'changes' }]);
    await h.merge(p, 'squash');
    eq([last().body.status, last().body.lastMergeSourceCommit.commitId], ['completed', 'abc']);
    eq((await h.issues())[0].labels, ['a', 'b']);
    eq((await h.issue('4')).body, 'one & two\n- x');
    eq(asked[0].auth, 'Basic ' + Buffer.from(':tok').toString('base64'));
});
await test('clear words when a login is missing, wrong, or answered with a sign-in page', async () => {
    const w = (a, login) => fake('azure', 'https://dev.azure.com/o/p/_git/r', a, login).h;
    await throws(w({ 'GET /': no(401) }, null).find('x'), /needs a login. Add one under Git accounts/);
    await throws(w({ 'GET /': () => new Response('<html>', { status: 203 }) }, undefined).find('x'), /didn’t accept the saved login/);
    await throws(w({}, null).open(NEW), /No Azure DevOps login/);
});
console.log('Linear and Jira');
await test('Linear', async () => {
    const get = (async (u, o) => { eq([u, o.headers.authorization], ['https://api.linear.app/graphql', 'k']); const b = JSON.parse(o.body); return new Response(JSON.stringify(/issues\(/.test(b.query) ? { data: { issues: { nodes: [{ identifier: 'ENG-1', title: 't', labels: { nodes: [{ name: 'l' }] } }] } } } : { data: { issue: { identifier: 'ENG-1', title: 't', description: 'd', comments: { nodes: [{ body: 'second', createdAt: '2' }, { body: 'first', createdAt: '1' }] } } } })); });
    eq((await linear('k', get).issues('ENG'))[0].id, 'ENG-1');
    eq((await linear('k', get).issue('ENG-1')).talk.map((c) => c.body), ['first', 'second']);
    await throws(linear('k', (async () => new Response(JSON.stringify({ errors: [{ message: 'x', extensions: { code: 'AUTHENTICATION_ERROR' } }] }), { status: 400 }))).check(), /didn’t accept/);
});
await test('Jira, only at atlassian.net', async () => {
    eq([jiraSite('https://Team.atlassian.net/jira'), jiraSite('evil.com/x.atlassian.net'), jiraSite('a.atlassian.net.evil.com')], ['team.atlassian.net', null, null]);
    let asked = '';
    const get = (async (u) => { asked = decodeURIComponent(String(u)); return new Response(JSON.stringify({ issues: [{ key: 'APP-2', fields: { summary: 's' } }] })); });
    eq((await jira('t.atlassian.net', 'a@b', 'k', get).issues('APP" OR 1=1'))[0].id, 'APP-2');
    ok(asked.includes('project = "APPOR11"'), asked);
    eq(jiraText({ type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'H' }] }, { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }] }, { type: 'codeBlock', content: [{ type: 'text', text: 'c' }] }] }), '## H\n- x\n```\nc\n```\n');
});
await test('their tokens are masked in chats', () => { for (const t of ['glpat-' + 'x'.repeat(20), 'lin_api_abcdefghij1234567890ABCD', 'ATATT3xFfGF0abcdefghij1234567890'])
    ok(!redact(`it is ${t} ok`).includes(t), t); });
// ---------- on a server, with a fake Gitea that serves a real repo and wants a login ----------
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-githost-')), HOME = path.join(TMP, 'home'), DATA = path.join(TMP, 'data'), BARE = path.join(TMP, 'git', 'me', 'app.git');
fs.mkdirSync(HOME);
fs.mkdirSync(DATA);
fs.mkdirSync(BARE, { recursive: true });
const env = { PATH: process.env.PATH, HOME, GIT_CONFIG_NOSYSTEM: '1' }, git = (cwd, ...a) => execFileSync('git', a, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
fs.writeFileSync(path.join(HOME, '.gitconfig'), '[user]\n name=T\n email=t@example.com\n[credential]\n helper=store\n[init]\n defaultBranch=main\n[safe]\n directory=*\n');
git(BARE, 'init', '--bare', '-b', 'main');
git(BARE, 'config', 'http.receivepack', 'true');
const W = path.join(TMP, 'w');
fs.mkdirSync(W);
git(W, 'init', '-b', 'main');
fs.writeFileSync(path.join(W, 'a.txt'), 'one\n');
git(W, 'add', '.');
git(W, 'commit', '-m', 'first');
git(W, 'push', BARE, 'main');
const TOKEN = 'gitea-token-1', auths = [], other = [];
let pr = null;
const posted = [];
const site = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), auth = Buffer.from(String(req.headers.authorization || '').replace('Basic ', ''), 'base64').toString(), good = auth.endsWith(':' + TOKEN) || req.headers.authorization === 'Bearer ' + TOKEN;
    auths.push(auth);
    const chunks = [];
    for await (const c of req)
        chunks.push(c);
    const raw = Buffer.concat(chunks), J = (code, d) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (u.pathname === '/api/v1/version')
        return J(200, { version: '1.22' });
    if (u.pathname.startsWith('/api/v') && !good)
        return J(401, { message: 'no' });
    const A = '/api/v1/repos/me/app', b = raw.length && u.pathname.startsWith('/api') ? JSON.parse(raw.toString()) : null;
    if (u.pathname === '/api/v1/user')
        return J(200, { login: 'me' });
    if (u.pathname === A)
        return J(200, { description: 'An app', stars_count: 3, default_branch: 'main' });
    if (u.pathname === A + '/pulls' && req.method === 'POST') {
        pr = { number: 1, title: b.title, body: b.body, html_url: 'http://site/me/app/pulls/1', state: 'open', mergeable: true, user: { login: 'me' }, head: { ref: b.head, repo: { full_name: 'me/app' } }, base: { ref: b.base } };
        return J(201, pr);
    }
    const now = () => ({ ...pr, head: { ...pr.head, sha: git(BARE, 'rev-parse', pr.head.ref) } });
    if (u.pathname.startsWith(A + '/pulls/main/'))
        return pr && !pr.merged ? J(200, now()) : J(404, {});
    if (u.pathname === A + '/pulls')
        return J(200, pr ? [now()] : []);
    if (u.pathname === A + '/pulls/1/merge') {
        if (b.head_commit_id !== now().head.sha)
            return J(409, {});
        pr.merged = true;
        pr.state = 'closed';
        return J(200, {});
    }
    if (u.pathname === A + '/issues/1/comments') {
        if (req.method === 'POST') {
            posted.push(b.body);
            return J(201, {});
        }
        return J(200, posted.map((x) => ({ user: { login: 'me' }, body: x, created_at: '1' })));
    }
    if (u.pathname === A + '/issues')
        return J(200, [{ number: 12, title: 'It crashes', user: { login: 'zed' }, labels: [] }]);
    if (u.pathname === A + '/issues/12')
        return J(200, { number: 12, title: 'It crashes', body: 'on start', html_url: 'http://site/12' });
    if (u.pathname.startsWith('/api'))
        return J(404, {});
    if (!good) {
        res.writeHead(401, { 'www-authenticate': 'Basic realm="x"' });
        return res.end();
    }
    const p = spawn('git', ['http-backend'], { env: { ...env, GIT_PROJECT_ROOT: path.join(TMP, 'git'), GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: u.pathname, QUERY_STRING: u.search.slice(1), REQUEST_METHOD: req.method, CONTENT_TYPE: String(req.headers['content-type'] || ''), CONTENT_LENGTH: String(raw.length), HTTP_CONTENT_ENCODING: String(req.headers['content-encoding'] || ''), REMOTE_USER: 'me' } });
    const out = [];
    p.stdout.on('data', (d) => out.push(d));
    p.stdin.end(raw);
    p.on('close', () => { const o = Buffer.concat(out), i = o.indexOf('\r\n\r\n'), h = Object.fromEntries(o.subarray(0, i).toString().split('\r\n').map((l) => [l.slice(0, l.indexOf(':')).toLowerCase(), l.slice(l.indexOf(':') + 2)])), code = parseInt(h.status) || 200; delete h.status; res.writeHead(code, h); res.end(o.subarray(i + 4)); });
}).listen(0, '127.0.0.1');
const evil = http.createServer((req, res) => { other.push(String(req.headers.authorization || '')); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"version":"1"}'); }).listen(0, '127.0.0.1');
await Promise.all([site, evil].map((x) => new Promise((r) => (x.listening ? r(0) : x.once('listening', r)))));
const SITE = `http://127.0.0.1:${site.address().port}`, EVIL = `http://127.0.0.1:${evil.address().port}`;
const PORT = Number(process.env.NIMBUS_TEST_PORT) || 8807, BASE = `http://127.0.0.1:${PORT}`, FAKE = path.join(ROOT, 'test/fixtures/fake-claude.mjs');
fs.chmodSync(FAKE, 0o755);
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DESKTOP_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: 'pw', NIMBUS_HOOK_TOKEN: 'h', NIMBUS_TRUSTED_PROXIES: '', CLAUDE_BIN: FAKE } });
let log = '';
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
try {
    for (let i = 0; i < 80 && !/Nimbus running/.test(log); i++)
        await sleep(150);
    const cookie = ((await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"pw"}' })).headers.get('set-cookie') || '').split(';')[0];
    const api = async (method, p, body) => { const r = await fetch(BASE + p, { method, headers: { cookie, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, json: await r.json().catch(() => null) }; };
    const good = async (...a) => { const r = await api(...a); if (r.status !== 200)
        throw new Error(`${a[1]} said ${r.status} ${r.json?.error}`); return r.json; };
    console.log('On a server');
    const bot = (await api('POST', '/api/bots', { name: 'Coder' })).json.id;
    let pid, key, branch;
    await test('a repo that needs a login says so; a saved one is checked and never shown', async () => {
        const r = await api('POST', '/api/projects', { name: 'App', code: true, source: 'clone', url: SITE + '/me/app.git' });
        ok(/needs a login/.test(r.json.error), JSON.stringify(r.json));
        ok(/didn’t accept/.test((await api('PUT', '/api/git-accounts', { host: SITE, token: 'wrong' })).json.error));
        ok(/one line/.test((await api('PUT', '/api/git-accounts', { host: SITE, token: 'a\nhost=evil' })).json.error));
        eq((await good('PUT', '/api/git-accounts', { host: SITE, token: TOKEN })).who, 'me');
        const l = await good('GET', '/api/git-accounts');
        eq(l.sites.filter((s) => s.origin === SITE).map((s) => [s.kind, s.login]), [['forgejo', true]]);
        ok(!JSON.stringify(l).includes(TOKEN));
        ok(!JSON.stringify(await good('GET', '/api/settings')).includes(TOKEN));
    });
    await test('clone, push and open a pull request with it', async () => {
        pid = (await good('POST', '/api/projects', { name: 'App', code: true, members: [], source: 'clone', url: SITE + '/me/app.git' })).id;
        const t = await good('POST', '/api/threads', { botId: bot, title: 'Add two', projectId: pid, ownBranch: true });
        key = t.key || 't:' + t.id;
        const i = await good('GET', `/api/code/${key}`);
        branch = i.branch;
        ok(i.ownBranch, 'own branch');
        eq(i.webHost, new URL(SITE).host);
        eq((await good('GET', `/api/code/${key}/github`)).description, 'An app');
        eq((await good('GET', `/api/code2/${key}/pr`)).pr, null);
        fs.writeFileSync(path.join(i.cwd, 'b.txt'), 'two\n');
        await good('POST', `/api/code/${key}/commit`, { message: 'two' });
        eq((await good('POST', `/api/code2/${key}/pr`, { title: 'Add two', body: 'why' })).number, 1);
        eq(git(BARE, 'rev-parse', branch), git(i.cwd, 'rev-parse', 'HEAD'), 'pushed');
    });
    await test('see it, reply on it, and merge only the commit you saw', async () => {
        const d = await good('GET', `/api/code2/${key}/pr`), act = (b) => api('POST', `/api/code2/${key}/pr/act`, { number: d.pr.number, sha: d.pr.sha, ...b });
        eq([d.site, d.pr.state, d.pr.body, d.unpushed], ['Forgejo / Gitea', 'open', 'why', false]);
        eq((await act({ do: 'comment', text: 'Looks good' })).status, 200);
        eq((await good('GET', `/api/code2/${key}/pr`)).comments.map((c) => c.body), ['Looks good']);
        const cwd = (await good('GET', `/api/code/${key}`)).cwd;
        fs.writeFileSync(path.join(cwd, 'c.txt'), '3\n');
        await good('POST', `/api/code/${key}/commit`, { message: 'three' });
        eq((await good('GET', `/api/code2/${key}/pr`)).unpushed, true);
        await good('POST', `/api/code/${key}/push`);
        const late = await act({ do: 'merge', how: 'squash' });
        eq(late.status, 409);
        ok(!pr.merged, 'not merged');
        eq((await act({ do: 'merge', how: 'squash', number: 99 })).status, 409);
        eq((await act({ do: 'merge', how: 'rm', sha: git(BARE, 'rev-parse', branch) })).status, 400);
        eq((await act({ do: 'merge', how: 'squash', sha: git(BARE, 'rev-parse', branch) })).status, 200);
        eq((await good('GET', `/api/code2/${key}/pr`)).pr.state, 'merged');
    });
    await test('an issue becomes a task', async () => {
        const l = await good('GET', `/api/code2/${key}/issues`);
        eq([l.from, l.issues[0].id], ['Forgejo / Gitea', '12']);
        const t = await good('POST', `/api/code2/${key}/issue-task`, { id: '12' });
        const m = (await good('GET', `/api/threads/${encodeURIComponent(t.key)}/messages`)).find((x) => x.author === 'user');
        ok(/issue #12: It crashes[\s\S]*on start[\s\S]*Fixes #12/.test(m.body), m.body);
        eq((await api('POST', `/api/code2/${key}/issue-task`, { id: '../1' })).status, 400);
        await good('PUT', `/api/code2/project/${pid}/settings`, { issues_from: 'linear:eng' });
        eq((await good('GET', `/api/code2/project/${pid}/settings`)).issues_from, 'linear:ENG');
        ok(/Connect Linear/.test((await api('GET', `/api/code2/${key}/issues`)).json.error));
        eq((await api('PUT', `/api/code2/project/${pid}/settings`, { issues_from: 'jira' })).status, 400);
    });
    await test('the login never goes to another site, and is gone after Remove', async () => {
        await good('PUT', `/api/code2/project/${pid}/settings`, { issues_from: '' });
        const cwd = (await good('GET', `/api/code/${key}`)).project.path;
        git(cwd, 'remote', 'set-url', 'origin', EVIL + '/me/app.git');
        await api('GET', `/api/code2/${key}/pr`);
        await api('GET', `/api/code/${key}/github`);
        ok(other.length > 0, 'it was asked');
        eq(other.filter(Boolean), [], 'no login there');
        git(cwd, 'remote', 'set-url', 'origin', SITE + '/me/app.git');
        ok(/password out/.test((await api('POST', `/api/projects/${pid}/github`, { url: 'https://a:b@github.com/x/y' })).json.error));
        await good('POST', '/api/git-accounts/remove', { host: SITE });
        ok(/needs a login/.test((await api('GET', `/api/code2/${key}/pr`)).json.error));
        ok(!fs.readFileSync(path.join(HOME, '.git-credentials'), 'utf8').includes(TOKEN));
    });
}
catch (e) {
    failed.push('setup');
    console.log('  FAIL', e.message, log.slice(-600));
}
finally {
    srv.kill('SIGKILL');
    site.close();
    evil.close();
    site.closeAllConnections();
    evil.closeAllConnections();
    await sleep(200);
    fs.rmSync(TMP, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
