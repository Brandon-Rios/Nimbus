import type { Provider, MissionMode } from '../types/domain.js';
import type { Trace, Step, ToolInput, RunResult } from '../types/stream.js';

interface CommandOptions {
  prompt: string; cwd: string; model?: string; images?: string[];
  missionMode?: MissionMode | ''; networkOff?: boolean; resume?: string;
}
type ProviderEvent =
  | {kind:'text'; text:string}
  | {kind:'session'; id:string}
  | {kind:'tool'; id:string; name:string; input:ToolInput}
  | {kind:'tool_result'; id:string; ok:boolean; text:string}
  | {kind:'error'; message:string}
  | {kind:'done'; ok:boolean; usage:{input:number; output:number}};
interface Usage { input_tokens?:number; output_tokens?:number }
interface CodexMessage {
  type:string; thread_id?:string; usage?:Usage; message?:string; error?:{message?:string};
  item?: {type:'command_execution'; id:string; command:string; exit_code?:number; aggregated_output?:string}
       | {type:'agent_message'; text:string};
}
interface GeminiMessage {
  type:string; role?:string; content?:string; tool_id:string; tool_name?:string; parameters?:ToolInput;
  status?:string; output?:string; stats?:Usage; message?:string;
}
interface CatalogModel {slug:string; visibility?:string; priority?:number; display_name?:string; description?:string}
type Catalog = CatalogModel[] | {models?:CatalogModel[]};
interface Model {id:string; name:string; description?:string}
type ModelResult = {ok:true; models:Model[]} | {ok:false; error:string; models:[]};

// AI providers besides Claude. Each one is run through its own command-line tool, signed in with the user's
// subscription (ChatGPT for OpenAI, Google for Gemini), the same way Claude Code runs on the Claude plan.
// This file is pure: how to start each tool, and what each line of its JSON output means. runner.js does the running.
// Claude is not here: runner.js still runs it exactly as before.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { summarizeTool } from './stream.js';

const HOME_OPT = path.join(os.homedir(), 'opt');
// home: the folder under ~ each CLI keeps its login in; sandboxed bots get it writable (sandbox.js wrap homeRw).
export const PROVIDERS = {
  claude: { id: 'claude', name: 'Claude', bin: process.env.CLAUDE_BIN || 'claude' },
  // Local: Claude Code pointed at the local model host (Settings → Local model host, e.g. PolyStrata). Runs like a Claude bot
  // (runner.js), on Claude when the host is down. Only bots set to Local use the host; Claude bots always use Claude.
  local: { id: 'local', name: 'Local model host', bin: process.env.CLAUDE_BIN || 'claude' },
  openai: { id: 'openai', name: 'OpenAI (ChatGPT plan)', home: '.codex', bin: process.env.CODEX_BIN || path.join(HOME_OPT, 'codex/node_modules/.bin/codex') },
  gemini: { id: 'gemini', name: 'Gemini (Google plan)', home: '.gemini', bin: process.env.GEMINI_BIN || path.join(HOME_OPT, 'gemini-cli/node_modules/.bin/gemini') },
} satisfies Record<Provider, {id: Provider; name:string; bin:string; home?:string}>;
export const providerIds = () => Object.keys(PROVIDERS) as Provider[];

// The command for one message. Codex reads the prompt from stdin; Gemini gets it as -p.
// Codex sandboxes its commands to the bot's folder (workspace-write); Gemini asks before acting (approval-mode default).
// images: pictures attached to this message, given to Codex with -i so it can see and edit them.
// Mission access modes each provider can actually enforce. Codex and Gemini cannot turn every tool off
// or ask per tool in headless runs, so those modes are refused rather than weakened.
//   observe: Codex OS sandbox read-only; Gemini approval-mode plan (read-only), no extensions or MCP servers.
//   normal:  the bot's ordinary rules (Codex workspace-write sandbox, Gemini default approvals).
export const MISSION_MODES: Record<Provider, MissionMode[]> = {
  claude: ['off', 'observe', 'ask', 'normal'],
  local: ['off', 'observe', 'ask', 'normal'],
  openai: ['observe', 'normal'],
  gemini: ['observe', 'normal'],
};
export const missionSupports = (provider: Provider | null, mode: MissionMode) => !!MISSION_MODES[provider || 'claude']?.includes(mode);

// resume: the CLI's own session id from an earlier attempt in the same chat (mission retries).
export function buildCommand(id: Provider, { prompt, cwd, model = '', images = [], missionMode = '', networkOff = false, resume = '' }: CommandOptions) {
  if (networkOff && id !== 'openai') throw new Error(`${PROVIDERS[id]?.name || id} can't run with the network off`);
  if (missionMode && !missionSupports(id, missionMode)) throw new Error(`${PROVIDERS[id]?.name || id} can't enforce mission mode "${missionMode}"`);
  const bin = PROVIDERS[id]?.bin;
  if (id === 'openai') {
    const sandbox = missionMode === 'observe' ? 'read-only' : 'workspace-write';
    // `exec resume` has no -s/-C: the sandbox goes in as config, and the process already runs in cwd.
    const args = resume
      ? ['exec', 'resume', '--json', '--skip-git-repo-check', '-c', `sandbox_mode="${sandbox}"`]
      : ['exec', '--json', '--skip-git-repo-check', '-C', cwd, '-s', sandbox];
    // Codex's own sandbox keeps commands off the network; say so explicitly for network-off missions.
    if (networkOff) args.push('-c', 'sandbox_workspace_write.network_access=false');
    if (model) args.push('-m', model);
    for (const im of images.slice(0, 8)) args.push('-i', im);
    if (resume) args.push(resume);
    args.push('-');
    return { cmd: bin, args, stdin: prompt };
  }
  if (id === 'gemini') {
    const args = ['-p', prompt, '-o', 'stream-json', '--approval-mode', missionMode === 'observe' ? 'plan' : 'default'];
    // --skip-trust: in an untrusted folder Gemini silently overrides plan mode to default; keep plan mode in force.
    if (missionMode === 'observe') args.push('--skip-trust', '-e', 'none', '--allowed-mcp-server-names', 'nimbus-none');
    if (model) args.push('-m', model);
    return { cmd: bin, args, stdin: null };
  }
  throw new Error(`No command for provider "${id}" here (Claude runs in runner.js)`);
}

// Turns one stdout line into zero or more events the runner understands:
// text, tool, tool_result, done, error. Anything unknown or not JSON is dropped, so a new event type never crashes a run.
export function parseLine(id: Provider, line: string): ProviderEvent[] {
  let j;
  try { j = JSON.parse(line); } catch { return []; }
  if (!j || typeof j !== 'object') return [];
  if (id === 'openai') return parseCodex(j);
  if (id === 'gemini') return parseGemini(j);
  return [];
}

function parseCodex(j: CodexMessage): ProviderEvent[] {
  const it = j.item;
  switch (j.type) {
    case 'thread.started':
      return j.thread_id ? [{ kind: 'session', id: String(j.thread_id) }] : [];
    case 'item.completed':
      if (it?.type === 'agent_message') return [{ kind: 'text', text: String(it.text || '') }];
      if (it?.type === 'command_execution') return [{ kind: 'tool_result', id: it.id, ok: it.exit_code === 0, text: String(it.aggregated_output || '') }];
      return [];
    case 'item.started':
      if (it?.type === 'command_execution') return [{ kind: 'tool', id: it.id, name: 'Bash', input: { command: it.command } }];
      return [];
    case 'turn.completed':
      return [{ kind: 'done', ok: true, usage: { input: j.usage?.input_tokens || 0, output: j.usage?.output_tokens || 0 } }];
    case 'turn.failed':
      return [{ kind: 'error', message: String(j.error?.message || 'The turn failed') }];
    case 'error':
      return [{ kind: 'error', message: String(j.message || 'Error') }];
    default:
      return [];
  }
}

function parseGemini(j: GeminiMessage): ProviderEvent[] {
  switch (j.type) {
    case 'message':
      return j.role === 'assistant' ? [{ kind: 'text', text: String(j.content || '') }] : [];
    case 'tool_use':
      return [{ kind: 'tool', id: j.tool_id, name: j.tool_name === 'run_shell_command' ? 'Bash' : String(j.tool_name || 'Tool'), input: j.parameters || {} }];
    case 'tool_result':
      return [{ kind: 'tool_result', id: j.tool_id, ok: j.status === 'success', text: String(j.output || '') }];
    case 'result':
      return [{ kind: 'done', ok: j.status === 'success', usage: { input: j.stats?.input_tokens || 0, output: j.stats?.output_tokens || 0 } }];
    case 'error':
      return [{ kind: 'error', message: String(j.message || 'Error') }];
    default:
      return [];
  }
}

// Reads one provider's stdout into a run's trace, with the same shape createStreamReader gives Claude runs:
//   const r = createProviderReader('openai', trace, { onChange }); r.feed(chunk: string | Uint8Array) ...; r.result -> { finalText, isError, ... }
// Steps appear as the tools run, and their results land on them. Codex sends whole messages; Gemini streams pieces.
export function createProviderReader(id: Provider, trace: Trace, { onChange = () => {} }: {onChange?: () => void} = {}) {
  const steps = new Map<string, Step>();
  const texts: string[] = [], errors: string[] = [];
  // providerSession: the CLI's own session id (Codex's thread), kept apart from sessionId, which Claude resumes from.
  const result: RunResult = { sessionId: null, providerSession: null, finalText: null, isError: false, cost: null, compacted: null };
  let buf = '';
  const joiner = id === 'gemini' ? '' : '\n\n';
  function apply(ev: ProviderEvent) {
    if (ev.kind === 'text') {
      texts.push(ev.text); trace.lastThought = ev.text.trim().slice(0, 300);
      onChange();
    } else if (ev.kind === 'tool') {
      const step: Step = { id: ev.id, tool: ev.name, text: summarizeTool(ev.name, ev.input), state: 'running' };
      if (ev.name === 'Bash' && typeof ev.input.command === 'string') step.cmd = ev.input.command;
      steps.set(ev.id, step); trace.steps.push(step);
      onChange();
    } else if (ev.kind === 'tool_result') {
      const step = steps.get(ev.id);
      if (step) { step.state = ev.ok ? 'done' : 'error'; if (step.cmd) step.out = ev.text.slice(-1500); onChange(); }
    } else if (ev.kind === 'session') {
      result.providerSession = ev.id;
    } else if (ev.kind === 'error') {
      result.isError = true; errors.push(ev.message);
    } else if (ev.kind === 'done') {
      if (ev.usage) trace.tokens = { in: ev.usage.input, out: ev.usage.output };
      if (!ev.ok) result.isError = true;
    }
    result.finalText = texts.join(joiner) || errors[errors.length - 1] || null;
  }
  return {
    result,
    feed(chunk: string | Uint8Array) {
      buf += String(chunk);
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        for (const ev of parseLine(id, line)) apply(ev);
      }
    },
  };
}

// Images Codex's built-in image tool made in one session. It reports no event for them: it saves them
// under ~/.codex/generated_images/<session id>/. Oldest first; only those changed since sinceMs.
export function codexImages(session: string | null | undefined, sinceMs = 0, home = os.homedir()) {
  if (!/^[\w-]{8,}$/.test(String(session || ''))) return [];
  const dir = path.join(home, PROVIDERS.openai.home, 'generated_images', String(session));
  try {
    return fs.readdirSync(dir).filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f))
      .map((f) => ({ file: path.join(dir, f), st: fs.statSync(path.join(dir, f)) }))
      .filter(({ st }) => st.isFile() && st.mtimeMs >= sinceMs && st.size <= 50 * 1024 * 1024)
      .sort((a, b) => a.st.mtimeMs - b.st.mtimeMs).map(({ file }) => file);
  } catch { return []; }
}

// Reads the sign-in state from a tool's own status text. "Not logged in" must count as signed out.
export function signedInFromStatus(text: string) {
  const t = String(text || '');
  return /logged in/i.test(t) && !/not logged in/i.test(t);
}

// Gemini keeps its Google login in its own folder; it counts once the OAuth file has a refresh token.
export function geminiSignedIn() {
  try { return !!JSON.parse(fs.readFileSync(path.join(os.homedir(), '.gemini', 'oauth_creds.json'), 'utf8')).refresh_token; }
  catch { return false; }
}

// Is this provider signed in? Asks the tool itself; null when there is no check for it yet.
export function signedIn(id: Provider) {
  const bin = PROVIDERS[id]?.bin;
  if (id === 'openai') {
    // Codex prints its status on stderr, even on success: read both streams.
    const r = spawnSync(bin, ['login', 'status'], { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] });
    return signedInFromStatus(String(r.stdout || '') + String(r.stderr || ''));
  }
  if (id === 'gemini') return geminiSignedIn();
  return null;
}

// ---------- models each plan offers (Settings → bot → Model) ----------
// OpenAI: the catalog Codex fetches for your ChatGPT plan (`codex debug models`), the ones Codex lists in its own picker.
export function parseCodexModels(json: string | Catalog) {
  const j: Catalog = typeof json === 'string' ? JSON.parse(json) : json;
  return (Array.isArray(j) ? j : j?.models || [])
    .filter((m) => m?.slug && m.visibility !== 'hide')
    .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))
    .map((m) => ({ id: m.slug, name: m.display_name || m.slug, description: m.description || '' }));
}

// Gemini: the CLI's own list of valid models (VALID_GEMINI_MODELS in its bundle), read from the installed version,
// so a CLI update brings its new models. Names point at string constants or at other names.
export function parseGeminiModels(src: string) {
  const vars = new Map<string, string | {ref: string}>();
  for (const m of String(src).matchAll(/^var ([A-Z0-9_]+) = (?:"([^"]+)"|([A-Z0-9_]+));$/gm)) if (!vars.has(m[1])) vars.set(m[1], m[2] ?? { ref: m[3] });
  const resolve = (n: string, d = 0): string | null => { const v = vars.get(n); return typeof v === 'string' ? v : v && d < 5 ? resolve(v.ref, d + 1) : null; };
  const set = /var VALID_GEMINI_MODELS = [^\[]*\[([^\]]*)\]/.exec(String(src));
  if (!set) return [];
  const ids = [...new Set(set[1].split(',').map((s) => resolve(s.trim())).filter((v): v is string => !!v && v !== 'none'))];
  const rank = (id: string) => [/^gemini/.test(id) ? 0 : 1, -parseFloat((id.match(/(\d+(?:\.\d+)?)/) || ['0', '0'])[1]), /pro/.test(id) ? 0 : /lite/.test(id) ? 2 : 1, /preview/.test(id) ? 1 : 0];
  const cmp = (a: string, b: string) => { const x = rank(a), y = rank(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return a.localeCompare(b); };
  return [{ id: 'auto', name: 'Auto (Gemini picks per message)' }, ...ids.sort(cmp).map((id) => ({ id, name: id }))];
}

function geminiBundleSource() {
  const dir = path.join(path.dirname(fs.realpathSync(PROVIDERS.gemini.bin)), '..', 'bundle');
  const dirs = [dir, path.join(path.dirname(PROVIDERS.gemini.bin), '..', '@google', 'gemini-cli', 'bundle')];
  for (const d of dirs) {
    let files = [];
    try { files = fs.readdirSync(d).filter((f) => f.endsWith('.js')); } catch { continue; }
    for (const f of files) { const s = fs.readFileSync(path.join(d, f), 'utf8'); if (s.includes('var VALID_GEMINI_MODELS = ')) return s; }
  }
  return '';
}

const modelCache = new Map<Provider, {at:number; data:ModelResult}>(); // id -> { at, data }
export function providerModels(id: Provider): ModelResult {
  const hit = modelCache.get(id);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.data;
  let data: ModelResult;
  try {
    let models: Model[] = [];
    if (id === 'openai') {
      const r = spawnSync(PROVIDERS.openai.bin, ['debug', 'models'], { encoding: 'utf8', timeout: 20000, maxBuffer: 16 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
      if (r.status !== 0) throw new Error(String(r.stderr || r.error?.message || 'codex debug models failed').trim().split('\n').pop());
      models = parseCodexModels(r.stdout);
    } else if (id === 'gemini') models = parseGeminiModels(geminiBundleSource());
    else throw new Error('No model list for this provider');
    if (!models.length) throw new Error('The CLI listed no models');
    data = { ok: true, models };
  } catch (e) { data = { ok: false, error: e instanceof Error ? e.message : String(e), models: [] }; }
  if (data.ok) modelCache.set(id, { at: Date.now(), data });
  return data;
}
