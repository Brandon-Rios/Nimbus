// Generated from src/desktops.ts by npm run build. Edit the TypeScript source.
// Live screens of bots' computers, shown at Nimbus's own address (/screen/<ticket>/), so they work behind any proxy.
// The bot controls that page, so it is kept away from Nimbus: it always runs sandboxed, as a site of its own that can't
// read Nimbus or use your sign-in. It has no cookies there, so a random ticket in the address stands for yours. A ticket
// is for one bot, and stops working when you sign out.
import http, {} from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
const RE = /^\/screen\/([a-f0-9]{48})(\/.*)$/, HOURS = 12;
const BOX = 'allow-scripts allow-forms allow-pointer-lock allow-modals allow-downloads';
// What a sandboxed page lacks and the desktop's page expects: storage, and messages to itself by address.
// It also tells Nimbus when the first live frame is up, so the still picture can go.
const SHIM = `<script>(()=>{for(const k of ['localStorage','sessionStorage']){const m=new Map();Object.defineProperty(window,k,{value:{getItem:n=>m.has(String(n))?m.get(String(n)):null,setItem:(n,v)=>{m.set(String(n),String(v))},removeItem:n=>{m.delete(String(n))},clear:()=>m.clear(),key:i=>[...m.keys()][i]??null,get length(){return m.size}}})}
const post=window.postMessage.bind(window);window.postMessage=(m,o,t)=>typeof o==='string'?post(m,'*',t):post(m,o);
const from=Object.getOwnPropertyDescriptor(MessageEvent.prototype,'origin').get;Object.defineProperty(MessageEvent.prototype,'origin',{get(){return this.source===window?location.origin:from.call(this)}})
const log=console.log.bind(console);console.log=(...a)=>{log(...a);if(/^Stream started/.test(String(a[0]))&&parent!==window)parent.postMessage({nimbusScreen:'live'},'*')}
})()</script>`;
// Only these pass from the bot's computer. Others, such as Set-Cookie or Clear-Site-Data, could touch Nimbus itself.
const PASS = ['content-type', 'content-length', 'content-encoding', 'content-range', 'accept-ranges', 'etag', 'last-modified', 'cache-control'];
const SEND = ['accept', 'accept-encoding', 'accept-language', 'content-type', 'content-length', 'range', 'if-none-match', 'if-modified-since', 'user-agent'];
const pick = (h, names) => Object.fromEntries(names.filter((n) => h[n] !== undefined).map((n) => [n, h[n]]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function createScreens(deps) {
    const tickets = new Map(), watching = new Map();
    const find = (id) => {
        const t = tickets.get(id);
        if (t && t.until > Date.now() && deps.signedIn(t.session))
            return t;
        tickets.delete(id);
        return null;
    };
    const probe = (d, path, headers = {}) => new Promise((resolve) => {
        const r = http.request({ host: d.host, port: d.port, path, headers: { host: `${d.host}:${d.port}`, authorization: d.auth, ...headers }, timeout: 3000 });
        r.on('response', (x) => { x.resume(); resolve(x.statusCode || 0); });
        r.on('upgrade', (_x, s) => { s.destroy(); resolve(101); });
        r.on('timeout', () => r.destroy());
        r.on('error', () => resolve(0));
        r.on('close', () => resolve(0));
        r.end();
    });
    // A computer counts as running before its desktop can be shown. Opening it then would leave an empty box.
    async function ready(bot, ms = 40_000) {
        if (watching.get(bot))
            return deps.desk(bot); // someone is looking at it, so it works
        const end = Date.now() + ms;
        let page = 0;
        for (;;) {
            const d = await deps.desk(bot);
            if (await probe(d, '/') === 200) {
                page ||= Date.now();
                const live = await probe(d, '/api/websockets', { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': crypto.randomBytes(16).toString('base64'), origin: `http://${d.host}:${d.port}` });
                if (live === 101 || Date.now() - page > 8000)
                    return d; // other desktop images have their live screen elsewhere
            }
            else
                deps.forget(bot);
            if (Date.now() > end)
                throw new Error('its desktop didn’t start in time. Try again in a minute.');
            await sleep(400);
        }
    }
    async function open(bot, session) {
        deps.seen(bot);
        await ready(bot);
        for (const [k, t] of tickets)
            if (t.until < Date.now())
                tickets.delete(k);
        const id = crypto.randomBytes(24).toString('hex');
        tickets.set(id, { bot, session, until: Date.now() + HOURS * 3600_000 });
        return `/screen/${id}/`;
    }
    const guard = { 'content-security-policy': `sandbox ${BOX}`, 'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
    const say = (res, code, text) => { if (res.headersSent)
        return res.destroy(); res.writeHead(code, { ...guard, 'content-type': 'text/html; charset=utf-8' }); res.end(`<!doctype html><body style="font:15px system-ui;color:#ddd;background:#111;padding:24px">${text.replace(/[<&]/g, (c) => `&#${c.charCodeAt(0)};`)}`); };
    // True when the request was for a screen (and is answered here).
    async function handle(req, res, url) {
        if (!url.pathname.startsWith('/screen/'))
            return false;
        const m = RE.exec(url.pathname), t = m && find(m[1]);
        if (!m || !t || !deps.on()) {
            say(res, 404, 'This screen was closed. Open it again from Nimbus.');
            return true;
        }
        // Nimbus's own pages may show this, but never load a script or data from it.
        if (req.headers['sec-fetch-site'] === 'same-origin' && !['iframe', 'document'].includes(String(req.headers['sec-fetch-dest']))) {
            say(res, 403, 'Not allowed');
            return true;
        }
        deps.seen(t.bot);
        let d;
        try {
            d = await deps.desk(t.bot);
        }
        catch (e) {
            say(res, 502, `Couldn’t reach the bot’s computer: ${e.message}`);
            return true;
        }
        const home = m[2] === '/';
        const up = http.request({ host: d.host, port: d.port, method: req.method, path: m[2] + url.search,
            headers: { ...pick(req.headers, SEND), ...(home ? { 'accept-encoding': 'identity' } : {}), host: `${d.host}:${d.port}`, authorization: d.auth } }, (r) => {
            const h = pick(r.headers, PASS), code = r.statusCode || 502;
            if (code === 401)
                deps.forget(t.bot); // password changed, e.g. computer recreated
            if (!home || code !== 200) {
                res.writeHead(code, { ...h, ...guard });
                return void r.pipe(res);
            }
            const parts = [];
            let size = 0;
            r.on('data', (b) => { size += b.length; if (size > 5e6)
                r.destroy();
            else
                parts.push(b); });
            r.on('error', () => res.destroy());
            r.on('end', () => {
                const html = Buffer.concat(parts).toString(), body = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (x) => x + SHIM) : SHIM + html;
                res.writeHead(200, { ...guard, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
                res.end(body);
            });
        });
        up.on('error', (e) => { deps.forget(t.bot); say(res, 502, `Couldn’t reach the bot’s computer: ${e.message}`); });
        res.on('close', () => up.destroy());
        req.pipe(up);
        return true;
    }
    async function upgrade(req, socket, head) {
        const url = new URL(req.url || '/', 'http://x'), m = RE.exec(url.pathname), t = m && find(m[1]);
        if (!m || !t || !deps.on()) {
            socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
            return;
        }
        socket.on('error', () => socket.destroy());
        let d;
        try {
            d = await deps.desk(t.bot);
        }
        catch {
            socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
            return;
        }
        deps.seen(t.bot);
        watching.set(t.bot, (watching.get(t.bot) || 0) + 1);
        const up = net.connect(d.port, d.host, () => {
            const lines = [`GET ${m[2] + url.search} HTTP/1.1`, `Host: ${d.host}:${d.port}`, `Authorization: ${d.auth}`, `Origin: http://${d.host}:${d.port}`, 'Connection: Upgrade', 'Upgrade: websocket'];
            for (const [k, v] of Object.entries(req.headers))
                if (k.startsWith('sec-websocket-'))
                    lines.push(`${k}: ${v}`);
            up.write(lines.join('\r\n') + '\r\n\r\n');
            if (head?.length)
                up.write(head);
            up.pipe(socket);
            socket.pipe(up);
        });
        // An open screen isn't idle, and signing out closes it.
        const timer = setInterval(() => { if (deps.on() && find(m[1]))
            deps.seen(t.bot);
        else
            end(); }, 30_000);
        let over = false;
        const end = () => { if (over)
            return; over = true; clearInterval(timer); watching.set(t.bot, (watching.get(t.bot) || 1) - 1); up.destroy(); socket.destroy(); };
        up.on('error', () => { deps.forget(t.bot); end(); });
        up.on('close', end);
        socket.on('close', end);
    }
    return { open, handle, upgrade };
}
