// Generated from src/assetsetup.ts by npm run build. Edit the TypeScript source.
// Settings → Asset storage: which kind of setup this is, the disks it has, whether other computers can reach the folder,
// and uploading whole folders into it. Nimbus never runs anything as administrator: it shows a command, or asks Windows.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, getSetting, setSetting } from './database.js';
import { broadcast } from './events.js';
import { shotsView } from './shots.js';
import * as Dir from './assetdir.js';
import * as Scan from './assetscan.js';
import { pcList } from './pc.js';
import { pcHome, setPcHome } from './pcapps.js';
import { WANTED, skipName } from './assetwalk.js';
const err = (message, status = 400) => Object.assign(new Error(message), { status }), HERE = path.dirname(fileURLToPath(import.meta.url)), WIN = process.platform === 'win32', SHARE = 'Assets';
export { SHARE };
const text = (f) => { try {
    return fs.readFileSync(f, 'utf8');
}
catch {
    return '';
} };
const soon = (p, other, ms = 1500) => Promise.race([p.catch(() => other), new Promise((ok) => { setTimeout(() => ok(other), ms).unref(); })]);
export function where() {
    if (WIN)
        return 'windows';
    if (process.platform === 'darwin')
        return 'mac';
    if (fs.existsSync('/.dockerenv') || fs.existsSync('/run/.containerenv'))
        return 'docker';
    if (text('/run/systemd/container').trim() === 'lxc' || / lxcfs /.test(text('/proc/self/mounts')))
        return /-pve$/.test(os.release()) ? 'proxmox' : 'container';
    return 'linux';
}
const NETFS = /^(nfs\d?|cifs|smb3|fuse\.(sshfs|rclone|glusterfs)|9p|virtiofs|ceph)$/, DISKFS = /^(ext[234]|xfs|btrfs|zfs|f2fs|bcachefs|ntfs3?|exfat|vfat|fuseblk|fuse\.mergerfs)$/;
const plain = (s) => s.replace(/\\([0-7]{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
export async function disks() {
    const size = (p) => soon(fsp.statfs(p).then((s) => ({ free: Number(s.bavail) * Number(s.bsize), total: Number(s.blocks) * Number(s.bsize) })), null), out = [];
    if (WIN) {
        const own = path.parse(DATA_DIR).root.toUpperCase();
        for (const d of await Promise.all([...'CDEFGHIJKLMNOPQRSTUVWXYZ'].map(async (l) => ({ l: l + ':\\', s: await size(l + ':\\') }))))
            if (d.s?.total)
                out.push({ path: d.l, ...d.s, network: false, main: d.l === own });
    }
    else {
        const dev = fs.statSync(DATA_DIR).dev, seen = new Set(), rows = text('/proc/self/mounts').split('\n').map((l) => l.split(' ')).filter((x) => x.length > 3 && (NETFS.test(x[2]) || DISKFS.test(x[2])) && !/^\/(boot|etc|proc|sys|dev|run|snap|var\/lib\/(docker|containers|kubelet))(\/|$)/.test(plain(x[1])));
        for (const r of rows.slice(0, 60)) {
            const p = plain(r[1]);
            if (seen.has(p))
                continue;
            seen.add(p);
            const isDir = await soon(fsp.stat(p), null), s = isDir?.isDirectory() ? await size(p) : null;
            if (s?.total)
                out.push({ path: p, ...s, network: NETFS.test(r[2]), main: isDir.dev === dev });
        }
        if (!rows.length) {
            const s = await size(DATA_DIR);
            if (s)
                out.push({ path: path.parse(DATA_DIR).root, ...s, network: false, main: true });
        }
    }
    const others = out.filter((d) => !d.main && d.path !== '/' && d.free > 5e9).sort((a, b) => b.free - a.free);
    if (others[0])
        others[0].best = true;
    return out.sort((a, b) => Number(!!b.best) - Number(!!a.best) || Number(a.main) - Number(b.main) || b.free - a.free);
}
const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
const command = (dir, more = '') => WIN || process.platform === 'darwin' ? '' : `${process.getuid?.() === 0 ? '' : 'sudo '}bash ${quote(path.join(HERE, 'bin', 'share-assets.sh'))} ${quote(dir)} --owner ${os.userInfo().username}${more}`;
// ---------- sharing ----------
const answers = (port) => new Promise((ok) => { const s = net.connect({ host: '127.0.0.1', port }); s.setTimeout(1200, () => { s.destroy(); ok(false); }); s.on('connect', () => { s.destroy(); ok(true); }); s.on('error', () => ok(false)); });
export async function sharing(dir) {
    const up = await answers(445);
    if (!dir)
        return { set: false, up, name: SHARE };
    if (WIN) {
        const set = await new Promise((ok) => execFile('net.exe', ['share', SHARE], { timeout: 4000, windowsHide: true }, (e, out) => ok(!e && String(out).toLowerCase().includes(dir.toLowerCase()))));
        return { set, up, name: SHARE };
    }
    const conf = text(process.env.NIMBUS_SMB_CONF || '/etc/samba/nimbus-assets.conf');
    return { set: new RegExp(`^\\s*path = ${dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm').test(conf), up, name: SHARE };
}
export const addresses = () => Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(a.address)).map((a) => a.address).slice(0, 4);
async function under(rel) {
    let sum = 0;
    const walk = async (d, deep) => { if (deep > 20)
        return; for (const x of await fsp.readdir(d, { withFileTypes: true }).catch(() => [])) {
        const p = path.join(d, x.name);
        if (x.isDirectory())
            await walk(p, deep + 1);
        else if (x.isFile())
            sum += (await fsp.stat(p).catch(() => ({ size: 0 }))).size;
    } };
    await walk(path.join(Dir.store.dir, Dir.OWN, rel), 0);
    return sum;
}
async function view() {
    const w = where(), s = Dir.store, d = await disks(), dir = s.dir, own = dir && !WIN ? (await soon(fsp.stat(dir), null))?.dev : null, onMain = dir ? (WIN ? path.parse(dir).root.toUpperCase() === path.parse(DATA_DIR).root.toUpperCase() : own === fs.statSync(DATA_DIR).dev) : false;
    return { where: w, dir, online: s.online, why: s.why, free: s.free, total: s.total, onMain, disks: d, share: await sharing(dir), host: os.hostname(), addresses: addresses(), need: getSetting('asset_share') !== '0', backedUp: getSetting('asset_backup_ok') === '1',
        commands: dir ? { share: command(dir, ' --share'), readonly: command(dir, ' --share --read-only-user'), stop: command(dir, ' --unshare') } : null, scan: Scan.status, older: dir ? Scan.olderCount() : null, moving: Scan.moving, bin: s.online ? await soon(under('recycle'), 0, 3000) : 0, suggest: WIN ? '' : '/mnt/assets', shots: shotsView(), pcs: pcList().map((p) => ({ id: p.id, name: p.name, home: pcHome(p.id) })) };
}
// ---------- uploading a folder ----------
const MAX = 20 * 1024 ** 3;
// "My props/Chair/chair.fbx" → Imported/My props/Chair/chair.fbx. Never outside, never a hidden or unknown kind of file.
function target(input) {
    const parts = String(input || '').replace(/\\/g, '/').split('/').filter((p) => p && p !== '.');
    if (!parts.length || parts.length > 40 || parts.some((p) => p === '..' || skipName(p)))
        return null;
    const name = parts.at(-1);
    if (!WANTED(name) && !/^(licen[cs]e|copying)[\w .-]*\.?(txt|md)?$/i.test(name))
        return null;
    return ['Imported', ...parts.map(Dir.plainName)].join('/');
}
export function registerAssetSetup(route, { json, body }) {
    const on = (m, p, fn) => route(m, p, async (req, res) => { try {
        json(res, 200, (await fn(m === 'GET' ? null : await body(req, 8e6))) ?? { ok: true });
    }
    catch (e) {
        json(res, e.status || 500, { error: String(e.message || e).slice(0, 400), ...(e.command ? { command: e.command } : {}), ...(e.fresh ? { fresh: true } : {}) });
    } });
    on('GET', '/api/studio/store', async () => { await Dir.checkStore(); return view(); });
    on('POST', '/api/studio/store', async (b) => {
        if (b.need !== undefined)
            setSetting('asset_share', b.need ? '1' : '0');
        if (b.backedUp !== undefined)
            setSetting('asset_backup_ok', b.backedUp ? '1' : '0');
        if (b.dir !== undefined) {
            if (Scan.status.running || Scan.moving.running)
                throw err('Nimbus is still working in the asset folder. Try again when it’s done.', 409);
            const was = { ...Dir.store };
            let t;
            try {
                t = await Dir.testDir(b.dir, true);
            }
            catch (e) {
                if (e.need === 'rights' && !WIN)
                    e.command = command(path.resolve(String(b.dir).trim()));
                throw e;
            }
            if (was.dir && t.mark !== was.id && b.fresh !== true)
                throw Object.assign(err('That folder doesn’t hold your current library. To move the library, copy the whole folder there first, including the hidden .nimbus folder.', 409), { fresh: true });
            await Dir.setStore(b.dir, true);
            Scan.scanSoon();
        }
        return view();
    });
    on('POST', '/api/studio/store/pc', (b) => { setPcHome(b.pc, b.dir); broadcast('studio_changed', {}); return view(); });
    on('POST', '/api/studio/store/leave', async () => { if (Scan.status.running || Scan.moving.running)
        throw err('Nimbus is still working in the asset folder. Try again when it’s done.', 409); await Dir.leaveStore(); broadcast('studio_changed', {}); return view(); });
    on('POST', '/api/studio/store/scan', async () => { if (!(await Dir.checkStore()))
        throw err(Dir.store.why || 'Choose an asset folder first', 409); Scan.scanSoon(); });
    on('POST', '/api/studio/store/move', () => { Dir.needStore(Scan.olderCount().bytes); Scan.moveOlder(); });
    on('POST', '/api/studio/store/empty-bin', async () => { Dir.needStore(); await fsp.rm(path.join(Dir.store.dir, Dir.OWN, 'recycle'), { recursive: true, force: true }); });
    // Before a folder is sent: which of its files are wanted and not there yet. Picking the same folder again goes on where it stopped.
    on('POST', '/api/studio/store/plan', async (b) => {
        const list = (Array.isArray(b.files) ? b.files : []).slice(0, 50_000), send = [];
        let bytes = 0, have = 0, skipped = 0;
        for (const [i, f] of list.entries()) {
            const at = target(f?.path), size = Number(f?.size) || 0;
            if (!at || !size || size > MAX) {
                skipped++;
                continue;
            }
            const s = await fsp.stat(Dir.full(at)).catch(() => null);
            if (s?.size === size && (!f.time || Math.abs(s.mtimeMs - Number(f.time)) < 2500)) {
                have++;
                continue;
            }
            send.push(i);
            bytes += size;
        }
        Dir.needStore(bytes);
        return { send, bytes, have, skipped };
    });
    route('POST', '/api/studio/store/file', async (req, res, _p, url) => {
        let tmp = '';
        try {
            const at = target(url.searchParams.get('path')), len = Number(req.headers['content-length'] || 0);
            if (!at)
                throw err('That kind of file isn’t an asset');
            if (!len || len > MAX)
                throw err('Files can be up to 20 GB', 413);
            Dir.needStore(len);
            tmp = Dir.tmpPath();
            let got = 0;
            const out = fs.createWriteStream(tmp, { flags: 'wx' });
            await new Promise((ok, no) => { req.on('data', (c) => { got += c.length; if (got > MAX) {
                req.destroy();
                no(err('Files can be up to 20 GB', 413));
            } }); req.on('aborted', () => { out.destroy(); no(err('Upload stopped')); }); req.on('error', () => { out.destroy(); no(err('Upload stopped')); }); out.on('error', (e) => no(err(e.code === 'ENOSPC' ? 'The asset disk is full' : 'Couldn’t save the file', 507))); out.on('finish', () => ok()); req.pipe(out); });
            if (got !== len)
                throw err('Upload stopped');
            const when = Number(url.searchParams.get('time')) / 1000;
            if (when > 0 && when < Date.now() / 1000 + 86400)
                await fsp.utimes(tmp, when, when);
            let to = at;
            const ext = path.posix.extname(at);
            for (let i = 2; fs.existsSync(Dir.full(to)); i++)
                to = `${at.slice(0, at.length - ext.length)} ${i}${ext}`;
            await fsp.mkdir(path.dirname(Dir.full(to)), { recursive: true });
            await fsp.rename(tmp, Dir.full(to));
            json(res, 200, { ok: true, path: to });
        }
        catch (e) {
            if (tmp)
                await fsp.rm(tmp, { force: true }).catch(() => { });
            if (!res.headersSent)
                json(res, e.status || 500, { error: String(e.message || e) });
        }
    });
}
