// Generated from src/public/assets.ts by npm run build. Edit the TypeScript source.
// Assets: everything bots and tools have made (server: studio.js, /api/studio/library). Also the asset cards, details and
// Poly Haven window that 3D Studio uses.
import { closestHtml } from './dom.js';
import { api, askConfirm, ICON, esc, fmtSize, modal, closeModal, openSettings, openViewer, timeAgo, toast } from './app.js';
import { getUnreal, sendUnreal } from './unreal.js';
import { thumbSlot, is3d, is3dSource, shotOf, mountViewer, shrink, CUBE } from './viewer3d.js';
import { addFolder } from './storage.js';
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ASSET_ICON = svg('<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><circle cx="17" cy="7" r="3.5"/><path d="m7 13.5 3.7 7H3.3zM13.5 14h7v6.5h-7z"/>');
const PICS = { model: CUBE, blend: svg('<path d="M13.5 3H6.5A1.5 1.5 0 0 0 5 4.500v15A1.5 1.5 0 0 0 6.500 21h11a1.5 1.5 0 0 0 1.500-1.500V8.500z"/><path d="M13.500 3v5.500H19"/><circle cx="12" cy="14.500" r="2.700"/>'), material: svg('<circle cx="12" cy="12" r="8.5"/><path d="M8 8.5a5.5 5.5 0 0 1 4-2"/>'), texture: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M12 3.5v17M3.5 12h17"/>'),
    image: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="m4 17 5-5 4 4 2.5-2.5 5 5"/>'), video: svg('<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>'), audio: svg('<path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 10.5v3"/>'), light: svg('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>') };
const KINDS = [['model', '3D models', '3D model'], ['blend', 'Blender files', 'Blender file'], ['material', 'Materials', 'Material'], ['texture', 'Textures', 'Texture'], ['image', 'Images', 'Image'], ['video', 'Videos', 'Video'], ['audio', 'Audio', 'Audio'], ['light', 'Skies', 'Sky'], ['other', 'Other', 'Other']];
const kindName = (k) => KINDS.find((x) => x[0] === k)?.[2] || k;
const FRESH = { q: '', kind: '', source: '', bot: '', project: '', sort: 'new', missing: '', offset: 0 };
const F = { ...FRESH };
let D = null, root = null, seq = 0;
const say = (e) => toast(e?.message || 'That didn’t work', { type: 'bad' });
const fileUrl = (f) => `/api/files/${f.id}/${encodeURIComponent(f.name)}`, chip = (t, tone = '') => `<span class="st-chip ${tone}">${esc(t)}</span>`;
const isPic = (n) => /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(n), isVid = (n) => /\.(mp4|webm|mov)$/i.test(n), isSound = (n) => /\.(wav|mp3|flac|ogg|m4a)$/i.test(n);
const solidKind = (a) => a.kind === 'model' || a.kind === 'blend';
export const assetPic = (a) => {
    const n = a.file.name, icon = `<span class="m3d-thumb as-ico">${PICS[a.kind] || ICON.file}</span>`;
    if (a.missing)
        return icon;
    return is3d(n) || (solidKind(a) && (is3dSource(n) || /\.abc$/i.test(n))) ? thumbSlot(a.file) : isPic(n) ? `<img src="/api/studio/thumb/${esc(a.file.id)}" data-shrink="${esc(a.file.id)}" data-full="${esc(fileUrl(a.file))}" alt="" loading="lazy">` : isVid(n) ? `<video src="${esc(fileUrl(a.file))}#t=0.1" preload="metadata" muted playsinline tabindex="-1"></video>` : icon;
};
// A picture without a small version shows the full one.
document.addEventListener('error', (e) => { const i = e.target; if (i?.dataset?.full) {
    const id = i.dataset.shrink;
    if (id)
        i.addEventListener('load', () => shrink(i, id).catch(() => { }), { once: true });
    i.src = i.dataset.full;
    delete i.dataset.full;
} }, true);
const isSet = (a) => a.kind === 'texture' && a.parts.length > 0, solid = (n) => !/\.(uasset|3mf)$/i.test(n);
export const assetCard = (a) => `<button class="st-asset" data-st="open" data-id="${a.id}" data-file="${esc(a.file.id)}"><span class="st-pic">${assetPic(a)}<i class="as-kind${a.kind === 'blend' ? ' blend' : ''}">${esc(isSet(a) ? 'Texture set' : kindName(a.kind))}</i></span><b title="${esc(a.file.name)}">${esc(a.file.name)}</b><small>${esc([a.bot || a.source || 'Unknown source', a.bot && a.source ? a.source : '', fmtSize(a.file.size)].filter(Boolean).join(' · '))}</small>${a.missing ? chip('Not on the disk', 'warn') : a.checked && a.kind === 'model' ? (a.checked.info.measured ? chip(a.checked.ok ? 'Passes checks' : 'Needs work', a.checked.ok ? 'ok' : 'warn') : '') : ''}${a.tags ? `<small class="as-tags" title="${esc(a.tags)}">${esc(a.tags.split(',').slice(0, 5).join(','))}</small>` : ''}</button>`;
// What the two that are often mixed up are.
const ABOUT = { blend: 'A Blender file is a working file that opens in Blender. It can hold a whole scene, a model or tests. Export it as GLB or FBX to get a 3D model.', material: 'A material is a shader: it decides how a surface looks, and may use textures.', texture: 'A texture is an image that materials use. The maps of one surface are one texture set.' };
const MARKS = { fail: '✗', warn: '!', ok: '✓', skip: '·' };
export async function openAsset(a) {
    const c = a.checked, n = a.file.name, model = solidKind(a) && solid(n), rules = model && a.kind === 'model', inside = c?.info?.materials || [], profiles = rules ? (await api('/api/studio').catch(() => null))?.profiles || [] : [];
    const live = a.missing ? `<div class="as-sound">${PICS[a.kind] || ICON.file}<p class="st-dim">This file isn’t on the asset disk right now. Its tags and details are kept until it’s back.</p></div>` : is3d(n) || model ? `<div data-live3d>${model ? `<div class="as-shot">${thumbSlot(a.file)}</div>` : ''}</div>` : isPic(n) ? `<img src="${esc(fileUrl(a.file))}" alt="${esc(a.prompt || n)}">` : isVid(n) ? `<video src="${esc(fileUrl(a.file))}" controls playsinline></video>` : isSound(n) ? `<div class="as-sound">${PICS.audio}<audio src="${esc(fileUrl(a.file))}" controls></audio></div>` : `<div class="as-sound">${PICS[a.kind] || ICON.file}<p class="st-dim">No preview for this kind of file.</p></div>`;
    const facts = [a.bot && `Made by ${a.bot}`, a.project && `Project ${a.project}`, a.folder !== null && a.folder !== undefined && `In ${a.folder || 'the asset folder'}`, a.pcAt && `On your PC: ${a.pcAt}`, timeAgo(a.created)].filter(Boolean).join(' · ');
    const holds = isSet(a) ? 'A texture set: the image maps of one surface. In Blender, a bot can turn it into a material.' : a.kind !== 'model' ? ABOUT[a.kind] || '' : /\.stl$/i.test(n) ? 'STL files hold only the shape, no materials or textures.' : inside.length ? `Materials inside: ${inside.slice(0, 8).join(', ')}${inside.length > 8 ? ` and ${inside.length - 8} more` : ''}` : '';
    const el = modal(`<div class="modal-head"><h2>${esc(n)}</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div>
    <div class="st-detail as-detail"><div class="as-view">${live}${!a.missing && /\.blend$/i.test(n) ? `<button class="btn primary as-blender" data-blender="${esc(a.file.id)}">Open in Blender</button>` : ''}</div><form data-asset="${a.id}"><p class="st-dim">${esc(facts)}</p>${holds ? `<p class="st-dim">${esc(holds)}</p>` : ''}
    <label class="field">Type<select name="kind">${KINDS.map(([v, , one]) => `<option value="${v}"${v === a.kind ? ' selected' : ''}>${one}</option>`).join('')}</select></label>
    ${[['tags', 'Tags'], ['prompt', 'Prompt or description'], ['source', 'Source'], ['license', 'Licence'], ['model', 'Made with'], ['seed', 'Seed']].map(([k, t]) => `<label class="field">${t}${k === 'prompt' ? `<textarea name="prompt" rows="2">${esc(a.prompt || '')}</textarea>` : `<input name="${k}" value="${esc(a[k] || '')}">`}</label>`).join('')}
    ${a.url ? `<p><a href="${esc(a.url)}" target="_blank" rel="noopener">Original page</a></p>` : ''}</form></div>
    <h3 class="as-h">Files</h3><div class="st-list as-files">${[{ ...a.file, label: isSet(a) ? 'First map' : a.parts.length ? 'Main file' : '' }, ...a.parts].map((f) => `<div class="st-line"><span><b>${esc(f.name)}</b><small>${esc([f.label, fmtSize(f.size)].filter(Boolean).join(' · '))}</small></span>${!a.missing && /\.blend$/i.test(f.name) ? `<button class="btn small" data-blender="${esc(f.id)}">Open in Blender</button>` : ''}<a class="btn small" href="${esc(fileUrl(f))}?download=1" download>Download</a></div>`).join('')}</div>
    <p class="st-dim">To reuse it, tell a bot with a 3D app: “use asset #${a.id}”.</p>
    ${rules ? `<div class="st-bar"><h3>Checks${c ? ` for ${esc(c.profile)}` : ''}</h3><select data-check aria-label="Check against"><option value="">Check against…</option>${profiles.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>${c ? `<ul class="st-checks">${c.findings.map((f) => `<li class="${f.level}"><span>${MARKS[f.level]}</span>${esc(f.text)}</li>`).join('')}</ul>` : '<p class="st-dim">Not checked.</p>'}` : ''}
    <div class="row"><button class="btn danger" data-forget>Remove from Assets</button>${!a.missing && !/\.uasset$/i.test(n) && ['model', 'blend', 'texture', 'image'].includes(a.kind) ? '<button class="btn" data-unreal>Send to Unreal</button>' : ''}<button class="btn" data-view>Open full view</button><button class="btn primary" data-save>Save</button></div>`, { wide: true });
    const stage = el.querySelector('[data-live3d]');
    const turn = () => { stage.innerHTML = ''; mountViewer(stage, a.file, { compact: true }); };
    if (stage && !model)
        turn();
    else if (stage)
        shotOf(a.file.id, () => { }).then((s) => { if (!stage.isConnected)
            return; if (!is3d(n)) {
            if (s === 'none')
                stage.insertAdjacentHTML('beforeend', '<p class="st-dim">No picture could be made of this file. Convert it to GLB to see it in 3D.</p>');
            return;
        } if (s !== 'have')
            return turn(); const b = document.createElement('button'); b.className = 'btn small as-turn'; b.textContent = 'Turn it in 3D'; b.onclick = turn; stage.append(b); });
    const ue = el.querySelector('[data-unreal]');
    if (ue)
        ue.onclick = () => sendUnreal(a.id, ue);
    el.querySelectorAll('[data-blender]').forEach((b) => {
        b.onclick = async () => {
            const was = b.textContent;
            b.disabled = true;
            b.textContent = 'Opening…';
            const hint = setTimeout(() => toast('Your PC may be asking for permission. Choose Always allow and it won’t ask again.'), 4000);
            try {
                const r = await api(`/api/studio/assets/${a.id}/open`, { method: 'POST', body: { file: b.dataset.blender } });
                toast(`Opening ${r.name} on ${r.pc}. What you save in Blender is saved in Assets.`, { type: 'ok' });
            }
            catch (e) {
                say(e);
            }
            finally {
                clearTimeout(hint);
                b.disabled = false;
                b.textContent = was;
            }
        };
    });
    el.querySelector('[data-view]').onclick = () => { closeModal(); openViewer(a.file.id, a.doc); };
    el.querySelector('[data-save]').onclick = async () => { try {
        await api(`/api/studio/assets/${a.id}`, { method: 'POST', body: Object.fromEntries(new FormData(el.querySelector('form[data-asset]'))) });
        closeModal();
        toast('Saved');
    }
    catch (e) {
        say(e);
    } };
    el.querySelector('[data-forget]').onclick = async () => { if (await askConfirm('Remove this from Assets? The file stays in Files.', { ok: 'Remove' }))
        try {
            await api(`/api/studio/assets/${a.id}`, { method: 'DELETE' });
            closeModal();
        }
        catch (e) {
            say(e);
        } };
    const sel = el.querySelector('[data-check]');
    if (sel)
        sel.onchange = async () => { try {
            openAsset(await api(`/api/studio/assets/${a.id}/check`, { method: 'POST', body: { profile: sel.value } }));
        }
        catch (e) {
            say(e);
        } };
}
export async function uploadAsset(file) {
    const r = await fetch('/api/uploads/raw?name=' + encodeURIComponent(file.name), { method: 'POST', headers: { 'x-nimbus-upload': '1' }, body: file }), f = await r.json().catch(() => ({}));
    if (!r.ok)
        throw new Error(f.error || 'Couldn’t upload that file');
    return api('/api/studio/assets', { method: 'POST', body: { file: (f.file || f).id } });
}
// Poly Haven: free models, textures and skies, no licence limits (CC0).
const P = { q: '', type: 'models' };
export function polyHaven() {
    const el = modal(`<div class="modal-head"><h2>Poly Haven</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div><p class="st-dim">Free for any use (CC0). Files are downloaded from polyhaven.com by your Nimbus server.</p>
    <form class="lib-tools"><label>${ICON.search}<input type="search" name="q" placeholder="Barrel, brick, forest…" value="${esc(P.q)}" aria-label="Search Poly Haven"></label><select name="type" aria-label="Kind">${[['models', 'Models'], ['textures', 'Textures'], ['hdris', 'Skies']].map(([v, n]) => `<option value="${v}"${v === P.type ? ' selected' : ''}>${n}</option>`).join('')}</select><select name="res" aria-label="Resolution"><option>1k</option><option selected>2k</option><option>4k</option></select><button class="btn">Search</button></form><div data-ph class="st-assets"></div>`, { wide: true });
    const form = el.querySelector('form'), out = el.querySelector('[data-ph]');
    let n = 0;
    const find = async () => { const mine = ++n; P.q = form.q.value; P.type = form.type.value; out.innerHTML = '<p class="st-dim">Searching…</p>'; try {
        const { items } = await api('/api/studio/polyhaven?' + new URLSearchParams({ q: P.q, type: P.type }));
        if (mine === n)
            out.innerHTML = items.length ? items.map((i) => `<button class="st-asset" data-ph-get="${esc(i.id)}"><span class="st-pic"><img src="/api/studio/polyhaven/thumb/${esc(i.id)}" alt="" loading="lazy"></span><b>${esc(i.name)}</b><small>${esc(i.authors.join(', '))}</small></button>`).join('') : '<p class="st-dim">Nothing matches.</p>';
    }
    catch (e) {
        if (mine === n)
            out.innerHTML = `<p class="st-dim">${esc(e.message)}</p>`;
    } };
    form.onsubmit = (e) => { e.preventDefault(); find(); };
    form.type.onchange = find;
    out.onclick = async (e) => { const b = closestHtml(e.target, '[data-ph-get]'); if (!b || b.disabled)
        return; b.disabled = true; const s = b.querySelector('small'); s.textContent = 'Downloading…'; try {
        await api('/api/studio/polyhaven', { method: 'POST', body: { type: P.type, id: b.dataset.phGet, res: form.res.value } });
        s.textContent = 'Added to Assets';
    }
    catch (x) {
        s.textContent = 'Failed';
        b.disabled = false;
        say(x);
    } };
    find();
}
// ---------- the page ----------
const PAGE = ':scope > .library.assets';
const options = (name, first, list) => `<option value="">${first}</option>` + list.map(([v, n]) => `<option value="${esc(String(v))}"${String(v) === F[name] ? ' selected' : ''}>${esc(n)}</option>`).join('');
export function renderAssets(main) {
    if (main.querySelector(PAGE))
        return;
    main.innerHTML = `<header class="head"><button class="icon-btn menu-btn" data-act="menu" aria-label="Menu">${ICON.menu}</button><b>Assets</b></header>
    <div class="library assets"><div class="lib-inner"><div class="lib-tools"><h2>Assets<span data-total></span></h2><button class="btn" data-as="folder">Add a folder</button><label class="btn">Add a file<input type="file" hidden data-as-up></label><button class="btn" data-as="ph">Browse Poly Haven</button><button class="btn" data-as="unreal">Get from Unreal</button><button class="btn" data-as="storage">Storage</button></div><div data-disk></div><div class="as-work" data-work hidden></div>
    <div class="lib-tools"><label class="as-search">${ICON.search}<input type="search" data-as-q aria-label="Search assets" placeholder="Search names, tags and prompts" value="${esc(F.q)}"></label>
    ${[['project', 'Project'], ['bot', 'Bot'], ['source', 'Made with'], ['sort', 'Sort']].map(([k, n]) => `<select data-as-f="${k}" aria-label="${n}"></select>`).join('')}</div>
    <div class="lib-views" role="group" aria-label="Type" data-kinds></div><div data-results aria-live="off"><p class="st-dim">Loading…</p></div><div class="lib-pages" data-pages></div>
    <label class="st-check as-all"><input type="checkbox" data-as-all> <span>Save everything bots make in Blender<small>Off: only what a bot marks as finished is saved. On: every new object, material and texture is saved when its task ends.</small></span></label></div></div>`;
    root = main.querySelector(PAGE);
    if (working)
        clearTimeout(working);
    working = null;
    showWork();
    root.addEventListener('click', click);
    root.addEventListener('change', change);
    root.addEventListener('input', (e) => { const t = e.target; if (t.matches('[data-as-q]')) {
        F.q = t.value;
        F.offset = 0;
        clearTimeout(typing);
        typing = setTimeout(load, 200);
    } });
    load();
}
const diskLine = (d) => {
    if (!d?.on)
        return '';
    const s = d.scan, btn = (t, w) => `<button class="st-link" data-as="${w}">${t}</button>`;
    return !d.online ? `<p class="st-note">${esc(d.why || 'The asset disk isn’t connected')}. Files on it can’t be opened, and nothing new is saved. ${btn('See Asset storage', 'storage')}</p>` : s.running ? `<p class="st-dim" role="status">${esc(s.note || 'Scanning')}… ${s.total ? `${s.done} of ${s.total}` : ''}</p>` : s.missing || F.missing ? `<p class="st-dim">${s.missing} file${s.missing === 1 ? ' is' : 's are'} missing from the asset folder. ${btn(F.missing ? 'Show everything' : 'Show them', 'missing')}</p>` : '';
};
export function scanMoved(s) { const x = root?.isConnected && root.querySelector('[data-disk]'); if (!x || !D?.disk?.on)
    return; const h = diskLine({ ...D.disk, scan: s }); if (x.dataset.was !== h) {
    x.innerHTML = h;
    x.dataset.was = h;
} }
let timer, typing;
export function assetsChanged() { if (!root?.isConnected)
    return; clearTimeout(timer); timer = setTimeout(load, 300); }
async function load() {
    const mine = ++seq, at = root, find = (s) => at.querySelector(s);
    try {
        const d = await api('/api/studio/library?' + new URLSearchParams(Object.entries(F).map(([k, v]) => [k, String(v)])));
        if (mine !== seq || !at.isConnected)
            return;
        D = d;
    }
    catch (e) {
        if (mine === seq && at.isConnected)
            find('[data-results]').innerHTML = `<p class="st-dim">Couldn’t load your assets. ${esc(e?.message || '')} <button class="st-link" data-as="retry">Try again</button></p>`;
        return;
    }
    if (!D.items.length && F.offset) {
        F.offset = 0;
        return load();
    }
    const put = (el, h) => { if (el.dataset.was !== h) {
        el.innerHTML = h;
        el.dataset.was = h;
    } }; // a card that didn't change keeps its picture
    put(find('[data-disk]'), diskLine(D.disk));
    find('[data-total]').textContent = D.all;
    find('[data-as-all]').checked = D.saveAll;
    put(find('[data-as-f="project"]'), options('project', 'All projects', D.projects.map((p) => [p.id, p.name])));
    put(find('[data-as-f="bot"]'), options('bot', 'All bots', D.bots.map((p) => [p.id, p.name])));
    put(find('[data-as-f="source"]'), options('source', 'Made with anything', D.sources.map((s) => [s, s])));
    put(find('[data-as-f="sort"]'), [['new', 'Newest first'], ['old', 'Oldest first'], ['name', 'Name'], ['size', 'Largest first']].map(([v, n]) => `<option value="${v}"${v === F.sort ? ' selected' : ''}>${n}</option>`).join(''));
    put(find('[data-kinds]'), [['', 'All', '']].concat(KINDS.filter(([k]) => D.counts[k] || F.kind === k || !['light', 'other'].includes(k))).map(([k, n]) => `<button data-as-kind="${k}" aria-pressed="${k === F.kind}">${n} · ${k ? D.counts[k] || 0 : D.all}</button>`).join(''));
    put(find('[data-pages]'), D.total > 60 ? `<button class="btn small" data-as="prev"${F.offset ? '' : ' disabled'}>Previous</button><span>${F.offset + 1}–${Math.min(D.total, F.offset + 60)} of ${D.total}</span><button class="btn small" data-as="next"${F.offset + 60 < D.total ? '' : ' disabled'}>Next</button>` : '');
    // The same assets with new tags: only those cards change, and their pictures stay as they are.
    const grid = find('[data-results] .st-assets'), cards = grid ? [...grid.children] : [];
    if (cards.length && cards.length === D.items.length && cards.every((c, i) => Number(c.dataset.id) === D.items[i].id && c.dataset.file === D.items[i].file.id)) {
        cards.forEach((c, i) => { const t = document.createElement('template'); t.innerHTML = assetCard(D.items[i]); const fresh = t.content.firstElementChild, pic = c.querySelector('.st-pic'); if ([...c.children].slice(1).map((x) => x.outerHTML).join('') !== [...fresh.children].slice(1).map((x) => x.outerHTML).join('')) {
            const focus = document.activeElement === c;
            fresh.querySelector('.st-pic').replaceWith(pic);
            c.replaceWith(fresh);
            if (focus)
                fresh.focus();
        } });
        return;
    }
    const narrowed = ['missing', 'q', 'kind', 'source', 'bot', 'project'].some((k) => F[k]);
    put(find('[data-results]'), D.items.length ? `${ABOUT[F.kind] ? `<p class="st-dim">${ABOUT[F.kind]}</p>` : ''}<div class="st-assets">${D.items.map(assetCard).join('')}</div>` : `<div class="lib-empty">${ASSET_ICON}<b>${narrowed && D.any ? 'Nothing matches' : 'No assets yet'}</b>${narrowed && D.any ? '<button class="link" data-as="clear">Show everything</button>' : '<span>Images, videos, sounds, 3D models, materials and textures your bots make show up here. To add your own, press Add a folder.</span>'}</div>`);
}
// What Nimbus is doing with your assets right now: pictures and tags, how far, and how long still.
let working = null;
const long = (m) => (m > 90 ? `${Math.round(m / 60)} hours` : m > 1 ? `${m} minutes` : 'a minute');
async function showWork() {
    working = null;
    const box = root?.querySelector('[data-work]');
    if (!box?.isConnected)
        return;
    const w = document.hidden ? null : await api('/api/studio/work').catch(() => null);
    if (w) {
        const s = w.shots, t = w.tags, num = (x) => x.toLocaleString(), row = (k, on, going, name, done, total, more) => `<div class="as-job"><div><b>${going ? '<i class="as-dot"></i>' : ''}${name}</b><span>${num(done)} of ${num(total)}</span><button class="st-link" data-as="${k}-${on ? 'off' : 'on'}">${on ? 'Pause' : 'Continue'}</button></div><progress value="${done}" max="${total || 1}" aria-label="${name}"></progress><small>${esc(more)}</small></div>`;
        const full = s.made - s.small, h = [
            s.installed && !s.trouble && s.left ? row('shots', s.on, s.working, s.on ? 'Rendering pictures of your models' : 'Rendering is paused', s.made, s.total, s.on ? `About ${long(s.minutes)} until every model has a picture. What’s on your screen goes first.` : 'Models without a picture show a cube.') : s.installed && !s.trouble && s.small ? row('shots', s.on, s.working, s.on ? 'Making the pictures sharper' : 'Sharper pictures are paused', full, s.total, s.on ? `Every model has a picture. About ${long(s.finer)} for the sharp ones, in the background.` : 'Every model has a small picture.') : s.trouble || (!s.installed && s.total) ? `<p class="st-note">${esc(s.trouble || 'Install the renderer to get pictures of your 3D models.')} <button class="st-link" data-as="storage">Open Storage</button></p>` : '',
            t.left ? row('tags', t.on, t.working, t.on ? 'Tagging with AI' : 'AI tagging is paused', t.done, t.total, !t.on ? 'Claude can look at each picture and add tags, so search finds things by what they are.' : t.why || (s.left ? 'Claude looks at each picture and adds tags. Models are tagged once they’re rendered.' : 'Claude looks at each picture and adds tags.')) : ''
        ].join('');
        if (box.dataset.was !== h) {
            box.innerHTML = h;
            box.dataset.was = h;
        }
        box.hidden = !h;
    }
    if (!working)
        working = setTimeout(showWork, w && !w.shots.working && !w.tags.working && !(w.shots.on && w.shots.installed && w.shots.left) ? 15_000 : 3000);
}
function click(e) {
    const card = closestHtml(e.target, '.st-asset');
    if (card) {
        const a = D.items.find((x) => x.id === Number(card.dataset.id));
        if (a)
            openAsset(a);
        return;
    }
    const k = closestHtml(e.target, '[data-as-kind]');
    if (k) {
        F.kind = k.dataset.asKind;
        F.offset = 0;
        load();
        return;
    }
    const b = closestHtml(e.target, '[data-as]');
    if (!b)
        return;
    const what = b.dataset.as;
    if (what === 'ph')
        return polyHaven();
    if (what === 'folder')
        return addFolder();
    if (what === 'unreal')
        return getUnreal();
    const job = /^(shots|tags)-(on|off)$/.exec(what);
    if (job) {
        b.disabled = true;
        return void api(`/api/studio/${job[1]}/setup`, { method: 'POST', body: { on: job[2] === 'on' } }).then(() => { if (working)
            clearTimeout(working); return showWork(); }, say);
    }
    if (what === 'storage')
        return openSettings('assetstorage');
    if (what === 'missing') {
        F.missing = F.missing ? '' : '1';
        F.offset = 0;
    }
    if (what === 'clear') {
        Object.assign(F, FRESH);
        root.querySelector('[data-as-q]').value = '';
    }
    if (what === 'prev' || what === 'next') {
        F.offset = Math.max(0, F.offset + (what === 'next' ? 60 : -60));
        root.scrollTop = 0;
    }
    load();
}
async function change(e) {
    const t = e.target;
    if (t.dataset.asF) {
        F[t.dataset.asF] = t.value;
        F.offset = 0;
        load();
    }
    if (t.matches('[data-as-all]'))
        try {
            await api('/api/studio/settings', { method: 'POST', body: { saveAll: t.checked } });
            toast(t.checked ? 'Everything new in Blender will be saved' : 'Only finished work will be saved', { type: 'ok' });
        }
        catch (x) {
            t.checked = !t.checked;
            say(x);
        }
    if (t.matches('[data-as-up]') && t.files[0]) {
        const file = t.files[0];
        t.value = '';
        toast(`Uploading ${file.name}…`);
        try {
            await uploadAsset(file);
            toast('Added to Assets', { type: 'ok' });
            load();
        }
        catch (x) {
            say(x);
        }
    }
}
