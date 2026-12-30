// Generated from src/public/gallery.ts by npm run build. Edit the TypeScript source.
import { closestHtml } from './dom.js';
// Images: the pictures in your chats, as a page like Documents (library.js). Server: GET /api/drive/images.
// Views: All, You sent, From bots. Grouped by day and by who sent them, with a badge on each; filter by bot, search the
// descriptions; a viewer with ← → between images, the description, the chat it came from and Download.
import { api, avatar, bot, clip, download, esc, fmtSize, ICON, openThread, svg, timeAgo, toast } from './app.js';
// A plain string, not svg(): app.js imports this module before its own helpers exist.
const IMG_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>';
const G = { view: 'all', bot: '', q: '', offset: 0, items: [], total: 0, seq: 0 };
const VIEWS = { all: 'All', sent: 'You sent', made: 'From bots' };
export { IMG_ICON };
const fileUrl = (i) => `/api/files/${i.upload}/${encodeURIComponent(i.name)}`;
function dayLabel(sec) {
    const d = new Date(sec * 1000), now = new Date(), start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000;
    if (sec >= start)
        return 'Today';
    if (sec >= start - 86400)
        return 'Yesterday';
    if (sec >= start - 6 * 86400)
        return 'Earlier this week';
    return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}
const byName = (i) => (i.bot != null ? bot(i.bot)?.name || 'A bot' : 'You');
export function renderGallery(main) {
    if (main.querySelector('.gallery'))
        return;
    main.innerHTML = `<header class="head"><button class="icon-btn menu-btn" data-act="menu" aria-label="Menu">${ICON.menu}</button>
    <b>Images</b></header>
    <div class="library gallery"><div class="lib-inner">
      <div class="lib-tools"><h2>Images <span data-total></span></h2>
        <label>${ICON.search}<input type="search" aria-label="Search images" placeholder="Search tags, descriptions and chats" maxlength="200"></label>
        <select aria-label="Filter by bot" data-gal-bot><option value="">All bots</option></select></div>
      <div class="lib-views"><button data-gal-view="all">All</button><button data-gal-view="sent">You sent</button><button data-gal-view="made">From bots</button></div>
      <div class="gal-tags" aria-label="Tags"></div>
      <div data-results aria-live="polite">Loading images…</div>
      <div class="lib-pages"></div>
    </div></div>`;
    const root = main.querySelector('.lib-inner'), find = (s) => root.querySelector(s);
    const results = find('[data-results]'), search = find('[type=search]'), botSel = find('[data-gal-bot]');
    search.value = G.q;
    let timer;
    async function load() {
        const token = ++G.seq;
        root.querySelectorAll('[data-gal-view]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.galView === G.view));
        try {
            const data = await api('/api/drive/images?' + new URLSearchParams({ view: G.view, bot: G.bot, q: G.q, offset: String(G.offset) }));
            if (token !== G.seq || !root.isConnected)
                return;
            G.items = data.items;
            G.total = data.total;
            find('[data-total]').textContent = data.total;
            for (const [v, t] of Object.entries(VIEWS))
                root.querySelector(`[data-gal-view="${v}"]`).textContent = t + (data.counts[v] ? ` · ${data.counts[v]}` : '');
            botSel.hidden = G.view === 'sent';
            const opts = data.bots.map((id) => [id, bot(id)?.name || `Bot ${id}`]).sort((a, b) => a[1].localeCompare(b[1]));
            botSel.innerHTML = '<option value="">All bots</option>' + opts.map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('');
            botSel.value = opts.some(([id]) => String(id) === G.bot) ? G.bot : '';
            const words = G.q.toLowerCase().split(/\s+/).filter(Boolean);
            find('.gal-tags').innerHTML = data.tags.map((t) => `<button data-gal-tag="${esc(t.tag)}" aria-pressed="${words.includes(t.tag)}">${esc(t.tag)}<small>${t.n}</small></button>`).join('')
                + (data.tagging ? `<span class="gal-tagging">Tagging ${data.tagging} image${data.tagging > 1 ? 's' : ''}…</span>` : '');
            results.className = 'gal-results';
            if (!data.items.length) {
                const filtered = G.q || G.bot;
                results.innerHTML = `<div class="lib-empty">${IMG_ICON}<b>${filtered ? 'No matching images' : G.view === 'made' ? 'No images from bots yet' : G.view === 'sent' ? 'You haven’t sent any images yet' : 'No images yet'}</b>
          ${filtered ? '<button class="link" data-gal-clear>Show all images</button>'
                    : '<span>Ask any bot for a picture in chat. Bots on a ChatGPT model make it themselves; others make it on your ChatGPT plan.</span>'}</div>`;
            }
            else {
                const days = [];
                for (const i of data.items) {
                    const label = dayLabel(i.at);
                    if (days.at(-1)?.label !== label)
                        days.push({ label, bot: [], you: [] });
                    days.at(-1)[i.from].push(i);
                }
                G.items = days.flatMap((d) => [...d.bot, ...d.you]); // the viewer's arrows follow the page
                let n = 0;
                const part = (list, title) => (list.length ? `${G.view === 'all' ? `<h4>${title} <small>${list.length}</small></h4>` : ''}<div class="gal-grid">${list.map((i) => tile(i, n++)).join('')}</div>` : '');
                results.innerHTML = days.map((d) => `<section class="gal-day"><h3>${esc(d.label)}</h3>${part(d.bot, 'From bots')}${part(d.you, 'You sent')}</section>`).join('');
            }
            find('.lib-pages').innerHTML = data.total > 60 ? `<button class="btn small" data-gal-prev ${!G.offset ? 'disabled' : ''}>Previous</button>
        ${G.offset + 1}–${G.offset + data.items.length} of ${data.total}<button class="btn small" data-gal-next ${G.offset + data.items.length >= data.total ? 'disabled' : ''}>Next</button>` : '';
        }
        catch (err) {
            if (token !== G.seq)
                return;
            results.innerHTML = `<div class="lib-empty">${esc(err.message)} <button class="btn" data-gal-retry>Try again</button></div>`;
        }
    }
    function tile(i, n) {
        const b = i.bot != null ? bot(i.bot) : null;
        return `<button class="gal-tile" data-gal-open="${n}" title="${esc(i.prompt || i.name)}">
      <img src="${fileUrl(i)}" alt="${esc(i.prompt || i.name)}" loading="lazy" decoding="async">
      <span class="gal-from ${i.from}">${i.from === 'you' ? 'You' : 'Bot'}</span>
      <span class="gal-cap">${b ? avatar(b, 20) : ''}<span><b>${esc(byName(i))}</b><small>${esc(i.caption || i.prompt || i.chat || i.name)}</small></span></span></button>`;
    }
    root.addEventListener('gallery-change', () => { clearTimeout(timer); timer = setTimeout(load, 300); });
    search.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { G.q = search.value.trim(); G.offset = 0; load(); }, 220); };
    botSel.onchange = () => { G.bot = botSel.value; G.offset = 0; load(); };
    root.addEventListener('click', (e) => {
        const el = e.target.closest('button');
        if (!el)
            return;
        if (el.dataset.galView) {
            G.view = el.dataset.galView;
            if (G.view === 'sent')
                G.bot = '';
            G.offset = 0;
            load();
        }
        else if (el.dataset.galOpen != null)
            viewer(Number(el.dataset.galOpen), (tag) => { search.value = tag; G.q = tag; G.offset = 0; load(); });
        else if (el.dataset.galTag) {
            const t = el.dataset.galTag, words = G.q.toLowerCase().split(/\s+/).filter(Boolean);
            G.q = words.includes(t) ? words.filter((w) => w !== t).join(' ') : [...words, t].join(' ');
            search.value = G.q;
            G.offset = 0;
            load();
        }
        else if ('galClear' in el.dataset) {
            G.q = '';
            G.bot = '';
            search.value = '';
            load();
        }
        else if ('galRetry' in el.dataset)
            load();
        else if ('galPrev' in el.dataset) {
            G.offset = Math.max(0, G.offset - 60);
            load();
            root.closest('.library').scrollTop = 0;
        }
        else if ('galNext' in el.dataset) {
            G.offset += 60;
            load();
            root.closest('.library').scrollTop = 0;
        }
    });
    load();
}
// Full-screen viewer: the image on the left, its details on the right (below it on a phone).
function viewer(n, onTag = (_tag) => { }) {
    document.querySelector('.gal-viewer')?.remove();
    const box = document.createElement('div');
    box.className = 'gal-viewer';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Image');
    document.body.append(box);
    const prevFocus = document.activeElement;
    const close = () => { box.remove(); removeEventListener('keydown', onKey, true); prevFocus?.focus?.(); };
    function show() {
        const i = G.items[n];
        if (!i)
            return close();
        const b = i.bot != null ? bot(i.bot) : null;
        box.innerHTML = `<div class="gal-stage"><img src="${fileUrl(i)}" alt="${esc(i.prompt || i.name)}">
        ${n > 0 ? `<button class="icon-btn gal-nav prev" data-gal-go="-1" aria-label="Previous image">${svg('<path d="m15 6-6 6 6 6"/>')}</button>` : ''}
        ${n < G.items.length - 1 ? `<button class="icon-btn gal-nav next" data-gal-go="1" aria-label="Next image">${svg('<path d="m9 6 6 6-6 6"/>')}</button>` : ''}</div>
      <aside class="gal-info"><div class="gal-info-head"><span>${n + 1} of ${G.items.length}</span>
          <button class="icon-btn" data-gal-x aria-label="Close">${ICON.x || svg('<path d="M6 6l12 12M18 6 6 18"/>')}</button></div>
        <div class="gal-by">${b ? avatar(b, 32) : ''}<span><b>${esc(byName(i))}</b><small>${new Date(i.at * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} · ${timeAgo(i.at)}</small></span></div>
        ${i.caption || i.prompt ? `<h4>Description</h4><p class="gal-prompt">${esc(i.caption || i.prompt)}</p>` : ''}
        ${i.tags.length ? `<h4>Tags</h4><div class="gal-tags in-viewer">${i.tags.map((t) => `<button data-gal-vtag="${esc(t)}" title="Show images tagged ${esc(t)}">${esc(t)}</button>`).join('')}</div>`
            : i.tagged ? '' : '<h4>Tags</h4><p class="gal-prompt muted">Tagging…</p>'}
        <h4>Details</h4><dl><dt>File</dt><dd>${esc(i.name)}</dd><dt>Size</dt><dd>${fmtSize(i.size)}</dd>
          ${i.chat ? `<dt>Chat</dt><dd>${esc(i.chat)}</dd>` : ''}
          ${i.generated ? `<dt>Made with</dt><dd>${i.via === 'handoff' ? 'ChatGPT plan, for this bot' : 'ChatGPT, by this bot'}</dd>` : ''}</dl>
        <div class="gal-actions"><button class="btn primary small" data-gal-dl>Download</button>
          ${i.chat ? '<button class="btn small" data-gal-chat>Open chat</button>' : ''}
          ${i.caption || i.prompt ? '<button class="btn small" data-gal-copy>Copy description</button>' : ''}</div></aside>`;
        box.querySelector('[data-gal-x]').focus();
    }
    box.addEventListener('click', (e) => {
        const el = closestHtml(e.target, 'button');
        if (!el) {
            if (e.target === box || e.target.classList.contains('gal-stage'))
                close();
            return;
        }
        const i = G.items[n];
        if (el.dataset.galGo) {
            n += Number(el.dataset.galGo);
            show();
        }
        else if (el.dataset.galVtag) {
            close();
            onTag(el.dataset.galVtag);
        }
        else if ('galX' in el.dataset)
            close();
        else if ('galDl' in el.dataset)
            download(fileUrl(i) + '?download=1', i.name);
        else if ('galChat' in el.dataset) {
            close();
            openThread(i.thread);
        }
        else if ('galCopy' in el.dataset)
            clip(i.caption || i.prompt).then((ok) => toast(ok ? 'Description copied' : 'Couldn’t copy'));
    });
    function onKey(e) {
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            close();
        }
        else if (e.key === 'ArrowLeft' && n > 0) {
            n--;
            show();
        }
        else if (e.key === 'ArrowRight' && n < G.items.length - 1) {
            n++;
            show();
        }
    }
    addEventListener('keydown', onKey, true);
    show();
}
