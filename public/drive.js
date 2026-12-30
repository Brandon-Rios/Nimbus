// Generated from src/public/drive.ts by npm run build. Edit the TypeScript source.
import { viewHeight } from './usagebar.js';
import { closestHtml } from './dom.js';
import { feat, offToast } from './features.js';
// Files: every file in Nimbus in one place, like a cloud drive (server: drive.js).
// My files (folders), Recent, Starred, From chats, Trash; list and grid; search; multi-select with click, Shift,
// Ctrl and the keyboard; drag to move; drop files or whole folders from the computer to upload (streamed, with
// progress, 3 at a time); right-click menu; details with versions; full-screen preview with ← → between files.
import { highlight, langOf } from './hl.js';
import { is3d, is3dSource, mountViewer, thumbSlot, CUBE } from './viewer3d.js';
let X = {};
export function initDrive(ctx) { X = ctx; }
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const D = {
    open: false, view: 'files', folder: null, chat: null, q: '', path: [], folders: [], files: [], chats: null,
    sel: new Set(), anchor: null, focus: null, layout: localStorage.driveLayout || 'list', info: localStorage.driveInfo === '1',
    sort: (() => { try {
        return JSON.parse(localStorage.driveSort) || { k: 'name', dir: 1 };
    }
    catch {
        return { k: 'name', dir: 1 };
    } })(),
    seq: 0, loading: false, renaming: null, usage: null, back: ''
};
const VIEWS = [['files', 'My files', 'home'], ['documents', 'Documents', 'doc'], ['recent', 'Recent', 'clock'], ['starred', 'Starred', 'star'], ['chats', 'From chats', 'chat'], ['trash', 'Trash', 'trash']];
const TRASH_DAYS = 30;
// ---------- icons: one set, 24px grid, 1.75 stroke ----------
const sv = (d, extra = '') => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`;
const I = {
    home: sv('<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>'),
    clock: sv('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
    star: sv('<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>'),
    starOn: sv('<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" fill="currentColor"/>'),
    chat: sv('<path d="M4 5h16v11H9l-5 4z"/>'),
    trash: sv('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>'),
    folder: sv('<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>'),
    folderFill: sv('<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" fill="currentColor" fill-opacity=".18"/>'),
    plus: sv('<path d="M12 5v14M5 12h14"/>'),
    upload: sv('<path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>'),
    folderUp: sv('<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/><path d="M12 17v-6M9.5 13.5 12 11l2.5 2.5"/>'),
    download: sv('<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>'),
    search: sv('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>'),
    list: sv('<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>'),
    grid: sv('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'),
    info: sv('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>'),
    move: sv('<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/><path d="M9 14h6M13 11.5l2.5 2.5-2.5 2.5"/>'),
    copy: sv('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'),
    pen: sv('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>'),
    restore: sv('<path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.6"/><path d="M4 4v4.6h4.6"/>'),
    close: sv('<path d="M6 6l12 12M18 6 6 18"/>'),
    back: sv('<path d="M15 5l-7 7 7 7"/>'),
    next: sv('<path d="m9 5 7 7-7 7"/>'),
    chev: sv('<path d="m9 6 6 6-6 6"/>', ' width="14" height="14"'),
    more: sv('<circle cx="5" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="19" cy="12" r="1.2" fill="currentColor"/>'),
    open: sv('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
    sort: sv('<path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/>'),
    check: sv('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
    // file kinds
    doc: sv('<path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M8.5 13h7M8.5 16.5h7"/>'),
    sheet: sv('<path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M8 12h8v6H8zM12 12v6M8 15h8"/>'),
    slides: sv('<path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5"/><rect x="8" y="12" width="8" height="5" rx=".8"/>'),
    pdf: sv('<path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M8 17v-4h1.5a1.25 1.25 0 0 1 0 2.5H8M13 13v4h1a2 2 0 0 0 0-4z"/>'),
    image: sv('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 5-5 4 4 2.5-2.5L20 19"/>'),
    video: sv('<rect x="3" y="5.5" width="13" height="13" rx="2"/><path d="m16 10.5 5-3v9l-5-3z"/>'),
    audio: sv('<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>'),
    model: CUBE,
    archive: sv('<path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M10 3v2h2v2h-2v2h2v2h-2v2.5"/><rect x="9" y="13.5" width="3" height="3" rx=".6"/>'),
    code: sv('<path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M10 12l-2 2.5 2 2.5M14 12l2 2.5-2 2.5"/>'),
    web: sv('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.6 5.6 3.6 9s-1.1 6.4-3.6 9c-2.5-2.6-3.6-5.6-3.6-9S9.5 5.6 12 3z"/>'),
    text: sv('<path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5M8.5 12h7M8.5 15h7M8.5 18h4"/>'),
    other: sv('<path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5"/>')
};
// ---------- what a file is ----------
const ext = (n) => (/\.([^.]+)$/.exec(n)?.[1] || '').toLowerCase();
function kindOf(f) {
    if (f.type === 'folder')
        return 'folder';
    const e = ext(f.name), m = f.mime || '';
    if (/^image\//.test(m) || /^(png|jpe?g|gif|webp|avif|svg|bmp|heic)$/.test(e))
        return 'image';
    if (/^video\//.test(m) || /^(mp4|webm|mov|m4v|mkv|avi)$/.test(e))
        return 'video';
    if (/^audio\//.test(m) || /^(mp3|wav|ogg|m4a|flac|aac)$/.test(e))
        return 'audio';
    if (is3d(f.name) || is3dSource(f.name))
        return 'model';
    if (e === 'pdf')
        return 'pdf';
    if (/^(docx?|odt|rtf|pages)$/.test(e))
        return 'doc';
    if (/^(xlsx?|ods|csv|tsv|numbers)$/.test(e))
        return 'sheet';
    if (/^(pptx?|odp|key)$/.test(e))
        return 'slides';
    if (/^(zip|tar|gz|tgz|7z|rar|bz2|xz|apk)$/.test(e))
        return 'archive';
    if (/^html?$/.test(e))
        return 'web';
    if (/^(js|mjs|ts|tsx|jsx|py|sh|ps1|json|ya?ml|toml|css|go|rs|java|c|cpp|h|cs|rb|php|sql|xml|ini|conf)$/.test(e))
        return 'code';
    if (/^(txt|md|log)$/.test(e) || /^text\//.test(m))
        return 'text';
    return 'other';
}
const KIND_NAME = { model: '3D model', folder: 'Folder', image: 'Image', video: 'Video', audio: 'Audio', pdf: 'PDF', doc: 'Document', sheet: 'Spreadsheet', slides: 'Presentation', archive: 'Archive', web: 'Web page', code: 'Code', text: 'Text', other: 'File' };
const previewOf = (k) => ({ model: 'model', image: 'image', video: 'video', audio: 'audio', pdf: 'pdf', doc: 'office', sheet: 'office', slides: 'office', web: 'html', code: 'text', text: 'text' }[k] || 'none');
const fileUrl = (f, dl) => `/api/files/${f.upload}/${encodeURIComponent(f.name)}${dl ? '?download=1' : ''}`;
const key = (it) => (it.type === 'folder' ? 'd:' : 'f:') + it.id;
const byKey = (k) => (k[0] === 'd' ? D.folders : D.files).find((x) => x.id === Number(k.slice(2)));
const esc = (s) => X.esc(String(s ?? ''));
function size(n) {
    if (n == null)
        return '';
    if (n < 1024)
        return n + ' B';
    const u = ['KB', 'MB', 'GB', 'TB'];
    let i = -1;
    do {
        n /= 1024;
        i++;
    } while (n >= 1024 && i < 3);
    return (n < 10 ? n.toFixed(1) : Math.round(n)) + ' ' + u[i];
}
function when(sec) {
    if (!sec)
        return '';
    const d = new Date(sec * 1000), now = new Date();
    if (Date.now() / 1000 - sec < 3600 * 20 && d.getDate() === now.getDate())
        return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}
const fullWhen = (sec) => (sec ? new Date(sec * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
// ---------- open / close ----------
export function openDrive(opts = {}) {
    if (!feat('files'))
        return offToast('files');
    if (opts.view === 'documents' && !feat('docs'))
        return offToast('docs');
    if (!D.open) {
        D.back = location.hash === '#files' ? '' : location.hash;
        if (location.hash !== '#files')
            history.pushState(null, '', '#files');
    }
    D.open = true;
    if (opts.view) {
        D.view = opts.view;
        D.folder = opts.folder ?? null;
        D.chat = opts.chat ?? null;
        D.q = '';
        D.sel.clear();
    }
    let root = $('#drive');
    if (!root) {
        root = document.createElement('div');
        root.id = 'drive';
        root.setAttribute('role', 'application');
        root.setAttribute('aria-label', 'Files');
        $('.app').append(root);
        shell(root);
    }
    document.body.classList.add('drive-open');
    root.hidden = false;
    X.renderSide();
    root.querySelector('[data-dv="close"]').focus({ preventScroll: true });
    load();
    usage();
}
export function closeDrive(fromHistory = false) {
    if (!D.open)
        return;
    if (UP.list.some((u) => u.state === 'up' || u.state === 'wait'))
        X.toast('Uploads keep going in the background');
    D.open = false;
    closeMenu();
    closeLightbox();
    const root = $('#drive');
    if (root)
        root.hidden = true;
    document.body.classList.remove('drive-open');
    X.renderSide();
    if (!fromHistory && location.hash === '#files')
        history.replaceState(null, '', D.back || location.pathname);
}
export const driveIsOpen = () => D.open;
addEventListener('hashchange', () => { if (D.open && location.hash !== '#files')
    closeDrive(true); });
// Something changed (an upload, a bot's new version, another tab): reload what's on screen, a moment later.
let changedT = 0;
export function driveChanged() { if (!D.open)
    return; clearTimeout(changedT); changedT = window.setTimeout(() => { if (!D.renaming)
    load(true); usage(); }, 350); }
function shell(root) {
    root.innerHTML = `<div class="dv">
    <nav class="dv-nav" aria-label="Files sections">
      <div class="dv-brand"><button class="icon-btn" data-dv="close" title="Close Files (Esc)" aria-label="Close Files">${I.back}</button><b>Files</b></div>
      <button class="btn primary dv-new" data-dv="new" aria-haspopup="menu">${I.plus}<span>New</span></button>
      <div class="dv-views">${VIEWS.map(([v, n, ic]) => `<button class="dv-view" title="${n}" aria-label="${n}" data-dvview="${v}" ${v === 'files' ? 'data-drop="root"' : ''}>${I[ic]}<span>${n}</span></button>`).join('')}</div>
      <div class="dv-store" aria-live="polite"></div>
    </nav>
    <section class="dv-main">
      <header class="dv-top">
        <label class="dv-search">${I.search}<input type="search" placeholder="Search all files" aria-label="Search all files" autocomplete="off" spellcheck="false"><kbd>/</kbd></label>
        <div class="dv-seg" role="group" aria-label="Layout"><button data-dv="layout-list" aria-label="List" title="List">${I.list}</button><button data-dv="layout-grid" aria-label="Grid" title="Grid">${I.grid}</button></div>
        <button class="icon-btn dv-infobtn" data-dv="info" aria-label="Details" title="Details (I)">${I.info}</button>
      </header>
      <div class="dv-bar"></div>
      <div class="dv-body" tabindex="0" aria-label="Files and folders"></div>
    </section>
    <aside class="dv-info" aria-label="Details"></aside>
    <div class="dv-drop" aria-hidden="true"><div>${I.upload}<b>Drop to upload</b><span></span></div></div>
  </div>
  <input type="file" class="dv-pick" multiple hidden><input type="file" class="dv-pickdir" webkitdirectory multiple hidden>`;
    wire(root);
}
// ---------- data ----------
async function load(quiet = false) {
    // Documents: the editable document library (stars, open comments, by bot, archive) lives inside Files.
    if (D.view === 'documents' && !D.q) {
        ++D.seq;
        D.loading = false;
        D.files = [];
        D.folders = [];
        D.chats = null;
        drawBar();
        drawNav();
        const body = $('.dv-body');
        if (body)
            X.renderLibrary(body, { embedded: true });
        return;
    }
    const seq = ++D.seq, p = new URLSearchParams({ view: D.view });
    if (D.folder != null)
        p.set('folder', D.folder);
    if (D.chat)
        p.set('chat', D.chat);
    if (D.q)
        p.set('q', D.q);
    D.loading = true;
    if (!quiet) {
        drawBar();
        drawNav();
        const body = $('.dv-body');
        if (body && !body.children.length)
            body.innerHTML = skeleton();
    }
    let d;
    try {
        d = await X.api('/api/drive/list?' + p);
    }
    catch (e) {
        if (seq !== D.seq)
            return;
        D.loading = false;
        if (/doesn.t exist/.test(e.message) && D.folder != null) {
            D.folder = null;
            return load();
        }
        $('.dv-body').innerHTML = `<div class="dv-empty">${I.other}<b>Couldn’t load your files</b><span>${esc(e.message)}</span><button class="btn" data-dv="retry">Try again</button></div>`;
        return;
    }
    if (seq !== D.seq)
        return;
    D.loading = false;
    Object.assign(D, { folders: d.folders, files: d.files, chats: d.chats, path: d.path });
    const have = new Set([...D.folders.map(key), ...D.files.map(key)]);
    for (const k of [...D.sel])
        if (!have.has(k))
            D.sel.delete(k);
    drawNav();
    drawBar();
    drawBody();
    drawInfo();
}
async function usage() {
    try {
        D.usage = await X.api('/api/drive/usage');
    }
    catch {
        return;
    }
    const u = D.usage, el = $('.dv-store');
    if (!el)
        return;
    const pct = u.total ? Math.min(100, ((u.total - u.free) / u.total) * 100) : 0;
    el.innerHTML = `<div class="dv-meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}" aria-label="Server disk used"><i style="width:${pct.toFixed(1)}%"></i></div>
    <p><b>${size(u.used)}</b> in ${u.files.toLocaleString()} file${u.files === 1 ? '' : 's'}${u.trash ? ` · ${size(u.trash)} in trash` : ''}</p>
    ${u.free != null ? `<p class="muted">${size(u.free)} free on the server</p>` : ''}`;
}
function sorted() {
    const { k, dir } = D.sort;
    const cmp = (a, b) => {
        let r = 0;
        if (k === 'size')
            r = (a.size ?? -1) - (b.size ?? -1);
        else if (k === 'updated')
            r = (D.view === 'trash' ? a.trashed - b.trashed : (a.updated || 0) - (b.updated || 0));
        else if (k === 'opened')
            r = Math.max(a.updated, a.opened || 0) - Math.max(b.updated, b.opened || 0);
        if (!r)
            r = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
        return r * dir;
    };
    // Recent keeps the server's order (newest activity first) until you pick a column.
    const files = D.view === 'recent' && !D.sortPicked ? D.files : [...D.files].sort(cmp);
    return [...[...D.folders].sort(cmp), ...files];
}
const visible = () => (D.chats && !D.chat ? [] : sorted());
// ---------- drawing ----------
function drawNav() {
    for (const b of $$('.dv-view')) {
        const on = b.dataset.dvview === D.view && !D.q;
        b.classList.toggle('on', on);
        on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
    }
    for (const b of $$('.dv-seg button'))
        b.classList.toggle('on', b.dataset.dv === 'layout-' + D.layout);
    $('.dv-infobtn')?.classList.toggle('on', D.info);
    $('.dv')?.classList.toggle('with-info', D.info);
}
function title() {
    if (D.q)
        return `<h1 class="dv-h">Results for “${esc(D.q)}”</h1>`;
    if (D.view === 'files') {
        const crumbs = [{ id: null, name: 'My files' }, ...D.path];
        // Long paths fold the middle, like Drive.
        const shown = crumbs.length > 4 ? [crumbs[0], { fold: crumbs.slice(1, -2) }, ...crumbs.slice(-2)] : crumbs;
        return `<nav class="dv-crumbs" aria-label="Folder path">${shown.map((c, i) => {
            if (c.fold)
                return `<button class="dv-crumb fold" data-dv="crumbs-more" aria-label="More folders">…</button>${I.chev}`;
            const last = i === shown.length - 1;
            return `<button class="dv-crumb${last ? ' here' : ''}" data-crumb="${c.id ?? ''}" data-drop="${c.id ?? 'root'}" ${last ? 'aria-current="page"' : ''}>${esc(c.name)}</button>${last ? '' : I.chev}`;
        }).join('')}</nav>`;
    }
    if (D.view === 'chats' && D.chat) {
        const name = D.files[0]?.chat?.name || 'Chat';
        return `<nav class="dv-crumbs"><button class="dv-crumb" data-dv="chats-root">From chats</button>${I.chev}<button class="dv-crumb here" aria-current="page">${esc(name)}</button></nav>`;
    }
    return `<h1 class="dv-h">${VIEWS.find((v) => v[0] === D.view)[1]}</h1>`;
}
function drawBar() {
    const bar = $('.dv-bar');
    if (!bar)
        return;
    const n = D.sel.size, inTrash = D.view === 'trash';
    if (n) {
        const items = [...D.sel].map(byKey).filter(Boolean), one = n === 1 ? items[0] : null, allStar = items.every((i) => i.starred);
        bar.innerHTML = `<div class="dv-selbar" role="toolbar" aria-label="Selection">
      <button class="icon-btn" data-dv="clear" aria-label="Clear selection" title="Clear (Esc)">${I.close}</button><b>${n} selected</b>
      <span class="dv-acts">${inTrash
            ? `<button class="btn small" data-dv="restore">${I.restore}<span>Restore</span></button><button class="btn small danger" data-dv="delete">${I.trash}<span>Delete forever</span></button>`
            : `${one && one.type === 'file' ? `<button class="btn small ghost" data-dv="preview">${I.open}<span>Open</span></button>` : ''}
          <button class="btn small ghost" data-dv="download">${I.download}<span>Download</span></button>
          <button class="btn small ghost" data-dv="move">${I.move}<span>Move</span></button>
          ${one ? `<button class="btn small ghost" data-dv="rename">${I.pen}<span>Rename</span></button>` : ''}
          <button class="btn small ghost" data-dv="${allStar ? 'unstar' : 'star'}">${allStar ? I.starOn : I.star}<span>${allStar ? 'Unstar' : 'Star'}</span></button>
          <button class="btn small ghost" data-dv="trash">${I.trash}<span>Trash</span></button>`}</span></div>`;
        return;
    }
    const count = D.folders.length + D.files.length;
    bar.innerHTML = `${title()}<span class="dv-bar-r">
    ${inTrash ? `<small class="muted">Deleted for good after ${TRASH_DAYS} days</small>${count ? '<button class="btn small ghost" data-dv="empty-trash">Empty trash</button>' : ''}` : ''}
    ${D.view === 'chats' && D.chat ? `<button class="btn small ghost" data-dv="open-chat">${I.chat}<span>Open chat</span></button>` : ''}
    ${!D.chats || D.chat ? `<button class="btn small ghost dv-sortbtn" data-dv="sort" aria-haspopup="menu">${I.sort}<span>${{ name: 'Name', updated: D.view === 'trash' ? 'Trashed' : 'Modified', size: 'Size', opened: 'Last opened' }[D.sort.k]}</span></button>` : ''}
  </span>`;
}
function skeleton() { return `<div class="dv-skel" aria-busy="true" aria-label="Loading">${'<i></i>'.repeat(8)}</div>`; }
function emptyState() {
    if (D.q)
        return [I.search, `No files match “${esc(D.q)}”`, 'Check the spelling, or search for part of the name.'];
    return {
        files: D.folder == null ? [I.folderUp, 'Your files live here', 'Drop files or folders in this panel, or use New. Files from your chats are under From chats.', true]
            : [I.folder, 'This folder is empty', 'Drop files here, or use New to upload or make a folder.', true],
        recent: [I.clock, 'Nothing recent yet', 'Files you upload, open or change show up here.'],
        starred: [I.star, 'No starred files', 'Star a file or folder to keep it one click away.'],
        chats: [I.chat, D.chat ? 'No files in this chat' : 'No chat files yet', 'Files you attach in a chat, and the ones bots make, show up here by chat.'],
        trash: [I.trash, 'Trash is empty', `Items you delete stay here for ${TRASH_DAYS} days, then go for good.`]
    }[D.view];
}
function thumbHtml(f, big) {
    const k = kindOf(f);
    if (f.type === 'folder')
        return `<span class="dv-ico k-folder">${I.folderFill}</span>`;
    if (big && k === 'model' && f.upload)
        return thumbSlot({ id: f.upload, name: f.name, size: f.size });
    if (big && k === 'image' && f.upload && f.size < 25e6)
        return `<img class="dv-th" loading="lazy" decoding="async" alt="" src="${fileUrl(f)}">`;
    if (big && (k === 'pdf' || k === 'doc' || k === 'sheet' || k === 'slides') && f.upload)
        return `<img class="dv-th doc" loading="lazy" decoding="async" alt="" src="/api/drive/thumb/${f.upload}"><span class="dv-ico k-${k} under">${I[k]}</span>`;
    return `<span class="dv-ico k-${k}">${I[k]}</span>`;
}
function where(it) {
    if (it.chat)
        return `<span class="dv-loc" title="From the chat ${esc(it.chat.name)}">${I.chat}${esc(it.chat.name)}</span>`;
    return `<span class="dv-loc">${I.folder}${it.folder ? 'In a folder' : 'My files'}</span>`;
}
function drawBody() {
    const body = $('.dv-body');
    if (!body)
        return;
    const scroll = body.scrollTop;
    if (D.chats && !D.chat) {
        body.innerHTML = D.chats.length ? `<div class="dv-list chats" role="grid" aria-label="Chats with files">${D.chats.map((c) => `<div class="dv-row" role="row" tabindex="-1" data-chat="${esc(c.key)}">
        <span class="dv-name"><span class="dv-ico k-chat">${I.chat}</span><b>${esc(c.name)}</b></span><span class="dv-c">${c.count} file${c.count === 1 ? '' : 's'}</span><span class="dv-c">${when(c.updated)}</span><span class="dv-c num">${size(c.size)}</span></div>`).join('')}</div>`
            : emptyHtml();
        return;
    }
    const items = visible();
    if (!items.length) {
        body.innerHTML = emptyHtml();
        return;
    }
    const showLoc = D.q || ['recent', 'starred', 'trash'].includes(D.view);
    const dateCol = D.view === 'trash' ? 'Trashed' : D.view === 'recent' ? 'Last activity' : 'Modified';
    const sortMark = (k) => (D.sort.k === k ? ` aria-sort="${D.sort.dir > 0 ? 'ascending' : 'descending'}" class="on"` : '');
    if (D.layout === 'grid') {
        const fo = items.filter((i) => i.type === 'folder'), fi = items.filter((i) => i.type === 'file');
        body.innerHTML = `${fo.length ? `<h2 class="dv-sec">Folders</h2><div class="dv-grid folders" role="grid" aria-label="Folders">${fo.map((f) => tile(f)).join('')}</div>` : ''}
      ${fi.length ? `<h2 class="dv-sec">Files</h2><div class="dv-grid files" role="grid" aria-label="Files">${fi.map((f) => tile(f)).join('')}</div>` : ''}`;
    }
    else {
        body.innerHTML = `<div class="dv-list${showLoc ? ' loc' : ''}" role="grid" aria-label="Files and folders" aria-multiselectable="true">
      <div class="dv-head" role="row"><button role="columnheader" data-sort="name"${sortMark('name')}>Name</button>${showLoc ? '<span role="columnheader">Location</span>' : ''}<button role="columnheader" data-sort="updated"${sortMark('updated')}>${dateCol}</button><button role="columnheader" class="num" data-sort="size"${sortMark('size')}>Size</button><span></span></div>
      ${items.map((it) => row(it, showLoc)).join('')}</div>`;
    }
    body.scrollTop = scroll;
    paintSel();
}
function emptyHtml() { const [ic, h, p, up] = emptyState(); return `<div class="dv-empty">${ic}<b>${h}</b><span>${p}</span>${up ? `<button class="btn" data-dv="upload">${I.upload}Upload files</button>` : ''}</div>`; }
function row(it, showLoc) {
    const f = it.type === 'file', k = key(it);
    const d = D.view === 'trash' ? it.trashed : D.view === 'recent' ? Math.max(it.updated, it.opened || 0) : it.updated;
    return `<div class="dv-row${it.trashed && D.view !== 'trash' ? ' gone' : ''}" role="row" tabindex="-1" data-k="${k}" draggable="${D.view !== 'trash'}" ${f ? '' : `data-drop="${it.id}"`}>
    <span class="dv-name" role="gridcell"><span class="dv-check" aria-hidden="true">${I.check}</span>${thumbHtml(it)}<b class="dv-nm" title="${esc(it.name)}">${esc(it.name)}</b>${it.starred ? `<span class="dv-star" aria-label="Starred">${I.starOn}</span>` : ''}${f && it.versions > 1 ? `<span class="dv-ver" title="${it.versions} versions">v${it.versions}</span>` : ''}</span>
    ${showLoc ? `<span class="dv-c" role="gridcell">${where(it)}</span>` : ''}
    <span class="dv-c" role="gridcell" title="${esc(fullWhen(d))}">${when(d)}${f && it.by && D.view !== 'trash' ? ` <small>${esc(it.by)}</small>` : ''}</span>
    <span class="dv-c num" role="gridcell">${f ? size(it.size) : `${it.count} item${it.count === 1 ? '' : 's'}`}</span>
    <button class="icon-btn dv-more" data-more aria-label="Actions for ${esc(it.name)}" tabindex="-1">${I.more}</button></div>`;
}
function tile(it) {
    const k = key(it);
    if (it.type === 'folder')
        return `<div class="dv-tile folder" role="row" tabindex="-1" data-k="${k}" draggable="${D.view !== 'trash'}" data-drop="${it.id}"><span class="dv-check" aria-hidden="true">${I.check}</span><span class="dv-ico k-folder">${I.folderFill}</span><b class="dv-nm" title="${esc(it.name)}">${esc(it.name)}</b>${it.starred ? `<span class="dv-star">${I.starOn}</span>` : ''}<button class="icon-btn dv-more" data-more aria-label="Actions for ${esc(it.name)}" tabindex="-1">${I.more}</button></div>`;
    const kd = kindOf(it);
    return `<div class="dv-tile" role="row" tabindex="-1" data-k="${k}" draggable="${D.view !== 'trash'}">
    <div class="dv-thumb k-${kd}">${thumbHtml(it, true)}<span class="dv-check" aria-hidden="true">${I.check}</span></div>
    <div class="dv-tl"><span class="dv-ico k-${kd} sm">${I[kd]}</span><b class="dv-nm" title="${esc(it.name)}">${esc(it.name)}</b>${it.starred ? `<span class="dv-star">${I.starOn}</span>` : ''}<button class="icon-btn dv-more" data-more aria-label="Actions for ${esc(it.name)}" tabindex="-1">${I.more}</button></div>
    <small class="dv-sub">${when(D.view === 'trash' ? it.trashed : it.updated)} · ${size(it.size)}</small></div>`;
}
function paintSel() {
    for (const el of $$('#drive [data-k]')) {
        const on = D.sel.has(el.dataset.k);
        el.classList.toggle('sel', on);
        el.setAttribute('aria-selected', String(on));
        el.classList.toggle('focus', el.dataset.k === D.focus);
    }
    $('#drive .dv')?.classList.toggle('selecting', D.sel.size > 0);
}
function selChanged() { paintSel(); drawBar(); drawInfo(); }
// ---------- details pane ----------
let infoSeq = 0;
async function drawInfo() {
    const el = $('.dv-info');
    if (!el || !D.info)
        return;
    const seq = ++infoSeq;
    const items = [...D.sel].map(byKey).filter(Boolean);
    const head = `<header class="dv-info-h"><b>Details</b><button class="icon-btn" data-dv="info" aria-label="Close details">${I.close}</button></header>`;
    if (items.length !== 1) {
        const sum = items.reduce((s, i) => s + (i.size || 0), 0);
        el.innerHTML = head + (items.length
            ? `<div class="dv-info-big"><span class="dv-ico k-other">${I.copy}</span></div><h3>${items.length} items</h3><dl><dt>Total size</dt><dd>${size(sum)}</dd></dl>`
            : `<div class="dv-info-none">${I.info}<p>Select a file or folder to see its details and versions.</p></div>`);
        return;
    }
    const it = items[0], k = kindOf(it);
    const big = it.type === 'file' && (k === 'image' || ['pdf', 'doc', 'sheet', 'slides', 'model'].includes(k)) ? thumbHtml(it, true) : `<span class="dv-ico k-${k}">${it.type === 'folder' ? I.folderFill : I[k]}</span>`;
    el.innerHTML = `${head}<div class="dv-info-big k-${k}">${big}</div><h3 title="${esc(it.name)}">${esc(it.name)}</h3>
    <dl><dt>Type</dt><dd>${KIND_NAME[k]}${it.type === 'file' && ext(it.name) ? ` (.${esc(ext(it.name))})` : ''}</dd>
    ${it.type === 'file' ? `<dt>Size</dt><dd>${size(it.size)}</dd>` : `<dt>Contains</dt><dd>${it.count} item${it.count === 1 ? '' : 's'}</dd>`}
    <dt>Location</dt><dd class="dv-info-loc">…</dd>
    <dt>Modified</dt><dd>${esc(fullWhen(it.updated))}${it.by ? ` by ${esc(it.by)}` : ''}</dd>
    <dt>Created</dt><dd>${esc(fullWhen(it.created))}</dd>
    ${it.opened ? `<dt>Opened</dt><dd>${esc(fullWhen(it.opened))}</dd>` : ''}
    ${it.trashed ? `<dt>Trashed</dt><dd>${esc(fullWhen(it.trashed))}</dd>` : ''}</dl>
    <div class="dv-info-vers"></div>`;
    if (it.type === 'folder') {
        $('.dv-info-loc', el).textContent = D.view === 'files' && !D.q ? ['My files', ...D.path.map((p) => p.name)].join(' › ') : 'My files';
        return;
    }
    let d;
    try {
        d = await X.api('/api/drive/file/' + it.id);
    }
    catch {
        return;
    }
    if (seq !== infoSeq)
        return;
    const loc = $('.dv-info-loc', el);
    loc.innerHTML = d.chat ? `<button class="dv-link" data-dv="open-chat-of" data-chat="${esc(d.chat.key)}">${esc(d.chat.name)}</button>${d.folder ? ` · filed in ${esc(d.path.map((p) => p.name).join(' › '))}` : ''}`
        : esc(['My files', ...d.path.map((p) => p.name)].join(' › '));
    const vers = d.history || [];
    $('.dv-info-vers', el).innerHTML = vers.length > 1 || D.view !== 'trash' ? `<h4>Versions <small class="muted">${vers.length}</small></h4><ol class="dv-vers">${vers.map((v, i) => `<li><span><b>v${v.version}</b>${i === 0 ? ' <i class="dv-cur">Current</i>' : ''}<small>${esc(fullWhen(v.at))} · ${esc(v.authorName || '')} · ${size(v.size)}</small></span>
      <span class="dv-vacts"><a class="icon-btn" href="/api/files/${v.id}/${encodeURIComponent(v.name)}?download=1" download aria-label="Download version ${v.version}" title="Download">${I.download}</a>${i && !it.trashed ? `<button class="icon-btn" data-restore-ver="${v.id}" aria-label="Make version ${v.version} current" title="Make this the current version">${I.restore}</button>` : ''}</span></li>`).join('')}</ol>
      ${D.view !== 'trash' ? `<button class="btn small ghost dv-newver" data-dv="new-version">${I.upload}<span>Upload a new version</span></button>` : ''}` : '';
}
// ---------- actions ----------
const selItems = () => [...D.sel].map(byKey).filter(Boolean);
const split = (items) => ({ files: items.filter((i) => i.type === 'file').map((i) => i.id), folders: items.filter((i) => i.type === 'folder').map((i) => i.id) });
async function op(o, items, extra = {}) {
    try {
        const r = await X.api('/api/drive/items', { method: 'POST', body: { op: o, ...split(items), ...extra } });
        await load(true);
        usage();
        return r;
    }
    catch (e) {
        X.toast(e.message, { type: 'bad' });
        return null;
    }
}
const label = (items) => (items.length === 1 ? `“${items[0].name}”` : `${items.length} items`);
async function trashItems(items) {
    if (!items.length)
        return;
    if (!await op('trash', items))
        return;
    D.sel.clear();
    selChanged();
    X.toast(`Moved ${label(items)} to the trash`, { action: 'Undo', onAction: () => op('restore', items) });
}
async function deleteForever(items) {
    if (!items.length || !await X.askConfirm(`Delete ${label(items)} for good? This can’t be undone, and every version goes with it.`, { ok: 'Delete forever' }))
        return;
    if (await op('delete', items)) {
        D.sel.clear();
        selChanged();
        X.toast(`Deleted ${label(items)}`);
    }
}
async function starItems(items, on) { if (await op(on ? 'star' : 'unstar', items))
    X.toast(on ? `Starred ${label(items)}` : `Removed the star from ${label(items)}`); }
function download(items) {
    if (!items.length)
        return;
    if (items.length === 1 && items[0].type === 'file')
        return saveAs(fileUrl(items[0], true), items[0].name);
    const { files, folders } = split(items);
    const name = items.length === 1 ? items[0].name : 'Nimbus files';
    saveAs(`/api/drive/zip?files=${files.join(',')}&folders=${folders.join(',')}&name=${encodeURIComponent(name)}`, name + '.zip');
    X.toast(`Zipping ${label(items)}…`, { type: 'info' });
}
// A plain link click: the browser streams it to disk (no memory limit), and the Android app's bridge sees it.
function saveAs(url, name) { const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); }
async function newFolder() {
    if (D.view !== 'files' || D.q) {
        D.view = 'files';
        D.q = '';
        D.folder = null;
        $('.dv-search input').value = '';
    }
    try {
        const f = await X.api('/api/drive/folders', { method: 'POST', body: { name: 'New folder', parent: D.folder } });
        await load(true);
        D.sel = new Set([key(f)]);
        D.focus = key(f);
        selChanged();
        startRename(f);
    }
    catch (e) {
        X.toast(e.message, { type: 'bad' });
    }
}
function startRename(it) {
    const el = $(`#drive [data-k="${key(it)}"] .dv-nm`);
    if (!el)
        return;
    D.renaming = key(it);
    const inp = document.createElement('input');
    inp.className = 'dv-rename';
    inp.value = it.name;
    inp.setAttribute('aria-label', 'New name');
    el.replaceWith(inp);
    inp.focus();
    const dot = it.type === 'file' ? it.name.lastIndexOf('.') : -1;
    inp.setSelectionRange(0, dot > 0 ? dot : it.name.length);
    let done = false;
    const finish = async (save) => {
        if (done)
            return;
        done = true;
        D.renaming = null;
        const name = inp.value.trim();
        if (save && name && name !== it.name) {
            if (await op('rename', [it], { name }))
                X.toast('Renamed');
            else
                drawBody();
        }
        else
            drawBody();
        $('.dv-body')?.focus();
    };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter')
        finish(true); if (e.key === 'Escape')
        finish(false); });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('dblclick', (e) => e.stopPropagation());
}
async function copyItems(items) {
    const files = items.filter((i) => i.type === 'file');
    if (!files.length)
        return;
    const r = await op('copy', files);
    if (r)
        X.toast(`Made ${files.length === 1 ? 'a copy' : files.length + ' copies'}`);
}
function openItem(it) {
    if (!it)
        return;
    if (it.type === 'folder') {
        if (D.view === 'trash')
            return X.toast('Restore the folder to open it');
        return go({ view: 'files', folder: it.id });
    }
    lightbox(it);
}
function go({ view, folder = null, chat = null }) {
    D.view = view;
    D.folder = folder;
    D.chat = chat;
    D.q = '';
    D.sel.clear();
    D.anchor = null;
    D.focus = null;
    const s = $('.dv-search input');
    if (s)
        s.value = '';
    $('.dv-body').innerHTML = '';
    $('.dv-body').scrollTop = 0;
    load();
    $('.dv-body').focus({ preventScroll: true });
}
// Move to…: pick a folder from the tree.
async function moveDialog(items, preselect) {
    let tree;
    try {
        tree = await X.api('/api/drive/folders');
    }
    catch (e) {
        return X.toast(e.message, { type: 'bad' });
    }
    const moving = new Set(items.filter((i) => i.type === 'folder').map((i) => i.id));
    // Folders inside a folder being moved can't be the target either.
    const kids = (id) => tree.filter((f) => f.parent === id);
    const blocked = new Set();
    const block = (id) => { blocked.add(id); kids(id).forEach((k) => block(k.id)); };
    moving.forEach(block);
    let pick = preselect !== undefined ? preselect : D.view === 'files' ? D.folder : null;
    const branch = (parent, depth) => kids(parent).map((f) => `<button class="dv-tree-i" data-pick="${f.id}" style="--d:${depth}" ${blocked.has(f.id) ? 'disabled' : ''}>${I.folder}<span>${esc(f.name)}</span></button>${branch(f.id, depth + 1)}`).join('');
    const m = X.modal(`<div class="modal-head"><h2>Move ${esc(label(items))}</h2><button class="icon-btn" data-close aria-label="Close">${I.close}</button></div>
    <div class="dv-tree" role="listbox" aria-label="Folders"><button class="dv-tree-i" data-pick="" style="--d:0">${I.home}<span>My files</span></button>${branch(null, 1)}</div>
    <div class="modal-foot"><button class="btn ghost" data-newf>${I.plus} New folder</button><span style="flex:1"></span><button class="btn" data-close>Cancel</button><button class="btn primary" data-go>Move here</button></div>`, { cls: 'dv-move' });
    const paint = () => $$('[data-pick]', m).forEach((b) => { const on = String(pick ?? '') === b.dataset.pick; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    paint();
    m.addEventListener('click', async (e) => {
        if (e.target.closest('[data-close]'))
            return X.closeModal();
        const p = e.target.closest('[data-pick]');
        if (p && !p.disabled) {
            pick = p.dataset.pick ? Number(p.dataset.pick) : null;
            return paint();
        }
        if (e.target.closest('[data-newf]')) {
            // An inline name box under the picked folder; Enter makes it and picks it.
            if ($('.dv-tree-new', m))
                return $('.dv-tree-new input', m).focus();
            const at = $(`[data-pick="${pick ?? ''}"]`, m), depth = Number(at.style.getPropertyValue('--d')) + 1;
            at.insertAdjacentHTML('afterend', `<label class="dv-tree-new" style="--d:${depth}">${I.folder}<input value="New folder" aria-label="New folder name"></label>`);
            const inp = $('.dv-tree-new input', m);
            inp.select();
            inp.addEventListener('keydown', async (ev) => {
                ev.stopPropagation();
                if (ev.key === 'Escape')
                    return inp.parentElement.remove();
                if (ev.key !== 'Enter' || !inp.value.trim())
                    return;
                try {
                    const f = await X.api('/api/drive/folders', { method: 'POST', body: { name: inp.value.trim(), parent: pick } });
                    X.closeModal();
                    moveDialog(items, f.id);
                }
                catch (err) {
                    X.toast(err.message, { type: 'bad' });
                }
            });
            return;
        }
        if (e.target.closest('[data-go]')) {
            X.closeModal();
            if (await op('move', items, { to: pick })) {
                D.sel.clear();
                selChanged();
                X.toast(`Moved ${label(items)} to ${pick == null ? 'My files' : esc(tree.find((f) => f.id === pick)?.name || 'the folder')}`);
            }
        }
    });
    m.addEventListener('dblclick', (e) => { if (e.target.closest('[data-pick]'))
        $('[data-go]', m).click(); });
}
// ---------- right-click / ⋯ menu ----------
function closeMenu() { $('.dv-menu')?.remove(); }
function menu(x, y, items) {
    closeMenu();
    const one = items.length === 1 ? items[0] : null, trash = D.view === 'trash', files = items.filter((i) => i.type === 'file');
    const allStar = items.every((i) => i.starred);
    const rows = trash ? [['restore', 'Restore', I.restore], ['delete', 'Delete forever', I.trash, 'danger']] : [
        one && ['preview', one.type === 'folder' ? 'Open' : 'Preview', I.open],
        one?.chat && ['open-chat-of', 'Open its chat', I.chat],
        ['download', items.length > 1 || one?.type === 'folder' ? 'Download as zip' : 'Download', I.download], '-',
        one && ['rename', 'Rename', I.pen, '', 'F2'],
        ['move', 'Move to…', I.move],
        files.length && files.length === items.length && ['copy', files.length > 1 ? 'Make copies' : 'Make a copy', I.copy],
        [allStar ? 'unstar' : 'star', allStar ? 'Remove star' : 'Add star', allStar ? I.starOn : I.star], '-',
        one && ['info-on', 'Details', I.info, '', 'I'],
        ['trash', 'Move to trash', I.trash, 'danger', 'Del']
    ].filter(Boolean);
    const m = document.createElement('div');
    m.className = 'dv-menu';
    m.setAttribute('role', 'menu');
    m.innerHTML = rows.map((r) => (r === '-' ? '<hr>' : `<button role="menuitem" class="${r[3] || ''}" data-dv="${r[0]}" ${one?.chat ? `data-chat="${esc(one.chat.key)}"` : ''}>${r[2]}<span>${r[1]}</span>${r[4] ? `<kbd>${r[4]}</kbd>` : ''}</button>`)).join('');
    $('#drive').append(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, viewHeight() - r.height - 8)) + 'px';
    m.querySelector('button')?.focus();
    m.addEventListener('keydown', (e) => {
        const bs = $$('button', m), i = bs.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            bs[(i + 1) % bs.length].focus();
        }
        if (e.key === 'ArrowUp') {
            e.preventDefault();
            bs[(i - 1 + bs.length) % bs.length].focus();
        }
        if (e.key === 'Escape') {
            e.stopPropagation();
            closeMenu();
            $('.dv-body').focus();
        }
    });
}
function popMenu(anchor, rows) {
    closeMenu();
    const m = document.createElement('div');
    m.className = 'dv-menu';
    m.setAttribute('role', 'menu');
    m.innerHTML = rows.map((r) => (r === '-' ? '<hr>' : `<button role="menuitem" data-dv="${r[0]}" ${r[3] ? 'aria-checked="true" class="on"' : ''}>${r[2] || ''}<span>${r[1]}</span>${r[3] ? I.check : ''}</button>`)).join('');
    $('#drive').append(m);
    const a = anchor.getBoundingClientRect(), r = m.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(a.left, innerWidth - r.width - 8)) + 'px';
    m.style.top = (a.bottom + r.height + 8 > viewHeight() ? a.top - r.height - 6 : a.bottom + 6) + 'px';
    m.querySelector('button')?.focus();
}
// ---------- preview ----------
const LB = { list: [], i: 0 };
function closeLightbox() { const l = $('.dv-lb'); if (!l)
    return; l.querySelector('video,audio')?.pause(); l.remove(); }
async function lightbox(it) {
    LB.list = visible().filter((x) => x.type === 'file');
    LB.i = Math.max(0, LB.list.findIndex((x) => x.id === it.id));
    drawLightbox();
}
async function drawLightbox() {
    const f = LB.list[LB.i];
    if (!f)
        return closeLightbox();
    X.api('/api/drive/opened', { method: 'POST', body: { id: f.id } }).catch(() => { });
    let l = $('.dv-lb');
    if (!l) {
        l = document.createElement('div');
        l.className = 'dv-lb';
        l.setAttribute('role', 'dialog');
        l.setAttribute('aria-modal', 'true');
        $('#drive').append(l);
    }
    l.querySelector('video,audio')?.pause();
    const k = kindOf(f), pv = previewOf(k), n = LB.list.length;
    l.setAttribute('aria-label', 'Preview of ' + f.name);
    const editable = pv === 'office' || pv === 'html' || (pv === 'text' && /\.(md|txt|csv|json|html?|css|js|svg)$/i.test(f.name));
    l.innerHTML = `<header class="dv-lb-h">
      <button class="icon-btn" data-lb="close" aria-label="Close preview" title="Close (Esc)">${I.back}</button>
      <span class="dv-ico k-${k} sm">${I[k]}</span><b title="${esc(f.name)}">${esc(f.name)}</b><small>${size(f.size)}${f.versions > 1 ? ` · v${f.versions}` : ''}${n > 1 ? ` · ${LB.i + 1} of ${n}` : ''}</small>
      <span class="dv-lb-acts">
        ${f.chat || editable ? `<button class="btn small ghost" data-lb="pane" title="${editable ? 'Open beside the chat to edit, see versions or restore' : 'Open in its chat'}">${editable ? I.pen : I.chat}<span>${editable ? 'Open to edit' : 'Open in chat'}</span></button>` : ''}
        ${pv === 'office' ? `<a class="btn small ghost" href="/api/preview/${f.upload}?download=1" download>PDF</a>` : ''}
        <a class="btn small" href="${fileUrl(f, true)}" download>${I.download}<span>Download</span></a>
      </span></header>
    <div class="dv-lb-body k-${pv}">${n > 1 ? `<button class="dv-lb-nav prev" data-lb="prev" aria-label="Previous file" ${LB.i ? '' : 'disabled'}>${I.back}</button><button class="dv-lb-nav next" data-lb="next" aria-label="Next file" ${LB.i < n - 1 ? '' : 'disabled'}>${I.next}</button>` : ''}
      <div class="dv-lb-stage">${pv === 'image' ? `<img src="${fileUrl(f)}" alt="${esc(f.name)}">`
        : pv === 'video' ? `<video src="${fileUrl(f)}" controls autoplay playsinline preload="metadata"></video>`
            : pv === 'audio' ? `<div class="dv-lb-audio"><span class="dv-ico k-audio">${I.audio}</span><b>${esc(f.name)}</b><audio src="${fileUrl(f)}" controls autoplay preload="metadata"></audio></div>`
                : pv === 'pdf' ? `<iframe title="${esc(f.name)}" src="${fileUrl(f)}#view=FitH"></iframe>`
                    : pv === 'office' ? `<div class="dv-lb-wait">${I[k]}<span>Making a preview…</span></div>`
                        : pv === 'html' ? `<iframe title="${esc(f.name)}" sandbox="allow-scripts allow-forms allow-modals allow-popups" src="${fileUrl(f)}?sandbox"></iframe>`
                            : pv === 'text' ? '<pre class="dv-lb-text">Loading…</pre>'
                                : pv === 'model' && is3d(f.name) ? '<div class="viewer-3d"></div>'
                                    : pv === 'model' ? `<div class="dv-lb-none"><span class="dv-ico k-model">${CUBE}</span><b>Convert this file to GLB to view it here</b><button class="btn primary" data-studio-convert="${f.upload}">Convert with Blender on my PC</button></div>`
                                        : `<div class="dv-lb-none"><span class="dv-ico k-${k}">${I[k]}</span><b>No preview for this kind of file</b><a class="btn primary" href="${fileUrl(f, true)}" download>${I.download} Download ${size(f.size)}</a></div>`}</div></div>`;
    l.querySelector('[data-lb="close"]').focus();
    const stage = $('.dv-lb-stage', l), cur = f.id;
    if (pv === 'model' && is3d(f.name))
        await mountViewer($('.viewer-3d', l), { id: f.upload, name: f.name, size: f.size });
    if (pv === 'office') {
        const r = await fetch(`/api/preview/${f.upload}`).catch(() => null);
        if (LB.list[LB.i]?.id !== cur || !$('.dv-lb'))
            return;
        if (r?.ok)
            stage.innerHTML = `<iframe title="${esc(f.name)}" src="/api/preview/${f.upload}#view=FitH"></iframe>`;
        else {
            const e = await r?.json().catch(() => ({}));
            stage.innerHTML = `<div class="dv-lb-none"><span class="dv-ico k-${k}">${I[k]}</span><b>No preview</b><span>${esc(e?.error || 'Preview unavailable.')}</span><a class="btn primary" href="${fileUrl(f, true)}" download>${I.download} Download</a></div>`;
        }
    }
    if (pv === 'text') {
        const big = f.size > 2e6;
        const t = await fetch(fileUrl(f), big ? { headers: { range: 'bytes=0-1999999' } } : {}).then((r) => r.text()).catch(() => 'Couldn’t load this file.');
        if (LB.list[LB.i]?.id !== cur)
            return;
        const pre = $('.dv-lb-text', l);
        if (pre) {
            if (k === 'code')
                pre.innerHTML = highlight(t, langOf(f.name.split('.').pop().toLowerCase(), t));
            else
                pre.textContent = t;
            if (big)
                pre.insertAdjacentHTML('afterend', '<p class="dv-lb-more">Showing the first 2 MB. Download the file to see all of it.</p>');
        }
    }
    // Neighbours load in the background so ← → feels instant.
    for (const j of [LB.i + 1, LB.i - 1]) {
        const g = LB.list[j];
        if (g && kindOf(g) === 'image' && g.size < 25e6)
            new Image().src = fileUrl(g);
    }
}
// ---------- uploads ----------
const UP = { list: [], running: 0, seq: 0, max: 3 };
// Files from a drop or a picker. paths: "Photos/2024/a.jpg" for files inside dropped folders.
async function upload(entries, folder = D.view === 'files' && !D.q ? D.folder : null) {
    if (!entries.length)
        return;
    if (D.view !== 'files' && !D.q)
        X.toast('Uploading to My files');
    // Make the folders first (one request each, in order), then queue the files into them.
    const dirs = new Map([['', folder]]);
    const needed = [...new Set(entries.map((e) => e.path.split('/').slice(0, -1).join('/')).filter(Boolean))].sort((a, b) => a.split('/').length - b.split('/').length);
    for (const dir of needed) {
        for (let i = 1; i <= dir.split('/').length; i++) {
            const p = dir.split('/').slice(0, i).join('/');
            if (dirs.has(p))
                continue;
            try {
                const f = await X.api('/api/drive/folders', { method: 'POST', body: { name: p.split('/').pop(), parent: dirs.get(p.split('/').slice(0, -1).join('/')) } });
                dirs.set(p, f.id);
            }
            catch (e) {
                X.toast(e.message, { type: 'bad' });
                return;
            }
        }
    }
    for (const e of entries)
        UP.list.push({ id: ++UP.seq, file: e.file, name: e.file.name, folder: dirs.get(e.path.split('/').slice(0, -1).join('/')), loaded: 0, total: e.file.size, state: 'wait' });
    tray();
    pump();
}
function pump() {
    while (UP.running < UP.max) {
        const u = UP.list.find((x) => x.state === 'wait');
        if (!u)
            break;
        UP.running++;
        u.state = 'up';
        const x = new XMLHttpRequest();
        u.xhr = x;
        x.open('POST', `/api/drive/upload?name=${encodeURIComponent(u.name)}${u.folder != null ? `&folder=${u.folder}` : ''}`);
        x.setRequestHeader('x-nimbus-upload', '1');
        x.upload.onprogress = (e) => { u.loaded = e.loaded; trayLater(); };
        x.onload = () => {
            let r = {};
            try {
                r = JSON.parse(x.responseText);
            }
            catch { }
            if (x.status === 200) {
                u.state = 'done';
                u.loaded = u.total;
                u.versions = r.versions;
            }
            else {
                u.state = 'error';
                u.error = r.error || `Upload failed (${x.status})`;
            }
            done(u);
        };
        x.onerror = () => { u.state = 'error'; u.error = 'Lost the connection'; done(u); };
        x.onabort = () => { u.state = 'cancelled'; done(u); };
        x.send(u.file);
    }
    tray();
}
function done(u) { UP.running--; u.xhr = null; tray(); pump(); driveChanged(); }
let trayT = 0;
const trayLater = () => { if (!trayT)
    trayT = requestAnimationFrame(() => { trayT = 0; tray(); }); };
function tray() {
    let t = $('.dv-tray');
    if (!UP.list.length) {
        t?.remove();
        return;
    }
    if (!t) {
        t = document.createElement('section');
        t.className = 'dv-tray';
        t.setAttribute('aria-label', 'Uploads');
        document.body.append(t);
    }
    const active = UP.list.filter((u) => u.state === 'up' || u.state === 'wait'), err = UP.list.filter((u) => u.state === 'error');
    const tot = UP.list.reduce((s, u) => s + (u.state === 'cancelled' ? 0 : u.total), 0), got = UP.list.reduce((s, u) => s + (u.state === 'cancelled' ? 0 : u.loaded), 0);
    const pct = tot ? Math.round((got / tot) * 100) : 100;
    const head = active.length ? `Uploading ${active.length} file${active.length === 1 ? '' : 's'} · ${pct}%` : err.length ? `${err.length} upload${err.length === 1 ? '' : 's'} failed` : `${UP.list.filter((u) => u.state === 'done').length} uploaded`;
    const open = !t.classList.contains('min');
    t.innerHTML = `<header><b role="status">${head}</b>${active.length ? `<i class="dv-tray-bar" style="--p:${pct}%"></i>` : ''}
      <button class="icon-btn" data-tray="min" aria-label="${open ? 'Collapse' : 'Expand'} uploads" aria-expanded="${open}">${open ? I.chev : I.back}</button>
      ${active.length ? `<button class="icon-btn" data-tray="cancel-all" aria-label="Cancel all uploads" title="Cancel all">${I.close}</button>` : `<button class="icon-btn" data-tray="clear" aria-label="Close uploads">${I.close}</button>`}</header>
    <ol>${UP.list.slice(-200).reverse().map((u) => `<li class="s-${u.state}"><span class="dv-ico k-${kindOf({ name: u.name })} sm">${I[kindOf({ name: u.name })]}</span>
      <span class="dv-tray-n"><b title="${esc(u.name)}">${esc(u.name)}</b><small>${u.state === 'up' ? `${size(u.loaded)} of ${size(u.total)}` : u.state === 'wait' ? 'Waiting' : u.state === 'done' ? (u.versions > 1 ? `Saved as version ${u.versions}` : size(u.total)) : u.state === 'cancelled' ? 'Cancelled' : esc(u.error)}</small>
      ${u.state === 'up' ? `<i class="dv-tray-bar" style="--p:${u.total ? (u.loaded / u.total) * 100 : 0}%"></i>` : ''}</span>
      ${u.state === 'up' || u.state === 'wait' ? `<button class="icon-btn" data-tray-cancel="${u.id}" aria-label="Cancel ${esc(u.name)}">${I.close}</button>` : u.state === 'error' ? `<button class="icon-btn" data-tray-retry="${u.id}" aria-label="Retry ${esc(u.name)}" title="Retry">${I.restore}</button>` : u.state === 'done' ? `<span class="dv-ok" aria-label="Done">${I.check}</span>` : ''}</li>`).join('')}</ol>`;
}
document.addEventListener('click', (e) => {
    const t = closestHtml(e.target, '.dv-tray');
    if (!t)
        return;
    const b = closestHtml(e.target, 'button');
    if (!b)
        return;
    if (b.dataset.tray === 'min') {
        t.classList.toggle('min');
        return tray();
    }
    if (b.dataset.tray === 'clear') {
        UP.list = [];
        return tray();
    }
    if (b.dataset.tray === 'cancel-all') {
        for (const u of UP.list) {
            if (u.state === 'wait')
                u.state = 'cancelled';
            u.xhr?.abort();
        }
        return tray();
    }
    const c = UP.list.find((u) => u.id === Number(b.dataset.trayCancel));
    if (c) {
        if (c.state === 'wait') {
            c.state = 'cancelled';
            tray();
        }
        else
            c.xhr?.abort();
        return;
    }
    const r = UP.list.find((u) => u.id === Number(b.dataset.trayRetry));
    if (r) {
        r.state = 'wait';
        r.loaded = 0;
        r.error = null;
        pump();
    }
});
addEventListener('beforeunload', (e) => { if (UP.list.some((u) => u.state === 'up' || u.state === 'wait')) {
    e.preventDefault();
    e.returnValue = '';
} });
// Dropped items: walk folders (webkitGetAsEntry) so a whole folder keeps its shape.
async function dropped(dt) {
    const roots = [...(dt.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
    if (!roots.length)
        return [...dt.files].map((file) => ({ file, path: file.name }));
    const out = [];
    const walk = async (en, dir) => {
        if (en.isFile) {
            const file = await new Promise((ok, no) => en.file(ok, no)).catch(() => null);
            if (file)
                out.push({ file, path: dir + file.name });
            return;
        }
        if (!en.isDirectory)
            return;
        const rd = en.createReader();
        let batch;
        do {
            batch = await new Promise((ok) => rd.readEntries(ok, () => ok([])));
            for (const c of batch)
                await walk(c, `${dir}${en.name}/`);
        } while (batch.length && out.length < 10000);
    };
    for (const r of roots)
        await walk(r, '');
    return out;
}
// ---------- events ----------
function wire(root) {
    const body = $('.dv-body', root), search = $('.dv-search input', root);
    let st = 0;
    search.addEventListener('input', () => { clearTimeout(st); st = window.setTimeout(() => { D.q = search.value.trim(); D.sel.clear(); load(); }, 180); });
    search.addEventListener('keydown', (e) => { if (e.key === 'Escape' && search.value) {
        e.stopPropagation();
        search.value = '';
        D.q = '';
        load();
    } if (e.key === 'ArrowDown') {
        e.preventDefault();
        moveFocus(1, false);
        body.focus();
    } });
    $('.dv-pick', root).addEventListener('change', (e) => { const fs = [...e.target.files].map((file) => ({ file, path: file.name })); e.target.value = ''; upload(fs); });
    $('.dv-pickdir', root).addEventListener('change', (e) => { const fs = [...e.target.files].map((file) => ({ file, path: file.webkitRelativePath || file.name })); e.target.value = ''; upload(fs); });
    // Thumbnails that can't be made fall back to the type icon underneath.
    root.addEventListener('error', (e) => { if (e.target.matches?.('img.dv-th')) {
        e.target.closest('.dv-thumb, .dv-info-big')?.classList.add('no-th');
        e.target.remove();
    } }, true);
    root.addEventListener('click', async (e) => {
        const t = e.target;
        if (!t.closest('.dv-menu') && !t.closest('[data-more]') && !t.closest('[data-dv="new"],[data-dv="sort"],[data-dv="crumbs-more"]'))
            closeMenu();
        const lb = t.closest('[data-lb]');
        if (lb) {
            const a = lb.dataset.lb, f = LB.list[LB.i];
            if (a === 'close')
                return closeLightbox();
            if (a === 'prev' && LB.i > 0) {
                LB.i--;
                return drawLightbox();
            }
            if (a === 'next' && LB.i < LB.list.length - 1) {
                LB.i++;
                return drawLightbox();
            }
            if (a === 'pane') {
                closeDrive();
                if (f.chat)
                    await X.openThread(f.chat.key);
                return X.openViewer(f.upload, f.id);
            }
            return;
        }
        if (t.closest('.dv-lb') && !t.closest('.dv-lb-stage > *, header, .dv-lb-nav'))
            return closeLightbox();
        const v = t.closest('[data-dvview]');
        if (v)
            return go({ view: v.dataset.dvview });
        const cr = t.closest('[data-crumb]');
        if (cr && !cr.classList.contains('here'))
            return go({ view: 'files', folder: cr.dataset.crumb ? Number(cr.dataset.crumb) : null });
        const so = t.closest('[data-sort]');
        if (so) {
            const k = so.dataset.sort;
            D.sort = { k, dir: D.sort.k === k ? -D.sort.dir : k === 'name' ? 1 : -1 };
            D.sortPicked = true;
            localStorage.driveSort = JSON.stringify(D.sort);
            drawBar();
            return drawBody();
        }
        const rv = t.closest('[data-restore-ver]');
        if (rv) {
            const it = selItems()[0];
            try {
                await X.api(`/api/filedocs/${it.id}/restore`, { method: 'POST', body: { uploadId: rv.dataset.restoreVer } });
                X.toast('That version is current again');
                await load(true);
            }
            catch (err) {
                X.toast(err.message, { type: 'bad' });
            }
            return;
        }
        const ch = t.closest('[data-chat]:not([data-dv])');
        if (ch && ch.closest('.dv-list.chats'))
            return go({ view: 'chats', chat: ch.dataset.chat });
        const more = t.closest('[data-more]');
        if (more) {
            const k = more.closest('[data-k]').dataset.k;
            if (!D.sel.has(k)) {
                D.sel = new Set([k]);
                D.anchor = k;
            }
            D.focus = k;
            selChanged();
            const r = more.getBoundingClientRect();
            return menu(r.left - 180, r.bottom + 4, selItems());
        }
        const a = t.closest('[data-dv]');
        if (a)
            return act(a.dataset.dv, a);
        const it = t.closest('[data-k]');
        if (it && !t.closest('.dv-rename'))
            return pick(it.dataset.k, e);
        if (t.closest('.dv-body') && !t.closest('[data-k]') && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
            D.sel.clear();
            D.anchor = null;
            selChanged();
        }
    });
    root.addEventListener('dblclick', (e) => { const it = e.target.closest('[data-k]'); if (it && !e.target.closest('.dv-rename, [data-more]'))
        openItem(byKey(it.dataset.k)); });
    root.addEventListener('contextmenu', (e) => {
        const it = e.target.closest('[data-k]');
        if (!it || e.target.closest('.dv-rename'))
            return;
        e.preventDefault();
        const k = it.dataset.k;
        if (!D.sel.has(k)) {
            D.sel = new Set([k]);
            D.anchor = k;
        }
        D.focus = k;
        selChanged();
        menu(e.clientX, e.clientY, selItems());
    });
    // Touch: tap opens; press and hold selects (then taps add to the selection).
    let hold = 0, held = false;
    body.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch')
            return;
        const it = e.target.closest('[data-k]');
        if (!it)
            return;
        held = false;
        clearTimeout(hold);
        hold = window.setTimeout(() => { held = true; navigator.vibrate?.(10); const k = it.dataset.k; D.sel.has(k) ? D.sel.delete(k) : D.sel.add(k); D.anchor = k; selChanged(); }, 450);
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointermove'])
        body.addEventListener(ev, (e) => { if (ev !== 'pointermove' || Math.abs(e.movementY) > 4)
            clearTimeout(hold); });
    body.addEventListener('click', (e) => { if (held) {
        held = false;
        e.stopPropagation();
    } }, true);
    body.addEventListener('keydown', keys);
    root.addEventListener('keydown', (e) => {
        if (e.target.closest('input, textarea, select'))
            return;
        if ($('.dv-lb')) {
            if (e.key === 'Escape') {
                e.preventDefault();
                closeLightbox();
                body.focus();
            }
            if (e.key === 'ArrowLeft' && LB.i > 0) {
                LB.i--;
                drawLightbox();
            }
            if (e.key === 'ArrowRight' && LB.i < LB.list.length - 1) {
                LB.i++;
                drawLightbox();
            }
            return;
        }
        if (e.key === '/' && !e.ctrlKey) {
            e.preventDefault();
            search.focus();
            search.select();
        }
        if (e.key === 'Escape' && !$('.dv-menu') && !D.sel.size && !document.querySelector('.scrim')) {
            e.preventDefault();
            closeDrive();
        }
    });
    // Drag and drop: items onto folders and path crumbs move them; files from the computer upload.
    let dragKeys = null, depth = 0;
    root.addEventListener('dragstart', (e) => {
        const it = e.target.closest?.('[data-k]');
        if (!it)
            return;
        const k = it.dataset.k;
        if (!D.sel.has(k)) {
            D.sel = new Set([k]);
            D.anchor = k;
            selChanged();
        }
        dragKeys = [...D.sel];
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('application/x-nimbus-drive', dragKeys.join(','));
        const items = selItems();
        if (items.length > 1) {
            const g = document.createElement('div');
            g.className = 'dv-ghost';
            g.textContent = `${items.length} items`;
            document.body.append(g);
            e.dataTransfer.setDragImage(g, 16, 16);
            setTimeout(() => g.remove());
        }
    });
    root.addEventListener('dragend', () => { dragKeys = null; $$('.drop-on', root).forEach((x) => x.classList.remove('drop-on')); });
    const external = (e) => !dragKeys && [...(e.dataTransfer?.types || [])].includes('Files');
    root.addEventListener('dragenter', (e) => {
        if (external(e)) {
            depth++;
            root.querySelector('.dv').classList.add('dropping');
            $('.dv-drop span', root).textContent = D.view === 'files' && !D.q ? `to ${D.path.at(-1)?.name || 'My files'}` : 'to My files';
        }
    });
    root.addEventListener('dragleave', (e) => { if (external(e) && --depth <= 0) {
        depth = 0;
        root.querySelector('.dv').classList.remove('dropping');
    } });
    root.addEventListener('dragover', (e) => {
        if (external(e)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            return;
        }
        if (!dragKeys)
            return;
        const tgt = e.target.closest('[data-drop]');
        $$('.drop-on', root).forEach((x) => x !== tgt && x.classList.remove('drop-on'));
        if (tgt && !dragKeys.includes('d:' + tgt.dataset.drop)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            tgt.classList.add('drop-on');
        }
    });
    root.addEventListener('drop', async (e) => {
        e.preventDefault();
        root.querySelector('.dv').classList.remove('dropping');
        depth = 0;
        if (dragKeys) {
            const tgt = e.target.closest('[data-drop]');
            $$('.drop-on', root).forEach((x) => x.classList.remove('drop-on'));
            if (!tgt)
                return;
            const to = tgt.dataset.drop === 'root' ? null : Number(tgt.dataset.drop), items = dragKeys.map(byKey).filter(Boolean);
            dragKeys = null;
            if (await op('move', items, { to })) {
                D.sel.clear();
                selChanged();
                X.toast(`Moved ${label(items)}`);
            }
            return;
        }
        if (e.dataTransfer?.files?.length)
            upload(await dropped(e.dataTransfer));
    });
    // Paste files (a screenshot, files copied in the file manager) to upload them here.
    document.addEventListener('paste', (e) => {
        if (!D.open || closestHtml(e.target, 'input, textarea, [contenteditable]'))
            return;
        const fs = [...(e.clipboardData?.files || [])];
        if (!fs.length)
            return;
        e.preventDefault();
        upload(fs.map((file, i) => ({ file: file.name === 'image.png' ? new File([file], `Pasted image ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, (c) => (c === 'T' ? ' ' : '.'))}${i ? ` (${i + 1})` : ''}.png`, { type: file.type }) : file, path: file.name })));
    });
}
function pick(k, e) {
    const order = visible().map(key);
    if (e.shiftKey && D.anchor && order.includes(D.anchor)) {
        const [a, b] = [order.indexOf(D.anchor), order.indexOf(k)].sort((x, y) => x - y);
        if (!e.ctrlKey && !e.metaKey)
            D.sel.clear();
        order.slice(a, b + 1).forEach((x) => D.sel.add(x));
    }
    else if (e.ctrlKey || e.metaKey || (e.target.closest('.dv-check')) || (D.sel.size && matchMedia('(pointer: coarse)').matches)) {
        D.sel.has(k) ? D.sel.delete(k) : D.sel.add(k);
        D.anchor = k;
    }
    else if (matchMedia('(pointer: coarse)').matches) {
        return openItem(byKey(k));
    }
    else {
        D.sel = new Set([k]);
        D.anchor = k;
    }
    D.focus = k;
    selChanged();
}
// Arrow keys move through the list (or the grid, a row at a time); Shift extends the selection.
function moveFocus(step, extend, vertical = true) {
    const order = visible().map(key);
    if (!order.length)
        return;
    let i = order.indexOf(D.focus);
    if (D.layout === 'grid' && vertical) {
        const els = order.map((k) => $(`#drive [data-k="${k}"]`)), cur = els[i] || els[0], x = cur.getBoundingClientRect().left;
        const rowY = cur.getBoundingClientRect().top;
        const cand = els.map((el, j) => ({ j, r: el.getBoundingClientRect() })).filter(({ r }) => (step > 0 ? r.top > rowY + 4 : r.top < rowY - 4));
        if (cand.length) {
            const nextY = step > 0 ? Math.min(...cand.map((c) => c.r.top)) : Math.max(...cand.map((c) => c.r.top));
            i = cand.filter((c) => Math.abs(c.r.top - nextY) < 4).sort((a, b) => Math.abs(a.r.left - x) - Math.abs(b.r.left - x))[0].j;
        }
    }
    else
        i = i < 0 ? 0 : Math.max(0, Math.min(order.length - 1, i + step));
    const k = order[i];
    if (extend) {
        D.anchor ||= D.focus || k;
        const [a, b] = [order.indexOf(D.anchor), i].sort((x, y) => x - y);
        D.sel = new Set(order.slice(a, b + 1));
    }
    else {
        D.sel = new Set([k]);
        D.anchor = k;
    }
    D.focus = k;
    selChanged();
    $(`#drive [data-k="${k}"]`)?.scrollIntoView({ block: 'nearest' });
}
function keys(e) {
    if (e.target.closest('input') || D.view === 'documents')
        return;
    const ctrl = e.ctrlKey || e.metaKey, items = selItems();
    if (D.chats && !D.chat) {
        const rows = $$('#drive [data-chat]'), i = rows.indexOf(document.activeElement);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
        }
        if (e.key === 'Enter' && i >= 0)
            go({ view: 'chats', chat: rows[i].dataset.chat });
        return;
    }
    switch (e.key) {
        case 'ArrowDown':
            e.preventDefault();
            return moveFocus(1, e.shiftKey);
        case 'ArrowUp':
            e.preventDefault();
            return moveFocus(-1, e.shiftKey);
        case 'ArrowRight':
            if (D.layout === 'grid') {
                e.preventDefault();
                return moveFocus(1, e.shiftKey, false);
            }
            return;
        case 'ArrowLeft':
            if (D.layout === 'grid') {
                e.preventDefault();
                return moveFocus(-1, e.shiftKey, false);
            }
            return;
        case 'Home':
            e.preventDefault();
            D.focus = null;
            return moveFocus(0, e.shiftKey, false);
        case 'End':
            e.preventDefault();
            D.focus = visible().map(key).at(-1);
            return moveFocus(0, e.shiftKey, false);
        case 'Enter':
            e.preventDefault();
            return items.length === 1 && openItem(items[0]);
        case 'Delete':
        case 'Backspace':
            if (!items.length)
                return;
            e.preventDefault();
            return D.view === 'trash' ? deleteForever(items) : trashItems(items);
        case 'F2':
            e.preventDefault();
            return items.length === 1 && D.view !== 'trash' && startRename(items[0]);
        case 'Escape':
            if (D.sel.size) {
                e.preventDefault();
                e.stopPropagation();
                D.sel.clear();
                selChanged();
            }
            return;
        case 'i':
        case 'I':
            if (!ctrl) {
                D.info = !D.info;
                localStorage.driveInfo = D.info ? '1' : '';
                drawNav();
                drawInfo();
            }
            return;
        case 'a':
        case 'A':
            if (ctrl) {
                e.preventDefault();
                D.sel = new Set(visible().map(key));
                selChanged();
            }
            return;
        case ' ':
            if (D.focus) {
                e.preventDefault();
                D.sel.has(D.focus) ? D.sel.delete(D.focus) : D.sel.add(D.focus);
                selChanged();
            }
            return;
    }
}
async function act(a, el) {
    const items = selItems();
    switch (a) {
        case 'close': return closeDrive();
        case 'retry': return load();
        case 'new': return popMenu(el, [['new-folder', 'New folder', I.folder], '-', ['upload', 'Upload files', I.upload], ['upload-dir', 'Upload a folder', I.folderUp]]);
        case 'new-folder':
            closeMenu();
            return newFolder();
        case 'upload':
            closeMenu();
            return $('.dv-pick').click();
        case 'upload-dir':
            closeMenu();
            return $('.dv-pickdir').click();
        case 'new-version': {
            const it = items[0];
            if (!it)
                return;
            const inp = document.createElement('input');
            inp.type = 'file';
            inp.onchange = () => {
                const f = inp.files[0];
                if (!f)
                    return;
                // Same name in the same place = the next version of this file.
                if (it.chat)
                    return X.toast('Attach the new version in its chat, so the bot sees it there');
                upload([{ file: new File([f], it.name, { type: f.type }), path: it.name }], it.folder);
            };
            return inp.click();
        }
        case 'layout-list':
        case 'layout-grid':
            D.layout = a.slice(7);
            localStorage.driveLayout = D.layout;
            drawNav();
            return drawBody();
        case 'info':
        case 'info-on':
            closeMenu();
            D.info = a === 'info-on' ? true : !D.info;
            localStorage.driveInfo = D.info ? '1' : '';
            drawNav();
            return drawInfo();
        case 'sort': return popMenu(el, [['sort-name', 'Name', '', D.sort.k === 'name'], ['sort-updated', D.view === 'trash' ? 'Date trashed' : 'Last modified', '', D.sort.k === 'updated'], ...(D.view === 'recent' ? [['sort-opened', 'Last opened', '', D.sort.k === 'opened']] : []), ['sort-size', 'Size', '', D.sort.k === 'size'], '-', ['sort-dir', D.sort.dir > 0 ? 'Ascending' : 'Descending', I.sort]]);
        case 'sort-name':
        case 'sort-updated':
        case 'sort-size':
        case 'sort-opened':
            closeMenu();
            {
                const k = a.slice(5);
                D.sort = { k, dir: k === 'name' ? 1 : -1 };
            }
            D.sortPicked = true;
            localStorage.driveSort = JSON.stringify(D.sort);
            drawBar();
            return drawBody();
        case 'sort-dir':
            closeMenu();
            D.sort.dir *= -1;
            D.sortPicked = true;
            localStorage.driveSort = JSON.stringify(D.sort);
            drawBar();
            return drawBody();
        case 'crumbs-more': return popMenu(el, D.path.slice(0, -2).map((c) => ['crumb:' + c.id, c.name, I.folder]));
        case 'clear':
            D.sel.clear();
            return selChanged();
        case 'chats-root': return go({ view: 'chats' });
        case 'open-chat':
            closeDrive();
            return X.openThread(D.chat);
        case 'open-chat-of':
            closeMenu();
            closeDrive();
            return X.openThread(el.dataset.chat);
        case 'preview':
            closeMenu();
            return openItem(items[0]);
        case 'download':
            closeMenu();
            return download(items);
        case 'move':
            closeMenu();
            return moveDialog(items);
        case 'rename':
            closeMenu();
            return startRename(items[0]);
        case 'copy':
            closeMenu();
            return copyItems(items);
        case 'star':
            closeMenu();
            return starItems(items, true);
        case 'unstar':
            closeMenu();
            return starItems(items, false);
        case 'trash':
            closeMenu();
            return trashItems(items);
        case 'restore':
            closeMenu();
            if (await op('restore', items)) {
                D.sel.clear();
                selChanged();
                X.toast(`Restored ${label(items)}`);
            }
            return;
        case 'delete':
            closeMenu();
            return deleteForever(items);
        case 'empty-trash': {
            if (!await X.askConfirm(`Delete everything in the trash for good (${D.folders.length + D.files.length} items)? This can’t be undone.`, { ok: 'Empty trash' }))
                return;
            if (await op('empty-trash', []))
                X.toast('Trash emptied');
            return;
        }
    }
    if (a.startsWith('crumb:')) {
        closeMenu();
        return go({ view: 'files', folder: Number(a.slice(6)) });
    }
}
