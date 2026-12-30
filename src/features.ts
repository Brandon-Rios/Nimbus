// Features: the one list of what can be switched off in Settings → Features, and the one answer to "is it on?".
// Everything is on until someone turns it off, so an update changes nothing. Off hides a feature everywhere, refuses
// its routes (blockedBy, called for every request in server.ts), keeps its tools and instructions from bots, and stops
// its background work. Nothing is ever deleted: turning it back on brings everything back.
// A feature also counts as off while one it needs is off. Its own switch keeps its place, so it returns by itself.
import { getSetting, setSetting } from './database.js';

export type Feature = { id: string; name: string; group: string; about: string; off: string; needs: string[]; routes: RegExp[] };
const f = (id: string, group: string, name: string, about: string, off: string, routes: RegExp[], needs: string[] = []): Feature => ({ id, group, name, about, off, routes, needs });

export const FEATURES: Feature[] = [
  f('missions', 'Work', 'Missions', 'Plan bigger jobs and let several bots carry them out.', 'Tasks already running finish. The next ones wait, and the time off doesn’t count towards a mission’s limit.', [/^\/api\/(missions|benchmarks)\b/]),
  f('tasks', 'Work', 'Tasks', 'The shared task board for group chats.', 'Bots no longer see the board. Your tasks are kept.', [/^\/api\/rooms\/[^/]+\/tasks\b/]),
  f('projects', 'Work', 'Projects', 'Group chats into projects with their own instructions and files.', 'Chats in a project show as normal chats, and bots no longer get the project’s instructions.', [/^\/api\/projects\b/]),
  f('code', 'Work', 'Code', 'Work on Git repositories with a coding bot, reviews and previews.', 'Code chats are hidden, and previews and terminals stop. Your repositories and branches are kept.', [/^\/api\/code[23]?\b/, /^\/api\/git-accounts\b/, /^\/api\/projects\/[^/]+\/github$/], ['projects']),
  f('files', 'Files and media', 'Files page', 'Browse every file, with folders, stars and trash.', 'Files in chats keep working. The trash isn’t emptied while this is off.', [/^\/api\/drive\/(?!images$|thumb\/)/]),
  f('docs', 'Files and media', 'Live documents', 'Documents bots write while you watch and edit.', 'Your documents are kept, but can’t be opened.', [/^\/api\/(hook\/)?docs\b/], ['files']),
  f('images', 'Files and media', 'Images', 'The picture gallery, making images and image tags.', 'Pictures already in chats stay.', [/^\/api\/drive\/images$/, /^\/api\/hook\/make-image$/]),
  f('assets', 'Files and media', 'Assets', 'One page for everything bots made, plus free models from Poly Haven.', 'Nothing new is added from Blender. Everything on the page is kept.', [/^\/api\/studio\/(library|assets|polyhaven|settings)\b/]),
  f('assetstorage', 'Files and media', 'Asset storage', 'Keep assets in a folder or on a shared drive, scanned and tagged.', 'Scanning stops. The folder, its files and sharing in Windows or on your network stay as they are.', [/^\/api\/studio\/store\b/], ['assets']),
  f('studio', 'Files and media', '3D Studio', 'Work in Blender, Unreal and WanGP on your PC.', 'A job that is running finishes. Waiting jobs and pipelines go on when you turn it back on.', [/^\/api\/studio$/, /^\/api\/studio\/(bots|profiles|templates|wangp|jobs|pipes|recipes|checkpoints)\b/, /^\/api\/hook\/studio\b/], ['assets', 'pc']),
  f('pc', 'Bots', 'Your PC', 'Let chosen bots work on your own Windows PC.', 'Your PC stays linked, but bots can’t use it, and Nimbus can’t start a local model on it.', [/^\/api\/pc(\/(?!poll$|result$|progress$|blob\/)|$)/, /^\/pc\//, /^\/api\/hook\/pc$/, /^\/api\/local-models\/control$/, /^\/api\/studio\/convert\b/]),
  f('computers', 'Bots', 'Bot computers', 'Give a bot its own desktop to work on.', 'Bots that work on their own computer can’t run until this is on again. They are not moved to the Nimbus server.', [/^\/api\/computers\b/, /^\/api\/bots\/[^/]+\/(computer|files|file)$/, /^\/computer\//]),
  f('connectors', 'Bots', 'Connectors and plugins', 'Connect bots to outside services, add-ons and API tools.', 'Bots lose those tools from their next reply. Saved keys and settings are kept.', [/^\/api\/(marketplace|cc-plugins|plugins)\b/, /^\/api\/extras\/connectors\b/, /^\/api\/bots\/[^/]+\/(plugins|api-tools(-scan)?)\b/, /^\/api\/hook\/browser$/]),
  f('memory', 'Bots', 'Memory and learning', 'About you, team memory, self-review and shared skills.', 'Bots stop learning and no longer see shared memory. Each bot’s own notes keep working.', [/^\/api\/extras\/(facts|dream|dream-apply|skills|learning)\b/, /^\/api\/(profile|learn)\b/, /^\/api\/hook\/(facts|skill)$/]),
  f('widgets', 'Bots', 'Side-panel widgets', 'Small trackers and controls bots can offer.', 'Pinned widgets come back when you turn it on.', [/^\/api\/widgets\b/, /^\/api\/hook\/widgets$/]),
  f('routines', 'Automation', 'Routines', 'Work on a schedule, and messages you send later.', 'Routines missed while off are skipped. Messages that came due wait for you to send them.', [/^\/api\/routines\b/, /^\/api\/extras\/scheduled\b/]),
  f('playbooks', 'Automation', 'Playbooks and hand-offs', 'Saved steps, and rules that pass work between bots.', 'Watchdog alerts no longer start a playbook.', [/^\/api\/extras\/(playbooks|chains)\b/]),
  f('voice', 'More', 'Voice', 'Dictation, reading replies aloud and voice chat.', 'The speech programs on the server stop, which frees memory.', [/^\/api\/(voices|speak|transcribe(\/tidy)?)$/, /^\/api\/live\b/, /^\/api\/bots\/[^/]+\/voice$/]),
  f('infra', 'More', 'Monitoring', 'The watchdog, the change journal and the status page.', 'Outage alerts stop, and file changes are no longer kept for undo.', [/^\/api\/extras\/(journal|watches|watch-log|status-page)\b/]),
];
const byId = new Map(FEATURES.map((x) => [x.id, x]));
export const CORE = ['Home', 'Chats and group chats', 'Bots and approvals', 'Search', 'Live activity and history', 'Files in chats', 'Each bot’s own memory', 'Sign-in and security', 'Settings', 'AI accounts, usage and budgets', 'Updates', 'System status', 'Help'];

// Setting feature_<id>: nothing = on, otherwise the time it was switched off.
const offSince = (id: string) => Number(getSetting('feature_' + id)) || 0;
export const switchedOn = (id: string) => !offSince(id);
export const missing = (id: string): string[] => byId.get(id)!.needs.filter((n) => !featureOn(n));
export const featureOn = (id: string): boolean => !offSince(id) && !missing(id).length;
// Since when it has been off, for its own switch or one it needs (0 = on).
export const offAt = (id: string): number => { const all = [offSince(id), ...byId.get(id)!.needs.map(offAt)].filter(Boolean); return all.length ? Math.min(...all) : 0; };
export const nameOf = (id: string) => byId.get(id)?.name || id;
export const needers = (id: string): string[] => FEATURES.filter((x) => x.needs.includes(id)).flatMap((x) => [x.id, ...needers(x.id)]).filter((x, i, a) => a.indexOf(x) === i);
const allNeeds = (id: string): string[] => byId.get(id)!.needs.flatMap((n) => [...allNeeds(n), n]).filter((x, i, a) => a.indexOf(x) === i);

export const offMessage = (id: string) => `${nameOf(id)} ${switchedOn(id) && missing(id).length ? `needs ${missing(id).map(nameOf).join(' and ')}, which is` : 'is'} switched off. Turn it on in Settings → Features.`;
export const offError = (id: string) => Object.assign(new Error(offMessage(id)), { status: 403 });

// The feature that refuses this request, or null. A reply that was already under way when a feature was switched off
// may finish with it: runStart gives that run's start time for a bot's own calls (/api/hook/).
export function blockedBy(path: string, runStart: () => number | null = () => null): string | null {
  const hit = FEATURES.filter((x) => x.routes.some((r) => r.test(path)) && !featureOn(x.id));
  if (!hit.length) return null;
  if (path.startsWith('/api/hook/')) { const at = runStart(); if (at && hit.every((x) => at < offAt(x.id))) return null; }
  return hit.at(-1)!.id;
}

type Change = (id: string, on: boolean, since: number) => void;
const listeners: Change[] = [];
// Runs when a feature really goes on or off, also when that is because of one it needs. since: when it went off.
export const onFeature = (fn: Change) => { listeners.push(fn); };
export function setFeature(id: string, on: boolean, too: string[] = []) {
  if (!byId.has(id)) throw Object.assign(new Error('No such feature'), { status: 404 });
  const was = FEATURES.map((x) => [x.id, featureOn(x.id), offAt(x.id)] as const), now = Math.floor(Date.now() / 1000);
  for (const x of [id, ...too]) { if (on) setSetting('feature_' + x, ''); else if (!offSince(x)) setSetting('feature_' + x, String(now)); }
  for (const [x, before, since] of was) if (featureOn(x) !== before) for (const fn of listeners) try { fn(x, !before, since); } catch (e: any) { console.error('feature', x, e.message); }
}
// Off first tells which others go with it, on which others it needs: { ask } until the person agrees (yes).
export function change(id: string, on: boolean, yes = false): { ask: string[] } | null {
  if (!byId.has(id)) throw Object.assign(new Error('No such feature'), { status: 404 });
  const others = on ? allNeeds(id).filter((x) => !switchedOn(x)) : needers(id).filter(featureOn);
  if (others.length && !yes) return { ask: others };
  setFeature(id, on, on ? others : []); return null;
}
export const onMap = () => Object.fromEntries(FEATURES.map((x) => [x.id, featureOn(x.id)]));
export const list = () => FEATURES.map(({ routes: _r, ...x }) => ({ ...x, on: switchedOn(x.id), active: featureOn(x.id), waitsFor: missing(x.id), affects: needers(x.id), needsAll: allNeeds(x.id) }));
