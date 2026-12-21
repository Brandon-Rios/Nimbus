// Generated from src/public/library.ts by npm run build. Edit the TypeScript source.
import { api, bot, closeModal, copyText, download, esc, ICON, modal, svg, timeAgo, toast } from './app.js';
import { DOC, openDoc, reloadDoc } from './docedit.js';
// embedded: shown as the Documents section inside Files (no page header of its own).
export function renderLibrary(main, { embedded = false } = {}) {
    if (main.querySelector('.library'))
        return main.querySelector('.lib-inner')?.dispatchEvent(new Event('library-change'));
    const templates = [
        ['Blank document', '', 'M12 5v14M5 12h14'],
        ['Meeting notes', '## Agenda\n\n- Topic to discuss\n\n## Decisions\n\nRecord the decision and why it matters.\n\n## Follow-up\n\n- [ ] Action · owner · due date', 'M5 6h14v14H5zM8 3v5m8-5v5M5 10h14m-11 4h5m-5 3h3'],
        ['Project brief', '## Objective\n\nDescribe the outcome and who it helps.\n\n## Scope\n\n- In scope\n- Out of scope\n\n## Milestones\n\n| Deliverable | Owner | Due |\n| --- | --- | --- |\n| First draft | | |\n\n## Success criteria\n\n- [ ] Define a measurable result', 'M4 21V4m0 1c6-5 10 5 16 0v10c-6 5-10-5-16 0'],
        ['Weekly update', '## Highlights\n\n- What changed this week\n\n## Progress\n\n| Goal | Status | Next step |\n| --- | --- | --- |\n| | | |\n\n## Blockers\n\nWhat do you need from the team?\n\n## Next week\n\n- [ ] First priority', 'M3 18h18M5 14l5-5 4 3 6-7m-5 0h5v5'],
        ['Checklist', '## To do\n\n- [ ] First step\n- [ ] Second step\n- [ ] Final review\n\n## Notes\n\nAdd links or details here.', 'M3 6l2 2 4-5M3 16l2 2 4-5M12 6h9m-9 10h9'],
    ];
    const views = [['all', 'All documents'], ['starred', 'Starred'], ['review', 'Open comments'], ['bots', 'By bots'], ['archive', 'Archive']];
    const star = svg('<path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9z"/>');
    const buttons = `<button class="btn small" data-lib-import title="Import Markdown or plain text">Import</button>
      <button class="btn primary small" data-template="0">${ICON.plus} New document</button>`;
    main.innerHTML = `${embedded ? '' : `<header class="head"><button class="icon-btn menu-btn" data-act="menu" aria-label="Menu">${ICON.menu}</button>
    <b>Documents</b><div class="actions" style="margin-left:auto">${buttons}</div></header>`}
    <div class="library${embedded ? ' embedded' : ''}"><div class="lib-inner">${embedded ? `<div class="lib-head-actions">${buttons}</div>` : ''}
      <input type="file" hidden accept=".md,.markdown,.txt,text/plain,text/markdown" data-lib-file>
      <h2>Start writing</h2><div class="lib-templates">${templates.map(([title, , path], i) => `<button data-template="${i}"><span>${svg(`<path d="${path}"/>`, 21)}</span>${title}</button>`).join('')}</div>
      <div class="lib-tools"><h2>Library <span data-total></span></h2>
        <label>${ICON.search}<input type="search" aria-label="Search documents" placeholder="Search titles and text" maxlength="200"></label>
        <select aria-label="Sort documents"><option value="updated">Last edited</option><option value="created">Newest first</option><option value="title">Title A–Z</option><option value="bot">Bot, then last edited</option></select>
        <button class="icon-btn" data-layout aria-label="Switch layout"></button></div>
      <div class="lib-views">${views.map(([k, n]) => `<button data-lib-view="${k}">${n}</button>`).join('')}</div>
      <div class="lib-bots" role="group" aria-label="Filter by bot"></div>
      <div data-results aria-live="polite">Loading documents…</div>
      <div class="lib-pages"></div>
    </div></div>`;
    const root = main.querySelector('.lib-inner');
    const find = s => root.querySelector(s);
    const search = find('[type=search]'), sort = find('select'), results = find('[data-results]');
    let view = 'all', offset = 0, seq = 0, timer, busy = false, botSel = '';
    let rows = [], list = localStorage.docLayout === 'list';
    function layout() {
        results.className = list ? 'lib-list' : 'lib-grid';
        find('[data-layout]').innerHTML = list ? ICON.grid : svg('<path d="M4 6h16M4 12h16M4 18h16"/>');
        find('[data-layout]').title = list ? 'Show grid' : 'Show list';
    }
    layout();
    function card(d) {
        const author = d.bot_id ? bot(d.bot_id)?.name || 'Bot' : 'Workspace';
        const label = d.starred ? 'Remove star' : 'Star document';
        return `<article data-id="${esc(d.id)}" class="lib-card">
      <button class="lib-open" data-read>
        <span class="lib-title">${ICON.file}<b>${esc(d.title)}</b></span>
        <span class="lib-preview">${esc(d.preview || 'No text yet')}</span>
        <small>${esc(author)} · ${timeAgo(d.updated_at)} · v${d.rev}${d.comments ? ` · ${d.comments} open` : ''}</small>
      </button>
      <div class="lib-actions"><button class="icon-btn" data-star aria-label="${label}" title="${label}" aria-pressed="${!!d.starred}">${star}</button>
        <button class="icon-btn" aria-label="Document actions" title="Document actions" data-more-doc>${ICON.dots}</button></div>
    </article>`;
    }
    async function load() {
        const token = ++seq;
        root.querySelectorAll('[data-lib-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.libView === view));
        try {
            const query = new URLSearchParams({ library: '1', view, offset: String(offset), q: search.value.trim(), sort: sort.value, bot: botSel });
            const data = await api('/api/docs?' + query);
            if (token !== seq || !root.isConnected)
                return;
            if (!Array.isArray(data.items))
                throw new Error('The server needs to reload the document library.');
            if (!data.items.length && offset) {
                offset = 0;
                return load();
            }
            rows = data.items;
            find('[data-total]').textContent = data.total;
            const filtered = search.value.trim() || view !== 'all' || botSel;
            // Bot chips: who made what, with counts; the workspace's own documents are "No bot".
            const chips = [['', 'All bots', null], ...(data.bots || []).map((b) => [b.id == null ? 'none' : String(b.id), b.id == null ? 'No bot' : b.name || 'Removed bot', b.n])];
            find('.lib-bots').innerHTML = chips.length > 2 ? chips.map(([k, n, c]) => `<button data-bot="${esc(k)}" aria-pressed="${botSel === k}">${k && k !== 'none' ? `<span class="lib-dot" style="background:${esc(bot(Number(k))?.color || '#c9c2f0')}"></span>` : ''}${esc(n)}${c != null ? ` <small>${c}</small>` : ''}</button>`).join('') : '';
            // By bots (or the bot sort): a heading each time the bot changes.
            const grouped = view === 'bots' || sort.value === 'bot';
            let last;
            results.innerHTML = rows.map((d) => {
                const head = grouped && d.bot_id !== last ? `<h3 class="lib-group">${esc(d.bot_id ? bot(d.bot_id)?.name || 'Removed bot' : 'No bot')}</h3>` : '';
                last = d.bot_id;
                return head + card(d);
            }).join('') || `<div class="lib-empty">${ICON.file}
        <b>${filtered ? 'No matching documents' : 'Your library is empty'}</b>
        ${filtered ? '<button class="link" data-clear>Show all documents</button>' : '<span>Choose a template above or import a Markdown or text file.</span>'}</div>`;
            find('.lib-pages').innerHTML = data.total > 24 ? `<button class="btn small" data-prev ${!offset ? 'disabled' : ''}>Previous</button>
        ${offset + 1}–${offset + rows.length} of ${data.total}<button class="btn small" data-next ${offset + rows.length >= data.total ? 'disabled' : ''}>Next</button>` : '';
        }
        catch (err) {
            if (token !== seq)
                return;
            results.innerHTML = `<div class="lib-empty">${esc(err.message)} <button class="btn" data-retry-docs>Try again</button></div>`;
            find('.lib-pages').innerHTML = '';
        }
    }
    const later = () => { clearTimeout(timer); timer = setTimeout(load, 220); };
    root.addEventListener('library-change', later);
    search.oninput = () => { ++seq; offset = 0; later(); };
    sort.onchange = () => { offset = 0; load(); };
    async function create(title, markdown) {
        if (busy)
            return;
        busy = true;
        try {
            const doc = await api('/api/docs', { method: 'POST', body: { title, markdown } });
            view = 'all';
            offset = 0;
            search.value = '';
            sort.value = 'updated';
            load();
            if (root.isConnected)
                await openDoc(doc.id, { fresh: true });
        }
        catch (err) {
            toast(err.message);
        }
        finally {
            busy = false;
        }
    }
    find('[data-lib-file]').onchange = async (e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file)
            return;
        if (!/\.(md|markdown|txt)$/i.test(file.name) || file.size > 1000000)
            return toast('Choose a Markdown or text file up to 1 MB.');
        try {
            const text = await file.text();
            const title = text.match(/^#\s+([^\n]+)/)?.[1] || file.name.replace(/\.[^.]+$/, '');
            await create(title, text);
        }
        catch (err) {
            toast(err.message);
        }
    };
    function actions(d) {
        const box = modal(`<div class="modal-head"><h2>Document actions</h2><button class="icon-btn" aria-label="Close" data-dismiss>${ICON.close}</button></div>
      <form class="lib-rename"><label class="field">Title<input maxlength="200" required value="${esc(d.title)}"></label><button class="btn">Rename</button></form>
      <div class="lib-options"><button class="btn" data-copy-link>Copy link</button>
      <button class="btn" data-archive>${d.archived ? 'Restore to library' : 'Archive'}</button></div>
      <p class="muted small">Stars and archives are shared across the workspace. Archived documents remain accessible by link.</p>
      <h3>Download</h3><div class="lib-options">${[['md', 'Markdown'], ['docx', 'Word'], ['pdf', 'PDF']].map(([k, n]) => `<button class="btn" data-format="${k}">${n}</button>`).join('')}</div>`);
        const update = async (action) => {
            try {
                await action();
                closeModal();
                load();
            }
            catch (err) {
                toast(err.message);
            }
        };
        box.querySelector('form').onsubmit = e => {
            e.preventDefault();
            const title = box.querySelector('input').value.trim();
            if (!title)
                return toast('Enter a title.');
            update(async () => {
                await api(`/api/docs/${d.id}/ops`, { method: 'POST', body: { title, ops: [] } });
                if (DOC.id === d.id)
                    await reloadDoc();
            });
        };
        box.onclick = e => {
            const b = e.target.closest('button');
            if (!b)
                return;
            if ('dismiss' in b.dataset)
                closeModal();
            if ('copyLink' in b.dataset)
                copyText(`${location.origin}/#doc:${d.id}`);
            if (b.dataset.format)
                download(`/api/docs/${d.id}/export/${b.dataset.format}`);
            if ('archive' in b.dataset)
                update(() => flag(d, 'archived'));
        };
    }
    const flag = (d, field) => api(`/api/docs/${d.id}/library`, { method: 'PATCH', body: { field, value: !d[field] } });
    root.onclick = async (e) => {
        const b = e.target.closest('button');
        if (!b)
            return;
        const a = b.dataset;
        if ('template' in a) {
            const [title, text] = templates[a.template];
            return create(text ? title : 'Untitled', text);
        }
        if ('layout' in a) {
            list = !list;
            localStorage.docLayout = list ? 'list' : 'grid';
            return layout();
        }
        if ('clear' in a) {
            view = 'all';
            search.value = '';
            offset = 0;
            botSel = '';
        }
        if ('bot' in a) {
            botSel = a.bot;
            offset = 0;
        }
        if (a.libView) {
            view = a.libView;
            offset = 0;
            botSel = view === 'bots' && botSel === 'none' ? '' : botSel;
        }
        if ('prev' in a || 'next' in a) {
            offset += 'prev' in a ? -24 : 24;
            find('.lib-tools').scrollIntoView({ block: 'start' });
        }
        const d = rows.find(r => r.id === b.closest('[data-id]')?.dataset.id);
        if (d) {
            if ('read' in a)
                return openDoc(d.id);
            if ('moreDoc' in a)
                return actions(d);
            if ('star' in a) {
                try {
                    await flag(d, 'starred');
                }
                catch (err) {
                    return toast(err.message);
                }
            }
        }
        await load();
    };
    (embedded ? find('.lib-head-actions') : main.querySelector('.head')).onclick = e => {
        if (e.target.closest('[data-lib-import]'))
            find('[data-lib-file]').click();
        if (e.target.closest('[data-template]'))
            create('Untitled', '');
    };
    load();
}
