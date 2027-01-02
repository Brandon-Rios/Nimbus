// Generated from src/test/smoke.mts by npm run build. Edit the TypeScript source.
import { execFileSync } from 'node:child_process';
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
const CODE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-smoke-code-'));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-smoke-chrome-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], {
    cwd: ROOT,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_CODE_DIR: CODE_DIR, NIMBUS_PREVIEW_PORT: '8970', NIMBUS_TRUSTED_PROXIES: '', NIMBUS_HOOK_TOKEN: HOOK },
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
    console.log('Usage strip');
    const strip = `(() => { const b = document.getElementById('usage-bar'); if (!b) return false; const r = b.getBoundingClientRect(); return r.height > 0 && b.contains(document.elementFromPoint(innerWidth / 2, r.top + r.height / 2)); })()`;
    for (const route of ['home', 'bot:1', 'documents', 'images', 'studio', 'help', 'files']) {
        await evaluate(`location.hash = ${JSON.stringify(route)}`);
        await sleep(500);
        check(`usage strip is visible on ${route}`, await evaluate(strip));
    }
    await evaluate(`document.querySelector('[data-act="pro-settings"]').click()`);
    await sleep(500);
    check('usage strip stays visible over Settings', await evaluate(`!!document.querySelector('#modal-root .scrim') && ${strip}`));
    await go('/'); // leave no window open for the next checks
    console.log('Link menu');
    await go('/#bot:1');
    await evaluate(`document.body.insertAdjacentHTML('beforeend', '<a id="smoke-link" href="https://example.com/x">example</a>')`);
    await evaluate(`document.getElementById('smoke-link').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 }))`);
    await sleep(300);
    check('right-click a link opens Copy link / Open link', await evaluate(`!!document.querySelector('.ctx-menu [data-lk="copy"]') && !!document.querySelector('.ctx-menu [data-lk="open"]')`));
    await evaluate(`document.querySelector(".popover")?.remove()`);
    console.log('Delete thread');
    const mkThread = (title) => Number(db.prepare("INSERT INTO threads (bot_id, kind, title, created_at) VALUES (1, 'chat', ?, unixepoch())").run(title).lastInsertRowid);
    const threadLeft = (n) => !!db.prepare('SELECT 1 FROM threads WHERE id=?').get(n);
    const inSide = (n) => evaluate(`!!document.querySelector('#side [data-open="t:${n}"]')`);
    const delThread = async (n) => {
        await go('/');
        await go('/#t:' + n);
        const listed = await inSide(n);
        await evaluate(`document.querySelector('[data-act="thread-menu"]').click()`);
        await sleep(200);
        await evaluate(`document.querySelector('[data-act="th-delete"]').click()`);
        await sleep(700);
        return listed;
    };
    const th1 = mkThread('Smoke delete');
    check('a deleted thread leaves the sidebar at once', await delThread(th1) && !await inSide(th1));
    await evaluate(`[...document.querySelectorAll('.toast button')].find((b) => b.textContent === 'Undo').click()`);
    await sleep(5500);
    check('Undo keeps it', await inSide(th1) && threadLeft(th1));
    await delThread(th1);
    await sleep(5500);
    check('without Undo it is really deleted', !threadLeft(th1) && !await inSide(th1));
    const th2 = mkThread('Smoke delete and leave');
    await delThread(th2);
    await send('Page.reload', {});
    await sleep(1800);
    check('reloading before the Undo time is up still deletes it', !threadLeft(th2) && !await inSide(th2));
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
    console.log('Your PC settings');
    db.prepare("INSERT INTO pcs(name,token_hash,last_seen) VALUES ('STUDIO-PC','demo',unixepoch()-1641600)").run();
    await send('Emulation.setDeviceMetricsOverride', { width: 1250, height: 840, deviceScaleFactor: 1, mobile: false });
    await evaluate(`document.querySelector('[data-set="pc"]').click()`);
    await sleep(800);
    check('offline PC has reconnect guidance', await evaluate(`document.querySelector('.pc-reconnect')?.innerText.includes('reconnect')`));
    await evaluate(`document.querySelector('[data-pc-add]').click()`);
    check('link action opens setup instructions', await evaluate(`document.querySelector('#pc-guide')?.open`));
    await evaluate(`document.querySelector('#pc-guide').open = false; const sel = document.querySelector('#pcb-add'); sel.selectedIndex = 1; sel.dispatchEvent(new Event('change'));`);
    await sleep(500);
    check('bot access can be granted', await evaluate(`!!document.querySelector('[data-pcb-rm]')`));
    const capturePc = async (name) => {
        if (!process.env.PC_SHOT)
            return;
        const shot = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(process.env.PC_SHOT + name + '.png', Buffer.from(shot.result.data, 'base64'));
    };
    await capturePc('desktop');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await sleep(400);
    check('PC settings fit the phone width', await evaluate(`(() => {const p = document.querySelector('#set-body'); return p && p.scrollWidth <= p.clientWidth;})()`));
    await capturePc('phone');
    await evaluate(`document.querySelector('[data-pcb-rm]')?.click()`);
    await sleep(500);
    check('revoking removes the bot', await evaluate(`document.querySelector('#s-pc_bots')?.value === ''`));
    console.log('Android settings');
    await evaluate(`window.nimbusSettingsBack()`);
    await sleep(200);
    await evaluate(`window.nimbusSettingsBack()`);
    await sleep(300);
    await evaluate(`window.NimbusApp = { checkUpdate() {}, changeServer() {} }; document.querySelector('[data-act="pro-settings"]').click()`);
    await sleep(500);
    check('settings opens on a readable list without keyboard focus', await evaluate(`!!document.querySelector('[data-android=server]') && !document.querySelector('.set-detail') && document.activeElement.id !== 'set-find' && document.querySelector('[data-set=language]').offsetHeight >= 48`));
    await capturePc('settings');
    await evaluate(`(() => { const f = document.querySelector('#set-find'); f.value = 'your pc'; f.dispatchEvent(new Event('input')); document.querySelector('[data-set=pc]').click(); })()`);
    await sleep(700);
    check('detail gets full phone screen', await evaluate(`document.querySelector('.set-nav').offsetWidth === 0 && document.querySelector('#set-body').offsetHeight > 650 && document.querySelector('#set-body').scrollWidth <= document.querySelector('#set-body').clientWidth`));
    await capturePc('detail');
    await evaluate(`window.nimbusSettingsBack()`);
    check('Android Back restores the filtered list', await evaluate(`document.querySelector('#set-find').value === 'your pc' && document.querySelector('[data-set=pc]').offsetWidth > 0 && !document.querySelector('#set-body').offsetWidth`));
    await evaluate(`window.nimbusSettingsBack()`);
    await sleep(300);
    check('Android Back closes settings from the list', await evaluate(`!document.querySelector('.set-modal')`));
    // Exercise the control panel without launching a real Windows process.
    await evaluate(`(() => {
    const original = window.fetch;
    let running = false;
    window.fetch = (path, opts) => {
      if (path === '/api/local-models') return Promise.resolve(Response.json({configured:'http://192.0.2.10:8080', configuredUp:false, hosts:[], scannedAt:1, only:{on:false, model:'', cloudBots:[]}}));
      if (path === '/api/pc') return Promise.resolve(Response.json({pcs:[{id:1,name:'MODEL-PC',online:true,modelControl: running ? 'running' : 'ready'}]}));
      if (path === '/api/local-models/control') {
        const job = JSON.parse(opts.body);
        running = job.action === 'start' && job.pc === '1' && job.url === 'http://192.0.2.10:8080';
        return Promise.resolve(Response.json({state:running ? 'running' : 'ready'}));
      }
      return original(path,opts);
    };
    document.querySelector('[data-act="pro-settings"]').click();
  })()`);
    await sleep(350);
    await evaluate(`document.querySelector('[data-set="localmodel"]').click()`);
    await sleep(500);
    check('offline model can be started through a ready PC', await evaluate(`document.querySelector('[data-lm-start]')?.disabled === false && document.querySelector('[data-lm-stop]').disabled`));
    check('setup offers the five local runtimes', await evaluate(`['ollama','llama.cpp','strata','polystrata','vllm'].every((id) => document.querySelector('[name=lm-runtime][value="'+id+'"]'))`));
    check('setup dropdowns list a computer and models', await evaluate(`document.querySelector('[data-lm-where]')?.options.length >= 1 && document.querySelector('[data-lm-setup-model]')?.options.length >= 4 && !!document.querySelector('[data-lm-setup-model]').value`));
    await evaluate(`(() => { const model = document.querySelector('[data-lm-setup-model]'); model.value = 'qwen3:4b'; model.dispatchEvent(new Event('change')); })()`);
    await sleep(400);
    check('changing the model dropdown updates the setup plan', await evaluate(`document.querySelector('[data-lm-setup-model]')?.value === 'qwen3:4b' && /Qwen3 4B/.test(document.querySelector('[data-lm-plan]')?.textContent || '')`));
    await capturePc('model');
    await evaluate(`document.querySelector('[data-lm-start]').click()`);
    await sleep(350);
    check('managed model exposes Stop while loading', await evaluate(`document.querySelector('[data-lm-start]').disabled && !document.querySelector('[data-lm-stop]').disabled`));
    // Switch the model on a pretend PolyStrata host; the second status answer says it is still loading.
    await go('/#home');
    await evaluate(`(() => {
    const original = window.fetch;
    let current = 'big', left = 0;
    window.switchPosts = [];
    window.fetch = (path, opts) => {
      if (path === '/api/local-models') return Promise.resolve(Response.json({configured:'http://192.0.2.10:8080', active:'http://192.0.2.10:8080', configuredUp:true, hosts:[], scannedAt:1, only:{on:false, model:'', cloudBots:[]}}));
      if (path === '/api/pc') return Promise.resolve(Response.json({pcs:[]}));
      if (path === '/api/local-models/switch') {
        if (opts?.method === 'POST') { window.switchPosts.push(JSON.parse(opts.body)); left = 1; return Promise.resolve(Response.json({ok:true})); }
        const switching = left > 0 ? 'small' : '';
        if (window.switchPosts.length && !left) current = 'small';
        left--;
        return Promise.resolve(Response.json({ok:true, url:'http://192.0.2.10:8080', switching, error:'', bots:['Helper'], models:[
          {id:'big',name:'Big <b>model</b>',context:65536,current:current==='big',problem:''},{id:'small',name:'Small',context:32768,current:current==='small',problem:''},{id:'broken',name:'Broken',context:null,current:false,problem:'missing'}]}));
      }
      return original(path,opts);
    };
    document.querySelector('[data-act="pro-settings"]').click();
  })()`);
    await sleep(350);
    await evaluate(`document.querySelector('[data-set="localmodel"]').click()`);
    await sleep(600);
    check('model switcher lists the models and marks the one in use', await evaluate(`(() => { const p = document.querySelector('[data-lm-model]'); return p.offsetHeight > 0 && p.value === 'big' && p.options.length === 3 && p.options[2].disabled && p.options[0].text.includes('<b>') && document.querySelector('[data-lm-switch]').disabled; })()`));
    await capturePc('switch');
    await evaluate(`(() => { const p = document.querySelector('[data-lm-model]'); p.value = 'small'; p.dispatchEvent(new Event('change')); document.querySelector('[data-lm-switch]').click(); })()`);
    await sleep(300);
    check('switching asks first and names the bots that move', await evaluate(`window.switchPosts.length === 0 && document.body.innerText.includes('These bots move to it: Helper')`));
    await evaluate(`[...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Switch' && !b.matches('[data-lm-switch]')).pop()?.click()`);
    await sleep(500);
    check('the panel shows the switch under way', await evaluate(`document.querySelector('[data-lm-switch-info]').textContent.startsWith('Switching') && document.querySelector('[data-lm-model]').disabled`));
    await sleep(2300);
    check('the new model is in use afterwards', await evaluate(`window.switchPosts.length === 1 && window.switchPosts[0].model === 'small' && document.querySelector('[data-lm-model]').value === 'small' && !document.querySelector('[data-lm-model]').disabled && document.querySelector('[data-lm-switch]').disabled`));
    // Model settings: shown filled in, a refresh keeps what is being typed, and Save sends it.
    await go('/#home');
    await evaluate(`(() => {
    const original = window.fetch; window.optPuts = [];
    const st = (options) => Response.json({configured:'http://192.0.2.10:8080', active:'http://192.0.2.10:8080', configuredUp:true, hosts:[], scannedAt:1, only:{on:false, model:'', cloudBots:[]}, options, loaded:{kind:'llama.cpp', context:32768, tip:'Use -c'}});
    window.fetch = (path, opts) => {
      if (path === '/api/local-models/options') { const b = JSON.parse(opts.body); window.optPuts.push(b); return Promise.resolve(st(b)); }
      if (path === '/api/local-models' || path === '/api/local-models/check') return Promise.resolve(st({temperature:0.5}));
      if (path === '/api/pc') return Promise.resolve(Response.json({pcs:[]}));
      if (path === '/api/local-models/switch') return Promise.resolve(Response.json({ok:false, models:[], bots:[]}));
      return original(path,opts);
    };
    document.querySelector('[data-act="pro-settings"]').click();
  })()`);
    await sleep(350);
    await evaluate(`document.querySelector('[data-set="localmodel"]').click()`);
    await sleep(600);
    await evaluate(`(() => { const o = document.querySelector('.lm-options'); o.open = true; o.scrollIntoView(); })()`);
    check('model settings show what is saved', await evaluate(`(() => { const o = document.querySelector('.lm-options'); return o.offsetHeight > 0 && o.querySelector('[name=temperature]').value === '0.5' && o.querySelector('[type=submit]').disabled && o.querySelector('[data-lm-think]').offsetHeight === 0 && /32,768/.test(o.textContent); })()`));
    await evaluate(`(() => { const o = document.querySelector('.lm-options'), t = o.querySelector('[name=thinking]'); t.value = 'limit'; t.dispatchEvent(new Event('input', {bubbles:true})); o.querySelector('[name=thinkingTokens]').value = '2000'; document.querySelector('[data-lm-refresh]').click(); })()`);
    await sleep(400);
    await capturePc('options');
    check('a refresh keeps what is being typed', await evaluate(`(() => { const o = document.querySelector('.lm-options'); return o.querySelector('[name=thinkingTokens]').value === '2000' && o.querySelector('[data-lm-think]').offsetHeight > 0; })()`));
    await evaluate(`document.querySelector('.lm-options [type=submit]').click()`);
    await sleep(300);
    check('saving sends the model settings', await evaluate(`window.optPuts.length === 1 && window.optPuts[0].temperature === '0.5' && window.optPuts[0].thinking === 'limit' && window.optPuts[0].thinkingTokens === '2000' && document.querySelector('.lm-options [type=submit]').disabled`));
    // The chat's model menu lists installed models too, and loads one that isn't in memory.
    await go('/#bot:1');
    await evaluate(`(() => {
    const original = window.fetch;
    window.menuPosts = []; window.menuPatches = 0;
    window.fetch = (path, opts) => {
      if (opts?.method === 'PATCH') window.menuPatches++;
      if (path === '/api/models?local=1') return Promise.resolve(Response.json({ok:true, models:[{id:'big',name:'Big'},{id:'small',name:'Small',load:true,problem:''},{id:'broken',name:'Broken',load:true,problem:'missing'}]}));
      if (path === '/api/local-models/switch') {
        if (opts?.method === 'POST') { window.menuPosts.push(JSON.parse(opts.body)); return Promise.resolve(Response.json({ok:true})); }
        return Promise.resolve(Response.json({ok:true, url:'http://192.0.2.10:8080', switching:'', error:'', bots:['Helper'], models:[]}));
      }
      return original(path,opts);
    };
    document.querySelector('[data-act="model-menu"]').click();
  })()`);
    await sleep(500);
    await evaluate(`document.querySelector('.model-pop [data-prov=local]').click()`);
    await sleep(500);
    check('model menu lists every installed local model', await evaluate(`(() => { const o = [...document.querySelectorAll('.model-pop [data-model]')]; return o.length === 4 && /not loaded/.test(o[2].textContent) && o[3].disabled && !/not loaded/.test(o[1].textContent); })()`));
    await capturePc('picker');
    await evaluate(`document.querySelector('.model-pop [data-model=small]').click()`);
    await sleep(500);
    check('picking one that isn’t loaded asks first', await evaluate(`window.menuPosts.length === 0 && document.querySelector('#cf-text')?.textContent.includes('Helper')`));
    await evaluate(`document.querySelector('[data-cf="1"]').click()`);
    await sleep(500);
    check('then loads it for this bot', await evaluate(`window.menuPosts.length === 1 && window.menuPosts[0].model === 'small' && window.menuPosts[0].bot === 1 && window.menuPatches === 0`));
    console.log('Home sends a question once');
    for (const how of ['clicking Send', 'pressing Enter']) {
        await go('/#home');
        await evaluate(`(() => { const real = window.fetch; window.homePosts = 0; window.fetch = (u, o) => {
      if (o?.method === 'POST' && String(u).endsWith('/messages')) { window.homePosts++; return Promise.resolve(new Response('{}', { headers: { 'content-type': 'application/json' } })); }
      return real(u, o); }; const i = document.querySelector('#home-q'); i.value = 'hello'; i.focus(); })()`);
        if (how === 'clicking Send')
            await evaluate(`document.querySelector('#home-ask button[type=submit]').click()`);
        else
            for (const type of ['keyDown', 'keyUp'])
                await send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
        await sleep(500);
        check(how + ' posts the question once', await evaluate('window.homePosts') === 1, '(posts: ' + await evaluate('window.homePosts') + ')');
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
    {
        console.log('Nimbus Code review');
        // The tool buttons are toggles, and a wide screen reopens the last tools by itself: only click one that is off.
        const H2 = { 'content-type': 'application/json', cookie: 'nimbus_session=' + token };
        const call = async (method, p, b) => (await fetch(BASE + p, { method, headers: H2, body: b && JSON.stringify(b) })).json();
        const proj = await call('POST', '/api/projects', { name: 'Review demo', code: true, source: 'new', members: [1], testCmd: 'grep -q hello app.txt' });
        const { key } = await call('POST', '/api/threads', { botId: 1, title: 'Fix save', projectId: proj.id, ownBranch: true });
        const wt = String(db.prepare('SELECT worktree FROM threads WHERE id=?').get(Number(key.slice(2))).worktree);
        const T = await import('../codetask.js');
        fs.writeFileSync(path.join(wt, 'app.txt'), 'one\ntwo\nthree\nfour\nfive\nsix\n');
        const s0 = await T.snapshot(wt);
        fs.writeFileSync(path.join(wt, 'app.txt'), 'one\nhello\nthree\nfour\nfive\nsix\n');
        const s1 = await T.snapshot(wt);
        const run = Number(db.prepare("INSERT INTO runs (bot_id, thread, status, cost_usd, started_at) VALUES (1, ?, 'done', 0.05, unixepoch())").run(key).lastInsertRowid);
        db.prepare('INSERT INTO checkpoints (run_id, thread, cwd, before, after) VALUES (?,?,?,?,?)').run(run, key, wt, s0.commit, s1.commit);
        db.prepare("INSERT INTO messages (thread, author, kind, body, run_id) VALUES (?, '1', 'changes', ?, ?)").run(key, JSON.stringify({ runId: run, files: [{ file: 'app.txt', add: 1, del: 1 }], add: 1, del: 1 }), run);
        fs.writeFileSync(path.join(wt, 'app.txt'), 'one\nhello\nthree\nfour\nfive\nsix by hand\n');
        await go('/?review=1#' + key);
        await sleep(1200);
        await evaluate(`document.querySelector('[data-bt="review"]:not(.on)')?.click()`);
        await sleep(1500);
        let card = false;
        for (let i = 0; i < 20 && !card; i++) {
            await sleep(400);
            card = await evaluate(`!!document.querySelector('.cr-card')`);
        }
        check('Review opens on the decision card', card && await evaluate(`document.querySelector('.cr-dec b').textContent === 'Not checked yet'`), '(' + await evaluate(`JSON.stringify({ hash: location.hash, btn: !!document.querySelector('[data-act="code-pane"]'), acts: [...document.querySelectorAll('[data-act]')].map(b => b.dataset.act).filter(a => /code|pane|work/.test(a)), pane: document.querySelector('#codepane, .code-pane, [class*=cp-]')?.className, tabs: [...document.querySelectorAll('[data-cptab]')].map(b => b.dataset.cptab), cr: String(document.querySelector('.cr')?.innerText).slice(0, 200) })`) + ')');
        check('the project test is listed as an unchecked requirement', await evaluate(`document.querySelector('.cr-r.none')?.innerText.includes('grep -q hello app.txt')`));
        await evaluate(`document.querySelector('[data-cra="checks"]').click()`);
        let passedNow = false;
        for (let i = 0; i < 30 && !passedNow; i++) {
            await sleep(400);
            passedNow = await evaluate(`!!document.querySelector('.cr-r.ok') && document.querySelector('.cr-dec b').textContent === 'Ready for your decision'`);
        }
        check('running checks proves the requirement on these files', passedNow);
        if (process.env.SMOKE_REVIEW_SHOT) {
            const s = await send('Page.captureScreenshot', { format: 'png' });
            fs.writeFileSync(process.env.SMOKE_REVIEW_SHOT, Buffer.from(s.result.data, 'base64'));
        }
        check('the approve button names the revision on screen', await evaluate(`(() => { const b = document.querySelector('[data-cra="approve"]'); return !!b && b.title.includes(document.querySelector('.cr-facts .mono').textContent.replace('rev ', '')); })()`));
        await evaluate(`document.querySelector('[data-cc-undo]').click()`);
        let preview = false;
        for (let i = 0; i < 20 && !preview; i++) {
            await sleep(400);
            preview = await evaluate(`!!document.querySelector('[data-undo-go]')`);
        }
        check('Undo this turn shows a preview first', preview && await evaluate(`document.querySelector('.cr-undo').innerText.includes('hello')`));
        check('the preview changed nothing yet', fs.readFileSync(path.join(wt, 'app.txt'), 'utf8').includes('hello'));
        await evaluate(`document.querySelector('[data-undo-go]').click()`);
        await sleep(1500);
        check('undo keeps the later edit by hand', fs.readFileSync(path.join(wt, 'app.txt'), 'utf8') === 'one\ntwo\nthree\nfour\nfive\nsix by hand\n');
        console.log('Nimbus Code team, decisions and editions');
        const enc = encodeURIComponent(key);
        const dec = await call('POST', `/api/code3/${enc}/decisions`, { text: 'Greeting stays lowercase', why: 'tests grep for it', files: 'app.txt' });
        const team = await call('PUT', `/api/code3/${enc}/team`, { mission: 3, paths: 'src/', budget: 1.5, localOnly: true });
        const ov = await call('GET', `/api/code3/${enc}/task`);
        check('a decision is saved with the revision and shows on the task', !!dec.id && ov.decisions[0]?.text === 'Greeting stays lowercase' && !!ov.decisions[0].rev);
        const col = await call('GET', `/api/code3/${enc}/collisions`);
        check('files outside the allowed paths are flagged', team.localOnly === true && Array.isArray(col.outside) && col.outside.includes('app.txt'), JSON.stringify(col).slice(0, 200));
        const ho = await call('GET', `/api/code3/${enc}/handoff?provider=claude`);
        check('a local-only task never hands off to a cloud model', ho.blocked === true && ho.text.includes('Greeting stays lowercase'));
        const pc = await call('POST', `/api/code3/${enc}/compare`, {});
        check('compare without a second attempt says how to start one', /second attempt/i.test(pc.error || ''));
        const dest = path.join(CODE_DIR, 'edition-dest');
        fs.mkdirSync(dest);
        const G = (...a) => execFileSync('git', a, { cwd: dest, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
        G('init', '-q', '-b', 'main');
        G('commit', '-q', '--allow-empty', '-m', 'public base');
        await call('PUT', `/api/code3/${enc}/editions`, { name: 'demo', dest, branch: 'main', include: ['**'], privateMarkers: ['by hand'], checks: [] });
        execFileSync('git', ['-C', wt, 'add', '-A']);
        execFileSync('git', ['-C', wt, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'save']);
        const blk = await call('POST', `/api/code3/${enc}/editions/demo/build`, {});
        check('an edition with private text is blocked', blk.ok === false && blk.blocked?.some((b) => b.startsWith('app.txt')), JSON.stringify(blk).slice(0, 200));
        const np = await call('POST', `/api/code3/${enc}/editions/demo/push`, {});
        check('pushing an edition needs an explicit confirm', /confirm/.test(np.error || ''));
        await go('/?review=2#' + key);
        await sleep(1200);
        await evaluate(`document.querySelector('[data-bt="review"]:not(.on)')?.click()`);
        let secs = false;
        for (let i = 0; i < 20 && !secs; i++) {
            await sleep(400);
            secs = await evaluate(`!!document.querySelector('[aria-label="Decisions"] .cr-dlist') && !!document.querySelector('[aria-label="Team"]') && !!document.querySelector('[aria-label="Compare attempts"]')`);
        }
        check('Review shows compare, team and decisions', secs);
        // What a person sees while a check holds the folder, and after a restart cut one off.
        const seen = async (f) => { for (let i = 0; i < 25; i++) {
            if (await evaluate(f))
                return true;
            await sleep(200);
        } return false; };
        const testCmd = (c) => db.prepare('UPDATE projects SET test_cmd=? WHERE id=?').run(c, proj.id);
        testCmd('sleep 8');
        await call('POST', `/api/code/${enc}/tests`, {});
        testCmd('echo second');
        await call('POST', `/api/code/${enc}/tests`, {});
        check('Review says which command approval and undo are waiting for', await seen(`/sleep 8.* is running in this folder/.test(document.querySelector('.cr-card')?.innerText || '')`));
        await evaluate(`document.querySelector('[data-bt="tests"]:not(.on)')?.click()`);
        check('waiting tests say what is running ahead of them', await seen(`(() => { const t = document.querySelector('#codepane')?.innerText || ''; return /Waiting for this folder/.test(t) && /sleep 8/.test(t); })()`));
        check('they then run and pass', await seen(`!!document.querySelector('.cp-result.ok')`) || await seen(`!!document.querySelector('.cp-result.ok')`));
        db.prepare("UPDATE checks SET state='interrupted' WHERE id=(SELECT check_id FROM code_tests WHERE thread=?)").run(key);
        await go('/?review=3#' + key);
        await sleep(800);
        await evaluate(`document.querySelector('[data-bt="tests"]:not(.on)')?.click()`);
        check('tests cut off by a restart are shown as interrupted', await seen(`/Interrupted: Nimbus restarted/.test(document.querySelector('.cp-result')?.innerText || '')`));
        if (process.env.SMOKE_TEAM_SHOT) {
            await evaluate(`document.querySelector('[aria-label="Team"]').scrollIntoView()`);
            await sleep(300);
            const s = await send('Page.captureScreenshot', { format: 'png' });
            fs.writeFileSync(process.env.SMOKE_TEAM_SHOT, Buffer.from(s.result.data, 'base64'));
        }
    }
    console.log('Plugin details');
    await go('/');
    await sleep(1000);
    await evaluate(`(() => { const real = window.fetch; window.fetch = (u, o) => {
    const url = String(u);
    const j = (x) => Promise.resolve(new Response(JSON.stringify(x), { headers: { 'content-type': 'application/json' } }));
    const fd = { id: 'frontend-design@claude-plugins-official', name: 'frontend-design', version: '1.1.1', marketplace: 'claude-plugins-official', installs: 182000, description: 'Frontend design skill for UI/UX implementation: distinctive, production-grade interfaces with high design quality.' };
    if (url.includes('/api/cc-plugins/detail')) return j({ ...fd, official: true, author: 'Anthropic', category: 'development', keywords: ['ui', 'design'], homepage: 'https://github.com/anthropics/claude-plugins-public', installed: false, contents: { skills: [{ name: 'frontend-design', description: 'Create distinctive, production-grade frontend interfaces.' }], commands: [{ name: '/review-ui', description: 'Review a page for layout and accessibility issues.' }], agents: [], mcp: [], hooks: false } });
    if (url.includes('/api/cc-plugins')) return j({ installed: [], skills: [], canInstall: true, available: [fd, { id: 'playwright@claude-plugins-official', name: 'playwright', version: '', marketplace: 'claude-plugins-official', installs: 90000, description: 'Browser automation and end-to-end testing.' }] });
    return real(u, o); }; })()`);
    await evaluate(`document.querySelector('[data-act="cc-plugins"]')?.click()`);
    let rows = false;
    for (let i = 0; i < 20 && !rows; i++) {
        await sleep(300);
        rows = await evaluate(`!!document.querySelector('[data-detail]')`);
    }
    check('plugin rows open details', rows);
    await evaluate(`document.querySelector('[data-detail]').click()`);
    let pd = false;
    for (let i = 0; i < 20 && !pd; i++) {
        await sleep(300);
        pd = await evaluate(`!!document.querySelector('.pd-head h2')`);
    }
    check('the detail page shows name, description, contents and Install', pd && await evaluate(`document.querySelector('.pd-head h2').textContent === 'Frontend Design' && document.querySelector('.pd-desc').textContent.includes('production-grade') && document.querySelectorAll('.pd-list li').length === 2 && !!document.querySelector('.pd [data-install]')`));
    if (process.env.SMOKE_PLUGIN_SHOT) {
        const s = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(process.env.SMOKE_PLUGIN_SHOT, Buffer.from(s.result.data, 'base64'));
    }
    await evaluate(`document.querySelector('[data-back]').click()`);
    await sleep(300);
    check('Back returns to the list', await evaluate(`!!document.querySelector('[data-detail]') && !document.querySelector('.pd')`));
    console.log('Features');
    await go('/');
    await go('/#home');
    const shown = (sel) => evaluate(`[...document.querySelectorAll(${JSON.stringify(sel)})].some((x) => getComputedStyle(x).display !== 'none')`);
    const flip = async (id) => { await evaluate(`document.querySelector('[data-ft="${id}"]').click()`); await sleep(500); };
    await evaluate(`document.querySelector('[data-act="pro-settings"]').click()`);
    await sleep(500);
    await evaluate(`document.querySelector('[data-set="features"]').click()`);
    await sleep(600);
    check('Settings → Features has a switch per feature', await evaluate(`document.querySelectorAll('[data-ft]').length === 19 && [...document.querySelectorAll('[data-ft]')].every((x) => x.checked)`));
    await flip('images');
    check('off: the page leaves the sidebar, and Settings stays open', !await shown('.ws-nav [data-act="images"]') && await evaluate(`!!document.querySelector('.set-modal')`));
    await flip('assets');
    check('turning off Assets first says what pauses with it', await evaluate(`/Asset storage and 3D Studio need Assets/.test(document.body.innerText)`));
    await evaluate(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Turn off').click()`);
    await sleep(600);
    check('Assets, Asset storage and 3D Studio are gone', !await shown('.ws-nav [data-act="assets"], .ws-nav [data-act="studio"], [data-set="assetstorage"]'));
    await flip('images');
    await flip('assets');
    check('on again: everything is back', await shown('.ws-nav [data-act="images"]') && await shown('.ws-nav [data-act="studio"]') && await shown('[data-set="assetstorage"]'));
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
    setTimeout(() => { fs.rmSync(DATA, { recursive: true, force: true }); fs.rmSync(CODE_DIR, { recursive: true, force: true }); fs.rmSync(profile, { recursive: true, force: true }); process.exit(failed ? 1 : 0); }, 300);
});
