#!/usr/bin/env node
// Generated from src/bin/step-in.mts by npm run build. Edit the TypeScript source.
// For bots with their own computer: ask the user to do something on its screen (sign in, enter a code), and wait.
//   node step-in.mjs "<what to do, in one sentence>"
//   node step-in.mjs --wait <id>
// Works inside a Nimbus run, which provides NIMBUS_URL and NIMBUS_HOOK_TOKEN.
const { NIMBUS_URL, NIMBUS_HOOK_TOKEN } = process.env;
if (!NIMBUS_URL || !NIMBUS_HOOK_TOKEN) {
    console.error('Run this from inside a Nimbus bot run.');
    process.exit(2);
}
const args = process.argv.slice(2), until = Date.now() + 9 * 60_000; // a command can run for 10 minutes
const headers = { 'x-nimbus-hook': NIMBUS_HOOK_TOKEN, 'content-type': 'application/json' };
let id = args[0] === '--wait' ? Number(args[1]) : 0, fails = 0;
const text = id ? '' : args.join(' ').trim();
if (!id && !text) {
    console.error('Usage: step-in.mjs "<what the user should do>"  |  step-in.mjs --wait <id>');
    process.exit(2);
}
for (;;) {
    let d;
    try {
        const signal = AbortSignal.timeout(Math.max(1000, until - Date.now()));
        const res = await (id ? fetch(`${NIMBUS_URL}/api/hook/stepin/${id}`, { headers, signal }) : fetch(`${NIMBUS_URL}/api/hook/stepin`, { method: 'POST', headers, signal, body: JSON.stringify({ text }) }));
        d = await res.json();
        if (!res.ok) {
            console.error(d.error || `HTTP ${res.status}`);
            process.exit(1);
        }
        fails = 0;
    }
    catch (e) {
        if (Date.now() >= until && id)
            d = { status: 'waiting' };
        else if (++fails > 20) {
            console.error(`Couldn't reach Nimbus: ${e.message}`);
            process.exit(1);
        }
        else {
            await new Promise((r) => setTimeout(r, 3000));
            continue;
        }
    }
    if (d.id)
        id = d.id;
    const said = d.note ? ` They say: "${d.note}"` : '';
    if (d.status === 'done') {
        console.log(`The user is done and handed your computer back.${said} The page has probably changed, so take a new snapshot before you go on.`);
        break;
    }
    if (d.status === 'declined') {
        console.log(`The user can't do this now.${said} Don't ask again. Do what you can without it, and say in your reply what is left.`);
        break;
    }
    if (d.status === 'expired') {
        console.log('The user didn’t get to it. Do what you can without it, and say in your reply what is left.');
        break;
    }
    if (Date.now() >= until - 2000) {
        console.log(`Still waiting for the user. To keep waiting, run: node ${process.argv[1]} --wait ${id}`);
        break;
    }
}
export {};
