// Generated from src/public/studio.ts by npm run build. Edit the TypeScript source.
import { closestHtml } from './dom.js';
// 3D Studio: the page for 3D work (server: studio.js). Tabs: PC and apps, Create, Queue, Pipelines, Project rules, Settings (studiosetup.ts).
import { api, askConfirm, bot, ICON, esc, fmtSize, modal, closeModal, openHome, openSettings, openThread, openViewer, S as APP, timeAgo, toast } from './app.js';
import { mountSetup, setupShell } from './studiosetup.js';
import { CUBE } from './viewer3d.js';
import { assetCard, assetPic, openAsset, uploadAsset } from './assets.js';
const G = { tab: 'apps', data: null, assets: [], pick: {} };
const TABS = [['apps', 'PC and apps'], ['create', 'Create'], ['queue', 'Queue'], ['pipes', 'Pipelines'], ['rules', 'Project rules'], ['setup', 'Settings']];
const gb = (mb) => `${(mb / 1024).toFixed(1)} GB`, fileUrl = (f) => `/api/files/${f.id}/${encodeURIComponent(f.name)}`;
const chip = (text, tone = '') => `<span class="st-chip ${tone}">${esc(text)}</span>`;
const JOB = { queued: ['Waiting', ''], running: ['Working', 'run'], done: ['Done', 'ok'], error: ['Failed', 'bad'], cancelled: ['Cancelled', ''] };
const PIPE = { working: ['Working', 'run'], you: ['Needs you', 'warn'], stuck: ['Stuck', 'bad'], stopped: ['Stopped', ''], done: ['Finished', 'ok'] };
let root = null;
const box = () => root.querySelector('[data-st-body]');
const say = (e) => toast(e?.message || 'That didn’t work', { type: 'bad' });
// The page itself. A chat's 3D step cards are also called .studio, and must not count as this page being open.
const PAGE = ':scope > .library.studio';
// A button elsewhere, such as in Settings, that opens this page on one of its tabs.
document.addEventListener('click', (e) => { const b = closestHtml(e.target, '[data-studio-tab]'); if (!b)
    return; e.stopPropagation(); G.tab = b.dataset.studioTab; openHome('studio'); if (G.data)
    draw(); }, true);
export function renderStudio(main) {
    if (main.querySelector(PAGE))
        return;
    main.innerHTML = `<header class="head"><button class="icon-btn menu-btn" data-act="menu" aria-label="Menu">${ICON.menu}</button><b>3D Studio</b></header>
    <div class="library studio"><div class="lib-inner"><div class="lib-views" role="tablist" aria-label="3D Studio">${TABS.map(([k, n]) => `<button role="tab" data-st-tab="${k}">${n}</button>`).join('')}</div>
    <div data-st-body role="tabpanel" aria-live="off"><p class="st-dim">Loading…</p></div></div></div>`;
    root = main.querySelector(PAGE);
    root.addEventListener('click', click);
    root.addEventListener('submit', submit);
    root.addEventListener('change', change);
    load(true);
}
let timer;
export function studioChanged() { if (!root?.isConnected)
    return; clearTimeout(timer); timer = setTimeout(() => load(false), 250); }
async function load(all) {
    try {
        G.data = await api('/api/studio');
        if (all || G.tab === 'create' || G.tab === 'pipes')
            G.assets = (await api('/api/studio/assets')).assets;
    }
    catch (e) {
        if (root?.isConnected && !G.data)
            box().innerHTML = `<p class="st-dim">Couldn’t load 3D Studio. ${esc(e?.message || '')}</p>`;
        return;
    }
    if (root?.isConnected)
        draw(all);
}
// A form you're filling in is never redrawn: live updates only refresh the lists around it.
function draw(all = true) {
    root.querySelectorAll('[data-st-tab]').forEach((b) => { const on = b.dataset.stTab === G.tab; b.setAttribute('aria-selected', String(on)); b.setAttribute('aria-pressed', String(on)); if (b.dataset.stTab === 'pipes') {
        const n = G.data.pipes.filter((p) => p.status === 'you').length;
        b.textContent = n ? `Pipelines · ${n}` : 'Pipelines';
    } });
    const el = box();
    if (all)
        el.innerHTML = { apps: appsShell, create: createShell, queue: queueShell, pipes: pipesShell, rules: rulesShell, setup: () => setupShell(G.data.vram) }[G.tab]();
    if (all && G.tab === 'setup')
        mountSetup(el.querySelector('[data-setup]'));
    const live = (k, html) => { const x = el.querySelector(`[data-live="${k}"]`); if (x) {
        const h = html();
        if (x.getAttribute('data-was') !== String(hash(h))) {
            x.innerHTML = h;
            x.setAttribute('data-was', String(hash(h)));
        }
    } };
    live('apps', appsHtml);
    live('points', pointsHtml);
    live('jobs', jobsHtml);
    live('recent', recentHtml);
    live('pipes', pipesHtml);
    live('notice', noticeHtml);
}
const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++)
    h = (h * 31 + s.charCodeAt(i)) | 0; return h; };
// ---------- PC and apps ----------
const appsShell = () => `<div data-live="apps"></div><div data-live="points"></div>`;
function appsHtml() {
    const d = G.data, pcs = d.pcs;
    const top = !pcs.length ? `<div class="st-empty">${CUBE}<h2>Link your PC to start</h2><p>Blender, Unreal and WanGP run on your own PC. Link it once with the Nimbus app for Windows, then choose which apps bots may use.</p><button class="btn primary" data-st="link">Link a PC</button></div>`
        : pcs.map((p) => `<section class="st-card st-pc"><div><h3>${esc(p.name)} ${p.online ? chip('Online', 'ok') : chip('Offline')}</h3>
      <p class="st-dim">${!p.online ? 'Open Nimbus on that PC.' : !p.updated ? 'This PC has an older Nimbus app. Update it to use 3D apps.' : p.apps.length ? `${p.apps.filter((a) => a.open || a.auto).length} of ${p.apps.length} allowed apps ready${p.convert ? ' · converts .blend and USD files' : ''}` : 'No apps allowed yet. Open Nimbus on that PC and go to 3D Studio → Settings.'}</p></div>
      ${p.gpu ? `<div class="st-gpu"><b>${esc(p.gpu.name)}</b><meter min="0" max="${p.gpu.total}" value="${p.gpu.total - p.gpu.free}" aria-label="Video memory used"></meter><small>${gb(p.gpu.free)} of ${gb(p.gpu.total)} free${p.gpuBusy ? ` · ${esc(p.gpuBusy)}` : ''}</small></div>` : ''}</section>`).join('');
    const card = (a) => {
        const pc = pcs.find((p) => p.online && p.apps.some((x) => x.id === a.id)), on = pc?.apps.find((x) => x.id === a.id);
        const state = !pc ? chip('Not allowed on a PC yet') : on.open ? chip(on.busy ? `${on.busy} is working in it` : 'Open', on.busy ? 'run' : 'ok') : on.auto ? chip('Starts when needed', 'ok') : chip('Closed', 'warn');
        return `<section class="st-card st-app"><span class="st-ico" style="background:${esc(a.color)}">${esc(a.icon)}</span><div><h3>${esc(a.name)} ${state}</h3><p class="st-dim">${esc(a.desc)}</p>
      <div class="st-row">${a.bots.map((b) => `<button class="st-bot" data-st="bot-off" data-app="${a.id}" data-bot="${b.id}" title="Switch off for ${esc(b.name)}">${esc(b.name)}${d.pcBots.includes(b.id) ? '' : ' (no PC access)'} ×</button>`).join('')}<button class="btn small" data-st="bot-add" data-app="${a.id}">Add a bot</button></div></div></section>`;
    }, cards = (craft) => d.apps.filter((a) => !!a.craft === craft).map(card).join('');
    return `${top}${pcs.length ? `<div class="st-grid">${cards(false)}</div>
    <h2 class="st-h">ArtCraft</h2><p class="st-dim">Free apps for pictures, video, sound, documents and more. Bots use them without a window, in one folder you choose on the PC.</p><div class="st-grid">${cards(true)}</div>
    <p class="st-dim">Scripts that reach files, other programs or the network, and anything that deletes, wait for your approval in the chat. The check reads the script; it is not a sandbox.</p>` : ''}`;
}
const pointsHtml = () => (G.data.checkpoints.length ? `<h2 class="st-h">Blender checkpoints</h2><p class="st-dim">A copy of the open scene, saved before a bot’s first change in each task.</p><div class="st-list">${G.data.checkpoints.map((c) => `<div class="st-line"><span><b>${esc(c.path.split(/[\\/]/).pop())}</b><small>${esc(c.bot ? 'Before ' + c.bot + '’s change' : 'Before going back')} · ${timeAgo(c.created_at)}</small></span><button class="btn small" data-st="restore" data-id="${c.id}">Go back to this</button></div>`).join('')}</div>` : '');
// ---------- Create ----------
const KINDS = [['image', 'Picture'], ['video', 'Video'], ['model', '3D model'], ['texture', 'New texture']];
const kind = () => G.pick.kind || 'image';
function noticeHtml() { const on = G.data.pcs.some((p) => p.online && p.apps.some((a) => a.id === 'wangp' && (a.open || a.auto))); return on ? '' : `<p class="st-note">WanGP isn’t open on a linked PC. Jobs you add wait in the queue until it is. <button class="st-link" data-st-tab="setup">Set it up</button></p>`; }
function createShell() {
    const k = kind(), slot = (name, label, want) => `<div class="field">${label}<div class="st-pick"><span data-picked="${name}">${picked(name)}</span><button type="button" class="btn small" data-st="pick" data-name="${name}" data-want="${want}">Choose</button><label class="btn small">Upload<input type="file" hidden data-st-up="${name}" accept="${want === 'model' ? '.glb,.gltf,.obj,.stl,.ply,.fbx' : 'image/*'}"></label></div></div>`;
    return `<div data-live="notice"></div><form class="st-card st-form" data-form="make"><div class="lib-views" role="group" aria-label="What to make">${KINDS.map(([v, n]) => `<button type="button" data-st="kind" data-kind="${v}" aria-pressed="${v === k}">${n}</button>`).join('')}</div>
    ${k === 'model' ? '<p class="st-dim">A 3D model is made from one picture of the whole object on a plain background. Make a picture first if you don’t have one.</p>' : ''}
    ${k === 'texture' ? slot('mesh', '3D model', 'model') : ''}${k !== 'image' ? slot('image', k === 'video' ? 'First frame (optional)' : 'Picture of the object', 'image') : ''}
    ${['image', 'video'].includes(k) ? `<label class="field">${k === 'image' ? 'What should it show?' : 'What happens?'}<textarea name="prompt" rows="4" maxlength="4000" required placeholder="${k === 'image' ? 'A weathered oak barrel with iron bands, whole object, plain grey background' : 'The camera circles the barrel slowly'}">${esc(G.pick.prompt || '')}</textarea></label>` : ''}
    <div class="st-cols"><label class="field">File name<input name="name" maxlength="80" placeholder="Optional"></label><label class="field">Recipe<select name="template"><option value="">WanGP’s default</option></select></label><label class="field">Seed<input name="seed" type="number" step="1" placeholder="Random"></label><label class="field">Start after<input name="at" type="datetime-local"></label></div>
    <div><button class="btn primary">Add to queue</button> <button type="button" class="btn" data-st="recipes">Load recipes</button></div></form>
    <h2 class="st-h">Queue</h2><div data-live="jobs"></div><h2 class="st-h">Latest results</h2><div data-live="recent"></div>`;
}
const picked = (name) => { const a = G.pick[name]; return a ? `${assetPic(a)}<b>${esc(a.file.name)}</b>` : '<span class="st-dim">None chosen</span>'; };
const made = () => G.assets.filter((a) => a.source === 'WanGP').slice(0, 8), recentHtml = () => (made().length ? `<div class="st-assets">${made().map(assetCard).join('')}</div>` : '<p class="st-dim">What you make shows up here.</p>');
// ---------- Queue ----------
const queueShell = () => `<div class="st-bar"><p class="st-dim">One heavy job runs at a time, so apps don’t fight over the graphics card.</p><button class="btn small" data-st="clear">Clear finished</button></div><div data-live="jobs"></div>`;
// The WanGP job that is generating, which can be stopped and started over. Jobs in other apps can't (studio.ts startOver).
const redoable = (j) => j?.status === 'running' && j.app === 'wangp' && j.kind !== 'call';
function jobButtons(j, first) {
    const b = (act, name) => `<button class="btn small" data-st="${act}" data-id="${j.id}" aria-label="${name}: ${esc(j.title)}">${name}</button>`;
    if (j.status === 'queued')
        return (j.held ? b('continue', 'Continue') : b('hold', 'Hold')) + (j.id === first && !j.held && !G.data.jobs.some((x) => x.status === 'running') ? '' : b('next', 'Run next')) + b('cancel', 'Cancel');
    if (j.status === 'running')
        return (redoable(j) ? b('hold', 'Hold') : '') + b('cancel', 'Cancel');
    return j.pipe_id ? '' : b('again', 'Run again');
}
// What to do about the job that is generating now. Returns 'wait', 'now' or '' (closed).
function askNext(j, on) {
    return new Promise((done) => {
        const el = modal(`<div class="modal-head"><h2>Run “${esc(j.title)}” next?</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div>
      <p>“${esc(on.title)}” is generating${on.pct != null ? ` and is ${on.pct}% done` : ''}. WanGP can’t pause it from here. If you stop it, it starts over from the beginning afterwards.</p>
      <div class="st-row"><button class="btn primary" data-pick="wait">Let it finish first</button><button class="btn" data-pick="now">Stop it and start this now</button></div>`);
        el.addEventListener('click', (e) => { const p = closestHtml(e.target, '[data-pick]'); if (p) {
            closeModal();
            done(p.dataset.pick);
        } });
    });
}
function jobsHtml() {
    const list = G.tab === 'create' ? G.data.jobs.filter((j) => ['queued', 'running'].includes(j.status)) : G.data.jobs;
    if (!list.length)
        return `<p class="st-dim">${G.tab === 'create' ? 'Nothing waiting.' : 'No jobs yet. Add one under Create, or ask a bot to queue a render.'}</p>`;
    const first = G.data.jobs.find((j) => j.status === 'queued' && !j.held)?.id;
    return `<div class="st-list">${list.map((j) => {
        const [n, tone] = j.held && j.status === 'queued' ? ['On hold', 'warn'] : JOB[j.status], later = j.status === 'queued' && j.start_after && j.start_after * 1000 > Date.now();
        return `<div class="st-line"><span><b>${esc(j.title)}</b><small>${esc(G.data.apps.find((a) => a.id === j.app)?.name || j.app)}${j.bot ? ' · ' + esc(j.bot) : ''}${later ? ` · starts ${esc(new Date(j.start_after * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))}` : j.note && j.note !== 'On hold' ? ' · ' + esc(j.note) : ''}</small>${j.pct != null && j.status === 'running' ? `<progress max="100" value="${j.pct}">${j.pct}%</progress>` : ''}</span>
      ${j.assets.map((a) => `<button class="btn small" data-st="open" data-id="${a.id}">Open</button>`).slice(0, 3).join('')}${chip(n, tone)}${jobButtons(j, first)}</div>`;
    }).join('')}</div>`;
}
// ---------- Pipelines ----------
const pipesShell = () => `<div class="st-bar"><p class="st-dim">Take an object through steps you choose, in any order. Each step can use its own app and bot, and stop for your OK.</p><button class="btn primary" data-st="pipe-new">New pipeline</button></div><div data-live="pipes"></div>`;
function pipesHtml() {
    if (!G.data.pipes.length)
        return '<p class="st-dim">No pipelines yet.</p>';
    return G.data.pipes.map((p) => {
        const s = p.steps[p.at], [n, tone] = PIPE[p.status], ended = p.status === 'done', has = s.file || s.said || s.skipped, last = p.at === p.steps.length - 1;
        const btn = (what, label, extra = '', main = false) => `<button class="btn small${main ? ' primary' : ''}" data-st="pipe" data-do="${what}" data-id="${p.id}" ${extra}>${label}</button>`;
        const go = p.status === 'working' ? btn('stop', 'Stop') : (!ended && has ? btn('ok', last ? 'Approve' : 'Approve and continue', '', true) : '') + btn('again', p.status === 'you' || ended ? 'Ask for a change' : 'Try again', 'data-ask="1"', !ended && !has) + (ended || (last && has) ? '' : btn('skip', 'Skip this step'));
        const out = [['Started from', p.startImage], ['Started from', p.startModel], ...p.steps.map((x) => [x.name, x.file])].filter(([, a]) => a);
        return `<section class="st-card st-pipe"><div class="st-bar"><h3>${esc(p.title)} ${chip(n, tone)}</h3>${s.thread ? `<button class="st-link" data-st="chat" data-key="${esc(s.thread)}">${esc(s.botName)}’s chat</button>` : ''}</div><ol class="st-steps">${p.steps.map((x, i) => `<li class="${x.skipped ? 'skipped' : i < p.at || ended ? 'past' : i === p.at ? 'now' : ''}"${i === p.at && !ended ? ' aria-current="step"' : ''}>${esc(x.name)}${x.skipped ? '<span class="sr-only"> (skipped)</span>' : ''}</li>`).join('')}</ol>
      <p>${esc(p.note)}</p><div class="st-assets small">${out.map(([l, a]) => `<button class="st-asset" data-st="open" data-id="${a.id}"><span class="st-pic">${assetPic(a)}</span><small>${esc(l)}</small></button>`).join('')}</div>
      <div class="st-row">${go}<button class="btn small" data-st="pipe-steps" data-id="${p.id}">${ended || last ? 'Add steps' : 'Change next steps'}</button>${p.status === 'working' ? '' : `<button class="btn small danger" data-st="pipe-del" data-id="${p.id}">Delete</button>`}</div></section>`;
    }).join('');
}
// The list of steps you can rename, reorder, remove and add to. Used for a new pipeline and for the steps still to come.
const OUTS = [['model', 'A 3D model'], ['picture', 'A picture for the next steps'], ['shot', 'A screenshot to show you'], ['none', 'Nothing, just says it’s done']];
const appName = (id) => G.data.apps.find((a) => a.id === id)?.name || '';
const makes = (s) => (s.type === 'app' ? appName(s.app) || 'Any bot' : 'WanGP');
function stepEditor(el, first = 0) {
    const kit = G.data.pipeKit.kinds;
    let list = [], open = -1;
    const botsFor = (app) => (APP.data.bots || []).filter((b) => !app || G.data.apps.find((a) => a.id === app)?.bots.some((x) => x.id === b.id));
    const tick = (i, k, label) => `<label class="st-check"><input type="checkbox" data-f="${k}" data-i="${i}"${list[i][k] ? ' checked' : ''}> ${label}</label>`;
    const row = (s, i) => {
        const bots = s.type === 'app' ? botsFor(s.app) : [], n = first + i + 1, name = esc(s.name || 'Step');
        return `<li class="st-step"><div class="st-step-head"><button type="button" class="st-step-name" data-e="open" data-i="${i}" aria-expanded="${open === i}"><span>${n}</span><b>${name}</b><small>${esc(makes(s))}${s.ask ? ' · asks you' : ''}</small></button>
      <button type="button" class="icon-btn" data-e="up" data-i="${i}" aria-label="Move ${name} up"${i ? '' : ' disabled'}>↑</button><button type="button" class="icon-btn" data-e="down" data-i="${i}" aria-label="Move ${name} down"${i < list.length - 1 ? '' : ' disabled'}>↓</button><button type="button" class="icon-btn" data-e="del" data-i="${i}" aria-label="Remove ${name}">${ICON.close}</button></div>
      ${open !== i ? '' : `<div class="st-step-body"><label class="field">Name<input data-f="name" data-i="${i}" maxlength="40" value="${esc(s.name)}"></label>
      <label class="field">${s.type === 'app' ? 'What should the bot do?' : 'Extra instructions'}<textarea data-f="prompt" data-i="${i}" rows="4" maxlength="4000" placeholder="${s.type === 'app' ? 'Say what to do in this step' : 'Optional'}">${esc(s.prompt)}</textarea></label>
      ${s.type === 'app' ? `<div class="st-cols"><label class="field">Bot<select data-f="bot" data-i="${i}"><option value="">${s.app ? 'Choose for me' : 'Choose a bot'}</option>${bots.map((b) => `<option value="${b.id}"${Number(s.bot) === b.id ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select>${s.app && !bots.length ? `<span class="hint">No bot has ${esc(appName(s.app))} yet. Add one under PC and apps.</span>` : ''}</label><label class="field">It hands in<select data-f="out" data-i="${i}">${OUTS.map(([k, l]) => `<option value="${k}"${s.out === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>` : ''}
      <div class="st-flags">${tick(i, 'ask', 'Stop for my OK after this step')}${s.type === 'app' && s.out === 'model' ? tick(i, 'check', 'Check it against the project rules') : ''}</div></div>`}</li>`;
    };
    const draw = (focus = '') => {
        el.innerHTML = `${list.length ? `<ol class="st-stepper">${list.map(row).join('')}</ol>` : '<p class="st-dim">No steps yet.</p>'}<label class="field">Add a step<select data-e-add><option value="">Choose what it does…</option>${kit.map((k, i) => `<option value="${i}">${esc(k.type === 'app' ? (k.app ? `Work in ${appName(k.app)}` : 'Bot task, no app') : `${k.name} (WanGP)`)}</option>`).join('')}</select></label>`;
        if (focus)
            el.querySelector(focus)?.focus();
    };
    el.addEventListener('click', (e) => {
        const b = closestHtml(e.target, '[data-e]');
        if (!b)
            return;
        const i = Number(b.dataset.i), what = b.dataset.e;
        if (what === 'open') {
            open = open === i ? -1 : i;
            return draw(`[data-e="open"][data-i="${i}"]`);
        }
        if (what === 'del') {
            list.splice(i, 1);
            open = -1;
            return draw(list.length ? `[data-e="open"][data-i="${Math.min(i, list.length - 1)}"]` : '[data-e-add]');
        }
        const to = what === 'up' ? i - 1 : i + 1;
        [list[i], list[to]] = [list[to], list[i]];
        if (open === i)
            open = to;
        else if (open === to)
            open = i;
        draw(`[data-e="${to === 0 ? 'down' : to === list.length - 1 ? 'up' : what}"][data-i="${to}"]`);
    });
    const set = (t) => { const s = list[Number(t.dataset.i)]; s[t.dataset.f] = t.type === 'checkbox' ? t.checked : t.dataset.f === 'bot' ? Number(t.value) || null : t.value; };
    el.addEventListener('input', (e) => { const t = e.target; if (t.dataset.f)
        set(t); if (t.dataset.f === 'name')
        t.closest('.st-step').querySelector('.st-step-name b').textContent = t.value || 'Step'; });
    el.addEventListener('change', (e) => {
        const t = e.target;
        if (t.hasAttribute('data-e-add') && t.value) {
            list.push({ ...kit[Number(t.value)] });
            open = list.length - 1;
            return draw(`[data-f="name"][data-i="${open}"]`);
        }
        if (t.dataset.f) {
            set(t);
            if (['out', 'ask'].includes(t.dataset.f))
                draw(`[data-f="${t.dataset.f}"][data-i="${t.dataset.i}"]`);
        }
    });
    return { get: () => list, set: (v) => { list = v.map((s) => ({ ...s })); open = -1; draw(); } };
}
function newPipe() {
    const kit = G.data.pipeKit, of = (k) => G.assets.filter((a) => a.kind === k).map((a) => `<option value="${a.id}">${esc(a.file.name)}</option>`).join('');
    const el = modal(`<div class="modal-head"><h2>New pipeline</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div><form class="st-form"><label class="field">Name<input name="title" maxlength="60" required placeholder="Oak barrel"></label><label class="field">What is the object?<textarea name="idea" rows="3" maxlength="2000" required placeholder="A weathered oak barrel with iron bands, about 1 m tall, for a medieval tavern"></textarea></label>
    <div class="st-cols"><label class="field">Start from a picture<select name="image"><option value="">No picture</option>${of('image')}</select></label><label class="field">Start from a model<select name="model"><option value="">No model</option>${of('model')}</select></label><label class="field">Project rules<select name="profile">${G.data.profiles.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label></div>
    <div class="st-pick"><label class="field st-grow">Steps<select data-preset>${kit.presets.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label><button type="button" class="btn small danger" data-preset-del hidden>Delete saved steps</button></div><p class="st-dim" data-hint role="status"></p><div data-steps></div>
    <label class="field">Save these steps for next time<input name="saveAs" maxlength="60" placeholder="Optional name, such as Props for my tavern"></label><div class="row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Start</button></div></form>`);
    const f = el.querySelector('form'), ed = stepEditor(el.querySelector('[data-steps]')), preset = el.querySelector('[data-preset]'), del = el.querySelector('[data-preset-del]'), hint = el.querySelector('[data-hint]');
    const chosen = () => kit.presets.find((p) => String(p.id) === preset.value);
    // Starting from a file: the first steps that would make that file aren't needed.
    const trim = () => { const list = ed.get(), was = list.length; let i = 0; while (i < list.length && ((list[i].type === 'image' && (f.image.value || f.model.value)) || (list[i].type === 'model' && f.model.value)))
        i++; if (i)
        ed.set(list.slice(i)); hint.textContent = was && i ? `Left out ${i === 1 ? 'the first step' : `the first ${i} steps`}, because you’re starting from a file.` : ''; };
    const load = () => { ed.set(chosen().steps); del.hidden = !chosen().mine; trim(); };
    preset.onchange = load;
    f.image.onchange = f.model.onchange = trim;
    load();
    del.onclick = async () => { const p = chosen(); if (!confirm(`Delete the saved steps “${p.name}”? Pipelines that use them keep theirs.`))
        return; try {
        await api('/api/studio/recipes/' + p.id, { method: 'DELETE' });
        kit.presets.splice(kit.presets.indexOf(p), 1);
        preset.selectedOptions[0].remove();
        load();
    }
    catch (x) {
        say(x);
    } };
    f.onsubmit = async (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(f)); try {
        await api('/api/studio/pipes', { method: 'POST', body: { ...v, steps: ed.get() } });
        closeModal();
    }
    catch (x) {
        say(x);
    } };
}
function editSteps(p) {
    const done = p.steps.slice(0, p.at + 1), el = modal(`<div class="modal-head"><h2>Next steps</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div><p class="st-dim">After ${esc(done.map((s) => s.name).join(', '))}. Steps that already ran stay as they are.</p><form class="st-form"><div data-steps></div><div class="row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`);
    const ed = stepEditor(el.querySelector('[data-steps]'), done.length);
    ed.set(p.steps.slice(p.at + 1));
    el.querySelector('form').onsubmit = async (e) => { e.preventDefault(); try {
        await api('/api/studio/pipes/' + p.id, { method: 'POST', body: { do: 'steps', at: p.at, steps: ed.get() } });
        closeModal();
    }
    catch (x) {
        say(x);
    } };
}
function askNote(title, p, send) {
    const ran = p.steps.slice(0, p.at + 1);
    const el = modal(`<div class="modal-head"><h2>${title}</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div><form class="st-form"><label class="field">What should change?<textarea name="note" rows="3" maxlength="2000" placeholder="Optional"></textarea></label>${ran.length > 1 ? `<label class="field">Go back to<select name="step">${ran.map((s, i) => `<option value="${i}"${i === p.at ? ' selected' : ''}>${i + 1}. ${esc(s.name)}</option>`).join('')}</select><span class="hint">The steps after it run again.</span></label>` : ''}<div class="row"><button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Start</button></div></form>`);
    const f = el.querySelector('form');
    f.onsubmit = async (e) => { e.preventDefault(); try {
        await send(f.note.value, f.step?.value || '');
        closeModal();
    }
    catch (x) {
        say(x);
    } };
}
// ---------- Project rules ----------
const NUMS = [['maxTriangles', 'Most triangles'], ['maxMaterials', 'Most materials'], ['maxTexture', 'Largest texture (px)'], ['maxBones', 'Most bones'], ['maxMB', 'Largest file (MB)'], ['minSize', 'Smallest size (m)'], ['maxSize', 'Largest size (m)']];
const FLAGS = [['needUv', 'Every mesh needs UVs'], ['powerOfTwo', 'Textures are powers of two'], ['pivotAtBase', 'Pivot at the base'], ['needLods', 'LOD meshes'], ['needCollision', 'A collision mesh']];
const rulesShell = () => `<div class="st-bar"><p class="st-dim">Models are checked against these, and bots work to them.</p><button class="btn primary" data-st="rule" data-id="">New profile</button></div><div class="st-list">${G.data.profiles.map((p) => `<div class="st-line"><span><b>${esc(p.name)}</b><small>${esc(p.rules.engine)} · ${p.rules.units}, ${p.rules.up} up · ${p.rules.maxTriangles.toLocaleString()} triangles</small></span>${p.isDefault ? chip('Default') : ''}<button class="btn small" data-st="rule" data-id="${p.id}">Edit</button></div>`).join('')}</div>`;
function editRule(p) {
    const r = (p || G.data.profiles[0]).rules, pick = (k, all) => `<select name="${k}">${all.map((v) => `<option${r[k] === v ? ' selected' : ''}>${v}</option>`).join('')}</select>`;
    const el = modal(`<div class="modal-head"><h2>${p ? 'Edit profile' : 'New profile'}</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div><form class="st-form"><label class="field">Name<input name="name" required maxlength="80" value="${esc(p?.name || '')}"></label>
    <div class="st-cols"><label class="field">Made for${pick('engine', ['unreal', 'unity', 'godot', 'blender', 'web', 'other'])}</label><label class="field">Units${pick('units', ['cm', 'm'])}</label><label class="field">Up axis${pick('up', ['Z', 'Y'])}</label>${NUMS.map(([k, n]) => `<label class="field">${n}<input name="${k}" type="number" min="0" step="any" value="${r[k]}"></label>`).join('')}</div>
    <label class="field">Name pattern<input name="namePattern" value="${esc(r.namePattern)}" placeholder="Leave empty for any name"><span class="hint">A regular expression, such as ^SM_[A-Za-z0-9_]+$</span></label><div class="st-flags">${FLAGS.map(([k, n]) => `<label class="st-check"><input type="checkbox" name="${k}"${r[k] ? ' checked' : ''}> ${n}</label>`).join('')}</div>
    <label class="field">Notes for bots<textarea name="notes" rows="2" maxlength="4000">${esc(p?.notes || '')}</textarea></label><label class="st-check"><input type="checkbox" name="isDefault"${p?.isDefault ? ' checked disabled' : ''}> Use this by default</label>
    <div class="row">${p && G.data.profiles.length > 1 ? '<button type="button" class="btn danger" data-del>Delete</button>' : ''}<button type="button" class="btn" data-close>Cancel</button><button class="btn primary">Save</button></div></form>`);
    const f = el.querySelector('form'), done = () => { closeModal(); load(true); };
    f.onsubmit = async (e) => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(f)), rules = { ...r };
        for (const [k] of NUMS)
            rules[k] = Number(v[k]);
        for (const [k] of FLAGS)
            rules[k] = f[k].checked;
        for (const k of ['engine', 'units', 'up', 'namePattern'])
            rules[k] = v[k];
        try {
            await api('/api/studio/profiles' + (p ? '/' + p.id : ''), { method: 'POST', body: { name: v.name, notes: v.notes, isDefault: f.isDefault.checked, rules } });
            done();
        }
        catch (x) {
            say(x);
        }
    };
    const del = el.querySelector('[data-del]');
    if (del)
        del.onclick = async () => { if (await askConfirm(`Delete “${p.name}”?`))
            try {
                await api('/api/studio/profiles/' + p.id, { method: 'DELETE' });
                done();
            }
            catch (x) {
                say(x);
            } };
}
// ---------- actions ----------
async function choose(name, want) {
    const list = (await api('/api/studio/assets?kind=' + want)).assets;
    const el = modal(`<div class="modal-head"><h2>${want === 'image' ? 'Choose a picture' : 'Choose a 3D model'}</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div>${list.length ? `<div class="st-assets">${list.map(assetCard).join('')}</div>` : '<p class="st-dim">You have none yet. Upload one or make one first.</p>'}`, { wide: true });
    el.addEventListener('click', (e) => { const b = closestHtml(e.target, '.st-asset'); if (!b)
        return; G.pick[name] = list.find((a) => a.id === Number(b.dataset.id)); closeModal(); showPicked(name); });
}
const showPicked = (name) => { const x = root?.querySelector(`[data-picked="${name}"]`); if (x)
    x.innerHTML = picked(name); };
async function addBot(app) {
    const a = G.data.apps.find((x) => x.id === app), left = (APP.data.bots || []).filter((b) => !a.bots.some((x) => x.id === b.id));
    const el = modal(`<div class="modal-head"><h2>Use ${esc(a.name)} with…</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div><p class="st-dim">This also lets the bot ask to use your PC. The PC still asks you the first time. Only bots that run on Claude can use apps.</p><div class="st-list">${left.map((b) => `<button class="st-line" data-bot="${b.id}"><span><b>${esc(b.name)}</b><small>${esc(b.role || '')}</small></span></button>`).join('') || '<p class="st-dim">Every bot has it.</p>'}</div>`);
    el.addEventListener('click', async (e) => { const b = closestHtml(e.target, '[data-bot]'); if (b)
        try {
            await api('/api/studio/bots', { method: 'POST', body: { app, bot: Number(b.dataset.bot), on: true } });
            closeModal();
        }
        catch (x) {
            say(x);
        } });
}
async function click(e) {
    const t = closestHtml(e.target, '[data-st-tab]');
    if (t) {
        G.tab = t.dataset.stTab;
        draw();
        load(true);
        return;
    }
    const b = closestHtml(e.target, '[data-st]');
    if (!b)
        return;
    const { id, app, name } = b.dataset, post = (url, body = {}) => api(url, { method: 'POST', body });
    try {
        switch (b.dataset.st) {
            case 'link':
                openSettings('pc');
                break;
            case 'bot-add':
                await addBot(app);
                break;
            case 'bot-off':
                if (await askConfirm(`Switch ${G.data.apps.find((a) => a.id === app).name} off for ${bot(Number(b.dataset.bot))?.name || 'this bot'}?`, { ok: 'Switch off' }))
                    await post('/api/studio/bots', { app, bot: Number(b.dataset.bot), on: false });
                break;
            case 'restore':
                if (await askConfirm('Open this checkpoint in Blender? The scene that is open now is saved as a checkpoint first.', { ok: 'Go back', danger: false })) {
                    await post(`/api/studio/checkpoints/${id}/restore`);
                    toast('Opened in Blender. Use Save As to keep it under your own name.', { type: 'ok' });
                }
                break;
            case 'kind': {
                const f = root.querySelector('[data-form="make"]');
                G.pick.prompt = f?.prompt?.value ?? G.pick.prompt;
                G.pick.kind = b.dataset.kind;
                draw();
                break;
            }
            case 'pick':
                await choose(name, b.dataset.want);
                break;
            case 'recipes': {
                const { templates } = await api('/api/studio/templates/' + kind()), s = root.querySelector('[name="template"]');
                s.innerHTML = '<option value="">WanGP’s default</option>' + templates.map((x) => `<option value="${esc(x.name)}">${esc(x.name)}</option>`).join('');
                toast(`${templates.length} recipes loaded`, { type: 'ok' });
                break;
            }
            case 'cancel':
                await post(`/api/studio/jobs/${id}/cancel`);
                break;
            case 'continue':
                await post(`/api/studio/jobs/${id}/continue`);
                break;
            case 'hold': {
                const j = G.data.jobs.find((x) => x.id === Number(id));
                if (j?.status !== 'running') {
                    await post(`/api/studio/jobs/${id}/hold`);
                    break;
                }
                if (await askConfirm(`Stop “${j.title}” and hold it? WanGP can’t pause it from here, so it starts over from the beginning when you continue it.`, { ok: 'Stop and hold' }))
                    await post(`/api/studio/jobs/${id}/hold`, { restart: true });
                break;
            }
            case 'next': {
                const j = G.data.jobs.find((x) => x.id === Number(id)), on = G.data.jobs.find(redoable), how = on ? await askNext(j, on) : 'wait';
                await post(`/api/studio/jobs/${id}/next`, { now: how === 'now' });
                toast(how === 'now' ? 'Starting it now' : 'It’s next in line', { type: 'ok' });
                break;
            }
            case 'again':
                await post(`/api/studio/jobs/${id}/again`);
                break;
            case 'clear':
                await api('/api/studio/jobs', { method: 'DELETE' });
                break;
            case 'open': {
                const a = [...G.assets, ...G.data.jobs.flatMap((j) => j.assets), ...G.data.pipes.flatMap((p) => [p.startImage, p.startModel, ...p.steps.map((s) => s.file)])].find((x) => x?.id === Number(id));
                if (a)
                    openAsset(a);
                break;
            }
            case 'chat':
                openThread(b.dataset.key);
                break;
            case 'rule':
                editRule(G.data.profiles.find((p) => p.id === Number(id)));
                break;
            case 'pipe-new':
                newPipe();
                break;
            case 'pipe-steps':
                editSteps(G.data.pipes.find((p) => p.id === Number(id)));
                break;
            case 'pipe-del':
                if (await askConfirm('Delete this pipeline? Its files stay in Assets.'))
                    await api('/api/studio/pipes/' + id, { method: 'DELETE' });
                break;
            case 'pipe': {
                const p = G.data.pipes.find((x) => x.id === Number(id)), send = async (note = '', step = '') => { await post('/api/studio/pipes/' + id, { do: b.dataset.do, note, step }); };
                if (b.dataset.ask)
                    askNote(b.textContent, p, send);
                else
                    await send();
                break;
            }
        }
    }
    catch (x) {
        say(x);
    }
}
async function submit(e) {
    const f = e.target, k = f.dataset.form;
    if (!k)
        return;
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f));
    try {
        if (k === 'settings') {
            await api('/api/studio/settings', { method: 'POST', body: v });
            toast('Saved');
        }
        if (k === 'make') {
            await api('/api/studio/jobs', { method: 'POST', body: { ...v, at: v.at ? new Date(v.at).toISOString() : null, kind: kind(), image: kind() === 'image' ? null : G.pick.image?.id, mesh: kind() === 'texture' ? G.pick.mesh?.id : null } });
            toast('Added to the queue', { type: 'ok' });
        }
    }
    catch (x) {
        say(x);
    }
}
async function change(e) {
    const t = e.target;
    if (t.matches('[data-st-up]') && t.files[0]) {
        const file = t.files[0];
        t.value = '';
        toast(`Uploading ${file.name}…`);
        try {
            G.pick[t.dataset.stUp] = await uploadAsset(file);
            showPicked(t.dataset.stUp);
            toast('Added to Assets', { type: 'ok' });
        }
        catch (x) {
            say(x);
        }
    }
}
