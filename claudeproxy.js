// Generated from src/claudeproxy.ts by npm run build. Edit the TypeScript source.
// Keeps the Claude token out of sandboxed bots. A boxed Claude run gets a dummy token and ANTHROPIC_BASE_URL pointing here.
// This proxy (127.0.0.1 only) checks the dummy is a live run's signed token, swaps in the real token and forwards
// the request to api.anthropic.com. Unboxed runs still get the real token directly (claudeEnv).
import http from 'node:http';
import https from 'node:https';
import { claudeToken } from './claudeauth.js';
import { redact } from './redact.js';
import { localOnly } from './db.js';
import { notePlanHeaders } from './planusage.js';
export const DUMMY_PREFIX = 'sk-ant-oat01-nimbus-';
let port = 0;
// Masks secrets (keys, tokens, passwords) in every string of a JSON request body, so a credential a bot read from a file
// doesn't go to Anthropic in a prompt or tool result. Bodies that aren't JSON pass through unchanged.
export function scrubBody(buf) {
    let obj;
    try {
        obj = JSON.parse(buf.toString('utf8'));
    }
    catch {
        return buf;
    }
    const walk = (v) => typeof v === 'string' ? redact(v)
        : Array.isArray(v) ? v.map(walk)
            : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
                : v;
    return Buffer.from(JSON.stringify(walk(obj)), 'utf8');
}
// check(tokenWithoutPrefix) -> true when it belongs to a run that is live right now.
export function startClaudeProxy(listenPort, check) {
    const server = http.createServer((req, res) => {
        const auth = String(req.headers.authorization || '');
        const tok = auth.startsWith('Bearer ') ? auth.slice(7) : '';
        if (!tok.startsWith(DUMMY_PREFIX) || !check(tok.slice(DUMMY_PREFIX.length))) {
            res.writeHead(401, { 'content-type': 'application/json' });
            return res.end('{"type":"error","error":{"type":"authentication_error","message":"Not a live Nimbus run"}}');
        }
        if (localOnly()) {
            res.writeHead(403, { 'content-type': 'application/json' });
            return res.end('{"type":"error","error":{"type":"permission_error","message":"Local models only is on"}}');
        }
        const real = claudeToken();
        if (!real || !req.url.startsWith('/v1/')) {
            res.writeHead(404);
            return res.end();
        }
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
            const body = scrubBody(Buffer.concat(chunks));
            const headers = { ...req.headers, authorization: 'Bearer ' + real, host: 'api.anthropic.com', 'content-length': body.length };
            delete headers['x-api-key'];
            delete headers['transfer-encoding'];
            const up = https.request({ host: 'api.anthropic.com', port: 443, method: req.method, path: req.url, headers }, (r) => {
                try {
                    notePlanHeaders(r.headers);
                }
                catch { } // never let bookkeeping break a bot's reply
                res.writeHead(r.statusCode || 502, r.headers);
                r.pipe(res);
            });
            up.on('error', () => { if (!res.headersSent)
                res.writeHead(502); res.end(); });
            up.end(body);
        });
    });
    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(listenPort, '127.0.0.1', () => { port = server.address().port; resolve(port); });
    });
}
// The proxy's port, or 0 when it isn't running (then boxed runs get no Claude login at all).
export const claudeProxyPort = () => port;
