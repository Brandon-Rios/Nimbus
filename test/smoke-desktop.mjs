// Generated from src/test/smoke-desktop.mts by npm run build. Edit the TypeScript source.
// The real Windows app (desktop/) with separate windows, checked as Windows sees them. Needs Windows, a desktop session and
// the app installed on a throwaway machine: it writes the app's settings.   node test/smoke-desktop.mjs <Nimbus.exe> [picture.png]
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), EXE = process.argv[2] || '', PICTURE = process.argv[3] || '';
if (process.platform !== 'win32' || !EXE) {
    console.log('Run this on Windows: node test/smoke-desktop.mjs <Nimbus.exe>');
    process.exit(1);
}
const PORT = 8798, DEBUG_PORT = 9338, BASE = `http://127.0.0.1:${PORT}`, PW = 'smoke-' + process.pid;
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-dt-' + n)), DATA = tmp('data-');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, ['--no-warnings', 'server.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(PORT), NIMBUS_HTTPS_PORT: '0', NIMBUS_DATA: DATA, NIMBUS_PASSWORD: PW, NIMBUS_CODE_DIR: tmp('code-'), NIMBUS_PREVIEW_PORT: '8974', NIMBUS_UPDATE_CHECK: 'off', NIMBUS_EARLY_START: '0' } });
let log = '';
srv.stdout.on('data', (d) => { log += d; });
srv.stderr.on('data', (d) => { log += d; });
let failed = 0, passed = 0;
const check = (name, ok, why = '') => { if (ok) {
    passed++;
    console.log('  ok  ', name);
}
else {
    failed++;
    console.log('  FAIL', name, JSON.stringify(why));
} };
// Windows' own view of the app's windows.
const PS = path.join(tmp('ps-'), 'win.ps1');
fs.writeFileSync(PS, `$all = ConvertFrom-Json $env:NIMBUS_WIN; $op, $h, $x, $y, $w, $t = $all
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class W {
  public delegate bool P(IntPtr h, IntPtr l); public struct R { public int L, T, Rt, B; }
  [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int t, uint f);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static List<object[]> All(uint pid) { var o = new List<object[]>(); EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); var s = new StringBuilder(200); GetWindowText(h, s, 200); var c = new StringBuilder(200); GetClassName(h, c, 200); R r; GetWindowRect(h, out r);
    if (p == pid && IsWindowVisible(h) && s.Length > 0) o.Add(new object[] { h.ToInt64(), s.ToString(), c.ToString(), r.L, r.T, r.Rt - r.L, r.B - r.T, IsIconic(h), h == GetForegroundWindow() }); return true; }, IntPtr.Zero); return o; }
}
'@
[void][W]::SetProcessDPIAware(); [Console]::OutputEncoding = [Text.Encoding]::UTF8; $p = if ($op -eq 'picture') { [IntPtr]::Zero } else { [IntPtr][long]$h }
if ($op -eq 'list') { ConvertTo-Json -Compress -InputObject @([W]::All([uint32]$h) | % { @{ h = $_[0]; title = $_[1]; cls = $_[2]; x = $_[3]; y = $_[4]; w = $_[5]; t = $_[6]; min = $_[7]; front = $_[8] } }) }
if ($op -eq 'move') { [void][W]::SetWindowPos($p, [IntPtr]::Zero, $x, $y, $w, $t, 4) }
if ($op -eq 'min') { [void][W]::ShowWindow($p, 6) }
if ($op -eq 'close') { [void][W]::PostMessage($p, 274, [IntPtr]0xF060, [IntPtr]::Zero) } # what the X sends; a bare WM_CLOSE counts as Task Manager
if ($op -eq 'answer') { [void][W]::PostMessage($p, 273, [IntPtr][int]$x, [IntPtr]::Zero) }
if ($op -eq 'picture') { $b = [Windows.Forms.SystemInformation]::VirtualScreen; $i = New-Object Drawing.Bitmap $b.Width, $b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen($b.X, $b.Y, 0, 0, $i.Size); $i.Save($h) }
`);
const ps = (...a) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PS], { encoding: 'utf8', env: { ...process.env, NIMBUS_WIN: JSON.stringify(a) } }).trim();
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
    for (let i = 0; i < 120 && !/Nimbus running/.test(log); i++)
        await sleep(250);
    if (!/Nimbus running/.test(log))
        throw new Error('server did not start:\n' + log);
    const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PW }) });
    const session = /nimbus_session=([^;]+)/.exec(login.headers.get('set-cookie') || '')?.[1];
    if (!session)
        throw new Error('login failed');
    const db = new DatabaseSync(path.join(DATA, 'nimbus.db'));
    for (let i = 1; i < 5; i++)
        db.prepare('INSERT OR REPLACE INTO bots(id, name) VALUES (?, ?)').run(i, 'Helper ' + i);
    db.close();
    const conf = path.join(process.env.APPDATA || '', 'Nimbus');
    fs.mkdirSync(conf, { recursive: true });
    fs.writeFileSync(path.join(conf, 'config.json'), JSON.stringify({ Server: BASE, AskedLink: true, AutoUpdate: false }));
    // An app run as administrator takes browser settings from the registry only, not from its environment.
    for (const hive of ['HKLM', 'HKCU'])
        execFileSync('reg', ['add', hive + '\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments', '/v', 'Nimbus.exe', '/t', 'REG_SZ', '/d', `--remote-debugging-port=${DEBUG_PORT}`, '/f'], { stdio: 'ignore' });
    const app = spawn(EXE, [], { stdio: 'ignore', env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${DEBUG_PORT}` } });
    let ended = '';
    app.on('exit', (c, sig) => { ended = `the app ended: ${c} ${sig}`; console.log('   ', ended); });
    const wins = () => JSON.parse(ps('list', app.pid) || '[]');
    const win = async (title, want = (w) => w) => { let w; for (let i = 0; i < 12; i++) {
        w = wins().find((x) => x.title === title);
        if (want(w))
            break;
        await sleep(300);
    } return w; };
    const dialog = async () => { for (let i = 0; i < 12; i++) {
        const w = wins().find((x) => x.cls === '#32770');
        if (w)
            return w;
        await sleep(300);
    } };
    const list = async () => await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
    const page = async (part) => { for (let i = 0; i < 100; i++) {
        try {
            const t = (await list()).find((x) => x.type === 'page' && x.url.includes(part));
            if (t)
                return attach(t.webSocketDebuggerUrl);
        }
        catch { /* starting */ }
        await sleep(200);
    } throw new Error('no page ' + part + ' in the app: ' + JSON.stringify([wins(), await list().catch(String)]) + execFileSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name like 'msedgewebview2%'\" | select -First 2 -Expand CommandLine"], { encoding: 'utf8' }).slice(0, 2500)); };
    try {
        const { send, ev, until } = await page(BASE);
        await send('Network.enable');
        await send('Network.setCookie', { name: 'nimbus_session', value: session, url: BASE, httpOnly: true, path: '/' });
        await send('Page.navigate', { url: BASE + '/#home' });
        await until(`location.pathname === '/'`);
        await ev(`localStorage.tourDone = '1'`);
        await send('Page.reload');
        await until(`!!window.NimbusHost?.es && !!document.querySelector('#side [data-float="bot:1"]')`, 20000);
        const float = (route) => ev(`document.querySelector('#side [data-float="${route}"]').click()`);
        console.log('Windows of their own');
        await float('bot:1');
        await float('studio');
        await float('projects');
        const a = await win('Helper 1 · Nimbus'), s = await win('3D Studio · Nimbus'), pr = await win('Projects · Nimbus');
        check('a chat and two sections are real Windows windows', a && s && pr && await ev(`!document.querySelector('.fw')`), wins());
        if (!a || !s || !pr)
            return;
        check('made by Nimbus, with its icon and menus, not a bare pop-up', [a, s, pr].every((w) => w.cls.startsWith('WindowsForms')), [a, s, pr]);
        check('not on top of each other', new Set([a, s, pr].map((w) => w.x + ',' + w.y)).size === 3, [a, s, pr]);
        const q = await page('#bot:1');
        check('the page knows it is in the Windows app', await q.until(`!!window.NimbusDesktop && !!document.querySelector('#msg')`));
        await ev(`fetch('/api/bots/2', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Renamed' }) }).then((r) => r.status)`);
        await float('bot:2');
        check('a fourth one', await win('Renamed · Nimbus'), wins());
        if (PICTURE) {
            await sleep(1500);
            ps('picture', PICTURE);
        }
        console.log('Moving, minimizing, closing');
        ps('move', a.h, -150, 90, 520, 560);
        const moved = await win('Helper 1 · Nimbus', (w) => w?.x === -150);
        check('goes past the edge of the screen', moved?.x === -150 && moved.w === 520, moved);
        ps('min', a.h);
        check('minimizes', (await win('Helper 1 · Nimbus', (w) => w?.min))?.min);
        await float('bot:1');
        const up = await win('Helper 1 · Nimbus', (w) => w && !w.min);
        check('opening it again brings back the same window', up && !up.min && up.h === a.h, wins());
        check('and puts it in front', (await win('Helper 1 · Nimbus', (w) => w?.front))?.front, wins());
        ps('close', a.h);
        check('closes, and leaves the bar', !(await win('Helper 1 · Nimbus', (w) => !w)) && await until(`document.querySelectorAll('#fw-bar .fw-chip').length === 3`), wins());
        await float('bot:1');
        const again = await win('Helper 1 · Nimbus');
        check('comes back where it was', again && again.x === -150 && again.y === 90 && again.w === 520 && again.t === 560, again);
        console.log('Unsent text');
        const q2 = await page('#bot:1');
        await q2.until(`(() => { const t = document.querySelector('#msg'); if (!t) return false; if (window.__box !== t) { window.__box = t; window.__boxAt = Date.now(); } return Date.now() - window.__boxAt > 1500; })()`, 15000);
        await q2.ev(`document.querySelector('#msg').value = 'not sent'`);
        ps('close', again.h);
        let ask = await dialog();
        check('closing asks first', ask, [wins(), await q2.ev(`[document.querySelector('#msg')?.value, window.NimbusWin?.kept]`).catch(String)]);
        if (ask) {
            ps('answer', ask.h, 7);
            await sleep(600);
            check('No keeps it', await win('Helper 1 · Nimbus'));
            ps('close', again.h);
            ask = await dialog();
            if (ask)
                ps('answer', ask.h, 6);
            check('Yes closes it', !(await win('Helper 1 · Nimbus', (w) => !w)), wins());
        }
        console.log('Docking');
        await ev(`document.querySelector('#fw-bar [data-fwin]').click()`);
        check('the arrow in the bar puts one inside Nimbus and closes its window', await until(`document.querySelectorAll('.fw').length === 1`) && !(await win('3D Studio · Nimbus', (w) => !w)), wins());
        console.log('With the main window closed to the tray');
        const mainWin = wins().find((w) => w.h !== s.h && w.h !== pr.h && !/^(Renamed|Projects) /.test(w.title));
        ps('close', mainWin.h);
        await sleep(1500);
        check('the other windows stay', !wins().some((w) => w.h === mainWin.h) && await win('Renamed · Nimbus') && await win('Projects · Nimbus'), wins());
        await fetch(BASE + '/api/bots/2', { method: 'PATCH', headers: { 'content-type': 'application/json', cookie: 'nimbus_session=' + session }, body: JSON.stringify({ name: 'Still live' }) });
        check('and stay live', await win('Still live · Nimbus'), wins());
        const all = [q2];
        check('no errors', !all.some((x) => x.errors.length), all.flatMap((x) => x.errors));
    }
    catch (e) {
        failed++;
        console.log('  FAIL', e.stack || e);
    }
    finally {
        if (failed)
            console.log(execFileSync('powershell', ['-NoProfile', '-Command', "Get-WinEvent -FilterHashtable @{LogName='Application'; Level=2; StartTime=(Get-Date).AddMinutes(-5)} -ErrorAction SilentlyContinue | select -First 3 -Expand Message; exit 0"], { encoding: 'utf8' }).slice(0, 4000));
        if (failed && PICTURE)
            try {
                ps('picture', PICTURE.replace('.png', '-end.png'));
            }
            catch { /* only for looking */ }
        try {
            execFileSync('taskkill', ['/T', '/F', '/PID', String(app.pid)], { stdio: 'ignore' });
        }
        catch { /* it ended */ }
    }
}
try {
    await main();
}
catch (e) {
    failed++;
    console.log('  FAIL', e.stack || e);
}
srv.kill();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
