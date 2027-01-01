#!/usr/bin/env node
// Generated from src/bin/share-file.mts by npm run build. Edit the TypeScript source.
// For bots with their own computer: send a file from it into the chat (shown as a card with a preview and Download).
//   node send-file.mjs <path> ["caption"]        (the name it has on a bot's computer)
// A web page is sent as one file, with the styles, scripts and pictures from its own folder packed inside.
//   node send-file.mjs --finished               (Claude Code's Stop hook: sends the web pages this task wrote but didn't send)
// Works inside a Nimbus run, which provides NIMBUS_URL and NIMBUS_HOOK_TOKEN.
import fs from 'node:fs';
import path from 'node:path';
const { NIMBUS_URL, NIMBUS_HOOK_TOKEN } = process.env;
if (!NIMBUS_URL || !NIMBUS_HOOK_TOKEN) {
    console.error('Run this from inside a Nimbus bot run.');
    process.exit(2);
}
const [file, ...rest] = process.argv.slice(2);
if (!file) {
    console.error('Usage: send-file.mjs <path> ["caption"]');
    process.exit(2);
}
const MAX = 50 * 1024 * 1024;
const TYPES = { css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon',
    woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm' };
const missing = new Set();
// Only files in the page's own folder, by their real place: a page must not carry off a key from elsewhere on this computer.
function packPage(page) {
    const root = path.dirname(fs.realpathSync(page));
    let total = 0;
    const data = (ref, from, deep = 0) => {
        if (!ref || /^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref))
            return null; // on the web, or already inside
        let name = ref.replace(/[?#].*$/, '');
        try {
            name = decodeURIComponent(name);
        }
        catch { }
        const type = TYPES[path.extname(name).slice(1).toLowerCase()];
        if (!type)
            return null;
        const no = () => { if (/^[\w./ %@~-]+$/.test(name))
            missing.add(ref); return null; };
        let real = '';
        try {
            real = fs.realpathSync(name.startsWith('/') ? path.join(root, name) : path.resolve(from, name));
        }
        catch {
            return no();
        }
        if (!real.startsWith(root + path.sep) || path.relative(root, real).split(path.sep).some((p) => p.startsWith('.')) || !fs.statSync(real).isFile() || (total += fs.statSync(real).size) > MAX / 2)
            return no();
        const body = type === 'text/css' && deep < 4 ? Buffer.from(styles(fs.readFileSync(real, 'utf8'), path.dirname(real), deep + 1)) : fs.readFileSync(real);
        return `data:${type}${/^text/.test(type) ? ';charset=utf-8' : ''};base64,${body.toString('base64')}`;
    };
    const styles = (css, from, deep = 0) => css
        .replace(/(@import\s+)(["'])([^"']+)\2/g, (all, at, q, ref) => { const d = data(ref, from, deep); return d ? at + q + d + q : all; })
        .replace(/\burl\(\s*(["']?)([^"')]+)\1\s*\)/g, (all, _q, ref) => { const d = data(ref.trim(), from, deep); return d ? `url(${d})` : all; });
    return styles(fs.readFileSync(page, 'utf8'), root).replace(/<(link|script|img|source|video|audio|input)\b[^>]*>/gi, (tag, kind) => /^link$/i.test(kind) && !/\brel\s*=\s*["']?[^"'>]*\b(stylesheet|icon)\b/i.test(tag) ? tag
        : tag.replace(/(\s(?:src|href|poster)\s*=\s*)("[^"]*"|'[^']*'|[^\s>"']+)/gi, (all, at, v) => { const d = data(v.replace(/^["']|["']$/g, '').trim(), root); return d ? `${at}"${d}"` : all; }));
}
async function send(given, caption) {
    const full = path.resolve(given), st = fs.statSync(full, { throwIfNoEntry: false });
    missing.clear();
    if (!st?.isFile())
        throw Error(`there is no file at ${full}`);
    if (st.size > MAX)
        throw Error('files can be up to 50 MB');
    const body = /\.html?$/i.test(full) ? Buffer.from(packPage(full)) : fs.readFileSync(full);
    if (body.length > MAX)
        throw Error('with its pictures and styles this page is over 50 MB');
    const query = new URLSearchParams({ name: path.basename(full), caption: caption.slice(0, 2000) });
    const res = await fetch(`${NIMBUS_URL}/api/hook/share-file?${query}`, { method: 'POST', headers: { 'x-nimbus-hook': NIMBUS_HOOK_TOKEN, 'content-type': 'application/octet-stream' }, body });
    const out = await res.json().catch(() => ({}));
    if (!res.ok)
        throw Error(out.error || `HTTP ${res.status}`);
    console.log(`Sent ${out.name} (${out.size} bytes) to the chat. The user sees it there now.`);
    if (missing.size)
        console.log(`Not in the page, because they aren't in its folder: ${[...missing].slice(0, 10).join(', ')}. Fix those links and send it again.`);
}
// The web pages written since the user's last message and not sent after that, from Claude Code's own record of the chat.
// Only pages it wrote itself: one it downloaded to look at is not for the user.
function unsent(transcript) {
    let pages = new Map();
    for (const line of fs.readFileSync(transcript, 'utf8').split('\n')) {
        let j;
        try {
            j = JSON.parse(line);
        }
        catch {
            continue;
        }
        const parts = j.message?.content, list = Array.isArray(parts) ? parts : [];
        if (j.type === 'user' && !j.isMeta && !j.isCompactSummary && !j.isSidechain && !list.some((c) => c.type === 'tool_result'))
            pages = new Map();
        if (j.type !== 'assistant')
            continue;
        for (const c of list) {
            if (c.type !== 'tool_use')
                continue;
            const cmd = String(c.input?.command || ''), home = process.env.HOME || '/config';
            const add = (f) => { const at = path.resolve(j.cwd || '.', f.replace(/^(~|\$HOME|\$\{HOME\})(?=\/)/, home)); if (/\.html?$/i.test(at) && !at.includes('/node_modules/'))
                pages.set(at, path.basename(at)); };
            if (/^(Write|Edit|MultiEdit)$/.test(c.name))
                add(String(c.input?.file_path || ''));
            if (c.name !== 'Bash')
                continue;
            for (const m of cmd.matchAll(/(?:>|\btee)\s*["']?([^\s"'<>|;&]+\.html?)["']?\s*<</gi))
                add(m[1]);
            for (const m of cmd.matchAll(/<<-?\s*["']?\w+["']?\s*>\s*["']?([^\s"'<>|;&]+\.html?)/gi))
                add(m[1]);
            if (cmd.includes('send-file.mjs'))
                for (const [at, name] of pages)
                    if (cmd.includes(name))
                        pages.delete(at);
        }
    }
    return [...pages.keys()].filter((f) => fs.existsSync(f)).sort((a, b) => Number(/index\.html?$/i.test(b)) - Number(/index\.html?$/i.test(a))).slice(0, 3);
}
try {
    if (file === '--finished') {
        for (const page of unsent(JSON.parse(fs.readFileSync(0, 'utf8')).transcript_path))
            await send(page, '').catch((e) => console.error(e.message));
    } // never holds up the bot
    else
        await send(file, rest.join(' '));
}
catch (e) {
    console.error('Couldn’t send: ' + e.message);
    process.exit(1);
}
