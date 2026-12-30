// Generated from src/public/studiosetup.ts by npm run build. Edit the TypeScript source.
import { closestHtml } from './dom.js';
// 3D Studio → Settings: which 3D tools are on this PC, installing the missing ones, and WanGP's models and settings.
import { api, askConfirm, ICON, esc, modal, openSettings, toast } from './app.js';
import { desktop, hasDesktop, inDesktop } from './desktop.js';
const P = { s: null, box: null, timer: 0, q: '', only: '', make: '', fit: '', error: '' };
const chip = (text, tone = '') => `<span class="st-chip ${tone}">${esc(text)}</span>`;
const say = (e) => toast(e?.message || 'That didn’t work', { type: 'bad' });
const size = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`);
const toggle = (op, on, label, id = '') => `<label class="check"><input type="checkbox" data-pc="${op}" data-id="${id}" ${on ? 'checked' : ''}> ${label}</label>`;
const STATUS = { available: ['Downloaded', 'ok'], partial: ['Partly downloaded', 'warn'], missing: ['Not downloaded', ''] };
const FIT = { good: ['Fits this PC', 'ok'], slow: ['Slower on this PC', 'warn'], heavy: ['Too much for this PC', 'bad'] };
const MAKES = { image: 'Pictures', video: 'Video', audio: 'Sound', '3d': '3D models', world: 'Worlds' };
export const setupShell = (vram) => `<div data-setup><p class="st-dim">Looking at this PC…</p></div>
  <form class="st-card st-inline" data-form="settings"><label>Wait until this much video memory is free before a job starts <input name="vram" type="number" min="0" max="256" step="1" value="${vram}"> GB</label><button class="btn small">Save</button><small class="st-dim">0 means don’t wait.</small></form>`;
export function mountSetup(box) {
    P.box = box;
    clearTimeout(P.timer);
    if (!hasDesktop()) {
        box.innerHTML = inDesktop() ? `<div class="st-empty"><h2>Update the Nimbus app on this PC</h2><p>This version can’t find or install 3D tools from here yet.</p><button class="btn primary" data-pc-open>Open Your PC</button></div>`
            : `<div class="st-empty"><h2>Open this in the Nimbus app for Windows</h2><p>Finding, installing and setting up Blender, Unreal, WanGP and the others happens on the PC they run on. Open Nimbus there and come back to this tab.</p><button class="btn" data-pc-open>Get the Windows app</button></div>`;
        box.onclick = (e) => { if (closestHtml(e.target, '[data-pc-open]'))
            openSettings('pc'); };
        return;
    }
    box.innerHTML = `<div data-part="tools"></div><div data-part="craft"></div><section class="st-card" data-part="wangp"></section><div data-part="models"></div><div data-part="more"></div>`;
    box.onclick = click;
    box.onchange = change;
    box.oninput = (e) => { const t = e.target; if (t.matches('[data-m-q]')) {
        P.q = t.value;
        rows();
    } };
    refresh();
}
const gone = () => !P.box?.isConnected;
async function refresh(op = 'state', more = {}) {
    clearTimeout(P.timer);
    try {
        P.s = await desktop(op, more);
        if (gone())
            return;
        draw();
    }
    finally {
        if (!gone()) {
            clearTimeout(P.timer);
            P.timer = setTimeout(() => refresh().catch(() => { }), P.s?.wangp.job || P.s?.wangp.starting || P.s?.scanning ? 1200 : 5000);
        }
    }
}
// A part is only redrawn when it changed, and never while you're using a control in it.
function part(name, html) { const x = P.box.querySelector(`[data-part="${name}"]`); if (!x || x.was === html || (x.contains(document.activeElement) && document.activeElement.matches('select, input:not([type=checkbox])')))
    return; x.innerHTML = html; x.was = html; }
function draw() {
    const s = P.s, w = s.wangp, has = (id) => s.tools.find((t) => t.id === id)?.path;
    const wait = !s.scanned;
    part('tools', `<div class="st-row"><h2 class="st-h">3D tools on ${esc(s.name)}</h2><button class="btn small" data-do="scan" ${s.scanning ? 'disabled' : ''}>${s.scanning ? 'Looking…' : 'Look again'}</button></div>
    ${s.linked ? '' : `<p class="st-note">This PC isn’t linked yet, so bots can’t reach these. <button class="st-link" data-pc-open>Link it in Your PC</button></p>`}
    <div class="st-list">${lines(s.tools.filter((t) => !t.craft))}</div>`);
    const craft = s.tools.filter((t) => t.craft), installed = craft.filter((t) => t.path || t.on), rest = craft.filter((t) => !t.path && !t.on);
    part('craft', !craft.length ? '' : `<h2 class="st-h">ArtCraft apps</h2>
    <p class="st-dim">Free apps for pictures, video, sound and documents. They are early versions, so expect changes. Install one from its page, then press Look again.</p>
    <div class="st-list"><div class="st-line su-tool"><span><b>Folder for bots</b><small class="su-path">${esc(s.craftFolder)}</small><small>Bots can change every file in it, so put copies there. Choosing another folder asks about each bot again.</small></span><span class="st-row"><button class="btn small" data-do="craft-folder">Choose…</button><button class="btn small" data-do="craft-open">Open</button></span></div>${lines(installed)}</div>${rest.length ? wait ? '<p class="st-dim">Looking…</p>' : `<details class="su-more"><summary>${rest.length} not installed</summary><div class="st-list">${lines(rest)}</div></details>` : ''}`);
    function lines(list) {
        return list.map((t) => {
            const state = t.path ? chip('Installed', 'ok') : wait ? chip('Looking…') : chip('Not found', 'warn'), need = t.id === 'blender' && t.on && !wait && !has('uv') ? ' Bots also need uv, below.' : '';
            const note = t.id === 'uv' ? 'Runs the connector between bots and Blender.' : t.id === 'git' ? 'WanGP’s installer needs it.' : t.id === 'wangp' ? 'Makes pictures, video, sound and 3D models with models on your PC.' : t.setup + need;
            return `<div class="st-line su-tool"><span><b>${esc(t.name)} ${state}</b><small>${esc(note)}</small>${t.path ? `<small class="su-path">${esc(t.path)}</small>` : ''}${t.app && t.on && !(t.craft && t.path && t.reach.startsWith(t.path)) ? `<small>Bots reach it at <code>${esc(t.reach)}</code></small>` : ''}</span>
        <span class="st-row">${t.path || wait ? '' : `<button class="btn small primary" data-do="install" data-id="${t.id}">${t.winget ? 'Install' : 'Get it'}</button>`}
        ${t.id === 'blender' || t.id === 'wangp' ? `<button class="btn small" data-do="choose" data-id="${t.id}">Choose…</button>` : ''}
        ${t.app ? `<button class="btn small" data-do="reach" data-id="${t.id}">Connection…</button>${toggle('app', t.on, 'Bots may use it', t.id)}` : ''}</span></div>`;
        }).join('');
    }
    const open = w.ours || w.starting;
    part('wangp', `<h3>WanGP ${!w.found ? chip('Not set up', 'warn') : !w.ready ? chip('Setup unfinished', 'warn') : w.starting ? chip('Starting…', 'run') : w.ours ? chip('Running', 'ok') : chip('Stopped')}</h3>
    ${!w.found ? '<p class="st-dim">Install WanGP or choose its folder above. Then Nimbus can start it for you, and its models and settings appear here.</p>'
        : !w.ready ? `<p class="st-dim">The folder is there, but its Python setup is missing.</p><button class="btn small primary" data-do="install" data-id="wangp">Finish the setup</button>`
            : `<div class="st-row">${open ? '<button class="btn small" data-do="wangp-stop">Stop</button>' : '<button class="btn small primary" data-do="wangp-start">Start now</button>'}
        ${toggle('wangp-auto', w.auto, 'Start it when a bot or a job needs it')}
        <label>Stop it after <input type="number" class="su-num" min="0" max="1440" value="${w.idle}" data-pc="wangp-idle"> minutes without work</label></div><p class="st-dim">0 never stops it. A WanGP you opened yourself is left alone.</p>
        ${w.error ? `<p class="st-note">${esc(w.error)}</p>` : ''}
        ${pcLine(w)}
        ${w.settings ? `<div class="st-cols">${w.settings.map((o) => `<label class="field">${esc(o.label)}<select data-pc="wangp-set" data-id="${esc(o.key)}">${o.choices.some((c) => c[0] === o.value) ? '' : `<option selected disabled>${esc(o.value)} (set in WanGP)</option>`}${o.choices.map((c) => `<option value="${esc(c[0])}" ${c[0] === o.value ? 'selected' : ''}>${esc(c[1])}${o.best && c[0] === o.best ? ' · best for this PC' : c[2] ? ' · a strain on this PC' : ''}</option>`).join('')}</select>${o.strain ? `<small class="su-strain">${esc(o.strain)}</small>` : ''}</label>`).join('')}</div><p class="st-dim">Changing one stops the WanGP Nimbus started; it uses the new value the next time it starts. If you opened WanGP yourself, restart it.</p>` : '<p class="st-dim">Its settings appear here after WanGP’s first start.</p>'}`}
    <p class="st-dim">Nimbus uses <button class="st-link" data-do="site" data-id="wangp">WanGP by deepbeepmeep</button>, a separate program with its own licence. Each model has its own licence too.</p>`);
    const dl = w.job === 'download', p = w.progress;
    if (!w.ready)
        part('models', '');
    else {
        const x = P.box.querySelector('[data-part="models"]');
        if (!x.querySelector('[data-m-rows]'))
            x.innerHTML = `<h2 class="st-h">WanGP models</h2><div data-m-top></div><div class="st-row su-find"><input type="search" data-m-q placeholder="Search models" aria-label="Search models" value="${esc(P.q)}">
      <select data-m-make aria-label="What it makes"><option value="">Everything</option>${Object.entries(MAKES).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select><select data-m-only aria-label="Downloaded or not"><option value="">All</option><option value="available">Downloaded</option><option value="missing">Not downloaded</option></select><select data-m-fit aria-label="How it suits this PC"><option value="">Any size</option><option value="good">Fits this PC</option><option value="slow">Slower on this PC</option><option value="heavy">Too much for this PC</option></select></div><div class="st-list" data-m-rows></div>`, x.was = null;
        const top = x.querySelector('[data-m-top]'), html = `${w.job === 'list' ? '<p class="st-dim" role="status">Asking WanGP for its models, then looking up their sizes. This can take a minute or two.</p>' : dl ? `<div class="st-card" role="status"><b>Downloading ${esc(w.models.find((m) => m.id === w.jobModel)?.name || w.jobModel)}</b><p class="st-dim">${p?.total ? `${esc(p.file)} · ${size(p.done)} of ${size(p.total)}` : 'Working out which files are needed…'}</p>${p?.total ? `<progress max="${p.total}" value="${p.done}" aria-label="Download progress"></progress>` : ''} <button class="btn small" data-do="wangp-cancel">Cancel</button></div>`
            : `<div class="st-row"><button class="btn small ${w.models.length ? '' : 'primary'}" data-do="wangp-models">${w.models.length ? 'Check again' : 'Load the model list'}</button><small class="st-dim">${w.models.length ? `${w.models.filter((m) => m.status === 'available').length} of ${w.models.length} downloaded` : 'Reads every model WanGP knows, which ones you have and how large the others are.'}</small></div>${!w.models.length || !w.pc?.known ? '' : w.models.some((m) => m.fit) ? '<p class="st-dim">Ratings are estimates from file sizes, at the precision set above. Long videos and large pictures need more. After changing the precision, check again.</p>' : '<p class="st-dim">Check again to see which models suit this PC.</p>'}`}${w.jobError ? `<p class="st-note">${esc(w.jobError)}</p>` : ''}`;
        if (top.was !== html) {
            top.innerHTML = html;
            top.was = html;
        }
        rows();
    }
    const allowed = s.tools.reduce((n, t) => n + t.bots, 0);
    part('more', `<div class="st-card st-row"><span>${allowed ? `“Always allow” is saved ${allowed} time${allowed === 1 ? '' : 's'} for bots on this PC.` : 'Each bot asks on this PC the first time it uses an app.'}</span>${allowed ? '<button class="btn small" data-do="forget-bots">Ask every bot again</button>' : ''}</div>`);
}
// What this PC has, and the button that sets WanGP up for it.
function pcLine(w) {
    const p = w.pc;
    if (!p)
        return '';
    const has = [p.card && `${p.card}${p.vram ? ` with ${p.vram} GB` : ''}`, p.ram && `${p.ram} GB of RAM`, p.free >= 0 && `${size(p.free)} free for models`].filter(Boolean).map((x) => esc(x)).join(' · ');
    const todo = w.settings?.filter((o) => o.best && o.best !== o.value) || [];
    return `<div class="su-pc"><span><b>This PC</b><small>${has || 'Nothing found'}</small>${p.card && !p.cuda ? '<small>WanGP works best on NVIDIA cards. Others may need extra setup or not work with every model.</small>' : ''}
    ${!p.known ? '<small>Nimbus couldn’t read the graphics card, so it can’t recommend settings.</small>' : w.settings && !todo.length ? '<small>WanGP is already set up for it.</small>' : ''}</span>${todo.length ? `<button class="btn small primary" data-do="wangp-tune">Use the best settings</button>` : ''}</div>`;
}
function rows() {
    const el = P.box?.querySelector('[data-m-rows]');
    if (!el)
        return;
    const w = P.s.wangp, q = P.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = w.models.filter((m) => (!P.make || m.makes.includes(P.make)) && (!P.fit || m.fit === P.fit) && (!P.only || (P.only === 'available') === (m.status === 'available')) && q.every((x) => `${m.name} ${m.id} ${m.family}`.toLowerCase().includes(x)));
    const html = list.slice(0, 80).map((m) => { const [t, tone] = STATUS[m.status] || STATUS.missing, f = FIT[m.fit]; return `<div class="st-line"><span><b>${esc(m.name)} ${chip(t, tone)} ${f ? chip(f[0], f[1]) : ''}</b><small>${esc([m.family, m.makes.map((x) => MAKES[x] || x).join(', '), m.get ? `${size(m.get)} to download` : ''].filter(Boolean).join(' · '))}</small>${m.why && m.fit !== 'good' ? `<small>${esc(m.why)}</small>` : ''}${m.full ? '<small class="su-strain">Not enough free disk space.</small>' : ''}</span><span class="st-row"><button class="btn small" data-do="details" data-id="${esc(m.id)}">Settings</button>${m.status === 'available' ? '' : `<button class="btn small primary" data-do="wangp-download" data-id="${esc(m.id)}" ${w.job ? 'disabled' : ''}>Download</button>`}</span></div>`; }).join('')
        + (list.length > 80 ? `<p class="st-dim">${list.length - 80} more. Search to narrow the list.</p>` : w.models.length && !list.length ? '<p class="st-dim">No model matches.</p>' : '');
    if (el.was !== html) {
        el.innerHTML = html;
        el.was = html;
    }
}
// Read from the running WanGP over MCP: what a model starts from, its speed-ups and the LoRAs you have for it.
async function details(id) {
    const m = P.s.wangp.models.find((x) => x.id === id), el = modal(`<div class="modal-head"><h2>${esc(m?.name || id)}</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div><div data-d role="status"><p class="st-dim">Asking WanGP. If it isn’t running, it’s started first, which can take a few minutes.</p></div>`, { wide: true });
    const box = el.querySelector('[data-d]');
    try {
        const d = await api('/api/studio/wangp/model/' + encodeURIComponent(id)), show = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v));
        const list = (t, a) => (a.length ? `<h3>${t}</h3><p class="st-dim">${a.map(esc).join(' · ')}</p>` : '');
        box.innerHTML = `${d.about ? `<p>${esc(d.about)}</p>` : ''}${list('Speed profiles', d.profiles)}${list('LoRAs on this PC', d.loras)}<h3>Starting values</h3><table class="su-table"><tbody>${Object.entries(d.defaults).map(([k, v]) => `<tr><th scope="row">${esc(k.replace(/_/g, ' '))}</th><td>${esc(show(v))}</td></tr>`).join('')}</tbody></table>
      <p class="st-dim">These are what WanGP uses unless a recipe or a bot changes them. To change them for a job, ask the bot, for example “use ${esc(id)} with 20 steps”.</p>`;
    }
    catch (e) {
        box.innerHTML = `<p class="st-note">${esc(e?.message || 'WanGP didn’t answer')}</p>`;
    }
}
async function click(e) {
    if (closestHtml(e.target, '[data-pc-open]'))
        return openSettings('pc');
    const b = closestHtml(e.target, '[data-do]');
    if (!b)
        return;
    const op = b.dataset.do, id = b.dataset.id;
    if (op === 'details')
        return details(id);
    if (op === 'wangp-download') {
        const m = P.s.wangp.models.find((x) => x.id === id);
        if (!await askConfirm(`Download ${m?.name || id}? ${m?.get ? `It’s about ${size(m.get)}.` : 'Models are often 10 to 60 GB.'}${m?.full ? ' That’s more than the free space on this disk.' : ''}${m?.fit === 'heavy' ? ` ${m.why}` : ''} Check its licence before you sell what it makes.`, { ok: 'Download', danger: false }))
            return;
    }
    if (op === 'wangp-tune') {
        const w = P.s.wangp, to = (o) => `${o.label}: ${o.choices.find((c) => c[0] === o.best)?.[1] || o.best}`;
        if (!await askConfirm(`Change these WanGP settings to suit this PC? ${w.settings.filter((o) => o.best && o.best !== o.value).map(to).join('. ')}.${w.ours ? ' WanGP stops and uses them the next time it starts.' : ''}`, { ok: 'Change them', danger: false }))
            return;
    }
    b.disabled = true;
    try {
        await refresh(op, { id, model: id });
    }
    catch (x) {
        say(x);
    }
    finally {
        b.disabled = false;
    }
}
async function change(e) {
    const t = e.target;
    if (t.matches('[data-m-make]')) {
        P.make = t.value;
        return rows();
    }
    if (t.matches('[data-m-fit]')) {
        P.fit = t.value;
        return rows();
    }
    if (t.matches('[data-m-only]')) {
        P.only = t.value;
        return rows();
    }
    const op = t.dataset.pc;
    if (!op)
        return;
    const on = t.checked, value = t.value;
    t.blur();
    try {
        await refresh(op, { id: t.dataset.id, key: t.dataset.id, on, value, minutes: value });
        if (t.type !== 'checkbox')
            toast('Saved');
    }
    catch (x) {
        say(x);
        P.box.querySelectorAll('[data-part]').forEach((p) => { p.was = p.dataset.part === 'models' ? p.was : null; });
        if (P.s)
            draw();
    }
}
