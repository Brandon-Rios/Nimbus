// Generated from src/public/dictation-live.ts by npm run build. Edit the TypeScript source.
// Live text for dictation. The speech engine only turns finished clips into text, so "live" means asking again and again:
// the sentence being spoken is sent for a quick guess about once a second, and when you pause it is closed and sent once
// more for a careful pass that replaces the guess. Only one request is out at a time, so a slow server is never piled on.
// With a streaming engine on the server (live words) only the new sound is sent each time, and the engine carries on from
// where it was. If that stops working, it falls back to guessing the whole sentence.
// No page code in here (tests run it with made-up audio): dictation-ui.js connects it to the microphone and the box.
const PAUSE = 0.7; // seconds of quiet that end a piece...
const MIN_PIECE = 4; // ...once it is this long
const MAX_PIECE = 15; // no pause for this long: cut at the quietest recent moment
const NEW_AUDIO = 0.4; // seconds of new audio worth another guess
const FIRST_WORDS = 0.8; // seconds of talking before the first guess: from less, whisper makes things up
const SILENCE = 0.0025; // quieter than this all the way through: nobody spoke (whisper makes words up for silence)
const TOO_SLOW = 5000; // guesses slower than this, twice in a row, are switched off
const rms = (d) => { let s = 0; for (let i = 0; i < d.length; i += 4)
    s += d[i] * d[i]; return Math.sqrt(s / Math.max(1, d.length / 4)); };
const CJK = /[\u3040-\u30ff\u3400-\u9fff]/;
// One piece after another with a space between (none in Chinese and Japanese).
export function joinText(parts) {
    return parts.map((p) => p.trim()).filter(Boolean).reduce((a, b) => a + (!a || (CJK.test(a[a.length - 1]) && CJK.test(b[0])) ? '' : ' ') + b, '');
}
// Puts dictated text between what was before and after the cursor, with spaces only where they are missing.
export function placeText(before, text, after) {
    const t = text.trim();
    const head = before + (before && !/\s$/.test(before) ? ' ' : '') + t;
    return { value: head + (after && !/^[\s.,!?;:)]/.test(after) ? ' ' : '') + after, caret: head.length };
}
export class LiveText {
    ask;
    rate;
    onText;
    now;
    stream;
    id;
    pieces = [];
    asking = null;
    ended = false;
    waitUntil = 0;
    slow = 0;
    live = true; // false: no guesses, text appears a finished piece at a time
    constructor(ask, rate, onText, now = () => performance.now(), stream = null, id = Math.random().toString(36).slice(2)) {
        this.ask = ask;
        this.rate = rate;
        this.onText = onText;
        this.now = now;
        this.stream = stream;
        this.id = id;
    }
    text() { return joinText(this.pieces.map((p) => p.text)); }
    push(chunk) {
        if (this.ended)
            return;
        let p = this.pieces[this.pieces.length - 1];
        if (!p)
            this.pieces.push(p = { chunks: [], loud: [], secs: 0, peak: 0, tried: 0, text: '', done: false, fails: 0, sent: 0, seq: 0 });
        const level = rms(chunk);
        p.chunks.push(chunk);
        p.loud.push(level);
        p.secs += chunk.length / this.rate;
        p.peak = Math.max(p.peak, level);
        this.cut(p);
        this.pump();
    }
    // Close the current piece at a pause, or at its quietest recent moment when there is none.
    cut(p) {
        const per = p.secs / p.chunks.length, n = p.loud.length;
        if (p.peak < SILENCE) { // nobody has spoken yet: keep only the last second
            const extra = Math.max(0, n - Math.ceil(1 / per));
            if (extra) {
                p.chunks.splice(0, extra);
                p.loud.splice(0, extra);
                p.secs = p.chunks.length * per;
                p.tried = 0;
            }
            return;
        }
        const quiet = Math.max(SILENCE, p.peak * 0.12), tail = Math.ceil(PAUSE / per);
        if (p.secs >= MIN_PIECE && n > tail && p.loud.slice(-tail).every((l) => l < quiet))
            return this.close(p, n - 1);
        if (p.secs >= MAX_PIECE) {
            let at = n - 1;
            for (let i = n - 1; i > n - 5 / per; i--)
                if (p.loud[i] < p.loud[at])
                    at = i;
            this.close(p, at);
        }
    }
    close(p, at) {
        const chunks = p.chunks.splice(at), loud = p.loud.splice(at), per = p.secs / (p.chunks.length + chunks.length);
        p.secs -= chunks.length * per;
        p.tried = -1; // closed: waits for its careful pass
        this.pieces.push({ chunks, loud, secs: chunks.length * per, peak: loud.reduce((a, b) => Math.max(a, b), 0), tried: 0, text: '', done: false, fails: 0, sent: 0, seq: 0 });
    }
    talked(p) {
        const quiet = Math.max(SILENCE, p.peak * 0.12);
        return p.loud.filter((l) => l >= quiet).length * p.secs / Math.max(1, p.loud.length);
    }
    pump() {
        if (this.asking || this.ended || this.now() < this.waitUntil)
            return;
        const closed = this.pieces.find((p) => p.tried < 0 && !p.done && p.fails < 2);
        const open = this.pieces[this.pieces.length - 1];
        if (closed)
            this.asking = this.careful(closed);
        else if (this.stream && open.tried >= 0 && this.talked(open) >= 0.2 && open.secs - open.tried >= NEW_AUDIO)
            this.asking = this.follow(open);
        else if (!this.stream && this.live && open.tried >= 0 && this.talked(open) >= FIRST_WORDS && open.secs - open.tried >= NEW_AUDIO)
            this.asking = this.guess(open);
        else
            return;
        this.asking.catch(() => { }).finally(() => { this.asking = null; }); // failures are counted on the piece
    }
    async guess(p) {
        // Nothing but quiet since the last guess: the words can't have changed.
        const fresh = p.loud.slice(-Math.max(1, Math.ceil((p.secs - p.tried) / (p.secs / p.loud.length))));
        const secs = p.secs, from = this.now();
        if (p.tried && Math.max(...fresh) < Math.max(SILENCE, p.peak * 0.05)) {
            p.tried = secs;
            return;
        }
        try {
            const r = await this.ask(p.chunks.slice(), true), took = this.now() - from;
            this.waitUntil = this.now() + Math.max(250, took / 2);
            if (r.busy)
                return;
            this.slow = took > TOO_SLOW ? this.slow + 1 : 0;
            if (this.slow >= 2)
                this.live = false;
            if (p.tried >= 0)
                p.tried = secs;
            const text = String(r.text || '').replace(/(\.{2,}|…|-)\s*$/, '').trim(); // it trails off where you haven't finished
            if (p.done || !text)
                return;
            p.text = text;
            if (!this.ended)
                this.onText(this.text());
        }
        catch {
            this.waitUntil = this.now() + 3000;
            if (++p.fails >= 3) {
                this.live = false;
                p.fails = 0;
            }
        }
    }
    // The streaming engine: hand over the sound it hasn't had yet, quiet parts too (it needs what comes after a word).
    async follow(p) {
        const secs = p.secs, chunks = p.chunks.slice(p.sent), from = this.now();
        p.sent += chunks.length;
        const r = await this.stream(chunks, this.id + '.' + this.pieces.indexOf(p), p.seq++).catch(() => null);
        this.waitUntil = this.now() + Math.min(250, this.now() - from); // no rush when it is keeping up
        if (typeof r?.text !== 'string') {
            this.stream = null;
            if (p.tried > 0)
                p.tried = 0;
            return;
        }
        if (p.tried >= 0)
            p.tried = secs;
        if (p.done || !r.text)
            return;
        p.text = r.text;
        if (!this.ended)
            this.onText(this.text());
    }
    async careful(p) {
        try {
            p.text = p.peak < SILENCE ? '' : String((await this.ask(p.chunks, false)).text || '').trim();
            p.done = true;
            p.chunks = [];
            p.loud = [];
            if (!this.ended)
                this.onText(this.text());
        }
        catch (err) {
            p.fails++;
            this.waitUntil = this.now() + 1000;
            throw err;
        }
    }
    // Stop, wait for the last pieces, and return the final text. If the server fails, the guesses are kept; it only
    // throws when there would be nothing to show.
    async finish() {
        this.ended = true;
        await this.asking?.catch(() => { });
        let failed = null;
        for (const p of this.pieces)
            if (!p.done) {
                p.tried = -1;
                try {
                    await this.careful(p);
                }
                catch (err) {
                    failed = err;
                }
            }
        const text = this.text();
        if (failed && !text)
            throw failed;
        return { text, incomplete: !!failed };
    }
    cancel() { this.ended = true; this.pieces = []; }
}
