// The 3D apps bots can use on a linked PC, and which of their tools need your approval. No other imports, so the gate,
// the plugin list and the relay (pcapps.ts) share one set of rules. ArtCraft's apps and rules are in craftapps.ts.
import { CRAFT_APPS, craftNames, craftReads, craftRisk, isCraft } from './craftapps.js';
export type StudioApp = { id: string; name: string; icon: string; color: string; desc: string; heavy: RegExp | null; craft?: boolean };
const RENDER = /render|bake|cook|package|build_?light|simulate/i;
export const STUDIO_APPS: StudioApp[] = [
  { id: 'blender', name: 'Blender', icon: 'Bl', color: '#e87d0d', desc: 'Build and edit scenes, models and materials in Blender on your PC.', heavy: RENDER },
  { id: 'unreal', name: 'Unreal Engine', icon: 'UE', color: '#3b82f6', desc: 'Work in your open Unreal project: actors, Blueprints, materials and levels (Unreal MCP, UE 5.8+).', heavy: RENDER },
  { id: 'wangp', name: 'WanGP', icon: 'Wa', color: '#8b5cf6', desc: 'Make images, video and 3D models with the open models on your PC.', heavy: /generate|postprocess|render_3d/i },
  { id: 'houdini', name: 'Houdini', icon: 'Ho', color: '#ff4713', desc: 'Node networks, simulations and USD stages in Houdini on your PC.', heavy: RENDER },
  { id: 'unity', name: 'Unity', icon: 'Un', color: '#64748b', desc: 'Scenes, prefabs and scripts in your open Unity project.', heavy: RENDER },
  { id: 'godot', name: 'Godot', icon: 'Go', color: '#478cbf', desc: 'Scenes and scripts in your open Godot project.', heavy: RENDER },
  { id: 'maya', name: 'Maya', icon: 'Ma', color: '#37a5cc', desc: 'Model, rig and animate in Maya on your PC.', heavy: RENDER },
  { id: 'substance', name: 'Substance 3D Painter', icon: 'Sp', color: '#22c55e', desc: 'Layers, smart materials and texture export in Substance 3D Painter.', heavy: RENDER },
  ...CRAFT_APPS,
];
export const studioApp = (id: unknown) => STUDIO_APPS.find((a) => a.id === id) || null;
export function studioTool(tool: string) { const m = /^mcp__([a-z]+)__(.+)$/.exec(tool); const app = m && studioApp(m[1]); return m && app ? { app, name: m[2] } : null; }

// Some servers have one tool that runs others (WanGP's toolboxes, Unreal's tool search): look at what is inside too.
type Json = Record<string, unknown>;
const INNER = ['action', 'tool', 'tool_name', 'toolName', 'function', 'operation', 'method'];
function names(tool: string, input: Json, depth = 0): string[] {
  const out = [tool];
  for (const k of INNER) if (typeof input[k] === 'string' && (input[k] as string).length < 120 && !/\n/.test(input[k] as string)) out.push((input[k] as string).split('.').pop()!); // Unreal: editor_toolset.toolsets.python_scripting.PythonScriptingTools.read_me
  if (depth < 3) for (const k of ['arguments', 'args', 'params', 'parameters', 'input']) { const v = input[k]; if (v && typeof v === 'object' && !Array.isArray(v)) out.push(...names('', v as Json, depth + 1)); }
  return out;
}
const words = (s: string) => ' ' + s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[^A-Za-z0-9]+/g, ' ').toLowerCase().trim() + ' ';
const DESTROYS = / (delete|remove|destroy|purge|clear|wipe|reset|cancel|kill|quit|exit|uninstall|overwrite|revert|new scene|new file|open file|load file|import addon|submit|checkin|publish|package) /;
const RUNS_CODE = / (execute|exec|eval|run|script|python|hscript|vex|mel|gdscript|console|cmd|shell|code) /;
const READS = /^ ?(get|list|find|search|describe|inspect|read|info|status|view|screenshot|capture|check|query|validate|show|help|count|models|templates) /;

// Code a bot wants to run inside an app. This is a text check, not a sandbox: it only decides whether you're asked.
// Plain work in the app goes ahead. The rest asks, in two kinds: "always allow" for a bot's scripts in that app covers RISKY,
// but never HARD: deleting, quitting, other programs, the network, opening files directly, and code that hides what it does.
const PLAIN_IMPORTS = new Set(['bpy', 'bmesh', 'mathutils', 'math', 'random', 'colorsys', 'itertools', 'functools', 'collections', 'json', 'time', 'numpy', 'typing', 'asyncio', 're', 'copy', 'string', 'datetime', 'statistics', 'dataclasses', 'enum', 'textwrap', 'operator', 'traceback', 'unreal', 'hou', 'maya', 'pymel']);
const RISKY = /(?<!\bre\s*\.\s*)\b(open|exec|eval|compile|__\w+__|getattr|setattr|globals|locals|vars|breakpoint|input)\s*\(|__(import|builtins|class|subclasses|globals|dict|loader|spec)\w*__|\b(os|sys|subprocess|shutil|socket|pathlib|urllib|requests|http|ctypes|importlib|pickle|marshal|builtins|tempfile|glob|io)\b\s*\.|\b(app\.handlers|app\.timers|utils\.(execfile|load_\w+)|addon_\w+|preferences|wm\.(save|open|read|quit|url|path|link|append|obj|stl|ply|fbx|usd|alembic|collada|gpencil|console|batch)\w*|export_scene|import_scene|export_mesh|import_mesh|ops\.script|ops\.text|ops\.image\.(save|open)\w*|ops\.file|ops\.sound|ops\.render\.render|read_factory\w*|driver_namespace|driver_add|register_class|as_module|libraries\.(load|write))\b|\b(delete_asset|delete_directory|delete_loaded\w*|consolidate_assets|execute_console_command|quit_editor|unregister\w*|hipFile|cmds\.(file|sysFile|system)|batch_remove|orphans_purge|PythonScriptLibrary|hscript|(save|save_as|open|recover_\w+)_mainfile|quit_blender|read_homefile|save_render|tofile|fromfile|loadtxt|savetxt|memmap)\b|\b(np|numpy)\.(load|save)\w*|=\s*(open|exec|eval)\b/;
const HARD = new RegExp([
  /(?<!\bre\s*\.\s*)\b(open|exec|eval|compile|breakpoint|input|globals|locals|vars|__\w+__)\s*\(|=\s*(open|exec|eval)\b|__\w+__/, // files, and code that makes code
  /\b_?(os|sys|subprocess|shutil|socket|pathlib|urllib|requests|http|ctypes|importlib|pickle|marshal|builtins|tempfile|glob|io)\b\s*\./, /\.\s*_?(os|sys|subprocess|shutil|socket|ctypes|importlib|builtins)\b/,
  /\.\s*(system|popen|Popen|startfile|spawn[lv]\w*)\s*\(|\b(create_subprocess_\w+|subprocess_(exec|shell)|open_(unix_)?connection|start_(unix_)?server|create_(unix_)?(connection|server)|create_datagram_endpoint)\b/, // other programs and the network
  /\b(delete_asset\w*|delete_directory|delete_loaded\w*|consolidate_assets|batch_remove|orphans_purge|quit_(editor|game|blender)|launch_(external_)?url|PythonScriptLibrary|hscript|hipFile|cmds\.(file|sysFile|system))\b/,
  /\b(utils\.(execfile|load_\w+)|addon_\w+|preferences|wm\.(open|read|quit|url|path|console|batch)\w*|ops\.(script|text|file)|as_module|read_factory\w*|read_homefile|(open|recover_\w+)_mainfile)\b|\b(tofile|fromfile|loadtxt|savetxt|memmap)\b|\b(np|numpy)\.(load|save)\w*/,
].map((r) => r.source).join('|'));
type Risk = { why: string; hard: boolean };
export function riskyCode(code: string): Risk | null {
  // Every import, wherever it stands: at the start of a line, after a ; or :, or split over lines with a backslash.
  const flat = code.replace(/\\\r?\n/g, ' ');
  for (const m of flat.matchAll(/(?:^|[;:\n\r])[ \t\f]*(?:from[ \t\f]+([\w.]+)[ \t\f]*import\b|import[ \t\f]+([^;\n\r#]+))/g)) {
    const mods = m[1] ? [m[1]] : m[2].split(',').map((x) => x.trim().split(/\s+/)[0]);
    const bad = mods.find((x) => !PLAIN_IMPORTS.has(x.split('.')[0])); if (bad) return { why: `it uses ${bad.slice(0, 40)}`, hard: true };
  }
  const uses = (r: RegExpExecArray) => `it uses ${r[0].replace(/\s*[(.]$/, '').slice(0, 40)}`, h = HARD.exec(flat); if (h) return { why: uses(h), hard: true };
  // Scripts in Unreal can call its other tools: look at those names too, and at console commands that end or run something.
  const inner = [...flat.matchAll(/(['"])(?:\w+\.)+(\w+)\1/g)].map((m) => DESTROYS.exec(words(m[2]))).find(Boolean), called = [...flat.matchAll(/\bcall_tool\b(?:\s*\(\s*(['"])([\w.]+)\1)?/g)];
  if (called.length && inner) return { why: `it can ${inner[1]} something`, hard: true };
  for (const m of called) { const n = m[2] && words(m[2].split('.').pop()!), d = n && DESTROYS.exec(n); if (d) return { why: `it can ${d[1]} something`, hard: true }; }
  if (/execute_console_command/.test(flat) && /['"]\s*(quit|exit|py|exec|open|crash|debug|obj)\b/i.test(flat)) return { why: 'it runs a console command that can close or start something', hard: true };
  if (/\\x[0-9a-f]{2}|\\u[0-9a-f]{4}|b64decode|fromhex|\bchr\s*\(/i.test(code)) return { why: 'part of it is hidden in encoded text', hard: true };
  if (code.length > 60_000) return { why: 'it is too long to check', hard: true };
  const r = RISKY.exec(flat); if (r) return { why: uses(r), hard: false };
  return called.some((m) => !m[2] || RUNS_CODE.test(words(m[2].split('.').pop()!))) ? { why: 'it calls other tools by a name that can’t be checked', hard: false } : null;
}
const strings = (v: unknown, key = '', depth = 0): string[] => typeof v === 'string' ? (/code|script|python|source|command|expression|snippet|text|body/i.test(key) || /[\n;=(]/.test(v) ? [v] : [])
  : v && typeof v === 'object' && depth < 6 ? Object.entries(v).flatMap(([k, x]) => strings(x, Array.isArray(v) ? key : k, depth + 1)) : [];

// What a 3D step shows in the chat: the tool that really ran (Unreal sends nearly everything through call_tool), and its script or arguments.
export function studioStep(tool: string, input: unknown): { act: string; args?: string } | null {
  const t = studioTool(tool); if (!t) return null;
  const arg = (input && typeof input === 'object' ? input : {}) as Json, inner = names('', arg).filter(Boolean)[0];
  const act = (inner && /call|run|exec|invoke|action|tool/i.test(t.name) ? inner : t.name).split('.').pop()!;
  const code = strings(arg).filter((x) => x.includes('\n')).sort((a, b) => b.length - a.length)[0];
  const rest = arg.arguments ?? arg.args ?? arg.params ?? arg.parameters ?? arg, json = JSON.stringify(rest);
  const args = code || (json && json !== '{}' ? json : '');
  return { act, ...(args ? { args } : {}) };
}
// Does this call need your approval? Returns why, and whether it must ask even when you always allow this bot's scripts.
function judge(tool: string, input: unknown): Risk | null {
  const t = studioTool(tool); if (!t) return null; if (isCraft(t.app.id)) return craftRisk(t.app, t.name, input);
  const arg = (input && typeof input === 'object' ? input : {}) as Json, all = names(t.name, arg).filter(Boolean).map(words);
  const d = all.map((n) => DESTROYS.exec(n)).find(Boolean); if (d) return { why: `This can ${d[1] === 'package' ? 'package a build' : d[1]} something in ${t.app.name}`, hard: true };
  if (all.some((n) => RUNS_CODE.test(n))) {
    const code = strings(arg), risks = code.map(riskyCode).filter((r) => r !== null), bad = risks.find((r) => r.hard) || risks[0];
    if (bad) return { why: `This script runs inside ${t.app.name} on your PC, and ${bad.why}`, hard: bad.hard };
    if (!code.length && Object.keys(arg).length) return { why: `This runs a command inside ${t.app.name} on your PC`, hard: true };
  }
  return null;
}
export const studioAsk = (tool: string, input: unknown): string | null => judge(tool, input)?.why ?? null;
// "Always allow" for a script covers this bot's scripts in that app: the rule it saves, or null when this call must keep asking.
export const SCRIPTS = '@scripts:';
export function studioScripts(tool: string, input: unknown): string | null {
  const t = studioTool(tool), j = judge(tool, input); if (!t || j?.hard) return null;
  if (isCraft(t.app.id)) return j ? SCRIPTS + t.app.id : null;
  return names(t.name, (input && typeof input === 'object' ? input : {}) as Json).filter(Boolean).some((n) => RUNS_CODE.test(words(n))) ? SCRIPTS + t.app.id : null;
}
// Only looks, never changes: these can run while another bot has the app, and don't need a checkpoint first.
export function studioReads(tool: string, input: unknown): boolean {
  const t = studioTool(tool); if (!t) return false; if (isCraft(t.app.id)) return craftReads(t.app, t.name, input); const arg = (input && typeof input === 'object' ? input : {}) as Json, all = names(t.name, arg).filter(Boolean).map(words);
  const own = all[0].replace(/^ (blender|unreal|wangp|houdini|unity|godot|maya|substance) /, ' ');
  return READS.test(own.trimStart()) && !all.some((n) => DESTROYS.test(n) || RUNS_CODE.test(n));
}
export const studioHeavy = (tool: string, input: unknown) => { const t = studioTool(tool); return !!t?.app.heavy && !studioReads(tool, input) && (isCraft(t.app.id) ? craftNames(t.name, input).some((n) => t.app.heavy!.test(n)) : names(t.name, (input && typeof input === 'object' ? input : {}) as Json).some((n) => t.app.heavy!.test(n)) || strings(input).some((s) => /\brender\.render\b|\bbake\s*\(/.test(s))); };
export const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? '';
