// Generated from src/test/smoke.mts by npm run build. Edit the TypeScript source.
// Browser smoke test: the few UI paths that broke in practice (approval dock, link menu, model menu).
// Starts its own server on a temp folder, drives headless Chrome over the DevTools protocol, and cleans up.
// Run: npm run smoke   (not part of npm test: it needs Chrome; it makes no Claude calls)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = process.env.CHROME || path.join(os.homedir(), '.cache/ms-playwright/chromium-1254/chrome-linux64/chrome');
const PORT = 8796, DEBUG_PORT = 9336, BASE = `http://127.0.0.1:${PORT}`, PW = 'smoke-' + process.pid, HOOK = 'smoke-hook-' + process.pid;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-smoke-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-smoke-chrome-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], {
    cwd: ROOT,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_HOOK_TOKEN: HOOK, NIMBUS_TRUSTED_PROXIES: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
srv.stdout.on('data', (d) => { log += d; });
srv.stderr.on('data', (d) => { log += d; });
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
let failed = 0, passed = 0;
const check = (name, cond, why = '') => { if (cond) {
    passed++;
    console.log('  ok  ', name);
}
else {
    failed++;
    console.log('  FAIL', name, why);
} };
async function main() {
    for (let i = 0; i < 60 && !/Nimbus running/.test(log); i++)
        await sleep(250);
    if (!/Nimbus running/.test(log))
        throw new Error('server did not start:\n' + log);
    // Sign in over HTTP to get a session cookie, and seed one pending approval for bot 1.
    const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
    const token = (login.headers.get('set-cookie') || '').match(/nimbus_session=([^;]+)/)?.[1];
    if (!token)
        throw new Error('login failed: ' + login.status);
    const db = new DatabaseSync(path.join(DATA, 'nimbus.db'));
    const apId = Number(db.prepare("INSERT INTO approvals (run_id, bot_id, thread, tool, input) VALUES (999100, 1, 'bot:1', 'Bash', ?)").run(JSON.stringify({ command: 'git push origin main' })).lastInsertRowid);
    db.exec("INSERT INTO bots(name) VALUES ('Writing helper'), ('Research assistant')");
    const botName = db.prepare('SELECT name FROM bots WHERE id = 1').get()?.name;
    // Chrome over the DevTools protocol.
    let targets;
    for (let i = 0; i < 40; i++) {
        try {
            targets = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
            break;
        }
        catch {
            await sleep(250);
        }
    }
    const page = targets.find((t) => t.type === 'page');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r));
    let id = 0;
    const pending = new Map();
    ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) {
        pending.get(m.id)(m);
        pending.delete(m.id);
    } });
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
    const go = async (route) => { await send('Page.navigate', { url: BASE + route }); await sleep(1800); };
    await send('Network.enable');
    await send('Network.setCookie', { name: 'nimbus_session', value: token, url: BASE, httpOnly: true, path: '/' });
    const W = Number(process.env.SMOKE_WIDTH || 1280);
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: W < 600 ? 844 : 800, deviceScaleFactor: 1, mobile: W < 600 });
    console.log('Approval dock');
    await go('/');
    await evaluate("localStorage.tourDone = '1'; document.querySelector('[data-tour=skip]')?.click()");
    const dockBtn = await evaluate(`!!document.querySelector('#dock [data-approve="${apId}"]')`);
    check('dock shows the pending approval with Approve', dockBtn === true, '(no Approve button in #dock)');
    await evaluate(`document.querySelector('#dock [data-approve="${apId}"]')?.click()`);
    await sleep(1200);
    const status = db.prepare('SELECT status FROM approvals WHERE id = ?').get(apId)?.status;
    check('clicking Approve in the dock records the decision', status === 'approved', `(status is ${status})`);
    console.log('Link menu');
    await go('/#bot:1');
    await evaluate(`document.body.insertAdjacentHTML('beforeend', '<a id="smoke-link" href="https://example.com/x">example</a>')`);
    await evaluate(`document.getElementById('smoke-link').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 }))`);
    await sleep(300);
    check('right-click a link opens Copy link / Open link', await evaluate(`!!document.querySelector('.ctx-menu [data-lk="copy"]') && !!document.querySelector('.ctx-menu [data-lk="open"]')`));
    await evaluate(`document.querySelector(".popover")?.remove()`);
    console.log('Delete bot window');
    const openDelete = async () => {
        await evaluate(`document.querySelector('.side-item[data-key="bot:1"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 200 }))`);
        await evaluate(`document.querySelector('[data-bm="delete"]').click()`);
        await sleep(300);
        return evaluate(`!!document.querySelector('#del-step1')`);
    };
    for (const [name, sel] of [['the X', '.modal-head [data-close]'], ['Keep bot', '#del-step1 [data-close]']]) {
        const opened = await openDelete();
        await evaluate(`document.querySelector('${sel}').click()`);
        await sleep(400);
        check(name + ' closes the delete window', opened && await evaluate(`!document.querySelector('#modal-root .scrim')`));
    }
    await openDelete();
    await evaluate(`document.querySelector('#del-next').click()`);
    check('Yes, continue asks for the name', await evaluate(`document.querySelector('#del-step1').offsetHeight === 0 && document.querySelector('#del-step2').offsetHeight > 0 && document.activeElement.id === 'del-name' && document.querySelector('#del-go').disabled`));
    await evaluate(`document.querySelector('#del-step2 [data-close]').click()`);
    await sleep(400);
    check('Cancel on the name step closes it', await evaluate(`!document.querySelector('#modal-root .scrim')`));
    console.log('Model and effort in the chat header');
    await go('/#bot:1');
    check('bot header has a Model button next to Effort', await evaluate(`!!document.querySelector('[data-act="model-menu"]') && !!document.querySelector('[data-act="effort-menu"]')`));
    // The chips sit in the composer at the bottom: their menus must open fully on screen (they used to open below the window).
    await evaluate(`document.querySelector('[data-act="effort-menu"]').click()`);
    await new Promise((r) => setTimeout(r, 300));
    check('effort menu opens fully on screen', await evaluate(`(() => { const p = document.querySelector('.effort-pop'); if (!p) return false; const b = p.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; })()`));
    await evaluate(`document.body.click()`);
    console.log('Bot list keeps its scroll');
    check('bot list is there to keep its scroll', await evaluate(`!!document.querySelector('#side .side-list')`), '(no side list)');
    if (botName)
        check('bot named in the list', await evaluate(`document.querySelector('#side')?.innerText.includes(${JSON.stringify(botName)})`));
    console.log('Settings');
    await go('/#home');
    await sleep(300);
    await evaluate(`document.querySelector('[data-act="user-menu"]')?.click()`);
    await sleep(400);
    await evaluate(`document.querySelector('[data-act="pro-settings"]')?.click()`);
    await sleep(1200);
    check('settings menu has the find box and grouped items', await evaluate(`!!document.querySelector('#set-find') && document.querySelectorAll('.set-group').length >= 6 && !!document.querySelector('[data-set="memory"]')`));
    await evaluate(`(() => { const f = document.querySelector('#set-find'); f.value = 'compaction'; f.dispatchEvent(new Event('input')); })()`);
    check('find narrows the menu to matches', await evaluate(`[...document.querySelectorAll('[data-set]:not([hidden])')].map((b) => b.dataset.set).join(',') === 'memory'`));
    await evaluate(`(() => { const f = document.querySelector('#set-find'); f.value = ''; f.dispatchEvent(new Event('input')); })()`);
    await evaluate(`document.querySelector('[data-set="memory"]')?.click()`);
    await sleep(1200);
    await evaluate(`(() => { const input = document.querySelector("#s-memory_cap"); input.value = "47"; input.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await sleep(1800);
    const saved = await fetch(BASE + '/api/settings', { headers: { cookie: 'nimbus_session=' + token } }).then((r) => r.json());
    check("memory cap persists after editing", Number(saved.memory_cap) === 47);
    check('status line reports the save', await evaluate(`document.querySelector('#set-status')?.textContent.includes('Saved')`), '(status: ' + await evaluate(`String(document.querySelector('#set-status')?.textContent)`) + ')');
    if (process.env.SMOKE_SHOT) {
        const s = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(process.env.SMOKE_SHOT, Buffer.from(s.result.data, 'base64'));
    }
    console.log('Home has no blank cards');
    await go('/#home');
    await sleep(1500);
    check('the Local AI card takes no space when it has nothing to show', await evaluate(`(() => { const c = document.querySelector('#home-localai'); return !c || !c.hidden || c.offsetHeight === 0; })()`));
    check('every row of the home grid is filled edge to edge', await evaluate(`(() => {
    const g = document.querySelector('.home-grid'); if (!g) return false;
    const right = g.getBoundingClientRect().right, rows = new Map();
    for (const c of g.children) { if (c.hidden || !c.offsetHeight) continue; const b = c.getBoundingClientRect(); rows.set(Math.round(b.top), Math.max(rows.get(Math.round(b.top)) || 0, b.right)); }
    return [...rows.values()].every((r) => Math.abs(r - right) < 3);
  })()`));
    console.log('Files: documents, bot filter, Word preview');
    {
        const H = { 'content-type': 'application/json', cookie: 'nimbus_session=' + token };
        const mk = async (title) => (await (await fetch(BASE + '/api/docs', { method: 'POST', headers: H, body: JSON.stringify({ title, markdown: 'Body of ' + title }) })).json()).id;
        const a = await mk('Workspace notes'), b = await mk('Bot report');
        db.prepare('UPDATE docs SET bot_id=1 WHERE id=?').run(b);
        await go('/#files');
        await evaluate(`document.querySelector('[data-dvview="documents"]').click()`);
        await sleep(900);
        check('Files has a Documents section with the library', await evaluate(`!!document.querySelector('#drive .library.embedded') && document.querySelectorAll('#drive .lib-card').length === 2`));
        await evaluate(`document.querySelector('#drive [data-lib-view="starred"]').click()`);
        await sleep(600);
        check('a library view switches without opening the file viewer', await evaluate(`document.querySelector('#drive [data-lib-view="starred"]').getAttribute('aria-pressed') === 'true' && !document.querySelector('#docpane.open')`));
        await evaluate(`document.querySelector('#drive [data-lib-view="all"]').click()`);
        await sleep(600);
        await evaluate(`document.querySelector('#drive .lib-bots [data-bot="1"]').click()`);
        await sleep(600);
        check('bot filter shows only that bot’s documents', await evaluate(`[...document.querySelectorAll('#drive .lib-card b')].map(x => x.textContent).join() === 'Bot report'`));
        await evaluate(`document.querySelector('#drive .lib-bots [data-bot=""]').click()`);
        await evaluate(`document.querySelector('#drive [data-lib-view="bots"]').click()`);
        await sleep(600);
        check('By bots groups documents under the bot name', await evaluate(`!!document.querySelector('#drive .lib-group') && document.querySelectorAll('#drive .lib-card').length === 1`));
        check('the sidebar no longer has a separate Documents page', await evaluate(`!document.querySelector('#side [data-act="docs"], #side [data-nav="docs"]')`));
        const { execFileSync } = await import('node:child_process');
        const docx = execFileSync('pandoc', ['-f', 'markdown', '-t', 'docx', '-o', '-'], { input: '# Smoke plan\n\nShip it.' });
        const up = await (await fetch(BASE + '/api/uploads', { method: 'POST', headers: H, body: JSON.stringify({ name: 'plan.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', data: docx.toString('base64') }) })).json();
        await go('/#bot:1');
        // As if the bot had sent it into the chat: a file record with one version.
        const docId = db.prepare("INSERT INTO file_docs(thread,name,latest) VALUES ('bot:1','plan.docx',?)").run(up.id).lastInsertRowid;
        db.prepare("INSERT INTO file_versions(doc_id,upload_id,version,author) VALUES (?,?,1,'bot:1')").run(docId, up.id);
        await evaluate(`(() => { const a = document.createElement('a'); a.dataset.view = ${JSON.stringify(up.id)}; a.dataset.doc = '${docId}'; document.body.append(a); a.click(); })()`);
        let shown = false;
        for (let i = 0; i < 40 && !shown; i++) {
            await sleep(500);
            shown = await evaluate(`(document.querySelector('#docpane iframe.word-frame')?.srcdoc || '').includes('Smoke plan') || (!document.querySelector('#docpane .viewer-none') && !!document.querySelector('#docpane iframe[src*="/api/preview/"]') && fetch(document.querySelector('#docpane iframe[src*="/api/preview/"]').src).then((r) => r.ok && r.headers.get('content-type') === 'application/pdf'))`);
        }
        check('a Word file previews in the side pane', shown);
        check('a Word file offers the built-in editor', await evaluate(`!!document.querySelector('#docpane [data-viewer="word"]')`));
        await evaluate(`document.querySelector('#docpane [data-viewer="word"]').click()`);
        let editing = false;
        for (let i = 0; i < 20 && !editing; i++) {
            await sleep(400);
            editing = await evaluate(`document.querySelector('#docpane .word-frame')?.contentDocument?.body?.isContentEditable === true`);
        }
        await evaluate(`(() => { const b = document.querySelector('#docpane .word-frame').contentDocument.body; b.querySelector('p').textContent = 'Ship it today.'; b.dispatchEvent(new Event('input')); document.querySelector('#docpane [data-viewer="word-save"]').click(); })()`);
        let v2 = false;
        for (let i = 0; i < 30 && !v2; i++) {
            await sleep(400);
            v2 = !!db.prepare('SELECT 1 FROM file_versions WHERE doc_id=? AND version=2').get(docId);
        }
        check('editing a Word file saves a new version', editing && v2);
    }
    ws.close();
}
main().catch((e) => { failed++; console.log('  FAIL', e.message); })
    .finally(() => {
    console.log(`\n${passed} passed, ${failed} failed`);
    try {
        chrome.kill();
    }
    catch { }
    try {
        srv.kill();
    }
    catch { }
    setTimeout(() => { fs.rmSync(DATA, { recursive: true, force: true }); fs.rmSync(profile, { recursive: true, force: true }); process.exit(failed ? 1 : 0); }, 300);
});
