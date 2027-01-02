// Generated from src/public/panels.ts by npm run build. Edit the TypeScript source.
// Settings windows (moved out of app.js): marketplace, plugins, Claude account, activity log, server settings, bot computers, two-factor, appearance, language, approve/reject.
import { desktop, hasDesktop } from './desktop.js';
import { mountMonitor } from './localmon.js';
import { $, SKEL, askConfirm, ICON, JUST, S, api, applyTheme, avatar, bot, buzz, clip, closeModal, connect, describeTool, download, esc, fmtSize, forgetProvModels, getPrefs, modal, openThread, refreshState, renderMain, stamp, timeAgo, toast } from './app.js';
import { THEMES } from './themes.js';
import { LANGS, LANG_NAMES, uiLang, setUiLang } from './i18n.js';
// ---------- marketplace ----------
function pluginIcon(p, size = 40) {
    return `<span class="p-icon" style="width:${size}px;height:${size}px;background:${esc(p.color)};font-size:${Math.round(size * (p.icon.length > 1 ? 0.34 : 0.46))}px">${esc(p.icon)}</span>`;
}
async function marketModal(focus = '') {
    const el = modal(`<div class="market-top">${marketTabs('conn')}
      <label class="search big">${ICON.search}<input id="mk-q" placeholder="Search plugins and bots" autocomplete="off"></label>
      <button class="icon-btn" data-close aria-label="Close">${ICON.close}</button>
    </div><div class="market-body" id="mk-body">${SKEL}</div>`, { wide: true, cls: 'market' });
    S.market = await api('/api/marketplace');
    let query = '';
    const row = (p, kind) => {
        const isBot = kind === 'bot';
        const btn = isBot ? `<button class="btn pill" data-add-bot="${p.id}">${p.added ? 'Add again' : 'Add'}</button>`
            : p.kind === 'claude' ? `<button class="btn pill ${p.installed ? 'ghost' : ''}" data-connect="${p.id}">${p.installed ? 'Connected' : 'Connect'}</button>`
                : p.installed ? `<button class="btn pill ghost" data-manage="${p.id}">Installed</button>`
                    : `<button class="btn pill" data-install="${p.id}">Add</button>`;
        return `<div class="m-row">${isBot ? avatar(p, 40) : pluginIcon(p)}
      <div class="m-text"><b>${esc(p.name)}</b><span>${esc(isBot ? p.role : p.desc)}</span></div>${btn}</div>`;
    };
    const section = (title, list, kind) => list.length ? `<section><h3>${title}</h3><div class="m-grid">${list.map((p) => row(p, kind)).join('')}</div></section>` : '';
    const draw = () => {
        const match = (p) => !query || `${p.name} ${p.role || ''} ${p.desc || ''} ${p.category}`.toLowerCase().includes(query);
        const T = S.market.templates.filter(match), P = S.market.plugins.filter(match);
        const cats = (list) => [...new Set(list.map((x) => x.category))];
        $('#mk-body', el).innerHTML = cats(T).map((c) => section(`${c} Bots`, T.filter((t) => t.category === c), 'bot')).join('')
            + section('Featured Plugins', P.filter((p) => p.category === 'Featured'), 'plugin')
            + cats(P).filter((c) => c !== 'Featured').map((c) => section(c, P.filter((p) => p.category === c), 'plugin')).join('')
            + (!T.length && !P.length ? '<div class="empty small">Nothing matches that search.</div>' : '');
        if (focus === 'plugins' && !query) {
            $('#mk-body', el).querySelector('section:nth-of-type(n+2) h3')?.closest('section');
            const s = [...el.querySelectorAll('h3')].find((h) => h.textContent === 'Featured Plugins');
            s?.scrollIntoView();
            focus = '';
        }
    };
    draw();
    $('#mk-q', el).addEventListener('input', (e) => { query = e.target.value.trim().toLowerCase(); draw(); });
    el.addEventListener('click', async (e) => {
        const t = e.target.closest('button');
        if (!t)
            return;
        if (t.dataset.close !== undefined)
            return closeModal();
        if (t.dataset.mtab === 'cc')
            return ccPluginsModal();
        try {
            if (t.dataset.addBot) {
                const saved = await api(`/api/templates/${t.dataset.addBot}/add`, { method: 'POST' });
                closeModal();
                await refreshState();
                await openThread('bot:' + saved.id);
                toast(`${saved.name} joined your team`);
            }
            if (t.dataset.connect)
                return connectModal(S.market.plugins.find((p) => p.id === t.dataset.connect));
            if (t.dataset.install)
                return installModal(S.market.plugins.find((p) => p.id === t.dataset.install));
            if (t.dataset.manage)
                return installModal(S.market.plugins.find((p) => p.id === t.dataset.manage));
        }
        catch (err) {
            toast(err.message);
        }
    });
}
const marketTabs = (on) => `<div class="m-tabs"><button class="${on === 'conn' ? 'on' : ''}" data-mtab="conn">Connectors</button><button class="${on === 'cc' ? 'on' : ''}" data-mtab="cc">Plugins &amp; skills</button></div>`;
// ---------- plugins & skills: Claude Code plugins from Anthropic's marketplaces, installed server-wide ----------
async function ccPluginsModal(fresh = false) {
    const el = modal(`<div class="market-top">${marketTabs('cc')}
      <label class="search big">${ICON.search}<input id="cc-q" placeholder="Search plugins and skills" autocomplete="off"></label>
      <button class="icon-btn" data-close aria-label="Close">${ICON.close}</button>
    </div><div class="market-body" id="cc-body"><div class="muted">Loading the plugin catalog…</div></div>`, { wide: true, cls: 'market' });
    let data;
    try {
        data = await api('/api/cc-plugins' + (fresh ? '?fresh=1' : ''));
    }
    catch (err) {
        $('#cc-body', el).innerHTML = `<div class="muted">${esc(err.message)}</div>`;
        return;
    }
    let query = '', busy = '';
    const initials = (n) => n.split(/[-_\s]+/).map((w) => w[0] || '').join('').slice(0, 2).toUpperCase();
    const hue = (n) => [...n].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0);
    const icon = (n) => `<span class="p-icon" style="width:40px;height:40px;background:hsl(${hue(n)} 45% 42%);font-size:14px">${esc(initials(n))}</span>`;
    const pretty = (n) => n.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const row = (p, btn) => `<div class="m-row${p.id ? ' m-open' : ''}" ${p.id ? `data-detail="${esc(p.id)}" tabindex="0" role="button" aria-label="${esc(pretty(p.name))}: details"` : ''}>${icon(p.name)}<div class="m-text"><b>${esc(pretty(p.name))}${p.version ? ` <small class="muted">${esc(p.version)}</small>` : ''}</b><span>${esc(p.description || '')}</span></div>${btn}</div>`;
    const section = (title, html, note = '') => html ? `<section><h3>${title}</h3>${note}<div class="m-grid">${html}</div></section>` : '';
    const draw = () => {
        const match = (p) => !query || `${p.name} ${p.description}`.toLowerCase().includes(query);
        const have = new Set(data.installed.map((p) => p.id));
        const btn = (p) => busy === p.id ? '<button class="btn pill" disabled>Working…</button>'
            : have.has(p.id) ? (data.canInstall ? `<button class="btn pill ghost" data-uninstall="${esc(p.id)}">Installed</button>` : '<span class="pill-ok">Installed</span>')
                : data.canInstall ? `<button class="btn pill" data-install="${esc(p.id)}">Install</button>` : '';
        const skills = data.skills.filter(match), inst = data.installed.filter(match);
        // Anthropic's own catalog first, then most-installed; cap the list so the dialog stays quick.
        const avail = data.available.filter((p) => !have.has(p.id) && match(p))
            .sort((a, b) => Number(a.marketplace === 'claude-plugins-official') - Number(b.marketplace === 'claude-plugins-official') || b.installs - a.installs);
        const shown = avail.slice(0, query ? 150 : 60);
        $('#cc-body', el).innerHTML =
            `<p class="muted">Plugins add skills, commands and tools to <b>every bot</b>. Each one uses some of every bot’s context, so add only what the team uses.<button class="link" data-refresh>Refresh</button></p>`
                + section('Synced skills', skills.map((k) => row(k, '<span class="pill-ok">On</span>')).join(''))
                + section('Installed plugins', inst.map((p) => row(p, btn(p))).join(''))
                + section(query ? `Results (${avail.length}${avail.length > shown.length ? `, showing ${shown.length}` : ''})` : `Discover (${avail.length.toLocaleString()} plugins; search to find more)`, shown.map((p) => row(p, btn(p))).join(''))
                + (!skills.length && !inst.length && !shown.length ? '<div class="empty small">Nothing matches that search.</div>' : '');
    };
    draw();
    let tmr;
    $('#cc-q', el).addEventListener('input', (e) => { clearTimeout(tmr); tmr = setTimeout(() => { query = e.target.value.trim().toLowerCase(); draw(); }, 150); });
    // Detail page: shown in place of the list, Back returns to it at the same scroll position.
    let detailId = '', listScroll = 0;
    const fmt = (n) => n >= 1000 ? (n / 1000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, '') + 'k' : String(n);
    const list = (title, items) => items?.length ? `<section class="pd-sec"><h3>${title} <small class="muted">${items.length}</small></h3><ul class="pd-list">${items.map((x) => typeof x === 'string' ? `<li><code>${esc(x)}</code></li>` : `<li><code>${esc(x.name)}</code>${x.description ? `<span>${esc(x.description)}</span>` : ''}</li>`).join('')}</ul></section>` : '';
    const drawDetail = async (id) => {
        const body = $('#cc-body', el);
        if (!detailId)
            listScroll = body.scrollTop;
        detailId = id;
        $('#cc-q', el).closest('label').style.display = 'none';
        body.innerHTML = '<div class="muted">Loading…</div>';
        body.scrollTop = 0;
        let d;
        try {
            d = await api('/api/cc-plugins/detail?id=' + encodeURIComponent(id));
        }
        catch (err) {
            body.innerHTML = `<div class="muted">${esc(err.message)}</div>`;
            return;
        }
        if (detailId !== id)
            return;
        const known = [...data.available, ...data.installed].find((p) => p.id === id);
        if (known) {
            d.version ||= known.version;
            d.installs ||= known.installs || 0;
            if (!d.description || (known.description || '').length > d.description.length)
                d.description = known.description;
        }
        const installedNow = data.installed.some((p) => p.id === id);
        const c = d.contents;
        const chips = [d.official ? '<span class="pd-chip ok">Anthropic catalog</span>' : `<span class="pd-chip">${esc(d.marketplace)}</span>`, d.category && `<span class="pd-chip">${esc(pretty(d.category))}</span>`, ...(d.keywords || []).slice(0, 4).map((k) => `<span class="pd-chip">${esc(k)}</span>`)].filter(Boolean).join('');
        body.innerHTML = `<div class="pd">
      <button class="link pd-back" data-back>${ICON.chevronLeft || '‹'} All plugins</button>
      <header class="pd-head">${icon(d.name).replace(/40px/g, '64px').replace('font-size:14px', 'font-size:22px')}
        <div><h2>${esc(pretty(d.name))}</h2><p class="muted">${[d.author && 'by ' + esc(d.author), d.version && 'v' + esc(d.version), d.installs && fmt(d.installs) + ' installs'].filter(Boolean).join(' · ')}</p></div></header>
      <div class="pd-actions">${busy === id ? '<button class="btn primary" disabled>Working…</button>' : installedNow ? `<button class="btn" data-uninstall="${esc(id)}">Remove</button><span class="pill-ok">Installed</span>` : data.canInstall ? `<button class="btn primary" data-install="${esc(id)}">Install for every bot</button>` : ''}
        ${d.homepage ? `<a class="btn ghost" href="${esc(d.homepage)}" target="_blank" rel="noopener">Source ↗</a>` : ''}</div>
      ${chips ? `<div class="pd-chips">${chips}</div>` : ''}
      <section class="pd-sec"><h3>What it does</h3><p class="pd-desc">${esc(d.description || 'No description given.')}</p></section>
      ${c ? list('Skills', c.skills) + list('Commands', c.commands) + list('Agents', c.agents) + list('Tool servers', c.mcp) + (c.hooks ? '<section class="pd-sec"><h3>Hooks</h3><p class="muted">Runs its own code at certain moments (for example before a tool is used). Read the source before installing.</p></section>' : '')
            : '<section class="pd-sec"><h3>What’s inside</h3><p class="muted">The plugin’s files are fetched when you install it. See the source for its skills and commands.</p></section>'}
      <p class="muted small">Installed plugins load into every bot from its next task and use some of each bot’s context.</p></div>`;
    };
    const back = () => { detailId = ''; $('#cc-q', el).closest('label').style.display = ''; draw(); $('#cc-body', el).scrollTop = listScroll; };
    el.addEventListener('keydown', (e) => { const r = e.target.closest?.('[data-detail]'); if (r && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        drawDetail(r.dataset.detail);
    } if (e.key === 'Escape' && detailId) {
        e.preventDefault();
        e.stopPropagation();
        back();
    } }, true);
    el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-back]'))
            return back();
        const r = e.target.closest('[data-detail]');
        if (r && !e.target.closest('button'))
            return drawDetail(r.dataset.detail);
        const t = e.target.closest('button');
        if (!t)
            return;
        if (t.dataset.close !== undefined)
            return closeModal();
        if (t.dataset.mtab === 'conn')
            return marketModal();
        if (t.dataset.refresh !== undefined)
            return ccPluginsModal(true);
        const id = t.dataset.install || t.dataset.uninstall;
        if (!id || busy)
            return;
        const install = !!t.dataset.install;
        if (!install && !await askConfirm(`Remove ${id.split('@')[0]} from every bot?`, { ok: 'Remove' }))
            return;
        busy = id;
        if (detailId)
            drawDetail(detailId);
        else
            draw();
        try {
            await api(`/api/cc-plugins/${install ? 'install' : 'uninstall'}`, { method: 'POST', body: { id } });
            data = await api('/api/cc-plugins?fresh=1');
            toast(install ? `${id.split('@')[0]} installed. Bots get it from their next task.` : `${id.split('@')[0]} removed`);
        }
        catch (err) {
            toast(err.message);
        }
        busy = '';
        if (detailId)
            drawDetail(detailId);
        else
            draw();
    });
}
function connectModal(p) {
    const el = modal(`<div class="modal-head"><div class="ph">${pluginIcon(p, 44)}<h2>${esc(p.name)}</h2></div><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div>
    <p>${esc(p.desc)}</p>
    <p class="muted">${esc(p.name)} is a Claude connector. Connect it once in your Claude settings, signed in with the same account you use for Claude Code, and every Claude bot can use it. Sending, deleting and creating events still wait for your approval.</p>
    <div class="modal-foot"><button class="btn" data-back>Back</button><a class="btn primary" href="${esc(p.connectUrl)}" target="_blank" rel="noopener">Open Claude connectors</a></div>`);
    el.addEventListener('click', (e) => { if (e.target.closest('[data-close]'))
        closeModal(); if (e.target.closest('[data-back]'))
        marketModal(); });
}
function installModal(p) {
    const el = modal(`<div class="modal-head"><div class="ph">${pluginIcon(p, 44)}<h2>${esc(p.name)}</h2></div><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div>
    <p>${esc(p.desc)}</p>
    ${p.fields.length ? p.fields.map((f) => `<label class="field">${esc(f.label)}<input type="password" data-key="${esc(f.key)}" autocomplete="off" placeholder="${p.installed ? 'Saved · paste to replace' : ''}">${f.help ? `<span class="hint">Get one at ${esc(f.help)}</span>` : ''}</label>`).join('')
        : '<p class="muted">No setup needed.</p>'}
    <p class="muted">Stored on this computer in Nimbus’s database. After installing, switch it on for a bot from that bot’s plugin button.</p>
    <div class="modal-foot">
      ${p.installed ? '<button class="btn danger left" data-remove>Remove</button>' : ''}
      <button class="btn" data-back>Back</button>
      <button class="btn primary" data-save>${p.installed ? (p.fields.length ? 'Update' : 'Done') : 'Install'}</button>
    </div>`);
    el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-close]'))
            return closeModal();
        if (e.target.closest('[data-back]'))
            return marketModal();
        try {
            if (e.target.closest('[data-remove]')) {
                if (!await askConfirm(`Remove ${p.name}? Bots using it lose access.`, { ok: 'Remove' }))
                    return;
                await api(`/api/plugins/${p.id}`, { method: 'DELETE' });
                toast(`${p.name} removed`);
                return marketModal();
            }
            if (e.target.closest('[data-save]')) {
                if (p.installed && !p.fields.length)
                    return marketModal();
                const secrets = {};
                el.querySelectorAll('[data-key]').forEach((i) => { secrets[i.dataset.key] = i.value; });
                await api(`/api/plugins/${p.id}`, { method: 'POST', body: { secrets } });
                toast(`${p.name} installed`);
                const cur = S.current?.type === 'bot' ? bot(S.current.id) : null;
                if (cur) {
                    await api(`/api/bots/${cur.id}/plugins`, { method: 'PUT', body: { plugins: [...new Set([...cur.plugins, p.id])] } });
                    toast(`${p.name} is on for ${cur.name}`);
                }
                closeModal();
                refreshState();
            }
        }
        catch (err) {
            toast(err.message);
        }
    });
}
async function botPluginsModal(b, fresh = false) {
    const market = S.market = await api('/api/marketplace' + (fresh ? '?fresh=1' : ''));
    const on = new Set(b.plugins);
    const usable = market.plugins.filter((p) => p.installed && p.kind !== 'claude');
    const known = market.plugins.filter((p) => p.kind === 'claude');
    // Everything connected on the Claude account, plus catalog connectors not connected yet.
    const conns = [...market.connectors.map((c) => ({ ...c, p: known.find((k) => k.connector?.name === c.name) })),
        ...known.filter((k) => !k.connector).map((k) => ({ name: k.name, status: 'not connected', p: k }))];
    const connIcon = (c) => c.p ? pluginIcon(c.p, 34) : `<span class="p-icon" style="width:34px;height:34px;background:#d97757">${esc(c.name[0])}</span>`;
    const el = modal(`<div class="modal-head"><h2>Connectors</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div>
    <p class="muted">Tools ${esc(b.name)} can use. Risky actions (send, delete, pay) still ask you first.</p>
    <h3>Claude connectors</h3>
    <p class="muted">${['openai', 'gemini', 'grok'].includes(b.provider) ? `<b>${esc(b.name)} can’t use these while it runs on ${esc({ openai: 'ChatGPT', gemini: 'Gemini', grok: 'Grok' }[b.provider])}.</b> ` : ''}From your Claude account, shared by every Claude bot. Manage them at <a href="https://claude.ai/settings/connectors" target="_blank" rel="noopener">claude.ai/settings/connectors</a>. <button class="link" data-refresh>Refresh</button></p>
    <div class="stack-list">${conns.map((c) => `<div class="toggle-row">${connIcon(c)}<span class="m-text"><b>${esc(c.name)}</b><span>${c.status === 'connected' ? 'Connected · available to every Claude bot' : esc(c.status[0].toUpperCase() + c.status.slice(1))}</span></span>
      ${c.status === 'connected' ? `<span class="pill-ok">${ICON.check}</span>` : '<a class="btn small" href="https://claude.ai/settings/connectors" target="_blank" rel="noopener">Connect</a>'}</div>`).join('')}</div>
    <h3>Nimbus plugins</h3>
    <div class="stack-list">${usable.length ? usable.map((p) => `<label class="toggle-row">${pluginIcon(p, 34)}<span class="m-text"><b>${esc(p.name)}</b><span>${esc(p.desc)}</span></span>
      <input type="checkbox" class="switch" data-plugin="${p.id}" ${on.has(p.id) ? 'checked' : ''}></label>`).join('') : '<p class="muted">None installed yet. Browse plugins to add GitHub, Browser, Notion and more.</p>'}</div>
    <div class="modal-foot"><button class="btn left" data-browse>${ICON.grid} Browse plugins</button><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save</button></div>`, { wide: true });
    el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-close]'))
            return closeModal();
        if (e.target.closest('[data-refresh]')) {
            toast('Checking your Claude connectors…');
            return botPluginsModal(b, true);
        }
        if (e.target.closest('[data-browse]'))
            return marketModal('plugins');
        if (e.target.closest('[data-save]')) {
            const plugins = [...el.querySelectorAll('[data-plugin]')].filter((i) => i.checked).map((i) => i.dataset.plugin);
            await api(`/api/bots/${b.id}/plugins`, { method: 'PUT', body: { plugins } });
            closeModal();
            await refreshState();
            renderMain();
            toast('Plugins saved. They apply from the next task.');
        }
    });
}
// Language: the app's screens (this device) and what bots reply in (whole server). What dictation listens for: dictationModal.
async function languageModal() {
    const cur = await api('/api/language').catch(() => ({ reply: '' }));
    const ui = uiLang();
    const opts = (sel, first) => first + LANGS.filter(([c]) => c).map(([c, n]) => `<option value="${c}" ${sel === c ? 'selected' : ''}>${esc(n)} (${LANG_NAMES[c]})</option>`).join('');
    const el = modal(`
    <div class="modal-head"><h2>Language</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div>
    <label class="field">App language (this device)<select id="lg-ui">${LANGS.map(([c, n]) => `<option value="${c}" ${ui === c ? 'selected' : ''}>${esc(n)}${c ? ` (${LANG_NAMES[c]})` : ''}</option>`).join('')}</select>
      <span class="hint">Menus, buttons and settings. Translated on your server, so the first look at each screen may show English for a moment.</span></label>
    <label class="field">Bots reply in<select id="lg-reply">${opts(Object.entries(LANG_NAMES).find(([, n]) => n === cur.reply)?.[0] || '', '<option value="">The language you write in</option>')}</select>
      <span class="hint">Applies to every bot.</span></label>
    <div class="modal-foot"><button class="btn" data-close>Cancel</button><button class="btn primary" id="lg-save">Save</button></div>`);
    $('#lg-save', el).onclick = async () => {
        const code = $('#lg-reply', el).value;
        try {
            await api('/api/language', { method: 'PUT', body: { reply: code ? LANG_NAMES[code] : '' } });
        }
        catch (err) {
            return toast(err.message);
        }
        const next = $('#lg-ui', el).value;
        if (next !== ui)
            return setUiLang(next);
        closeModal();
        toast('Saved');
    };
}
// Dictation: which speech engine turns talking into text, and the language it listens for (whole server; voice chat too).
async function dictationModal() {
    let cur;
    try {
        cur = await api('/api/language');
    }
    catch (err) {
        return toast(err.message);
    }
    const state = (id) => !cur[id] ? 'Not installed' : cur.running[id] ? 'Running' : id === 'whisper' || (cur.engine === id && cur.parakeetSpeaks) ? 'Starting or stopped' : 'Installed';
    const option = (id, name, text) => `<label class="engine"><input type="radio" name="dc-engine" value="${id}" ${(cur.engine || 'whisper') === id ? 'checked' : ''} ${cur[id] ? '' : 'disabled'}>
      <span><b class="no-i18n">${name}</b><em class="${cur.running[id] ? 'on' : ''}">${state(id)}</em><small>${text}</small></span></label>`;
    const toggle = (id, name, text, on, off = false) => `<label class="toggle-row"><span class="m-text"><b>${name}</b><span>${text}</span></span><input type="checkbox" class="switch" id="${id}" ${on ? 'checked' : ''} ${off ? 'disabled' : ''}></label>`;
    const checked = (id) => $('#' + id, el).checked;
    const el = modal(`
    <div class="modal-head"><h2>Dictation</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div>
    <p class="muted">For the mic button and voice chat, on every device. Both engines run on your server, so your voice stays there.</p>
    <div class="stack-list" style="gap:16px">
    <fieldset class="engines"><legend>Speech engine</legend>
      ${option('parakeet', 'Parakeet', cur.parakeet ? 'Faster, and more accurate on clear speech. English and most European languages. Whisper steps in when it misses something.' : 'Faster, and more accurate on clear speech. To add it, run bin/install-parakeet.sh on the server (a 669 MB download).')}
      ${option('whisper', 'Whisper', 'The standard engine. Slower, but knows many more languages.')}
    </fieldset>
    <label class="field">Language to listen for<select id="dc-speech"><option value="">English only (fastest)</option><option value="auto" ${cur.speech === 'auto' ? 'selected' : ''}>Any language (detects it)</option>${LANGS.filter(([c]) => c && c !== 'en').map(([c, n]) => `<option value="${c}" ${cur.speech === c ? 'selected' : ''}>${esc(n)} (${LANG_NAMES[c]})</option>`).join('')}</select>
      <span class="hint">${cur.multilingual ? 'Picking one language is more accurate than “Any language”.' : 'Other languages need the multilingual speech model on the server (ggml-small.bin).'}${cur.engine === 'parakeet' && !cur.parakeetSpeaks ? ' Whisper is used for this choice, because Parakeet can’t be set to it.' : ''}</span></label>
    ${toggle('dc-live', 'Live words', cur.live ? `Show words as you say them, with a streaming model. The speech engine above still writes the final text.${cur.speech ? ' English only, so it isn’t used with this language.' : ''}` : 'Shows words as you say them, in English, for less work. To add it, run bin/install-live-words.sh on the server (an 800 MB download).', cur.live && cur.liveOn, !cur.live)}
    <label class="field">Your words<textarea id="dc-words" rows="5" spellcheck="false" placeholder="Proxmox&#10;Tailscale: tail scale, tale scale">${esc(cur.words)}</textarea>
      <span class="hint">Names and terms that get misheard, one on each line. After a colon you can list what Nimbus writes instead.</span></label>
    ${toggle('dc-fillers', 'Leave out “um” and “uh”', 'Drops the sounds between words.', cur.fillers)}
    ${toggle('dc-tidy', 'Clean up with AI', S.data.localOnly ? 'Your local model fixes punctuation and self-corrections when you finish. Takes a few seconds.' : 'Claude Haiku fixes punctuation and self-corrections when you finish. Takes a few seconds and uses a little of your Claude plan. The text is sent to Claude, never the sound.', cur.tidy)}
    </div>
    <div class="modal-foot"><button class="btn primary" id="dc-save">Save</button></div>`);
    $('#dc-save', el).onclick = async (e) => {
        const save = e.currentTarget, picked = $('input[name="dc-engine"]:checked', el);
        save.disabled = true;
        try {
            await api('/api/language', { method: 'PUT', body: { speech: $('#dc-speech', el).value, engine: picked?.value === 'parakeet' ? 'parakeet' : '',
                    words: $('#dc-words', el).value, fillers: checked('dc-fillers'), tidy: checked('dc-tidy'), ...(cur.live ? { live: checked('dc-live') } : {}) } });
        }
        catch (err) {
            save.disabled = false;
            return toast(err.message);
        }
        toast('Saved');
        setTimeout(() => { if (save.isConnected)
            dictationModal(); }, 2500); // the engine has loaded by then: show its new state
    };
}
function appearanceModal() {
    const p = getPrefs();
    const ACCENTS = ['#3b82f6', '#7c5cf5', '#e84fa0', '#e2475f', '#f08a3c', '#f5c542', '#1f9d6b', '#3fb6a8', '#22d3ee'];
    const save = () => { const { mode, ...rest } = p; try {
        localStorage.setItem('nimbus.appearance', JSON.stringify(rest));
    }
    catch { } applyTheme(); draw(); };
    const el = modal('<div id="ap"></div>', { wide: true });
    // A theme card is a tiny mock of the app in that theme's colors.
    const card = (id, th, attr) => {
        const v = th.vars || {};
        const bg = v.bg || (th.scheme === 'dark' ? '#0e0e0f' : '#ffffff'), side = v.side || (th.scheme === 'dark' ? '#161617' : '#f6f6f7'), bub = v.bubble || (th.scheme === 'dark' ? '#232326' : '#f0f0f2'), user = v.user || (th.scheme === 'dark' ? '#e9e9ec' : '#151517'), text = v.text || (th.scheme === 'dark' ? '#ececee' : '#151517');
        return `<button class="theme-card" ${attr}="${id}" aria-pressed="${(attr === 'data-theme-pick' ? p.theme : attr === 'data-dark-pick' ? (p.darkTheme || 'dark') : (p.lightTheme || 'light')) === id}">
      <span class="tc-mock" style="background:${bg}"><i style="background:${side}"></i><b style="background:${bub}"></b><b style="background:${user};margin-left:auto"></b><u style="background:${th.accent}"></u></span>
      <span class="tc-name" style="color:inherit">${esc(th.name)}</span></button>`;
    };
    const list = (filter, attr) => Object.entries(THEMES).filter(([, th]) => !filter || th.scheme === filter).map(([id, th]) => card(id, th, attr)).join('');
    const draw = () => {
        $('#ap', el).innerHTML = `<div class="stack-list" style="gap:18px">
      <div class="modal-head"><h2>Appearance</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div>
      <label class="toggle-row"><span class="m-text"><b>Match my device</b><span>Switch between a dark and a light theme with your device’s setting.</span></span>
        <input type="checkbox" class="switch" id="ap-system" ${p.theme === 'system' ? 'checked' : ''}></label>
      ${p.theme === 'system'
            ? `<div class="field">Dark theme<div class="theme-grid">${list('dark', 'data-dark-pick')}</div></div>
           <div class="field">Light theme<div class="theme-grid">${list('light', 'data-light-pick')}</div></div>`
            : `<div class="field">Theme<div class="theme-grid">${list(null, 'data-theme-pick')}</div></div>`}
      <div class="field">Accent<div class="swatches">
        <button class="btn small ${p.accent ? '' : 'primary'}" data-accent="">Theme’s own</button>
        ${ACCENTS.map((c) => `<button class="swatch" data-accent="${c}" style="background:${c}" aria-pressed="${p.accent === c}" aria-label="Accent ${c}"></button>`).join('')}
        <label class="swatch custom" title="Any color" aria-pressed="${!!p.accent && !ACCENTS.includes(p.accent)}"><input type="color" id="ap-accent" value="${esc(p.accent || '#3b82f6')}" aria-label="Custom accent"></label></div></div>
      <div class="modal-foot"><button class="btn primary" data-close>Done</button></div></div>`;
    };
    draw();
    el.addEventListener('change', (e) => {
        if (e.target.id === 'ap-system') {
            p.theme = e.target.checked ? 'system' : (resolveThemeId(p) || 'dark');
            save();
        }
    });
    el.addEventListener('input', (e) => { if (e.target.id === 'ap-accent') {
        p.accent = e.target.value;
        const { mode, ...rest } = p;
        try {
            localStorage.setItem('nimbus.appearance', JSON.stringify(rest));
        }
        catch { }
        applyTheme();
    } });
    el.addEventListener('click', (e) => {
        const t = e.target.closest('button');
        if (!t)
            return;
        if (t.dataset.close !== undefined)
            return closeModal();
        if (t.dataset.themePick)
            p.theme = t.dataset.themePick;
        else if (t.dataset.darkPick)
            p.darkTheme = t.dataset.darkPick;
        else if (t.dataset.lightPick)
            p.lightTheme = t.dataset.lightPick;
        else if (t.dataset.accent !== undefined)
            p.accent = t.dataset.accent || null;
        else
            return;
        save();
    });
    // Turning "match my device" off keeps whichever theme is showing right now.
    function resolveThemeId(pr) {
        const dark = matchMedia('(prefers-color-scheme: dark)').matches;
        return dark ? (pr.darkTheme || 'dark') : (pr.lightTheme || 'light');
    }
}
// ---------- the Claude account the bots use ----------
// Either the server's own Claude Code login, or a token from `claude setup-token` pasted here (stored
// encrypted; it takes priority). Handy for switching accounts without a terminal on the server.
// ChatGPT (Codex CLI) and Google (Antigravity CLI) plans: sign in from here, the CLI keeps the login (signin.js on the server).
const PROVIDER_NAMES = { openai: 'ChatGPT plan (OpenAI)', gemini: 'Google plan (Gemini)', grok: 'Grok plan' };
export function providerModal(id) {
    const el = modal(`<div class="modal-head"><h2>${PROVIDER_NAMES[id] || 'Provider'}</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div><div class="prov-body"><p class="muted">Loading…</p></div>`);
    const box = el.querySelector('.prov-body');
    const api2 = (suffix = '', opts) => api(`/api/providers/${id}/signin${suffix}`, opts);
    const note = id === 'openai'
        ? 'Uses your ChatGPT plan through the Codex CLI. Bots set to OpenAI run in their own folder.'
        : id === 'grok' ? 'Uses your Grok plan through the Grok CLI. Bots set to Grok always run in the sandbox, in their own folder.'
            : 'Uses your Google plan through the Antigravity CLI. Bots set to Gemini run in their own folder.';
    let timer = null, last = '';
    // Gemini: one screen with every step. Step 2's box is live once the CLI asks for the code.
    const geminiSteps = (s, ready) => `<ol class="steps-list">
      <li><a class="btn primary" href="${esc(s.url || '#')}" target="_blank" rel="noopener"${s.url ? '' : ' aria-disabled="true"'}>Open Google sign-in ↗</a><br><span class="muted small">Opens in a new tab. Choose your Google account and allow access.</span></li>
      <li>Google then shows an <strong>authorization code</strong>. Copy it and paste it here:
        <div class="row" style="margin-top:6px"><input id="pv-code" autocomplete="off" placeholder="${ready ? 'Paste the authorization code' : 'Getting ready…'}" aria-label="Authorization code"${ready ? '' : ' disabled'}><button class="btn primary" data-act="send"${ready ? '' : ' disabled'}>Finish sign-in</button></div></li>
      <li class="muted">That's it: this window shows ✅ when you're signed in.</li></ol>`;
    function draw(s) {
        // Only redraw when something changed, so a polled refresh never wipes a code being pasted.
        const sig = JSON.stringify([s.signedIn, s.status, s.url, s.code, s.message]);
        if (sig === last)
            return;
        last = sig;
        if (s.signedIn && s.status !== 'starting' && s.status !== 'checking' && s.status !== 'waiting' && s.status !== 'code') {
            box.innerHTML = `<p>✅ Signed in. Bots set to this provider can run.</p><p class="muted small">${note}</p><div class="row"><button class="btn ghost" data-act="again">Sign in again</button><button class="btn danger" data-act="out">Disconnect</button></div>`;
            return;
        }
        let body = '';
        if (s.status === 'waiting' && s.url) {
            body = id === 'openai'
                ? `<ol class="steps-list"><li>Open <a href="${esc(s.url)}" target="_blank" rel="noopener">the sign-in page</a> and sign in with your ChatGPT account.</li><li>Enter this code: <code class="prov-code">${esc(s.code || '…')}</code></li></ol><p class="muted small">Waiting for you to finish on that page…</p>`
                : id === 'grok' ? `<ol class="steps-list"><li>Open <a href="${esc(s.url)}" target="_blank" rel="noopener">the sign-in page</a> and sign in with your Grok account.</li>${s.code ? `<li>Check that the page shows this code, then confirm: <code class="prov-code">${esc(s.code)}</code></li>` : ''}</ol><p class="muted small">Waiting for you to finish on that page…</p>`
                    : geminiSteps(s, false);
        }
        else if (s.status === 'code') {
            body = geminiSteps(s, true);
        }
        else if (s.status === 'checking') {
            body = '<p class="muted">Checking the code with Google…</p>';
        }
        else if (s.status === 'starting') {
            body = '<p class="muted">Starting the sign-in…</p>';
        }
        else {
            body = `${s.status === 'failed' ? `<p class="warn">Sign-in didn’t finish: ${esc(s.message)}</p><p class="muted small">Click Sign in to get a fresh link and code; each code works once.</p>` : '<p>Not signed in yet.</p>'}<div class="row"><button class="btn primary" data-act="start">Sign in</button></div>`;
        }
        box.innerHTML = body + `<p class="muted small">${note}</p>${s.status === 'idle' || s.status === 'done' || s.status === 'failed' ? '' : '<div class="row"><button class="btn ghost" data-act="cancel">Cancel</button></div>'}`;
    }
    async function load(call) {
        try {
            draw(await call());
        }
        catch (e) {
            box.innerHTML = `<p class="warn">${esc(e.message)}</p>`;
        }
    }
    async function disconnect() {
        const used = S.data.bots.filter((b) => b.provider === id).map((b) => b.name), claude = (S.data.claude?.mode || 'none') !== 'none';
        const what = !used.length ? 'No bot uses it.' : claude ? `${used.join(', ')} will use Claude instead.` : `${used.join(', ')} can’t answer until you pick another provider.`;
        if (!await askConfirm(`Disconnect ${PROVIDER_NAMES[id]}? Nimbus signs out of it on this server. ${what}`, { ok: 'Disconnect' }))
            return providerModal(id);
        try {
            await api(`/api/providers/${id}/login`, { method: 'DELETE' });
            toast(`${PROVIDER_NAMES[id]} disconnected`);
        }
        catch (e) {
            toast(e.message);
        }
        forgetProvModels(id);
        await refreshState();
        providerModal(id);
    }
    const act = { start: () => api2('', { method: 'POST' }), again: () => api2('', { method: 'POST' }),
        cancel: () => api2('', { method: 'DELETE' }),
        send: () => { last = ''; return api2('/code', { method: 'POST', body: { code: el.querySelector('#pv-code')?.value || '' } }); } };
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'pv-code')
        load(act.send); });
    el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (b?.dataset.act === 'out')
            return void disconnect();
        if (b && act[b.dataset.act])
            load(act[b.dataset.act]);
    });
    load(() => api2());
    // Watch while the window is open: the login finishes in the other tab.
    timer = setInterval(() => { if (!el.isConnected)
        return clearInterval(timer); load(() => api2()); }, 2500);
}
// Settings → Accounts → Local model host: an Anthropic-compatible server (e.g. PolyStrata) that runs bots instead of Claude.
// The server finds hosts on this PC and the local network (localhost.js) and uses one only while it is up.
function localModelModal({ setup = false } = {}) {
    const el = modal(`<div class="modal-head"><h2>Local model host</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div>
    <p class="lm-status">Loading…</p>
    <section class="lm-setup pc-settings">
      <div class="pc-box">
        <div class="pc-row"><strong class="pc-fill">Set up a model</strong><button class="btn small" data-lm-setup-refresh>Refresh</button></div>
        <p class="muted small">Pick the app and the computer. Nimbus installs it, downloads a model that can use tools, starts it and connects it. The first download can take a while.</p>
        <div class="lm-runtimes" data-lm-runtimes></div>
        <div class="pc-row lm-actions">
          <select aria-label="Computer to run the model" class="pc-fill" data-lm-where><option value="server">This server</option></select>
          <select aria-label="Model to download" class="pc-fill" data-lm-setup-model><option value="">Loading models…</option></select>
        </div>
        <p class="muted small" data-lm-hw></p>
        <p class="muted small" data-lm-plan></p>
        <pre class="lm-cmd" data-lm-cmd hidden></pre>
        <div class="row" style="gap:8px;margin-top:8px">
          <button class="btn primary" data-lm-setup-go>Set up</button>
          <button class="btn" data-lm-setup-copy hidden>Copy command</button>
        </div>
        <small data-lm-setup-info role="status"></small>
      </div>
    </section>
    <label class="toggle-row lm-only"><span class="p-icon" style="width:34px;height:34px;background:#1f5b46">${ICON.lock}</span>
      <span class="m-text"><b>Local models only</b><span class="lm-only-note">No bot or helper uses a cloud model. No Claude account needed.</span></span>
      <input type="checkbox" class="switch" id="lm-only" disabled></label>
    <div class="lm-only-more" hidden></div>
    <section class="lm-control pc-settings" hidden>
      <div class="pc-box">
        <div class="pc-row"><strong class="pc-fill">Start and stop the model</strong><button class="btn small" data-lm-refresh>Refresh</button></div>
        <div class="pc-row lm-actions">
          <select aria-label="Computer running the model" class="pc-fill" data-lm-pc></select>
          <button class="btn primary" data-lm-start disabled>Start host</button>
          <button class="btn" data-lm-stop disabled>Stop host</button>
        </div>
        <small data-lm-info role="status">Checking linked PCs…</small>
        <details><summary>Set up host control</summary>
          <ol><li>Install the latest Windows client on the model PC and link it in Settings → Your PC.</li>
          <li>Open the Nimbus app on that PC and go to <b>Settings → Your PC</b>. Press <b>Choose…</b> next to Model launcher and select your shortcut, batch file or executable. Setup writes this for you when it can.</li>
          <li>Keep Nimbus running with PC access on. Use the PC’s LAN IP or computer name as the saved host address.</li></ol>
          <p>Close any manually started model once before using Start host. Stop host ends only the launcher and processes Nimbus started, leaving Windows on.</p>
        </details>
      </div>
    </section>
    <section class="lm-control lm-switch pc-settings" hidden>
      <div class="pc-box">
        <strong>Model on the host</strong>
        <div class="pc-row lm-actions">
          <select aria-label="Model to load on the host" class="pc-fill" data-lm-model></select>
          <button class="btn primary" data-lm-switch disabled>Switch</button>
        </div>
        <small data-lm-switch-info role="status"></small>
      </div>
    </section>
    <div class="lm-monitor"></div>
    <details class="lm-connect lm-options" hidden><summary>Model settings</summary>
      <p class="muted small">How your bots use the model. Leave a box empty for the default. Changes apply from the next message, on every local bot.</p>
      <form novalidate>
        <div class="lm-opt-grid">
          <label class="field">Thinking<select name="thinking"><option value="">Default</option><option value="off">Off (faster)</option><option value="limit">Limited</option></select><small>Reasoning before it answers.</small></label>
          <label class="field" data-lm-think hidden>Thinking limit<input name="thinkingTokens" inputmode="numeric" placeholder="e.g. 2000"><small>Tokens it may think for.</small></label>
          <label class="field">Temperature<input name="temperature" inputmode="decimal" placeholder="Default"><small>0 to 2. Lower is steadier, higher is more varied.</small></label>
          <label class="field">Top P<input name="top_p" inputmode="decimal" placeholder="Default"><small>0.01 to 1. Lower keeps to likelier words.</small></label>
          <label class="field">Top K<input name="top_k" inputmode="numeric" placeholder="Default"><small>1 to 1000. How many words it picks from.</small></label>
          <label class="field">Context limit<input name="context" inputmode="numeric" placeholder="All the host has"><small data-lm-ctx></small></label>
          <label class="field">Longest reply<input name="reply" inputmode="numeric" placeholder="Automatic"><small>In tokens, at most half the context.</small></label>
        </div>
        <p class="muted small" data-lm-fixed></p>
        <div class="row" style="gap:8px"><button class="btn primary" type="submit" disabled>Save</button><button class="btn" type="button" data-lm-reset>Reset to defaults</button></div>
      </form>
    </details>
    <details class="lm-connect" data-lm-connect><summary>Connect a host</summary>
      <p class="muted small">Run AI models on your own computer (for example with PolyStrata) and Nimbus bots set to <b>Local model host</b> use it.
        Bots set to Claude are never moved. <a href="#help/local-models" data-help="local-models">Read the guide</a></p>
      <details class="lm-apps"><summary>Using Ollama, LM Studio, llama.cpp or vLLM?</summary>
        <dl>
          <dt>Ollama <span class="muted">0.14 or newer · port 11434</span></dt><dd>Set <code>OLLAMA_HOST=0.0.0.0</code> and <code>OLLAMA_CONTEXT_LENGTH=32768</code>, restart Ollama, then <code>ollama pull qwen3-coder</code>.</dd>
          <dt>LM Studio <span class="muted">0.4.1 or newer · port 1234</span></dt><dd>Developer tab → start the server and turn on <b>Serve on Local Network</b>. Load a model with a context of 32768 or more.</dd>
          <dt>llama.cpp <span class="muted">2026 builds · port 8080</span></dt><dd><code>llama-server -m model.gguf --host 0.0.0.0 -c 32768 --jinja</code></dd>
          <dt>vLLM <span class="muted">port 8000</span></dt><dd><code>vllm serve &lt;model&gt; --host 0.0.0.0 --max-model-len 32768</code></dd>
          <dt>PolyStrata, LiteLLM <span class="muted">port 8080 / 4000</span></dt><dd>Make it listen on the network, and paste its API key below if it has one.</dd>
        </dl>
      </details>
      <ol class="lm-steps">
        <li><b>Pick the host</b>
          <div class="lm-hosts"></div>
          <div class="row" style="gap:8px;align-items:center;margin-top:6px"><input id="cl-local" placeholder="Or type its address, e.g. http://10.0.0.50:8080" style="flex:1"><button class="btn" data-scan>Scan again</button></div></li>
        <li><b>API key</b> <span class="muted small lm-keyhint">only if the host asks for one</span>
          <input id="lm-key" type="password" autocomplete="off" placeholder="Paste the key from the host’s settings"></li>
        <li><b>Test it</b>
          <div class="row" style="gap:8px;margin-top:4px"><button class="btn" data-test>Test connection</button><button class="btn primary" data-save disabled>Save and use</button></div>
          <ul class="lm-check"></ul></li>
      </ol>
    </details>
    <label class="check"><input type="checkbox" id="lm-auto"> If the saved host is down, use another working host found on the network</label>
    <p class="muted small lm-fallback"></p>
    <div class="modal-foot"><button class="btn left" data-clear>Disconnect</button><button class="btn" data-close>Close</button></div>`);
    const stopMon = mountMonitor($('.lm-monitor', el), { api, esc });
    new MutationObserver((_, o) => { if (!el.isConnected) {
        stopMon();
        o.disconnect();
    } }).observe(document.body, { childList: true, subtree: true });
    const input = $('#cl-local', el), keyIn = $('#lm-key', el), auto = $('#lm-auto', el), st = $('.lm-status', el), list = $('.lm-hosts', el);
    const box = $('[data-lm-connect]', el), checks = $('.lm-check', el), saveBtn = $('[data-save]', el);
    let polling = null, last = null, tested = '';
    const control = $('.lm-control', el), picker = $('[data-lm-pc]', el), note = $('[data-lm-info]', el);
    const start = $('[data-lm-start]', el), stop = $('[data-lm-stop]', el);
    let devices = [], sending = false;
    const serverPc = () => ({ id: 'server', name: 'This server', online: true, modelControl: last?.managed || '' });
    function modelButtons() {
        const id = picker.value;
        const pc = id === 'server' ? serverPc() : devices.find(p => String(p.id) === id);
        const ready = pc?.online && pc.modelControl === 'ready';
        const running = pc?.online && pc.modelControl === 'running';
        start.disabled = sending || !ready || last?.configuredUp || last?.keyRejected;
        stop.disabled = sending || !running;
        picker.disabled = sending;
        if (sending)
            return;
        note.textContent = !pc ? 'Set up a model above, or link the Windows model PC.'
            : id !== 'server' && !pc.online ? 'Open Nimbus on the model PC and resume PC access.'
                : id !== 'server' && !pc.modelControl ? 'Update the Windows client on this PC to enable host controls.'
                    : pc.modelControl === 'setup' ? 'Choose its launcher in the Nimbus app on this PC: Settings → Your PC.'
                        : running ? (last?.configuredUp ? 'Running under Nimbus.' : 'Launcher running. The model may still be loading.')
                            : last?.configuredUp || last?.keyRejected ? 'This host is already responding outside Nimbus. Stop it before switching to Nimbus control.'
                                : 'Ready to start the model on the selected computer.';
    }
    async function refreshDevices() {
        if (!el.isConnected || control.hidden || sending)
            return;
        try {
            const { pcs } = await api('/api/pc');
            if (sending)
                return;
            const selected = picker.value || localStorage.lmPc;
            const opts = [...(last?.managed ? [new Option('This server', 'server')] : []), ...pcs.map(p => new Option(p.name, p.id))];
            if (JSON.stringify([last?.managed, ...pcs.map(p => [p.id, p.name])]) !== JSON.stringify([last?.managed, ...devices.map(p => [p.id, p.name])]) || !picker.options.length) {
                picker.replaceChildren(...(opts.length ? opts : [new Option('No computer yet', '')]));
                if ([...picker.options].some(o => o.value === selected))
                    picker.value = selected;
            }
            devices = pcs;
            modelButtons();
        }
        catch (e) {
            note.textContent = e.message;
            start.disabled = stop.disabled = true;
        }
    }
    // Guided setup: pick a runtime and a computer, then Nimbus installs and connects it.
    const runtimesEl = $('[data-lm-runtimes]', el), whereEl = $('[data-lm-where]', el), modelEl = $('[data-lm-setup-model]', el);
    const hwEl = $('[data-lm-hw]', el), planEl = $('[data-lm-plan]', el), cmdEl = $('[data-lm-cmd]', el), setupInfo = $('[data-lm-setup-info]', el);
    const setupGo = $('[data-lm-setup-go]', el), setupCopy = $('[data-lm-setup-copy]', el);
    let setupState = null, setupPick = 'ollama', setupTimer = null, setupBusy = false;
    function drawSetup() {
        if (!setupState)
            return;
        const hw = setupState.hardware, pcs = setupState.pcs || [];
        runtimesEl.innerHTML = setupState.runtimes.map((r) => `<label class="lm-host"><input type="radio" name="lm-runtime" value="${esc(r.id)}" ${r.id === setupPick ? 'checked' : ''}><span><b>${esc(r.name)}</b> <span class="muted">${esc(r.blurb)}</span></span></label>`).join('');
        const where = whereEl.value || 'server';
        whereEl.replaceChildren(new Option('This server', 'server'), ...pcs.map((p) => new Option(`${p.name}${p.online ? '' : ' (offline)'}`, String(p.id))));
        whereEl.value = [...whereEl.options].some((o) => o.value === where) ? where : 'server';
        modelEl.replaceChildren(...(setupState.models || []).map((m) => new Option(`${m.name} · about ${m.diskGb} GB`, m.id)));
        const plan = setupState.runtimes.find((r) => r.id === setupPick)?.plan;
        const keepModel = modelEl.dataset.touched ? modelEl.value : '';
        if (plan && [...modelEl.options].some((o) => o.value === (keepModel || plan.model)))
            modelEl.value = keepModel || plan.model;
        const chosen = (setupState.models || []).find((m) => m.id === modelEl.value);
        const gpu = whereEl.value === 'server' ? (hw.gpu ? `${hw.gpu}, ${hw.vramGb} GB` : 'no NVIDIA card') : (pcs.find((p) => String(p.id) === whereEl.value)?.gpu ? `${pcs.find((p) => String(p.id) === whereEl.value).gpu.name}` : 'GPU unknown until the Windows app reports it');
        hwEl.textContent = whereEl.value === 'server'
            ? `${hw.ramGb} GB RAM · ${hw.diskGb} GB free · ${gpu}`
            : `Linked PC · ${gpu}. Setup asks for permission on that PC.`;
        planEl.textContent = plan ? `${chosen?.name || plan.modelName}, ${Math.round(plan.context / 1024)}K context, port ${plan.port}. ${plan.warn.join(' ')} ${plan.ok ? '' : plan.reason}` : '';
        const vllm = setupPick === 'vllm';
        cmdEl.hidden = !vllm;
        setupCopy.hidden = !vllm;
        if (vllm)
            cmdEl.textContent = plan?.command || '';
        setupGo.textContent = vllm ? 'I’ve started it' : 'Set up';
        setupGo.disabled = setupBusy || setupState.job?.status === 'running' || (!vllm && plan && !plan.ok);
        const job = setupState.job;
        setupInfo.textContent = job ? (job.status === 'running' ? job.step : job.status === 'ok' ? `Ready at ${job.url}` : job.error || job.step) : '';
        if (job?.status === 'running')
            setupTimer = setTimeout(loadSetup, 1500);
        if (job?.status === 'ok')
            load();
    }
    async function loadSetup() {
        clearTimeout(setupTimer);
        const q = new URLSearchParams();
        if (whereEl.value)
            q.set('where', whereEl.value);
        if (modelEl.dataset.touched && modelEl.value)
            q.set('model', modelEl.value);
        try {
            setupState = await api('/api/local-models/setup' + (q.size ? `?${q}` : ''));
            if (el.isConnected)
                drawSetup();
        }
        catch (e) {
            setupInfo.textContent = e.message === 'not found' ? 'Setup is not available on this server yet. Restart Nimbus, then open Local model host again.' : e.message;
            if (!whereEl.options.length)
                whereEl.replaceChildren(new Option('This server', 'server'));
        }
    }
    runtimesEl.addEventListener('change', (e) => { const t = e.target; if (t.name === 'lm-runtime') {
        setupPick = t.value;
        modelEl.dataset.touched = '';
        loadSetup();
    } });
    whereEl.onchange = () => loadSetup();
    modelEl.onchange = () => { modelEl.dataset.touched = '1'; loadSetup(); };
    $('[data-lm-setup-refresh]', el).onclick = () => loadSetup();
    setupCopy.onclick = async () => { try {
        await navigator.clipboard.writeText(cmdEl.textContent);
        toast('Command copied');
    }
    catch {
        toast('Copy the command from the box');
    } };
    setupGo.onclick = async () => {
        if (setupBusy)
            return;
        const runtime = setupPick, where = whereEl.value || 'server', model = modelEl.value;
        if (runtime === 'vllm') {
            setupBusy = true;
            setupGo.disabled = true;
            setupInfo.textContent = 'Looking for vLLM…';
            try {
                const plan = setupState?.runtimes.find((r) => r.id === 'vllm')?.plan;
                const url = plan?.url || 'http://127.0.0.1:8000';
                const r = await api('/api/local-models/test', { method: 'POST', body: { url } });
                if (!r.ok)
                    throw new Error(r.steps?.at(-1)?.fix || r.steps?.at(-1)?.text || 'vLLM isn’t answering yet.');
                await save({ local_model_url: r.url }, 'Connected. Set a bot’s Provider to Local model host to use it.');
            }
            catch (e) {
                setupInfo.textContent = e.message;
            }
            finally {
                setupBusy = false;
                setupGo.disabled = false;
            }
            return;
        }
        if (!await askConfirm(`Set up ${setupState?.runtimes.find((r) => r.id === runtime)?.name || runtime} on ${where === 'server' ? 'this server' : 'the selected PC'}? This downloads software and a model.`, { ok: 'Set up' }))
            return;
        setupBusy = true;
        setupGo.disabled = true;
        try {
            setupState = { ...setupState, ...(await api('/api/local-models/setup', { method: 'POST', body: { runtime, where, model } })) };
            await loadSetup();
        }
        catch (e) {
            setupInfo.textContent = e.message;
        }
        finally {
            setupBusy = false;
        }
    };
    loadSetup();
    picker.onchange = () => { localStorage.lmPc = picker.value; modelButtons(); };
    $('[data-lm-refresh]', el).onclick = async () => {
        try {
            draw(await api('/api/local-models/check', { method: 'POST' }));
        }
        catch (err) {
            note.textContent = err.message;
        }
    };
    async function command(action) {
        if (sending || !last?.configured)
            return;
        const pc = picker.value, url = last.configured;
        if (action === 'stop' && !await askConfirm('Stop the model and its child processes? Active model requests will be interrupted.', { ok: 'Stop host' }))
            return;
        sending = true;
        modelButtons();
        note.textContent = action === 'start' ? 'Starting the model…' : 'Stopping the model…';
        try {
            await api('/api/local-models/control', { method: 'POST', body: { pc, action, url } });
            toast(action === 'start' ? 'Launcher started. The model may take a few minutes to load.' : 'Stop request delivered.');
            await load();
        }
        catch (e) {
            toast(e.message);
        }
        finally {
            sending = false;
            refreshDevices();
        }
    }
    start.onclick = () => command('start');
    stop.onclick = () => command('stop');
    // The host's installed models (PolyStrata): pick one and it is loaded in place of the one in memory.
    const swBox = $('.lm-switch', el), swPick = $('[data-lm-model]', el), swGo = $('[data-lm-switch]', el), swNote = $('[data-lm-switch-info]', el);
    let host = null, wasSwitching = '', swTimer = null, asking = false;
    function switchButtons() {
        const busy = asking || !!host?.switching, cur = host?.models.find((m) => m.current);
        swPick.disabled = busy;
        swGo.disabled = busy || !swPick.value || swPick.value === cur?.id;
    }
    async function loadModels() {
        clearTimeout(swTimer);
        let h;
        try {
            h = await api('/api/local-models/switch');
        }
        catch {
            h = null;
        } // an older server has no switcher
        if (!el.isConnected)
            return;
        if (h?.switching && !h.ok && host)
            h = { ...host, switching: h.switching, error: '' }; // the host may not answer while it loads
        const sig = (x) => JSON.stringify(x?.models.map((m) => [m.id, m.current, m.problem]));
        const cur = h?.models.find((m) => m.current), changed = sig(h) !== sig(host);
        host = h;
        swBox.hidden = !h?.ok;
        if (!h?.ok)
            return;
        if (changed) {
            const picked = swPick.value;
            swPick.replaceChildren(...h.models.map((m) => {
                const o = new Option(`${m.name}${m.context ? ` · ${Math.round(m.context / 1024)}K context` : ''}${m.current ? ' (in use)' : m.problem ? ' (can’t run)' : ''}`, m.id);
                o.disabled = !!m.problem;
                if (m.problem)
                    o.title = m.problem;
                return o;
            }));
            swPick.value = !wasSwitching && h.models.some((m) => m.id === picked && !m.problem) ? picked : cur?.id || '';
        }
        if (h.switching)
            swPick.value = h.switching;
        if (wasSwitching && !h.switching) {
            swPick.value = cur?.id || '';
            toast(h.error || `${cur?.name || 'The model'} is loaded`);
        }
        wasSwitching = h.switching;
        swNote.textContent = h.switching ? 'Switching… The host finishes running replies first, then loads the model. This can take a few minutes.'
            : h.error ? `The last switch failed: ${h.error}`
                : h.models.length < 2 ? 'Only one model is installed. Install more in PolyStrata to switch between them.'
                    : 'The host keeps one model in memory, so every bot on it uses the same one.';
        switchButtons();
        if (h.switching)
            swTimer = setTimeout(loadModels, 2000);
    }
    swPick.onchange = switchButtons;
    swGo.onclick = async () => {
        const to = host?.models.find((m) => m.id === swPick.value), url = host?.url;
        if (!to || asking)
            return;
        asking = true;
        switchButtons();
        try {
            const small = to.context && to.context < 32768 ? ' Its context is under 32K, which is too small for bots to work well.' : '';
            if (!await askConfirm(`Load ${to.name} on the host? Running replies finish first.${host.bots.length ? ` These bots move to it: ${host.bots.join(', ')}.` : ''}${small}`, { ok: 'Switch', danger: false }))
                return;
            await api('/api/local-models/switch', { method: 'POST', body: { url, model: to.id } });
            wasSwitching = to.id;
        }
        catch (e) {
            toast(e.message);
        }
        finally {
            asking = false;
            switchButtons();
            loadModels();
        }
    };
    // Model settings. A refresh never overwrites what is being typed.
    const opt = $('.lm-options', el), form = $('form', opt), optSave = $('[type=submit]', form);
    const fields = [...form.elements].filter((f) => f.name);
    let dirty = false;
    const showLimit = () => { $('[data-lm-think]', form).hidden = form.elements.namedItem('thinking').value !== 'limit'; };
    function drawOptions(s) {
        opt.hidden = !s.options || !(s.active || s.configured); // an older server has none
        if (opt.hidden)
            return;
        const have = s.loaded?.context;
        $('[data-lm-ctx]', form).textContent = have ? `In tokens. The host has ${have.toLocaleString()}; this can only lower it.` : 'In tokens, 16384 or more.';
        $('[data-lm-fixed]', form).textContent = 'The model’s full context and GPU use are set when the host starts it, so change those on the host.' + (s.loaded?.tip && have && have < 65536 ? ` For more context: ${s.loaded.tip}` : '');
        if (dirty)
            return;
        for (const f of fields)
            f.value = s.options[f.name] ?? '';
        showLimit();
        optSave.disabled = true;
    }
    async function saveOptions(body, msg) {
        optSave.disabled = true;
        try {
            const s = await api('/api/local-models/options', { method: 'PUT', body });
            dirty = false;
            draw(s);
            toast(msg);
        }
        catch (err) {
            optSave.disabled = !dirty;
            toast(err.message);
        }
    }
    form.addEventListener('input', () => { dirty = true; optSave.disabled = false; showLimit(); });
    form.addEventListener('submit', (e) => { e.preventDefault(); if (!optSave.disabled)
        saveOptions(Object.fromEntries(fields.map((f) => [f.name, f.value.trim()])), 'Model settings saved'); });
    $('[data-lm-reset]', form).onclick = () => saveOptions({}, 'Back to the defaults');
    const controlTimer = setInterval(() => {
        if (!el.isConnected)
            return clearInterval(controlTimer);
        if (!control.hidden && !sending)
            load();
    }, 8000);
    const fmtHost = (h) => `<b>${esc(h.kind || 'Model host')}</b> <code>${esc(h.url.replace(/^https?:\/\//, ''))}</code>
    <span class="muted">${h.model ? esc(h.model) : h.models?.[0] ? esc(h.models[0]) : ''}${h.context ? ` · ${Math.round(h.context / 1024)}K context` : ''}</span>
    ${h.tooOld || h.noAnthropic ? '<span class="lm-badge key">needs an update</span>' : h.needsKey ? '<span class="lm-badge key">needs a key</span>' : h.up ? '<span class="lm-badge ok">ready</span>' : ''}`;
    const only = $('#lm-only', el), more = $('.lm-only-more', el);
    function drawOnly(s) {
        const o = s.only;
        only.checked = o.on;
        only.disabled = false;
        $('.lm-fallback', el).textContent = o.on ? 'When your host is down, bots stop and say so. Nothing goes to a cloud model.'
            : 'Local bots run on the host only while it answers. When it’s down they use your Claude account.';
        more.hidden = !o.on;
        if (!o.on)
            return;
        const warn = s.configuredPublic ? 'Your saved host has a public internet address, so it isn’t used in this mode.'
            : o.cloudBots.length ? `Still set to a cloud model, so they won’t run: ${o.cloudBots.join(', ')}.` : '';
        more.innerHTML = `${warn ? `<p class="small">⚠ ${esc(warn)}</p>` : ''}
      <p class="muted small">${o.model ? `Bots without a model of their own, and the helpers, use <code>${esc(o.model)}</code>.` : 'No model to use yet.'}
        ${o.sees === false ? ' It can’t see images, so image tags are off.' : ''} Making images needs ChatGPT, so it’s off. Bots can still open websites.</p>
      <label class="check"><input type="checkbox" id="lm-smart" ${o.smartApprove ? 'checked' : ''}> Let this model decide on commands in Smart auto-approve. Small models make mistakes; off means those commands ask you.</label>`;
    }
    only.addEventListener('change', async () => {
        const on = only.checked, names = last?.only.cloudBots || [];
        if (on && !await askConfirm(`Turn on Local models only?${names.length ? ` These bots move to your local host: ${names.join(', ')}. They go back to what they were when you turn this off.` : ''} Cloud tasks running now are stopped.`, { ok: 'Turn on' })) {
            only.checked = false;
            return;
        }
        try {
            draw(await api('/api/local-models/only', { method: 'PUT', body: { on } }));
            toast(on ? 'Local models only is on' : 'Local models only is off');
        }
        catch (err) {
            toast(err.message);
            load();
        }
    });
    more.addEventListener('change', async (e) => {
        if (e.target.id !== 'lm-smart')
            return;
        try {
            draw(await api('/api/local-models/only', { method: 'PUT', body: { smartApprove: e.target.checked } }));
            toast('Saved');
        }
        catch (err) {
            toast(err.message);
            load();
        }
    });
    function draw(s) {
        last = s;
        drawOnly(s);
        drawOptions(s);
        control.hidden = !s.configured && !s.managed;
        if (!control.hidden)
            refreshDevices();
        if (!host?.switching)
            loadModels();
        st.innerHTML = s.active ? `✅ Connected: ${s.configuredHost ? esc(s.configuredHost.kind) + ' at ' : ''}<code>${esc(s.active)}</code>${s.active !== s.configured ? ' (found on the network)' : ''}`
            : s.configured && s.keyRejected ? `🔑 <code>${esc(s.configured)}</code> is on but ${s.hasKey ? 'turned down the API key' : 'wants an API key'}. Paste it below and test.`
                : s.configured && s.configuredUp === false ? `⚠ <code>${esc(s.configured)}</code> isn’t answering. ${s.only.on ? 'Bots can’t run' : 'Local bots use Claude'} until it’s back.`
                    : 'Not connected. Follow the steps below to use a model running on your own computer.';
        $('.lm-monitor', el).hidden = !s.active;
        if (!s.active && !s.configured || setup && !box.dataset.initialized)
            box.open = true;
        box.dataset.initialized = '1';
        if (!input.value && document.activeElement !== input)
            input.value = s.configured || '';
        keyIn.placeholder = s.hasKey ? 'Saved · paste to replace' : 'Paste the key from the host’s settings';
        auto.checked = s.auto;
        list.innerHTML = s.scanning ? '<p class="muted small">Looking on this computer and your network… (about 20 seconds)</p>'
            : !s.hosts.length ? `<p class="muted small">${s.scannedAt ? 'Nothing found on the usual ports (8080, 4000, 8000, 11434, 1234). Type the address below.' : 'Not scanned yet.'}</p>`
                : s.hosts.map((h) => `<label class="lm-host"><input type="radio" name="lm-host" value="${esc(h.url)}" ${trimUrl(input.value) === h.url ? 'checked' : ''}><span>${fmtHost(h)}</span></label>`).join('');
        const sel = s.hosts.find((h) => h.url === trimUrl(input.value));
        if (sel?.needsKey)
            $('.lm-keyhint', el).textContent = 'this host needs one';
        clearTimeout(polling);
        if (s.scanning)
            polling = setTimeout(load, 2000);
    }
    const trimUrl = (u) => { u = String(u || '').trim().replace(/\/+$/, ''); return u && !/^https?:\/\//i.test(u) ? 'http://' + u : u; };
    const load = () => api('/api/local-models').then(draw).catch((e) => { st.textContent = e.message; });
    async function save(body, msg) {
        try {
            await api('/api/settings', { method: 'PUT', body });
            draw(await api('/api/local-models/check', { method: 'POST' }));
            if (msg)
                toast(msg);
        }
        catch (err) {
            toast(err.message);
        }
    }
    async function doScan() {
        list.innerHTML = '<p class="muted small">Looking on this computer and your network… (about 20 seconds)</p>';
        try {
            draw(await api('/api/local-models/scan', { method: 'POST' }));
        }
        catch (err) {
            toast(err.message);
        }
    }
    async function test() {
        const url = trimUrl(input.value);
        if (!url) {
            input.focus();
            return toast('Pick a host or type its address');
        }
        saveBtn.disabled = true;
        tested = '';
        checks.innerHTML = '<li class="run">Testing… (sending a short message can take a minute while the model loads)</li>';
        try {
            const r = await api('/api/local-models/test', { method: 'POST', body: { url, key: keyIn.value.trim() } });
            checks.innerHTML = r.steps.map((x) => `<li class="${!x.ok ? 'bad' : x.warn ? 'warn' : 'ok'}">${esc(x.text)}${x.fix && (!x.ok || x.warn) ? `<span>${esc(x.fix)}</span>` : ''}</li>`).join('');
            if (r.ok) {
                tested = r.url;
                saveBtn.disabled = false;
                saveBtn.focus();
            }
        }
        catch (err) {
            checks.innerHTML = `<li class="bad">${esc(err.message)}</li>`;
        }
    }
    el.addEventListener('change', (e) => {
        if (e.target.name === 'lm-host') {
            input.value = e.target.value;
            checks.innerHTML = '';
            saveBtn.disabled = true;
            if (last)
                draw(last);
            keyIn.focus();
        }
    });
    input.addEventListener('input', () => { checks.innerHTML = ''; saveBtn.disabled = true; el.querySelectorAll('[name=lm-host]').forEach((r) => { r.checked = r.value === trimUrl(input.value); }); });
    keyIn.addEventListener('input', () => { checks.innerHTML = ''; saveBtn.disabled = true; });
    for (const f of [input, keyIn])
        f.addEventListener('keydown', (e) => { if (e.key === 'Enter') {
            e.preventDefault();
            test();
        } });
    el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-close]')) {
            clearTimeout(polling);
            stopMon();
            return closeModal();
        }
        if (e.target.closest('[data-scan]'))
            return doScan();
        if (e.target.closest('[data-test]'))
            return test();
        if (e.target.closest('[data-clear]'))
            return save({ local_model_url: '', local_model_key: '' }, last?.only.on ? 'Disconnected' : 'Disconnected: Local bots use Claude');
        if (e.target.closest('[data-save]') && tested) {
            const body = { local_model_url: tested };
            if (keyIn.value.trim())
                body.local_model_key = keyIn.value.trim();
            await save(body, last?.only.on ? 'Connected. Your bots use it now.' : 'Connected. Set a bot’s Provider to Local model host to use it.');
            keyIn.value = '';
            checks.innerHTML = '';
            saveBtn.disabled = true;
            box.open = false;
        }
    });
    auto.addEventListener('change', () => save({ local_model_auto: auto.checked ? '1' : '0' }, auto.checked ? 'Auto-pick on' : 'Auto-pick off'));
    load().then(() => api('/api/local-models').then((s) => { if (!s.scannedAt && !s.scanning)
        doScan(); }));
}
// Live usage: a second, usage-only Claude sign-in (usagelogin.js on the server), so the usage strip updates without a bot reply.
function usageLoginBox(box, changed) {
    let last = '', wasIn = null;
    const call = (method = 'GET', suffix = '', body) => api('/api/usage-login' + suffix, { method, ...(body ? { body } : {}) });
    function draw(s) {
        const sig = JSON.stringify(s);
        if (sig === last)
            return;
        last = sig; // a poll never wipes a code being pasted
        if (wasIn === false && s.signedIn) {
            toast('Signed in for live usage');
            window.dispatchEvent(new Event('nimbus-usage'));
            changed();
        }
        wasIn = s.signedIn;
        const busy = s.status === 'code' || s.status === 'checking' || s.status === 'starting';
        box.innerHTML = '<h3>Live usage</h3>' + (s.status === 'code' ? `<ol class="steps-list">
        <li><a class="btn primary" href="${esc(s.url)}" target="_blank" rel="noopener">Open Claude sign-in ↗</a><br><span class="muted small">Use the same Claude account as your bots.</span></li>
        <li>Claude then shows a code. Paste it here:<div class="ul-code"><input id="ul-code" type="password" autocomplete="off" placeholder="Paste the code" aria-label="Sign-in code"><button class="btn primary" data-ul="send">Finish</button></div></li></ol>`
            : s.status === 'checking' ? '<p class="muted">Checking the code with Claude…</p>'
                : s.status === 'starting' ? '<p class="muted">Starting the sign-in…</p>'
                    : s.signedIn ? '<p>✅ On. The usage strip checks your plan about once a minute.</p>'
                        : `${s.status === 'failed' ? `<p class="warn">Sign-in didn’t finish: ${esc(s.message)}</p>` : ''}<p>The usage strip updates only when a bot replies. Sign in to keep it current all the time.</p>`)
            + `<p class="muted small">This sign-in is kept apart from your bots and only reads your usage.</p>
      <div class="row">${busy ? '<button class="btn" data-ul="cancel">Cancel sign-in</button>' : s.signedIn ? '<button class="btn" data-ul="out">Turn off live usage</button>' : '<button class="btn primary" data-ul="start">Sign in for live usage</button>'}</div>`;
    }
    const act = async (name) => {
        try {
            if (name === 'start')
                draw(await call('POST'));
            if (name === 'cancel')
                draw(await call('POST', '/cancel'));
            if (name === 'send')
                draw(await call('POST', '/code', { code: box.querySelector('#ul-code')?.value || '' }));
            if (name === 'out') {
                draw(await call('DELETE'));
                window.dispatchEvent(new Event('nimbus-usage'));
                changed();
            }
        }
        catch (e) {
            toast(e.message);
        }
    };
    box.addEventListener('click', (e) => { const b = e.target.closest('[data-ul]'); if (b)
        act(b.dataset.ul); });
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'ul-code') {
        e.preventDefault();
        act('send');
    } });
    const load = () => call().then(draw).catch((e) => { if (!last)
        box.innerHTML = `<p class="warn">${esc(e.message)}</p>`; });
    load();
    const timer = setInterval(() => { if (!box.isConnected)
        return clearInterval(timer); load(); }, 2000);
}
// Settings → Usage: the plan's limits, when each resets, and the live usage sign-in.
export function usageModal() {
    const el = modal(`<div class="modal-head"><h2>Usage</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div>
    <div id="us-limits"><p class="muted">Loading…</p></div>
    <div id="us-openai"><h3>ChatGPT plan</h3><p class="muted">Checking…</p></div>
    <div id="us-gemini"><h3>Google plan (Gemini)</h3><p class="muted">Checking…</p></div>
    <div id="us-grok"><h3>Grok plan</h3><p class="muted">Checking…</p></div>
    <div class="us-acts"><button class="btn" data-us-refresh>Refresh</button><button class="btn" data-act="pro-usage">Usage by bot</button><a class="btn" href="https://claude.ai/settings/usage" target="_blank" rel="noopener">Open on claude.ai ↗</a></div>
    ${S.data.localOnly ? '' : '<section id="usage-login" aria-live="polite"><p class="muted">Loading…</p></section>'}`);
    const box = el.querySelector('#us-limits');
    const NAMES = { '5-hour limit': 'Current session', 'Weekly limit': 'This week' };
    const row = (w) => {
        const used = Math.min(100, Math.max(0, w.used)), len = w.mins ? w.mins * 60e3 : w.label === '5-hour limit' ? 5 * 3600e3 : 7 * 86400e3;
        const at = w.resets ? new Date(w.resets) : null, gone = at ? 100 * (1 - (at.getTime() - Date.now()) / len) : -1; // how far into the window we are
        const when = at && (at.toDateString() === new Date().toDateString() ? 'at ' + at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : at.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
        return `<div class="us-row"><div><b>${esc(NAMES[w.label] || w.label)}</b><small>${at ? `Resets ${esc(when)} · in ${esc(untilText(at))}` : 'Starts with your next message'}</small></div>
      <div class="us-track ${used >= 90 ? 'hot' : used >= 70 ? 'warm' : ''}"${gone >= 0 && gone <= 100 ? ' title="The line marks now"' : ''}><i style="width:${used}%"></i>${gone >= 0 && gone <= 100 ? `<u style="left:${gone.toFixed(1)}%"></u>` : ''}</div>
      <span>${Math.round(used)}% used<small>${100 - Math.round(used)}% left</small></span></div>`;
    };
    const planOf = (p) => p.plan ? ` · ${esc(p.plan[0].toUpperCase() + p.plan.slice(1))}` : '';
    const updated = (p) => p.asOf ? `Updated ${esc(new Date(p.asOf * 1000).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }))}.` : '';
    // ChatGPT, Google and Grok, each read by its own tool on the server (aiusage.js).
    const loadOthers = async () => {
        let r;
        try {
            r = await api('/api/ai-usage');
        }
        catch (e) {
            r = { openai: { ok: false, error: e.message }, gemini: { ok: false, error: e.message }, grok: { ok: false, error: e.message } };
        }
        for (const [id, name, tab] of [['openai', 'ChatGPT plan', 'ChatGPT plan'], ['gemini', 'Google plan (Gemini)', 'Google plan (Gemini)'], ['grok', 'Grok plan', 'Grok plan']]) {
            const p = r[id], b = el.querySelector('#us-' + id);
            if (!b)
                continue;
            b.hidden = !p;
            if (!p)
                continue; // local models only
            b.innerHTML = `<h3>${name}${planOf(p)}</h3>` + (p.ok ? p.windows.map(row).join('') + `<p class="muted small">${updated(p)}</p>`
                : `<p class="muted">${esc(p.error || 'Usage unavailable')}. You can sign in under Settings → ${tab}.</p>`);
        }
    };
    const load = async () => {
        loadOthers();
        try {
            const p = await api('/api/plan-usage');
            const plan = planOf(p);
            box.innerHTML = p.ok ? `<h3>Claude plan${plan}</h3>${p.windows.map(row).join('')}${p.breakdown?.length ? `<p class="small">This week by app: ${p.breakdown.map((x) => `${esc(x.name)} ${Math.round(x.used)}%`).join(' · ')}</p>` : ''}${typeof p.credits === 'boolean' ? `<p class="small">Usage credits: ${p.credits ? 'on' : 'off'}</p>` : ''}<p class="muted small">${updated(p)}${p.note ? ` The last live check failed: ${esc(p.note)}.` : ''}</p>`
                : `<p class="muted">${esc(p.error || 'Plan usage unavailable')}</p>`;
        }
        catch (e) {
            box.innerHTML = `<p class="warn">${esc(e.message)}</p>`;
        }
    };
    load();
    const timer = setInterval(() => { if (!box.isConnected)
        return clearInterval(timer); load(); }, 60_000);
    if (!S.data.localOnly)
        usageLoginBox(el.querySelector('#usage-login'), load);
    el.addEventListener('click', (e) => { if (e.target.closest('[data-close]'))
        return closeModal(); if (e.target.closest('[data-us-refresh]'))
        load(); });
}
const untilText = (at) => { const m = Math.max(0, Math.round((at.getTime() - Date.now()) / 60000)); return m < 60 ? `${m}m` : m < 2880 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)} days`; };
function claudeModal() {
    const c = S.data.claude || { mode: 'none' };
    const status = S.data.localOnly ? 'Local models only is on, so no Claude account is needed or used. You can change that in Settings → Local model host.' : c.mode === 'token' ? `✅ Connected with a Claude token${c.at ? ` since ${new Date(c.at * 1000).toLocaleDateString()}` : ''}. All bots use this account.`
        : c.mode === 'login' ? '✅ Using the server’s own Claude Code login. Paste a token below to use a different account instead.'
            : '⚠ No Claude account yet. Bots can’t run until you connect one.';
    const el = modal(`<div class="modal-head"><h2>Claude account</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div>
    <p>${status}</p>
    <ol class="steps-list">
      <li>On any computer with Claude Code, open a terminal and run <code>claude setup-token</code>. No Claude Code? <code>npm install -g @anthropic-ai/claude-code</code></li>
      <li>Sign in with your Claude account (Pro or Max) in the browser window that opens.</li>
      <li>Copy the line that starts with <code>sk-ant-oat</code> and paste it here.</li>
    </ol>
    <label class="field">${c.mode === 'token' ? 'Replace token' : 'Token'}<input id="cl-token" type="password" autocomplete="off" placeholder="sk-ant-oat01-…"></label>
    <p class="muted small">Stored encrypted on your Nimbus server and never shown again. The token lasts about a year.</p>
    <div class="modal-foot">${c.mode === 'token' ? '<button class="btn danger left" data-disconnect>Remove token</button>' : ''}<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>${c.mode === 'token' ? 'Replace' : 'Connect'}</button></div>`);
    el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-close]'))
            return closeModal();
        try {
            if (e.target.closest('[data-disconnect]')) {
                if (!await askConfirm('Remove the Claude token? Bots fall back to the server’s own Claude login, if it has one.', { ok: 'Remove' }))
                    return;
                await api('/api/claude-account', { method: 'DELETE' });
                closeModal();
                await refreshState();
                renderMain();
                return toast('Token removed');
            }
            if (e.target.closest('[data-save]')) {
                await api('/api/claude-account', { method: 'PUT', body: { token: $('#cl-token', el).value } });
                closeModal();
                await refreshState();
                renderMain();
                buzz(10);
                toast('Claude account connected');
            }
        }
        catch (err) {
            toast(err.message);
        }
    });
}
// ---------- activity log ----------
// Everything bots did lately: each run (who asked, how long, outcome) and each approval decision.
async function activityLogModal() {
    const el = modal(`<div class="modal-head"><h2>Activity log</h2>
      <div class="seg"><button data-days="1" aria-pressed="false">Today</button><button data-days="7" aria-pressed="true">7 days</button><button data-days="30" aria-pressed="false">30 days</button></div>
      <button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div><div id="log-body" class="muted">Loading…</div>`, { wide: true });
    const load = async (days) => {
        const { runs, approvals } = await api('/api/activity?days=' + days);
        const byRun = {};
        for (const a of approvals)
            (byRun[a.run_id] ||= []).push(a);
        const src = (r) => r.parent_run ? 'from another bot' : r.thread.startsWith('room:') ? 'group chat' : /^\(Scheduled/.test(r.prompt) ? 'routine' : 'you';
        const icon = { done: '✓', error: '✗', stopped: '■', interrupted: '⚠', running: '…', queued: '…', merged: '↪' };
        $('#log-body', el).innerHTML = runs.length ? `<div class="log">${runs.map((r) => {
            const b = bot(r.bot_id), secs = r.ended_at && r.started_at ? r.ended_at - r.started_at : null;
            return `<div class="log-row ${r.status}"><span class="li">${icon[r.status] || '·'}</span>${avatar(b, 22)}
        <div class="lt"><div><b>${esc(b?.name || 'Deleted bot')}</b> <span class="muted">${esc(src(r))} · ${stamp(r.started_at)}${secs != null ? ` · ${secs >= 60 ? Math.round(secs / 60) + ' min' : secs + 's'}` : ''} · ${esc(r.status)}</span></div>
        <div class="lp">${esc(r.prompt.replace(/^\(Scheduled[^)]*\)\s*/, ''))}</div>
        ${(byRun[r.id] || []).map((a) => `<div class="la ${a.status}">${ICON.lock} ${esc(describeTool(a.tool, (() => { try {
                return JSON.parse(a.input);
            }
            catch {
                return {};
            } })()))} — <b>${esc(a.status)}</b>${a.note ? ` · “${esc(a.note)}”` : ''}</div>`).join('')}</div>
        <button class="btn small" data-open="${esc(r.thread)}">Open</button></div>`;
        }).join('')}</div>` : '<p class="muted">Nothing in this period.</p>';
    };
    load(7).catch((e) => { $('#log-body', el).textContent = e.message; });
    el.addEventListener('click', (e) => {
        const t = e.target.closest('button');
        if (!t)
            return;
        if (t.dataset.close !== undefined)
            return closeModal();
        if (t.dataset.days) {
            el.querySelectorAll('[data-days]').forEach((x) => x.setAttribute('aria-pressed', x === t));
            load(Number(t.dataset.days));
        }
        if (t.dataset.open) {
            closeModal();
            openThread(t.dataset.open);
        }
    });
}
// ---------- server settings ----------
async function serverModal(part = 'computers') {
    let v;
    try {
        v = await api('/api/settings');
    }
    catch (err) {
        return toast(err.message);
    }
    if (part === 'security')
        api('/api/sandbox').then((sb) => { const h = document.getElementById('s-sandbox-status'); if (h)
            h.textContent = sb.works ? `✅ bwrap works (${sb.bwrap}). Bots set to the sandbox now: ${sb.bots.length ? sb.bots.map((i) => '#' + i).join(', ') : 'none'}.` : `⚠ bwrap doesn’t work here (${sb.bwrap}). Bots set to the sandbox won’t run.`; }).catch(() => { });
    const secret = (k) => `type="password" autocomplete="off" placeholder="${v[k] ? 'Saved · paste to replace' : ''}"`;
    // One pane per part (see SET_NAV). Each field saves as soon as it changes: no Save button.
    const PANE_COMPUTERS = `
    <h3>Bot computers</h3>
    <p class="muted">Gives bots their own desktop, browser and sign-ins, apart from this server.</p>
    <div id="comp-status" aria-live="polite"><span class="muted">Checking…</span></div>
    <details id="comp-more"><summary>Connect by hand</summary>
    <label class="field">Agent URL<input id="s-agent_url" value="${esc(v.agent_url)}" placeholder="http://192.0.2.60:8788"></label>
    <label class="field">Agent token<input id="s-agent_token" ${secret('agent_token')}></label>
    <label class="field">Callback URL<input id="s-callback_url" value="${esc(v.callback_url)}" placeholder="http://192.0.2.160:8787"><span class="hint">How bot computers reach this Nimbus for approvals.</span></label>
    </details>
    <div class="update-box" id="comp-update" hidden><button class="btn small" data-update>Update computers</button><span class="muted" id="upd-status">Rebuilds them with the latest Claude Code and Chromium. Files, browsers and sign-ins are kept; computers restart.</span></div>
`;
    const PANE_PC = `
    <div class="pc-settings">
      <div id="pc-reqs" aria-live="polite"></div>
      <section class="pc-start">
        <div class="pc-row">
          <img src="/icon-192.png" width="54" height="54" alt="">
          <div class="pc-fill"><strong>Nimbus for Windows</strong><small id="pc-version">Windows 10 or 11 · 64-bit</small></div>
          <a class="btn primary" href="/NimbusSetup.exe" download>${ICON.download} Download for Windows</a>
        </div>
        ${window.NimbusApp ? '' : '<div class="pc-mobile">Using a phone? <a href="/nimbus.apk" download>Download for Android</a></div>'}
        <details id="pc-guide">
          <summary>How to link a PC</summary>
          <ol>
            <li>Install Nimbus on the Windows PC you want to link.</li>
            <li>Choose <b>Client</b> and sign in to <strong>${esc(location.origin)}</strong>.</li>
            <li>In that app, open <b>Settings → Your PC</b> and press <b>Link this PC</b>. If a number appears, match it here before approving.</li>
          </ol>
          <details class="pc-other"><summary>Other ways to connect</summary>
            <p>Without the app, run the <a href="/pc/nimbus-pc.ps1" download>PowerShell helper</a> and approve its request here.</p>
            <button class="btn small" data-pc-code>Generate a pairing code</button>
            <div id="pc-code" role="status">Only needed if your client asks for a code.</div>
          </details>
        </details>
      </section>
      <section id="pc-this" hidden></section>
      <section>
        <div class="pc-row pc-heading"><strong class="pc-fill">Linked computers</strong>
          ${window.NimbusDesktop && !window.NimbusDesktop.linked ? '<button class="btn small primary" data-pc-here>Link this PC</button>' : ''}
          <button class="btn small" data-pc-add>+ Link a PC</button>
        </div>
        <div id="pc-list">Checking connections…</div>
      </section>
      <section>
        <div class="pc-row pc-heading"><strong class="pc-fill">Bot access</strong><span id="pc-count"></span></div>
        <div class="pc-box">
          <div class="pc-explain">Only the bots below can request access to your linked PCs. You control folder access, commands and screen sessions on the PC.</div>
          <input type="hidden" id="s-pc_bots" value="${esc(v.pc_bots || '')}">
          <div id="pcb-list"></div>
          <select id="pcb-add" aria-label="Allow another bot to request PC access"></select>
        </div>
      </section>
    </div>
`;
    const PANE_CHATS = `
    <label class="field">Threads at once per bot<select id="s-thread_limit">${['1', '2', '3'].map((n) => `<option value="${n}" ${String(v.thread_limit || '2') === n ? 'selected' : ''}>${n}${n === '1' ? ' (threads take turns)' : n === '2' ? ' (default)' : ''}</option>`).join('')}</select><span class="hint">Only your own messages use the extra slots. Routines and requests from other bots always take turns.</span></label>
    <label class="field">Usage guard (% of the 5-hour limit left)<input id="s-usage_guard_pct" type="number" min="0" max="90" value="${esc(v.usage_guard_pct || '15')}"><span class="hint">Below this much left, a bot’s threads take turns again to save your plan.</span></label>
    <label class="field">Tasks cut off by a restart<select id="s-resume_runs"><option value="on">Pick them up again (default)</option><option value="off" ${v.resume_runs === 'off' ? 'selected' : ''}>Wait for me to press Continue</option></select><span class="hint">The bot carries on in the same conversation, and checks the step that was running before doing it again.</span></label>
    <label class="field">Auto-compact at (% of context)<input id="s-auto_compact_pct" type="number" min="0" max="95" value="${esc(v.auto_compact_pct || '20')}"><span class="hint">When a chat’s context passes this, Nimbus compacts it between messages. 0 turns it off. You can also type <code>/compact</code> in any chat.</span></label>
`;
    const PANE_MEMORY = `
    <label class="field">Short-term memory size (lines)<input id="s-memory_cap" type="number" min="5" max="200" value="${esc(v.memory_cap || '40')}"><span class="hint">Each bot’s MEMORY.md is loaded on every run, so keep it short. When it grows past this, its oldest unpinned lines move to LONG_MEMORY.md, which bots search when they need something. Lines ending in <code>[pin]</code> never move.</span></label>
    <label class="field">Keep new lines short-term for (days)<input id="s-memory_min_days" type="number" min="0" max="365" value="${esc(v.memory_min_days || '') || '7'}"><span class="hint">A line has to be at least this old before it can move to long-term memory, so recent lessons get used first. 0 means no wait.</span></label>
`;
    const PANE_SECURITY = `
    <label class="field">Trusted proxies<input id="s-trusted_proxies" value="${esc(v.trusted_proxies || '')}" placeholder="192.0.2.40"><span class="hint">Reverse proxies in front of Nimbus (e.g. Nginx Proxy Manager). Their requests are counted by the real device’s address, so wrong passwords from one device don’t lock out everyone.</span></label>
    <label class="field">Trusted bots<input id="s-trusted_bots" value="${esc(v.trusted_bots || '')}" placeholder="3"><span class="hint">Bot numbers allowed to read Nimbus’s private data and change its code (e.g. a manager bot). Other bots can’t touch data/, .env or Nimbus’s files; their own folder, uploads and data/shared stay open.</span></label>
    <label class="field">Bot sandbox<input id="s-sandbox" value="${esc(v.sandbox || '')}" placeholder="off"><span class="hint"><code>off</code>, <code>all</code>, bot numbers like <code>5,9</code>, or <code>all,-3</code> for every bot except #3. Sandboxed bots only see their own folder and Nimbus’s tools; the rest of the home folder (keys, ~/.ssh, other bots) is hidden. Needs bubblewrap: <code>apt install bubblewrap</code>, or without root unpack Debian’s package into <code>~/opt/bubblewrap</code>. A bot set to the sandbox never runs without it. Bots on bot computers aren’t affected. Each bot’s settings also has a <b>Run in the sandbox</b> switch.</span><span class="hint" id="s-sandbox-status">Checking bwrap…</span></label>
`;
    const PANES = { computers: { title: 'Bot computers', html: PANE_COMPUTERS }, pc: { title: 'Your PC', html: PANE_PC }, chats: { title: 'Chats and limits', html: PANE_CHATS }, memory: { title: 'Memory and compaction', html: PANE_MEMORY }, security: { title: 'Trusted bots and sandbox', html: PANE_SECURITY } };
    const pane = PANES[part] || PANES.computers;
    pane.html = pane.html.replace(/<h3>[^<]*<\/h3>/, ''); // the pane title above already says this
    const el = modal(`<h3 class="pane-title">${pane.title} <span class="set-status" id="set-status" aria-live="polite"></span></h3>${pane.html}`);
    const windowsDownload = el.querySelector('a[href="/NimbusSetup.exe"]');
    if (windowsDownload)
        api('/api/desktop/version').then(({ version }) => {
            if (/^\d+\.\d+\.\d+$/.test(version)) {
                $('#pc-version', el).textContent = 'Version ' + version + ' · Windows x64';
                windowsDownload.download = 'NimbusSetup-' + version + '.exe';
                windowsDownload.href = '/NimbusSetup.exe?v=' + version;
            }
        }).catch(() => { });
    if (pane === PANES.computers)
        computerSetup(el);
    const status = (t) => { const s = $('#set-status', el); if (s)
        s.textContent = t; };
    const saveField = async (i) => {
        const key = i.id.slice(2);
        if (i.type === 'password' && !i.value)
            return; // an empty secret keeps the saved one
        status('Saving…');
        try {
            await api('/api/settings', { method: 'PUT', body: { [key]: i.value } });
            status('✓ Saved');
        }
        catch (err) {
            status('✗ ' + err.message);
        }
    };
    let typing = null;
    el.addEventListener('change', (e) => { if (e.target.id?.startsWith('s-'))
        saveField(e.target); });
    el.addEventListener('input', (e) => {
        const i = e.target;
        if (!i.id?.startsWith('s-') || i.type === 'password')
            return;
        clearTimeout(typing);
        status('…');
        typing = setTimeout(() => saveField(i), 700);
    });
    // Avoid replacing focused controls when a refresh returns the same data.
    function renderPC(id, markup) {
        const target = $(id, el);
        if (target && target._pcMarkup !== markup) {
            target.innerHTML = markup;
            target._pcMarkup = markup;
        }
    }
    let firstList = true;
    const pcList = () => api('/api/pc').then(({ pcs }) => {
        if (firstList && !pcs.length)
            $('#pc-guide', el).open = true;
        firstList = false;
        renderPC('#pc-list', pcs.length ? pcs.map(p => `
      <div class="pc-box pc-device">
        <div class="pc-row">
          <span class="pc-monitor">${ICON.monitor}</span>
          <div class="pc-fill"><b>${esc(p.name)}</b>
            <small><span class="pc-state ${p.online ? 'online' : ''}">${p.online ? 'Online' : 'Offline'}</span>${!p.online && p.last_seen ? ' · Last seen ' + timeAgo(p.last_seen) + ' ago' : ''}</small>
          </div>
          <button class="btn small" data-pc-remove="${p.id}" aria-label="Unlink ${esc(p.name)}">Unlink</button>
        </div>
        ${p.online ? '' : '<small class="pc-reconnect">To reconnect, open Nimbus on this PC and check its network or VPN.</small>'}
      </div>`).join('') : '<div class="pc-box pc-empty">No computers linked yet. Follow the steps above to connect your first PC.</div>');
    }).catch(() => renderPC('#pc-list', '<div class="pc-box">Couldn’t check computers. Retrying…</div>'));
    const pcReqs = () => api('/api/pc/requests').then(({ requests }) => {
        renderPC('#pc-reqs', requests.map(r => `<div class="pc-box pc-row pc-request">
      <div class="pc-fill"><b>${esc(r.name)} wants to link</b><small>Approve only if the PC shows <strong>${esc(r.check)}</strong>.</small></div>
      <button class="btn small" data-pc-no="${r.id}">Deny</button>
      <button class="btn small primary" data-pc-ok="${r.id}">Approve</button></div>`).join(''));
    }).catch(() => renderPC('#pc-reqs', 'Couldn’t check link requests. Retrying…'));
    const pcBots = () => {
        const ids = $('#s-pc_bots', el).value.split(/[\s,]+/).filter(Boolean);
        $('#pc-count', el).textContent = ids.length + ' allowed';
        $('#pcb-list', el).innerHTML = ids.map(id => {
            const bot = S.data.bots.find(b => String(b.id) === id);
            const name = esc(bot?.name || '#' + id);
            return `<div class="pc-row">${avatar(bot, 30)}<b class="pc-fill">${name}</b><button class="btn small" data-pcb-rm="${esc(id)}" aria-label="Revoke access for ${name}">Revoke</button></div>`;
        }).join('') || '<small>No bots can request access yet.</small>';
        const choices = S.data.bots.filter(b => !ids.includes(String(b.id)));
        const select = $('#pcb-add', el);
        select.disabled = !choices.length;
        select.innerHTML = '<option value="">' + (choices.length ? 'Allow a bot…' : 'No other bots available') + '</option>' + choices.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
    };
    async function setPcBots(ids) {
        const input = $('#s-pc_bots', el);
        const value = ids.join(',');
        if (input.disabled)
            return;
        input.disabled = true;
        status('Saving…');
        try {
            await api('/api/settings', { method: 'PUT', body: { pc_bots: value } });
            input.value = value;
            status('✓ Saved');
        }
        catch (err) {
            status('✗ ' + err.message);
        }
        finally {
            input.disabled = false;
            pcBots();
        }
    }
    if (part === 'pc') {
        pcBots();
        pcList();
        pcReqs();
        if (hasDesktop())
            thisPc($('#pc-this', el));
        $('#pcb-add', el).addEventListener('change', e => {
            if (e.target.value)
                setPcBots([...$('#s-pc_bots', el).value.split(/[\s,]+/).filter(Boolean), e.target.value]);
        });
        const pcT = setInterval(() => { if (!el.isConnected)
            return clearInterval(pcT); pcReqs(); pcList(); }, 4000);
    }
    el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-close]'))
            return closeModal();
        try {
            if (e.target.closest('[data-pc-here]')) {
                window.chrome?.webview?.postMessage({ linkPc: 1 });
                addEventListener('nimbus-pc-linked', pcList, { once: true });
                return;
            }
            if (e.target.closest('[data-pc-add]')) {
                const guide = $('#pc-guide', el);
                guide.open = true;
                guide.querySelector('summary').focus();
                guide.closest('section').scrollIntoView({ block: 'nearest' });
                return;
            }
            if (e.target.closest('[data-pc-code]')) {
                const { code } = await api('/api/pc/code', { method: 'POST', body: {} });
                const output = $('#pc-code', el);
                output.textContent = `Enter ${code} on the PC within 10 minutes.`;
                clearTimeout(output.expiry);
                output.expiry = setTimeout(() => { output.textContent = 'Code expired. Generate a new one to try again.'; }, 600000);
                return;
            }
            const rmb = e.target.closest('[data-pcb-rm]');
            if (rmb)
                return setPcBots($('#s-pc_bots', el).value.split(/[\s,]+/).filter(x => x && x !== rmb.dataset.pcbRm));
            const ok = e.target.closest('[data-pc-ok], [data-pc-no]');
            if (ok) {
                await api(`/api/pc/requests/${ok.dataset.pcOk || ok.dataset.pcNo}`, { method: 'POST', body: { approve: !!ok.dataset.pcOk } });
                pcReqs();
                pcList();
                return;
            }
            const rm = e.target.closest('[data-pc-remove]');
            if (rm) {
                if (await askConfirm('Unlink this PC? Bots lose access until you link it again.', { ok: 'Unlink' })) {
                    await api(`/api/pc/${rm.dataset.pcRemove}`, { method: 'DELETE' });
                    pcList();
                }
                return;
            }
            if (e.target.closest('[data-update]')) {
                if (!await askConfirm('Update all bot computers now? Each one restarts, so any task running on a computer is interrupted. It takes a few minutes.', { ok: 'Update now', danger: false }))
                    return;
                await api('/api/computers/update', { method: 'POST' });
                const st = $('#upd-status', el), btn = e.target.closest('[data-update]');
                btn.disabled = true;
                const poll = async () => {
                    const u = await api('/api/computers/update').catch(() => null);
                    if (!document.body.contains(st))
                        return;
                    if (u?.running) {
                        st.textContent = 'Updating… ' + (u.log.trim().split('\n').pop() || '');
                        return setTimeout(poll, 4000);
                    }
                    btn.disabled = false;
                    st.textContent = u?.ok ? '✓ Computers updated.' : '✗ Update failed: ' + (u?.log.trim().split('\n').pop() || 'unknown error');
                };
                st.textContent = 'Updating…';
                return poll();
            }
        }
        catch (err) {
            toast(err.message);
        }
    });
}
// This PC's own settings, when the page is open in the Nimbus app for Windows.
function thisPc(box) {
    let was = '', busy = false, timer;
    // Older apps don't send `update`.
    const updateNote = (s) => {
        const u = s.update || {}, v = `Version ${esc(s.version)}. `, newer = s.latest && s.latest !== s.version;
        if (u.phase === 'checking')
            return v + 'Checking…';
        if (u.phase === 'downloading')
            return `${v}Downloading ${esc(s.latest)}: ${Number(u.percent) || 0}%<progress max="100" value="${Number(u.percent) || 0}" aria-label="Download"></progress>`;
        if (s.restart)
            return `${v}${esc(s.latest)} is ready. ${u.shared ? 'Windows asks for approval.' : 'It installs when you restart Nimbus, close the window or step away.'}`;
        if (u.phase === 'error')
            return `${v}Couldn’t update: ${esc(u.error)}`;
        if (newer)
            return `${v}${esc(s.latest)} is available.${u.shared ? ' Nimbus is installed for everyone on this PC, so it can’t update by itself. Updating offers to change that.' : ''}`;
        return u.checked ? `${v}Up to date. Checked ${esc(new Date(u.checked * 1000).toLocaleTimeString([], { timeStyle: 'short' }))}.` : v.trim();
    };
    const updateButton = (s) => { const p = s.update?.phase; return `<button class="btn small" data-this="update" ${['checking', 'downloading'].includes(p) ? 'disabled' : ''}>${s.restart ? 'Restart to update' : p === 'available' ? 'Download update' : 'Check for updates'}</button>`; };
    const row = (title, note, ctl) => `<div class="pc-row"><div class="pc-fill"><b>${title}</b><small>${note}</small></div>${ctl}</div>`;
    const sw = (op, on, label) => `<input type="checkbox" data-this="${op}" aria-label="${label}" ${on ? 'checked' : ''}>`, btn = (op, label) => `<button class="btn small" data-this="${op}">${label}</button>`;
    const run = async (op = 'state', more = {}) => {
        clearTimeout(timer);
        try {
            const s = await desktop(op, more), html = `<div class="pc-row pc-heading"><strong class="pc-fill">This PC</strong><span>${esc(s.name)}</span></div><div class="pc-box">
        ${s.linked ? row('Bots may use this PC', s.paused ? 'Paused. Bots can’t use this PC.' : esc(s.status), sw('pause', !s.paused, 'Bots may use this PC')) : ''}
        ${row('Allowed folders', s.folders ? `${s.folders} saved. Bots use these without asking.` : 'None saved. Bots ask the first time.', s.folders ? btn('forget-folders', 'Forget all') : '')}
        ${row('Allowed commands', s.commands ? `${s.commands} saved. Bots run these without asking.` : 'None saved. Bots ask the first time, then Always allow remembers that command.', s.commands ? btn('forget-commands', 'Forget all') : '')}
        ${row('Blender, Unreal, WanGP and more', 'Find, install and connect your 3D tools.', '<button class="btn small" data-studio-tab="setup">3D Studio settings</button>')}
        ${s.linked ? row('Model launcher', s.launcher === 'setup' ? 'Not chosen. Lets Nimbus start your local AI model.' : 'Chosen. Start it from the local model settings.', btn('launcher', s.launcher === 'setup' ? 'Choose…' : 'Change…')) : ''}
        ${row('Start with Windows', 'Opens Nimbus in the background when you sign in.', sw('startup', s.startup, 'Start with Windows'))}
        ${row('Update automatically', updateNote(s), sw('auto-update', s.autoUpdate, 'Update automatically') + updateButton(s))}
        ${s.solo ? '' : row('Server address', esc(s.server), btn('server', 'Change…'))}
        ${row('Client, server or this PC only', 'How Nimbus is set up on this PC.', btn('mode', 'Switch…'))}</div>`;
            busy = ['checking', 'downloading'].includes(s.update?.phase);
            if (html !== was) {
                was = html;
                box.innerHTML = html;
            }
            box.hidden = false;
        }
        catch (e) {
            was = '';
            toast(e.message);
            if (op !== 'state')
                return run();
        }
        if (box.isConnected)
            timer = setTimeout(run, busy ? 700 : 5000);
    };
    box.addEventListener('change', (e) => { const t = e.target, op = t.dataset.this; if (op)
        run(op, { on: op === 'pause' ? !t.checked : t.checked }); });
    box.addEventListener('click', (e) => { const b = e.target.closest('button[data-this]'); if (b)
        run(b.dataset.this); });
    run();
}
// ---------- bot computers ----------
// Settings → Bot computers: connected or not, and setting up a machine with one pasted command.
function computerSetup(el) {
    const box = $('#comp-status', el), STEPS = { started: 'Getting started', docker: 'Setting up Docker', node: 'Setting up Node', image: 'Building the desktop. This takes several minutes the first time', helper: 'Starting', connecting: 'Connecting to Nimbus' };
    const show = async () => {
        const c = await api('/api/computers').catch((err) => ({ on: true, error: err.message }));
        if (!box.isConnected)
            return;
        const n = (c.computers || []).length, set = (html) => { box.innerHTML = html; };
        $('#comp-update', el).hidden = !c.on || !!c.error;
        if (!c.on)
            return set(`<p>You need a Linux machine: a spare PC, a virtual machine, or the server Nimbus runs on. You paste one command there, and it does the rest.</p>
      <div class="update-box"><button class="btn primary" data-comp-setup>Set up bot computers</button></div>`);
        set(`<p><span class="dot-inline ${c.error ? '' : 'on'}"></span>${c.error ? `Can’t reach the machine for bot computers: ${esc(c.error)}. Check that it is on.` : `<b>Connected.</b> ${n ? `${n} bot${n === 1 ? ' has' : 's have'} a computer.` : 'Turn on Own computer in a bot’s settings to give it one.'}`}</p>
      <div class="update-box"><button class="btn small" data-comp-check>Check again</button><button class="btn small" data-comp-setup="again">${c.error ? 'Set up again' : 'Use another machine'}</button></div>`);
    };
    const setup = async () => {
        const r = await api('/api/computers/setup', { method: 'POST' });
        box.innerHTML = `<p>Paste this into a terminal on the Linux machine:</p><pre class="code comp-cmd">${esc(r.command)}</pre>
      <div class="update-box"><button class="btn primary" data-comp-copy>Copy command</button><button class="btn" data-comp-back>Cancel</button></div>
      <p class="muted">It installs Docker and Node if they’re missing, asks for that machine’s password, and connects by itself. The command works once, for 30 minutes. Keep it to yourself.</p>
      ${r.claude ? '' : '<p class="muted">Bots there also need a Claude token. Add one in Settings → Claude account, unless they use a local model.</p>'}
      <p id="comp-step"><b>Waiting for the command to run…</b></p>`;
        $('[data-comp-copy]', box).onclick = async () => toast(await clip(r.command) ? 'Command copied' : 'Couldn’t copy. Select the command and copy it.');
        const poll = async () => {
            const at = $('#comp-step', box);
            if (!at?.isConnected)
                return;
            const s = await api('/api/computers/setup').catch(() => null);
            if (!at.isConnected)
                return;
            if (s?.done) {
                await refreshState();
                toast('Bot computers are connected');
                return show();
            }
            if (s?.expired) {
                at.innerHTML = '<b>This command expired.</b> Press Cancel and start again.';
                return;
            }
            if (s?.error)
                at.innerHTML = `<b>It stopped:</b> ${esc(s.error)} You can run the same command again.`;
            else if (s?.step)
                at.innerHTML = `<b>${esc(STEPS[s.step] || s.step)}…</b>`;
            setTimeout(poll, 2000);
        };
        poll();
    };
    box.addEventListener('click', async (e) => {
        const t = e.target, go = t.closest('[data-comp-setup]');
        try {
            if (go) {
                if (go.dataset.compSetup === 'again' && !await askConfirm('Set up bot computers on another machine, or again on this one? On another machine, bots start with new, empty computers. The old ones stay where they are.', { ok: 'Continue', danger: false }))
                    return;
                await setup();
            }
            else if (t.closest('[data-comp-back], [data-comp-check]')) {
                box.innerHTML = '<span class="muted">Checking…</span>';
                await show();
            }
        }
        catch (err) {
            toast(err.message);
        }
    });
    show();
}
// Everything on a bot's computer. Its screen is in the panel beside the chat (comppane.ts).
async function computerModal(b) {
    const el = modal(`<div class="modal-head"><h2>Files on ${esc(b.name)}’s computer</h2>
      <button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div>
    <div id="cm-body"><div class="muted">Loading files…</div></div>
    <div class="modal-foot"><button class="btn small danger" data-delete>Delete computer</button></div>`, { wide: true, cls: 'computer' });
    let dir = 'Downloads', info = null;
    // Files: the bot's home folder on its computer. Downloads first, since that's where browser downloads land.
    const drawFiles = async () => {
        const body = $('#cm-body', el);
        if (!info?.exists) {
            body.innerHTML = `<p class="muted">${esc(b.name)} doesn’t have a computer yet.</p>`;
            return;
        }
        body.innerHTML = '<div class="muted">Loading files…</div>';
        let r;
        try {
            r = await api(`/api/bots/${b.id}/files?dir=${encodeURIComponent(dir)}`);
        }
        catch (err) {
            body.innerHTML = `<p class="muted">${esc(err.message)}</p>`;
            return;
        }
        const parts = r.dir ? r.dir.split('/') : [];
        const crumbs = [`<button class="link" data-dir="">Home</button>`, ...parts.map((p, i) => `<button class="link" data-dir="${esc(parts.slice(0, i + 1).join('/'))}">${esc(p)}</button>`)].join(' / ');
        const hidden = new Set(['browser-profile', 'ssl', 'Templates', 'Public']);
        const nimbusFiles = new Set(['CLAUDE.md', 'MEMORY.md', 'ask-bot.mjs', 'step-in.mjs']); // Nimbus's own files in ~/work
        const items = r.items.filter((it) => (r.dir ? !(r.dir === 'work' && nimbusFiles.has(it.name)) : !hidden.has(it.name)));
        body.innerHTML = `<div class="files-bar"><span>${crumbs}</span><span class="grow"></span>
        ${['Downloads', 'work', 'Desktop'].map((d) => `<button class="btn small ${r.dir === d ? 'primary' : ''}" data-dir="${d}">${d === 'work' ? 'Bot’s work' : d}</button>`).join('')}
        <button class="icon-btn" data-dir="${esc(r.dir)}" title="Refresh" aria-label="Refresh">↻</button></div>
      ${r.error ? `<p class="muted">${esc(r.error === 'Folder not found' ? 'This folder is empty or doesn’t exist yet.' : r.error)}</p>` : ''}
      <div class="file-list">${items.length ? items.map((it) => {
            const rel = (r.dir ? r.dir + '/' : '') + it.name;
            return it.dir
                ? `<button class="file-row" data-dir="${esc(rel)}"><span class="fi">📁</span><span class="fn">${esc(it.name)}</span><span class="fm">${timeAgo(it.mtime)}</span></button>`
                : `<a class="file-row" href="/api/bots/${b.id}/file?path=${encodeURIComponent(rel)}" download><span class="fi">📄</span><span class="fn">${esc(it.name)}</span><span class="fm">${fmtSize(it.size)} · ${timeAgo(it.mtime)}</span><span class="fd">⬇</span></a>`;
        }).join('') : (r.error ? '' : '<p class="muted">Nothing here yet. When the bot downloads or saves files here, you can download them.</p>')}</div>`;
    };
    const load = async () => {
        try {
            info = await api(`/api/bots/${b.id}/computer`);
            drawFiles();
        }
        catch (err) {
            $('#cm-body', el).innerHTML = `<p class="muted">${esc(err.message)}</p>`;
        }
    };
    load();
    el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-close]'))
            return closeModal();
        const dv = e.target.closest('[data-dir]');
        if (dv) {
            dir = dv.dataset.dir;
            return drawFiles();
        }
        if (e.target.closest('[data-delete]')) {
            if (!await askConfirm(`Delete ${b.name}’s computer? Its files, browser and sign-ins are erased. The bot stays, and works on this PC until you turn “Own computer” back on.`))
                return;
            try {
                await api(`/api/bots/${b.id}/computer`, { method: 'DELETE' });
                closeModal();
                await refreshState();
                renderMain();
                toast('Computer deleted');
            }
            catch (err) {
                toast(err.message);
            }
        }
    });
}
// ---------- two-factor ----------
function loadQrLib() {
    if (window.QRCode)
        return Promise.resolve();
    return new Promise((ok, fail) => {
        const sc = document.createElement('script');
        sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
        sc.onload = ok;
        sc.onerror = fail;
        document.head.append(sc);
    });
}
async function mfaModal() {
    const st = await api('/api/mfa');
    const head = `<div class="modal-head"><h2>Two-factor authentication</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div>`;
    if (!st.available) {
        const el = modal(`${head}<p>Two-factor isn’t available for this account.</p>
      <p class="muted">Authenticator codes here are for email + password accounts.</p><div class="modal-foot"><button class="btn primary" data-close>Done</button></div>`);
        return el.addEventListener('click', (e) => { if (e.target.closest('[data-close]'))
            closeModal(); });
    }
    if (st.enabled) {
        const el = modal(`${head}<p><span class="on-pill">On</span> Signing in with your password also asks for a code from your authenticator app.</p>
      <p class="muted">${st.recoveryLeft} of 8 recovery codes left.</p>
      <details class="adv"><summary>Turn off two-factor</summary>
        <label class="field">Password<input type="password" id="mf-pw" autocomplete="current-password"></label>
        <label class="field">Current code (or a recovery code)<input id="mf-code" inputmode="numeric" autocomplete="one-time-code"></label>
        <div class="modal-foot"><button class="btn danger" id="mf-off">Turn off</button></div>
      </details>
      <div class="modal-foot"><button class="btn primary" data-close>Done</button></div>`);
        return el.addEventListener('click', async (e) => {
            if (e.target.closest('[data-close]'))
                return closeModal();
            if (e.target.id === 'mf-off') {
                try {
                    await api('/api/mfa/disable', { method: 'POST', body: { password: $('#mf-pw', el).value, code: $('#mf-code', el).value } });
                    closeModal();
                    toast('Two-factor is off');
                }
                catch (err) {
                    toast(err.message);
                }
            }
        });
    }
    const setup = await api('/api/mfa/setup', { method: 'POST' });
    const el = modal(`${head}
    <p>1. Scan this with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Authy…).</p>
    <div class="qr-wrap"><div id="mf-qr"></div></div>
    <details class="adv"><summary>Can’t scan? Enter this key instead</summary><code class="secret">${esc(setup.secret.match(/.{1,4}/g).join(' '))}</code></details>
    <label class="field">2. Enter the 6-digit code the app shows<input id="mf-code" inputmode="numeric" autocomplete="one-time-code" placeholder="123456"></label>
    <div class="modal-foot"><button class="btn" data-close>Cancel</button><button class="btn primary" id="mf-on">Turn on</button></div>`);
    loadQrLib().then(() => new window.QRCode($('#mf-qr', el), { text: setup.uri, width: 184, height: 184, colorDark: '#000000', colorLight: '#ffffff' }))
        .catch(() => { $('#mf-qr', el).innerHTML = '<p class="muted">Couldn’t load the QR code. Use the key below instead.</p>'; el.querySelector('.adv').open = true; });
    el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-close]'))
            return closeModal();
        if (e.target.id !== 'mf-on')
            return;
        try {
            const { recovery } = await api('/api/mfa/enable', { method: 'POST', body: { code: $('#mf-code', el).value } });
            const done = modal(`<div class="modal-head"><h2>Two-factor is on</h2></div>
        <p>Save these recovery codes somewhere safe, like a password manager. Each one works once if you lose your phone. You won’t see them again.</p>
        <pre class="codes">${recovery.map(esc).join('\n')}</pre>
        <div class="modal-foot"><button class="btn" id="mf-copy">Copy</button><button class="btn primary" data-close>I saved them</button></div>`, { sticky: true });
            done.addEventListener('click', (ev) => {
                if (ev.target.id === 'mf-copy')
                    clip(recovery.join('\n')).then((ok) => toast(ok ? 'Copied' : 'Copy failed; select and copy them instead'));
                if (ev.target.closest('[data-close]'))
                    closeModal();
            });
        }
        catch (err) {
            toast(err.message);
        }
    });
}
function rejectModal(id) {
    const el = modal(`<div class="modal-head"><h2>Reject</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div>
    <label class="field">Tell the bot why or what to do instead (optional)<textarea id="rj" rows="3" placeholder="Don't offer a discount above 10%."></textarea></label>
    <div class="modal-foot"><button class="btn" data-close>Cancel</button><button class="btn primary" id="rj-go">Reject</button></div>`);
    el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-close]'))
            closeModal();
        if (e.target.id === 'rj-go') {
            await decide(id, 'reject', { note: $('#rj', el).value.trim() });
            closeModal();
        }
    });
}
async function decide(id, decision, extra = {}) {
    JUST.set(id, decision);
    setTimeout(() => JUST.delete(id), 4000);
    document.querySelector(`[data-approve="${id}"]`)?.closest('.approval')?.classList.add('going', decision);
    try {
        await api(`/api/approvals/${id}`, { method: 'POST', body: { decision, ...extra } });
    }
    catch (e) {
        toast(e.message);
    }
}
export { activityLogModal, appearanceModal, botPluginsModal, ccPluginsModal, claudeModal, computerModal, decide, localModelModal, dictationModal, languageModal, marketModal, mfaModal, rejectModal, serverModal };
