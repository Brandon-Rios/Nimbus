// Generated from src/public/gitpages.ts by npm run build. Edit the TypeScript source.
// Nimbus Code and the outside: the pull request pane, the Git accounts window (logins for Git sites, Linear and Jira),
// and comments on diff lines that are collected first and sent to the bot as one message. Server: githost.js, gitaccounts.js.
import { closestHtml } from './dom.js';
let X;
export function initGitPages(ctx) { X = ctx; watchBatch(); }
const esc = (s) => X.esc(String(s ?? ''));
const link = (u) => (/^https?:\/\//.test(u || '') ? esc(u) : '#'); // addresses come from the other site
const fail = (e) => X.toast(e.message || String(e), { type: 'error' });
const ago = (t) => { const s = Math.max(0, (Date.now() - Date.parse(t)) / 1000); return !(s >= 0) ? '' : s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 129600 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
// ---------- pull request ----------
const replies = new Map(); // what you are typing survives a redraw
const HOW = { merge: 'Merge commit', squash: 'Squash into one commit', rebase: 'Rebase', 'fast-forward': 'Fast-forward' };
const BAD = (c) => !['success', 'neutral', 'skipped', 'pending', null, ''].includes(c.state);
export function prHtml(d, k) {
    const p = d.pr, word = d.word || 'pull request', can = d.can, reviews = d.reviews || [];
    const icon = (s) => (s === 'success' || s === 'neutral' || s === 'skipped' ? '<i class="c2-ok">✓</i>' : s === 'pending' || !s ? '<i class="c2-wait">●</i>' : '<i class="c2-bad">✗</i>');
    const bad = d.checks.filter(BAD).length, pend = d.checks.filter((c) => c.state === 'pending').length, open = d.comments.filter((c) => !c.resolved);
    const warn = [];
    if (p.state === 'open') {
        if (p.mergeable === 'conflicts' || p.mergeable === 'dirty')
            warn.push(`It conflicts with <b>${esc(p.base || d.base)}</b>. Update the branch and resolve them first.`);
        if (p.mergeable === 'blocked')
            warn.push(`${esc(d.site || 'The site')} doesn’t allow merging yet: it may need a review or passing checks.`);
        if (d.unpushed)
            warn.push('Commits here aren’t in it yet. Use Push above to add them.');
    }
    const cm = (c) => `<div class="c2-cm${c.resolved ? ' done' : ''}"><b>${esc(c.who)}</b>${c.file ? ` <button class="c2-at mono" data-c2-open="${esc(c.file)}" data-line="${Number(c.line) || 0}" title="Open the file">${esc(c.file)}${c.line ? ':' + Number(c.line) : ''}</button>` : ''}${c.state ? ` <span class="muted">${esc(String(c.state).toLowerCase())}</span>` : ''}${c.resolved ? ' <span class="muted">resolved</span>' : ''} <span class="muted">· ${ago(c.at)}</span>${c.url ? ` <a href="${link(c.url)}" target="_blank" rel="noopener" aria-label="Open this comment">↗</a>` : ''}<div>${esc(c.body.slice(0, 4000))}</div></div>`;
    return `<div class="c2-prh"><a href="${link(p.url)}" target="_blank" rel="noopener"><b>${d.site === 'GitLab' ? '!' : '#'}${Number(p.number)} ${esc(p.title)}</b> ↗</a><span class="c2-state ${esc(p.state)}">${p.draft && p.state === 'open' ? 'draft' : esc(p.state)}</span><button class="icon-btn" data-c2a="pr-refresh" title="Refresh" aria-label="Refresh">↻</button></div>
    ${p.head ? `<p class="muted small">${p.author ? esc(p.author) + ' · ' : ''}<span class="mono">${esc(p.head)}</span> into <span class="mono">${esc(p.base)}</span> · ${esc(d.site)}</p>` : ''}
    ${warn.map((w) => `<div class="c2-setup bad">⚠ ${w}</div>`).join('')}
    ${p.body ? `<details class="c2-desc"${p.body.length < 600 ? ' open' : ''}><summary>Description</summary><div>${esc(p.body.slice(0, 20000))}</div></details>` : ''}
    ${reviews.length ? `<h4 class="c2-h">Reviews</h4><div class="c2-revs">${reviews.map((r) => `<span>${r.state === 'approved' ? '<i class="c2-ok">✓</i>' : '<i class="c2-bad">✗</i>'} ${esc(r.who)} <span class="muted">${r.state === 'approved' ? 'approved' : 'wants changes'}</span></span>`).join('')}</div>` : ''}
    <h4 class="c2-h">Checks ${d.checks.length ? `<span class="muted">${bad ? `${bad} failing` : pend ? `${pend} running` : 'all passing'}</span>` : ''}</h4>
    <div class="c2-list">${d.checks.map((c) => `<a class="c2-row" href="${link(c.url || p.url)}" target="_blank" rel="noopener">${icon(c.state)}<span>${esc(c.name)}</span></a>`).join('') || '<p class="muted small">No checks on this repo.</p>'}</div>
    ${bad ? '<button class="btn small" data-c2a="fix-checks">Ask the bot to fix the failing checks</button>' : ''}
    <h4 class="c2-h">Comments <span class="muted">${d.comments.length}${open.length < d.comments.length ? ` · ${open.length} open` : ''}</span></h4>
    <div class="c2-list c2-talk">${[...open, ...d.comments.filter((c) => c.resolved)].map(cm).join('') || '<p class="muted small">No comments yet.</p>'}</div>
    ${open.length ? '<button class="btn small" data-c2a="fix-comments">Ask the bot to address the comments</button>' : ''}
    ${can ? `<form class="c2-form c2-reply" data-gp="reply"><textarea name="text" rows="2" placeholder="Comment on this ${esc(word)}…" aria-label="Your comment">${esc(replies.get(k) || '')}</textarea><button class="btn small">Post on ${esc(d.site)}</button></form>
    <div class="c2-act">${p.state === 'open' && p.draft ? '<button class="btn small" data-gpa="ready">Ready for review</button>' : ''}
      ${p.state === 'open' && !p.draft ? `<select data-gp-how aria-label="How to merge">${can.merge.map((h) => `<option value="${h}">${HOW[h] || h}</option>`).join('')}</select><button class="btn small primary" data-gpa="merge"${p.mergeable === 'conflicts' ? ' disabled' : ''}>Merge into ${esc(p.base)}</button>` : ''}
      ${p.state === 'open' ? '<button class="btn small ghost" data-gpa="close">Close</button>' : p.state === 'closed' && can.reopen ? '<button class="btn small" data-gpa="reopen">Reopen</button>' : ''}</div>` : ''}`;
}
// Buttons of the pane. shown: what the pane shows now; done: load it again.
export async function prAct(k, what, shown, btn, done) {
    const p = shown.pr, word = shown.word;
    const act = (b) => X.api(`/api/code2/${encodeURIComponent(k)}/pr/act`, { method: 'POST', body: { number: p.number, sha: p.sha, do: what, ...b } });
    let extra = {};
    if (what === 'merge') {
        const how = btn.parentElement.querySelector('[data-gp-how]').value, bad = shown.checks.filter(BAD).length, pend = shown.checks.filter((c) => c.state === 'pending').length;
        if (!confirm(`Merge #${p.number} “${p.title}” into ${p.base} on ${shown.site}?\n\n${HOW[how]}.${bad ? ` ${bad} check${bad === 1 ? ' is' : 's are'} failing.` : pend ? ` ${pend} check${pend === 1 ? ' is' : 's are'} still running.` : ''}${shown.unpushed ? ' Commits here that you haven’t pushed won’t be in it.' : ''}`))
            return;
        extra = { how };
    }
    if (what === 'close' && !confirm(`Close ${word} #${p.number} without merging?`))
        return;
    if (what === 'comment')
        extra = { text: replies.get(k) };
    btn.disabled = true;
    try {
        await act(extra);
        if (what === 'comment')
            replies.delete(k);
        X.toast({ merge: 'Merged', close: 'Closed', reopen: 'Reopened', ready: 'Ready for review', comment: 'Comment posted' }[what], { type: 'success' });
    }
    finally {
        btn.disabled = false;
    }
    done();
}
document.addEventListener('input', (e) => { const f = closestHtml(e.target, '[data-gp="reply"]'); if (f && X)
    replies.set(X.codeKey(), e.target.value); });
// ---------- Git accounts ----------
const HELP = {
    github: ['https://github.com/settings/tokens?type=beta', 'A fine-grained token with Contents, Pull requests and Issues (read and write), and Checks (read).'],
    gitlab: ['', 'A personal access token with the api scope (your avatar → Edit profile → Access tokens).'],
    forgejo: ['', 'An access token with repository and issue read and write (Settings → Applications).'],
    bitbucket: ['https://id.atlassian.com/manage-profile/security/api-tokens', 'An API token with scopes for Bitbucket: repositories and pull requests, read and write. Add your Atlassian email.'],
    azure: ['https://dev.azure.com', 'A personal access token with Code (read and write), Build (read) and Work items (read).'],
};
export async function gitAccountsModal(host = '') {
    const head = `<div class="modal-head"><h2>Git accounts</h2><button class="icon-btn" data-close aria-label="Close">${X.ICON.close}</button></div>`;
    let d;
    try {
        d = await X.api('/api/git-accounts');
    }
    catch (e) {
        return fail(e);
    }
    const seen = d.sites.find((s) => s.host === host) || d.sites.find((s) => !s.login) || null;
    const el = X.modal(`${head}
    <p class="muted small">Used to push, open and merge pull requests, and read issues. A login only goes to its own site, and is never shown again.</p>
    <div class="ga-list">${d.sites.map((s) => `<div class="ga-row"><span><b>${esc(s.host)}</b> <small class="muted">${esc(s.name || 'kind not known yet')}</small></span>${s.login ? '<span class="c2-ok">✓ Signed in</span>' : '<span class="muted">No login</span>'}<button class="btn small" data-ga-use="${esc(s.origin)}" data-kind="${esc(s.kind || '')}">${s.login ? 'Replace' : 'Add login'}</button>${s.login ? `<button class="btn small ghost" data-ga-del="${esc(s.origin)}">Remove</button>` : ''}</div>`).join('')}</div>
    <form class="ga-form" data-ga="site"><h4>Add a login</h4>
      <label class="field">Site<input name="host" placeholder="gitlab.com, git.example.lan…" value="${esc(seen?.origin.replace('https://', '') || '')}" required autocapitalize="off" spellcheck="false"></label>
      <label class="field">Kind<select name="kind"><option value="">Find out</option>${d.kinds.map((x) => `<option value="${x.id}"${seen?.kind === x.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label class="field" data-ga-user hidden>Atlassian email<input name="user" type="email" autocomplete="off"></label>
      <label class="field">Access token<input name="token" type="password" autocomplete="off" required></label><p class="hint" data-ga-help></p>
      <button class="btn primary">Check and save</button></form>
    <form class="ga-form" data-ga="linear"><h4>Linear ${d.linear ? '<span class="c2-ok">✓ Connected</span>' : ''}</h4><p class="hint">For projects whose issues live in Linear. Make a personal API key under Settings → Security &amp; access.</p>
      <label class="field">API key<input name="key" type="password" autocomplete="off" required placeholder="${d.linear ? 'Saved. Paste a new one to replace it' : 'lin_api_…'}"></label><div class="ex-btns"><button class="btn">Check and save</button>${d.linear ? '<button type="button" class="btn ghost" data-ga-off="linear">Disconnect</button>' : ''}</div></form>
    <form class="ga-form" data-ga="jira"><h4>Jira ${d.jira.set ? '<span class="c2-ok">✓ Connected</span>' : ''}</h4><p class="hint">Jira Cloud. Make an API token at <a href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noopener">id.atlassian.com</a>.</p>
      <label class="field">Address<input name="site" placeholder="yourteam.atlassian.net" value="${esc(d.jira.site)}" required></label><label class="field">Email<input name="email" type="email" value="${esc(d.jira.email)}" required></label>
      <label class="field">API token<input name="token" type="password" autocomplete="off" required placeholder="${d.jira.set ? 'Saved. Paste a new one to replace it' : ''}"></label><div class="ex-btns"><button class="btn">Check and save</button>${d.jira.set ? '<button type="button" class="btn ghost" data-ga-off="jira">Disconnect</button>' : ''}</div></form>`);
    const site = el.querySelector('[data-ga="site"]');
    const help = () => { const k = site.kind.value || (/github/.test(site.host.value) ? 'github' : /gitlab/.test(site.host.value) ? 'gitlab' : /bitbucket/.test(site.host.value) ? 'bitbucket' : /azure|visualstudio/.test(site.host.value) ? 'azure' : ''), h = HELP[k]; el.querySelector('[data-ga-user]').hidden = k !== 'bitbucket'; el.querySelector('[data-ga-help]').innerHTML = h ? `${esc(h[1])}${h[0] ? ` <a href="${h[0]}" target="_blank" rel="noopener">Make one ↗</a>` : ''}` : ''; };
    help();
    site.addEventListener('input', help);
    el.addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.target, b = f.querySelector('button:not([type=button])'), what = f.dataset.ga;
        b.disabled = true;
        try {
            const r = await X.api('/api/git-accounts' + (what === 'site' ? '' : '/' + what), { method: 'PUT', body: Object.fromEntries(new FormData(f)) });
            X.toast(r.who ? `Signed in as ${r.who}` : r.checked === false ? 'Saved. It’s checked the first time it’s used.' : 'Saved', { type: 'success' });
            X.gitChanged();
            gitAccountsModal();
        }
        catch (err) {
            fail(err);
            b.disabled = false;
        }
    });
    el.addEventListener('click', async (e) => {
        const t = e.target.closest('button');
        if (!t)
            return;
        if (t.dataset.close !== undefined)
            return X.closeModal();
        if (t.dataset.gaUse) {
            site.host.value = t.dataset.gaUse.replace('https://', '');
            site.kind.value = t.dataset.kind;
            help();
            site.scrollIntoView({ block: 'nearest' });
            return site.token.focus();
        }
        const off = t.dataset.gaOff, del = t.dataset.gaDel;
        if (!off && !del)
            return;
        if (!confirm(off ? `Disconnect ${off === 'jira' ? 'Jira' : 'Linear'}?` : `Remove the login for ${del.replace(/^https?:\/\//, '')} from this server? Pushing there stops working, for bots too.`))
            return;
        try {
            await (off ? X.api('/api/git-accounts/' + off, { method: 'PUT', body: { off: true } }) : X.api('/api/git-accounts/remove', { method: 'POST', body: { host: del } }));
            X.gitChanged();
            gitAccountsModal();
        }
        catch (err) {
            fail(err);
        }
    });
}
const slot = (k) => 'lineNotes:' + k;
export const notes = (k) => { try {
    return JSON.parse(localStorage.getItem(slot(k)) || '[]');
}
catch {
    return [];
} };
function keep(k, list) { try {
    if (list.length)
        localStorage.setItem(slot(k), JSON.stringify(list));
    else
        localStorage.removeItem(slot(k));
}
catch { } drawBatch(); }
export const addNote = (k, n) => keep(k, [...notes(k), n]);
export function notesText(list) {
    const one = (n) => { const fence = '`'.repeat(Math.max(3, ...[...n.code.matchAll(/`+/g)].map((m) => m[0].length + 1))); return `In \`${n.file}\` at line ${n.line}${n.old ? ' (old version, removed line)' : ''}:\n${fence}\n${n.code}\n${fence}\n${n.text}`; };
    return list.length === 1 ? one(list[0]) : `${list.length} comments on the changes:\n\n${list.map((n, i) => `${i + 1}. ${one(n)}`).join('\n\n')}`;
}
export async function sendNotes(k, list = notes(k)) {
    if (!list.length)
        return;
    await X.api(`/api/threads/${encodeURIComponent(k)}/messages`, { method: 'POST', body: { text: notesText(list) } });
    // Ones added while this was on its way stay.
    const sent = new Set(list.map((n) => JSON.stringify(n)));
    keep(k, notes(k).filter((n) => !sent.has(JSON.stringify(n))));
    X.toast(list.length === 1 ? 'Sent to the bot' : `Sent ${list.length} comments to the bot`, { type: 'success' });
}
const n$ = (n) => `${n} comment${n === 1 ? '' : 's'}`;
export function drawBatch() {
    const k = X?.threadKey(), list = k && /^t:/.test(k) ? notes(k) : [], html = list.length ? `<details><summary>${n$(list.length)} on the changes, not sent yet</summary>${list.map((n, i) => `<div class="ln-one"><span><code>${esc(n.file)}:${esc(n.line)}</code> ${esc(n.text)}</span><button class="icon-btn" data-ln-del="${i}" aria-label="Remove this comment">✕</button></div>`).join('')}</details><button class="btn small primary" data-ln-send>Send ${n$(list.length)}</button>` : '';
    // Above the message box, and in an open diff (which covers it).
    for (const [at, put] of [['.composer:not(.inbox-note)', 'prepend'], ['.dv-body', 'before']]) {
        const found = document.querySelector(at), host = put === 'before' ? found?.parentElement : found;
        if (!host)
            continue; // the diff's own box is a grid
        let bar = put === 'prepend' ? host.querySelector(':scope > .ln-bar') : host.previousElementSibling?.matches('.ln-bar') ? host.previousElementSibling : null;
        if (!html) {
            bar?.remove();
            continue;
        }
        if (!bar) {
            bar = document.createElement('div');
            bar.className = 'ln-bar';
            host[put](bar);
        }
        if (bar.getAttribute('data-h') !== html) {
            const was = bar.querySelector('details')?.open;
            bar.innerHTML = html;
            bar.setAttribute('data-h', html);
            if (was)
                bar.querySelector('details').open = true;
        }
    }
}
function watchBatch() {
    let due = 0;
    new MutationObserver(() => { if (!due)
        due = requestAnimationFrame(() => { due = 0; if (document.querySelector('.composer, .dv-body'))
            drawBatch(); }); }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener('click', async (e) => {
        const b = closestHtml(e.target, '[data-ln-del], [data-ln-send]'), k = b && X.threadKey();
        if (!b || !k)
            return;
        if (b.dataset.lnDel)
            return keep(k, notes(k).filter((_, i) => i !== Number(b.dataset.lnDel)));
        b.toggleAttribute('disabled', true);
        try {
            await sendNotes(k);
        }
        catch (err) {
            fail(err);
            b.toggleAttribute('disabled', false);
        }
    });
}
