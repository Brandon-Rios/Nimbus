// Pull requests, checks, comments and issues on whichever site hosts a repo: GitHub, GitLab, Forgejo/Gitea, Bitbucket
// Cloud and Azure DevOps, github.com or your own server. Each site is one adapter with the same functions, and `can` says
// what it doesn't have. Pure HTTP: no database and no git here (gitaccounts.ts finds the login), so tests can fake a site.
export type HostKind = 'github' | 'gitlab' | 'forgejo' | 'bitbucket' | 'azure';
export const HOSTS: Record<HostKind, { name: string; pr: string }> = {
  github: { name: 'GitHub', pr: 'pull request' }, gitlab: { name: 'GitLab', pr: 'merge request' }, forgejo: { name: 'Forgejo / Gitea', pr: 'pull request' },
  bitbucket: { name: 'Bitbucket', pr: 'pull request' }, azure: { name: 'Azure DevOps', pr: 'pull request' },
};
export interface Remote { origin: string; host: string; slug: string }
export interface Repo extends Remote { kind: HostKind; web: string }
export interface Login { user: string; token: string }
export interface Pr { number: number; title: string; url: string; state: 'open' | 'closed' | 'merged'; draft: boolean; body: string; author: string; head: string; base: string; sha: string; mergeable: 'yes' | 'conflicts' | 'blocked' | 'unknown'; node?: string }
export interface Check { name: string; state: string; url: string; summary: string } // state: success, failure, pending, neutral, skipped, cancelled…
export interface Comment { who: string; body: string; at: string; url: string; file?: string; line?: number; state?: string; resolved?: boolean }
export interface Review { who: string; state: 'approved' | 'changes' }
export interface Issue { id: string; title: string; labels: string[]; who: string; at: string; url: string; comments: number; state?: string }
export interface IssueText extends Issue { body: string; talk: { who: string; body: string }[] }
export interface About { description: string; url: string; private: boolean; defaultBranch: string; stars?: number; forks?: number; issues?: number; pushedAt?: string; homepage?: string; topics?: string[] }
export interface NewPr { title: string; body: string; head: string; base: string; draft: boolean }
export interface GitHost {
  can: { merge: string[]; reopen: boolean; issues: boolean };
  find(branch: string, base?: string): Promise<Pr | null>;
  checks(pr: Pr): Promise<Check[]>;
  talk(pr: Pr): Promise<{ comments: Comment[]; reviews: Review[] }>;
  open(p: NewPr): Promise<{ number: number; url: string }>;
  comment(pr: Pr, text: string): Promise<void>;
  /** Only merges the commit that was looked at: refuses when the branch has moved since. */
  merge(pr: Pr, how: string): Promise<void>;
  state(pr: Pr, open: boolean): Promise<void>;
  ready(pr: Pr): Promise<void>;
  issues(): Promise<Issue[]>;
  issue(id: string): Promise<IssueText>;
  about(): Promise<About>;
}
type J = any; // answers of other people's servers: every field may be missing

export const oops = (msg: string, status = 400) => Object.assign(new Error(msg), { status });
const s = (v: unknown) => (v == null ? '' : String(v));
const enc = encodeURIComponent;
const later = <T>(p: Promise<T>, or: T) => p.catch(() => or); // extra detail that may be off or forbidden there

// ---------- which site is it ----------
export function parseRemote(url: string): Remote | null {
  url = url.trim().replace(/\/+$/, '').replace(/\.git$/, '');
  let origin = '', path = '';
  const web = /^(https?):\/\/(?:[^@/]*@)?([\w.-]+(?::\d+)?)\/(.+)$/.exec(url), ssh = /^ssh:\/\/(?:[^@/]*@)?([\w.-]+)(?::\d+)?\/(.+)$/.exec(url), scp = /^(?:[\w.-]+@)([\w.-]+):(?!\/\/)(.+)$/.exec(url);
  if (web) { origin = `${web[1]}://${web[2].toLowerCase()}`; path = web[3]; }
  else if (ssh || scp) { const m = (ssh || scp)!; origin = 'https://' + m[1].toLowerCase(); path = m[2]; }
  else return null;
  path = path.replace(/^\/+/, '');
  let host = new URL(origin).host;
  // Azure writes the same repo in four ways; all become org/project/repo on dev.azure.com.
  const old = /^([\w-]+)\.visualstudio\.com$/.exec(host);
  if (host === 'dev.azure.com' || host === 'ssh.dev.azure.com' || old) {
    const p = path.replace(/^v3\//, '').replace(/^DefaultCollection\//i, '').split('/').filter((x) => x !== '_git').map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
    if (old) p.unshift(old[1]);
    if (p.length === 2) p.push(p[1]); // org/_git/repo: the project has the repo's name
    if (p.length !== 3) return null;
    return { origin: 'https://dev.azure.com', host: 'dev.azure.com', slug: p.join('/') };
  }
  if (host === 'ssh.github.com') host = 'github.com';
  if (host === 'altssh.bitbucket.org') host = 'bitbucket.org';
  origin = origin.replace(/\/\/.*/, '//' + host);
  if (!/^[\w.~-]+(\/[\w.~-]+)+$/.test(path) || path.split('/').some((x) => x === '..' || x === '.')) return null;
  return { origin, host, slug: path };
}
const KNOWN: Record<string, HostKind> = { 'github.com': 'github', 'gitlab.com': 'gitlab', 'codeberg.org': 'forgejo', 'gitea.com': 'forgejo', 'bitbucket.org': 'bitbucket', 'dev.azure.com': 'azure' };
// Your own server: by its name, or by asking it. No login is sent with the question.
export async function hostKind(r: Remote, get: typeof fetch = fetch): Promise<HostKind | null> {
  if (KNOWN[r.host]) return KNOWN[r.host];
  const ask = async (p: string) => { try { const a = await get(r.origin + p, { headers: { accept: 'application/json', 'user-agent': 'Nimbus' }, redirect: 'manual', signal: AbortSignal.timeout(6000) }); return { status: a.status, body: await a.json().catch(() => null) as J }; } catch { return null; } };
  const [gitea, gitlab, ghe] = await Promise.all([ask('/api/v1/version'), ask('/api/v4/version'), ask('/api/v3/meta')]);
  if (gitea?.status === 200 && gitea.body?.version) return 'forgejo';
  if (gitlab?.body && (gitlab.status === 200 ? gitlab.body.version : gitlab.status === 401 && gitlab.body.message)) return 'gitlab';
  if (ghe?.body && (ghe.body.installed_version || ghe.body.documentation_url)) return 'github';
  return /gitlab/.test(r.host) ? 'gitlab' : /gitea|forgejo/.test(r.host) ? 'forgejo' : /github/.test(r.host) ? 'github' : null;
}
export function repoOf(r: Remote, kind: HostKind): Repo | null {
  const parts = r.slug.split('/');
  if (kind !== 'gitlab' && kind !== 'azure' && parts.length !== 2) return null;
  return { ...r, kind, web: kind === 'azure' ? `${r.origin}/${enc(parts[0])}/${enc(parts[1])}/_git/${enc(parts[2])}` : `${r.origin}/${r.slug}` };
}

// ---------- talking to it ----------
function authHeader(kind: HostKind, l: Login | null): Record<string, string> {
  if (!l?.token) return {};
  const basic = (u: string) => ({ authorization: 'Basic ' + Buffer.from(`${u}:${l.token}`).toString('base64') });
  if (kind === 'azure') return basic('');
  if (kind === 'forgejo') return l.user ? basic(l.user) : { authorization: 'token ' + l.token };
  if (kind === 'bitbucket') return !l.user || l.user === 'x-token-auth' ? { authorization: 'Bearer ' + l.token } : basic(l.user);
  return { authorization: 'Bearer ' + l.token };
}
type Ask = (method: string, path: string, body?: unknown) => Promise<J>;
function asker(repo: Repo, base: string, login: Login | null, get: typeof fetch): Ask {
  const name = HOSTS[repo.kind].name.replace(/ \/.*/, '');
  return async (method, path, body) => {
    if (method !== 'GET' && !login?.token) throw oops(`No ${name} login for ${repo.host} on this server. Add one under Git accounts.`, 401);
    let r: Response;
    try { r = await get(base + path, { method, headers: { accept: repo.kind === 'github' ? 'application/vnd.github+json' : 'application/json', 'user-agent': 'Nimbus', ...authHeader(repo.kind, login), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000) }); }
    catch (e) { throw oops(`Couldn’t reach ${repo.host}${(e as Error).name === 'TimeoutError' ? ' in time' : ''}.`, 502); }
    const text = await r.text(); let d: J = null; try { d = text ? JSON.parse(text) : null; } catch { /* a web page */ }
    // Azure answers a missing or bad login with a sign-in page (203 or a redirect that ends in HTML).
    if (r.ok && (d !== null || !text) && r.status !== 203) return d;
    const why = s(d?.errors?.[0]?.message || (typeof d?.message === 'string' ? d.message : d?.message ? JSON.stringify(d.message) : '') || d?.error?.message || (typeof d?.error === 'string' ? d.error : '')).slice(0, 300);
    if (r.status === 401 || r.status === 203 || r.ok) throw oops(login?.token ? `${repo.host} didn’t accept the saved login.` : `${repo.host} needs a login. Add one under Git accounts.`, 401);
    if (r.status === 404) throw oops(`Not found on ${repo.host}${login?.token ? ' (or that login has no access)' : '. If it’s private, add a login under Git accounts'}.`, 404);
    throw oops(`${name} said ${r.status}${why ? ': ' + why : ''}`, r.status);
  };
}
const moved = () => oops('The branch has new commits since you looked. Refresh and check them first.', 409);
const byTime = (a: Comment, b: Comment) => a.at.localeCompare(b.at);
const plainHtml = (h: unknown) => s(h).replace(/<(br|\/p|\/div|\/li|\/h\d)[^>]*>/gi, '\n').replace(/<li[^>]*>/gi, '- ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();

export function gitHost(repo: Repo, login: Login | null, get: typeof fetch = fetch): GitHost {
  return { github, gitlab, forgejo, bitbucket, azure }[repo.kind](repo, login, get);
}

function github(repo: Repo, login: Login | null, get: typeof fetch): GitHost {
  const cloud = repo.host === 'github.com', api = asker(repo, cloud ? 'https://api.github.com' : repo.origin + '/api/v3', login, get), R = `/repos/${repo.slug}`;
  const gql = asker(repo, cloud ? 'https://api.github.com' : repo.origin + '/api', login, get);
  const issue = (i: J): Issue => ({ id: s(i.number), title: s(i.title), labels: (i.labels || []).map((l: J) => s(l.name ?? l)), who: s(i.user?.login), at: s(i.updated_at), url: s(i.html_url), comments: i.comments || 0 });
  return {
    can: { merge: ['merge', 'squash', 'rebase'], reopen: true, issues: true },
    async find(branch) {
      const [first] = await api('GET', `${R}/pulls?state=all&head=${enc(repo.slug.split('/')[0] + ':' + branch)}&per_page=1`);
      if (!first) return null;
      const p = await later(api('GET', `${R}/pulls/${first.number}`), first); // only this one says whether it can merge
      return { number: p.number, title: s(p.title), url: s(p.html_url), state: p.merged_at ? 'merged' : p.state === 'open' ? 'open' : 'closed', draft: !!p.draft, body: s(p.body), author: s(p.user?.login), head: s(p.head?.ref), base: s(p.base?.ref), sha: s(p.head?.sha), node: s(p.node_id),
        mergeable: p.mergeable_state === 'dirty' ? 'conflicts' : p.mergeable_state === 'blocked' ? 'blocked' : p.mergeable === true ? 'yes' : 'unknown' };
    },
    async checks(pr) {
      const [runs, st] = await Promise.all([later(api('GET', `${R}/commits/${pr.sha}/check-runs?per_page=100`), {}), later(api('GET', `${R}/commits/${pr.sha}/status`), {})]);
      return [...(runs.check_runs || []).map((r: J) => ({ name: s(r.name), state: r.status !== 'completed' ? 'pending' : s(r.conclusion), url: s(r.html_url), summary: s(r.output?.title) + (r.output?.summary ? '\n' + r.output.summary : '') })),
        ...(st.statuses || []).map((x: J) => ({ name: s(x.context), state: x.state === 'pending' || x.state === 'success' ? x.state : 'failure', url: s(x.target_url), summary: s(x.description) }))];
    },
    async talk(pr) {
      const [lines, general, reviews] = await Promise.all([later(api('GET', `${R}/pulls/${pr.number}/comments?per_page=100`), []), later(api('GET', `${R}/issues/${pr.number}/comments?per_page=100`), []), later(api('GET', `${R}/pulls/${pr.number}/reviews?per_page=100`), [])]);
      const last = new Map<string, Review>(); // each person's latest word counts
      for (const r of reviews) { const who = s(r.user?.login); if (r.state === 'APPROVED') last.set(who, { who, state: 'approved' }); else if (r.state === 'CHANGES_REQUESTED') last.set(who, { who, state: 'changes' }); else if (r.state === 'DISMISSED') last.delete(who); }
      return { reviews: [...last.values()], comments: [...lines.map((x: J) => ({ who: s(x.user?.login), body: s(x.body), file: s(x.path), line: x.line || x.original_line || undefined, at: s(x.created_at), url: s(x.html_url) })),
        ...general.map((x: J) => ({ who: s(x.user?.login), body: s(x.body), at: s(x.created_at), url: s(x.html_url) })),
        ...reviews.filter((r: J) => r.body).map((r: J) => ({ who: s(r.user?.login), body: s(r.body), state: s(r.state).toLowerCase().replace('_', ' '), at: s(r.submitted_at), url: s(r.html_url) }))].sort(byTime) };
    },
    async open(p) { const r = await api('POST', `${R}/pulls`, p); return { number: r.number, url: s(r.html_url) }; },
    async comment(pr, body) { await api('POST', `${R}/issues/${pr.number}/comments`, { body }); },
    async merge(pr, how) { try { await api('PUT', `${R}/pulls/${pr.number}/merge`, { merge_method: how, sha: pr.sha }); } catch (e) { throw (e as J).status === 409 ? moved() : e; } },
    async state(pr, open) { await api('PATCH', `${R}/pulls/${pr.number}`, { state: open ? 'open' : 'closed' }); },
    async ready(pr) { const r = await gql('POST', '/graphql', { query: 'mutation($id:ID!){markPullRequestReadyForReview(input:{pullRequestId:$id}){clientMutationId}}', variables: { id: pr.node } }); if (r?.errors?.length) throw oops('GitHub said: ' + s(r.errors[0].message)); },
    async issues() {
      // The plain list mixes in pull requests, which can crowd out every issue; search leaves them out.
      const found = await later(api('GET', `/search/issues?q=${enc(`repo:${repo.slug} is:issue is:open`)}&sort=updated&per_page=50`), null);
      return (found?.items || await api('GET', `${R}/issues?state=open&per_page=100&sort=updated`)).filter((i: J) => !i.pull_request).slice(0, 50).map(issue);
    },
    async issue(id) { const i = await api('GET', `${R}/issues/${Number(id)}`), c = i.comments ? await later(api('GET', `${R}/issues/${Number(id)}/comments?per_page=30`), []) : []; return { ...issue(i), body: s(i.body), talk: c.map((x: J) => ({ who: s(x.user?.login), body: s(x.body) })) }; },
    async about() { const r = await api('GET', R); return { description: s(r.description), url: s(r.html_url), private: !!r.private, defaultBranch: s(r.default_branch), stars: r.stargazers_count, forks: r.forks_count, issues: r.open_issues_count, pushedAt: s(r.pushed_at), homepage: s(r.homepage), topics: r.topics || [] }; },
  };
}

function gitlab(repo: Repo, login: Login | null, get: typeof fetch): GitHost {
  const api = asker(repo, `${repo.origin}/api/v4/projects/${enc(repo.slug)}`, login, get);
  const STATE: Record<string, string> = { success: 'success', failed: 'failure', canceled: 'cancelled', canceling: 'cancelled', skipped: 'skipped', manual: 'neutral' };
  const issue = (i: J): Issue => ({ id: s(i.iid), title: s(i.title), labels: i.labels || [], who: s(i.author?.username), at: s(i.updated_at), url: s(i.web_url), comments: i.user_notes_count || 0 });
  return {
    can: { merge: ['merge', 'squash'], reopen: true, issues: true },
    async find(branch) {
      const [p] = await api('GET', `/merge_requests?state=all&source_branch=${enc(branch)}&order_by=created_at&per_page=1`);
      if (!p) return null;
      const d = s(p.detailed_merge_status);
      return { number: p.iid, title: s(p.title), url: s(p.web_url), state: p.state === 'merged' ? 'merged' : p.state === 'opened' ? 'open' : 'closed', draft: !!(p.draft ?? p.work_in_progress), body: s(p.description), author: s(p.author?.username), head: s(p.source_branch), base: s(p.target_branch), sha: s(p.sha),
        mergeable: p.has_conflicts || d === 'conflict' ? 'conflicts' : d === 'mergeable' ? 'yes' : /^(unchecked|checking|preparing|)$/.test(d) ? 'unknown' : 'blocked' };
    },
    async checks(pr) { return (await later(api('GET', `/repository/commits/${pr.sha}/statuses?per_page=100`), [])).map((x: J) => ({ name: s(x.name), state: x.status === 'failed' && x.allow_failure ? 'neutral' : STATE[x.status] || 'pending', url: s(x.target_url), summary: s(x.description) })); },
    async talk(pr) {
      const [threads, ok] = await Promise.all([later(api('GET', `/merge_requests/${pr.number}/discussions?per_page=100`), []), later(api('GET', `/merge_requests/${pr.number}/approvals`), {})]);
      return { reviews: (ok.approved_by || []).map((a: J) => ({ who: s(a.user?.username), state: 'approved' as const })),
        comments: threads.flatMap((t: J) => t.notes || []).filter((n: J) => !n.system).map((n: J) => ({ who: s(n.author?.username), body: s(n.body), at: s(n.created_at), url: `${pr.url}#note_${n.id}`, ...(n.position ? { file: s(n.position.new_path || n.position.old_path), line: n.position.new_line || n.position.old_line || undefined } : {}), ...(n.resolvable ? { resolved: !!n.resolved } : {}) })).sort(byTime) };
    },
    async open(p) { const r = await api('POST', '/merge_requests', { source_branch: p.head, target_branch: p.base, title: p.draft ? 'Draft: ' + p.title : p.title, description: p.body }); return { number: r.iid, url: s(r.web_url) }; },
    async comment(pr, body) { await api('POST', `/merge_requests/${pr.number}/notes`, { body }); },
    async merge(pr, how) { try { await api('PUT', `/merge_requests/${pr.number}/merge`, { sha: pr.sha, squash: how === 'squash' }); } catch (e) { throw (e as J).status === 409 ? moved() : (e as J).status === 405 ? oops('GitLab won’t merge it yet: it may be a draft, have conflicts or open threads, or need approval or a passing pipeline.', 409) : e; } },
    async state(pr, open) { await api('PUT', `/merge_requests/${pr.number}`, { state_event: open ? 'reopen' : 'close' }); },
    async ready(pr) { await api('PUT', `/merge_requests/${pr.number}`, { title: pr.title.replace(/^\s*(\[draft\]|\(draft\)|draft:|\[?wip\]?:?)\s*/i, '') }); },
    async issues() { return (await api('GET', '/issues?state=opened&order_by=updated_at&per_page=50')).map(issue); },
    async issue(id) { const i = await api('GET', `/issues/${Number(id)}`), c = i.user_notes_count ? await later(api('GET', `/issues/${Number(id)}/notes?sort=asc&order_by=created_at&per_page=50`), []) : []; return { ...issue(i), body: s(i.description), talk: c.filter((n: J) => !n.system).slice(0, 30).map((n: J) => ({ who: s(n.author?.username), body: s(n.body) })) }; },
    async about() { const r = await api('GET', ''); return { description: s(r.description), url: s(r.web_url), private: !!r.visibility && r.visibility !== 'public', defaultBranch: s(r.default_branch), stars: r.star_count, forks: r.forks_count, issues: r.open_issues_count, pushedAt: s(r.last_activity_at), topics: r.topics || [] }; },
  };
}

function forgejo(repo: Repo, login: Login | null, get: typeof fetch): GitHost {
  const api = asker(repo, `${repo.origin}/api/v1/repos/${repo.slug}`, login, get);
  const issue = (i: J): Issue => ({ id: s(i.number), title: s(i.title), labels: (i.labels || []).map((l: J) => s(l.name)), who: s(i.user?.login), at: s(i.updated_at), url: s(i.html_url), comments: i.comments || 0 });
  return {
    can: { merge: ['merge', 'squash', 'rebase'], reopen: true, issues: true },
    async find(branch, base) {
      // It can look up an open one by its two branches; closed and merged ones only by paging through the latest.
      // Small pages: big sites take many seconds for 50.
      let p: J = base ? await api('GET', `/pulls/${enc(base)}/${enc(branch)}`).catch((e: J) => { if (e.status === 404) return null; throw e; }) : null;
      for (let n = 1; n <= 3 && !p; n++) {
        const list: J[] = await api('GET', `/pulls?state=all&sort=recentupdate&limit=20&page=${n}`) || [];
        p = list.find((x) => x.head?.ref === branch && (!x.head?.repo || x.head.repo.full_name?.toLowerCase() === repo.slug.toLowerCase()));
        if (list.length < 20) break;
      }
      if (!p) return null;
      return { number: p.number, title: s(p.title), url: s(p.html_url), state: p.merged ? 'merged' : p.state === 'open' ? 'open' : 'closed', draft: !!(p.draft ?? /^\s*(\[wip\]|wip:|draft:)/i.test(p.title)), body: s(p.body), author: s(p.user?.login), head: s(p.head?.ref), base: s(p.base?.ref), sha: s(p.head?.sha), mergeable: p.mergeable === true ? 'yes' : p.mergeable === false && p.state === 'open' ? 'conflicts' : 'unknown' };
    },
    async checks(pr) { const r = await later(api('GET', `/commits/${pr.sha}/status`), {}); return (r?.statuses || []).map((x: J) => ({ name: s(x.context), state: ['success', 'pending'].includes(x.status) ? x.status : x.status === 'warning' || x.status === 'skipped' ? 'neutral' : 'failure', url: x.target_url?.startsWith('/') ? repo.origin + x.target_url : s(x.target_url), summary: s(x.description) })); },
    async talk(pr) {
      const [general, reviews] = await Promise.all([later(api('GET', `/issues/${pr.number}/comments`), []), later(api('GET', `/pulls/${pr.number}/reviews?limit=50`), [])]);
      const lines = (await Promise.all((reviews || []).filter((r: J) => r.comments_count).slice(-15).map((r: J) => later(api('GET', `/pulls/${pr.number}/reviews/${r.id}/comments`), [])))).flat();
      const last = new Map<string, Review>();
      for (const r of reviews || []) { const who = s(r.user?.login); if (r.dismissed) last.delete(who); else if (r.state === 'APPROVED') last.set(who, { who, state: 'approved' }); else if (r.state === 'REQUEST_CHANGES') last.set(who, { who, state: 'changes' }); }
      return { reviews: [...last.values()], comments: [...(general || []).map((x: J) => ({ who: s(x.user?.login), body: s(x.body), at: s(x.created_at), url: s(x.html_url) })),
        ...lines.map((x: J) => ({ who: s(x.user?.login), body: s(x.body), file: s(x.path), line: x.position || x.original_position || undefined, at: s(x.created_at), url: s(x.html_url), resolved: !!x.resolver })),
        ...(reviews || []).filter((r: J) => r.body).map((r: J) => ({ who: s(r.user?.login), body: s(r.body), state: s(r.state).toLowerCase().replace('_', ' '), at: s(r.submitted_at), url: s(r.html_url) }))].sort(byTime) };
    },
    async open(p) { const r = await api('POST', '/pulls', { head: p.head, base: p.base, title: p.draft ? 'WIP: ' + p.title : p.title, body: p.body }); return { number: r.number, url: s(r.html_url) }; },
    async comment(pr, body) { await api('POST', `/issues/${pr.number}/comments`, { body }); },
    async merge(pr, how) { try { await api('POST', `/pulls/${pr.number}/merge`, { Do: how, head_commit_id: pr.sha }); } catch (e) { throw (e as J).status === 409 ? moved() : (e as J).status === 405 ? oops('The server won’t merge it yet: it may be a draft, have conflicts, or need approval or passing checks.', 409) : e; } },
    async state(pr, open) { await api('PATCH', `/pulls/${pr.number}`, { state: open ? 'open' : 'closed' }); },
    async ready(pr) { await api('PATCH', `/pulls/${pr.number}`, { title: pr.title.replace(/^\s*(\[wip\]|wip:|draft:)\s*/i, '') }); },
    async issues() { return (await api('GET', '/issues?state=open&type=issues&limit=50') || []).map(issue); },
    async issue(id) { const i = await api('GET', `/issues/${Number(id)}`), c = i.comments ? await later(api('GET', `/issues/${Number(id)}/comments`), []) : []; return { ...issue(i), body: s(i.body), talk: (c || []).slice(0, 30).map((x: J) => ({ who: s(x.user?.login), body: s(x.body) })) }; },
    async about() { const r = await api('GET', ''); return { description: s(r.description), url: s(r.html_url), private: !!r.private, defaultBranch: s(r.default_branch), stars: r.stars_count, forks: r.forks_count, issues: r.open_issues_count, pushedAt: s(r.updated_at), homepage: s(r.website), topics: r.topics || [] }; },
  };
}

function bitbucket(repo: Repo, login: Login | null, get: typeof fetch): GitHost {
  const api = asker(repo, `https://api.bitbucket.org/2.0/repositories/${repo.slug}`, login, get);
  const who = (u: J) => s(u?.display_name || u?.nickname);
  const none = async (): Promise<never> => { throw oops('Bitbucket has no issues of its own here. Connect Jira under Git accounts.'); };
  return {
    can: { merge: ['merge', 'squash', 'fast-forward'], reopen: false, issues: false },
    async find(branch) {
      const q = `source.branch.name="${branch.replace(/["\\]/g, '\\$&')}" AND source.repository.full_name="${repo.slug}"`;
      const p = (await api('GET', `/pullrequests?q=${enc(q)}&state=OPEN&state=MERGED&state=DECLINED&sort=-created_on&pagelen=1`)).values?.[0];
      if (!p) return null;
      return { number: p.id, title: s(p.title), url: s(p.links?.html?.href), state: p.state === 'MERGED' ? 'merged' : p.state === 'OPEN' ? 'open' : 'closed', draft: !!p.draft, body: s(p.summary?.raw ?? p.description), author: who(p.author), head: s(p.source?.branch?.name), base: s(p.destination?.branch?.name), sha: s(p.source?.commit?.hash), mergeable: 'unknown' };
    },
    async checks(pr) { return ((await later(api('GET', `/pullrequests/${pr.number}/statuses?pagelen=100`), {})).values || []).map((x: J) => ({ name: s(x.name || x.key), state: ({ SUCCESSFUL: 'success', FAILED: 'failure', STOPPED: 'cancelled' } as Record<string, string>)[x.state] || 'pending', url: s(x.url), summary: s(x.description) })); },
    async talk(pr) {
      const [c, one] = await Promise.all([later(api('GET', `/pullrequests/${pr.number}/comments?pagelen=100`), {}), later(api('GET', `/pullrequests/${pr.number}`), {})]);
      return { reviews: (one.participants || []).filter((p: J) => p.approved || p.state === 'changes_requested').map((p: J) => ({ who: who(p.user), state: p.state === 'changes_requested' ? 'changes' as const : 'approved' as const })),
        comments: (c.values || []).filter((x: J) => !x.deleted && x.content?.raw).map((x: J) => ({ who: who(x.user), body: s(x.content.raw), at: s(x.created_on), url: s(x.links?.html?.href), ...(x.inline ? { file: s(x.inline.path), line: x.inline.to || x.inline.from || undefined } : {}), ...(x.resolution ? { resolved: true } : {}) })).sort(byTime) };
    },
    async open(p) { const r = await api('POST', '/pullrequests', { title: p.title, description: p.body, draft: p.draft, source: { branch: { name: p.head } }, destination: { branch: { name: p.base } } }); return { number: r.id, url: s(r.links?.html?.href) }; },
    async comment(pr, raw) { await api('POST', `/pullrequests/${pr.number}/comments`, { content: { raw } }); },
    async merge(pr, how) {
      // Bitbucket can't be told which commit to merge, so look right before. Hashes there can be short.
      const now = s((await api('GET', `/pullrequests/${pr.number}`)).source?.commit?.hash);
      if (!now || !(now.startsWith(pr.sha) || pr.sha.startsWith(now))) throw moved();
      await api('POST', `/pullrequests/${pr.number}/merge`, { type: 'pullrequest_merge_parameters', merge_strategy: ({ merge: 'merge_commit', squash: 'squash', 'fast-forward': 'fast_forward' } as Record<string, string>)[how] });
    },
    async state(pr, open) { if (open) throw oops('Bitbucket can’t reopen a declined pull request. Open a new one.'); await api('POST', `/pullrequests/${pr.number}/decline`); },
    async ready(pr) { await api('PUT', `/pullrequests/${pr.number}`, { title: pr.title, draft: false }); },
    issues: none, issue: none,
    async about() { const r = await api('GET', ''); return { description: s(r.description), url: s(r.links?.html?.href), private: !!r.is_private, defaultBranch: s(r.mainbranch?.name), pushedAt: s(r.updated_on), homepage: s(r.website), topics: [] }; },
  };
}

function azure(repo: Repo, login: Login | null, get: typeof fetch): GitHost {
  const [org, project, name] = repo.slug.split('/'), api = asker(repo, `https://dev.azure.com/${enc(org)}/${enc(project)}/_apis`, login, get);
  const G = `/git/repositories/${enc(name)}`, V = 'api-version=7.1', short = (r: unknown) => s(r).replace(/^refs\/heads\//, '');
  const item = (w: J): Issue => ({ id: s(w.id), title: s(w.fields?.['System.Title']), labels: s(w.fields?.['System.Tags']).split(';').map((t) => t.trim()).filter(Boolean), who: s(w.fields?.['System.CreatedBy']?.displayName), at: s(w.fields?.['System.ChangedDate']), url: `https://dev.azure.com/${enc(org)}/${enc(project)}/_workitems/edit/${w.id}`, comments: w.fields?.['System.CommentCount'] || 0, state: s(w.fields?.['System.State']) });
  return {
    can: { merge: ['merge', 'squash', 'rebase'], reopen: true, issues: true },
    async find(branch) {
      const p = (await api('GET', `${G}/pullrequests?searchCriteria.sourceRefName=${enc('refs/heads/' + branch)}&searchCriteria.status=all&$top=1&${V}`)).value?.[0];
      if (!p) return null;
      return { number: p.pullRequestId, title: s(p.title), url: `${repo.web}/pullrequest/${p.pullRequestId}`, state: p.status === 'completed' ? 'merged' : p.status === 'active' ? 'open' : 'closed', draft: !!p.isDraft, body: s(p.description), author: s(p.createdBy?.displayName), head: short(p.sourceRefName), base: short(p.targetRefName), sha: s(p.lastMergeSourceCommit?.commitId),
        mergeable: p.mergeStatus === 'conflicts' ? 'conflicts' : p.mergeStatus === 'succeeded' ? 'yes' : p.mergeStatus === 'rejectedByPolicy' ? 'blocked' : 'unknown' };
    },
    async checks(pr) {
      const [b, st] = await Promise.all([later(api('GET', `/build/builds?branchName=${enc(`refs/pull/${pr.number}/merge`)}&$top=30&queryOrder=queueTimeDescending&${V}`), {}), later(api('GET', `${G}/pullRequests/${pr.number}/statuses?${V}`), {})]);
      const seen = new Set<string>(), out: Check[] = [], add = (c: Check) => { if (!seen.has(c.name)) { seen.add(c.name); out.push(c); } }; // newest first: older runs of the same check don't count
      for (const x of b.value || []) add({ name: s(x.definition?.name), state: x.status !== 'completed' ? 'pending' : x.result === 'succeeded' ? 'success' : x.result === 'canceled' ? 'cancelled' : 'failure', url: s(x._links?.web?.href), summary: '' });
      for (const x of (st.value || []).slice().reverse()) add({ name: [x.context?.genre, x.context?.name].filter(Boolean).join('/'), state: x.state === 'succeeded' ? 'success' : x.state === 'notApplicable' ? 'neutral' : x.state === 'failed' || x.state === 'error' ? 'failure' : 'pending', url: s(x.targetUrl), summary: s(x.description) });
      return out;
    },
    async talk(pr) {
      const [t, one] = await Promise.all([later(api('GET', `${G}/pullRequests/${pr.number}/threads?${V}`), {}), later(api('GET', `${G}/pullrequests/${pr.number}?${V}`), {})]);
      return { reviews: (one.reviewers || []).filter((r: J) => r.vote).map((r: J) => ({ who: s(r.displayName), state: r.vote > 0 ? 'approved' as const : 'changes' as const })),
        comments: (t.value || []).filter((x: J) => !x.isDeleted).flatMap((x: J) => (x.comments || []).filter((c: J) => c.commentType !== 'system' && !c.isDeleted && c.content).map((c: J) => ({ who: s(c.author?.displayName), body: s(c.content), at: s(c.publishedDate), url: `${pr.url}?discussionId=${x.id}`, ...(x.threadContext?.filePath ? { file: s(x.threadContext.filePath).replace(/^\//, ''), line: x.threadContext.rightFileStart?.line || x.threadContext.leftFileStart?.line } : {}), ...(x.status ? { resolved: !['active', 'pending'].includes(x.status) } : {}) }))).sort(byTime) };
    },
    async open(p) { const r = await api('POST', `${G}/pullrequests?${V}`, { sourceRefName: 'refs/heads/' + p.head, targetRefName: 'refs/heads/' + p.base, title: p.title, description: p.body.slice(0, 4000), isDraft: p.draft }); return { number: r.pullRequestId, url: `${repo.web}/pullrequest/${r.pullRequestId}` }; },
    async comment(pr, content) { await api('POST', `${G}/pullRequests/${pr.number}/threads?${V}`, { comments: [{ parentCommentId: 0, content, commentType: 1 }], status: 1 }); },
    async merge(pr, how) { try { await api('PATCH', `${G}/pullrequests/${pr.number}?${V}`, { status: 'completed', lastMergeSourceCommit: { commitId: pr.sha }, completionOptions: { mergeStrategy: ({ merge: 'noFastForward', squash: 'squash', rebase: 'rebase' } as Record<string, string>)[how] } }); } catch (e) { throw (e as J).status === 409 ? moved() : e; } },
    async state(pr, open) { await api('PATCH', `${G}/pullrequests/${pr.number}?${V}`, { status: open ? 'active' : 'abandoned' }); },
    async ready(pr) { await api('PATCH', `${G}/pullrequests/${pr.number}?${V}`, { isDraft: false }); },
    async issues() {
      const r = await api('POST', `/wit/wiql?$top=50&${V}`, { query: "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.State] NOT IN ('Closed','Done','Removed','Resolved','Completed') ORDER BY [System.ChangedDate] DESC" });
      const ids = (r.workItems || []).map((w: J) => w.id); if (!ids.length) return [];
      const list = (await api('GET', `/wit/workitems?ids=${ids.join(',')}&fields=System.Title,System.Tags,System.CreatedBy,System.ChangedDate,System.CommentCount,System.State&${V}`)).value || [];
      return list.map(item).sort((a: Issue, b: Issue) => b.at.localeCompare(a.at));
    },
    async issue(id) { const w = await api('GET', `/wit/workitems/${Number(id)}?${V}`), c = await later(api('GET', `/wit/workItems/${Number(id)}/comments?$top=30&api-version=7.1-preview.4`), {}); return { ...item(w), body: plainHtml(w.fields?.['System.Description'] || w.fields?.['Microsoft.VSTS.TCM.ReproSteps']), talk: (c.comments || []).map((x: J) => ({ who: s(x.createdBy?.displayName), body: plainHtml(x.text) })).reverse() }; },
    async about() { const r = await api('GET', `${G}?${V}`); return { description: s(r.project?.description), url: s(r.webUrl) || repo.web, private: r.project?.visibility !== 'public', defaultBranch: short(r.defaultBranch), topics: [] }; },
  };
}

// ---------- issue trackers that aren't part of a Git site ----------
export interface Tracker { check(): Promise<string>; issues(team: string): Promise<Issue[]>; issue(id: string): Promise<IssueText> }
export const ISSUE_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;
export function linear(token: string, get: typeof fetch = fetch): Tracker {
  const ask = async (query: string, variables: J = {}) => {
    let r: Response; try { r = await get('https://api.linear.app/graphql', { method: 'POST', headers: { 'content-type': 'application/json', authorization: token }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(20_000) }); } catch { throw oops('Couldn’t reach Linear.', 502); }
    const d: J = await r.json().catch(() => ({}));
    if (r.status === 401 || d.errors?.[0]?.extensions?.code === 'AUTHENTICATION_ERROR') throw oops('Linear didn’t accept the API key.', 401);
    if (!r.ok || d.errors?.length) throw oops('Linear said: ' + s(d.errors?.[0]?.message || r.status).slice(0, 200));
    return d.data;
  };
  const F = 'identifier title url updatedAt labels{nodes{name}} creator{displayName} state{name}';
  const issue = (i: J): Issue => ({ id: s(i.identifier), title: s(i.title), labels: (i.labels?.nodes || []).map((l: J) => s(l.name)), who: s(i.creator?.displayName), at: s(i.updatedAt), url: s(i.url), comments: 0, state: s(i.state?.name) });
  return {
    async check() { return s((await ask('{viewer{displayName}}')).viewer?.displayName); },
    async issues(team) { return ((await ask(`query($t:String!){issues(first:50,orderBy:updatedAt,filter:{team:{key:{eq:$t}},state:{type:{nin:["completed","canceled"]}}}){nodes{${F}}}}`, { t: team })).issues?.nodes || []).map(issue); },
    async issue(id) { const i = (await ask(`query($id:String!){issue(id:$id){${F} description comments(first:30){nodes{body createdAt user{displayName}}}}}`, { id })).issue; if (!i) throw oops('No such Linear issue', 404); return { ...issue(i), body: s(i.description), talk: (i.comments?.nodes || []).sort((a: J, b: J) => s(a.createdAt).localeCompare(s(b.createdAt))).map((c: J) => ({ who: s(c.user?.displayName), body: s(c.body) })) }; },
  };
}
// Jira keeps text as a tree; this is what it says, as plain text.
export function jiraText(n: J): string {
  if (!n) return ''; if (typeof n === 'string') return n;
  const kids = () => (n.content || []).map(jiraText).join('');
  switch (n.type) {
    case 'text': { const link = (n.marks || []).find((m: J) => m.type === 'link')?.attrs?.href; return s(n.text) + (link && link !== n.text ? ` (${link})` : ''); }
    case 'hardBreak': return '\n'; case 'mention': return s(n.attrs?.text); case 'emoji': return s(n.attrs?.text || n.attrs?.shortName); case 'inlineCard': case 'blockCard': return s(n.attrs?.url);
    case 'codeBlock': return '```\n' + kids() + '\n```\n'; case 'listItem': return '- ' + kids().trim() + '\n'; case 'heading': return '#'.repeat(n.attrs?.level || 1) + ' ' + kids() + '\n'; case 'paragraph': return kids() + '\n'; case 'tableRow': return (n.content || []).map((c: J) => jiraText(c).trim()).join(' | ') + '\n';
    default: return kids();
  }
}
export const jiraSite = (v: string) => { const m = /^(?:https:\/\/)?([\w-]+\.atlassian\.net)(?:\/.*)?$/i.exec(v.trim()); return m ? m[1].toLowerCase() : null; };
export function jira(site: string, email: string, token: string, get: typeof fetch = fetch): Tracker {
  const ask = async (path: string) => {
    let r: Response; try { r = await get(`https://${site}/rest/api/3${path}`, { headers: { accept: 'application/json', authorization: 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64') }, signal: AbortSignal.timeout(20_000) }); } catch { throw oops('Couldn’t reach ' + site, 502); }
    const d: J = await r.json().catch(() => ({}));
    if (r.status === 401 || r.status === 403) throw oops('Jira didn’t accept that email and token.', 401);
    if (!r.ok) throw oops(`Jira said ${r.status}: ${s(d.errorMessages?.[0] || Object.values(d.errors || {})[0]).slice(0, 200)}`, r.status);
    return d;
  };
  const issue = (i: J): Issue => ({ id: s(i.key), title: s(i.fields?.summary), labels: i.fields?.labels || [], who: s(i.fields?.reporter?.displayName), at: s(i.fields?.updated), url: `https://${site}/browse/${i.key}`, comments: i.fields?.comment?.total || 0, state: s(i.fields?.status?.name) });
  return {
    async check() { return s((await ask('/myself')).displayName); },
    async issues(team) { return ((await ask(`/search/jql?jql=${enc(`project = "${team.replace(/[^A-Za-z0-9_]/g, '')}" AND statusCategory != Done ORDER BY updated DESC`)}&maxResults=50&fields=summary,labels,reporter,updated,status`)).issues || []).map(issue); },
    async issue(id) { const i = await ask(`/issue/${enc(id)}?fields=summary,labels,reporter,updated,status,description,comment`); return { ...issue(i), body: jiraText(i.fields?.description).trim(), talk: (i.fields?.comment?.comments || []).slice(0, 30).map((c: J) => ({ who: s(c.author?.displayName), body: jiraText(c.body).trim() })) }; },
  };
}
