// Generated from src/public/journal.ts by npm run build. Edit the TypeScript source.
// Change journal and plan first, on the Bot screens: Undo puts back a file a bot changed, and Plan first runs an approved plan.
// Model routing (Settings): send lighter work to a cheaper model. All local; nothing here asks a bot.
let X;
export function initJournal(ctx) { X = ctx; }
const $ = (s, r = document) => r.querySelector(s);
const ago = (t) => { if (!t)
    return 'never'; const s = Math.max(0, Date.now() / 1000 - t); return s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 129600 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
const fail = (e) => X.toast(e.message || String(e), { type: 'error' });
function page(title, intro, wide = true) {
    const el = X.modal(`<div class="modal-head"><h2>${title}</h2><button class="icon-btn" data-close aria-label="Close">${X.ICON.close}</button></div>
    <div class="ex-body"><p class="muted ex-intro">${intro}</p><div class="ex-main"><p class="muted">Loading…</p></div></div>`, { wide, cls: 'ex-modal' });
    el.addEventListener('click', (e) => { if (e.target.closest('[data-close]'))
        X.closeModal(); });
    return el;
}
const top = (el) => requestAnimationFrame(() => { if (el.contains(document.activeElement))
    document.activeElement.blur(); (el.closest('.set-body') || el).scrollTop = 0; });
export async function journalPage() {
    const el = page('Change journal', 'Before a bot edits or writes a file on the Nimbus server, Nimbus keeps a copy. Undo puts the copy back (or removes a file the bot created). Changes bots make over ssh or with shell commands on other machines aren’t captured. Kept 30 days.');
    let d;
    try {
        d = await X.api('/api/extras/journal');
    }
    catch (e) {
        return fail(e);
    }
    const name = (id) => X.esc(X.bot(id)?.name || 'Bot');
    el.querySelector('.ex-main').innerHTML = `<div class="ex-list">${d.items.map((j) => `<div class="ex-row ${j.restored_at ? 'off' : ''}">
      <span class="ex-grow"><b class="mono jr-path">${X.esc(j.path)}</b><small>${name(j.bot_id)} · ${X.esc(j.tool)} · ${ago(j.at)} · ${j.existed ? 'changed' : 'created'}${j.restored_at ? ' · undone ' + ago(j.restored_at) : ''}</small>
      <pre class="jr-diff" id="jr-${j.id}" hidden></pre></span>
      <button class="btn small" data-jr-diff="${j.id}">Diff</button>${j.restored_at ? '' : `<button class="btn small" data-jr-undo="${j.id}" ${j.existed && !j.snap ? 'disabled title="Too big to keep a copy"' : ''}>Undo</button>`}</div>`).join('') || '<p class="muted">No changes yet. They appear here as bots edit files.</p>'}</div>`;
    top(el);
    el.addEventListener('click', async (e) => {
        const df = e.target.closest('[data-jr-diff]'), un = e.target.closest('[data-jr-undo]');
        if (df) {
            const box = el.querySelector('#jr-' + df.dataset.jrDiff);
            if (!box.hidden) {
                box.hidden = true;
                return;
            }
            const r = await X.api(`/api/extras/journal/${df.dataset.jrDiff}/diff`).catch(fail);
            if (!r)
                return;
            box.innerHTML = r.diff ? r.diff.split('\n').map((l) => `<span class="${l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : l.startsWith('@@') ? 'hunk' : ''}">${X.esc(l)}</span>`).join('\n') : 'No difference: the file is the same as before.';
            box.hidden = false;
        }
        if (un) {
            if (!confirm('Undo this change? The file goes back to how it was before the bot touched it (later edits to it are lost).'))
                return;
            try {
                await X.api(`/api/extras/journal/${un.dataset.jrUndo}/undo`, { method: 'POST' });
                X.toast('Undone', { type: 'success' });
                journalPage();
            }
            catch (err) {
                fail(err);
            }
        }
    });
}
export async function routingPage() {
    const el = page('Model routing', 'Send work that doesn’t need the strongest model to a lighter one, so your plan lasts longer. A bot’s own model setting is used when routing doesn’t apply.', false);
    let d;
    try {
        d = await X.api('/api/extras/routing');
    }
    catch (e) {
        return fail(e);
    }
    const opts = (v) => [['', 'Off (bot’s own model)'], ['haiku', 'Haiku (fastest, lightest)'], ['sonnet', 'Sonnet (balanced)'], ['opus', 'Opus']].map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${l}</option>`).join('');
    el.querySelector('.ex-main').innerHTML = `<form class="ex-form" id="rt-form">
    <label>Routines, watchdog wake-ups, hand-offs and requests between bots<select name="auto">${opts(d.auto)}</select></label>
    <label>Short, simple questions from you (one line, no code, not “fix / install / build…”)<select name="short">${opts(d.short)}</select></label>
    <p class="muted small">Recommended: Sonnet for both. Anything longer or technical still uses the bot’s own model. The model used shows on each task’s steps.</p>
    <div class="ex-btns"><button class="btn primary">Save</button></div></form>`;
    el.querySelector('#rt-form').addEventListener('submit', async (e) => { e.preventDefault(); try {
        await X.api('/api/extras/routing', { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) });
        X.toast('Saved', { type: 'success' });
    }
    catch (err) {
        fail(err);
    } });
}
export const PLAN_TAG = '[Plan first] ';
export function planButton(m) {
    return /\n?PLAN_READY\s*$/.test(m.body || '') ? `<div class="plan-ok"><button class="btn primary small" data-plan-ok="${m.id}">✓ Approve plan and run it</button><span class="muted small">Its commands won’t ask again in this chat for an hour</span></div>` : '';
}
export async function approvePlan(id, thread) {
    try {
        const r = await X.api('/api/extras/plan-approve', { method: 'POST', body: { msgId: id, thread } });
        X.toast(`Plan approved${r.commands ? ` · ${r.commands} command${r.commands === 1 ? '' : 's'} pre-approved` : ''}`, { type: 'success' });
    }
    catch (e) {
        fail(e);
    }
}
