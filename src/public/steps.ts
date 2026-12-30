// How a run's steps read in the chat: chapters from what the bot said, repeats merged into one row, and names for
// what 3D apps do. Pure (no page, no network), so test/steps.mjs can check it; app.ts draws the result.
type Step = { tool?: string; text?: string; state: string; say?: string; act?: string; args?: string; cmd?: string; diff?: unknown[]; err?: string; shot?: { id: string; name: string } };
export type Row = { i: number; n: number; label: string; state: string; step: Step };
export type Chapter = { at: number; title: string; say: string; steps: { i: number; step: Step }[]; state: 'running' | 'waiting' | 'problem' | 'done'; retried: number; problems: number };

export const STUDIO: Record<string, { name: string; color: string }> = {
  blender: { name: 'Blender', color: '#e87d0d' }, unreal: { name: 'Unreal Engine', color: '#3b82f6' }, wangp: { name: 'WanGP', color: '#8b5cf6' }, houdini: { name: 'Houdini', color: '#ff4713' },
  unity: { name: 'Unity', color: '#64748b' }, godot: { name: 'Godot', color: '#478cbf' }, maya: { name: 'Maya', color: '#37a5cc' }, substance: { name: 'Substance 3D Painter', color: '#22c55e' }
};
export const studioOf = (s: Step) => { const id = /^mcp__([a-z]+)__/.exec(s.tool || '')?.[1]; return id && Object.hasOwn(STUDIO, id) ? { id, ...STUDIO[id] } : null; };
export const runStudio = (steps: Step[]) => { for (let i = steps.length - 1; i >= 0; i--) { const a = studioOf(steps[i]); if (a) return a; } return null; };

// ---------- names ----------
const plain = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/[_\W]+/g, ' ').trim().toLowerCase();
const VERBS: [RegExp, string][] = [[/^(get|read|inspect|query|check|show|info) /, 'Checked '], [/^(find|search|list) /, 'Looked for '], [/^(set|update|edit|modify|change) /, 'Changed '],
  [/^(create|add|spawn|make|new) /, 'Added '], [/^(delete|remove|destroy) /, 'Removed '], [/^(import|load) /, 'Imported '], [/^export /, 'Exported '], [/^save /, 'Saved '], [/^(move|transform) /, 'Moved '],
  [/^(render|bake) /, 'Rendered '], [/^(start) /, 'Started '], [/^(stop) /, 'Stopped '], [/^(open) /, 'Opened '], [/^(download) /, 'Downloaded '], [/^(generate) /, 'Generated ']];
export function studioLabel(s: Step): string | null {
  const app = studioOf(s); if (!app) return null;
  // Runs from before `act` was kept only have the first 90 characters of the call.
  const raw = s.text || '', own = (s.tool || '').split('__').pop() || '';
  const act = s.act || /"tool_name":"(?:[^"]*\.)?([^".…]+)"/.exec(raw)?.[1] || '', set = /"toolset_name":"([^"…]+)/.exec(raw)?.[1]?.split('.').pop() || '';
  const name = act || (/^call_tool$/i.test(own) ? '' : own), short = app.name.replace(' Engine', '').replace(' 3D Painter', '');
  if (!name) { const t = plain(set).replace(/ (dsl )?tool(set|s)$/, ''); return /python|script/.test(t) ? `Worked in ${short} with Python` : t ? `Worked in ${short}: ${t}` : `Used ${app.name}`; }
  if (/^(describe_|list_tool|search_symbols?$|get_symbol|read_me$|search_tools)/i.test(name)) return `Looked up how ${short} works`;
  if (/python|execute_.*code|run_script|execute_script/i.test(name)) return `Ran a script in ${short}`;
  if (/capture|screenshot|viewport_image/i.test(name)) return `Took a picture of ${short}`;
  if (/^StartPIE$/i.test(name)) return 'Started the game';
  if (/^StopPIE$/i.test(name)) return 'Stopped the game';
  if (/^(set|get)_?camera/i.test(name)) return /^set/i.test(name) ? 'Moved the camera' : 'Checked the camera';
  const w = plain(name); for (const [re, to] of VERBS) if (re.test(w)) return to + w.replace(re, '');
  const dsl = plain(set).replace(/ (dsl )?tool(set|s)$/, '');
  if (w === 'read' || w === 'get') return dsl ? `Checked the ${dsl}` : `Checked ${short}`;
  if (w === 'write' || w === 'set') return dsl ? `Changed the ${dsl}` : `Changed ${short}`;
  return `${short}: ${w}`;
}

// ---------- the result ----------
// What the work looks like at the end, shown under the reply: the last picture, with the other angles taken along
// with it (only looking around in between, so all of them show the same scene), and how many app steps came after.
const LOOKS = /^(get|list|find|search|describe|inspect|read|query|check|capture|take)(?![a-z])|screenshot|viewport|camera/i;
const onlyLooks = (s: Step) => { const a = studioOf(s); return !a || LOOKS.test(s.act || s.tool!.split('__').pop()!); };
export function resultOf(steps: Step[], max = 4): { shots: number[]; total: number; after: number } | null {
  const last = steps.findLastIndex((s) => !!s.shot); if (last < 0) return null;
  const shots = [last]; for (let i = last - 1; i >= 0 && shots.length < max && (steps[i].shot || onlyLooks(steps[i])); i--) if (steps[i].shot) shots.push(i);
  return { shots, total: steps.filter((s) => s.shot).length, after: steps.slice(last + 1).filter((s) => s.state === 'done' && !onlyLooks(s)).length };
}

// ---------- chapters ----------
const LEAD = /^(?:(?:okay|ok|good|great|right|so|now|next|then|first|finally|and)\b[,:]?\s+)+/i, WILL = /^(?:i['’]ll|i will|let me|let['’]s|i['’]m going to|i am going to|i need to)\s+(?:(?:now|then|also|first|just|quickly)\s+)*/i;
const strip = (s: string) => s.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*(?:[-*>#]+|\d+\.)\s+/gm, '').replace(/[*`]|(?<!\w)_|_(?!\w)/g, '').replace(/\s+/g, ' ').trim();
// "The bug is still there. Next, a look at the bones." -> "A look at the bones": the plan is the last thing said.
export function sayTitle(say: string): string {
  const parts = strip(say).split(/(?<=[.!?:])\s+(?=[A-Z"“‘'(\d])/).map((x) => x.trim()).filter(Boolean); if (!parts.length) return '';
  const plan = parts.findLast((x) => LEAD.test(x) || WILL.test(x)) || parts[parts.length - 1];
  let s = plan.replace(LEAD, '').replace(WILL, '').replace(/[.:…\s]+$/, '');
  if (s.length > 90) s = s.slice(0, 89).replace(/[\s,;]+\S*$/, '') + '…';
  return /\s/.test(s) ? s[0].toUpperCase() + s.slice(1) : ''; // "Let me look." names nothing
}
const LOOK = /^(Read|Glob|Grep|ToolSearch|WebSearch|WebFetch|LS)$/;
const kind = (s: Step) => { const a = studioOf(s); return a ? 'app:' + a.name : s.diff?.length || /^(Edit|MultiEdit|Write|NotebookEdit)$/.test(s.tool || '') ? 'edit' : LOOK.test(s.tool || '') ? 'look' : 'run'; };
const KIND_TITLE: Record<string, string> = { edit: 'Made changes', look: 'Looked things up', run: 'Ran commands' };
// A step went wrong but the bot got past it: the same tool worked later on.
const recovered = (steps: Step[], i: number) => steps.slice(i + 1).some((x) => x.state === 'done' && x.tool === steps[i].tool);

export function chaptersOf(steps: Step[]): Chapter[] {
  const cuts: { at: number; say: string }[] = [];
  steps.forEach((s, i) => { if (s.say && sayTitle(s.say)) cuts.push({ at: i, say: s.say }); });
  // Before the bot says anything (or in a run where it never does), steps group by what they do.
  const quiet = cuts.length ? cuts[0].at : steps.length, groups: { at: number; kind: string; n: number }[] = [];
  for (let i = 0; i < quiet; i++) { const k = kind(steps[i]), g = groups[groups.length - 1]; if (g && (g.kind === k || g.n < 3)) { g.n++; if (g.kind !== k && g.n <= 2) g.kind = k; } else groups.push({ at: i, kind: k, n: 1 }); }
  if (groups.length > 1 && groups[groups.length - 1].n < 3) groups.pop();
  const starts = [...(groups.length > 6 ? [groups[0]] : groups).map((g) => ({ at: g.at, say: '', title: groups.length > 6 ? 'Worked on it' : g.kind.startsWith('app:') ? `Worked in ${g.kind.slice(4)}` : KIND_TITLE[g.kind] })), ...cuts.map((c) => ({ ...c, title: sayTitle(c.say) }))];
  return starts.map((c, k) => {
    const list = steps.slice(c.at, starts[k + 1]?.at ?? steps.length).map((step, j) => ({ i: c.at + j, step }));
    const failed = list.filter((x) => x.step.state === 'error'), retried = failed.filter((x) => recovered(steps, x.i)).length;
    const problems = failed.length - retried + list.filter((x) => x.step.state === 'rejected').length;
    const state = list.some((x) => x.step.state === 'waiting') ? 'waiting' : list.some((x) => x.step.state === 'running') ? 'running' : problems ? 'problem' : 'done';
    return { at: c.at, title: c.title, say: c.say, steps: list, state, retried, problems };
  });
}
// Finished steps with the same name share a row ("Ran a script in Unreal ×18"). Anything running, waiting or wrong keeps its own.
export function rowsOf(ch: Chapter, all: Step[], label: (s: Step) => string, solo: (s: Step) => boolean = () => false): Row[] {
  const out: Row[] = [], by = new Map<string, Row>();
  for (const { i, step } of ch.steps) {
    const text = label(step), retry = step.state === 'error' && recovered(all, i), state = retry ? 'retried' : step.state;
    const key = !solo(step) && (state === 'done' || retry) ? state + text : '', had = key && by.get(key);
    if (had) { had.n++; had.step = step; continue; }
    const row = { i, n: 1, label: text, state, step }; out.push(row); if (key) by.set(key, row);
  }
  return out;
}
export const tally = (chapters: Chapter[]) => chapters.reduce((a, c) => ({ retried: a.retried + c.retried, problems: a.problems + c.problems }), { retried: 0, problems: 0 });
