#!/usr/bin/env node
// Generated from src/bin/pc.mts by npm run build. Edit the TypeScript source.
// Work on the user's Windows PC through the Nimbus PC helper. The user is asked on the PC the first time
// you touch a folder or run a command, and before you use the screen; a "no" comes back as an error: don't retry, ask in chat.
// To look at files, use ls and read. Use run only for a real PowerShell command.
// Only works inside a Nimbus bot run, for bots allowed in Server settings → Your PC.
import path from 'node:path';
const HELP = `Usage: node pc.mjs <command> [args]   (add --pc <name> to pick a PC when several are linked)
  list                         linked PCs and whether they're online
  info                         PC name, user, screens, and folders you've been allowed
  ls <folder>                  list a folder, e.g. ls "C:\\Users\\me\\Documents" (asks once per folder)
  read <file>                  copy a file from the PC into your workspace (./pc/); prints the local path
  write <local-file> <pc-path> copy a file from your workspace to the PC (pc-path = folder or full file path)
  open <path-or-url>           open a file, folder or web address on the PC for the user
  run "<powershell>"           run a PowerShell command; prints its output
  screenshot                   capture the screen into ./pc/ (open it with Read); prints size and path
  click <x> <y> [right|double] click at a point in screenshot coordinates
  move <x> <y>                 move the mouse
  type "<text>"                type text into the focused window
  key "<keys>"                 press keys: enter, tab, esc, ctrl+c, alt+f4, win+r, ctrl+shift+esc …
  scroll <amount>              scroll (positive = up, negative = down)`;
const argv = process.argv.slice(2);
let pc;
const i = argv.indexOf('--pc');
if (i >= 0) {
    pc = argv[i + 1];
    argv.splice(i, 2);
}
const [cmd, ...rest] = argv;
if (!cmd || cmd === 'help' || cmd === '--help') {
    console.log(HELP);
    process.exit(cmd ? 0 : 2);
}
const { NIMBUS_RUN_ID: runId, NIMBUS_HOOK_TOKEN: token, NIMBUS_URL: base = 'http://127.0.0.1:8787' } = process.env;
if (!runId || !token) {
    console.error('Not inside a Nimbus bot run.');
    process.exit(2);
}
const need = (n) => { if (rest.length < n) {
    console.error(HELP);
    process.exit(2);
} };
const args = {};
switch (cmd) {
    case 'list':
    case 'info':
    case 'screenshot': break;
    case 'ls':
    case 'read':
    case 'open':
        need(1);
        args.path = rest[0];
        break;
    case 'write':
        need(2);
        args.from = path.resolve(rest[0]);
        args.path = rest[1];
        args.name = path.basename(rest[0]);
        break;
    case 'run':
        need(1);
        args.command = rest.join(' ');
        break;
    case 'click':
        need(2);
        args.x = Number(rest[0]);
        args.y = Number(rest[1]);
        args.button = rest[2] || 'left';
        break;
    case 'move':
        need(2);
        args.x = Number(rest[0]);
        args.y = Number(rest[1]);
        break;
    case 'type':
        need(1);
        args.text = rest.join(' ');
        break;
    case 'key':
        need(1);
        args.keys = rest.join(' ');
        break;
    case 'scroll':
        need(1);
        args.amount = Number(rest[0]);
        break;
    default:
        console.error(`Unknown command: ${cmd}\n\n${HELP}`);
        process.exit(2);
}
const res = await fetch(`${base}/api/hook/pc`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-nimbus-hook': token },
    body: JSON.stringify({ runId: Number(runId), cmd, args, pc })
}).catch((e) => ({ ok: false, status: 0, json: async () => ({ error: e.message }) }));
const out = await res.json().catch(() => ({}));
if (!res.ok || out.ok === false) {
    console.error(out.error || `Failed (${res.status})`);
    process.exit(1);
}
if (cmd === 'list') {
    for (const p of out.pcs)
        console.log(`${p.name} (#${p.id}): ${p.online ? 'online' : 'offline'}`);
    process.exit(0);
}
if (out.saved)
    console.log(cmd === 'screenshot' ? `Screenshot ${out.width}x${out.height} saved to ${out.saved}` : `Saved to ${out.saved}`);
if (out.text !== undefined)
    console.log(out.text);
if (out.items)
    for (const it of out.items)
        console.log(`${it.dir ? '[dir] ' : '      '}${it.name}${it.dir ? '' : `  (${it.size} bytes)`}  ${it.modified || ''}`);
if (!out.saved && out.text === undefined && !out.items)
    console.log(out.message || 'Done.');
