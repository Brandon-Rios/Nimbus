#!/usr/bin/env node
// Generated from src/bin/make-image.mts by npm run build. Edit the TypeScript source.
// Make an image on the user's ChatGPT plan and show it in the chat this bot is working in.
// Works for any bot, whatever model it runs on (ChatGPT bots can also just use their own image tool).
//   node make-image.mjs "<description>" [--no-post]
//   node make-image.mjs --from <image> [--from <marked copy>] "<what to change>"   edit an image (up to 4 --from)
// The image is also saved in this bot's folder, under images/, and its path printed, so it can go in a file or doc.
// --no-post: save it without showing it in the chat. Takes up to a few minutes.
import path from 'node:path';
const args = process.argv.slice(2), rest = [], from = [];
let noPost = false;
for (let i = 0; i < args.length; i++) {
    if (args[i] === '--no-post')
        noPost = true;
    else if (args[i] === '--from' && args[i + 1])
        from.push(path.resolve(args[++i]));
    else
        rest.push(args[i]);
}
const description = rest.join(' ').trim();
if (!description) {
    console.error('Usage: make-image.mjs [--from <image to edit>]... "<description of the image or the change>" [--no-post]');
    process.exit(2);
}
const { NIMBUS_RUN_ID: runId, NIMBUS_HOOK_TOKEN: token, NIMBUS_URL: base = 'http://127.0.0.1:8787' } = process.env;
if (!runId || !token) {
    console.error('Not inside a Nimbus bot run.');
    process.exit(2);
}
console.error('Making the image on the ChatGPT plan (this can take a minute or two)…');
const res = await fetch(`${base}/api/hook/make-image`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-nimbus-hook': token },
    body: JSON.stringify({ runId: Number(runId), description, post: !noPost, from }),
    signal: AbortSignal.timeout(6 * 60 * 1000),
}).catch((e) => ({ ok: false, status: 0, json: async () => ({ error: e.message }) }));
const out = await res.json().catch(() => ({}));
if (!res.ok) {
    console.error('Couldn’t make the image: ' + (out.error || res.status));
    process.exit(1);
}
for (const f of out.files)
    console.log(`Saved ${f.path}${out.posted ? ' (shown in the chat)' : ''}`);
if (out.text)
    console.log(out.text);
