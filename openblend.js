// Generated from src/openblend.ts by npm run build. Edit the TypeScript source.
// "Open in Blender" on the Assets page: opens the .blend itself, from the shared asset folder, in Blender on your PC. There are no
// copies, so its textures work and what you save in Blender is in Assets at once. The Windows app asks you once about the folder.
import fs from 'node:fs';
import os from 'node:os';
import { getSetting, setSetting } from './db.js';
import { readUpload } from './files.js';
import { SHARE, addresses, sharing } from './assetsetup.js';
import * as Dir from './assetdir.js';
import * as Apps from './pcapps.js';
import * as PC from './pc.js';
const err = (message, status = 400) => Object.assign(new Error(message), { status }), NOBODY = 'Nimbus';
const CONNECT = 'Your PC can’t open the shared asset folder. In the Nimbus app on that PC, go to Settings → Asset storage and press Connect drive. Then try again.';
// Addresses of this machine that a PC has the shared folder open on right now (Linux). Windows keeps its login for that exact address.
function inUse() {
    try {
        return [...new Set(fs.readFileSync('/proc/net/tcp', 'utf8').split('\n').slice(1).map((l) => l.trim().split(/\s+/)).filter((c) => c[3] === '01' && c[1]?.endsWith(':01BD')).map((c) => c[1].slice(0, 8).match(/../g).reverse().map((x) => parseInt(x, 16)).join('.')))].filter((a) => !a.startsWith('127.'));
    }
    catch {
        return [];
    }
}
const known = () => { try {
    return JSON.parse(String(getSetting('studio_pc_share') || '{}'));
}
catch {
    return {};
} };
export async function openBlend(a, fileId) {
    const f = [a.file, ...a.parts].find((x) => x.id === String(fileId || a.file.id));
    if (!f || !/\.blend$/i.test(f.name))
        throw err('That isn’t a Blender file');
    const up = readUpload(f.id);
    if (!up || up.missing)
        throw err('That file isn’t there right now', 404);
    if (!up.at || !Dir.store.dir)
        throw err('Only files in the asset folder can be opened directly. Download this one instead.');
    if (!Dir.store.online)
        throw err('The asset folder is disconnected right now', 503);
    const all = PC.pcList().filter((p) => p.online), pc = Apps.appPc('blender') || all[0];
    if (!pc)
        throw err(PC.pcList().length ? 'Your PC is offline. Start the Nimbus app there.' : 'No PC is linked. Link one in Settings → Your PC.', 409);
    if (!(await sharing(Dir.store.dir)).set)
        throw err('The asset folder isn’t shared yet. Share it in Settings → Asset storage, so your PC can open files from it.', 409);
    const was = known()[pc.id], hosts = [...new Set([was, ...inUse(), ...addresses().slice(0, 1), os.hostname()].filter(Boolean))].slice(0, 3), denied = (e) => /didn't allow|paused/i.test(String(e.message));
    for (const host of hosts) {
        const root = `\\\\${host}\\${SHARE}`;
        let there = false;
        try {
            // Asked for the whole folder, "Always allow" covers every file in it; asked for one file, you would be asked again and again.
            await Apps.pcLook(pc, 'ls', { path: root }, NOBODY);
            there = true;
            await Apps.pcLook(pc, 'open', { path: `${root}\\${String(up.at).replaceAll('/', '\\')}` }, NOBODY);
        }
        catch (e) {
            if (denied(e))
                throw err(/paused/i.test(e.message) ? 'PC access is paused in the Nimbus app on your PC' : 'You didn’t allow it on your PC', 403);
            if (/no application|not associated|1155/i.test(e.message))
                throw err('Windows doesn’t know which program opens .blend files. On your PC, right-click a .blend file, choose Open with → Blender, and tick Always.', 409);
            if (/didn’t answer|offline/i.test(e.message))
                throw err('Your PC didn’t answer. It may be waiting for you to allow the folder.', 504);
            if (there)
                throw err(`Windows couldn’t open it: ${String(e.message).slice(0, 200)}`, 502);
            continue; // not reachable by this address
        }
        if (was !== host)
            setSetting('studio_pc_share', JSON.stringify({ ...known(), [pc.id]: host }));
        return { pc: pc.name, name: f.name };
    }
    throw err(CONNECT, 409);
}
