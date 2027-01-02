// Generated from src/public/missions.ts by npm run build. Edit the TypeScript source.
import { formControl, checkBox } from './dom.js';
const templates = {
    'Software development': ['Architect', 'Developer', 'QA engineer'],
    'Personal assistant': ['Planner', 'Researcher', 'Organizer'],
    Homelab: ['Systems analyst', 'Maintenance engineer', 'Reliability reviewer'],
    Research: ['Researcher', 'Source checker', 'Editor'],
    'Content studio': ['Strategist', 'Writer', 'Editor'],
    'Business operations': ['Analyst', 'Operations planner', 'Auditor'],
    'Local models': ['Private analyst', 'Private reviewer'],
};
export function missionViews({ api, S, esc, name, options, threadLink, key, refreshState, toast, askConfirm, openThread, closeModal, draw, initialMessage, }) {
    const insights = () => api(`/api/insights?thread=${encodeURIComponent(key || '')}`);
    const post = (path, body) => api('/api/' + path, { method: 'POST', body });
    let seen = Number(localStorage.nimbusSeenRun || 0);
    const marks = () => JSON.parse(localStorage.nimbusMarks || '[]');
    async function overview() {
        const { pending, rows } = await insights();
        const fresh = rows.filter((r) => r.id > seen);
        return `<div class="team-row"><button class="btn primary" data-tab="New mission">New mission</button><button class="btn" data-tab="Missions">View missions</button>
      <button class="btn" data-inbox>Approvals · ${pending.length}</button></div>
      ${pending.map((a) => `<article class="team-row"><b>${name(a.bot_id)}</b> requests ${esc(a.tool)} ${threadLink(a.thread)}</article>`).join('')}
      ${fresh.length ? `<details><summary>While you were away · ${fresh.length} recent results</summary>${fresh.map((r) => `<article><b>${name(r.bot_id)} · ${esc(r.status)}</b><p>${esc(r.prompt)}</p>${threadLink(r.thread)}</article>`).join('')}<button class="btn" data-seen="${fresh[0].id}">Mark read</button></details>` : ''}`;
    }
    function compose() {
        const eligible = S.data.bots.filter((b) => !b.computer && ['claude', 'local', 'openai', 'gemini', 'grok'].includes(b.provider || 'claude'));
        return `<form data-launch>
      <textarea name="goal" placeholder="What should the team accomplish? Include how to verify the result." aria-label="Objective" maxlength="4000" required></textarea>
      <div class="team-row"><select name="kind" aria-label="Workflow"><option value="plan">Plan for my approval</option><option value="direct">Run first bot now</option><option value="compare">Compare answers · tools off</option></select>
      <select name="mode" aria-label="Tool access"><option value="off">No tools</option><option value="observe">Observe · read and search</option><option value="ask">Confirm every tool</option><option value="normal">Use bot approval rules</option></select></div>
      <b>Server bots</b> · First selected in list leads. Last reviews.
      <div class="team-row">${eligible.map((b) => `<label><input type="checkbox" name="team" value="${b.id}"> ${esc(b.name)} · ${esc(b.provider || 'claude')}</label>`).join('') || 'Create a server bot first.'}</div>
      <small>Codex, Gemini and Grok bots work only with Observe or bot approval rules. Planner, compare and reviewer roles need Claude or Local.</small>
      <div class="team-row"><label><input type="checkbox" name="review"> Review reports with another bot (tools off)</label><label><input type="checkbox" name="repair"> Allow one repair after failed review</label></div>
      <div class="team-row"><select name="route" aria-label="Routing"><option value="default">Configured model</option><option value="auto">Automatic · server routing</option><option value="fast">Fast · Haiku</option><option value="balanced">Balanced · Sonnet</option><option value="quality">Quality · Opus</option><option value="economy">Economy · Haiku, low effort</option><option value="local">Local models only</option></select>
      <label>Minutes <input type="number" name="minutes" min="1" max="1440" value="60" required></label>
      <label>Reported USD <input type="number" name="cap" min="0" step=".01" value="0" required></label></div>
      <p class="muted">Local bots keep their model. Spending is checked between runs. Zero disables the cap. Without a project, runs use each bot’s workspace and share task reports.</p>
      <div class="team-row"><select name="project" aria-label="Code project"><option value="">No code project</option>${(S.data.projects || []).filter((p) => p.kind === 'code' && p.repo && !p.archived).map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
      <select name="workspace" aria-label="Workspace"><option value="shared">Shared repository · one writer at a time</option><option value="isolated">Isolated branch per task</option></select>
      <select name="room" aria-label="Mirror tasks to group board"><option value="">No group board</option>${(S.data.rooms || []).map((r) => `<option value="${r.id}">Board · ${esc(r.name)}</option>`).join('')}</select>
      <label><input type="checkbox" name="tests"> Run project tests after each task</label>
      <label><input type="checkbox" name="network" value="off"> Network off · only the model and Nimbus are reachable</label>
      <label><input type="checkbox" name="sandbox"> Require the sandbox · only the bot folder and task repository are writable</label></div>
      <div class="team-row"><input name="files" maxlength="1000" placeholder="Files that must exist after each task, comma separated (optional)"><input name="health" maxlength="300" placeholder="Health URL on this server, e.g. http://127.0.0.1:3000/health (optional)"></div>
      <div class="team-row"><input name="verify" maxlength="500" placeholder="Direct only · require final command, e.g. npm test (Confirm every tool)"></div>
      <div class="team-row"><input name="expected" placeholder="Compare only · expected phrase (optional)" maxlength="500"><button class="btn primary">Start</button></div></form>
      <details><summary>Create a team from a template</summary>${Object.entries(templates)
            .map(([title, roles]) => `<article><button class="btn small" data-template="${title}">${title}</button> ${roles.join(' · ')}</article>`)
            .join('')}</details>
      <details><summary>Share a team</summary><p class="muted">Exports the bots ticked above with their role, instructions, rules, skills and routines. No chats, keys or secrets. Imported routines start switched off.</p>
      <div class="team-row"><button class="btn small" data-team-export>Export selected bots</button><button class="btn small" data-team-import>Import team file</button></div></details>`;
    }
    // Tell the user when a mission needs them or finishes, even on another tab of the app.
    function notifyChanges(list) {
        let last = {};
        try {
            last = JSON.parse(localStorage.nimbusMissionStates || '{}');
        }
        catch { }
        const now = Object.fromEntries(list.map((m) => [m.id, m.state]));
        for (const m of list) {
            const was = last[m.id];
            if (!was || was === m.state || !['blocked', 'proposed', 'done', 'limit'].includes(m.state))
                continue;
            const text = `Mission #${m.id} ${m.state === 'proposed' ? 'has a plan to approve' : m.state === 'blocked' ? 'needs you' : m.state === 'done' ? 'finished' : 'hit its limit'}`;
            toast(text);
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden)
                new Notification('Nimbus', { body: text });
        }
        localStorage.nimbusMissionStates = JSON.stringify(now);
    }
    async function missions() {
        const { missions } = await api('/api/missions');
        notifyChanges(missions);
        return (`<div class="team-row"><button class="btn primary" data-tab="New mission">New mission</button><button class="btn" data-refresh>Refresh</button></div>` +
            (missions
                .map((m) => {
                const done = m.steps.filter((s) => s.status === 'done').length;
                const action = (a, label) => `<button class="btn small" data-job="${m.id}" data-state="${m.state}" data-command="${a}">${label}</button>`;
                return `<article><div class="team-row"><b>#${m.id} · ${esc(m.state)}</b><progress max="${m.steps.length}" value="${done}"></progress>${done}/${m.steps.length}</div>
        <p>${esc(m.goal)}</p><small>${esc(m.route)} · ${esc(m.kind === 'compare' ? 'tools off' : m.mode)} · $${m.spent.toFixed(3)} reported · ${m.minutes} min</small>
        ${m.verify ? `<p>Required final command <code>${esc(m.verify)}</code></p>` : ''}
        ${m.routing ? `<details><summary>Where each bot runs</summary>${Object.entries(m.routing).map(([id, t]) => `<p>${name(Number(id))} · ${esc(t)}</p>`).join('')}</details>` : ''}
        ${m.note ? `<p>Update · ${esc(m.note)}</p>` : ''}${esc(m.error)}
        <div class="mission-grid">${m.steps
                    .map((s, i) => `<div><b>${i + 1}. ${esc(s.title)}</b><p>${name(s.bot)} · ${esc(s.status)} ${s.deps.length ? ' · after ' + s.deps.join(', ') : ''}</p>
        ${s.reason && s.status === 'blocked' ? `<p class="issue">${esc(s.reason)}</p>` : ''}
        ${!s.review && m.state !== 'running' && !['cancelled', 'done', 'limit'].includes(m.state) && (m.state === 'proposed' || ['waiting', 'blocked'].includes(s.status)) ? `<details><summary>Edit task</summary><textarea aria-label="Task ${i + 1} instructions" maxlength="600">${esc(s.title)}</textarea><div class="team-row"><select aria-label="Task ${i + 1} bot">${options(S.data.bots.filter((b) => (m.review ? m.team.slice(0, -1) : m.team).includes(b.id)), s.bot)}</select><button class="btn small" data-assign="${i + 1}" data-job-id="${m.id}">Save task</button></div></details>` : ''}
        ${s.checkpoint?.length ? `<details><summary>Last recorded actions</summary>${s.checkpoint.map((t) => `<p>${esc(t.state)} · ${esc(t.text || t.tool)}</p>`).join('')}</details>` : ''}
        ${s.pass === undefined ? '' : s.pass ? 'Phrase found' : 'Phrase missing'}
        ${s.evidence ? `<details><summary>Server checks · ${s.evidence.every((x) => x.ok) ? 'passed' : 'failed'}</summary>${s.evidence.map((x) => `<p>${x.ok ? '✓' : '✗'} ${esc(x.check)}${x.note ? ` · ${esc(x.note)}` : ''} ${x.detail ? `<pre>${esc(x.detail)}</pre>` : ''}</p>`).join('')}</details>` : ''}
        ${s.artifacts?.files?.length ? `<p>${esc(s.artifacts.branch || 'Shared repository')} · ${s.artifacts.files.length} changed files</p>` : ''}${s.deleted ? '<p>Chat deleted · copied report removed</p>' : ''}${s.result ? `<details><summary>Report</summary><pre>${esc(s.result)}</pre></details>` : ''}${threadLink(s.thread)}</div>`)
                    .join('')}</div>
        <div class="team-row">${m.state === 'running' ? action('pause', 'Pause after active tasks') : ''}
        ${m.state === 'blocked' ? `<select aria-label="Retry with"><option value="">Same bot</option>${options(S.data.bots.filter((b) => m.team.includes(b.id)))}</select>` : ''}
        ${['proposed', 'paused', 'blocked'].includes(m.state) ? action('resume', m.state === 'proposed' ? 'Approve plan' : m.state === 'blocked' ? 'Retry blocked tasks' : 'Resume') : ''}
        ${!['cancelled', 'done', 'limit'].includes(m.state) ? action('steer', 'Update instructions') + action('cancel', 'Cancel') : ''}
        ${action('reuse', 'Use as template')}
        ${threadLink(m.planThread)}</div></article>`;
            })
                .join('') || '<p>No missions yet. Start with a goal and choose a team.</p>'));
    }
    async function context() {
        const x = await insights();
        return ((key
            ? `<p>Latest trace · ${x.context || '—'} / ${x.window || '—'} context tokens · ${x.tokens?.out || '—'} output tokens</p>
      <p>${esc(x.files.join(' · '))}</p><form data-pin><textarea name="note" maxlength="4000" placeholder="Pinned reference for future turns in this chat">${esc(x.pin)}</textarea><button class="btn primary">Save reference</button></form>
      ${x.recent.length
                ? `<form class="team-row" data-fork><select name="message" aria-label="Fork through message">${x.recent.map((r) => `<option value="${r.id}" ${initialMessage === r.id ? 'selected' : ''}>#${r.id} ${esc(r.text)}</option>`).join('')}</select>
      <select name="bot" aria-label="Destination">${options(S.data.bots, S.current?.id)}</select><button class="btn">Fork to bot</button></form><p class="muted">Copies up to 4,000 characters from the last 20 messages through your selection into a new chat. No tools run.</p>`
                : ''}`
            : '<p>Open a chat to inspect its context.</p>') +
            '<h3>Bookmarks on this device</h3>' +
            marks()
                .map((m) => `<article>#${Number(m.id)} ${threadLink(m.thread, m.id)} <button class="btn small" data-unmark="${Number(m.id)}">Remove</button></article>`)
                .join(''));
    }
    async function metrics() {
        const { stats } = await insights();
        const { quality, benchmarks } = await api('/api/quality');
        const bots = S.data.bots.filter((b) => !b.computer && ['claude', 'local', 'openai', 'gemini', 'grok'].includes(b.provider || 'claude'));
        return ('<h3>Verified quality by model</h3><p>Mission tasks only. Verified means server checks passed (tests, files, health). Self-reported completions count half. Cost includes every retry.</p>' +
            (quality
                .map((a) => `<article><b>${esc(a.provider || 'Untracked')} ${esc(a.model)}</b>
      <div class="team-row"><progress max="1" value="${a.score.toFixed(2)}"></progress>score ${a.score.toFixed(2)}</div>
      <p>${a.verified} verified · ${a.selfReported} self-reported · ${a.failed} failed of ${a.tasks} tasks${a.bench ? ' · ' + a.bench + ' benchmark' : ''} · ${a.costPerVerified == null ? 'no verified successes' : '$' + a.costPerVerified.toFixed(3) + ' per verified success'}</p></article>`)
                .join('') || '<p>No mission tasks yet.</p>') +
            '<h3>Benchmarks</h3><p>Each run copies a fixed fixture into a fresh repository and works on an isolated branch. Project tests decide success.</p>' +
            benchmarks
                .map((x) => `<article><b>${esc(x.title)}</b><p>${esc(x.goal)}</p><div class="team-row"><select aria-label="Bot for ${esc(x.title)}">${options(bots)}</select><button class="btn small" data-bench="${esc(x.id)}">Run benchmark</button></div></article>`)
                .join('') +
            '<h3>Runs</h3><p>Last 300 finished runs · Completion measures process success.</p>' +
            stats
                .map((a) => `<article><b>${name(a.bot)} · ${esc(a.provider || 'Untracked')} ${esc(a.model)}</b>
      <div class="team-row"><progress max="${a.count}" value="${a.success}"></progress>${a.success}/${a.count} completed</div>
      <p>${a.tokens.toLocaleString()} reported tokens · ${a.failed}/${a.tools} tool errors or denials</p>
      ${a.first} completed without a linked retry · ${a.asks} needed approval · ${a.timed ? Math.round(a.seconds / a.timed) + 's average' : 'No timing'} · ${a.success ? '$' + (a.cost / a.success).toFixed(3) + ' reported per completion' : 'No completions'}</article>`)
                .join(''));
    }
    async function click(button) {
        const d = button.dataset;
        if (d.assign) {
            const box = button.closest('details');
            await post('missions', { id: Number(d.jobId), action: 'assign', step: Number(d.assign), title: box?.querySelector('textarea')?.value, bot: box?.querySelector('select')?.value });
            return draw('Missions');
        }
        if ('teamExport' in d) {
            const ids = [...document.querySelectorAll('.team-board [name=team]:checked')].map((x) => x.value);
            if (!ids.length)
                return toast('Tick the bots to export in the form above.');
            const cfg = await api(`/api/team-config?bots=${ids.join(',')}`);
            const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' })), download: 'nimbus-team.json' });
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            return;
        }
        if ('teamImport' in d) {
            const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'application/json,.json' });
            input.onchange = async () => {
                try {
                    if (!input.files?.length)
                        return;
                    const r = await post('team-config', JSON.parse(await input.files[0].text()));
                    toast(r.bots.length + ' bots imported. Routines are off until you enable them.');
                    await refreshState();
                    draw('New mission');
                }
                catch (e) {
                    toast(e instanceof Error ? e.message : String(e), { type: 'bad' });
                }
            };
            input.click();
            return;
        }
        if (typeof Notification !== 'undefined' && Notification.permission === 'default')
            Notification.requestPermission().catch(() => { });
        if (d.bench) {
            const bot = button.parentElement?.querySelector('select')?.value;
            if (!bot)
                return toast('Choose a bot.');
            const r = await post('benchmarks', { fixture: d.bench, team: [bot] });
            if (r?.id)
                return draw('Missions');
            return;
        }
        if (d.seen) {
            localStorage.nimbusSeenRun = d.seen;
            seen = Number(d.seen);
            return draw('Live');
        }
        if (d.transfer) {
            const bot = button.parentElement?.querySelector('select')?.value;
            const r = await post('context-note', { run: d.transfer, bot });
            await refreshState();
            closeModal();
            if (r.thread)
                return openThread(r.thread);
            return;
        }
        if ('inbox' in d) {
            closeModal();
            document.querySelector('#aside')?.classList.add('open');
            return;
        }
        if (d.unmark) {
            localStorage.nimbusMarks = JSON.stringify(marks().filter((m) => m.id !== Number(d.unmark)));
            return draw('Context');
        }
        if (d.template) {
            if (!(await askConfirm('Create a group and bots for ' + d.template + '? No runs will start.', {
                ok: 'Create',
                danger: false,
            })))
                return;
            const members = [];
            for (const role of templates[d.template]) {
                const b = await post('bots', {
                    name: role,
                    role,
                    instructions: 'Act as the team ' + role + '. Report evidence and flag uncertainty. Ask before external changes.',
                    provider: d.template === 'Local models' ? 'local' : 'claude',
                });
                members.push(b.id);
            }
            await post('rooms', { name: d.template, members, bots_can_talk: false });
            await refreshState();
            toast('Team created');
            return draw('New mission');
        }
        if (d.command === 'reuse') {
            const { missions } = await api('/api/missions');
            const m = missions.find((x) => x.id === Number(d.job));
            if (!m)
                return toast('Mission unavailable');
            await draw('New mission');
            const form = document.querySelector('.team-board [data-launch]');
            if (!(form instanceof HTMLFormElement))
                return;
            const control = (name) => formControl(form, name);
            for (const field of ['goal', 'kind', 'route', 'minutes', 'cap', 'verify', 'expected'])
                control(field).value = String(m[field] ?? '');
            for (const field of ['review', 'repair'])
                checkBox(control(field), !!m[field]);
            control('project').value = String(m.project || '');
            control('workspace').value = m.workspace || 'shared';
            checkBox(control('tests'), !!m.checks?.tests);
            checkBox(control('sandbox'), !!m.sandbox);
            checkBox(control('network'), m.network === 'off');
            control('room').value = String(m.room || '');
            control('files').value = (m.checks?.files || []).join(', ');
            control('health').value = m.checks?.health || '';
            for (const item of form.querySelectorAll('[name=team]'))
                item.checked = m.team.includes(Number(item.value));
            control('mode').value = m.mode;
            return;
        }
        const body = { id: Number(d.job), state: d.state, action: d.command };
        if (d.command === 'steer') {
            body.note = prompt('Update the instructions for this mission.');
            if (body.note === null)
                return;
            const { missions } = await api('/api/missions');
            if (missions.find((x) => x.id === body.id)?.steps.some((s) => s.status === 'running'))
                body.now = await askConfirm('Apply now? Running Claude and Local tasks get this update while they work. Codex, Gemini and Grok tasks stop and restart with it and a record of what they already did. Choose Cancel to apply it to future tasks only.', { ok: 'Apply now', danger: false });
        }
        if (d.command === 'resume') {
            body.bot = button.parentElement?.querySelector('select')?.value;
            if (!(await askConfirm('Start pending work? Retried tasks may repeat actions. Check the reports first.', {
                ok: 'Continue',
                danger: false,
            })))
                return;
        }
        if (d.command === 'cancel' && !(await askConfirm('Stop this mission and cancel pending work?', { ok: 'Stop' })))
            return;
        await post('missions', body);
        await draw('Missions');
    }
    async function submit(form) {
        const f = new FormData(form), b = Object.fromEntries(f);
        if ('launch' in form.dataset) {
            if (b.verify && b.kind !== 'direct')
                return toast('Select Run first bot now to verify a command.');
            if (b.expected && b.kind !== 'compare')
                return toast('Select Compare answers to check for a phrase.');
            if (!f.getAll('team').length)
                return toast('Choose at least one bot.');
            await post('missions', { ...b, team: f.getAll('team') });
            return draw('Missions');
        }
        const r = await post('context-note', { ...b, thread: key });
        if (r.thread) {
            await refreshState();
            closeModal();
            return openThread(r.thread);
        }
        toast('Reference saved');
    }
    const views = { Missions: missions, 'New mission': compose, Context: context, Insights: metrics };
    return {
        overview,
        click,
        submit,
        views,
    };
}
