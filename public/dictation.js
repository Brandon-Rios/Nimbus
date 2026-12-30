// Generated from src/public/dictation.ts by npm run build. Edit the TypeScript source.
// The microphone and speech engines behind dictation and voice mode. Records 16 kHz mono WAV in the browser and
// sends it to Nimbus, which transcribes it with whisper.cpp on the server (POST /api/transcribe).
// If the server can't transcribe, dictation falls back to the browser's own speech recognition when there is one.
// Live text while you talk: dictation-live.js. The bar in the message box: dictation-ui.js.
const RATE = 16000, MAX_SECONDS = 300;
let rec = null; // { stream, ctx, node, analyser, chunks, inRate, started, timer }
let asked = 0; // goes up on every start and cancel, so a late answer to the permission question can't leave the mic on
export function toWav(chunks, inRate) {
    // Join, then downsample by averaging each output sample's window.
    const total = chunks.reduce((n, c) => n + c.length, 0);
    const all = new Float32Array(total);
    let o = 0;
    for (const c of chunks) {
        all.set(c, o);
        o += c.length;
    }
    const ratio = inRate / RATE, len = Math.floor(total / ratio);
    const pcm = new Int16Array(len);
    for (let i = 0; i < len; i++) {
        const a = Math.floor(i * ratio), b = Math.min(total, Math.floor((i + 1) * ratio));
        let sum = 0;
        for (let j = a; j < b; j++)
            sum += all[j];
        const v = Math.max(-1, Math.min(1, sum / Math.max(1, b - a)));
        pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    const buf = new ArrayBuffer(44 + pcm.length * 2), dv = new DataView(buf);
    const str = (off, s) => { for (let i = 0; i < s.length; i++)
        dv.setUint8(off + i, s.charCodeAt(i)); };
    str(0, 'RIFF');
    dv.setUint32(4, 36 + pcm.length * 2, true);
    str(8, 'WAVE');
    str(12, 'fmt ');
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true);
    dv.setUint16(22, 1, true);
    dv.setUint32(24, RATE, true);
    dv.setUint32(28, RATE * 2, true);
    dv.setUint16(32, 2, true);
    dv.setUint16(34, 16, true);
    str(36, 'data');
    dv.setUint32(40, pcm.length * 2, true);
    new Int16Array(buf, 44).set(pcm);
    return new Uint8Array(buf);
}
export function base64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
        s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
}
export const isRecording = () => !!rec;
// What went wrong with the microphone, in plain words.
export function micError(err) {
    const n = err?.name;
    if (n === 'NotAllowedError' || n === 'SecurityError')
        return 'Microphone access is blocked. Allow it for Nimbus in your browser or phone settings, then try again.';
    if (n === 'NotFoundError' || n === 'OverconstrainedError')
        return 'No microphone was found. Connect one or turn it on, then try again.';
    if (n === 'NotReadableError')
        return 'The microphone can’t be used right now. Another app may be using it.';
    return err?.message || 'The microphone didn’t start.';
}
// Opens the microphone and an analyser that reads its level. Nothing is recorded or sent by this alone.
async function openMic() {
    if (!window.isSecureContext)
        throw new Error('Dictation needs the HTTPS address (port 8443)');
    if (!navigator.mediaDevices?.getUserMedia)
        throw new Error('This browser can’t record audio');
    const mine = ++asked;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    // Cancelled while the browser was still asking.
    if (mine !== asked) {
        stream.getTracks().forEach((t) => t.stop());
        throw new DOMException('Cancelled', 'AbortError');
    }
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        if (ctx.state === 'suspended')
            ctx.resume().catch(() => { });
        const src = ctx.createMediaStreamSource(stream), analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        src.connect(analyser);
        return { stream, ctx, src, analyser };
    }
    catch (err) {
        stream.getTracks().forEach((t) => t.stop());
        throw err;
    }
}
// onChunk gets the raw audio as it arrives; onLost is called if the microphone goes away (unplugged, permission removed).
export async function startRecording(options = {}) {
    const { onLevel, onLimit, onChunk, onLost, keepOn } = options; // keepOn: no time limit (live mode)
    release();
    const { stream, ctx, src, analyser } = await openMic();
    const node = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = [];
    node.onaudioprocess = (e) => {
        const d = new Float32Array(e.inputBuffer.getChannelData(0));
        if (onChunk)
            onChunk(d);
        else
            chunks.push(d);
        if (onLevel) {
            let p = 0;
            for (let i = 0; i < d.length; i += 64)
                p = Math.max(p, Math.abs(d[i]));
            onLevel(p);
        }
    };
    src.connect(node);
    node.connect(ctx.destination);
    stream.getAudioTracks()[0]?.addEventListener('ended', () => onLost?.()); // not fired when we stop it ourselves
    rec = { stream, ctx, node, analyser, chunks, inRate: ctx.sampleRate, started: Date.now(),
        timer: keepOn ? null : setTimeout(() => onLimit?.(), MAX_SECONDS * 1000) };
    return { analyser, rate: ctx.sampleRate };
}
// The microphone level only, for the waveform while the browser's own recognition does the listening.
export async function startMeter() {
    release();
    const { stream, ctx, analyser } = await openMic();
    rec = { stream, ctx, node: null, analyser, chunks: [], inRate: ctx.sampleRate, started: Date.now(), timer: null };
    return { analyser };
}
function release() {
    const r = rec;
    rec = null;
    asked++;
    if (!r)
        return null;
    clearTimeout(r.timer);
    if (r.node) {
        r.node.onaudioprocess = null;
        r.node.disconnect();
    }
    r.stream.getTracks().forEach((t) => t.stop());
    r.ctx.close().catch(() => { });
    return r;
}
export function cancelRecording() { release(); }
// Stops recording and returns the transcribed text.
export async function stopRecording(api) {
    const r = release();
    if (!r || !r.chunks.length)
        return '';
    if (Date.now() - r.started < 400)
        return ''; // a stray tap
    const wav = toWav(r.chunks, r.inRate);
    const { text } = await api('/api/transcribe', { method: 'POST', body: { audio: base64(wav) } });
    return text;
}
// Everything heard so far, from the browser's list of results. Android repeats earlier words in each new result.
export function joinResults(list) {
    let out = '';
    for (const r of list) {
        const t = String(r || '').trim();
        if (!t)
            continue;
        if (out && t.toLowerCase().startsWith(out.toLowerCase()))
            out = t;
        else
            out += (out ? ' ' : '') + t;
    }
    return out;
}
export const canBrowserDictate = () => !!(window.SpeechRecognition || window.webkitSpeechRecognition);
// Fallback: the browser's speech service (Chrome/Edge send audio to Google/Microsoft). onText gets the whole text so
// far each time; onEnd gets an error name, or '' for a normal end. Returns { stop, abort }.
export function browserDictation(onText, onEnd) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR)
        return null;
    const sr = new SR();
    let error = '';
    sr.lang = 'en-US';
    sr.interimResults = true;
    sr.continuous = true;
    sr.onresult = (e) => onText(joinResults(Array.from(e.results, (r) => r[0].transcript)));
    sr.onerror = (e) => { error = e?.error || 'failed'; };
    sr.onend = () => onEnd(error);
    sr.start();
    return { stop: () => sr.stop(), abort: () => { sr.onresult = sr.onend = sr.onerror = null; sr.abort(); } };
}
