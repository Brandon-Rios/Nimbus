// The ArtCraft apps (getartcraft.com) bots can use on a linked PC, and which of their commands need your approval.
// Each app has its own MCP server, "<app>-cli mcp"; desktop/Craft.cs holds how it is started and keeps it to one folder.
// No imports, like studioapps.ts, which joins these to its own list.
export type CraftApp = { id: string; name: string; icon: string; color: string; desc: string; heavy: RegExp | null; craft: true };
const app = (id: string, name: string, icon: string, color: string, desc: string, heavy: RegExp | null = null): CraftApp => ({ id, name, icon, color, desc, heavy, craft: true });
const RENDER = /(^| )(render|export|bake|transcribe|denoise|track) /;
export const CRAFT_APPS: CraftApp[] = [
  app('photocraft', 'PhotoCraft', 'Ph', '#2563eb', 'Edit photos and layered images, and export them.'),
  app('lightcraft', 'LightCraft', 'Li', '#0ea5e9', 'Sort photos, develop RAW files and export them.'),
  app('vectorcraft', 'VectorCraft', 'Ve', '#ea580c', 'Draw logos, icons and other vector art.'),
  app('designcraft', 'DesignCraft', 'De', '#db2777', 'Lay out magazines, books and brochures.'),
  app('figcraft', 'FigCraft', 'Fi', '#7c3aed', 'Design screens, components and prototypes.'),
  app('stencilcraft', 'StencilCraft', 'St', '#0d9488', 'Prepare shapes and lettering for cutting machines.'),
  app('texturecraft', 'TextureCraft', 'Te', '#16a34a', 'Paint and bake textures on 3D models.', RENDER),
  app('materialcraft', 'MaterialCraft', 'Mt', '#65a30d', 'Build materials from nodes and export their maps.'),
  app('anicraft', 'AniCraft', 'An', '#dc2626', 'Draw and animate in 2D.'),
  app('filmcraft', 'FilmCraft', 'Fm', '#9333ea', 'Cut video, add titles and mix sound.', RENDER),
  app('effectcraft', 'EffectCraft', 'Ef', '#6d28d9', 'Motion graphics, compositing and visual effects.', RENDER),
  app('soundcraft', 'SoundCraft', 'So', '#0891b2', 'Record, edit and mix audio.'),
  app('loopcraft', 'LoopCraft', 'Lo', '#f59e0b', 'Make beats, melodies and songs.'),
  app('cadcraft', 'CADCraft', 'Ca', '#b91c1c', 'Technical drawings in 2D and 3D, such as DXF files.'),
  app('wordcraft', 'WordCraft', 'Wo', '#1d4ed8', 'Write and edit Word documents.'),
  app('gridcraft', 'GridCraft', 'Gr', '#15803d', 'Work in spreadsheets, with formulas and charts.'),
  app('deckcraft', 'DeckCraft', 'Dk', '#c2410c', 'Make and edit presentations.'),
  app('pdfcraft', 'PdfCraft', 'Pd', '#be123c', 'Read, edit, combine and sign PDF files.'),
  app('boxcraft', 'BoxCraft', 'Bo', '#475569', 'Look at your virtual machines and their settings.'),
  app('craftanything', 'Craft Anything', 'CA', '#57534e', 'Study how a program works and write down what is found.'),
];
const IDS = new Set(CRAFT_APPS.map((a) => a.id));
export const isCraft = (id: string) => IDS.has(id);

const words = (s: string) => ' ' + s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[^A-Za-z0-9]+/g, ' ').toLowerCase().trim() + ' ';
// Nearly everything goes through one tool that runs a named command ({ id: 'file.print' }), alone or in a list of steps.
// Not what is inside a command's parameters: a layer named “Print” is only a name.
const NAMED = new Set(['id', 'command', 'cmd', 'tool', 'method', 'action']), LISTS = new Set(['commands', 'steps', 'calls', 'script']);
export function craftNames(tool: string, input: unknown): string[] {
  const out = [tool];
  const walk = (v: unknown, key: string, depth: number, on: boolean): void => {
    if (depth > 8 || out.length > 5000) return;
    if (typeof v === 'string') {
      if (/^\s*[[{]/.test(v)) try { walk(JSON.parse(v), key, depth + 1, on); return; } catch { /* plain text */ }
      if (on && v.length < 200 && (NAMED.has(key) || LISTS.has(key))) out.push(v);
    } else if (Array.isArray(v)) {
      if (on && key === 'path' && v.every((x) => typeof x === 'string')) out.push(v.join(' ')); // a menu: ["File", "Print"]
      else for (const x of v) walk(x, key, depth + 1, on);
    } else if (v && typeof v === 'object') {
      const o = v as { [k: string]: unknown }; if (on && typeof o.name === 'string' && 'arguments' in o) out.push(o.name); // PdfCraft's tool_call
      for (const [k, x] of Object.entries(o)) walk(x, k, depth + 1, LISTS.has(k) || (on && k !== 'params'));
    }
  };
  walk(input, '', 0, true); return out.map(words);
}

// What can't be undone in the app, or reaches past it. Deleting a layer or a clip can be undone, so that doesn't ask.
const RISKS: [RegExp, string][] = [
  [/ (publish|unpublish|upload|share|collab|website|download|downloads|sign in|login|check updates|check for updates|send to|server|directory|link open|mailings finish) /, 'use the internet or another program'],
  [/ (file print|doc print|print dialog|print booklet|print markup|print documents|print score|printer setup) /, 'print'],
  [/ (transport record|record start|record audio) /, 'record with your microphone'],
  [/ (plugin|plugins|plug in|javascript|macro|macros|extension) /, 'run or add a plug-in, macro or script'],
  [/ (install|uninstall|trash|purge|revert|quit|exit app|file exit|app exit|empty trash|history clear|clear history|delete project|delete file|delete files|delete render files|close all|close project|closeall|discard) /, 'install, discard or remove something for good'],
  [/ (prefs|pref|preference|preferences|app settings|shortcuts|agents|allow agent|watch folder|edit external|external) /, 'change the app’s settings or start another program'],
  [/ (sign document|sign trust|sign id create|redact apply|unprotect|remove hidden) /, 'sign, unlock or permanently change a document'],
];
// Tools that press keys and buttons: what they do can't be told from the call.
const BLIND = /^ (call app|ui (click|drag|key|control|input|pointer|menu invoke)|menu invoke|invoke menu|pointer( gesture)?|press key|click|drag|key|dialog confirm|answer dialog) $/;
const HARMLESS = /^ (list|get|inspect|find) | (prefs|pref|preferences|shortcuts|plugins|plugin|macro|print|printers|publish|agent|share|server|library) (settings )?(get|list|info|options|papers|setup|preview|readiness|pages|schema|color profiles) $| (printer options|printer papers|print color profiles|printers|print readiness|print export pdf|file print pdf|view print layout|script check|script list|share view options|clear guides) $|^ text script $| send to (back|current layer) | (clear|cut|copy) plugin automation/;
const CODE = /(^| )(run script|script run|script set|script|eval|script ui) /;
// Drawing commands typed as text: only these leave the drawing, and "(" starts a program.
const CAD_TEXT = /(^|[\s;'._-])(quit|exit|closeall|shell|sh|start|browser|publish|share|script|scriptcall|plot|netload|appload|arx|vbarun|purge|options)(?=$|[\s;])|\(/i;
type Risk = { why: string; hard: boolean };
export function craftRisk(app: { id: string; name: string }, tool: string, input: unknown): Risk | null {
  const all = craftNames(tool, input), arg = (input && typeof input === 'object' ? input : {}) as { [k: string]: unknown };
  // Craft Anything studies programs on the PC. Beyond its own notes, every step asks; so does switching on more tools.
  if (app.id === 'craftanything' && !/^ (core (session show|targets list|target select|evidence show|evidence groups list|evidence browse|unknown\w* \w+|investigation show|journal read|person ask|brief write|plan update|hypothesis \w+|finding \w+|handoff write)|list toolsets) $/.test(all[0])) return { why: `This lets ${app.name} open, change or make something on your PC`, hard: true };
  if (app.id === 'boxcraft' && !/^ (list|get|host|explain|plan|guest|installer|machine (status|activity|log)|capture summaries) /.test(all[0])) return { why: 'This changes a virtual machine on your PC', hard: true };
  for (const n of all) if (!HARMLESS.test(n)) for (const [r, what] of RISKS) if (r.test(n)) return { why: `This can ${what} (${app.name}: ${n.trim().slice(0, 60)})`, hard: true };
  if (BLIND.test(all[0])) return { why: `This can press any button in ${app.name}`, hard: true };
  if (arg.discard_changes === true) return { why: `This closes a file in ${app.name} without saving it`, hard: true };
  if (app.id === 'cadcraft') {
    if (/^ (command line|script) $/.test(all[0])) { const m = CAD_TEXT.exec(String(arg.text ?? '')); return m ? { why: `This runs “${m[0].trim()}” in ${app.name}, which can leave the drawing`, hard: true } : null; }
  }
  // FilmCraft's “script” is a screenplay, and AniCraft's run_script is a list of its commands.
  if (app.id !== 'filmcraft' && tool !== 'anicraft_run_script' && all.some((n) => CODE.test(n) && !HARMLESS.test(n))) return { why: `This runs a script inside ${app.name} on your PC`, hard: false };
  return null;
}
const LOOKS = /(^| )(list|inspect|info|status|commands|folders|find|get|query|show|preview|search|parity) /;
export const craftReads = (app: { id: string; name: string }, tool: string, input: unknown) => {
  const own = words(tool), arg = (input && typeof input === 'object' ? input : {}) as { [k: string]: unknown };
  return (LOOKS.test(own) || /^ (anicraft document|anicraft render|read range|render page|render slide|screenshot|ui screenshot) $/.test(own)) && !['path', 'out', 'output', 'dir'].some((k) => arg[k]) && !/ (add|set|apply|clear|remove) /.test(own) && !craftRisk(app, tool, input);
};
export const CRAFT_TELL = (folder: string) => `This app works without a window on the user’s PC. ${folder ? `It uses files in ${folder} and its subfolders only: open, save and export there. If a path is refused, write it relative to that folder.` : 'It only uses files in the ArtCraft folder the user chose.'} What is open is gone when your reply ends, so save your work and export the result before you finish. Save under a new name instead of over a file you didn’t make. Work in small steps, look at a preview after each visible change, and tell the user where the files are.`;
