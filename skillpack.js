// Generated from src/skillpack.ts by npm run build. Edit the TypeScript source.
// Skills for bots with their own computer. Claude Code reads skills from the disk of the machine it runs on, so these bots
// saw none of them. Each run gets them as one plugin .zip (claude --plugin-dir): the bot's own and shared skills, then the
// server's, then those of installed plugins. Only skills: a plugin's hooks and servers are made for this machine.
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
// The skills folders of the plugins that are installed and switched on for the whole server.
export function pluginSkillDirs(home = os.homedir()) {
    const read = (f) => { try {
        return JSON.parse(fs.readFileSync(path.join(home, '.claude', f), 'utf8'));
    }
    catch {
        return {};
    } };
    const on = read('settings.json').enabledPlugins || {}, all = read('plugins/installed_plugins.json').plugins || {};
    return Object.entries(all).filter(([id]) => on[id] === true).flatMap(([, v]) => (Array.isArray(v) ? v : []).filter((p) => p.scope === 'user' && p.installPath).slice(0, 1).map((p) => path.join(p.installPath, 'skills')));
}
// → the .zip, its skills, those left out for their size, and an id that changes only when a skill does. Null without any skill.
export function packSkills(roots) {
    const files = [], names = [], skipped = [];
    let total = 0;
    for (const root of roots) {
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
        return null;
    const data = zip([{ name: '.claude-plugin/plugin.json', data: Buffer.from(JSON.stringify({ name: 'nimbus', version: '1.0.0', description: 'Skills from your Nimbus server' })) }, ...files]);
    return { id: crypto.createHash('sha256').update(data).digest('hex').slice(0, 24), data, names, skipped };
}
