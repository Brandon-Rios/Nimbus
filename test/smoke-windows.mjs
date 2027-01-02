// Generated from src/test/smoke-windows.mts by npm run build. Edit the TypeScript source.
// Browser test for floating windows (public/windows.js): opens every section and several chats, and moves, resizes,
// minimizes, moves out and restores them with real mouse input. Run: npm run smoke (needs Chrome; makes no Claude calls)
// SHOTS=<folder> saves pictures.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = process.env.CHROME || path.join(os.homedir(), '.cache/ms-playwright/chromium-1254/chrome-linux64/chrome');
const PORT = 8798, DEBUG_PORT = 9338, BASE = `http://127.0.0.1:${PORT}`, PW = 'smoke-' + process.pid;
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-win-' + n)), DATA = tmp('data-'), CODE = tmp('code-'), profile = tmp('chrome-');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_CODE_DIR: CODE, NIMBUS_PREVIEW_PORT: '8974', NIMBUS_TRUSTED_PROXIES: '', NIMBUS_UPDATE_CHECK: 'off', NIMBUS_EARLY_START: '0', CLAUDE_BIN: '/bin/false' } });
let log = '';
srv.stdout.on('data', (d) => { log += d; });
srv.stderr.on('data', (d) => { log += d; });
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
let failed = 0, passed = 0;
const check = (name, ok, why = '') => { if (ok) {
    passed++;
    console.log('  ok  ', name);
}
else {
    failed++;
    console.log('  FAIL', name, why);
} };
async function attach(url) {
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener('open', r));
    let id = 0;
    const wait = new Map(), errors = [], dialogs = [];
    ws.addEventListener('message', (e) => { const m = JSON.parse(String(e.data)); if (m.id) {
        wait.get(m.id)?.(m);
        wait.delete(m.id);
    }
    else if (m.method === 'Page.javascriptDialogOpening') {
        dialogs.push(m.params.type + ': ' + m.params.message);
        void send('Page.handleJavaScriptDialog', { accept: true }).catch(() => { });
    }
    else if (m.method === 'Runtime.exceptionThrown')
        errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
    const send = (method, params = {}) => new Promise((r, no) => { const i = ++id, t = setTimeout(() => no(new Error('no answer to ' + method + ' ' + JSON.stringify(params).slice(0, 160))), 10000); wait.set(i, (m) => { clearTimeout(t); r(m); }); ws.send(JSON.stringify({ id: i, method, params })); });
    const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.result?.exceptionDetails)
        throw new Error(expression.slice(0, 120) + ': ' + r.result.exceptionDetails.exception?.description); return r.result?.result?.value; };
    const until = async (f, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(80)) {
        try {
            if (await ev(f))
                return true;
        }
        catch { /* a frame still loading */ }
    } return false; };
    await send('Runtime.enable');
    await send('Page.enable');
    return { send, ev, until, errors, dialogs, close: () => ws.close() };
}
async function main() {
    for (let i = 0; i < 80 && !/Nimbus running/.test(log); i++)
        await sleep(150);
    if (!/Nimbus running/.test(log))
        throw new Error('server did not start:\n' + log);
    const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
    const token = /nimbus_session=([^;]+)/.exec(login.headers.get('set-cookie') || '')?.[1];
    if (!token)
        throw new Error('login failed');
    const db = new DatabaseSync(path.join(DATA, 'nimbus.db'));
    for (let i = 1; i < 10; i++)
        db.prepare('INSERT OR REPLACE INTO bots(id, name) VALUES (?, ?)').run(i, 'Helper ' + i);
    const list = async () => await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
    let targets = [];
    for (let i = 0; i < 60 && !targets.length; i++) {
        try {
            targets = await list();
        }
        catch {
            await sleep(150);
        }
    }
    const p = await attach(targets.find((t) => t.type === 'page').webSocketDebuggerUrl), { send, ev, until } = p;
    await send('Network.enable');
    await send('Network.setCookie', { name: 'nimbus_session', value: token, url: BASE, httpOnly: true, path: '/' });
    const size = (width, height, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    const shot = async (name) => { if (process.env.SHOTS) {
        await sleep(350);
        fs.writeFileSync(path.join(process.env.SHOTS, name + '.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
    } };
    const mouse = (type, x, y, n = 1) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: n });
    const drag = async (x, y, dx, dy) => { await mouse('mousePressed', x, y); for (let i = 1; i <= 5; i++)
        await mouse('mouseMoved', x + dx * i / 5, y + dy * i / 5); await mouse('mouseReleased', x + dx, y + dy); };
    const click = async (sel) => { const r = await ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); await mouse('mousePressed', r[0], r[1]); await mouse('mouseReleased', r[0], r[1]); };
    const winOf = (title) => `[...document.querySelectorAll('.fw')].find((w) => w.querySelector('.fw-title').textContent === ${JSON.stringify(title)})`;
    const doc = (title) => `${winOf(title)}.querySelector('iframe').contentDocument`;
    const rect = (title) => ev(`(() => { const r = ${winOf(title)}.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    // Most checks here are about docked windows: pretend pop-ups are blocked, which docks them. The separate ones come after.
    const reload = async () => { await ev('window.__old = 1'); await send('Page.reload'); await until(`!window.__old && !!window.NimbusHost?.es`); };
    // The page draws the message box again once the model list is in; type after that.
    const settled = (title) => until(`(() => { const t = ${doc(title)}.querySelector('#msg'); if (!t) return false; if (window.__box !== t) { window.__box = t; window.__boxAt = Date.now(); } return Date.now() - window.__boxAt > 700; })()`);
    const blocked = (on) => ev(`window.__open ||= window.open; window.open = ${on} ? () => null : window.__open`);
    const float = async (route) => { await blocked(true); await ev(`document.querySelector('#side [data-float="${route}"]').click()`); await blocked(false); };
    const floatOwn = (route) => ev(`document.querySelector('#side [data-float="${route}"]').click()`);
    const outs = async () => (await list()).filter((t) => t.type === 'page' && /[?&]out=1/.test(t.url));
    const btn = (title, a) => ev(`${winOf(title)}.querySelector('[data-fwa="${a}"]').click()`);
    const closeAll = () => ev(`document.querySelectorAll('#fw-bar [data-fwx]').forEach((b) => document.querySelector('[data-fwx="' + b.dataset.fwx + '"]')?.click())`);
    await size(1440, 900);
    await send('Page.navigate', { url: BASE + '/' });
    await until(`!!document.querySelector('.ws-nav')`);
    await ev(`localStorage.tourDone = '1';`);
    await send('Page.navigate', { url: BASE + '/?again#home' });
    await until(`!!document.querySelector('.ws-nav [data-float="help"]')`);
    console.log('Every section opens in its own window');
    const pages = [['projects', 'Projects', '.hub-page [data-act="new-shared-project"]'], ['code', 'Code', 'body.code-mode .cm-side'], ['files', 'Files', '#drive:not([hidden])'], ['images', 'Images', '.gallery'], ['assets', 'Assets', '.main .thread, .main [class^="st-"], .main .library'],
        ['studio', '3D Studio', '.main [class*="st-"]'], ['automations', 'Automations', '.hub-page [data-tool="routines"]'], ['memory', 'Memory', '.hub-page [data-tool="memory"]'], ['help', 'Help', '.help-body h1']];
    for (const [route, title, sel] of pages) {
        await float(route);
        const ok = await until(`!!${doc(title)}.querySelector(${JSON.stringify(sel)})`);
        check(title, ok && await ev(`(() => { const d = ${doc(title)}, v = (s) => [...d.querySelectorAll(s)].some((x) => x.getClientRects().length); return !v('.ws-nav') && !v('#usage-bar') && !v('#tabbar'); })()`), ok ? '(extra sidebar or bars inside)' : '(content missing)');
        await shot('page-' + route);
    }
    await float('bot:2');
    await float('bot:1');
    await sleep(200);
    check('an 11th window is refused with a message', await ev(`document.querySelectorAll('.fw').length === 10 && /Up to 10 windows/.test(document.body.innerText)`));
    await shot('all-sections');
    await closeAll();
    check('closing them removes the bar', await until(`!document.querySelector('.fw') && document.querySelector('#fw-bar').hidden && !document.documentElement.classList.contains('has-fw')`));
    console.log('Chats');
    const bot1 = await ev(`document.querySelector('#side .side-item[data-open="bot:1"] .name').textContent`);
    for (let i = 1; i < 9; i++)
        await float('bot:' + i);
    check('eight chats open side by side, each ready to type in', await until(`[...document.querySelectorAll('.fw iframe')].filter((f) => f.contentDocument.querySelector('#msg')).length === 8`));
    const t0 = Date.now(), answered = await ev(`Promise.race([Promise.all([1,2,3].map(() => fetch('/api/features', { cache: 'no-store' }).then((r) => r.ok))).then((a) => a.every(Boolean)), new Promise((r) => setTimeout(() => r(false), 4000))])`);
    check('with eight open, Nimbus still answers (they share one live connection)', answered, `after ${Date.now() - t0} ms`);
    await float('bot:3');
    check('opening one again brings it to the front instead of a second copy', await ev(`document.querySelectorAll('.fw').length === 8 && ${winOf('Helper 3')}.classList.contains('front')`), await ev(`[...document.querySelectorAll('.fw')].map((w) => w.textContent.trim().slice(0, 20)).join()`));
    await shot('eight-chats');
    for (const n of [4, 5, 6, 7, 8])
        await ev(`document.querySelector('#fw-bar [aria-label="Close Helper ${n}"]').click()`);
    const renamed = await ev(`(async () => { const r = await fetch('/api/bots/3', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Renamed' }) }); return r.status; })()`);
    check('a change reaches the window, its title and the bar', await until(`${winOf('Renamed')} && ${doc('Renamed')}.title === 'Renamed · Nimbus' && !!document.querySelector('#fw-bar [aria-label="Renamed"]')`), renamed + ' ' + await ev(`document.querySelector('#fw-bar').innerText`));
    await ev(`fetch('/api/threads/bot:2/messages', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'hello from elsewhere' }) }).then((r) => r.status)`);
    check('a message in a window’s chat appears in it, and not in the others', await until(`/hello from elsewhere/.test(${doc('Helper 2')}.querySelector('#thread').innerText)`) && !await ev(`/hello from elsewhere/.test(${doc('Helper 1')}.querySelector('#thread').innerText)`));
    await until(`!!${doc('Helper 2')}.querySelector('#thread .trace') && !${doc('Helper 2')}.querySelector('#thread .trace.live')`, 15000); // updates to a step card go only to who shows that chat
    const card = db.prepare("SELECT id, body FROM messages WHERE thread='bot:2' AND kind='trace' ORDER BY id DESC").get();
    check('the bot’s work updates live in it', card && JSON.parse(card.body).status !== 'running' && await ev(`!!${doc('Helper 2')}.querySelector('[data-mid="${card.id}"] .trace:not(.live)')`), card?.body?.slice(0, 200));
    console.log('Move, resize, minimize, fill');
    await float('bot:2');
    await sleep(250);
    let a = await rect('Helper 2');
    await drag(a.x + 120, a.y + 18, -200, 60);
    let b = await rect('Helper 2');
    check('dragging the title bar moves it', Math.abs(b.x - a.x + 200) < 2 && Math.abs(b.y - a.y - 60) < 2 && b.w === a.w, JSON.stringify([a, b]));
    await drag(b.x + 1, b.y + b.h / 2, -80, 0);
    let c = await rect('Helper 2');
    check('dragging an edge resizes it', Math.abs(c.w - b.w - 80) < 3 && Math.abs(c.x + c.w - b.x - b.w) < 2, JSON.stringify([b, c]));
    await drag(c.x + 120, c.y + 18, 3000, 3000);
    const far = await rect('Helper 2');
    check('it can’t be dragged off the screen or under the bar', far.x + far.w <= 1441 && far.y + far.h <= await ev(`document.querySelector('#fw-bar').getBoundingClientRect().top + 1`), JSON.stringify(far));
    await ev(`(() => { const t = ${doc('Helper 2')}.querySelector('#msg'); t.value = 'half a thought'; })()`);
    await btn('Helper 2', 'min');
    check('minimize hides it and keeps its button in the bar', await ev(`${winOf('Helper 2')}.hidden && !!document.querySelector('#fw-bar .fw-chip.min [aria-label^="Helper 2"]')`));
    await shot('minimized');
    await click('#fw-bar .fw-chip.min button');
    await sleep(300);
    check('expanding brings back the same page, text and place', await ev(`!${winOf('Helper 2')}.hidden && ${doc('Helper 2')}.querySelector('#msg').value === 'half a thought'`) && JSON.stringify(await rect('Helper 2')) === JSON.stringify(far), JSON.stringify([far, await rect('Helper 2'), await ev(`[${winOf('Helper 2')}.hidden, ${doc('Helper 2')}.querySelector('#msg').value]`)]));
    const head = await rect('Helper 2');
    for (const n of [1, 2]) {
        await mouse('mousePressed', head.x + 130, head.y + 18, n);
        await mouse('mouseReleased', head.x + 130, head.y + 18, n);
    }
    check('double-click fills the screen', await ev(`(() => { const r = ${winOf('Helper 2')}.getBoundingClientRect(); return r.x === 0 && r.y === 0 && r.width === innerWidth; })()`));
    await btn('Helper 2', 'max');
    check('and restores its size', JSON.stringify(await rect('Helper 2')) === JSON.stringify(far));
    await ev(`${doc(bot1)}.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
    check('clicking inside a window brings it to the front', await ev(`${winOf(bot1)}.classList.contains('front')`));
    check('Settings opens above the windows', await ev(`(async () => { document.querySelector('[data-act="pro-settings"]').click(); await new Promise((r) => setTimeout(r, 500)); const w = ${winOf(bot1)}.getBoundingClientRect(), top = document.elementFromPoint(w.x + w.width / 2, w.y + 60); const ok = !top.closest('.fw'); document.querySelector('#modal-root [data-close]')?.click(); return ok; })()`));
    await sleep(400);
    console.log('After a reload');
    const inBar = `[...document.querySelectorAll('#fw-bar [data-fwb]')].map((b) => b.dataset.fwb).join()`, before = await ev(inBar);
    await btn(bot1, 'min');
    await reload();
    await until(`document.querySelectorAll('.fw-chip').length === 3`);
    check('windows come back where they were; minimized ones wait', await until(`document.querySelectorAll('.fw').length === 2 && document.querySelectorAll('.fw-chip.min').length === 1 && !!${doc('Helper 2')}.querySelector('#msg') && Math.abs(${winOf('Helper 2')}.getBoundingClientRect().x - ${far.x}) < 1 && Math.abs(${winOf('Helper 2')}.getBoundingClientRect().height - ${far.h}) < 1`), await ev(`document.querySelector('#fw-bar').innerText`));
    check('in the same order in the bar', before === await ev(inBar));
    console.log('Lists and their chats');
    await ev(`fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Garden', owner_bot_id: null, members: [1] }) })`);
    await float('projects');
    check('a new project shows in the Projects window', await until(`/Garden/.test(${doc('Projects')}.querySelector('.hub-page').innerText)`));
    await ev(`${doc('Projects')}.querySelector('[data-proj-thread]')?.click()`);
    await sleep(500);
    await shot('projects');
    console.log('Out to a window of its own');
    await ev(`(() => { const t = ${doc('Helper 2')}.querySelector('#msg'); t.value = 'still typing'; })()`);
    await btn('Helper 2', 'out');
    let out;
    for (let i = 0; i < 40 && !out; i++) {
        out = (await list()).find((t) => t.type === 'page' && /[?&]out=1/.test(t.url));
        await sleep(100);
    }
    check('a separate browser window opens', out);
    if (out) {
        const q = await attach(out.webSocketDebuggerUrl);
        check('it shows the chat with what you were typing', await q.until(`document.querySelector('#msg')?.value === 'still typing'`), await q.ev(`document.body.innerText.slice(0, 200)`));
        check('it has a proper title', await q.until(`document.title === 'Helper 2 · Nimbus'`), await q.ev('document.title'));
        await reload();
        await until(`!!document.querySelector('#fw-bar .fw-chip')`);
        await ev(`fetch('/api/bots/2', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Still live' }) }).then((r) => r.status)`);
        check('it stays live after the main page reloads', await q.until(`document.title === 'Still live · Nimbus'`), await q.ev('document.title'));
        check('no errors in it', !q.errors.length, q.errors.join('\n'));
        await q.ev('window.close()').catch(() => { });
        q.close();
    }
    await closeAll();
    await float('bot:4');
    await until(`!!${doc('Helper 4')}.querySelector('#msg')`);
    await settled('Helper 4');
    await ev(`${doc('Helper 4')}.querySelector('#msg').value = 'not sent'`);
    await btn('Helper 4', 'close');
    await float('bot:4');
    check('text in a window you closed is there when you open it again', await until(`${doc('Helper 4')}.querySelector('#msg')?.value === 'not sent'`));
    await until(`!!${doc('Helper 4')}.querySelector('#msg')`);
    await btn('Helper 4', 'out');
    await until(`!!document.querySelector('[data-fwin]')`);
    await sleep(900);
    await ev(`document.querySelector('[data-fwin]').click()`);
    check('it can be brought back in, text and all, without a warning', await until(`${doc('Helper 4')}.querySelector('#msg')?.value === 'not sent'`) && !(await list()).some((t) => /[?&]out=1/.test(t.url)));
    console.log('Separate windows, the default');
    await closeAll();
    await sleep(900);
    const routes = ['studio', 'projects', 'bot:1', 'bot:2', 'bot:3', 'bot:4', 'bot:5', 'bot:6'];
    for (const r of routes)
        await floatOwn(r);
    let pages2 = [];
    for (let i = 0; i < 60 && pages2.length < 8; i++) {
        pages2 = await outs();
        await sleep(100);
    }
    check('each opens as a real window, none inside Nimbus', pages2.length === 8 && await ev(`!document.querySelector('.fw') && document.querySelectorAll('[data-fwin]').length === 8`), pages2.length);
    const qs = await Promise.all(pages2.map((t) => attach(t.webSocketDebuggerUrl))), by = async (title) => { for (const q of qs)
        if (await q.until(`document.title === ${JSON.stringify(title + ' · Nimbus')}`, 1500))
            return q; throw new Error('no window ' + title); };
    check('all eight load', (await Promise.all(qs.map((q) => q.until(`!!document.querySelector('#msg, .hub-page, .main [class*="st-"]')`)))).every(Boolean));
    const quick = `Promise.race([fetch('/api/features', { cache: 'no-store' }).then((r) => r.ok), new Promise((r) => setTimeout(() => r(false), 4000))])`;
    check('Nimbus still answers with eight open', await ev(quick));
    await floatOwn('bot:1');
    await sleep(300);
    check('opening one again reuses its window', (await outs()).length === 8);
    const b6 = await by('Helper 6');
    const where = await ev(`new Promise((r) => setTimeout(() => r(JSON.parse(localStorage.floatAt)['bot:6']), 1200))`);
    check('its place is remembered', where && where.w > 200);
    const pj = await by('Projects');
    await pj.until(`!!document.querySelector('[data-open^="t:"]')`);
    await pj.ev(`document.querySelector('[data-open^="t:"]').click()`);
    let nine = 0;
    for (let i = 0; i < 40 && nine < 9; i++) {
        nine = (await outs()).length;
        await sleep(100);
    }
    check('a chat opened from the Projects window gets its own, and the list stays', nine === 9 && await pj.ev(`!!document.querySelector('.hub-page')`), nine);
    await reload();
    check('after the main page reloads, its bar finds them all again', await until(`document.querySelectorAll('#fw-bar .fw-chip:not(.min)').length === 9`), await ev(`document.querySelector('#fw-bar').innerText`));
    await sleep(700);
    check('and everything still answers', await ev(quick) && await b6.ev(quick));
    await ev(`fetch('/api/bots/6', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Sixth' }) }).then((r) => r.status)`);
    check('they are live again', await b6.until(`document.title === 'Sixth · Nimbus'`), await b6.ev('document.title'));
    await send('Page.navigate', { url: 'about:blank' });
    await sleep(600);
    await b6.ev(`fetch('/api/bots/6', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Alone' }) }).then((r) => r.status)`);
    check('without the main page they keep updating and answering', await b6.until(`document.title === 'Alone · Nimbus'`) && await b6.ev(quick));
    await send('Page.navigate', { url: BASE + '/?back#home' });
    await until(`document.querySelectorAll('#fw-bar .fw-chip:not(.min)').length === 9`);
    const errs = qs.flatMap((q) => q.errors);
    check('no errors in any of them', !errs.length, errs.slice(0, 3).join('\n'));
    await b6.ev('window.close()').catch(() => { });
    check('closing one takes it off the bar', await until(`document.querySelectorAll('#fw-bar .fw-chip').length === 8`));
    qs.forEach((q) => q.close());
    await closeAll();
    await sleep(900);
    check('closing them from the bar closes the windows', (await outs()).length === 0);
    console.log('Phone');
    await closeAll();
    await size(390, 844, true);
    await send('Page.navigate', { url: BASE + '/?phone#home' });
    await until(`!!document.querySelector('#tabbar') && !!document.querySelector('[data-float="bot:5"]')`);
    await float('bot:5');
    check('a window fills the phone, above the bar', await until(`(() => { const r = ${winOf('Helper 5')}.getBoundingClientRect(); return r.width === innerWidth && r.y === 0 && r.bottom <= document.querySelector('#fw-bar').getBoundingClientRect().top + 1; })()`));
    await until(`!!${doc('Helper 5')}.querySelector('#msg')`);
    await shot('phone-open');
    await btn('Helper 5', 'min');
    await shot('phone-min');
    check('minimized, Nimbus and its tab bar are usable', await ev(`(() => { const r = document.querySelector('#tabbar').getBoundingClientRect(); return !!document.elementFromPoint(r.x + 30, r.y + 20)?.closest('#tabbar'); })()`));
    check('no page errors', !p.errors.length, p.errors.slice(0, 4).join('\n'));
    if (p.dialogs.length)
        console.log('  dialogs:', p.dialogs.join(' | '));
    p.close();
}
main().catch((e) => { failed++; console.log('  FAIL', e.message); }).finally(() => {
    console.log(`\n${passed} passed, ${failed} failed`);
    chrome.kill();
    srv.kill();
    setTimeout(() => { for (const d of [DATA, CODE, profile])
        fs.rmSync(d, { recursive: true, force: true }); process.exit(failed ? 1 : 0); }, 300);
});
