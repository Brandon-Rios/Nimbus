// Generated from src/listen.ts by npm run build. Edit the TypeScript source.
// Live words while you dictate (optional, installed by bin/install-live-words.sh). A small streaming model hears each bit
// of sound once and carries on from there; the main speech engine still writes the final text after every pause.
// The helper starts when a dictation does and stops after ten quiet minutes, which gives its memory back.
import { spawn } from 'node:child_process';
export class Listener {
    cmd;
    idleMs;
    proc = null;
    jobs = [];
    ready = null;
    id = '';
    seq = 0;
    used = 0;
    idle = null;
    fails = 0;
    constructor(cmd, idleMs = 600_000) {
        this.cmd = cmd;
        this.idleMs = idleMs;
    }
    start() {
        this.rest();
        if (this.ready)
            return this.ready;
        const p = this.proc = spawn(this.cmd[0], this.cmd.slice(1), { stdio: ['pipe', 'pipe', 'ignore'] });
        this.id = '';
        const ready = this.ready = new Promise((ok, bad) => {
            let buf = '', up = false;
            const slow = setTimeout(() => p.kill('SIGKILL'), 30_000);
            p.stdout.setEncoding('utf8');
            p.stdout.on('data', (d) => {
                buf += d;
                for (let i; (i = buf.indexOf('\n')) >= 0;) {
                    let m;
                    const line = buf.slice(0, i);
                    buf = buf.slice(i + 1);
                    try {
                        m = JSON.parse(line);
                    }
                    catch {
                        continue;
                    } // the engine's own chatter
                    if (m.ready) {
                        up = true;
                        clearTimeout(slow);
                        ok();
                        continue;
                    }
                    const j = this.proc === p ? this.jobs.shift() : null;
                    if (!j)
                        continue;
                    clearTimeout(j.timer);
                    if (m.error)
                        j.bad(new Error(m.error));
                    else {
                        this.fails = 0;
                        j.ok(String(m.text || ''));
                    }
                }
            });
            p.stdin.on('error', () => { });
            p.on('error', () => { }); // 'close' deals with both
            p.on('close', () => {
                clearTimeout(slow);
                if (this.proc === p) {
                    if (!up)
                        this.fails++;
                    this.forget();
                }
                bad(new Error('Live words didn’t start'));
            });
        });
        ready.catch(() => { });
        return ready;
    }
    // Forgotten at once, not when it has exited: the next dictation must not talk to a helper that is on its way out.
    stop() { clearTimeout(this.idle); const p = this.proc; this.forget(); p?.kill(); }
    forget() {
        this.proc = this.ready = null;
        this.id = '';
        for (const j of this.jobs.splice(0)) {
            clearTimeout(j.timer);
            j.bad(new Error('Live words stopped'));
        }
    }
    rest() { clearTimeout(this.idle); this.idle = setTimeout(() => this.stop(), this.idleMs); this.idle.unref(); }
    send(kind, data) {
        return new Promise((ok, bad) => {
            const p = this.proc;
            if (!p)
                return bad(new Error('Live words stopped'));
            this.jobs.push({ ok, bad, timer: setTimeout(() => p.kill('SIGKILL'), 10_000) }); // stuck
            const head = Buffer.alloc(5);
            head[0] = kind;
            head.writeUInt32LE(data.length, 1);
            p.stdin.write(head);
            p.stdin.write(data);
        });
    }
    // The next bit of sound of a piece. id is "dictation.piece" and seq counts its bits from 0. Resolves all the words of the
    // piece so far, or null when it can't follow: another device is dictating, a bit is missing, or the helper is broken.
    async hear(id, seq, pcm, words = []) {
        if (this.fails >= 3)
            return null;
        const mine = id.split('.')[0] === this.id.split('.')[0];
        if (!mine && this.id && Date.now() - this.used < 1500)
            return null; // short, so dictating twice in a row works
        try {
            await this.start();
            if (seq === 0) {
                this.id = id;
                this.seq = 0;
                this.used = Date.now();
                this.send(1, Buffer.from(JSON.stringify({ words }))).catch(() => { });
            }
            else if (id !== this.id || seq !== this.seq)
                return null;
            this.seq++;
            this.used = Date.now();
            return await this.send(2, pcm);
        }
        catch {
            return null;
        }
    }
}
