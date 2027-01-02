// Generated from src/sandbox.ts by npm run build. Edit the TypeScript source.
// Bot sandbox: start Claude Code inside bubblewrap (bwrap) so the operating system, not a text filter,
// keeps a bot away from Nimbus's data. Inside the box a bot sees:
//   - its own folder (read and write) and its own Claude Code history
//   - Nimbus's helper tools (bin/, hooks/), Claude Code, ~/opt office tools, ~/.local: read-only
//   - the rest of the system read-only, with a private /tmp
// Hidden: the rest of the home folder (Nimbus code, data/, .env, keys, other bots, ~/.ssh, ~/.claude),
// /srv, /run (so no reaching the SSH, D-Bus or systemd sockets), and every other process (its own PID namespace,
// so no reading the server's environment). OpenAI, Gemini and Grok bots also get their CLI's own login folder (~/.codex, ~/.gemini, ~/.grok).
// If a bot is set to the sandbox but bwrap doesn't work, the bot doesn't run (runner.js): never quietly unsandboxed.
//
// Setting "sandbox" (Server settings) or NIMBUS_SANDBOX: off (default) | all | bot ids, e.g. "4" or "1,4".
// "all,-7" = every bot (new ones too) except #7. Runs on bot computers aren't affected. Needs bwrap: apt install bubblewrap,
// or without root, unpack Debian's package into ~/opt/bubblewrap (apt-get download bubblewrap; dpkg -x bubblewrap_*.deb ~/opt/bubblewrap).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getSetting, DATA_DIR } from './db.js';
import { store } from './assetdir.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOME = os.homedir();
// The system's bwrap, or one unpacked into ~/opt/bubblewrap without root.
export const PRLIMIT = '/usr/bin/prlimit';
// Per-bot memory cap (address space). Node and Claude Code start under it; a runaway bot hits the cap instead of the server's memory.
const MEM_CAP = process.env.NIMBUS_BOT_MEM || String(4 * 1024 ** 3);
export const BWRAP = process.env.NIMBUS_BWRAP || ['/usr/bin/bwrap', path.join(HOME, 'opt', 'bubblewrap', 'usr', 'bin', 'bwrap')].find((p) => fs.existsSync(p)) || '/usr/bin/bwrap';
let available = null;
export const bwrapWorks = () => {
    if (available === null) {
        try {
            execFileSync(BWRAP, ['--ro-bind', '/', '/', '--unshare-pid', '--proc', '/proc', '--dev', '/dev', 'true'], { timeout: 5000, stdio: 'ignore' });
            available = true;
        }
        catch {
            available = false;
            console.error(`Nimbus: bot sandbox is on but bwrap (${BWRAP}) does not work here; sandboxed bots won't run until it does.`);
        }
    }
    return available;
};
const sandboxSetting = () => String(getSetting('sandbox', 'NIMBUS_SANDBOX') || 'off').trim().toLowerCase();
// Is this bot set to run in the sandbox? (Whether bwrap works is separate: see sandboxed and runner.js.)
export function sandboxWanted(botId, setting = sandboxSetting()) {
    if (setting === 'off' || setting === '' || process.platform !== 'linux')
        return false;
    const list = setting.split(/[\s,]+/);
    if (list.includes('-' + botId))
        return false; // "all,-7": every bot except #7
    return list.includes('all') || list.includes(String(botId));
}
export const sandboxed = (botId) => sandboxWanted(botId) && bwrapWorks();
// The setting with one bot turned on or off, keeping the rest: "all,-7" style when it's all, a list of ids otherwise.
export function toggleSandboxList(setting, botId, on) {
    const id = String(botId);
    const list = String(setting || '').trim().toLowerCase().split(/[\s,]+/).filter((x) => x && x !== 'off');
    let out;
    if (list.includes('all'))
        out = on ? list.filter((x) => x !== '-' + id) : [...new Set([...list, '-' + id])];
    else
        out = on ? [...new Set([...list, id])] : list.filter((x) => x !== id);
    out = out.filter((x) => x === 'all' || /^-?\d+$/.test(x));
    return out.length ? out.join(',') : 'off';
}
// For Settings: whether bwrap works here, where it is, and the current setting.
// Extra read-only paths a boxed bot may see, per bot: setting sandbox_access = {"4": ["~/.ssh"], ...}. Lets homelab bots that
// need the SSH key or a teammate's credential file run boxed, without seeing Nimbus data or other bots' folders.
// Never allowed: the server's data (database, secret key, admin token, .env) and the Claude login.
// Nimbus's data can live beside the code (data/) or wherever NIMBUS_DATA puts it (db.js DATA_DIR): both are protected,
// by their real paths too, so a symlink to either can't be granted instead.
const real = (p) => { try {
    return fs.realpathSync(p);
}
catch {
    return p;
} };
const DATAS = [...new Set([path.join(HERE, 'data'), DATA_DIR].flatMap((d) => [path.resolve(d), real(d)]))];
const ENVS = [...new Set([path.join(HERE, '.env'), real(path.join(HERE, '.env'))])];
const LOGIN = path.join(HOME, '.claude', '.credentials.json');
const NEVER = [...DATAS.flatMap((d) => ['nimbus.db', 'secret.key', 'admin.token'].map((f) => path.join(d, f))), ...ENVS, LOGIN, real(LOGIN)];
// A folder that holds secrets (e.g. ~/nimbus, which holds data/ and .env, or a folder holding NIMBUS_DATA) may be granted:
// wrap() covers them inside the box (masks). Never the home folder itself or anything holding the Claude login.
// Covers are placed where the box shows them: a folder granted through a symlink shows its target at the granted path.
export const masks = (abs) => {
    const r = real(abs), out = new Set();
    for (const n of new Set([...DATAS, ...ENVS])) {
        if (n.startsWith(abs + path.sep))
            out.add(n);
        else if (n.startsWith(r + path.sep))
            out.add(path.join(abs, path.relative(r, n)));
    }
    return [...out];
};
const inData = (abs) => DATAS.find((d) => abs === d || abs.startsWith(d + path.sep));
export function accessPath(p) {
    const asked = path.resolve(String(p).replace(/^~(?=\/|$)/, HOME));
    if (!asked.startsWith(HOME + path.sep))
        return null;
    for (const abs of new Set([asked, real(asked)])) { // the path as given, and where it really leads
        if (!abs.startsWith(HOME + path.sep))
            return null;
        if (NEVER.includes(abs))
            return null;
        if (LOGIN.startsWith(abs + path.sep))
            return null;
        const d = inData(abs);
        if (d && !/^bots\/\d+\/[^/]+$/.test(path.relative(d, abs)))
            return null; // only single files in a bot folder
    }
    return asked;
}
export function sandboxAccess(botId) {
    let all = {};
    try {
        all = JSON.parse(getSetting('sandbox_access') || '{}');
    }
    catch { /* bad JSON: nothing extra */ }
    return (Array.isArray(all[botId]) ? all[botId] : []).map(accessPath).filter(Boolean);
}
export const sandboxStatus = () => ({ bwrap: BWRAP, works: process.platform === 'linux' && bwrapWorks(), setting: sandboxSetting() || 'off' });
// Claude Code keeps each folder's conversations in ~/.claude/projects/<folder with every non-alphanumeric as ->.
const projectDir = (cwd) => path.join(HOME, '.claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'));
// Returns [command, args] that run cmd/args inside the box. botDir is the bot's own folder (also the cwd).
// work: extra folders the bot may change (a Nimbus Code repo); the run starts in chdir.
// homeRw: folders under the home folder the tool keeps its own login and state in (e.g. '.codex' for OpenAI bots).
// homeRo: extra read-only paths from sandbox_access (checked again by accessPath). files: attachments named in the prompt.
// Host side of a network-off box: one unix socket per loopback port, forwarding to that port on the host.
const bridges = new Map();
export function bridgeSocket(port) {
    port = Number(port);
    if (bridges.has(port))
        return bridges.get(port);
    const dir = path.join(DATA_DIR, 'netbridge');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const sock = path.join(dir, port + '.sock');
    try {
        fs.unlinkSync(sock);
    }
    catch { }
    net.createServer((c) => {
        const u = net.connect(port, '127.0.0.1');
        c.pipe(u).pipe(c);
        u.on('error', () => c.destroy());
        c.on('error', () => u.destroy());
    }).listen(sock).unref();
    bridges.set(port, sock);
    return sock;
}
// netOff: no network inside the box except the given loopback ports, bridged over unix sockets (bin/netbridge.mjs).
export function wrap(cmd, args, botDir, { sharedLogin = false, work = [], chdir = null, homeRw = [], homeLock = [], homeFiles = {}, homeRo = [], files = [], netOff = false, ports = [] } = {}) {
    if (netOff) {
        const maps = ports.filter(Boolean).map((p) => `${Number(p)}=/run/nimbus-net-${Number(p)}.sock`);
        const inner = wrap(process.execPath, [path.join(HERE, 'bin', 'netbridge.mjs'), ...maps, '--', cmd, ...args], botDir, { sharedLogin, work, chdir, homeRw, homeLock, homeFiles, homeRo, files });
        // bwrap options start right after the bwrap binary (or at 0 when bwrap is the command itself).
        const at = inner[0] === BWRAP ? 0 : inner[1].indexOf(BWRAP) + 1;
        // Sockets are bound after the box's /run tmpfs, so they go at the end of the options, before --chdir.
        const opts = inner[1], chd = opts.indexOf('--chdir', at);
        opts.splice(chd, 0, '--unshare-net', ...ports.filter(Boolean).flatMap((p) => ['--bind', bridgeSocket(p), `/run/nimbus-net-${Number(p)}.sock`]));
        return inner;
    }
    const own = path.resolve(botDir);
    const state = path.join(own, '.nimbus-sandbox');
    fs.mkdirSync(path.join(state, 'npm'), { recursive: true });
    const claudeJson = path.join(state, 'claude.json');
    if (!fs.existsSync(claudeJson))
        fs.writeFileSync(claudeJson, JSON.stringify({ hasCompletedOnboarding: true }));
    const proj = projectDir(own);
    fs.mkdirSync(proj, { recursive: true });
    const b = ['--die-with-parent', '--new-session', '--unshare-pid', '--unshare-ipc', '--unshare-uts',
        '--ro-bind', '/', '/', '--proc', '/proc', '--dev', '/dev',
        '--tmpfs', '/tmp', '--tmpfs', '/var/tmp', '--tmpfs', '/srv', '--tmpfs', '/run',
        '--unshare-cgroup-try', '--cap-drop', 'ALL',
        '--tmpfs', HOME];
    const ro = (p) => { if (fs.existsSync(p))
        b.push('--ro-bind', p, p); };
    const rw = (p) => b.push('--bind', p, p);
    for (const p of ['.npm-global', '.local', 'opt', '.cache/ms-playwright', '.claude/plugins', '.claude/skills', '.claude/settings.json'])
        ro(path.join(HOME, p));
    // Playwright MCP writes a small registry file in ms-playwright/b; give each bot its own writable copy of that folder.
    const pwReg = path.join(HOME, '.cache', 'ms-playwright', 'b');
    if (fs.existsSync(pwReg)) {
        const mine = path.join(state, 'playwright-b');
        fs.mkdirSync(mine, { recursive: true });
        b.push('--bind', mine, pwReg);
    }
    ro(path.join(HERE, 'bin'));
    ro(path.join(HERE, 'hooks'));
    // Runs without a pasted Claude token use the server's login, so they need to read it.
    if (sharedLogin)
        ro(path.join(HOME, '.claude', '.credentials.json'));
    // Inside the box root-owned files show as 'nobody', and ssh refuses included config it doesn't trust; that folder only holds
    // systemd's local-VM proxy config, which bots don't need.
    if (fs.existsSync('/etc/ssh/ssh_config.d'))
        b.push('--tmpfs', '/etc/ssh/ssh_config.d');
    for (const p of homeRo) {
        const a = accessPath(p);
        if (!a)
            continue;
        ro(a);
        // Secrets inside a granted folder: data/ becomes an empty folder, .env an empty file. The bot's own folder is bound after this.
        for (const m of masks(a))
            if (fs.existsSync(m)) {
                if (fs.statSync(m).isDirectory())
                    b.push('--tmpfs', m);
                else
                    b.push('--ro-bind', '/dev/null', m);
            }
    }
    rw(own);
    rw(proj);
    // Chat attachments this prompt names, read-only (the rest of the uploads folder stays hidden from the box).
    for (const f of files) {
        const a = path.resolve(f);
        if ((a.startsWith(path.join(DATA_DIR, 'uploads') + path.sep) || (store.online && a.startsWith(path.resolve(store.dir) + path.sep))) && fs.existsSync(a))
            ro(a);
    }
    for (const h of homeRw) {
        const p = path.join(HOME, h);
        fs.mkdirSync(p, { recursive: true });
        rw(p);
    }
    // homeLock: settings files in those folders the tool could be told to run commands from. Nimbus also runs the tool outside the box,
    // so a boxed bot may read them but not change them (made empty first, so it can't create them either).
    for (const h of homeLock) {
        const p = path.join(HOME, h);
        if (!fs.existsSync(p))
            fs.writeFileSync(p, '', { mode: 0o600 });
        ro(p);
    }
    // homeFiles: a file under the home folder this run sees another version of, read-only (Grok's settings with this bot's connectors).
    for (const [h, from] of Object.entries(homeFiles))
        b.push('--ro-bind', from, path.join(HOME, h));
    for (const w of work) {
        rw(path.resolve(w));
        const wp = projectDir(path.resolve(w));
        fs.mkdirSync(wp, { recursive: true });
        rw(wp);
    }
    b.push('--bind', claudeJson, path.join(HOME, '.claude.json'));
    b.push('--chdir', chdir || own, '--', cmd, ...args);
    // The cap wraps bwrap, so it applies to everything the box starts. It limits data memory, not address space:
    // an address-space cap makes Node's fetch fail (its WebAssembly parser reserves a large address range up front).
    if (fs.existsSync(PRLIMIT) && MEM_CAP !== '0')
        return [PRLIMIT, [`--data=${MEM_CAP}`, '--', BWRAP, ...b]];
    return [BWRAP, b];
}
// Environment for a bot run: only what tools need, never the server's .env (Google secret, passwords, …).
const KEEP = ['PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LANGUAGE', 'LC_ALL', 'LC_CTYPE', 'TERM', 'TZ', 'SHELL', 'NODE_PATH', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy'];
if (process.platform === 'win32')
    KEEP.push('SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ComSpec', 'PATHEXT', 'ProgramFiles');
// Not passed on: SSH_AUTH_SOCK (an SSH agent) and XDG_RUNTIME_DIR (the desktop session's sockets). No bot needs them, and an unboxed bot could reach them.
// Build tools installed in ~/opt (JDK, Gradle, Android SDK) go on every bot's and code thread's PATH,
// so Java and Android projects build from Nimbus Code without extra setup.
const OPT = process.env.NIMBUS_OFFICE_DIR || path.join(os.homedir(), 'opt');
const DEV = (() => {
    const env = {}, bins = [];
    const jdk = path.join(OPT, 'jdk17'), gradle = path.join(OPT, 'gradle', 'bin'), sdk = path.join(OPT, 'android-sdk');
    if (fs.existsSync(jdk)) {
        env.JAVA_HOME = jdk;
        bins.push(path.join(jdk, 'bin'));
    }
    if (fs.existsSync(gradle))
        bins.push(gradle);
    if (fs.existsSync(sdk)) {
        env.ANDROID_HOME = sdk;
        bins.push(path.join(sdk, 'platform-tools'));
    }
    return { env, bins };
})();
export function botEnv(extra, botDir, inBox) {
    const env = { ...DEV.env };
    for (const k of KEEP)
        if (process.env[k] !== undefined)
            env[k] = process.env[k];
    if (inBox)
        env.npm_config_cache = path.join(path.resolve(botDir), '.nimbus-sandbox', 'npm');
    const out = { ...env, ...extra };
    if (DEV.bins.length)
        out.PATH = [...DEV.bins, out.PATH || process.env.PATH || ''].filter(Boolean).join(path.delimiter);
    return out;
}
