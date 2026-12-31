// Generated from src/public/dictation-ui.ts by npm run build. Edit the TypeScript source.
// The dictation bar in the message box: cancel, a waveform that follows the microphone, the time, and accept. Words
// appear at the cursor while you talk. Listening is dictation.js; turning it into text as you go is dictation-live.js.
import { sound } from './sounds.js';
import { startRecording, startMeter, cancelRecording, browserDictation, canBrowserDictate, micError, toWav, base64 } from './dictation.js';
import { LiveText, placeText } from './dictation-live.js';
let X = null; // { api, toast, announce, autosize, buzz, icons, key }
let D = null; // the dictation going on, see toggleDictation
const BAR = 3, GAP = 2, STEP = 50; // waveform: bar and gap in pixels, one bar per 50 ms
const box = () => document.getElementById('msg');
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export function initDictation(ctx) {
    X = ctx;
    addEventListener('pagehide', () => leaveDictation());
    // Esc cancels wherever the focus is, unless a window or menu on top should get it. Enter in the box accepts.
    document.addEventListener('keydown', (e) => {
        if (!D || e.isComposing)
            return;
        if (e.key === 'Escape' && !document.querySelector('.scrim, .popover')) {
            e.preventDefault();
            e.stopImmediatePropagation();
            cancelDictation();
        }
        else if (e.key === 'Enter' && e.target.id === 'msg') {
            e.preventDefault();
            e.stopImmediatePropagation();
            finishDictation();
        }
    }, true);
}
// The chat being dictated into, or undefined.
export const dictating = () => D?.key;
export async function toggleDictation() {
    if (D)
        return finishDictation();
    const ta = box();
    if (!ta)
        return;
    X.buzz(10);
    const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a;
    const d = D = { key: X.key(), phase: 'starting', before: ta.value.slice(0, a), picked: ta.value.slice(a, b), after: ta.value.slice(b), text: '', shown: ta.value,
        live: null, browser: null, analyser: null, started: 0, levels: [], sum: 0, count: 0, stepAt: 0, heard: false, note: 'Starting the microphone…', bar: null, frame: 0, tidy: false, skip: null };
    mountDictation(true);
    try {
        const { available, live, tidy } = await X.api('/api/transcribe').catch(() => ({ available: false }));
        if (D !== d)
            return;
        d.tidy = !!tidy;
        if (available)
            await listenHere(d, live);
        else
            await listenInBrowser(d);
        if (D !== d)
            return;
        sound('mic-on');
        setPhase(d, 'listening');
        d.started = d.stepAt = performance.now();
        setNote('');
        X.announce('Dictation started. Press Enter to keep the text, or Escape to cancel.');
        d.frame = requestAnimationFrame(draw);
    }
    catch (err) {
        if (D !== d)
            return; // cancelled while the browser was asking for the microphone
        cancelDictation(true);
        X.toast(micError(err), { type: 'bad', ms: 7000 });
    }
}
const failed = (d, text) => { if (D !== d)
    return; X.toast(text, { type: 'bad', ms: 6000 }); };
// Nimbus's own speech engine: nothing leaves this server.
async function listenHere(d, live) {
    const { analyser, rate } = await startRecording({
        onChunk: (c) => { if (D === d)
            d.live?.push(c); },
        onLimit: () => { if (D !== d)
            return; X.toast('Stopped at 5 minutes'); finishDictation(); },
        onLost: () => { failed(d, 'The microphone was disconnected.'); if (D === d)
            finishDictation(); }
    });
    d.analyser = analyser;
    d.live = new LiveText((chunks, partial) => X.api('/api/transcribe', { method: 'POST', body: { audio: base64(toWav(chunks, rate)), partial } }), rate, (text) => show(d, text), undefined, live ? (chunks, id, seq) => X.api('/api/transcribe', { method: 'POST', body: { audio: base64(toWav(chunks, rate)), live: { id, seq } } }) : null);
}
// No speech engine on the server: the browser's own recognition, as before.
async function listenInBrowser(d) {
    if (!canBrowserDictate())
        throw new Error('Speech recognition isn’t available: it isn’t running on your Nimbus server, and this browser doesn’t have its own.');
    // On Android two listeners can't share the microphone, so there the recognition goes without a waveform.
    if (!/Android/i.test(navigator.userAgent)) {
        d.analyser = (await startMeter()).analyser;
        if (D !== d)
            return;
    }
    d.browser = browserDictation((text) => show(d, text), (error) => {
        d.browser = null;
        d.browserEnded?.();
        if (D !== d || d.phase === 'finishing')
            return;
        if (error && error !== 'no-speech' && error !== 'aborted')
            failed(d, error === 'not-allowed' ? micError({ name: 'NotAllowedError' }) : error === 'audio-capture' ? micError({ name: 'NotFoundError' }) : 'Speech recognition isn’t available right now.');
        finishDictation(!!error);
    });
    X.toast('Using your browser’s speech recognition (Nimbus’s own isn’t running)', { type: 'info', ms: 5000 });
}
// Keep the text. The microphone goes off at once; the last words may take a moment more.
export async function finishDictation(quiet = false) {
    const d = D;
    if (!d)
        return;
    if (d.phase === 'finishing')
        return d.skip?.(); // cleaning up: keep the words as they are
    if (d.phase === 'starting')
        return cancelDictation();
    X.buzz(10);
    sound('mic-off');
    setPhase(d, 'finishing');
    cancelAnimationFrame(d.frame);
    cancelRecording();
    d.bar.querySelector('.dict-ok').disabled = true;
    setNote('Finishing…');
    let text = d.text;
    try {
        if (d.live) {
            const r = await d.live.finish();
            text = r.text;
            if (r.incomplete)
                failed(d, 'Some words may be missing: the speech engine stopped answering.');
        }
        else if (d.browser) {
            await new Promise((ok) => { d.browserEnded = ok; setTimeout(ok, 2000); d.browser.stop(); });
            d.browser?.abort();
            text = d.text;
        }
    }
    catch (err) {
        failed(d, err.message);
        quiet = true;
    }
    if (D !== d)
        return; // cancelled, or left the chat, while finishing
    show(d, text);
    if (d.tidy && text) {
        text = await tidied(d, text);
        if (D !== d)
            return;
        show(d, text);
    }
    close(d);
    if (text)
        X.announce('Dictation added: ' + text);
    else if (!quiet)
        X.toast('No words were heard', { type: 'info' });
}
// "Clean up with AI" (Settings → Dictation). The words are in the box already; ✓ or Enter skips the wait.
async function tidied(d, text) {
    const ok = d.bar.querySelector('.dict-ok');
    setNote('Cleaning up… ✓ skips it');
    const skipped = new Promise((done) => { d.skip = () => done(text); });
    if (ok) {
        ok.disabled = false;
        ok.setAttribute('aria-label', 'Skip the clean-up');
        ok.title = 'Skip the clean-up (Enter)';
    }
    const better = X.api('/api/transcribe/tidy', { method: 'POST', body: { text } }).then((r) => r.text || text, () => text);
    const out = await Promise.race([better, skipped]);
    d.skip = null;
    return out;
}
// Put the box back as it was.
export function cancelDictation(quiet = false) {
    const d = D;
    if (!d)
        return;
    d.live?.cancel();
    d.browser?.abort();
    show(d, '');
    close(d);
    if (!quiet) {
        sound('mic-off');
        X.announce('Dictation cancelled');
    }
}
// Leaving the chat: the microphone goes off, and the words so far stay in that chat's box.
export function leaveDictation() {
    const d = D;
    if (!d)
        return;
    d.live?.cancel();
    d.browser?.abort();
    close(d, false);
    if (d.text)
        X.toast('Dictation stopped. Your words are saved in that chat.', { type: 'info' });
}
function close(d, focus = true) {
    D = null;
    cancelAnimationFrame(d.frame);
    cancelRecording();
    d.bar?.closest('form')?.classList.remove('dictating');
    d.bar?.remove();
    const ta = box();
    if (!ta)
        return;
    ta.readOnly = false;
    if (!focus)
        return;
    ta.focus();
    if (d.text) {
        const at = placeText(d.before, d.text, d.after).caret;
        ta.setSelectionRange(at, at);
    }
    else
        ta.setSelectionRange(d.before.length, d.before.length + d.picked.length);
}
// The box shows: what was before the cursor, the words so far, what was after it.
function show(d, text) {
    if (D !== d)
        return;
    const ta = box();
    d.text = text;
    if (ta && ta.value !== d.shown) { // something else wrote in the box meanwhile (Quote, a shared file): keep that too
        if (d.shown && ta.value.endsWith(d.shown))
            d.before = ta.value.slice(0, ta.value.length - d.shown.length) + d.before;
        else {
            d.before = ta.value;
            d.picked = d.after = '';
        }
    }
    const r = text ? placeText(d.before, text, d.after) : { value: d.before + d.picked + d.after, caret: d.before.length };
    d.shown = r.value;
    if (!ta || ta.value === r.value)
        return;
    ta.value = r.value;
    X.autosize(ta);
    if (!d.after)
        ta.scrollTop = ta.scrollHeight;
}
// Draws the bar into the message box; also after the chat was redrawn. Returns false when not dictating.
export function mountDictation(first = false) {
    const d = D, form = document.getElementById('composer'), ta = box();
    if (!d || !form || !ta)
        return false;
    const bar = d.bar = document.createElement('div');
    bar.className = 'dict-bar';
    bar.dataset.phase = d.phase;
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Dictation');
    bar.innerHTML = `<button type="button" class="dict-cancel" aria-label="Cancel dictation" title="Cancel (Esc)">${X.icons.close}</button>
    <canvas aria-hidden="true"></canvas><span class="dict-note" role="status"></span><span class="dict-time no-i18n" role="timer" aria-label="Recording time">0:00</span>
    <button type="button" class="dict-ok" aria-label="Stop and keep the text" title="Stop and keep the text (Enter)">${X.icons.check}</button>`;
    bar.querySelector('.dict-cancel').onclick = () => cancelDictation();
    const ok = bar.querySelector('.dict-ok');
    ok.onclick = () => finishDictation();
    ok.disabled = d.phase === 'finishing' && !d.skip;
    form.querySelector('.dict-bar')?.remove();
    form.append(bar);
    form.classList.add('dictating');
    ta.readOnly = true; // typing now would fight with the words coming in; reading and selecting still work
    if (!first) {
        ta.value = d.shown;
        X.autosize(ta);
    }
    setNote(d.note);
    ok.focus({ preventScroll: true });
    return true;
}
function setPhase(d, phase) { d.phase = phase; d.bar.dataset.phase = phase; }
function setNote(text) {
    if (!D)
        return;
    D.note = text;
    const el = D.bar?.querySelector('.dict-note');
    if (el && el.textContent !== text)
        el.textContent = text;
}
// One frame: read the microphone, add a bar every 50 ms, and paint. With reduced motion nothing scrolls: a still row
// of bars fills up with the level, a few times a second.
const samples = new Float32Array(2048);
function draw(now) {
    const d = D;
    if (!d || d.phase !== 'listening')
        return;
    if (!d.bar.isConnected || !d.bar.getClientRects().length || document.body.classList.contains('drive-open'))
        return leaveDictation(); // Files or another page covers the chat
    d.frame = requestAnimationFrame(draw);
    if (d.analyser) {
        d.analyser.getFloatTimeDomainData(samples);
        let s = 0;
        for (let i = 0; i < samples.length; i += 2)
            s += samples[i] * samples[i];
        d.sum += Math.sqrt(s / (samples.length / 2));
        d.count++;
    }
    const still = calm(), step = still ? 250 : STEP;
    if (now - d.stepAt < step)
        return;
    const level = d.count ? d.sum / d.count : 0;
    d.sum = d.count = 0;
    if (now - d.stepAt > 1000)
        d.stepAt = now; // the tab was hidden: don't replay the gap
    else
        d.stepAt += step;
    if (level > 0.001)
        d.heard = true;
    d.levels.push(Math.min(1, Math.sqrt(level) * 1.6));
    if (d.levels.length > 600)
        d.levels.splice(0, 200);
    const secs = Math.floor((now - d.started) / 1000), time = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
    const t = d.bar.querySelector('.dict-time');
    if (t.textContent !== time)
        t.textContent = time;
    setNote(!d.analyser ? 'Listening…' : !d.heard && secs >= 4 ? 'No sound yet. Is the microphone muted?' : d.live && !d.live.live ? 'Text appears after each pause' : '');
    const c = d.bar.querySelector('canvas'), w = c.clientWidth, h = c.clientHeight, dpr = devicePixelRatio || 1;
    if (!w)
        return;
    if (c.width !== Math.round(w * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
    }
    const g = c.getContext('2d'), n = Math.floor(w / (BAR + GAP));
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.fillStyle = getComputedStyle(c).color;
    const lit = Math.round(d.levels[d.levels.length - 1] * n);
    for (let i = 0; i < n; i++) {
        const v = still ? 0.45 : d.levels[d.levels.length - n + i] ?? 0, high = Math.max(BAR, v * h);
        g.globalAlpha = still ? (i < lit ? 1 : 0.25) : v > 0.08 ? 1 : 0.4;
        g.beginPath();
        if (g.roundRect)
            g.roundRect(i * (BAR + GAP), (h - high) / 2, BAR, high, BAR / 2);
        else
            g.rect(i * (BAR + GAP), (h - high) / 2, BAR, high);
        g.fill();
    }
}
