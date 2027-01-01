// Generated from src/skillpack.ts by npm run build. Edit the TypeScript source.
// Skills for bots with their own computer. Claude Code reads skills from the disk of the machine it runs on, so these bots
// saw none of them. Each run gets them as plugin .zips (claude --plugin-dir): one with the bot's own, shared and server skills,
// and one for each installed plugin, under its own name so /plugin:skill works. Only skills: a plugin's hooks and servers are
// made for this machine.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
const MAX_SKILL = 5 << 20, MAX_ALL = 15 << 20, MAX_FILES = 300;
const NAME = /^[A-Za-z0-9][\w.-]{0,80}$/, LEAVE = new Set(['node_modules', '.git', '__pycache__', '.venv']);
// A .zip of these files. The same files always give the same bytes.
export function zip(files) {
    const body = [], list = [];
    let at = 0;
    for (const f of files) {
        const name = Buffer.from(f.name), data = deflateRawSync(f.data), h = Buffer.alloc(26);
        h.writeUInt16LE(20, 0);
        h.writeUInt16LE(0x800, 2);
        h.writeUInt16LE(8, 4);
        h.writeUInt16LE(0x21, 8); // names are UTF-8, deflate, 1 Jan 1980
        h.writeUInt32LE(crc32(f.data), 10);
        h.writeUInt32LE(data.length, 14);
        h.writeUInt32LE(f.data.length, 18);
        h.writeUInt16LE(name.length, 22);
        const end = Buffer.alloc(14);
        end.writeUInt32LE(((f.exec ? 0o100755 : 0o100644) << 16) >>> 0, 6);
        end.writeUInt32LE(at, 10);
        body.push(Buffer.from('PK\x03\x04'), h, name, data);
        list.push(Buffer.from('PK\x01\x02\x14\x03', 'latin1'), h, end, name);
        at += 30 + name.length + data.length;
    }
    const dir = Buffer.concat(list), tail = Buffer.alloc(22);
    tail.write('PK\x05\x06', 'latin1');
    tail.writeUInt16LE(files.length, 8);
    tail.writeUInt16LE(files.length, 10);
    tail.writeUInt32LE(dir.length, 12);
    tail.writeUInt32LE(at, 16);
    return Buffer.concat([...body, dir, tail]);
}
// One skill's files, or null when it isn't a skill or is too big. Links are never followed: a bot can write in its own
// skills folder, and a link there could point at anything on this server.
function readSkill(dir) {
    const out = [];
    let size = 0;
    const walk = (d, rel) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
            if (LEAVE.has(e.name))
                continue;
            const full = path.join(d, e.name), name = rel + e.name;
            if (e.isDirectory()) {
                if (!walk(full, name + '/'))
                    return false;
                continue;
            }
            if (!e.isFile())
                continue;
            let fd;
            try {
                fd = fs.openSync(full, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
            }
            catch {
                continue;
            }
            try {
                const st = fs.fstatSync(fd);
                if ((size += st.size) > MAX_SKILL || out.length >= MAX_FILES)
                    return false;
                out.push({ name, data: fs.readFileSync(fd), exec: !!(st.mode & 0o100) });
            }
            finally {
                fs.closeSync(fd);
            }
        }
        return true;
    };
    try {
        if (!fs.lstatSync(dir).isDirectory() || !walk(dir, ''))
            return null;
    }
    catch {
        return null;
    }
    return out.some((f) => f.name === 'SKILL.md') ? out : null;
}
// The plugins that are installed and switched on for the whole server, each with its skills folder.
export function pluginSkills(home = os.homedir()) {
    const read = (f) => { try {
        return JSON.parse(fs.readFileSync(path.join(home, '.claude', f), 'utf8'));
    }
    catch {
        return {};
    } };
    const on = read('settings.json').enabledPlugins || {}, all = read('plugins/installed_plugins.json').plugins || {};
    return Object.entries(all).filter(([id]) => on[id] === true).flatMap(([id, v]) => (Array.isArray(v) ? v : []).filter((p) => p.scope === 'user' && p.installPath).slice(0, 1).map((p) => ({ name: id.split('@')[0], dirs: [path.join(p.installPath, 'skills')] })));
}
// One .zip for each source that has skills, with an id that changes only when its skills do, and what was left out for its size.
export function packSkills(sources) {
    const packs = [], skipped = [];
    let total = 0;
    for (const src of sources) {
        if (!NAME.test(src.name) || packs.some((p) => p.name === src.name))
            continue;
        const files = [], names = [];
        for (const root of src.dirs) {
            let list = [];
            try {
                if (fs.lstatSync(root).isDirectory())
                    list = fs.readdirSync(root).sort();
            }
            catch { }
            for (const name of list) {
                if (!NAME.test(name) || names.includes(name))
                    continue; // the first one of a name wins
                const skill = readSkill(path.join(root, name)), size = skill?.reduce((n, f) => n + f.data.length, 0) || 0;
                if (!skill || total + size > MAX_ALL) {
                    if (fs.existsSync(path.join(root, name, 'SKILL.md')))
                        skipped.push(name);
                    continue;
                }
                total += size;
                names.push(name);
                files.push(...skill.map((f) => ({ ...f, name: `skills/${name}/${f.name}` })));
            }
        }
        if (!names.length)
            continue;
        const data = zip([{ name: '.claude-plugin/plugin.json', data: Buffer.from(JSON.stringify({ name: src.name, version: '1.0.0', description: 'Skills from your Nimbus server' })) }, ...files]);
        packs.push({ id: crypto.createHash('sha256').update(data).digest('hex').slice(0, 24), data, name: src.name, names });
    }
    return { packs, skipped };
}
