// Generated from src/live.ts by npm run build. Edit the TypeScript source.
// Live mode: talk with a bot like on a call. The browser listens all the time (public/live.ts) and sends what was said;
// a small fast model that stays running decides whether to answer, wait or hand work to the bot, and its words go back
// sentence by sentence. The bot's work is an ordinary run in the chat, with its usual tools and approvals.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { q, getSetting, localOnly, parseBot, botDir } from './db.js';
import { addMessage, runBot, steerQueued, stopRun, modelEnv, CLAUDE_BIN } from './runner.js';
import { activeLocalUrl, hostModel } from './localhost.js';
import { onFeature } from './features.js';
import { broadcast } from './events.js';
import { redact } from './redact.js';
import { saveUpload, addVersion, uploadPath } from './files.js';
import { threadBot, threadRow, autoTitle } from './threads.js';
import { TalkParser, livePrompt, data } from './livetalk.js';
const MAX_CALLS = 3, MAX_TASKS = 2, GONE_MS = 30_000, IDLE_MS = 20 * 60_000, TURN_MS = 45_000, CUT_MS = 5000, FRESH_AFTER = 120, MAX_FRAMES = 3;
const calls = new Map();
const notes = new Map(); // thread -> what was said live since the bot last worked there
// What was said in a call, for the bot's next message in that chat (it has its own conversation and wasn't listening).
export function takeLiveNotes(thread) {
    const n = notes.get(thread);
    notes.delete(thread);
    return n ? `(Before this message, you and the user talked in a live call. What was said:\n${data('CALL', n, 6000)}\n)\n\n` : '';
}
class Call {
    thread;
    botId;
    id = randomBytes(12).toString('hex');
    proc = null;
    res = null;
    gone = null;
    late = null;
    poll;
    turn = null;
    last = null; // the newest finished one: it may still be being spoken
    missed = ''; // where the voice was cut off, for the model
    unsent = []; // while the page reconnects
    next = null;
    news = []; // for the user, told when nobody is talking
    held = ''; // said, but not finished
    work = [];
    lines = []; // this call, for the bot's prompt and for a fresh model
    n = 0;
    turns = 0;
    used = Date.now();
    blind = false;
    talking = false;
    closed = false;
    constructor(thread, botId) {
        this.thread = thread;
        this.botId = botId;
        this.boot();
        this.waitForApp();
        this.poll = setInterval(() => this.watch(), 1000);
        this.poll.unref();
    }
    get bot() { return parseBot(q('SELECT * FROM bots WHERE id=?').get(this.botId)); }
    // ---------- the model ----------
    boot() {
        const bot = this.bot, local = localOnly() || bot.provider === 'local', url = local ? activeLocalUrl() : null;
        const model = url ? hostModel(url, bot.model) : 'haiku';
        const env = modelEnv('live-' + this.id, false, local, model); // throws when only local models may be used and none answers
        let memory = '';
        try {
            memory = fs.readFileSync(path.join(botDir(this.botId), 'MEMORY.md'), 'utf8');
        }
        catch { }
        const chat = q("SELECT author, body FROM messages WHERE thread=? AND kind='text' ORDER BY id DESC LIMIT 14").all(this.thread).reverse()
            .map((m) => `${m.author === 'user' ? 'User' : bot.name}: ${String(m.body).slice(0, 700)}`).join('\n');
        const p = this.proc = spawn(CLAUDE_BIN, ['-p', '--model', model, '--tools', '', '--no-session-persistence', '--strict-mcp-config', '--settings', '{"alwaysThinkingEnabled":false}',
            '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
            '--system-prompt', livePrompt({ name: bot.name, role: bot.role, instructions: bot.instructions, memory: redact(memory), chat: redact(chat), lang: getSetting('reply_lang') || '' })], { cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: process.env.PATH, HOME: os.homedir(), LANG: process.env.LANG || 'C.UTF-8', MAX_THINKING_TOKENS: '0', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', ...env } });
        this.turns = 0;
        let buf = '', parser = new TalkParser();
        p.stdin.on('error', () => { });
        p.on('error', () => { });
        p.stdout.setEncoding('utf8');
        p.stdout.on('data', (d) => {
            if (this.proc !== p)
                return;
            buf += d;
            for (let i; (i = buf.indexOf('\n')) >= 0;) {
                const line = buf.slice(0, i);
                buf = buf.slice(i + 1);
                let j;
                try {
                    j = JSON.parse(line);
                }
                catch {
                    continue;
                }
                const piece = j.type === 'stream_event' && j.event?.type === 'content_block_delta' && j.event.delta?.type === 'text_delta' ? String(j.event.delta.text) : '';
                if (piece)
                    for (const e of parser.push(piece))
                        this.on(e);
                if (j.type === 'result') {
                    for (const e of parser.end())
                        this.on(e);
                    parser = new TalkParser();
                    this.finished(!!j.is_error, String(j.result || ''));
                }
            }
        });
        p.on('close', () => { if (this.proc !== p)
            return; this.proc = null; if (this.turn)
            this.finished(true, 'The live model stopped'); });
    }
    write(o) { this.proc?.stdin?.write(JSON.stringify(o) + '\n'); }
    start(t) {
        if (this.closed)
            return;
        try {
            if (!this.proc || this.turns >= FRESH_AFTER) {
                const old = this.proc;
                this.proc = null;
                old?.kill();
                this.boot();
            }
        }
        catch (e) {
            this.send('problem', { text: e.message });
            return;
        }
        this.turn = t;
        this.turns++;
        const frames = this.blind ? [] : t.frames, status = this.status();
        const missed = this.missed;
        this.missed = '';
        const text = [status && `(${status})`, missed, t.note, t.from === 'user' && `User: ${t.text}`].filter(Boolean).join('\n');
        this.write({ type: 'user', message: { role: 'user', content: [...frames.map((f) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f } })), { type: 'text', text }] } });
        this.limit(t, TURN_MS);
        this.send('turn', { turn: t.n, from: t.from, text: t.text });
    }
    // A model that doesn't answer in time is replaced by a fresh one, which gets the chat so far.
    limit(t, ms) {
        if (this.late)
            clearTimeout(this.late);
        this.late = setTimeout(() => { if (this.turn === t) {
            const p = this.proc;
            this.proc = null;
            p?.kill();
            this.finished(true, 'The live model took too long');
        } }, ms);
        this.late.unref();
    }
    cut() { const t = this.turn; if (t && !t.cut) {
        t.cut = true;
        this.limit(t, CUT_MS);
        this.write({ type: 'control_request', request_id: 'cut-' + t.n, request: { subtype: 'interrupt' } });
    } }
    on(e) {
        const t = this.turn;
        if (!t || t.cut)
            return;
        if ('say' in e) {
            if (t.quiet)
                return;
            this.settle(t);
            const text = redact(e.say);
            t.said += (t.said ? ' ' : '') + text;
            return this.send('say', { turn: t.n, text });
        }
        if (e.act === 'wait' || e.act === 'ignore') {
            if (!t.said && !t.tasks)
                t.quiet = e.act;
            return;
        }
        // Only something the user said can start, change or stop work: never a picture or a result.
        if (t.from !== 'user' || t.quiet)
            return;
        if (!('text' in e)) {
            this.settle(t);
            for (const w of this.work)
                stopRun(w.run);
            return this.send('work', { stopped: true });
        }
        if (t.tasks++ >= MAX_TASKS)
            return;
        this.settle(t);
        this.hand(t, e.text, e.act === 'update');
    }
    finished(error, why) {
        const t = this.turn;
        this.turn = null;
        if (this.late)
            clearTimeout(this.late);
        if (!t)
            return;
        this.last = t;
        if (error && !t.cut && !t.said) {
            if (t.frames.length && !this.blind && !t.retried) { // a model that can't see: go on without pictures
                this.blind = true;
                this.send('blind', {});
                t.retried = true;
                const p = this.proc;
                this.proc = null;
                p?.kill();
                return this.start(t);
            }
            if (t.from === 'user' && !this.next)
                this.settle(t);
            this.send('problem', { text: redact(why).slice(0, 300) || 'The live model didn’t answer' });
        }
        if (t.cut && t.from === 'user' && !t.settled)
            this.held = t.text; // they went on talking: it belongs to what comes next
        if (t.quiet === 'wait')
            this.held = t.text;
        if (t.said) {
            addMessage(this.thread, this.botId, 'text', t.said + (t.cut ? ' —' : ''));
            this.note(`${this.bot.name}: ${t.said}`);
        }
        this.send('done', { turn: t.n, quiet: t.quiet, cut: t.cut });
        this.go();
    }
    go() {
        if (this.turn || this.closed)
            return;
        if (this.next) {
            const t = this.next;
            this.next = null;
            return this.start(t);
        }
        if (this.news.length && !this.talking && !this.held)
            this.start(this.make('app', '', this.news.splice(0).map((x) => x.note).join('\n')));
    }
    make(from, text, note = '', frames = []) {
        return { n: ++this.n, from, text, note, frames, said: '', missed: false, settled: false, tasks: 0, cut: false, quiet: '', msgId: null };
    }
    note(line) { this.lines.push(line); if (this.lines.length > 60)
        this.lines.shift(); notes.set(this.thread, ((notes.get(this.thread) || '') + '\n' + line).slice(-6000).trim()); }
    // The bot is answering: what the user said becomes a message in the chat.
    settle(t) {
        if (t.settled || t.from !== 'user')
            return;
        t.settled = true;
        t.msgId = Number(addMessage(this.thread, 'user', 'text', t.text).id);
        autoTitle(this.thread, t.text);
        this.note(`User: ${t.text}`);
    }
    // ---------- work for the bot ----------
    hand(t, what, update) {
        let files = '';
        if (t.frames.length) {
            const f = addVersion(this.thread, saveUpload(`live-view-${this.id.slice(0, 4)}-${t.n}.jpg`, Buffer.from(t.frames.at(-1), 'base64'), { type: 'image/jpeg' }), 'user:0');
            files = `\n\nAttached files (open them with the Read tool; what the user's camera or screen showed):\n- ${uploadPath(f)} (${f.type}, ${f.size} bytes)`;
            q('UPDATE messages SET files=? WHERE id=?').run(JSON.stringify([f]), t.msgId);
            broadcast('message_update', q('SELECT * FROM messages WHERE id=?').get(t.msgId));
        }
        notes.delete(this.thread);
        const prompt = `${t.text}\n\n(Said in a live call, so words may be misheard. What to do: ${what}\nThe call so far, for context:\n${data('CALL', this.lines.slice(-12).join('\n'), 4000)}\nYour reply is read by the voice assistant and told to the user in a sentence or two: put the result first, and keep it short.)${files}`;
        const first = t.tasks === 1, busy = this.work.some((w) => q('SELECT status FROM runs WHERE id=?').get(w.run)?.status === 'running');
        const run = runBot({ botId: this.botId, thread: this.thread, prompt, msgId: first ? t.msgId : null, msgText: first ? t.text : '', source: 'user' });
        if (update && busy && first && t.msgId && steerQueued(t.msgId))
            return this.send('work', { updated: what });
        this.work.push({ run, what, asked: new Set() });
        this.send('work', { run, what });
    }
    step(w) {
        const row = q("SELECT body FROM messages WHERE run_id=? AND kind='trace' ORDER BY id DESC LIMIT 1").get(w.run);
        try {
            return String(JSON.parse(row.body).steps.at(-1)?.text || '').slice(0, 160);
        }
        catch {
            return '';
        }
    }
    status() {
        return this.work.map((w) => { const s = this.step(w); return `Work going on: ${w.what.slice(0, 200)}${s ? `. Its latest step: ${redact(s)}` : ''}`; }).join('\n');
    }
    watch() {
        if (Date.now() - this.used > IDLE_MS && !this.work.length)
            return this.end('Ended after 20 quiet minutes');
        for (const w of [...this.work]) {
            const r = q('SELECT status, fail_reason FROM runs WHERE id=?').get(w.run);
            for (const a of q("SELECT id, tool FROM approvals WHERE run_id=? AND status='pending'").all(w.run))
                if (!w.asked.has(a.id)) {
                    w.asked.add(a.id);
                    this.send('approval', { id: a.id });
                    this.news.push({ note: `(The work "${w.what.slice(0, 200)}" needs the user's approval before its next step (${a.tool}). Tell them to look at it on the screen.)` });
                }
            if (r && ['running', 'queued'].includes(r.status))
                continue;
            this.work.splice(this.work.indexOf(w), 1);
            this.send('work', { run: w.run, ended: r?.status || 'stopped' });
            if (!r || r.status === 'merged' || r.status === 'stopped')
                continue;
            const reply = q("SELECT body FROM messages WHERE run_id=? AND kind IN ('text','error','quiet') ORDER BY id DESC LIMIT 1").get(w.run)?.body || r.fail_reason || '';
            this.lines.push(`(Result: ${String(reply).slice(0, 600)})`);
            this.news.push({ note: `(The work "${w.what.slice(0, 200)}" ${r.status === 'done' ? 'is finished' : 'failed'}. Tell the user the outcome in one or two sentences; the full text is in the chat.)\n${data('RESULT', reply, 5000)}` });
        }
        if (this.news.length)
            this.go();
    }
    // ---------- from the browser ----------
    hear(o) {
        this.used = Date.now();
        this.talking = false;
        const text = redact(String(o.text || '').trim().slice(0, 8000)), frames = pictures(o.frames);
        this.hush(o.heard);
        const before = this.next?.text || (this.turn?.from === 'user' && !this.turn.settled ? this.turn.text : this.held);
        if (this.turn && this.turn.from === 'user' && !this.turn.settled)
            this.turn.settled = true; // carried over below, so it isn't kept twice
        this.held = '';
        const all = [before, text].filter(Boolean).join(' ');
        if (!all)
            return this.go();
        this.next = this.make('user', all, o.nudge ? '(They have gone quiet. Answer what they said so far; don’t write [wait].)' : '', frames);
        this.go();
    }
    // Something changed in the picture while nobody was talking. The model may say something, or nothing.
    look(frames) {
        const f = pictures(frames);
        if (!f.length || this.turn || this.next || this.held || this.talking || this.blind)
            return false;
        this.start(this.make('look', '', '(The user asked you to keep an eye on the picture. It changed; this is it now. Speak only if it matters to what they are doing or asked you to watch for. Otherwise write [ignore].)', f));
        return true;
    }
    // The user started talking. heard: how much of the answer had been spoken out loud by then.
    hush(heard, talking = false) {
        this.used = Date.now();
        if (talking)
            this.talking = true;
        const t = this.turn || this.last;
        // The model writes much faster than the voice speaks, so it has to be told how far the voice got.
        if (typeof heard === 'string' && t && !t.missed) {
            t.missed = true;
            const got = redact(heard.trim().slice(-300));
            this.missed = got ? `(They interrupted you. They only heard up to: "${got}")` : '(They started talking before you were heard, so they didn’t hear your last answer.)';
            if (t.from === 'app' && !got)
                this.news.unshift({ note: t.note || '' }); // tell them after this
        }
        this.cut();
    }
    quiet() { this.talking = false; this.go(); }
    // ---------- the open page ----------
    attach(res) {
        if (this.gone)
            clearTimeout(this.gone);
        this.res?.end();
        this.res = res;
        res.on('close', () => { if (this.res === res) {
            this.res = null;
            this.waitForApp();
        } });
        this.send('ready', { work: this.work.map((w) => ({ run: w.run, what: w.what })), blind: this.blind });
        for (const e of this.unsent.splice(0))
            res.write(e);
    }
    waitForApp() { if (this.gone)
        clearTimeout(this.gone); if (!this.closed) {
        this.gone = setTimeout(() => this.end(), GONE_MS);
        this.gone.unref();
    } }
    send(type, d) {
        const e = `event: ${type}\ndata: ${JSON.stringify(d)}\n\n`;
        if (this.res)
            this.res.write(e);
        else if (this.unsent.length < 100)
            this.unsent.push(e);
    }
    // Work that is going on carries on in the chat.
    end(why = '') {
        if (this.closed)
            return;
        this.closed = true;
        clearInterval(this.poll);
        for (const t of [this.gone, this.late])
            if (t)
                clearTimeout(t);
        this.send('end', { why });
        this.res?.end();
        this.res = null;
        const p = this.proc;
        this.proc = null;
        p?.kill();
        calls.delete(this.id);
    }
}
const pictures = (v) => (Array.isArray(v) ? v : []).map(String).filter((s) => s.length < 1_500_000 && /^\/9j\/[A-Za-z0-9+/=]+$/.test(s)).slice(-MAX_FRAMES); // JPEG only
export function registerLive(route, { json, body, hiddenThread }) {
    const call = (p) => { const c = calls.get(p.id); if (!c)
        throw Object.assign(new Error('This call has ended'), { status: 404 }); return c; };
    const on = (method, at, fn) => route(method, at, async (req, res, p) => {
        try {
            await fn(req, res, p);
        }
        catch (e) {
            if (!res.headersSent)
                json(res, e.status || 503, { error: e.message });
        }
    });
    on('POST', '/api/live', async (req, res) => {
        const thread = String((await body(req)).thread || ''), botId = Number(threadBot(thread)), bot = botId && q('SELECT * FROM bots WHERE id=?').get(botId);
        if (!bot || hiddenThread(thread) || Number(bot.hidden) || threadRow(thread)?.kind === 'inbox')
            return json(res, 400, { error: 'Live mode works in a bot’s chat' });
        for (const c of calls.values())
            if (c.thread === thread)
                c.end('Live mode was opened somewhere else');
        if (calls.size >= MAX_CALLS)
            return json(res, 429, { error: 'Three live calls are already going on. End one first.' });
        const c = new Call(thread, botId);
        calls.set(c.id, c);
        json(res, 200, { id: c.id });
    });
    on('GET', '/api/live/:id/events', (req, res, p) => {
        const c = call(p);
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
        res.write('retry: 1000\n\n');
        c.attach(res);
    });
    on('POST', '/api/live/:id/say', async (req, res, p) => { const b = await body(req, 6e6); call(p).hear(b); json(res, 200, { ok: true }); });
    on('POST', '/api/live/:id/look', async (req, res, p) => { const b = await body(req, 6e6); json(res, 200, { looking: call(p).look(b.frames) }); });
    on('POST', '/api/live/:id/hush', async (req, res, p) => { const b = await body(req); call(p).hush(b.heard, true); json(res, 200, { ok: true }); });
    on('POST', '/api/live/:id/quiet', (req, res, p) => { call(p).quiet(); json(res, 200, { ok: true }); });
    on('POST', '/api/live/:id/end', (req, res, p) => { calls.get(p.id)?.end(); json(res, 200, { ok: true }); });
    onFeature((id, isOn) => { if (id === 'voice' && !isOn)
        for (const c of [...calls.values()])
            c.end('Voice was switched off'); });
    process.on('exit', () => { for (const c of calls.values())
        c.end(); });
}
