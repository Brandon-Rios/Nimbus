#!/usr/bin/env node
// Generated from src/bin/nimbus-tui.mts by npm run build. Edit the TypeScript source.
// Nimbus in the terminal: bots on the left, the chat with the selected bot, and the approvals you owe.
// Talks to the running server over its normal API (the same as the web app), so nothing is stored here.
//   node bin/nimbus-tui.mjs                 (NIMBUS_URL defaults to http://127.0.0.1:8787)
//   NIMBUS_EMAIL / NIMBUS_PASSWORD skip the prompts.
// Keys: Tab / Shift+Tab switch bot · type and Enter to send · Ctrl+A approvals (y allow, n deny, Esc back)
//       Ctrl+L redraw · Ctrl+C quit.
import readline from 'node:readline';
import process from 'node:process';
const BASE = (process.env.NIMBUS_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const ESC = '\x1b[', out = (s) => process.stdout.write(s);
const C = { dim: `${ESC}2m`, bold: `${ESC}1m`, inv: `${ESC}7m`, reset: `${ESC}0m`, green: `${ESC}32m`, yellow: `${ESC}33m`, red: `${ESC}31m`, cyan: `${ESC}36m` };
const LEFT = 26;
let cookie = '';
const api = async (method, p, body) => {
    const r = await fetch(BASE + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok)
        throw new Error(j.error || `HTTP ${r.status}`);
    return j;
};
async function login() {
    let email = process.env.NIMBUS_EMAIL || '', password = process.env.NIMBUS_PASSWORD || '';
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const ask = (q) => new Promise((r) => rl.question(q, r));
    const methods = await api('GET', '/api/auth-methods').catch(() => ({}));
    if (methods.accounts && !email)
        email = (await ask('Email: ')).trim();
    if (!password) {
        Object.assign(rl, { _writeToOutput() { } });
        out('Password: ');
        password = await ask('');
        out('\n');
    }
    rl.close();
    const r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.mfa)
        throw new Error(j.mfa ? 'This account uses a 2-step code. Sign in on the web for now.' : (j.error || `Sign-in failed (${r.status})`));
    cookie = (r.headers.get('set-cookie') || '').split(';')[0];
}
const S = { state: null, bot: 0, msgs: [], input: '', mode: 'chat', sel: 0, note: '', busy: false, quit: false };
const bots = () => S.state?.bots || [];
const approvals = () => S.state?.approvals || [];
const threadKey = () => (bots()[S.bot] ? `bot:${bots()[S.bot].id}` : '');
const botName = (id) => bots().find((b) => b.id === Number(id))?.name || 'you';
const statusDot = (b) => b.status.state === 'waiting' ? `${C.yellow}◐${C.reset}` : b.status.state === 'idle' ? `${C.dim}○${C.reset}` : `${C.green}●${C.reset}`;
const clip = (s, n) => { s = String(s); return s.length > n ? s.slice(0, Math.max(0, n - 1)) + '…' : s; };
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - visible(s)));
const visible = (s) => s.replace(/\x1b\[[0-9;]*m/g, '').length;
async function refreshState() { S.state = await api('GET', '/api/state'); }
async function refreshChat() {
    const key = threadKey();
    if (!key)
        return;
    S.msgs = await api('GET', `/api/threads/${encodeURIComponent(key)}/messages`);
}
let timer = null;
const schedule = () => { clearTimeout(timer); timer = setTimeout(() => refreshAll().catch(() => { }), 150); };
async function refreshAll() { await refreshState(); await refreshChat(); draw(); }
// Wrap a message body to the chat width, keeping the first lines only so the input line stays visible.
function wrap(text, width, maxLines) {
    const lines = [];
    for (const raw of String(text).split('\n')) {
        let line = raw;
        while (visible(line) > width) {
            lines.push(line.slice(0, width));
            line = line.slice(width);
        }
        lines.push(line);
    }
    return lines.slice(0, maxLines);
}
function draw() {
    const cols = process.stdout.columns || 80, rows = process.stdout.rows || 24;
    const chatW = cols - LEFT - 3, bodyH = rows - 3;
    const frame = [];
    const b = bots()[S.bot];
    const left = [`${C.bold}NIMBUS${C.reset}`, ''];
    bots().forEach((x, i) => left.push((i === S.bot && S.mode === 'chat' ? C.inv : '') + ` ${statusDot(x)} ${clip(x.name, LEFT - 5)}` + C.reset));
    left.push('', `${C.dim}${approvals().length} waiting on you${C.reset}`);
    const right = [];
    if (S.mode === 'approvals') {
        right.push(`${C.bold}Waiting on you${C.reset}  ${C.dim}(y allow · n deny · Esc back)${C.reset}`, '');
        if (!approvals().length)
            right.push(`${C.dim}Nothing waiting.${C.reset}`);
        approvals().forEach((a, i) => {
            right.push((i === S.sel ? C.inv : '') + clip(`${botName(a.bot_id)} wants: ${a.tool} ${JSON.stringify(a.input).slice(0, 200)}`, chatW) + C.reset);
        });
    }
    else if (b) {
        right.push(`${C.bold}${clip(b.name, chatW)}${C.reset} ${C.dim}${clip(b.status.label, chatW - b.name.length - 2)}${C.reset}`, '');
        const lines = [];
        for (const m of S.msgs) {
            const who = m.kind === 'note' ? 'note' : botName(m.author);
            const head = `${C.cyan}${who}${C.reset} ${C.dim}${new Date(m.created_at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${C.reset}`;
            lines.push(head, ...wrap(m.body, chatW, 12).map((l) => ' ' + l));
        }
        right.push(...lines.slice(-(bodyH - 2)));
    }
    else
        right.push(`${C.dim}No bots yet. Create one on the web.${C.reset}`);
    for (let i = 0; i < bodyH; i++) {
        const l = pad(left[i] || '', LEFT);
        frame.push(`${l}${C.dim}│${C.reset} ${pad(right[i] || '', chatW)}`);
    }
    const bar = S.note ? `${C.yellow}${S.note}${C.reset}` : `${C.dim}Tab bots · Ctrl+A approvals · Ctrl+L redraw · Ctrl+C quit${C.reset}`;
    frame.push(C.dim + '─'.repeat(cols) + C.reset);
    frame.push(`${C.bold}›${C.reset} ${clip(S.input, cols - 4)}`);
    frame.push(bar);
    out(`${ESC}H${ESC}2J` + frame.join('\n'));
    out(`${ESC}${rows};${Math.min(cols, 3 + visible(S.input))}H`);
}
async function send(text) {
    const key = threadKey();
    if (!key || !text.trim())
        return;
    S.note = '';
    try {
        await api('POST', `/api/threads/${encodeURIComponent(key)}/messages`, { text });
    }
    catch (e) {
        S.note = e.message;
    }
    schedule();
}
async function decide(a, decision) {
    try {
        await api('POST', `/api/approvals/${a.id}`, { decision });
        S.note = decision === 'approve' ? 'Allowed' : 'Denied';
    }
    catch (e) {
        S.note = e.message;
    }
    schedule();
}
function onKey(str, key) {
    key = key || {};
    if (key.ctrl && key.name === 'c') {
        S.quit = true;
        return;
    }
    if (key.ctrl && key.name === 'l')
        return draw();
    if (key.ctrl && key.name === 'a') {
        S.mode = S.mode === 'approvals' ? 'chat' : 'approvals';
        S.sel = 0;
        return draw();
    }
    if (S.mode === 'approvals') {
        const a = approvals()[S.sel];
        if (key.name === 'escape')
            S.mode = 'chat';
        else if (key.name === 'up' && S.sel > 0)
            S.sel--;
        else if (key.name === 'down' && S.sel < approvals().length - 1)
            S.sel++;
        else if (a && str === 'y')
            decide(a, 'approve');
        else if (a && str === 'n')
            decide(a, 'reject');
        return draw();
    }
    if (key.name === 'tab') {
        const n = bots().length;
        if (n)
            S.bot = key.shift ? (S.bot + n - 1) % n : (S.bot + 1) % n;
        S.note = '';
        S.msgs = [];
        refreshChat().then(draw).catch(() => { });
        return draw();
    }
    if (key.name === 'return') {
        const t = S.input;
        S.input = '';
        send(t);
        return draw();
    }
    if (key.name === 'backspace')
        S.input = S.input.slice(0, -1);
    else if (str && !key.ctrl && !key.meta && str >= ' ')
        S.input += str;
    draw();
}
async function main() {
    try {
        await login();
    }
    catch (e) {
        console.error(e.message);
        process.exit(1);
    }
    out(`${ESC}?1049h${ESC}?25h`);
    const cleanup = () => { out(`${ESC}?1049l${C.reset}`); process.exit(0); };
    process.on('exit', () => out(`${ESC}?1049l`));
    process.stdout.on('resize', draw);
    readline.emitKeypressEvents(process.stdin);
    if (process.stdin.isTTY)
        process.stdin.setRawMode(true);
    process.stdin.on('keypress', (s, k) => { onKey(s, k); if (S.quit)
        cleanup(); });
    await refreshAll();
    // Live updates: any server event refreshes the state and the open chat (a short wait keeps bursts to one redraw).
    const es = await fetch(BASE + '/api/events', { headers: { cookie } });
    const reader = es.body.getReader();
    const dec = new TextDecoder();
    (async () => {
        for (;;) {
            const { value, done } = await reader.read();
            if (done)
                break;
            if (dec.decode(value).includes('event:'))
                schedule();
        }
    })();
    setInterval(() => refreshAll().catch(() => { }), 15000).unref();
}
main();
