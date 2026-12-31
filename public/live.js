// Generated from src/public/live.ts by npm run build. Edit the TypeScript source.
// Live mode: a call with a bot. The microphone stays open the whole time, also while the bot talks or works. What you say
// is turned into text on the server as you speak; a fast model there decides whether to answer, wait or hand the bot a
// task (live.ts on the server), and its sentences are spoken one by one as they come. The camera or screen goes along.
import { closestHtml } from './dom.js';
import { character, moveMouth } from './voice.js';
import { startRecording, cancelRecording, micError, toWav, base64 } from './dictation.js';
import { sound, sounding } from './sounds.js';
import { LiveText } from './dictation-live.js';
import { Ear, interruption, difference, worthALook, loudness } from './live-rules.js';
const NUDGE_MS = 3000, CAREFUL_MS = 700, HOLD_MS = 700, PRE = 5, DUCK = 0.2;
let L = null;
export const liveOn = () => !!L;
export const liveThread = () => L?.thread || '';
const BTN = (id, label, text, extra = '') => `<button class="live-btn ${extra}" data-l="${id}" aria-label="${label}" title="${label}" aria-pressed="false">${text}</button>`;
const canShare = () => !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad/i.test(navigator.userAgent);
// opts: { api, thread, bot, character, toast, older } (older: voice mode without live, when the server can't do this)
export async function startLive(opts) {
    if (L)
        return L.el.classList.remove('mini');
    if (!window.isSecureContext)
        return opts.toast('Live mode needs the HTTPS address (port 8443)');
    const el = document.createElement('div');
    el.className = 'voice-view live-view';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Live');
    el.innerHTML = `<div class="live-top"><b></b><span class="live-state" aria-live="polite"></span><button class="live-small" data-l="mini" aria-label="Keep talking while you use the app">–</button></div>
    <div class="live-stage">${character(opts.character)}<video class="live-video" autoplay playsinline muted hidden></video></div>
    <div class="live-you"></div><div class="live-bot"></div><div class="live-work" hidden></div>
    <div class="live-btns">${BTN('mute', 'Mute microphone', '🎙')}${BTN('camera', 'Camera', '📷')}${canShare() ? BTN('screen', 'Share screen', '🖥') : ''}${BTN('watch', 'Speak up when something changes in the picture', '👁')}${BTN('end', 'End', '✕', 'end')}</div>`;
    el.querySelector('b').textContent = opts.bot.name;
    document.body.append(el);
    const l = L = { ...opts, el, id: '', es: null, ear: new Ear(), pre: [], utter: null, count: 0, order: Promise.resolve(), muted: false, working: false,
        turn: 0, dead: 0, queue: [], playing: null, spoken: [], fetching: Promise.resolve(), out: null, gain: null, analyser: null, mouth: 0, thinking: false,
        nudge: null, waiting: false, view: null, kind: '', watch: false, shown: null, seen: null, shownAt: 0, eyes: null, live: false, rate: 48000, lock: null, tasks: new Map() };
    state('Starting…');
    sound('calling');
    l.ring = setInterval(() => { if (L === l)
        sound('calling', { level: 0.7 }); }, 2000);
    el.addEventListener('click', (e) => { const b = closestHtml(e.target, '[data-l]'); if (b)
        press(l, b.dataset.l, b);
    else if (el.classList.contains('mini'))
        el.classList.remove('mini'); });
    try {
        const can = await l.api('/api/transcribe');
        if (!can.available) {
            stopLive();
            return opts.older();
        }
        l.live = !!can.live;
        // The sound goes out through here; made during the tap, or phones keep it silent.
        l.out = new (window.AudioContext || window.webkitAudioContext)();
        l.out.resume?.().catch(() => { });
        l.gain = l.out.createGain();
        l.analyser = l.out.createAnalyser();
        l.analyser.fftSize = 1024;
        l.gain.connect(l.analyser);
        l.analyser.connect(l.out.destination);
        l.id = (await l.api('/api/live', { method: 'POST', body: { thread: l.thread } })).id;
        if (L !== l)
            return void l.api(`/api/live/${l.id}/end`, { method: 'POST' }).catch(() => { });
        listenForEvents(l);
        const { rate } = await startRecording({ onChunk: (c) => { if (L === l)
                hear(l, c); }, onLost: () => { if (L === l) {
                opts.toast('The microphone was disconnected.');
                stopLive(true);
            } }, keepOn: true });
        if (L !== l)
            return;
        l.rate = rate;
        clearInterval(l.ring);
        l.up = true;
        sound('call-start');
        state();
        l.lock = await navigator.wakeLock?.request('screen').catch(() => null);
        if (L !== l)
            l.lock?.release();
    }
    catch (err) {
        if (L === l) {
            opts.toast(err?.name === 'NotAllowedError' || err?.name === 'NotFoundError' ? micError(err) : err.message);
            stopLive(true);
        }
        return;
    }
    const buf = new Uint8Array(512);
    const tick = () => {
        if (L !== l)
            return;
        let open = 0;
        if (l.playing) {
            l.analyser.getByteTimeDomainData(buf);
            let s = 0;
            for (const v of buf)
                s += (v - 128) ** 2;
            open = Math.min(1, Math.sqrt(s / buf.length) / 28);
        }
        l.mouth = l.mouth * 0.5 + open * 0.5;
        el.style.setProperty('--talk', l.mouth.toFixed(3));
        moveMouth(el, l.mouth);
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
}
export function stopLive(lost = false) {
    const l = L;
    if (!l)
        return;
    L = null;
    clearInterval(l.ring);
    clearInterval(l.pulse);
    sound(lost ? 'call-lost' : l.up ? 'call-end' : 'mute');
    // The voice fades out under the last sound, instead of being cut off.
    clearTimeout(l.nudge);
    closeView(l, true);
    cancelRecording();
    l.es?.close();
    l.gain?.gain.setTargetAtTime(0, l.out.currentTime, 0.06);
    setTimeout(() => l.out?.close().catch(() => { }), 350);
    l.lock?.release().catch(() => { });
    if (l.id)
        l.api(`/api/live/${l.id}/end`, { method: 'POST' }).catch(() => { });
    l.el.remove();
}
const post = (l, what, body = {}) => l.api(`/api/live/${l.id}/${what}`, { method: 'POST', body });
function state(text) {
    const l = L;
    if (!l)
        return;
    const s = l.utter ? 'hearing' : l.playing || l.queue.length ? 'speaking' : l.thinking ? 'thinking' : 'listening';
    l.el.dataset.state = s;
    pulse(l, s === 'thinking' && l.up);
    l.el.querySelector('.live-state').textContent = text || (l.muted ? 'Muted' : { hearing: 'Listening…', speaking: 'Speaking', thinking: 'Thinking…', listening: 'Listening' }[s]);
}
// A soft pulse while the bot thinks, so a pause doesn't feel like a dropped call. Not for quick answers.
function pulse(l, on) {
    if (on === !!l.pulse)
        return;
    clearInterval(l.pulse);
    l.pulse = null;
    if (!on)
        return;
    const from = performance.now();
    l.pulse = setInterval(() => { if (L === l && performance.now() - from < 30_000)
        sound('thinking'); }, 1700);
}
const caption = (l, who, text) => { l.el.querySelector('.live-' + who).textContent = text; };
function press(l, what, b) {
    if (what === 'end')
        return stopLive();
    if (what === 'mini')
        return void l.el.classList.toggle('mini');
    if (what === 'mute') {
        l.muted = !l.muted;
        mark(b, l.muted);
        sound(l.muted ? 'mute' : 'unmute');
        if (l.muted && l.utter)
            finish(l);
        return state();
    }
    if (what === 'watch') {
        if (!l.view)
            return l.toast('Turn on the camera or share your screen first');
        l.watch = !l.watch;
        l.shownAt = Date.now();
        sound(l.watch ? 'watch-on' : 'watch-off');
        return mark(b, l.watch);
    }
    if (l.kind === what)
        return closeView(l);
    openView(l, what).catch((err) => { if (err?.name !== 'NotAllowedError')
        l.toast(err.message);
    else if (what === 'camera')
        l.toast('Camera access was blocked. Allow it in your browser’s site settings.'); });
}
const mark = (b, on) => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); };
// ---------- listening ----------
function hear(l, chunk) {
    const ms = chunk.length / l.rate * 1000, level = l.muted ? 0 : loudness(chunk);
    l.el.style.setProperty('--level', Math.min(1, level * 12).toFixed(3));
    if (l.muted)
        return;
    const was = l.ear.feed(level, ms, !!l.playing || sounding()); // a chime isn't someone talking
    if (was === 'start')
        begin(l);
    if (l.utter)
        l.utter.live.push(chunk);
    else {
        l.pre.push(chunk);
        if (l.pre.length > PRE)
            l.pre.shift();
    }
    if (was === 'end')
        finish(l);
}
function begin(l) {
    clearTimeout(l.nudge);
    const u = l.utter = { live: null, hold: null, judged: false, over: !!l.playing || !!l.queue.length, cut: false, spoken: l.spoken.slice(-2).join(' '), asked: /\?\s*$/.test(l.spoken.at(-1) || '') && !l.queue.length };
    u.live = new LiveText((chunks, partial) => l.api('/api/transcribe', { method: 'POST', body: { audio: base64(toWav(chunks, l.rate)), partial } }), l.rate, (text) => heard(l, u, text), undefined, l.live ? (chunks, id, seq) => l.api('/api/transcribe', { method: 'POST', body: { audio: base64(toWav(chunks, l.rate)), live: { id, seq } } }) : null, `${l.id}.${++l.count}`);
    for (const c of l.pre.splice(0))
        u.live.push(c);
    if (l.gain && u.over)
        l.gain.gain.setTargetAtTime(DUCK, l.out.currentTime, 0.04); // go quiet first, decide in a moment
    // Still talking and no words yet: hold the voice where it is. It goes on if this was nothing.
    if (u.over)
        u.hold = setTimeout(() => { if (L === l && !u.cut && !u.judged)
            l.out.suspend().catch(() => { }); }, HOLD_MS);
    state();
}
const judge = (u, text, guess = false) => u.over && !u.cut ? interruption(text, u.spoken, u.asked, guess) : text.trim() ? 'real' : 'nothing';
// Words so far. Real ones stop the bot; its own echo or an "mm-hm" doesn't.
function heard(l, u, text) {
    if (L !== l)
        return;
    const what = judge(u, text, true);
    if (what === 'nod' || what === 'echo')
        u.judged = true;
    if (what !== 'real')
        return;
    caption(l, 'you', text);
    if (!u.cut) {
        u.cut = true;
        const h = silence(l);
        post(l, 'hush', h === null ? {} : { heard: h }).catch(() => { });
    }
}
function finish(l) {
    const u = l.utter;
    if (!u)
        return;
    l.utter = null;
    l.ear.talking = false;
    state();
    // The careful pass is better, but a call can't wait for a slow engine: then the words heard so far count.
    const soFar = u.live.text(), careful = u.live.finish().then((r) => r.text, () => soFar);
    const text = soFar ? Promise.race([careful, new Promise((ok) => setTimeout(() => ok(soFar), CAREFUL_MS))]) : careful;
    l.order = l.order.then(async () => {
        const said = String(await text).trim();
        if (L !== l)
            return;
        clearTimeout(u.hold);
        if (!l.utter)
            l.out.resume().catch(() => { });
        if (judge(u, said) !== 'real') { // a cough, an echo, a nod: go on as if nothing happened
            if (!l.utter)
                l.gain.gain.setTargetAtTime(1, l.out.currentTime, 0.08);
            if (u.cut)
                await post(l, 'quiet').catch(() => { });
            if (l.waiting)
                nudgeLater(l);
            play(l);
            return state();
        }
        const h = u.cut ? null : silence(l);
        caption(l, 'you', said);
        l.thinking = true;
        l.waiting = false;
        state();
        await post(l, 'say', { text: said, frames: frames(l), ...(h === null ? {} : { heard: h }) });
    }).catch((err) => { if (L === l) {
        l.thinking = false;
        l.toast(err.message);
        state();
    } });
}
// They stopped in the middle of a sentence: after a while, answer what there is.
function nudgeLater(l) { clearTimeout(l.nudge); l.nudge = setTimeout(() => { if (L === l && !l.utter && l.waiting) {
    l.waiting = false;
    l.thinking = true;
    state();
    post(l, 'say', { nudge: true, frames: frames(l) }).catch(() => { });
} }, NUDGE_MS); }
// ---------- speaking ----------
// Stops the voice. Returns what was heard of the answer, or null when nothing was being said.
function silence(l) {
    l.out.resume().catch(() => { });
    const p = l.playing, had = !!p || l.queue.length > 0;
    l.dead = l.turn;
    l.queue = [];
    l.playing = null;
    let part = '';
    if (p) {
        p.node.onended = null;
        p.node.stop();
        const w = p.text.split(' ');
        part = w.slice(0, Math.floor(w.length * Math.min(1, (l.out.currentTime - p.at) / p.node.buffer.duration))).join(' ');
    }
    const h = [...(p?.before || []), part].join(' ').trim();
    l.said = [];
    l.gain.gain.cancelScheduledValues(0);
    l.gain.gain.setTargetAtTime(1, l.out.currentTime, 0.02);
    state();
    return had ? h : null;
}
function say(l, turn, text) {
    if (turn <= l.dead)
        return;
    if (l.sayTurn !== turn) {
        l.sayTurn = turn;
        l.said = [];
        l.whole = '';
    }
    l.whole += (l.whole ? ' ' : '') + text;
    caption(l, 'bot', l.whole);
    l.queue.push({ turn, text, audio: null });
    play(l);
}
// Making speech and hearing it share the server's processor. So only the next sentence is made ahead, and none while
// they are talking: hearing an interruption comes first.
function prepare(l) {
    const next = l.queue[0];
    if (!next || next.audio || l.utter)
        return next?.audio;
    next.audio = l.fetching.then(async () => {
        if (L !== l || next.turn <= l.dead)
            return null;
        const r = await fetch('/api/speak', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: next.text, botId: l.bot.id }) });
        if (!r.ok)
            throw new Error((await r.json().catch(() => ({}))).error || 'Speech failed');
        return l.out.decodeAudioData(await r.arrayBuffer());
    });
    l.fetching = next.audio.catch(() => { });
    return next.audio;
}
async function play(l) {
    prepare(l);
    if (l.playing || l.starting || l.utter || !l.queue.length)
        return; // never start talking while they talk
    l.starting = true;
    const next = l.queue[0];
    let buffer = null;
    try {
        buffer = await prepare(l);
    }
    catch (err) {
        if (L === l && !l.mute) {
            l.mute = true;
            l.toast(err.message);
        }
    }
    l.starting = false;
    if (L !== l)
        return;
    if (l.queue[0] !== next)
        return play(l);
    if (l.utter)
        return;
    l.queue.shift();
    if (!buffer) {
        state();
        return play(l);
    }
    const node = l.out.createBufferSource();
    node.buffer = buffer;
    node.connect(l.gain);
    l.playing = { node, text: next.text, at: l.out.currentTime, before: [...(l.said || [])] };
    l.spoken.push(next.text);
    if (l.spoken.length > 4)
        l.spoken.shift();
    node.onended = () => { if (L !== l || l.playing?.node !== node)
        return; l.playing = null; (l.said ||= []).push(next.text); state(); play(l); };
    node.start();
    prepare(l);
    state();
}
function listenForEvents(l) {
    const es = l.es = new EventSource(`/api/live/${l.id}/events`);
    const on = (type, fn) => es.addEventListener(type, (e) => { if (L === l)
        fn(JSON.parse(e.data)); });
    on('turn', (d) => { l.turn = d.turn; if (d.from !== 'look')
        l.thinking = true; state(); });
    on('say', (d) => { l.thinking = false; say(l, d.turn, d.text); state(); });
    on('done', (d) => { if (d.turn >= l.turn)
        l.thinking = false; l.waiting = d.quiet === 'wait'; if (l.waiting && !l.utter)
        nudgeLater(l); state(); });
    on('ready', (d) => { for (const w of d.work)
        l.tasks.set(w.run, w.what); work(l); });
    on('work', (d) => { if (d.what)
        l.tasks.set(d.run, d.what); if (d.what && d.run)
        sound('task-start'); if (d.ended) {
        l.tasks.delete(d.run);
        if (d.ended === 'done')
            sound('task-done');
        else if (d.ended === 'error')
            sound('failed');
    } work(l); });
    on('approval', () => { l.el.classList.add('mini'); l.toast('The bot needs your approval. It’s in the chat.'); }); // out of the way, still talking
    on('blind', () => l.toast('This model can’t see pictures, so it only listens'));
    on('problem', (d) => { l.thinking = false; l.toast(d.text); sound('failed'); state(); });
    on('end', (d) => { if (d.why)
        l.toast(d.why); l.id = ''; stopLive(); });
    es.onerror = () => { if (L === l && es.readyState === 2) {
        l.toast('The call was cut off');
        l.id = '';
        stopLive(true);
    } };
}
function work(l) {
    const box = l.el.querySelector('.live-work'), pc = l.pc === 'use' ? 'Using your PC' : l.pc === 'look' ? 'Looking at your PC' : '';
    const text = [pc, l.tasks.size ? 'Working on: ' + [...l.tasks.values()].join(' · ') : ''].filter(Boolean).join(' · ');
    box.hidden = !text;
    box.textContent = text;
}
// The bot of this call started looking at or using the PC, or stopped.
export function livePc(d) { const l = L; if (!l || d.thread !== l.thread)
    return; l.pc = d.on ? d.kind : ''; work(l); }
// ---------- camera and screen ----------
async function openView(l, kind) {
    const media = navigator.mediaDevices;
    const stream = kind === 'screen' ? await media.getDisplayMedia({ video: { frameRate: 5 }, audio: false }) : await media.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
    if (L !== l)
        return stream.getTracks().forEach((t) => t.stop());
    closeView(l, true);
    sound('view-on');
    l.view = stream;
    l.kind = kind;
    l.shown = l.seen = null;
    l.shownAt = Date.now();
    const v = l.el.querySelector('video');
    v.srcObject = stream;
    v.hidden = false;
    v.classList.toggle('whole', kind === 'screen');
    l.el.classList.add('seeing');
    mark(l.el.querySelector(`[data-l="${kind}"]`), true);
    stream.getVideoTracks()[0].addEventListener('ended', () => { if (l.view === stream)
        closeView(l); }); // stopped from the browser's own bar
    l.eyes = setInterval(() => watch(l), 1000);
}
function closeView(l, quiet = false) {
    if (l.view && !quiet)
        sound('view-off');
    clearInterval(l.eyes);
    l.view?.getTracks().forEach((t) => t.stop());
    l.view = null;
    l.kind = '';
    l.watch = false;
    const v = l.el.querySelector('video');
    v.srcObject = null;
    v.hidden = true;
    l.el.classList.remove('seeing');
    for (const b of l.el.querySelectorAll('[data-l="camera"],[data-l="screen"],[data-l="watch"]'))
        mark(b, false);
}
function draw(v, w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(v, 0, 0, w, h); return { c, g }; }
function frames(l) {
    const v = l.el.querySelector('video');
    if (!l.view || !v.videoWidth)
        return [];
    const most = l.kind === 'screen' ? 1400 : 800, k = Math.min(1, most / Math.max(v.videoWidth, v.videoHeight)); // a screen has small text
    l.shown = tiny(v);
    l.shownAt = Date.now();
    return [draw(v, Math.round(v.videoWidth * k), Math.round(v.videoHeight * k)).c.toDataURL('image/jpeg', 0.75).split(',')[1]];
}
function tiny(v) { const d = draw(v, 32, 24).g.getImageData(0, 0, 32, 24).data, out = new Uint8Array(768); for (let i = 0; i < 768; i++)
    out[i] = (d[i * 4] * 3 + d[i * 4 + 1] * 6 + d[i * 4 + 2]) / 10; return out; }
// Once a second, here in the browser. Only a picture that really changed is sent.
function watch(l) {
    const v = l.el.querySelector('video');
    if (L !== l || !v.videoWidth)
        return;
    const now = tiny(v), last = difference(l.seen, now);
    l.seen = now;
    if (!l.watch || l.utter || l.playing || l.thinking || l.waiting || l.queue.length || !worthALook(difference(l.shown, now), last, Date.now() - l.shownAt))
        return;
    post(l, 'look', { frames: frames(l) }).catch(() => { });
}
