// Logins for Git sites and issue trackers. A Git login is kept by git's own credential helper, so the same one pushes and
// opens pull requests; it is only ever used for the site it was saved for. Linear and Jira keys are saved write-only:
// they never go back to the browser.
import { execFile } from 'node:child_process';
import { getSetting, setSetting } from './database.js';
import { HOSTS, gitHost, hostKind, jira, jiraSite, linear, oops, parseRemote, repoOf, type GitHost, type HostKind, type Login, type Remote, type Repo, type Tracker } from './githost.js';

type Fields = Record<string, string>;
function credential(what: 'fill' | 'approve' | 'reject', f: Fields): Promise<Fields | null> {
  return new Promise((done) => {
    const p = execFile('git', ['credential', what], { timeout: 5000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', SSH_ASKPASS: '' } }, (err, out) =>
      done(err ? null : Object.fromEntries(String(out).split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))));
    p.stdin?.on('error', () => {});
    p.stdin?.end(Object.entries(f).map(([k, v]) => `${k}=${v}\n`).join('') + '\n');
  });
}
const where = (r: { origin: string; host: string }): Fields => ({ protocol: new URL(r.origin).protocol.slice(0, -1), host: r.host });
export async function loginFor(r: { origin: string; host: string }): Promise<Login | null> {
  const c = await credential('fill', where(r));
  // Bitbucket wants another name for its API (your email) than for pushing.
  return c?.password ? { user: String(getSetting('git_api_user:' + r.host) || c.username || ''), token: c.password } : null;
}

// ---------- which site a repo is on ----------
const unknown = new Map<string, number>(); // asked lately, no answer
export const savedKind = (host: string) => (getSetting('git_kind:' + host) || null) as HostKind | null;
export async function kindOf(r: Remote): Promise<HostKind | null> {
  const saved = savedKind(r.host); if (saved && HOSTS[saved]) return saved;
  if (Date.now() - (unknown.get(r.host) || 0) < 60_000) return null;
  const k = await hostKind(r); if (k) setSetting('git_kind:' + r.host, k); else unknown.set(r.host, Date.now());
  return k;
}
export async function repoAt(remote: string): Promise<Repo> {
  if (!remote) throw oops('Link this project to a Git repo first (project settings)');
  const r = parseRemote(remote); if (!r) throw oops('This project’s remote isn’t on a site Nimbus knows how to open pull requests on.');
  const k = await kindOf(r); if (!k) throw oops(`Nimbus can’t tell which kind of Git site ${r.host} is. Say so under Git accounts.`);
  const repo = repoOf(r, k); if (!repo) throw oops(`${r.slug} doesn’t look like a ${HOSTS[k].name} repo.`);
  return repo;
}
export async function hostFor(remote: string): Promise<{ repo: Repo; host: GitHost }> { const repo = await repoAt(remote); return { repo, host: gitHost(repo, await loginFor(repo)) }; }

// ---------- issue trackers: Linear and Jira ----------
export function tracker(name: string): Tracker {
  if (name === 'linear') { const k = getSetting('linear_key'); if (!k) throw oops('Connect Linear first (Git accounts).'); return linear(String(k)); }
  const site = getSetting('jira_site'), email = getSetting('jira_email'), token = getSetting('jira_token');
  if (name !== 'jira') throw oops('Unknown issue tracker'); if (!site || !email || !token) throw oops('Connect Jira first (Git accounts).');
  return jira(String(site), String(email), String(token));
}
// Where a project's issues come from: '' (its Git site), 'linear:ENG' or 'jira:APP'.
export const issuesFrom = (projectId: number) => String(getSetting('issues_from:' + projectId) || '');
export function setIssuesFrom(projectId: number, v: string) {
  v = v.trim(); const m = /^(linear|jira):([A-Za-z][A-Za-z0-9_]{0,19})$/.exec(v);
  if (v && !m) throw oops('Say which team or project the issues are in, like ENG.');
  setSetting('issues_from:' + projectId, m ? `${m[1]}:${m[2].toUpperCase()}` : '');
}

// ---------- the Git accounts window ----------
const hosts = (): string[] => { try { const l = JSON.parse(String(getSetting('git_hosts') || '[]')); return Array.isArray(l) ? l.map(String) : []; } catch { return []; } };
const SAFE = /^[\x20-\x7e]{1,2000}$/; // one line: git's credential format ends a value at the line break
function site(text: unknown): { origin: string; host: string } {
  const m = /^(?:(https?):\/\/)?([a-z0-9][a-z0-9.-]*(?::\d{1,5})?)\/?$/i.exec(String(text || '').trim());
  if (!m) throw oops('Write the site’s address, like github.com or git.example.lan');
  return { origin: `${m[1] || 'https'}://${m[2].toLowerCase()}`, host: m[2].toLowerCase() };
}
const PUSH_AS: Record<HostKind, string> = { github: 'x-access-token', gitlab: 'oauth2', forgejo: 'nimbus', bitbucket: 'x-bitbucket-api-token-auth', azure: 'nimbus' };
async function whoAmI(kind: HostKind, s: { origin: string; host: string }, l: Login): Promise<string> {
  if (kind === 'azure') return ''; // its answer depends on the organization, so the first pull request is the check
  const url = { github: s.host === 'github.com' ? 'https://api.github.com/user' : s.origin + '/api/v3/user', gitlab: s.origin + '/api/v4/user', forgejo: s.origin + '/api/v1/user', bitbucket: 'https://api.bitbucket.org/2.0/user' }[kind];
  const basic = kind === 'bitbucket' || (kind === 'forgejo' && l.user);
  let r: Response;
  try { r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'Nimbus', authorization: basic ? 'Basic ' + Buffer.from(`${l.user}:${l.token}`).toString('base64') : 'Bearer ' + l.token }, signal: AbortSignal.timeout(15_000) }); }
  catch { throw oops(`Couldn’t reach ${s.host}.`, 502); }
  if (r.status === 401) throw oops(`${s.host} didn’t accept that token.`, 401);
  if (r.status === 403) return ''; // a token that may use repos but not read your profile
  if (!r.ok) throw oops(`${s.host} said ${r.status}.`);
  const d = await r.json().catch(() => ({})) as Record<string, unknown>;
  return String(d.login || d.username || d.display_name || '');
}
async function saveLogin(b: Fields) {
  const s = site(b.host), token = String(b.token || '').trim(), user = String(b.user || '').trim();
  const kind = (b.kind || await kindOf({ ...s, slug: 'x/x' })) as HostKind | null;
  if (!kind || !HOSTS[kind]) throw oops(`Nimbus can’t tell which kind of site ${s.host} is. Pick it from the list.`);
  if (!SAFE.test(token) || (user && !SAFE.test(user))) throw oops('Paste the token as one line.');
  if (kind === 'bitbucket' && !user.includes('@')) throw oops('Bitbucket needs your Atlassian email with the token.');
  const who = await whoAmI(kind, s, { user, token });
  const before = await credential('fill', where(s)), name = kind === 'bitbucket' ? PUSH_AS.bitbucket : user || PUSH_AS[kind];
  await credential('reject', where(s)); // or git would keep using the old one next to it
  await credential('approve', { ...where(s), username: name, password: token });
  if ((await credential('fill', where(s)))?.password !== token) {
    if (before?.password) await credential('approve', { ...where(s), username: before.username || '', password: before.password });
    throw oops('Git on this server doesn’t remember logins. Turn that on once with: git config --global credential.helper store', 409);
  }
  setSetting('git_kind:' + s.host, kind); setSetting('git_api_user:' + s.host, kind === 'bitbucket' ? user : '');
  setSetting('git_hosts', JSON.stringify([...new Set([...hosts(), s.origin])])); unknown.delete(s.host);
  return { who, checked: kind !== 'azure' };
}
async function accounts(remotes: string[]) {
  const all = new Map<string, { origin: string; host: string }>();
  for (const r of [{ origin: 'https://github.com', host: 'github.com' }, ...hosts().map(site), ...remotes.map(parseRemote)]) if (r) all.set(r.origin, { origin: r.origin, host: r.host });
  return {
    sites: await Promise.all([...all.values()].map(async (s) => { const kind = savedKind(s.host) || (s.host === 'github.com' ? 'github' : null); return { ...s, kind, name: kind ? HOSTS[kind].name : '', login: !!(await loginFor(s)) }; })),
    kinds: Object.entries(HOSTS).map(([id, h]) => ({ id, name: h.name })),
    linear: !!getSetting('linear_key'), jira: { site: getSetting('jira_site') || '', email: getSetting('jira_email') || '', set: !!getSetting('jira_token') },
  };
}

type Route = (method: string, path: string, fn: (req: unknown, res: unknown) => Promise<unknown>) => void;
export function registerGitAccounts(route: Route, { json, body, remotes }: { json: (res: unknown, code: number, data: unknown) => unknown; body: (req: unknown) => Promise<Fields>; remotes: () => Promise<string[]> }) {
  const R = (fn: (b: Fields) => Promise<unknown>, read = true) => async (req: unknown, res: unknown) => { try { json(res, 200, await fn(read ? await body(req) : {})); } catch (e) { json(res, (e as { status?: number }).status || 500, { error: (e as Error).message }); } };
  route('GET', '/api/git-accounts', R(async () => accounts(await remotes()), false));
  route('PUT', '/api/git-accounts', R(saveLogin));
  route('POST', '/api/git-accounts/remove', R(async (b) => {
    const s = site(b.host); await credential('reject', where(s));
    setSetting('git_hosts', JSON.stringify(hosts().filter((h) => h !== s.origin))); setSetting('git_kind:' + s.host, ''); setSetting('git_api_user:' + s.host, ''); return { ok: true };
  }));
  route('PUT', '/api/git-accounts/linear', R(async (b) => {
    const k = String(b.key || '').trim(); if (!k) { setSetting('linear_key', ''); return { ok: true }; }
    if (!/^[\w-]{10,200}$/.test(k)) throw oops('That doesn’t look like a Linear API key.');
    const who = await linear(k).check(); setSetting('linear_key', k); return { who };
  }));
  route('PUT', '/api/git-accounts/jira', R(async (b) => {
    if (b.off) { for (const k of ['jira_site', 'jira_email', 'jira_token']) setSetting(k, ''); return { ok: true }; }
    const s = jiraSite(String(b.site || '')), email = String(b.email || '').trim(), token = String(b.token || '').trim();
    if (!s) throw oops('Write your Jira address, like yourteam.atlassian.net'); if (!email.includes('@') || !SAFE.test(email) || !SAFE.test(token)) throw oops('Jira needs your email and an API token.');
    const who = await jira(s, email, token).check(); setSetting('jira_site', s); setSetting('jira_email', email); setSetting('jira_token', token); return { who };
  }));
}
