// Generated from src/public/codereview.ts by npm run build. Edit the TypeScript source.
// Nimbus Code review (browser; server: codereview.js). The Review tab opens on the decision: what was asked, which
// requirements are proven on these exact files, what is still unchecked, and what it cost. Failing and unchecked
// requirements come first. Approve names the revision on screen; any later edit or change to the checks voids it.
// Undo this turn shows a preview against the current files and only runs for that preview.
import { closestHtml } from './dom.js';
import { CODE_EXT, codeKey, diffHtml, diffModal, reloadCode } from './codeui.js';
let X;
export function initCodeReview(ctx) { X = ctx; }
const enc = encodeURIComponent;
const api = (k, p, o) => X.api(`/api/code3/${enc(k)}${p}`, o);
const fail = (e) => X.toast(e.message || String(e), { type: 'error' });
const cache = new Map(); // thread -> overview
const busy = new Set();
let editing = null; // thread whose requirements are open for editing
const STATE = {
    pass: ['ok', '✓', 'Passed'], fail: ['bad', '✗', 'Failed'], 'baseline-fail': ['warn', '!', 'Failed before this task too'],
    stale: ['warn', '↻', 'Checked an older version'], untested: ['none', '○', 'Not checked'], manual: ['none', '👤', 'Needs a person'], running: ['run', '…', 'Running'], waiting: ['run', '…', 'Waiting'], interrupted: ['warn', '↻', 'Interrupted: Nimbus restarted, run it again'],
};
const DECISION = {
    running: ['The bot is working', 'Results so far are below. You can pause it.'],
    fix: ['Changes needed', 'At least one requirement fails on these files.'],
    check: ['Not checked yet', 'Run the checks on these files before approving.'],
    approve: ['Ready for your decision', 'Every automated check passes on these files.'],
    done: ['Approved', 'You approved exactly these files and checks.'],
};
CODE_EXT.reviewBadge = (k) => {
    const o = cache.get(k);
    if (!o)
        return '';
    const c = o.standing.counts;
    return c.fail ? ` <i class="bad">${c.fail}</i>` : o.approval.state === 'valid' ? ' <i class="ok">✓</i>' : '';
};
const prevBody = CODE_EXT.body, prevMount = CODE_EXT.mount;
CODE_EXT.body = (tab, i) => (tab === 'review' ? '<div class="cr" data-cr aria-live="polite"><p class="muted">Loading…</p></div>' : prevBody?.(tab, i) || '');
CODE_EXT.mount = (el, i) => { prevMount?.(el, i); const box = el.querySelector('[data-cr]'); if (box)
    load(box, codeKey()); };
async function load(box, k) {
    if (!k)
        return;
    if (cache.has(k))
        draw(box, k, cache.get(k));
    try {
        const o = await api(k, '/task');
        cache.set(k, o);
        if (box.isConnected)
            draw(box, k, o);
    }
    catch (e) {
        if (!cache.has(k))
            box.innerHTML = `<div class="cr-err" role="alert"><p>${X.esc(e.message)}</p><button class="btn small" data-cra="reload">Try again</button></div>`;
    }
}
const money = (o) => (o.cost.runs ? `${o.cost.usd ? '$' + o.cost.usd.toFixed(2) : '$0'}${o.cost.unpriced ? ` · ${o.cost.unpriced} run${o.cost.unpriced === 1 ? '' : 's'} with unknown cost` : ''}` : 'No runs yet');
const ago = (t) => { const s = Math.max(0, Date.now() / 1000 - t); return s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 129600 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
function draw(box, k, o) {
    const st = o.standing, [head, sub] = DECISION[o.decision] || ['', ''];
    const small = window.matchMedia('(max-width: 700px)').matches;
    const big = o.files.length > 15 || o.files.reduce((s, f) => s + f.add + f.del, 0) > 600;
    const ap = o.approval;
    const working = busy.has(k);
    box.innerHTML = `
  <section class="cr-card cr-${o.decision}" aria-label="Decision">
    <div class="cr-dec"><b>${X.esc(head)}</b><span class="muted">${X.esc(sub)}</span></div>
    ${o.request ? `<p class="cr-req-text" title="What was asked">${X.esc(o.request.slice(0, 400))}${o.request.length > 400 ? '…' : ''}</p>` : ''}
    <div class="cr-facts">
      <span role="status">${st.counts.pass}/${st.reqs.length} proven${st.counts.fail ? ` · <b class="bad">${st.counts.fail} failing</b>` : ''}${st.counts['baseline-fail'] ? ` · ${st.counts['baseline-fail']} failed before` : ''}${st.counts.untested + st.counts.stale + st.counts.interrupted ? ` · ${st.counts.untested + st.counts.stale + st.counts.interrupted} unchecked` : ''}${st.manual ? ` · ${st.manual} for a person` : ''}</span>
      <span>${o.files.length} file${o.files.length === 1 ? '' : 's'} changed</span><span>${X.esc(money(o))}</span>
      <span class="mono" title="Revision: the exact files this review is about">rev ${X.esc(o.rev.slice(0, 10))}</span>
    </div>
    ${ap.state === 'valid' ? `<p class="cr-ap ok">✓ You approved this revision ${ago(ap.at)}.</p>` : ap.state === 'stale' ? `<p class="cr-ap warn">Your approval no longer applies: ${X.esc(ap.why)}</p>` : ''}
    ${small && big ? '<p class="cr-ap warn" role="note">This change is large. Check it on a bigger screen before approving.</p>' : ''}
    ${o.checking ? `<p class="cr-ap" role="status"><code class="mono">${X.esc(o.checking)}</code> is running in this folder. Approving, undoing and restoring wait until it finishes.</p>` : ''}
    <div class="cr-actions">
      <button class="btn small" data-cra="checks" ${working || !st.reqs.some((r) => r.cmd) ? 'disabled' : ''}>${working ? 'Checking…' : 'Run checks'}</button>
      ${ap.state === 'valid' ? '<button class="btn small" data-cra="revoke">Withdraw approval</button>' : `<button class="btn small primary" data-cra="approve" data-rev="${X.esc(o.rev)}" ${o.running || working ? 'disabled' : ''} title="Approve exactly these files (rev ${X.esc(o.rev.slice(0, 10))})">Approve this revision</button>`}
      <button class="btn small" data-cra="request">Request changes</button>
      ${o.running ? '<button class="btn small" data-cra="pause">Pause the bot</button>' : ''}
      <button class="btn small" data-cra="summary" title="Copy the evidence summary for a pull request">Copy PR summary</button>
    </div>
  </section>
  <section class="cr-sec" aria-label="Requirements">
    <div class="cr-sec-h"><h3>Requirements</h3><button class="btn small" data-cra="edit">${editing === k ? 'Cancel' : 'Edit'}</button></div>
    ${editing === k ? editor(st.reqs) : st.reqs.length ? `<ul class="cr-reqs">${st.reqs.map((r) => {
        const [cls, icon, label] = STATE[r.state];
        return `<li class="cr-r ${cls}"><span class="cr-st" aria-label="${label}" title="${label}">${icon}</span><div><b>${X.esc(r.text)}</b>
        <small>${r.cmd ? `<code class="mono">${X.esc(r.cmd)}</code> · ` : 'Judged by a person · '}${label}${r.check ? ` · ${ago(r.check.at)}${r.check.secs ? ` · ${r.check.secs}s` : ''}` : ''}</small></div>
        ${r.check ? `<button class="btn small" data-crc="${r.check.id}" aria-label="Evidence for ${X.esc(r.text)}">Evidence</button>` : ''}</li>`;
    }).join('')}</ul>` : '<p class="muted">No requirements yet. Add what “done” means, with a command that proves each one where you can.</p>'}
  </section>
  <section class="cr-sec" aria-label="Changed files">
    <div class="cr-sec-h"><h3>Changes</h3>${o.files.length ? `<button class="btn small" data-cra="diff">View diff</button>` : ''}</div>
    ${o.files.length ? `<ul class="cr-files">${o.files.slice(0, 40).map((f) => `<li class="mono">${X.esc(f.file)} ${f.binary ? '<small class="muted">binary</small>' : `<span class="add">+${f.add}</span> <span class="del">−${f.del}</span>`}</li>`).join('')}${o.files.length > 40 ? `<li class="muted">and ${o.files.length - 40} more</li>` : ''}</ul>` : '<p class="muted">No changes since this task started.</p>'}
  </section>
  <section class="cr-sec" aria-label="Reproductions">
    <div class="cr-sec-h"><h3>Reproductions</h3></div>
    ${o.recordings.length ? `<ul class="cr-reps">${o.recordings.map((r) => repro(r, o)).join('')}</ul>` : '<p class="muted">Record the bug in the Browser tile (● Record), add a check, and Nimbus replays it before and after the fix.</p>'}
    ${o.chrome ? '' : '<p class="hint">Replays need Chrome or Chromium on the server. Until then, follow the steps by hand.</p>'}
  </section>
  ${compareSec(o)}
  ${teamSec(o)}
  ${decisionSec(o)}
  <section class="cr-sec" aria-label="Timeline">
    <div class="cr-sec-h"><h3>Timeline</h3></div>
    ${o.timeline.length ? `<ol class="cr-tl">${o.timeline.slice(0, 30).map(tl).join('')}</ol>` : '<p class="muted">Nothing has happened yet.</p>'}
  </section>
  ${o.recoveries.length ? `<section class="cr-sec" aria-label="Recovery points"><div class="cr-sec-h"><h3>Recovery points</h3></div>
    <ul class="cr-rec">${o.recoveries.slice(0, 10).map((r) => `<li><span>${X.esc(r.reason)} · ${ago(r.at)}</span><button class="btn small" data-crr="${r.id}">Restore</button></li>`).join('')}</ul></section>` : ''}`;
}
const STEP = (s) => ({ go: () => `Open ${s.path}`, click: () => `Click ${s.text ? '“' + s.text + '”' : s.selector}`, type: () => `Type ${s.secret ? 'a secret (not stored)' : '“' + s.value.slice(0, 40) + '”'} into ${s.selector}`,
    key: () => `Press ${s.key} in ${s.selector}`, see: () => `Check ${s.selector} shows “${s.text}”`, count: () => `Check there ${s.count === 1 ? 'is 1' : 'are ' + s.count} × ${s.selector}`, wait: () => `Wait ${s.ms} ms` })[s.kind]?.() || s.kind;
function repro(r, o) {
    const l = r.last, mark = (x) => (!x ? '–' : x.ok ? '<b class="ok">passes</b>' : x.flaky ? '<b class="warn">flaky</b>' : '<b class="bad">fails</b>');
    const at = (x, i) => x?.steps?.find((s) => s.i === i);
    return `<li class="cr-rep"><div class="cr-rep-h"><b>${X.esc(r.name)}</b><small class="muted">${r.viewport.width}×${r.viewport.height}${r.viewport.mobile ? ' phone' : ''} · ${r.steps.length} steps</small></div>
    ${l ? `<p class="small">Before the change: ${mark(l.base)} · Now: ${mark(l.cand)}${l.candRev && l.candRev !== o.rev ? ' · <span class="warn">replayed on older files</span>' : ''}${l.cand?.error ? ` · <span class="bad">${X.esc(l.cand.error.slice(0, 200))}</span>` : ''}</p>` : '<p class="small muted">Not replayed yet.</p>'}
    <ol class="cr-steps">${r.steps.map((s, i) => { const b = at(l?.base, i), c = at(l?.cand, i); return `<li class="${l?.diverge === i ? 'div' : ''}">${X.esc(STEP(s))}${b && !b.ok ? `<small class="bad">before: ${X.esc(b.error || 'failed')}</small>` : ''}${c && !c.ok ? `<small class="bad">now: ${X.esc(c.error || 'failed')}</small>` : ''}${l?.diverge === i ? '<small class="warn">first difference</small>' : ''}</li>`; }).join('')}</ol>
    <div class="cr-actions"><button class="btn small" data-crp="replay" data-id="${r.id}" ${busy.has('rp' + r.id) ? 'disabled' : ''}>${busy.has('rp' + r.id) ? 'Replaying…' : 'Replay before and after'}</button><button class="btn small" data-crp="export" data-id="${r.id}">Export test</button><button class="btn small" data-crp="keep" data-id="${r.id}" title="Add it to the project as tests/nimbus/…spec.js">Keep as regression test</button><button class="btn small ghost" data-crp="del" data-id="${r.id}">Delete</button></div></li>`;
}
const okMark = (v) => (v === true ? '<b class="ok">✓</b>' : v === false ? '<b class="bad">✗</b>' : '<span class="muted">–</span>');
function compareSec(o) {
    const last = o.compares[0];
    const rows = last?.kind === 'compare' ? last.rows : null;
    const comb = o.compares.find((c) => c.kind === 'combine');
    return `<section class="cr-sec" aria-label="Compare attempts"><div class="cr-sec-h"><h3>Compare attempts</h3>
    ${o.pair ? `<span><label class="small"><input type="checkbox" data-crx-blind> Blind</label> <button class="btn small" data-crx="compare">Compare</button>${rows ? ' <button class="btn small" data-crx="combine">Combine…</button>' : ''}</span>` : ''}</div>
    ${!o.pair ? '<p class="muted">Use Try another way to start a second attempt from the same point, then compare them here with the same checks.</p>' : ''}
    ${last?.state === 'running' ? `<p class="small" role="status">Running checks on each attempt… <button class="btn small ghost" data-crx="cancel" data-id="${last.id}">Cancel</button></p>` : ''}
    ${last?.state === 'interrupted' ? `<p class="small warn" role="status">Interrupted: Nimbus restarted before this finished. Run ${last.kind === 'combine' ? 'Combine' : 'Compare'} again.</p>` : ''}
    ${rows?.length ? `<div class="cr-tbl-wrap"><table class="cr-tbl"><thead><tr><th>Attempt</th><th>Checks</th><th>Files</th><th>Lines</th><th>Cost</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${X.esc(r.name)}</td><td>${r.passed}/${r.total} ${r.checks.map((c) => okMark(c.cancelled ? null : c.ok)).join('')}</td><td>${r.files.length}</td><td>+${r.added} −${r.removed}</td><td>${r.cost == null ? '<span class="muted">unknown</span>' : '$' + r.cost.toFixed(2)}</td></tr>`).join('')}</tbody></table></div>
      ${last.blind ? `<button class="btn small ghost" data-crx="reveal" data-id="${last.id}">Reveal names</button>` : ''}${last.state === 'cancelled' ? '<p class="small warn">Cancelled. Results so far are kept.</p>' : ''}` : ''}
    ${comb && comb.state !== 'interrupted' ? `<p class="small">Combined result: <b class="${comb.state === 'passed' ? 'ok' : 'bad'}">${X.esc(comb.state)}</b>${comb.conflicts?.length ? ` · conflicts in ${X.esc(comb.conflicts.join(', '))}` : ''} · ${comb.provenance?.length || 0} pieces, checks run on the combination itself
      ${comb.commit ? ` <button class="btn small" data-crx="use" data-id="${comb.id}">Use this result</button>` : ''}</p>` : ''}
  </section>`;
}
function teamSec(o) {
    const t = o.team;
    return `<section class="cr-sec" aria-label="Team"><div class="cr-sec-h"><h3>Team</h3><span><button class="btn small" data-crx="team">${t ? 'Edit' : 'Set limits'}</button> <button class="btn small" data-crx="collide">Check collisions</button> <button class="btn small" data-crx="handoff">Handoff brief</button></span></div>
    ${t ? `<p class="small">${t.mission ? `Mission #${t.mission} · ` : ''}${t.paths.length ? `Allowed: ${X.esc(t.paths.join(', '))}` : 'Any file'}${t.budget != null ? ` · budget $${t.budget}` : ''}${t.localOnly ? ' · <b>local only</b>' : ''}${t.depends.length ? ` · after ${X.esc(t.depends.join(', '))}` : ''}</p>` : '<p class="muted">Link this task to a mission, limit which files it may change, and check it against the other open tasks before merging.</p>'}
    <div data-cr-collide></div></section>`;
}
function decisionSec(o) {
    const sugg = o.rules.filter((r) => r.state === 'suggested');
    return `<section class="cr-sec" aria-label="Decisions"><div class="cr-sec-h"><h3>Decisions</h3><span><button class="btn small" data-crx="decide">Record a decision</button> <button class="btn small" data-crx="editions">Editions</button></span></div>
    ${o.decisions.length || o.related.length ? `<ul class="cr-dlist">${[...o.decisions, ...o.related].map((d) => `<li><b>${X.esc(d.text)}</b>${d.why ? ` <span class="muted">— ${X.esc(d.why)}</span>` : ''}<small class="muted"> ${d.files.length ? X.esc(d.files.join(', ')) + ' · ' : ''}${d.checks.length ? d.checks.length + ' passing checks · ' : ''}${d.task !== o.task.id ? 'earlier task · ' : ''}${ago(d.at)}</small></li>`).join('')}</ul>` : '<p class="muted">Write down why something is the way it is. It shows up again whenever someone changes the same files.</p>'}
    ${sugg.map((r) => `<div class="cr-rule"><span>Suggested rule (you asked for this more than once): “${X.esc(r.text)}”</span><button class="btn small" data-crx="rule" data-id="${r.id}" data-state="confirmed">Make it a rule</button><button class="btn small ghost" data-crx="rule" data-id="${r.id}" data-state="dismissed">Dismiss</button></div>`).join('')}
  </section>`;
}
function tl(e) {
    const d = e.detail || {};
    const text = {
        turn: () => `Bot turn ${d.status === 'done' ? 'finished' : d.status}${d.changed ? ' with changes' : ''}${d.undone ? ' (undone)' : ''}${d.cost ? ` · $${Number(d.cost).toFixed(2)}` : ''}`,
        'checks-started': () => `Checks started on rev ${String(d.rev || '').slice(0, 8)}`,
        'checks-finished': () => `Checks: ${d.passed} passed, ${d.failed} failed${d.moved ? ' (files changed during the run, so these prove nothing)' : ''}`,
        approved: () => `Approved rev ${String(d.rev || '').slice(0, 8)}`, 'approval-revoked': () => 'Approval withdrawn',
        requirements: () => `Requirements set (${d.count})`, undo: () => `Undid a turn (${d.files} file${d.files === 1 ? '' : 's'})`,
        restored: () => 'Restored a recovery point', recorded: () => `Recorded a reproduction (${d.steps} steps)`, replayed: () => `Replayed: before ${d.before === null ? '–' : d.before ? 'passed' : 'failed'}, now ${d.after ? 'passes' : 'fails'}`, 'saved-test': () => `Kept as a regression test (${d.file})`, 'compare-started': () => `Compare started${d.blind ? ' (blind)' : ''}`, combined: () => `Combined attempts: ${d.state}`, 'combined-used': () => 'Used the combined result', 'team-linked': () => `Team limits set${d.mission ? ` (mission #${d.mission})` : ''}`, decided: () => 'Recorded a decision', 'edition-built': () => `Edition ${d.name}: ${d.ok ? 'built' : 'not built'}`, 'edition-pushed': () => `Edition ${d.name}: ${d.ok ? 'pushed' : 'push failed'}`, 'changes-requested': () => 'Changes requested', created: () => 'Task started',
    }[e.kind];
    return `<li><span>${X.esc(text ? text() : e.kind)}</span><small class="muted">${ago(e.at)}</small></li>`;
}
function editor(reqs) {
    const rows = (reqs.length ? [...reqs].sort((a, b) => a.pos - b.pos) : [{ text: '', cmd: '' }]).map(row).join('');
    return `<div class="cr-edit"><p class="hint">Write each requirement as something you can check. Give it a command (exit 0 = pass) to prove it automatically, or leave the command blank for you to judge.</p>
    <div class="cr-rows">${rows}</div><div class="cr-actions"><button class="btn small" data-cra="add">Add requirement</button><button class="btn small primary" data-cra="save">Save</button></div></div>`;
}
const row = (r) => `<div class="cr-row"><input class="cr-t" aria-label="Requirement" placeholder="e.g. Tapping Save twice makes one record" value="${X.esc(r.text)}"><input class="cr-c mono" aria-label="Check command" placeholder="Command (optional), e.g. npm test" value="${X.esc(r.cmd)}"><button class="icon-btn" data-cra="del" aria-label="Remove requirement">${X.ICON.close}</button></div>`;
async function act(t, k) {
    const a = t.dataset.cra, box = closestHtml(t, '[data-cr]');
    const redraw = async () => { cache.delete(k); if (box)
        await load(box, k); reloadCode(); };
    if (a === 'reload')
        return redraw();
    if (a === 'edit') {
        editing = editing === k ? null : k;
        return box && draw(box, k, cache.get(k));
    }
    if (a === 'add')
        return box.querySelector('.cr-rows').insertAdjacentHTML('beforeend', row({ text: '', cmd: '' }));
    if (a === 'del')
        return closestHtml(t, '.cr-row')?.remove();
    if (a === 'save') {
        const reqs = [...box.querySelectorAll('.cr-row')].map((r) => ({ text: r.querySelector('.cr-t').value, cmd: r.querySelector('.cr-c').value }));
        await api(k, '/task', { method: 'PUT', body: { reqs } });
        editing = null;
        X.toast('Requirements saved');
        return redraw();
    }
    if (a === 'checks') {
        busy.add(k);
        if (box)
            draw(box, k, cache.get(k));
        try {
            const r = await api(k, '/checks', { method: 'POST', body: {} });
            X.toast(r.moved ? 'The files changed during the checks. Run them again.' : `${r.results.filter((x) => x.ok).length} of ${r.results.length} checks passed`);
        }
        finally {
            busy.delete(k);
            await redraw();
        }
        return;
    }
    if (a === 'approve') {
        if (!confirm(`Approve exactly these files (rev ${t.dataset.rev.slice(0, 10)})? Any later edit, or a change to the requirements, voids it.`))
            return;
        await api(k, '/approve', { method: 'POST', body: { rev: t.dataset.rev } });
        X.toast('Approved this revision');
        return redraw();
    }
    if (a === 'revoke') {
        await api(k, '/revoke', { method: 'POST', body: {} });
        return redraw();
    }
    if (a === 'pause') {
        await api(k, '/pause', { method: 'POST', body: {} });
        X.toast('Paused');
        return redraw();
    }
    if (a === 'request') {
        const note = prompt('What should change? The failing and unchecked requirements are sent along with their evidence.', '');
        if (note === null)
            return;
        await api(k, '/request-changes', { method: 'POST', body: { note } });
        X.toast('Sent to the bot', { type: 'success' });
        return redraw();
    }
    if (a === 'summary') {
        const { markdown } = await api(k, '/summary');
        try {
            await navigator.clipboard.writeText(markdown);
            X.toast('Evidence summary copied');
        }
        catch {
            X.modal(`<div class="modal-head"><h2>Evidence summary</h2><button class="icon-btn" data-close aria-label="Close">${X.ICON.close}</button></div><textarea class="cr-md mono" readonly>${X.esc(markdown)}</textarea>`, { wide: true });
        }
        return;
    }
    if (a === 'diff') {
        const o = cache.get(k);
        return diffModal('Changes in this task', `/api/code/${enc(k)}/diff?what=${o?.branch ? 'branch' : 'working'}`);
    }
}
async function evidence(k, id) {
    const el = X.modal(`<div class="modal-head"><h2>Evidence</h2><button class="icon-btn" data-close aria-label="Close">${X.ICON.close}</button></div><div class="cr-ev"><p class="muted">Loading…</p></div>`, { wide: true });
    el.addEventListener('click', (e) => { if (closestHtml(e.target, '[data-close]'))
        X.closeModal(); });
    try {
        const c = await api(k, `/check/${id}`);
        el.querySelector('.cr-ev').innerHTML = `<p><code class="mono">${X.esc(c.cmd)}</code> · ${c.ok ? '<b class="ok">passed</b>' : c.state === 'failed' ? `<b class="bad">failed (exit ${c.code})</b>` : `<b class="warn">${X.esc(c.state)}</b>`} · rev <span class="mono">${X.esc(c.rev.slice(0, 10))}</span>${c.moved ? ' · <b class="warn">the files changed while it ran</b>' : ''}</p>
      ${c.baseline ? `<p class="muted">On the starting revision it ${c.baseline.ok ? 'passed, so this failure is new' : 'failed too, so it predates this task'}.</p>` : ''}
      <pre class="cp-out">${X.esc(c.out || '(no output)')}</pre>${c.baseline && !c.baseline.ok ? `<details><summary>Output on the starting revision</summary><pre class="cp-out">${X.esc(c.baseline.out)}</pre></details>` : ''}`;
    }
    catch (e) {
        el.querySelector('.cr-ev').innerHTML = `<p class="muted">${X.esc(e.message)}</p>`;
    }
}
// Undo with a preview. Replaces the old one-click undo on the "changed N files" cards.
async function undoPreview(k, run) {
    const el = X.modal(`<div class="modal-head"><h2>Undo this turn?</h2><button class="icon-btn" data-close aria-label="Close">${X.ICON.close}</button></div><div class="cr-undo"><p class="muted">Working out what would change…</p></div>`, { wide: true, cls: 'diff-modal' });
    let plan = null;
    el.addEventListener('click', async (e) => {
        if (closestHtml(e.target, '[data-close]'))
            return X.closeModal();
        if (closestHtml(e.target, '[data-undo-go]') && plan) {
            try {
                const r = await api(k, `/undo/${run}`, { method: 'POST', body: { base: plan.base } });
                X.closeModal();
                X.toast(`Turn undone (${r.files} file${r.files === 1 ? '' : 's'}). A recovery point was saved.`);
                cache.delete(k);
                reloadCode();
            }
            catch (err) {
                fail(err);
                if (/changed since/.test(err.message)) {
                    X.closeModal();
                    undoPreview(k, run);
                }
            }
        }
    });
    try {
        plan = await api(k, `/undo/${run}`);
        const body = el.querySelector('.cr-undo');
        if (plan.conflicts.length)
            body.innerHTML = `<p class="cr-ap warn" role="alert">This undo overlaps edits made after that turn, so it can’t be applied cleanly. Nothing has changed.</p>
      ${plan.conflicts.map((c) => `<h4 class="mono">${X.esc(c.file)}</h4><pre class="cp-out">${X.esc(c.preview)}</pre>`).join('')}
      <p class="hint">Ask the bot to undo it by hand, or undo the later turns first.</p>`;
        else if (plan.empty)
            body.innerHTML = '<p class="muted">That turn’s changes are already gone. Nothing to undo.</p>';
        else
            body.innerHTML = `<p>${plan.files.length} file${plan.files.length === 1 ? '' : 's'} will change. Edits made after that turn are kept, staged changes stay staged, and a recovery point is saved first.</p>
      ${plan.checking ? `<p class="cr-ap" role="status"><code class="mono">${X.esc(plan.checking)}</code> is running in this folder, so the undo waits until it finishes.</p>` : ''}
      <div class="dv-body">${diffHtml(plan.diff)}</div><div class="modal-foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-undo-go>Undo these changes</button></div>`;
    }
    catch (err) {
        el.querySelector('.cr-undo').innerHTML = `<p class="muted">${X.esc(err.message)}</p>`;
    }
}
document.addEventListener('click', async (e) => {
    const u = closestHtml(e.target, '[data-cc-undo]');
    if (u) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const k = X.threadKey?.();
        if (k)
            undoPreview(k, u.dataset.ccUndo);
        return;
    }
    const t = closestHtml(e.target, '[data-cra], [data-crc], [data-crr], [data-crp], [data-rec], [data-crx]');
    if (!t)
        return;
    const k = codeKey();
    if (!k)
        return;
    try {
        if (t.dataset.rec)
            return recAction(t, k);
        if (t.dataset.crp)
            return reproAction(t, k);
        if (t.dataset.crx)
            return teamAction(t, k);
        if (t.dataset.crc)
            return evidence(k, t.dataset.crc);
        if (t.dataset.crr) {
            if (!confirm('Put the files back to this recovery point? The current files are saved as a new recovery point first.'))
                return;
            await api(k, `/recoveries/${t.dataset.crr}`, { method: 'POST', body: {} });
            X.toast('Recovery point restored');
            cache.delete(k);
            return reloadCode();
        }
        await act(t, k);
    }
    catch (err) {
        fail(err);
    }
}, true);
async function reproAction(t, k) {
    const id = t.dataset.id, a = t.dataset.crp, box = closestHtml(t, '[data-cr]');
    const redraw = async () => { cache.delete(k); if (box)
        await load(box, k); };
    if (a === 'replay') {
        busy.add('rp' + id);
        if (box)
            draw(box, k, cache.get(k));
        try {
            const r = await api(k, `/recordings/${id}/replay`, { method: 'POST', body: {} });
            X.toast(r.cand.ok ? (r.base && !r.base.ok ? 'Fixed: it failed before and passes now' : 'Passes now') : 'Still fails on the current files', { type: r.cand.ok ? 'success' : 'error' });
        }
        finally {
            busy.delete('rp' + id);
            await redraw();
        }
        return;
    }
    if (a === 'export') {
        const { file, text } = await api(k, `/recordings/${id}/export`);
        const url = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
        const link = Object.assign(document.createElement('a'), { href: url, download: file });
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        return;
    }
    if (a === 'keep') {
        const r = await api(k, `/recordings/${id}/save-test`, { method: 'POST', body: {} });
        X.toast(`Added ${r.file}`);
        return redraw();
    }
    if (a === 'del') {
        if (!confirm('Delete this reproduction and its replay results?'))
            return;
        await api(k, `/recordings/${id}`, { method: 'DELETE' });
        return redraw();
    }
}
// ---------- recording in the preview ----------
// A bar above the app preview: Record, then add checks by clicking elements, then Stop and save.
const REC = { on: false, key: null, steps: [], errors: [], frame: null };
function recBar(root) {
    const f = root.querySelector('.cp-frame');
    if (!f)
        return;
    let bar = root.querySelector('.rec-bar');
    if (!bar) {
        bar = document.createElement('div');
        bar.className = 'rec-bar';
        bar.setAttribute('role', 'toolbar');
        bar.setAttribute('aria-label', 'Record a reproduction');
        f.before(bar);
    }
    if (REC.on && REC.key !== codeKey())
        stopRec(false);
    bar.innerHTML = REC.on
        ? `<span class="rec-dot" aria-hidden="true">●</span><span role="status">Recording · ${REC.steps.length} step${REC.steps.length === 1 ? '' : 's'}</span><button class="btn small" data-rec="see">Check text</button><button class="btn small" data-rec="count">Check count</button><button class="btn small primary" data-rec="save" ${REC.steps.some((s) => s.kind === 'see' || s.kind === 'count') ? '' : 'disabled title="Add a check first"'}>Stop and save</button><button class="btn small ghost" data-rec="cancel">Cancel</button>`
        : `<button class="btn small" data-rec="start" title="Record what you do in the preview, so it can be replayed before and after a fix">● Record</button><small class="muted">Passwords you type are never stored.</small>`;
}
const prevMount2 = CODE_EXT.mount;
CODE_EXT.mount = (el, i) => { prevMount2?.(el, i); recBar(el); };
const post = (msg) => (REC.frame || document.querySelector('.cp-frame'))?.contentWindow?.postMessage(msg, '*');
function stopRec(keep) { post({ nimbusRecord: 'stop' }); REC.on = false; if (!keep) {
    REC.steps = [];
    REC.errors = [];
} const root = document.querySelector('#codepane'); if (root)
    recBar(root); }
async function recAction(t, k) {
    const a = t.dataset.rec;
    if (a === 'start') {
        REC.on = true;
        REC.key = k;
        REC.steps = [];
        REC.errors = [];
        REC.frame = closestHtml(t, '.cp-body, .ws-tile, #codepane')?.querySelector('.cp-frame') || null;
        post({ nimbusRecord: 'start' });
        X.toast('Recording. Use the app, then add a check.');
    }
    else if (a === 'see' || a === 'count') {
        post({ nimbusRecord: a });
        X.toast(a === 'see' ? 'Click the element whose text should show' : 'Click one of the items to count');
    }
    else if (a === 'cancel')
        return stopRec(false);
    else if (a === 'save') {
        const name = prompt('Name this reproduction', 'Reproduce the bug');
        if (name === null)
            return;
        const f = REC.frame || document.querySelector('.cp-frame'), w = f?.clientWidth || 1280, h = f?.clientHeight || 800;
        try {
            await api(k, '/recordings', { method: 'POST', body: { name, viewport: { width: w, height: h, mobile: w < 600 }, steps: REC.steps, errors: REC.errors } });
            X.toast('Reproduction saved. Replay it from Review.');
            stopRec(false);
            cache.delete(k);
            reloadCode();
        }
        catch (err) {
            fail(err);
        }
        return;
    }
    const root = document.querySelector('#codepane');
    if (root)
        recBar(root);
}
addEventListener('message', (e) => {
    const d = e.data;
    if (!d?.nimbusProbe || !REC.on)
        return;
    const f = REC.frame || document.querySelector('.cp-frame');
    if (!f || f.contentWindow !== e.source)
        return;
    if (d.kind === 'rec' && d.step)
        REC.steps.push(d.step);
    else if (d.kind === 'load') {
        REC.steps.push({ kind: 'go', path: d.page || '/' });
        post({ nimbusRecord: 'start', resume: true });
    }
    else if (d.level === 'error' && REC.errors.length < 20)
        REC.errors.push(String(d.text || '').slice(0, 500));
    const root = document.querySelector('#codepane');
    if (root)
        recBar(root);
});
// ---------- compare, team, decisions, editions ----------
const field = (el, sel) => el.querySelector(sel)?.value ?? '';
async function teamAction(t, k) {
    const a = t.dataset.crx, box = closestHtml(t, '[data-cr]'), id = t.dataset.id;
    const redraw = async () => { cache.delete(k); if (box)
        await load(box, k); };
    if (a === 'compare') {
        const blind = !!box?.querySelector('[data-crx-blind]')?.checked;
        await api(k, '/compare', { method: 'POST', body: { blind } });
        X.toast('Comparing: each attempt runs the same checks in its own copy');
        return redraw();
    }
    if (a === 'cancel') {
        await api(k, `/compare/${id}/cancel`, { method: 'POST', body: {} });
        return redraw();
    }
    if (a === 'reveal') {
        const r = await api(k, `/compare/${id}?reveal=1`);
        X.toast(r.rows.map((x) => `${x.label} = ${x.name}`).join(' · '));
        return;
    }
    if (a === 'use') {
        if (!confirm('Replace this task\'s files with the combined result? A recovery point is saved first.'))
            return;
        await api(k, `/combine/${id}/use`, { method: 'POST', body: {} });
        X.toast('Combined result is now in this task. Run checks again to approve it.');
        return redraw();
    }
    if (a === 'rule') {
        await api(k, `/rules/${id}`, { method: 'POST', body: { state: t.dataset.state } });
        return redraw();
    }
    if (a === 'combine') {
        const { candidates } = await api(k, '/hunks');
        const el = X.modal(`<div class="modal-head"><h2>Combine attempts</h2><button class="icon-btn" data-close aria-label="Close">${X.ICON.close}</button></div>
      <p class="muted">Pick the pieces to keep. They are applied to a fresh copy of the starting point and every check runs again on the result.</p>
      ${candidates.map((c) => `<h3>${X.esc(c.name)}</h3>${c.hunks.map((h) => `<label class="cr-hunk"><input type="checkbox" value="${h.id}"> <code>${X.esc(h.file)}</code>${diffHtml(h.text)}</label>`).join('') || '<p class="muted">No changes.</p>'}`).join('')}
      <div class="row"><button class="btn primary" data-go>Combine and check</button></div>`);
        el.querySelector('[data-go]').addEventListener('click', async (ev) => {
            const b = ev.currentTarget;
            b.disabled = true;
            b.textContent = 'Combining…';
            const hunks = [...el.querySelectorAll('input[type=checkbox]:checked')].map((x) => x.value);
            try {
                const r = await api(k, '/combine', { method: 'POST', body: { hunks } });
                X.closeModal();
                X.toast(`Combined: ${r.state}`);
                await redraw();
            }
            catch (err) {
                b.disabled = false;
                b.textContent = 'Combine and check';
                fail(err);
            }
        });
        return;
    }
    if (a === 'team') {
        const o = cache.get(k), tm = o?.team || {};
        const el = X.modal(`<div class="modal-head"><h2>Team limits</h2><button class="icon-btn" data-close aria-label="Close">${X.ICON.close}</button></div>
      <label>Mission number<input data-f="mission" inputmode="numeric" value="${tm.mission ?? ''}"></label>
      <label>Files it may change (one pattern per line, e.g. src/api/)<textarea data-f="paths" rows="3">${X.esc((tm.paths || []).join('\n'))}</textarea></label>
      <label>Runs after (task names)<input data-f="depends" value="${X.esc((tm.depends || []).join(', '))}"></label>
      <label>Checks for trial merges<input data-f="cmds" value="${X.esc((tm.cmds || []).join(', '))}"></label>
      <label>Budget in dollars<input data-f="budget" inputmode="decimal" value="${tm.budget ?? ''}"></label>
      <label class="row"><input type="checkbox" data-f="local" ${tm.localOnly ? 'checked' : ''}> Local only: nothing about this task goes to a cloud model</label>
      <div class="row"><button class="btn primary" data-go>Save</button></div>`);
        el.querySelector('[data-go]').addEventListener('click', async () => {
            try {
                await api(k, '/team', { method: 'PUT', body: { mission: field(el, '[data-f=mission]'), paths: field(el, '[data-f=paths]'), depends: field(el, '[data-f=depends]'), cmds: field(el, '[data-f=cmds]'), budget: field(el, '[data-f=budget]'), localOnly: el.querySelector('[data-f=local]').checked } });
                X.closeModal();
                await redraw();
            }
            catch (err) {
                fail(err);
            }
        });
        return;
    }
    if (a === 'collide') {
        const out = box?.querySelector('[data-cr-collide]');
        if (!out)
            return;
        out.innerHTML = '<p class="small" role="status">Checking against the other open tasks…</p>';
        const r = await api(k, '/collisions');
        out.innerHTML = `${r.outside.length ? `<p class="small bad">Outside the allowed files: ${X.esc(r.outside.join(', '))}</p>` : ''}${r.pairs.length ? `<ul class="cr-dlist">${r.pairs.map((p) => `<li><b class="${p.risk === 'high' ? 'bad' : p.risk === 'medium' ? 'warn' : 'ok'}">${p.risk} risk</b> with ${X.esc(p.a === (cache.get(k)?.task.title) ? p.b : p.a)}<small class="muted"> ${p.mergesCleanly ? 'merges cleanly' : 'merge conflicts in ' + X.esc(p.conflicts.join(', '))}${p.files.length ? ' · same files: ' + X.esc(p.files.join(', ')) : ''}${p.symbols.length ? ' · shared names: ' + X.esc(p.symbols.slice(0, 8).join(', ')) : ''}${p.schema ? ' · both change the database schema' : ''}${p.checks.length ? ' · checks on the merge: ' + p.checks.map((c) => okMark(c.ok)).join('') : ''}</small></li>`).join('')}</ul>` : '<p class="small muted">No other open tasks in this project.</p>'}`;
        return;
    }
    if (a === 'handoff') {
        const show = async (provider) => {
            const r = await api(k, `/handoff?provider=${encodeURIComponent(provider)}`);
            const el = X.modal(`<div class="modal-head"><h2>Handoff brief</h2><button class="icon-btn" data-close aria-label="Close">${X.ICON.close}</button></div>
        <label>For<select data-f="to"><option value="claude">a cloud model</option><option value="local" ${provider === 'local' ? 'selected' : ''}>a local model</option></select></label>
        <p class="${r.blocked ? 'bad' : 'muted'}">${X.esc(r.note)}</p>${r.leaves.length ? `<p class="small">What leaves this machine: ${X.esc(r.leaves.join(', '))}.</p>` : ''}
        <pre class="cp-out">${X.esc(r.text)}</pre><div class="row"><button class="btn" data-copy ${r.blocked ? 'disabled' : ''}>Copy</button></div>`);
            el.querySelector('[data-f=to]').addEventListener('change', (ev) => { X.closeModal(); show(ev.target.value); });
            el.querySelector('[data-copy]').addEventListener('click', () => { navigator.clipboard?.writeText(r.text); X.toast('Copied'); });
        };
        return show(cache.get(k)?.team?.localOnly ? 'local' : 'claude');
    }
    if (a === 'decide') {
        const files = (cache.get(k)?.files || []).map((f) => f.file).join('\n');
        const el = X.modal(`<div class="modal-head"><h2>Record a decision</h2><button class="icon-btn" data-close aria-label="Close">${X.ICON.close}</button></div>
      <label>Decision<input data-f="text" placeholder="Keep dates in UTC"></label><label>Why<textarea data-f="why" rows="2"></textarea></label>
      <label>Files or folders it applies to<textarea data-f="files" rows="3">${X.esc(files)}</textarea></label>
      <p class="hint">Saved with the current revision and the checks passing on it.</p><div class="row"><button class="btn primary" data-go>Save</button></div>`);
        el.querySelector('[data-go]').addEventListener('click', async () => { try {
            await api(k, '/decisions', { method: 'POST', body: { text: field(el, '[data-f=text]'), why: field(el, '[data-f=why]'), files: field(el, '[data-f=files]') } });
            X.closeModal();
            await redraw();
        }
        catch (err) {
            fail(err);
        } });
        return;
    }
    if (a === 'editions') {
        const list = await api(k, '/editions');
        const el = X.modal(`<div class="modal-head"><h2>Editions</h2><button class="icon-btn" data-close aria-label="Close">${X.ICON.close}</button></div>
      <p class="muted">An edition is a copy of this project for somewhere else (a public repository, a customer build): chosen files, replacements, required checks. It is built as one new commit on the destination's own history, so nothing private comes along, and it refuses to build if a private file or marker would go out.</p>
      ${list.map((e) => `<div class="cr-rep"><b>${X.esc(e.name)}</b> <small class="muted">${X.esc(e.dest)} · ${X.esc(e.branch)}${e.last ? ' · last built ' + ago(e.last.at / 1000) : ''}</small>
        <div class="cr-actions"><button class="btn small" data-ed="build" data-n="${X.esc(e.name)}">Build</button>${e.remote ? `<button class="btn small" data-ed="push" data-n="${X.esc(e.name)}">Push…</button>` : ''}</div><div data-ed-out="${X.esc(e.name)}"></div></div>`).join('')}
      <details><summary>Add or change an edition</summary>
        <label>Name<input data-f="name"></label><label>Destination checkout (full path)<input data-f="dest"></label><label>Branch<input data-f="branch" value="main"></label><label>Remote (optional)<input data-f="remote"></label>
        <label>Include (one pattern per line)<textarea data-f="include" rows="2">**</textarea></label><label>Exclude<textarea data-f="exclude" rows="2"></textarea></label>
        <label>Replacements (from => to, one per line)<textarea data-f="repl" rows="2"></textarea></label><label>Private markers (text that must never go out)<textarea data-f="markers" rows="2"></textarea></label>
        <label>Required checks (one per line)<textarea data-f="checks" rows="2"></textarea></label><div class="row"><button class="btn primary" data-ed="save">Save edition</button></div></details>`);
        const lines = (sel) => field(el, sel).split('\n').map((x) => x.trim()).filter(Boolean);
        el.addEventListener('click', async (ev) => {
            const b = closestHtml(ev.target, '[data-ed]');
            if (!b)
                return;
            const out = el.querySelector(`[data-ed-out="${CSS.escape(b.dataset.n || '')}"]`);
            try {
                if (b.dataset.ed === 'save') {
                    await api(k, '/editions', { method: 'PUT', body: { name: field(el, '[data-f=name]'), dest: field(el, '[data-f=dest]'), branch: field(el, '[data-f=branch]'), remote: field(el, '[data-f=remote]'), include: lines('[data-f=include]'), exclude: lines('[data-f=exclude]'), replacements: lines('[data-f=repl]').map((l) => { const [from, ...to] = l.split('=>'); return { from: from.trim(), to: to.join('=>').trim() }; }), privateMarkers: lines('[data-f=markers]'), checks: lines('[data-f=checks]') } });
                    X.closeModal();
                    X.toast('Edition saved');
                    return;
                }
                if (b.dataset.ed === 'build') {
                    b.setAttribute('disabled', '');
                    const r = await api(k, `/editions/${encodeURIComponent(b.dataset.n)}/build`, { method: 'POST', body: {} });
                    b.removeAttribute('disabled');
                    if (out)
                        out.innerHTML = r.ok ? `<p class="small ok">${r.unchanged ? 'Already up to date' : 'Built commit ' + X.esc(r.commit.slice(0, 10))} · ${r.files} files. Nothing was pushed.</p>` : r.blocked ? `<p class="small bad">Blocked, private content would go out:</p><ul class="small">${r.blocked.map((x) => `<li>${X.esc(x)}</li>`).join('')}</ul>` : `<p class="small bad">Checks failed: ${X.esc(r.failed.map((f) => f.cmd).join(', '))}</p>`;
                    return;
                }
                if (b.dataset.ed === 'push') {
                    if (!confirm(`Push edition “${b.dataset.n}” to its remote? This sends its files off this machine.`))
                        return;
                    const r = await api(k, `/editions/${encodeURIComponent(b.dataset.n)}/push`, { method: 'POST', body: { confirm: true } });
                    if (out)
                        out.innerHTML = `<p class="small ${r.ok ? 'ok' : 'bad'}">${r.ok ? (r.already ? 'Remote already had it' : 'Pushed') : X.esc(r.error)}</p>`;
                }
            }
            catch (err) {
                b.removeAttribute('disabled');
                fail(err);
            }
        });
    }
}
