#!/usr/bin/env node
// Generated from src/bin/netbridge.mts by npm run build. Edit the TypeScript source.
// Runs inside a network-less bwrap box: listens on loopback ports and pipes each connection to a unix socket
// bound in from the host (the Claude login proxy, Nimbus itself), then runs the real command.
// Usage: netbridge.mjs <port>=<socket> ... -- <cmd> [args...]
import net from 'node:net';
import { spawn } from 'node:child_process';
const cut = process.argv.indexOf('--');
const maps = process.argv.slice(2, cut);
const [cmd, ...args] = process.argv.slice(cut + 1);
await Promise.all(maps.map((m) => {
    const [port, sock] = m.split('=');
    return new Promise((ok, fail) => net.createServer((c) => {
        const u = net.connect(sock);
        c.pipe(u).pipe(c);
        u.on('error', () => c.destroy());
        c.on('error', () => u.destroy());
    }).listen(Number(port), '127.0.0.1', () => ok(undefined)).on('error', fail));
}));
const child = spawn(cmd, args, { stdio: 'inherit' });
child.on('exit', (code, sig) => process.exit(code ?? (sig ? 1 : 0)));
for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP'])
    process.on(s, () => child.kill(s));
