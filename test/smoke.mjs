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
let log = ''; srv.stdout.on('data', (d) => { log += d; }); srv.stderr.on('data', (d) => { log += d; });
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });

let failed = 0, passed = 0;
const check = (name, cond, why = '') => { if (cond) { passed++; console.log('  ok  ', name); } else { failed++; console.log('  FAIL', name, why); } };

async function main() {
  for (let i = 0; i < 60 && !/Nimbus running/.test(log); i++) await sleep(250);
  if (!/Nimbus running/.test(log)) throw new Error('server did not start:\n' + log);

  // Sign in over HTTP to get a session cookie, and seed one pending approval for bot 1.
  const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
  const token = (login.headers.get('set-cookie') || '').match(/nimbus_session=([^;]+)/)?.[1];
  if (!token) throw new Error('login failed: ' + login.status);
  const db = new DatabaseSync(path.join(DATA, 'nimbus.db'));
  const apId = Number(db.prepare("INSERT INTO approvals (run_id, bot_id, thread, tool, input) VALUES (999100, 1, 'bot:1', 'Bash', ?)").run(JSON.stringify({ command: 'git push origin main' })).lastInsertRowid);
  db.exec("INSERT INTO bots(name) VALUES ('Writing helper'), ('Research assistant')");
  const botName = db.prepare('SELECT name FROM bots WHERE id = 1').get()?.name;

  // Chrome over the DevTools protocol.
  let targets; for (let i = 0; i < 40; i++) { try { targets = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json(); break; } catch { await sleep(250); } }
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0; const pending = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const go = async (route) => { await send('Page.navigate', { url: BASE + route }); await sleep(1800); };

  await send('Network.enable');
  await send('Network.setCookie', { name: 'nimbus_session', value: token, url: BASE, httpOnly: true, path: '/' });
  const W = Number(process.env.SMOKE_WIDTH || 1280); await send('Emulation.setDeviceMetricsOverride', { width: W, height: W < 600 ? 844 : 800, deviceScaleFactor: 1, mobile: W < 600 });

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
  if (botName) check('bot named in the list', await evaluate(`document.querySelector('#side')?.innerText.includes(${JSON.stringify(botName)})`));

  console.log('Settings');
  await go('/#home'); await sleep(300);
  await evaluate(`document.querySelector('[data-act="user-menu"]')?.click()`); await sleep(400);
  await evaluate(`document.querySelector('[data-act="pro-settings"]')?.click()`); await sleep(1200);
  check('settings menu has the find box and grouped items', await evaluate(`!!document.querySelector('#set-find') && document.querySelectorAll('.set-group').length >= 6 && !!document.querySelector('[data-set="memory"]')`));
  await evaluate(`(() => { const f = document.querySelector('#set-find'); f.value = 'compaction'; f.dispatchEvent(new Event('input')); })()`);
  check('find narrows the menu to matches', await evaluate(`[...document.querySelectorAll('[data-set]:not([hidden])')].map((b) => b.dataset.set).join(',') === 'memory'`));
  await evaluate(`(() => { const f = document.querySelector('#set-find'); f.value = ''; f.dispatchEvent(new Event('input')); })()`);
  await evaluate(`document.querySelector('[data-set="memory"]')?.click()`); await sleep(1200);
  await evaluate(`(() => { const input = document.querySelector("#s-memory_cap"); input.value = "47"; input.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  await sleep(1800);
  const saved = await fetch(BASE + '/api/settings', { headers: { cookie: 'nimbus_session=' + token } }).then((r) => r.json());
  check("memory cap persists after editing", Number(saved.memory_cap) === 47);
  check('status line reports the save', await evaluate(`document.querySelector('#set-status')?.textContent.includes('Saved')`), '(status: ' + await evaluate(`String(document.querySelector('#set-status')?.textContent)`) + ')');
  if (process.env.SMOKE_SHOT) { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(process.env.SMOKE_SHOT, Buffer.from(s.result.data, 'base64')); }

  ws.close();
}

main().catch((e) => { failed++; console.log('  FAIL', e.message); })
  .finally(() => {
    console.log(`\n${passed} passed, ${failed} failed`);
    try { chrome.kill(); } catch {}
    try { srv.kill(); } catch {}
    setTimeout(() => { fs.rmSync(DATA, { recursive: true, force: true }); fs.rmSync(profile, { recursive: true, force: true }); process.exit(failed ? 1 : 0); }, 300);
  });
