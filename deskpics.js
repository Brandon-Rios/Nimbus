// Generated from src/deskpics.ts by npm run build. Edit the TypeScript source.
// A still of each bot's screen, shown the moment you open it while the live view connects. The last one is kept, so a
// sleeping computer has something to show too. It can show private things, so only Nimbus can read the files.
import fs from 'node:fs';
import path from 'node:path';
const MAX = 3e6, FRESH = 1500;
const isWebp = (b) => b.length > 12 && b.length < MAX && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP';
export function createPics({ dir, helper }) {
    const last = new Map(), asking = new Map(), gone = new Set();
    const file = (bot) => path.join(dir, `${Number(bot)}.webp`);
    function saved(bot) {
        const have = last.get(bot);
        if (have)
            return { ...have, live: false };
        try {
            const data = fs.readFileSync(file(bot)), at = fs.statSync(file(bot)).mtimeMs;
            if (!isWebp(data))
                return null;
            last.set(bot, { data, at, live: false });
            return last.get(bot);
        }
        catch {
            return null;
        }
    }
    async function ask(bot) {
        try {
            const { url, token } = helper();
            const r = await fetch(`${url}/computers/${bot}/picture`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000) });
            if (!r.ok || r.headers.get('content-type') !== 'image/webp') {
                await r.body?.cancel();
                return null;
            } // asleep, or a helper from before pictures
            const data = Buffer.from(await r.arrayBuffer());
            if (!isWebp(data) || gone.has(bot))
                return null;
            const pic = { data, at: Date.now(), live: true };
            last.set(bot, pic);
            fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
            fs.writeFileSync(file(bot), data, { mode: 0o600 });
            return pic;
        }
        catch {
            return null;
        }
    }
    // Its screen now, or as it was last seen. Looking never wakes the computer.
    async function get(bot) {
        const have = last.get(bot);
        if (have?.live && Date.now() - have.at < FRESH)
            return have;
        let job = asking.get(bot);
        if (!job) {
            gone.delete(bot);
            asking.set(bot, job = ask(bot).finally(() => asking.delete(bot)));
        }
        return await job || saved(bot);
    }
    function forget(bot) { gone.add(bot); last.delete(bot); fs.rmSync(file(bot), { force: true }); }
    return { get, saved, forget };
}
