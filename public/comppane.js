// Generated from src/public/comppane.ts by npm run build. Edit the TypeScript source.
// A bot's computer beside the chat. A still of its screen shows at once, and the live view fades in over it when it has
// connected. The view is always drawn for a normal-sized screen and scaled to the panel: the desktop fits itself to
// whoever is looking, and a narrow panel must not make the bot work on a tiny one.
import { sound } from './sounds.js';
const W = 1280, H = 800, KEEP = 2 * 60_000, AWAY = 5 * 60_000;
const BOX = 'allow-scripts allow-forms allow-pointer-lock allow-modals allow-downloads';
const svg = (d) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const BIG = svg('<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>'), SMALL = svg('<path d="M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7"/>'), OUT = svg('<path d="M14 4h6v6M20 4 10 14M18 14v6H4V6h6"/>');
let X, pane = null;
let shown = 0; // the bot the panel is showing, 0 when closed
let seq = 0, keepTimer = 0, awayTimer = 0, liveTimer = 0, stillTimer = 0;
let view = null;
const shots = new Map();
// You have the mouse and the bot waits. The key is this page's; another device taking over makes it worthless.
let mine = null, beatTimer = 0, taking = false;
const $ = (s) => pane.querySelector(s);
// Bots whose panel you closed: it stays closed until you open it again yourself.
const closed = () => { try {
    const v = JSON.parse(localStorage.compClosed || '[]');
    return Array.isArray(v) ? v : [];
}
catch {
    return [];
} };
const setClosed = (id, on) => { const v = closed().filter((x) => x !== id); if (on)
    v.push(id); localStorage.compClosed = JSON.stringify(v.slice(-200)); };
export function initComputerPane(ctx) {
    X = ctx;
    addEventListener('message', (e) => { if (view?.frame && e.source === view.frame.contentWindow && e.data?.nimbusScreen === 'live')
        goLive(); });
    document.addEventListener('visibilitychange', () => {
        clearTimeout(awayTimer);
        if (document.hidden)
            awayTimer = setTimeout(() => { if (!mine)
                drop(); }, AWAY); // a forgotten tab shouldn't keep the computer awake
        else if (shown && !view)
            connect(shown);
    });
}
export const computerShown = () => shown;
function build() {
    if (pane)
        return;
    pane = document.createElement('aside');
    pane.className = 'comppane';
    pane.id = 'comppane';
    pane.inert = true;
    pane.setAttribute('aria-label', 'Bot’s computer');
    pane.innerHTML = `<header class="cp2-head"><span class="cp2-who"></span><span class="cp2-st" role="status"></span><span class="grow"></span>
      <a class="icon-btn" data-cp="tab" target="_blank" rel="noopener" title="Open in new tab" aria-label="Open in new tab" hidden>${OUT}</a>
      <button class="icon-btn cp2-size" data-cp="full" aria-pressed="false" title="Full size" aria-label="Full size">${BIG}</button>
      <button class="icon-btn" data-cp="close" title="Close" aria-label="Close">${X.ICON.close}</button></header>
    <div class="cp2-stage"><img class="cp2-still" alt="" hidden><div class="cp2-live"></div><button class="cp2-shield" data-cp="shield" tabindex="-1" aria-hidden="true" hidden></button><div class="cp2-pill" role="status" hidden></div></div>
    <div class="cp2-bar"></div><div class="cp2-now"></div>
    <div class="cp2-more"></div>`;
    document.querySelector('.app').append(pane);
    pane.addEventListener('click', (e) => {
        const t = e.target.closest('[data-cp]');
        if (!t)
            return;
        const b = X.bot(shown);
        if (t.dataset.cp === 'close')
            closeComputer(true);
        else if (t.dataset.cp === 'full')
            setFull(!pane.classList.contains('full'));
        else if (t.dataset.cp === 'retry')
            connect(shown);
        else if (t.dataset.cp === 'take' && b)
            takeControl(b);
        else if (t.dataset.cp === 'back')
            handBack($('.cp2-note')?.value || '');
        else if (t.dataset.cp === 'shield') {
            const k = pane.querySelector('[data-cp=take]');
            k?.classList.remove('nudge');
            void k?.offsetWidth;
            k?.classList.add('nudge');
        }
        else if (t.dataset.cp === 'files' && b)
            X.files(b);
    });
    pane.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target.matches('.cp2-note')) {
            e.preventDefault();
            return void handBack(e.target.value);
        }
        if (e.key === 'Escape') {
            e.stopPropagation();
            if (pane.classList.contains('full'))
                setFull(false);
            else
                closeComputer(true);
        }
    });
    new ResizeObserver(fit).observe($('.cp2-stage'));
}
function setFull(on) {
    pane.classList.toggle('full', on);
    const b = $('.cp2-size');
    b.setAttribute('aria-pressed', String(on));
    b.innerHTML = on ? SMALL : BIG;
    b.title = on ? 'Back to the side' : 'Full size';
    b.setAttribute('aria-label', b.title);
    fit();
}
function fit() {
    const s = $('.cp2-stage'), f = view?.frame;
    if (!f || !s.clientWidth)
        return;
    // Full size and wide enough: the real thing, pixel for pixel. Otherwise a normal screen, scaled.
    const real = pane.classList.contains('full') && s.clientWidth >= W, w = real ? s.clientWidth : W, h = real ? s.clientHeight : H;
    const k = Math.min(s.clientWidth / w, s.clientHeight / h);
    Object.assign(f.style, { width: w + 'px', height: h + 'px', transform: `translate(${(s.clientWidth - w * k) / 2}px, ${(s.clientHeight - h * k) / 2}px) scale(${k})` });
}
function pill(text, retry = false) {
    const p = $('.cp2-pill');
    p.hidden = !text;
    p.classList.toggle('bad', retry);
    p.textContent = text;
    if (retry) {
        const b = document.createElement('button');
        b.className = 'btn small';
        b.dataset.cp = 'retry';
        b.textContent = 'Try again';
        p.append(b);
    }
}
function status() {
    const b = X.bot(shown);
    if (!b)
        return;
    const el = $('.cp2-st'), at = shots.get(shown), working = b.status.state === 'working', live = view?.bot === shown && view.live;
    bar(b, working);
    now();
    const text = live ? (working ? 'Live · working' : 'Live') : at && !at.live ? `Asleep · seen ${X.timeAgo(Math.round(at.at / 1000)).replace(/\d\w+/, '$& ago')}` : '';
    if (el.textContent !== text)
        el.textContent = text;
    el.classList.toggle('on', !!live);
}
// ---------- who has the mouse ----------
function bar(b, working) {
    const has = mine?.bot === b.id, el = $('.cp2-bar'), other = !has && !!b.controlled, k = has ? `you:${!mine.working || mine.paused}` : other ? 'other' : taking ? 'taking' : `free:${b.status.state}`, asked = b.status.state === 'waiting';
    $('.cp2-stage').classList.toggle('mine', has);
    $('.cp2-shield').hidden = has || !working;
    if (el.dataset.k === k && el.dataset.bot === String(b.id))
        return; // don't redraw while you type a note
    const note = pane.querySelector('.cp2-note')?.value || '';
    el.dataset.k = k;
    el.dataset.bot = String(b.id);
    const name = X.esc(b.name);
    el.innerHTML = has ? `<div class="cp2-said" role="status"><b>You have control</b><span>${!mine.working ? `${name} won’t start until you hand it back.` : mine.paused ? `${name} is paused.` : `${name} is finishing its current step…`}</span></div>
      <div class="cp2-give"><input class="cp2-note" maxlength="300" placeholder="Tell ${name} what you did (optional)" aria-label="Note for ${name}" value="${X.esc(note)}"><button class="btn primary" data-cp="back">Hand back</button></div>`
        : `<div class="cp2-said"><span>${other ? 'You took control in another window.' : asked ? `${name} is waiting for you.` : working ? `${name} is using this computer.` : 'You can use the screen yourself.'}</span></div><button class="btn ${working || asked ? 'primary' : ''}" data-cp="take" ${taking ? 'disabled' : ''}>${other ? 'Take control here' : 'Take control'}</button>`;
}
export async function takeControl(b) {
    if (taking || mine?.bot === b.id)
        return;
    taking = true;
    status();
    try {
        const v = await X.api(`/api/bots/${b.id}/computer/control`, { method: 'POST', body: { action: 'take' } });
        if (mine)
            letGo(mine);
        mine = { bot: b.id, ...v };
        sound('pc-use');
        beatSoon();
    }
    catch (e) {
        X.toast(e.message);
    }
    finally {
        taking = false;
    }
    if (shown !== b.id && mine?.bot === b.id)
        return handBack(); // the panel was closed meanwhile
    status();
    view?.frame?.focus();
}
// Quickly until the bot has stopped, then now and then, so Nimbus knows you're still here.
function beatSoon() {
    clearTimeout(beatTimer);
    const m = mine;
    if (!m)
        return;
    beatTimer = setTimeout(async () => {
        try {
            const r = await fetch(`/api/bots/${m.bot}/computer/control`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'beat', key: m.key }) });
            if (mine !== m)
                return;
            if (r.status === 409) {
                mine = null;
                X.toast(`${X.bot(m.bot)?.name || 'The bot'} has its computer back.`);
                return status();
            }
            if (r.ok)
                Object.assign(m, await r.json());
        }
        catch { /* offline for a moment */ }
        status();
        beatSoon();
    }, m.working && !m.paused ? 1200 : 20_000);
}
const letGo = (m, note = '') => X.api(`/api/bots/${m.bot}/computer/control`, { method: 'POST', body: { action: 'release', key: m.key, note } });
async function handBack(note = '') {
    const m = mine;
    if (!m)
        return;
    mine = null;
    clearTimeout(beatTimer);
    const b = X.bot(m.bot);
    if (b)
        b.controlled = false;
    if (shown)
        status();
    try {
        await letGo(m, note);
        sound('pc-done');
    }
    catch (e) {
        mine = m;
        beatSoon();
        if (shown)
            status();
        X.toast(`Couldn’t hand it back: ${e.message}`);
    }
}
// What the bot is doing, from its task in this chat.
function now() {
    const el = $('.cp2-now'), b = X.current(), steps = b?.id === shown && b.status.state !== 'idle' ? X.steps() : [];
    const html = steps.map((s) => `<div class="cp2-step ${X.esc(s.state)}"><i aria-hidden="true"></i><span>${X.esc(s.label)}</span></div>`).join('');
    if (el.dataset.h !== html) {
        el.dataset.h = html;
        el.innerHTML = html && `<h4>Now</h4>${html}`;
    }
}
// ---------- the still ----------
async function still(id, last = false) {
    try {
        const r = await fetch(`/api/bots/${id}/computer/picture${last ? '?last' : ''}`);
        if (r.status !== 200)
            return null;
        const shot = { url: URL.createObjectURL(await r.blob()), at: Number(r.headers.get('x-picture-at')), live: r.headers.get('x-picture-live') === '1' };
        const old = shots.get(id);
        if (old && old.at > shot.at) {
            URL.revokeObjectURL(shot.url);
            return old;
        }
        shots.set(id, shot);
        if (old)
            setTimeout(() => URL.revokeObjectURL(old.url), 2000);
        if (shots.size > 8) {
            const k = [...shots.keys()].find((x) => x !== shown && x !== id);
            URL.revokeObjectURL(shots.get(k).url);
            shots.delete(k);
        }
        return shot;
    }
    catch {
        return null;
    }
}
function paint(id) {
    if (shown !== id || !pane)
        return;
    const img = $('.cp2-still'), s = shots.get(id);
    if (s) {
        if (img.src !== s.url)
            img.src = s.url;
        img.hidden = false;
    }
    else {
        img.hidden = true;
        img.removeAttribute('src');
    }
    status();
}
// ---------- the live view ----------
function drop() { pane?.classList.remove('ready'); clearTimeout(liveTimer); clearTimeout(keepTimer); clearInterval(stillTimer); view?.frame?.remove(); view = null; seq++; if (pane) {
    $('.cp2-live').classList.remove('on');
    if (shown) {
        $('[data-cp=tab]').hidden = true;
        status();
    }
} }
function goLive() {
    if (!view || view.live)
        return;
    view.live = true;
    clearTimeout(liveTimer);
    $('.cp2-live').classList.add('on');
    pill('');
    if (shown) {
        status();
        more(shown);
    }
}
async function connect(id) {
    const b = X.bot(id);
    if (!b)
        return;
    if (view?.bot === id && (view.live || view.frame || view.src === 'asking')) {
        if (!view.live && shown)
            pill('Connecting…');
        return;
    }
    drop();
    const my = ++seq;
    build();
    pane.classList.toggle('ready', !shown);
    if (!window.isSecureContext) { // the live view needs HTTPS; pictures don't
        stillTimer = setInterval(() => { if (!document.hidden && shown === id)
            still(id).then(() => paint(id)); }, 2500);
        const url = await X.httpsUrl(b);
        if (my !== seq || !shown)
            return;
        pill('Live view needs a secure connection.');
        const a = document.createElement('a');
        a.className = 'btn small';
        a.href = url;
        a.textContent = 'Open over HTTPS';
        $('.cp2-pill').append(a);
        return;
    }
    const v = view = { bot: id, frame: null, live: false, src: 'asking' };
    if (shown)
        pill(shots.get(id)?.live ? 'Connecting…' : 'Waking the computer…');
    const slow = setTimeout(() => { if (my === seq && shown)
        pill('Still starting. The first time takes up to a minute…'); }, 7000);
    try {
        const { src } = await X.api(`/api/bots/${id}/computer/screen`, { method: 'POST' });
        if (my !== seq)
            return;
        const f = document.createElement('iframe');
        // Sandboxed: the bot controls this page, so it can't touch Nimbus. The server insists on the same.
        f.setAttribute('sandbox', BOX);
        f.allow = 'clipboard-read *; clipboard-write *; fullscreen *; autoplay *';
        f.title = `${b.name}’s screen`;
        f.src = src;
        v.frame = f;
        v.src = src;
        $('.cp2-live').replaceChildren(f);
        fit();
        const tab = $('[data-cp=tab]');
        tab.href = src;
        tab.hidden = false;
        if (shown)
            pill('Connecting…');
        liveTimer = setTimeout(goLive, 9000); // a desktop that doesn't say when it's ready
    }
    catch (e) {
        if (my === seq) {
            view = null;
            if (shown === id)
                pill(e.message, true);
        }
    }
    finally {
        clearTimeout(slow);
    }
}
// ---------- below the screen ----------
async function more(id) {
    const el = $('.cp2-more'), b = X.bot(id);
    if (!b)
        return;
    const rs = X.routines(id).slice(0, 3).map((r) => `<div class="cp2-row">${X.ICON.clock}<span>${X.esc(r.prompt.split('\n')[0].slice(0, 80))}</span><small>${r.next ? X.esc(X.whenNext(r.next)) : 'Paused'}</small></div>`).join('');
    const draw = (files) => { if (shown === id)
        el.innerHTML = `<section><h4>Latest files<button class="linkish" data-cp="files">All files</button></h4>${files}</section>${rs ? `<section><h4>Routines</h4>${rs}</section>` : ''}`; };
    if (el.dataset.bot !== String(id)) {
        el.dataset.bot = String(id);
    }
    if (!(view?.bot === id && view.live))
        return draw('<div class="muted">Shown when the computer is awake.</div>');
    const own = new Set(['CLAUDE.md', 'MEMORY.md', 'ask-bot.mjs', 'step-in.mjs']);
    const got = await Promise.all(['Downloads', 'work'].map((dir) => X.api(`/api/bots/${id}/files?dir=${dir}`).then((r) => r.items.filter((f) => !f.dir && !own.has(f.name)).map((f) => ({ ...f, path: `${dir}/${f.name}` })), () => [])));
    const files = got.flat().sort((a, z) => z.mtime - a.mtime).slice(0, 4);
    draw(files.map((f) => `<a class="cp2-row" href="/api/bots/${id}/file?path=${encodeURIComponent(f.path)}" download>${X.ICON.file}<span>${X.esc(f.name)}</span><small>${X.esc(X.timeAgo(f.mtime))}</small></a>`).join('') || '<div class="muted">Files it downloads or makes show up here.</div>');
}
// ---------- what the app calls ----------
export function openComputer(b, byItself = false) {
    build();
    clearTimeout(keepTimer);
    if (!byItself)
        setClosed(b.id, false);
    if (shown === b.id)
        return;
    if (mine && mine.bot !== b.id)
        handBack();
    X.closeOthers();
    const from = shown;
    shown = b.id;
    pane.inert = false;
    pane.classList.remove('ready');
    pane.classList.add('open');
    if (from && from !== b.id)
        $('.cp2-more').replaceChildren();
    $('.cp2-who').innerHTML = `${X.avatar(b, 22)}<b>${X.esc(b.name)}</b>`;
    pane.setAttribute('aria-label', `${b.name}’s computer`);
    $('.cp2-live').classList.toggle('on', view?.bot === b.id && view.live);
    pill('');
    paint(b.id);
    if (!(view?.bot === b.id && view.live)) {
        still(b.id, true).then(() => paint(b.id));
        still(b.id).then(() => paint(b.id));
    }
    connect(b.id);
    more(b.id);
    if (!byItself)
        $('[data-cp=close]').focus({ preventScroll: true });
}
// The live view stays connected a little while, so opening it again is instant.
export function closeComputer(byYou = false) {
    if (!shown || !pane)
        return;
    const id = shown;
    handBack();
    if (byYou)
        setClosed(id, true);
    still(id);
    shown = 0;
    setFull(false);
    pane.classList.remove('open');
    pane.classList.toggle('ready', !!view);
    pane.inert = true;
    clearInterval(stillTimer);
    clearTimeout(keepTimer);
    keepTimer = setTimeout(() => { if (!shown)
        drop(); }, KEEP);
}
export const toggleComputer = (b) => (shown === b.id ? closeComputer(true) : openComputer(b));
// About to open it (pointing at the button): start connecting.
export function prepareComputer(b) {
    if (shown || !b.computer || !window.isSecureContext || view?.bot === b.id)
        return;
    connect(b.id);
    clearTimeout(keepTimer);
    keepTimer = setTimeout(() => { if (!shown)
        drop(); }, 30_000);
}
// Another chat is on screen now: the panel follows it, and its picture is fetched ahead.
export function computerChat() {
    const b = X.current(), own = !!b?.computer;
    if (shown && shown !== b?.id) {
        if (own)
            openComputer(b, true);
        else
            closeComputer();
    }
    if (own && !shots.has(b.id))
        still(b.id);
}
// The bot is working. When it turns to its browser, show it, unless you closed it before or there's no room.
export function computerStep(trace) {
    const b = X.current();
    if (shown)
        status();
    if (!b?.computer || shown || trace?.status !== 'running')
        return;
    const s = trace.steps?.at(-1);
    if (!s || !/^mcp__(browser|devtools|playwright|chrome)/.test(s.tool || String(s.text || '')))
        return;
    if (innerWidth >= 1100 && !closed().includes(b.id) && X.canOpenItself())
        openComputer(b, true);
}
export const computerStatus = () => { if (shown)
    status(); };
