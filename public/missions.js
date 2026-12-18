const templates = {
  'Software development': ['Architect', 'Developer', 'QA engineer'],
  'Personal assistant': ['Planner', 'Researcher', 'Organizer'],
  Homelab: ['Systems analyst', 'Maintenance engineer', 'Reliability reviewer'],
  Research: ['Researcher', 'Source checker', 'Editor'],
  'Content studio': ['Strategist', 'Writer', 'Editor'],
  'Business operations': ['Analyst', 'Operations planner', 'Auditor'],
  'Local models': ['Private analyst', 'Private reviewer'],
};

export function missionViews({
  api,
  S,
  esc,
  name,
  options,
  threadLink,
  key,
  refreshState,
  toast,
  askConfirm,
  openThread,
  closeModal,
  draw,
  initialMessage,
}) {
  const insights = () => api('/api/insights?thread=' + encodeURIComponent(key || ''));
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
    const eligible = S.data.bots.filter((b) => !b.computer && ['claude', 'local'].includes(b.provider || 'claude'));
    return `<form data-launch>
      <textarea name="goal" placeholder="What should the team accomplish? Include how to verify the result." aria-label="Objective" maxlength="4000" required></textarea>
      <div class="team-row"><select name="kind" aria-label="Workflow"><option value="plan">Plan for my approval</option><option value="direct">Run first bot now</option><option value="compare">Compare answers · tools off</option></select>
      <select name="mode" aria-label="Tool access"><option value="off">No tools</option><option value="observe">Observe · read and search</option><option value="ask">Confirm every tool</option><option value="normal">Use bot approval rules</option></select></div>
      <b>Server bots</b> · First selected in list leads. Last reviews.
      <div class="team-row">${eligible.map((b) => `<label><input type="checkbox" name="team" value="${b.id}"> ${esc(b.name)} · ${esc(b.provider || 'claude')}</label>`).join('') || 'Create a server Claude or Local bot first.'}</div>
      <div class="team-row"><label><input type="checkbox" name="review"> Review reports with another bot (tools off)</label><label><input type="checkbox" name="repair"> Allow one repair after failed review</label></div>
      <div class="team-row"><select name="route" aria-label="Routing"><option value="default">Configured model</option><option value="auto">Automatic · server routing</option><option value="fast">Fast · Haiku</option><option value="balanced">Balanced · Sonnet</option><option value="quality">Quality · Opus</option><option value="economy">Economy · Haiku, low effort</option><option value="local">Local models only</option></select>
      <label>Minutes <input type="number" name="minutes" min="1" max="1440" value="60" required></label>
      <label>Reported USD <input type="number" name="cap" min="0" step=".01" value="0" required></label></div>
      <p class="muted">Local bots keep their model. Spending is checked between runs. Zero disables the cap. Runs use each bot’s workspace. Team members share task reports.</p>
      <div class="team-row"><input name="verify" maxlength="500" placeholder="Direct only · require final command, e.g. npm test (Confirm every tool)"></div>
      <div class="team-row"><input name="expected" placeholder="Compare only · expected phrase (optional)" maxlength="500"><button class="btn primary">Start</button></div></form>
      <details><summary>Create a team from a template</summary>${Object.entries(templates)
        .map(
          ([title, roles]) =>
            `<article><button class="btn small" data-template="${title}">${title}</button> ${roles.join(' · ')}</article>`
        )
        .join('')}</details>`;
  }
  async function missions() {
    const { missions } = await api('/api/missions');
    return (
      `<div class="team-row"><button class="btn primary" data-tab="New mission">New mission</button><button class="btn" data-refresh>Refresh</button></div>` +
      (missions
        .map((m) => {
          const done = m.steps.filter((s) => s.status === 'done').length;
          const action = (a, label) =>
            `<button class="btn small" data-job="${m.id}" data-state="${m.state}" data-command="${a}">${label}</button>`;
          return `<article><div class="team-row"><b>#${m.id} · ${esc(m.state)}</b><progress max="${m.steps.length}" value="${done}"></progress>${done}/${m.steps.length}</div>
        <p>${esc(m.goal)}</p><small>${esc(m.route)} · ${esc(m.kind === 'compare' ? 'tools off' : m.mode)} · $${m.spent.toFixed(3)} reported · ${m.minutes} min</small>
        ${m.verify ? `<p>Required final command <code>${esc(m.verify)}</code></p>` : ''}
        ${m.note ? `<p>Update · ${esc(m.note)}</p>` : ''}${esc(m.error)}
        <div class="mission-grid">${m.steps
          .map(
            (
              s,
              i
            ) => `<div><b>${i + 1}. ${esc(s.title)}</b><p>${name(s.bot)} · ${esc(s.status)} ${s.deps.length ? ' · after ' + s.deps.join(', ') : ''}</p>
        ${s.reason && s.status === 'blocked' ? `<p class="issue">${esc(s.reason)}</p>` : ''}
        ${s.checkpoint?.length ? `<details><summary>Last recorded actions</summary>${s.checkpoint.map((t) => `<p>${esc(t.state)} · ${esc(t.text || t.tool)}</p>`).join('')}</details>` : ''}
        ${s.pass === undefined ? '' : s.pass ? 'Phrase found' : 'Phrase missing'}
        ${s.result ? `<details><summary>Report</summary><pre>${esc(s.result)}</pre></details>` : ''}${threadLink(s.thread)}</div>`
          )
          .join('')}</div>
        <div class="team-row">${m.state === 'running' ? action('pause', 'Pause after active tasks') : ''}
        ${m.state === 'blocked' ? `<select aria-label="Retry with"><option value="">Same bot</option>${options(S.data.bots.filter((b) => m.team.includes(b.id)))}</select>` : ''}
        ${['proposed', 'paused', 'blocked'].includes(m.state) ? action('resume', m.state === 'proposed' ? 'Approve plan' : m.state === 'blocked' ? 'Retry blocked tasks' : 'Resume') : ''}
        ${!['cancelled', 'done', 'limit'].includes(m.state) ? action('steer', 'Update instructions') + action('cancel', 'Cancel') : ''}
        ${action('reuse', 'Use as template')}
        ${threadLink(m.planThread)}</div></article>`;
        })
        .join('') || '<p>No missions yet. Start with a goal and choose a team.</p>')
    );
  }
  async function context() {
    const x = await insights();
    return (
      (key
        ? `<p>Latest trace · ${x.context || '—'} / ${x.window || '—'} context tokens · ${x.tokens?.out || '—'} output tokens</p>
      <p>${esc(x.files.join(' · '))}</p><form data-pin><textarea name="note" maxlength="4000" placeholder="Pinned reference for future turns in this chat">${esc(x.pin)}</textarea><button class="btn primary">Save reference</button></form>
      ${
        x.recent.length
          ? `<form class="team-row" data-fork><select name="message" aria-label="Fork through message">${x.recent.map((r) => `<option value="${r.id}" ${initialMessage === r.id ? 'selected' : ''}>#${r.id} ${esc(r.text)}</option>`).join('')}</select>
      <select name="bot" aria-label="Destination">${options(S.data.bots, S.current?.id)}</select><button class="btn">Fork to bot</button></form><p class="muted">Copies up to 4,000 characters from the last 20 messages through your selection into a new chat. No tools run.</p>`
          : ''
      }`
        : '<p>Open a chat to inspect its context.</p>') +
      '<h3>Bookmarks on this device</h3>' +
      marks()
        .map(
          (m) =>
            `<article>#${Number(m.id)} ${threadLink(m.thread, m.id)} <button class="btn small" data-unmark="${Number(m.id)}">Remove</button></article>`
        )
        .join('')
    );
  }
  async function metrics() {
    const { stats } = await insights();
    return (
      '<p>Last 300 finished runs · Completion measures process success. Compare answers in New mission to test output quality.</p>' +
      stats
        .map(
          (a) => `<article><b>${name(a.bot)} · ${esc(a.provider || 'Untracked')} ${esc(a.model)}</b>
      <div class="team-row"><progress max="${a.count}" value="${a.success}"></progress>${a.success}/${a.count} completed</div>
      <p>${a.tokens.toLocaleString()} reported tokens · ${a.failed}/${a.tools} tool errors or denials</p>
      ${a.first} completed without a linked retry · ${a.asks} needed approval · ${a.timed ? Math.round(a.seconds / a.timed) + 's average' : 'No timing'} · ${a.success ? '$' + (a.cost / a.success).toFixed(3) + ' reported per completion' : 'No completions'}</article>`
        )
        .join('')
    );
  }
  async function click(button) {
    const d = button.dataset;
    if (d.seen) {
      localStorage.nimbusSeenRun = d.seen;
      seen = Number(d.seen);
      return draw('Live');
    }
    if (d.transfer) {
      const bot = button.parentElement.querySelector('select').value;
      const r = await post('context-note', { run: d.transfer, bot });
      await refreshState();
      closeModal();
      return openThread(r.thread);
    }
    if ('inbox' in d) {
      closeModal();
      document.querySelector('#aside').classList.add('open');
      return;
    }
    if (d.unmark) {
      localStorage.nimbusMarks = JSON.stringify(marks().filter((m) => m.id !== Number(d.unmark)));
      return draw('Context');
    }
    if (d.template) {
      if (
        !(await askConfirm('Create a group and bots for ' + d.template + '? No runs will start.', {
          ok: 'Create',
          danger: false,
        }))
      )
        return;
      const members = [];
      for (const role of templates[d.template]) {
        const b = await post('bots', {
          name: role,
          role,
          instructions:
            'Act as the team ' + role + '. Report evidence and flag uncertainty. Ask before external changes.',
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
      if (!m) return toast('Mission unavailable');
      await draw('New mission');
      const form = document.querySelector('.team-board [data-launch]');
      if (!form) return;
      for (const field of ['goal', 'kind', 'route', 'minutes', 'cap', 'verify', 'expected'])
        form.elements[field].value = m[field] ?? '';
      for (const field of ['review', 'repair']) form.elements[field].checked = !!m[field];
      for (const item of form.querySelectorAll('[name=team]')) item.checked = m.team.includes(Number(item.value));
      form.elements.mode.value = m.mode;
      return;
    }
    const body = { id: Number(d.job), state: d.state, action: d.command };
    if (d.command === 'steer') {
      body.note = prompt('Replace instructions for future tasks. Active runs continue unchanged.');
      if (body.note === null) return;
    }
    if (d.command === 'resume') {
      body.bot = button.parentElement.querySelector('select')?.value;
      if (
        !(await askConfirm('Start pending work? Retried tasks may repeat actions. Check the reports first.', {
          ok: 'Continue',
          danger: false,
        }))
      )
        return;
    }
    if (d.command === 'cancel' && !(await askConfirm('Stop this mission and cancel pending work?', { ok: 'Stop' })))
      return;
    await post('missions', body);
    await draw('Missions');
  }
  async function submit(form) {
    const f = new FormData(form),
      b = Object.fromEntries(f);
    if ('launch' in form.dataset) {
      if (b.verify && b.kind !== 'direct') return toast('Select Run first bot now to verify a command.');
      if (b.expected && b.kind !== 'compare') return toast('Select Compare answers to check for a phrase.');
      if (!f.getAll('team').length) return toast('Choose at least one bot.');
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
  return {
    overview,
    click,
    submit,
    views: { Missions: missions, 'New mission': compose, Context: context, Insights: metrics },
  };
}
