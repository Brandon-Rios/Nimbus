#!/usr/bin/env node
// Generated from src/bin/studio.mts by npm run build. Edit the TypeScript source.
// 3D Studio for bots: checks, the asset library, the GPU queue, Poly Haven and pipeline steps (see studio.js).
// Only works inside a Nimbus bot run.
import path from 'node:path';
const HELP = `Usage: node studio.mjs <command> [args]
  check <file> [--profile P]            measure a model and check it against the project's rules
  profiles                              the project rules (units, budgets, names)
  assets [words] [--kind model|material|texture|image|video|audio|light]   search the user's saved assets
  asset <id>                            copy an asset into ./studio/
  add <file> --source "…" --license "…" [--kind K] [--url U] [--tags "a, b"] [--prompt "…"]   put a finished file on the Assets page
  show <asset id or model file> [--caption "…"]     put a 3D model in this chat as a live view the user can turn (GLB is best)
  make image|video "<prompt>" [--image <file or asset id>] [--seed N] [--at 2030-01-31T22:00]     WanGP on the user's PC
  make model --image <file or asset id> [--name SM_Chair]    a textured 3D model from a picture of one object
  make texture --mesh <file or asset id> --image <file or asset id>
  queue <app> <tool> '<json arguments>' [--title "…"] [--at TIME]   run one app tool later (a render, a bake, a build)
  jobs | job <id> | cancel <id>
  find "<words>" [--type models|textures|hdris]     free CC0 assets from Poly Haven
  get <id> [--type models|textures|hdris] [--res 1k|2k|4k|8k]
  submit <pipeline id> <file>           hand in the model (.glb) or picture a pipeline step asks for
  done <pipeline id> "<what you did>"   finish a pipeline step that has no file
  versioning                            Git LFS and Perforce settings for a 3D project`;
const opt = {}, rest = [], argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++)
    if (argv[i].startsWith('--') && i + 1 < argv.length)
        opt[argv[i].slice(2)] = argv[++i];
    else
        rest.push(argv[i]);
const [cmd, ...a] = rest, { NIMBUS_RUN_ID: runId, NIMBUS_HOOK_TOKEN: token, NIMBUS_URL: base = 'http://127.0.0.1:8787' } = process.env;
if (!cmd || cmd === 'help') {
    console.log(HELP);
    process.exit(cmd ? 0 : 2);
}
if (!runId || !token) {
    console.error('Not inside a Nimbus bot run.');
    process.exit(2);
}
const file = (f) => (f && !/^#?\d+$/.test(f) ? path.resolve(f) : f), need = (n) => { if (a.length < n) {
    console.error(HELP);
    process.exit(2);
} };
let args = { ...opt };
switch (cmd) {
    case 'check':
    case 'add':
        need(1);
        args.file = path.resolve(a[0]);
        break;
    case 'show':
        need(1);
        args = /^#?\d+$/.test(a[0]) ? { ...args, id: a[0].replace(/^#/, '') } : { ...args, file: path.resolve(a[0]) };
        break;
    case 'assets':
    case 'find':
        args.q = a.join(' ');
        break;
    case 'asset':
    case 'job':
    case 'cancel':
    case 'get':
        need(1);
        args.id = a[0].replace(/^#/, '');
        break;
    case 'make':
        need(1);
        args = { ...args, kind: a[0], prompt: a.slice(1).join(' '), image: file(opt.image), mesh: file(opt.mesh) };
        break;
    case 'queue':
        need(2);
        try {
            args = { ...args, app: a[0], tool: a[1], args: JSON.parse(a[2] || '{}') };
        }
        catch {
            console.error('The arguments aren’t valid JSON.');
            process.exit(2);
        }
        break;
    case 'done':
        need(2);
        args.id = a[0].replace(/^#/, '');
        args.note = a.slice(1).join(' ');
        break;
    case 'submit':
    case 'imported':
        need(2);
        args.id = a[0].replace(/^#/, '');
        args.file = path.resolve(a[1]);
        break;
    case 'profiles':
    case 'jobs':
    case 'versioning': break;
    default:
        console.error(`Unknown command: ${cmd}\n\n${HELP}`);
        process.exit(2);
}
const res = await fetch(`${base}/api/hook/studio`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-nimbus-hook': token }, body: JSON.stringify({ cmd, args }) }).catch((e) => ({ ok: false, status: 0, json: async () => ({ error: e.message }) }));
const out = await res.json().catch(() => ({}));
if (!res.ok) {
    console.error(out.error || `Failed (${res.status})`);
    process.exit(1);
}
console.log(out.text || 'Done.');
if (out.ok === false)
    process.exitCode = 3; // it needs work
