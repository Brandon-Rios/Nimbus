// Generated from src/public/dashboard.ts by npm run build. Edit the TypeScript source.
import { missionViews } from './missions.js';
export function dashboard({ flashMessage, key, refreshState, initialMessage = undefined, S, api, esc, bot, avatar, modal, closeModal, ICON, toast, askConfirm, openThread, roomModal, initial = 'Live' }) {
    const tabs = ['Live', 'Missions', 'New mission', 'Shared tasks', 'History', 'Insights', 'Context'];
    const root = modal(`<div class="modal-head"><h2>Mission Control</h2><button class="icon-btn" data-exit aria-label="Close">${ICON.close}</button></div>
    <nav>${tabs.map(t => `<button class="btn small" data-tab="${t}">${t}</button>`).join('')}</nav>
    <section aria-live="polite"></section>`, { wide: true, cls: 'team-board' });
    const content = root.querySelector('section');
    let tab = tabs[0], version = 0, timer, filter = '', failed = false, group = S.data.rooms[0]?.id;
    let cursors = [0], lastHtml = null;
    const name = (id) => esc(bot(id)?.name || `Bot #${id}`);
    const options = (list, id) => list.map(b => `<option value="${b.id}" ${b.id == id ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
    const threadLink = (key, jump) => /^(room|bot|t):\d+$/.test(key || '') ? `<button class="btn small" data-chat="${key}" data-jump="${Number(jump) || 0}">Open chat</button>` : '';
    const control = missionViews({ api, S, esc, name, options, threadLink, key, refreshState, toast, askConfirm, openThread, closeModal, draw, initialMessage });
    async function live() {
        const { bots, active } = await api('/api/activity');
        return await control.overview() + `<p class="muted">${active.filter(r => r.status === 'running').length} running · ${active.filter(r => r.status === 'queued').length} queued · Updates every 5 seconds</p>` +
            (bots.map(b => `<article><div class="team-row">${avatar(bot(b.id) || b, 30)}<b>${esc(b.name)}</b><span class="muted">${esc(b.label)}</span>
        <button class="btn small" data-history="${b.id}">History</button></div>
        ${active.filter(r => r.bot_id === b.id).map(r => `<p>#${r.id} · ${r.status} · ${esc(r.prompt)} ${threadLink(r.thread)}</p>`).join('')}</article>`).join('') || '<p>Create a bot to see its activity here.</p>');
    }
    function diagnosis(reason) {
        if (reason === 'rate_limit')
            return 'Provider limit reached. Wait for usage to reset before retrying.';
        if (reason === 'timeout')
            return 'Time limit reached. Check which steps finished before retrying.';
        if (reason === 'rejected')
            return 'An action was declined. Review the approval decision in Details.';
        if (reason.startsWith('crashed'))
            return reason + ' · Check the last recorded step in Details.';
        return reason;
    }
    async function history() {
        const params = new URLSearchParams();
        if (filter)
            params.set('bot', filter);
        if (failed)
            params.set('failed', '1');
        if (cursors.at(-1))
            params.set('before', String(cursors.at(-1)));
        const { runs, more } = await api(`/api/runs?${params}`);
        return `<div class="team-row"><select aria-label="Filter by bot" name="bot"><option value="">All bots</option>${options(S.data.bots, filter)}</select>
      <label><input type="checkbox" name="failed" ${failed ? 'checked' : ''}> Failed or stopped</label><button class="btn small" data-refresh>Refresh</button></div>` +
            (runs.map(r => `<article><div class="team-row"><b>${name(r.bot_id)} · #${r.id}</b><strong class="${r.fail_reason ? 'issue' : ''}">${esc(r.status)}</strong>
        <small>${r.ended_at || r.started_at ? new Date((r.ended_at || r.started_at || 0) * 1000).toLocaleString() : ''}</small></div>
        <p>${esc(r.prompt || r.source)}</p>
        ${r.fail_reason ? `<p class="issue">${esc(diagnosis(r.fail_reason))}</p>` : ''}
        ${r.retry_of ? `<small>Retry of #${r.retry_of}</small>` : ''}
        ${r.retried_by ? `<small>Latest retry #${r.retried_by}</small>` : ''}
        <div class="team-row"><button class="btn small" data-events="${r.id}">Details</button>${threadLink(r.thread)}
        ${['stopped', 'error', 'interrupted'].includes(r.status) && r.prompt && !r.source?.startsWith('mission:') && !/^\/compact\b/i.test(r.prompt) ? `<button class="btn small" data-rerun="${r.id}">Retry</button>
        <div class="team-row"><select aria-label="Continue with bot">${options(S.data.bots, r.bot_id)}</select><button class="btn small" data-transfer="${r.id}">Copy progress to new chat</button></div>` : ''}</div>
        <div class="team-log" hidden></div></article>`).join('') || '<p>No matching runs.</p>') +
            `<div class="team-row">${cursors.length > 1 ? '<button class="btn" data-newer>Newer</button>' : ''}${more ? `<button class="btn" data-older="${runs.at(-1).id}">Older</button>` : ''}</div>`;
    }
    const statuses = { todo: 'To do', working: 'In progress', blocked: 'Blocked', done: 'Done' };
    async function tasks() {
        const room = S.data.rooms.find(r => r.id === group);
        if (!room)
            return '<p>Create a group chat to share an objective and assign tasks.</p><button class="btn primary" data-group>Create group</button>';
        const { tasks } = await api(`/api/rooms/${group}/tasks`);
        const done = tasks.filter(t => t.status === 'done').length;
        const owner = (t) => `<select aria-label="Task owner" name="owner" ${t ? `data-task="${t.id}"` : ''}><option value="">Unassigned</option>${options(S.data.bots.filter(b => room.members.includes(b.id)), t?.owner)}</select>`;
        return `<div class="team-row"><select aria-label="Group" name="group">${options(S.data.rooms, group)}</select>${threadLink('room:' + group)}<button class="btn small" data-refresh>Refresh</button></div>
      <form data-goal class="team-row"><input aria-label="Shared objective" name="goal" placeholder="Shared objective" value="${esc(room.goal)}"><button class="btn small">Save goal</button></form>
      <div class="team-row"><progress value="${done}" max="${tasks.length || 1}"></progress><b>${done} of ${tasks.length} done</b></div>
      <p class="muted">Group bots see these tasks on their next turn. Assigning a task doesn’t start a run. Update progress here.</p>
      <form data-create class="team-row"><input name="title" aria-label="New task" placeholder="New task" maxlength="200" required>${owner()}<button class="btn primary">Add task</button></form>
      ${tasks.map(t => `<article><b>${esc(t.title)}</b><div class="team-row">${owner(t)}
        <select aria-label="Task status" name="status" data-task="${t.id}">${Object.entries(statuses).map(([k, v]) => `<option value="${k}" ${k === t.status ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <button class="btn small" data-remove="${t.id}">Remove</button></div></article>`).join('')}`;
    }
    async function draw(next = tab) {
        clearTimeout(timer);
        const seq = ++version;
        if (next !== tab)
            lastHtml = null;
        if (next !== tab)
            content.textContent = 'Loading…';
        tab = next;
        for (const b of root.querySelectorAll('[data-tab]'))
            b.classList.toggle('primary', b.dataset.tab === tab);
        try {
            const html = await (control.views[tab] ? control.views[tab]() : tab === 'Live' ? live() : tab === 'History' ? history() : tasks());
            if (seq !== version || !root.isConnected)
                return;
            if (lastHtml !== html) {
                content.innerHTML = html;
                lastHtml = html;
            }
        }
        catch (e) {
            if (seq === version)
                lastHtml = null;
            if (seq === version)
                content.innerHTML = `<p>${esc(e instanceof Error ? e.message : e)}</p><button class="btn" data-refresh>Try again</button>`;
        }
        if (seq === version && ['Live', 'Missions'].includes(tab))
            timer = window.setTimeout(() => { if (root.isConnected)
                draw(); }, 5000);
    }
    const guard = (fn) => (e) => fn(e).catch(err => toast(err.message, { type: 'bad' }));
    root.onclick = guard(async (e) => {
        const button = e.target instanceof Element && e.target.closest('button');
        if (!button || button.form)
            return;
        const d = button.dataset;
        if (d.transfer || d.job || d.template || d.unmark || d.seen || d.bench || d.assign || 'teamExport' in d || 'teamImport' in d || 'inbox' in d) {
            button.disabled = true;
            try {
                return await control.click(button);
            }
            finally {
                button.disabled = false;
            }
        }
        if ('exit' in d)
            return closeModal();
        if ('group' in d)
            return roomModal();
        if (d.chat) {
            await refreshState();
            closeModal();
            await openThread(d.chat);
            if (d.jump)
                flashMessage(Number(d.jump));
            return;
        }
        if (d.tab)
            return draw(d.tab);
        if (d.history) {
            filter = d.history;
            failed = false;
            cursors = [0];
            return draw('History');
        }
        if (d.events) {
            const log = button.closest('article')?.querySelector('.team-log');
            if (!log)
                return;
            if (!log.hidden) {
                log.hidden = true;
                return;
            }
            const { run, events, children } = await api(`/api/runs/${d.events}/trajectory`);
            log.textContent = `Source: ${run.source || 'unknown'} · ${run.thread}\n` +
                (children.length ? `Hand-offs: ${children.map(c => `#${c.id} (${c.status})`).join(', ')}\n` : '') +
                events.map(v => `${new Date(v.t).toLocaleTimeString()}  ${v.type} ${v.tool || ''} ${v.reason || v.decision || ''}`).join('\n');
            log.hidden = false;
            return;
        }
        if (d.rerun) {
            if (!await askConfirm(`Retry run #${d.rerun} in its original chat? Completed actions may be repeated.`, { ok: 'Retry', danger: false }))
                return;
            button.disabled = true;
            try {
                const r = await api(`/api/runs/${d.rerun}/retry`, { method: 'POST' });
                toast(`Run #${r.runId} · ${r.status}`);
                cursors = [0];
                failed = false;
            }
            finally {
                button.disabled = false;
            }
        }
        if (d.remove) {
            if (!await askConfirm('Remove this shared task?', { ok: 'Remove' }))
                return;
            await api(`/api/rooms/${group}/tasks/${d.remove}`, { method: 'DELETE' });
        }
        if (d.older)
            cursors.push(Number(d.older));
        if ('newer' in d)
            cursors.pop();
        await draw();
    });
    root.onchange = guard(async (e) => {
        if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement))
            return;
        const { name, value, dataset } = e.target;
        const checked = e.target instanceof HTMLInputElement && e.target.checked;
        if (e.target.closest('[data-fork]'))
            return;
        if (dataset.task) {
            const body = { [name]: name === 'owner' ? Number(value) || null : value };
            try {
                await api(`/api/rooms/${group}/tasks/${dataset.task}`, { method: 'PATCH', body });
            }
            finally {
                lastHtml = null;
                await draw();
            }
            return;
        }
        if (name === 'bot')
            filter = value;
        else if (name === 'failed')
            failed = checked;
        else if (name === 'group')
            group = Number(value);
        else
            return;
        cursors = [0];
        await draw();
    });
    root.onsubmit = guard(async (e) => {
        e.preventDefault();
        if (!(e.target instanceof HTMLFormElement))
            return;
        const form = e.target, body = Object.fromEntries(new FormData(form));
        if (form.matches('[data-launch],[data-pin],[data-fork]')) {
            const submit = form.querySelector('button');
            if (!submit || submit.disabled)
                return;
            submit.disabled = true;
            try {
                return await control.submit(form);
            }
            finally {
                submit.disabled = false;
            }
        }
        if ('goal' in body) {
            const room = await api(`/api/rooms/${group}`, { method: 'PATCH', body });
            const current = S.data.rooms.find(r => r.id === room.id);
            if (current)
                current.goal = room.goal;
            toast('Goal saved');
            return;
        }
        const owner = Number(body.owner) || null;
        const submit = form.querySelector('button');
        if (!submit || submit.disabled)
            return;
        submit.disabled = true;
        try {
            await api(`/api/rooms/${group}/tasks`, { method: 'POST', body: { ...body, owner } });
        }
        finally {
            submit.disabled = false;
        }
        await draw();
    });
    draw(initial);
}
