// Generated from src/parakeet.ts by npm run build. Edit the TypeScript source.
// The Parakeet speech engine for dictation (optional, installed by bin/install-parakeet.sh). Nimbus keeps one small helper
// running with the model loaded and passes it audio over a pipe: no network port, nothing written to disk.
import { spawn } from 'node:child_process';
// The languages Parakeet v3 knows. It can't be told which one to expect.
const LANGS = new Set('bg cs da de el en es et fi fr hr hu it lt lv mt nl pl pt ro ru sk sl sv uk'.split(' '));
export const parakeetSpeaks = (lang) => LANGS.has(lang || 'en'); // '' is English; 'auto' is left to Whisper
// Parakeet sometimes gives up on a clip, mostly with other voices around: it returns nothing, or a few words for a long
// stretch of talking. True when that seems to have happened, so the clip can go to Whisper instead.
export function looksMissed(pcm, text) {
    const FRAME = 800, loud = []; // 50 ms
    for (let i = 0; i + FRAME * 2 <= pcm.length; i += FRAME * 2) {
        let s = 0;
        for (let j = 0; j < FRAME; j += 4)
            s += (pcm.readInt16LE(i + j * 2) / 32768) ** 2;
        loud.push(Math.sqrt(s / (FRAME / 4)));
    }
    const over = Math.max(0.006, loud.reduce((a, b) => Math.max(a, b), 0) * 0.12);
    const secs = loud.filter((l) => l >= over).length / 20, words = countWords(text);
    return words ? secs >= 3 && words < secs * 0.8 : secs >= 0.5;
}
export const countWords = (t) => t.split(/\s+/).filter(Boolean).length;
export class Parakeet {
    bin;
    model;
    threads;
    proc = null;
    jobs = [];
    fails = 0;
    wanted = false;
    retry = null;
    ready = false;
    constructor(bin, model, threads) {
        this.bin = bin;
        this.model = model;
        this.threads = threads;
    }
    start() {
        this.wanted = true;
        if (this.proc)
            return;
        clearTimeout(this.retry);
        const p = this.proc = spawn(this.bin, [this.model, String(this.threads)], { stdio: ['pipe', 'pipe', 'ignore'] });
        let buf = '';
        p.stdout.setEncoding('utf8');
        p.stdout.on('data', (d) => {
            buf += d;
            for (let i; (i = buf.indexOf('\n')) >= 0;) {
                const line = buf.slice(0, i);
                buf = buf.slice(i + 1);
                if (!this.ready) {
                    this.ready = line === 'ready';
                    continue;
                }
                const j = this.jobs.shift();
                if (!j)
                    continue;
                clearTimeout(j.timer);
                this.fails = 0;
                if (line[0] === '+')
                    j.ok(line.slice(1).trim());
                else
                    j.bad(new Error('Parakeet couldn’t read that clip'));
            }
        });
        p.stdin.on('error', () => { }); // it went away; 'close' deals with that
        p.on('error', () => { });
        p.on('close', () => {
            this.proc = null;
            this.ready = false;
            for (const j of this.jobs.splice(0)) {
                clearTimeout(j.timer);
                j.bad(new Error('Parakeet stopped'));
            }
            if (this.wanted && ++this.fails <= 5) {
                this.retry = setTimeout(() => this.start(), 3000 * this.fails);
                this.retry.unref();
            }
        });
    }
    stop() { this.wanted = false; clearTimeout(this.retry); this.fails = 0; this.proc?.kill(); }
    // 16 kHz mono 16-bit audio in, text out. A helper that hangs is restarted.
    transcribe(pcm, ms = 30_000) {
        if (!this.ready)
            return Promise.reject(new Error('Parakeet isn’t running'));
        return new Promise((ok, bad) => {
            const proc = this.proc, timer = setTimeout(() => proc.kill('SIGKILL'), ms);
            this.jobs.push({ ok, bad, timer });
            const n = Buffer.alloc(4);
            n.writeUInt32LE(pcm.length);
            proc.stdin.write(n);
            proc.stdin.write(pcm);
        });
    }
}
