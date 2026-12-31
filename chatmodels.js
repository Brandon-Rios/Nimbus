// Generated from src/chatmodels.ts by npm run build. Edit the TypeScript source.
// The 3D models a bot finished during one task. They go under its reply, where the chat shows them as a 3D view
// you can turn (public/viewer3d.js), so nobody has to ask for them or look on the Assets page.
import { q } from './db.js';
const made = new Map(), MOST = 6;
const SHOWS = /\.(glb|gltf|obj|stl|ply|fbx)$/i; // what the viewer opens
// Remembers a finished model for this run; a newer version of the same file takes its place. False: the viewer can't show it.
export function finishedModel(runId, f) {
    if (!f || !SHOWS.test(f.name))
        return false;
    made.set(runId, [...(made.get(runId) || []).filter((x) => x.name !== f.name), f]);
    return true;
}
// Hands them over when the reply is posted. Files the bot already put in the chat itself are left out.
export function modelsOf(runId) {
    const list = made.get(runId) || [];
    made.delete(runId);
    if (!list.length)
        return [];
    const sent = new Set(q("SELECT files FROM messages WHERE run_id=? AND files<>'[]'").all(runId).flatMap((m) => { try {
        return JSON.parse(m.files).map((f) => f.name);
    }
    catch {
        return [];
    } }));
    return list.filter((f) => !sent.has(f.name)).slice(-MOST);
}
