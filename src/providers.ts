import type { Provider, MissionMode } from '../types/domain.js';
import type { Trace, Step, ToolInput, RunResult, ReaderOptions } from '../types/stream.js';

// A bot's connectors, each reached through bin/connector.mjs (script). dir: a folder with Gemini's list of them.
export interface Connectors { ids: string[]; node: string; script: string; dir?: string; allowed?: string[] }
interface CommandOptions {
  prompt: string; cwd: string; model?: string; images?: string[];
  missionMode?: MissionMode | ''; networkOff?: boolean; resume?: string; boxed?: boolean;
  connectors?: Connectors | null;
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
       | {type:'mcp_tool_call'; id:string; server?:string; tool?:string; arguments?:ToolInput; status?:string; error?:{message?:string} | null; result?:{content?:{text?:string}[]} | null}
       | {type:'agent_message'; text:string};
}
type AgyParams = Record<string, string | undefined>;
interface GeminiMessage {
  event?:string; conversation_id?:string; message?:string; error?:{message?:string};
  result?: {status?:string; usage?:Usage; error?:{message?:string} | string};
  step_update?: {conversation_id?:string; step_index?:number; state?:string; step_type?:string; text_delta?:string; tool_name?:string;
    tool_info?: {name?:string; parameters?:AgyParams; output?:string; error?:{message?:string}}};
}
interface GrokMessage {
  type?:string; data?:string; sessionId?:string; stopReason?:string; message?:string;
  toolCallId?:string; toolName?:string; title?:string; status?:string | null; rawInput?:Record<string, string | undefined>;
  content?: {content?:{text?:string}}[]; rawOutput?: {exit_code?:number} | null;
  usage?: Usage & {cache_read_input_tokens?:number; cache_creation_input_tokens?:number};
}
interface CatalogModel {slug:string; visibility?:string; priority?:number; display_name?:string; description?:string}
type Catalog = CatalogModel[] | {models?:CatalogModel[]};
interface Model {id:string; name:string; description?:string}
type ModelResult = {ok:true; models:Model[]} | {ok:false; error:string; models:[]};

// AI providers besides Claude. Each one is run through its own command-line tool, signed in with the user's
// subscription (ChatGPT for OpenAI, Google for Gemini, a Grok account for Grok), the same way Claude Code runs on the Claude plan.
// This file is pure: how to start each tool, and what each line of its JSON output means. runner.js does the running.
// Claude is not here: runner.js still runs it exactly as before.
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { summarizeTool, clipSay, clipErr } from './stream.js';

const HOME_OPT = path.join(os.homedir(), 'opt');
// home: the folder under ~ each CLI keeps its login in; sandboxed bots get it writable (sandbox.js wrap homeRw),
// except the files in lock.
export const PROVIDERS = {
  claude: { id: 'claude', name: 'Claude', bin: process.env.CLAUDE_BIN || 'claude' },
  // Local: Claude Code pointed at the local model host (Settings → Local model host, e.g. PolyStrata). Runs like a Claude bot
  // (runner.js), on Claude when the host is down. Only bots set to Local use the host; Claude bots always use Claude.
  local: { id: 'local', name: 'Local model host', bin: process.env.CLAUDE_BIN || 'claude' },
  openai: { id: 'openai', name: 'OpenAI (ChatGPT plan)', home: '.codex', bin: process.env.CODEX_BIN || path.join(HOME_OPT, 'codex/node_modules/.bin/codex') },
  // Gemini runs through Google's Antigravity CLI (agy); the old Gemini CLI no longer works for personal Google accounts.
  gemini: { id: 'gemini', name: 'Gemini (Google plan)', home: '.gemini', homes: ['.gemini', '.config/antigravity'], bin: process.env.GEMINI_BIN || path.join(HOME_OPT, 'agy/bin/agy') },
  // Grok: xAI's CLI. Its bots always run in Nimbus's box (runner.js), as headless Grok otherwise refuses every edit and command.
  grok: { id: 'grok', name: 'Grok (Grok plan)', home: '.grok', lock: ['.grok/config.toml', '.grok/managed_config.toml', '.grok/requirements.toml'], bin: process.env.GROK_BIN || path.join(HOME_OPT, 'grok/bin/grok') },
} satisfies Record<Provider, {id: Provider; name:string; bin:string; home?:string; homes?:string[]; lock?:string[]}>;
// Grok's own switches for usage statistics and for uploading what a session did.
export const GROK_PRIVACY = { DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', GROK_TELEMETRY_ENABLED: 'false', GROK_TELEMETRY_TRACE_UPLOAD: 'false' };
export const providerIds = () => Object.keys(PROVIDERS) as Provider[];

// The command for one message. Codex reads the prompt from stdin; Gemini gets it as -p.
// Codex sandboxes its commands to the bot's folder (workspace-write); Gemini asks before acting (approval-mode default).
// images: pictures attached to this message, given to Codex with -i so it can see and edit them.
// Mission access modes each provider can actually enforce. Codex and Gemini cannot turn every tool off
// or ask per tool in headless runs, so those modes are refused rather than weakened.
//   observe: Codex OS sandbox read-only; Gemini approval-mode plan (read-only), no extensions or MCP servers.
//            Grok gets only its read, search and list tools.
//   normal:  the bot's ordinary rules (Codex workspace-write sandbox, Gemini default approvals, Grok inside the box).
export const MISSION_MODES: Record<Provider, MissionMode[]> = {
  claude: ['off', 'observe', 'ask', 'normal'],
  local: ['off', 'observe', 'ask', 'normal'],
  openai: ['observe', 'normal'],
  gemini: ['observe', 'normal'],
  grok: ['observe', 'normal'],
};
export const missionSupports = (provider: Provider | null, mode: MissionMode) => !!MISSION_MODES[provider || 'claude']?.includes(mode);

// ---------- connectors ----------
const WAIT = 86400; // seconds a connector call may take: it may be waiting for your approval
// Codex gives a connector only the environment it is told to.
const CONNECTOR_ENV = ['NIMBUS_RUN_ID', 'NIMBUS_HOOK_TOKEN', 'NIMBUS_URL', 'npm_config_cache', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy'];
// Gemini reads connectors from <folder>/.agents/mcp_config.json in each folder it works in.
export const geminiConnectors = (c: Connectors) => JSON.stringify({ mcpServers: Object.fromEntries(c.ids.map((id) => [id, { command: c.node, args: [c.script, id], timeoutSeconds: WAIT }])) });
// Grok reads them from config.toml only. One you set up there yourself under the same name stays yours.
export const grokConnectors = (config: string, c: Connectors) => [config.trimEnd(), ...c.ids.filter((id) => !new RegExp(`^\\s*\\[\\s*mcp_servers\\s*\\.\\s*["']?${id}["']?\\s*[.\\]]`, 'm').test(config))
  .map((id) => `[mcp_servers.${id}]\ncommand = ${JSON.stringify(c.node)}\nargs = ${JSON.stringify([c.script, id])}\nstartup_timeout_sec = 60\ntool_timeout_sec = ${WAIT}`)].join('\n\n') + '\n';

// boxed: the command will run inside Nimbus's box (sandbox.js).
// resume: the CLI's own session id from an earlier attempt in the same chat (mission retries).
export function buildCommand(id: Provider, { prompt, cwd, model = '', images = [], missionMode = '', networkOff = false, resume = '', boxed = false, connectors = null }: CommandOptions) {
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
    // Approved here because connector.mjs asks Nimbus; the long limit leaves you time to answer.
    for (const c of connectors?.ids || []) for (const [k, v] of Object.entries({ command: connectors!.node, args: [connectors!.script, c], env_vars: CONNECTOR_ENV, default_tools_approval_mode: 'approve', startup_timeout_sec: 60, tool_timeout_sec: WAIT }))
      args.push('-c', `mcp_servers.${c}.${k}=${JSON.stringify(v)}`);
    if (model) args.push('-m', model);
    for (const im of images.slice(0, 8)) args.push('-i', im);
    if (resume) args.push(resume);
    args.push('-');
    return { cmd: bin, args, stdin: prompt };
  }
  if (id === 'gemini') {
    if (networkOff) throw new Error('Gemini bots cannot run with the network off.');
    // Plan mode is Antigravity's read-only mode: it refuses file edits and shell commands (checked live).
    // Don't add --disable-slash-commands: with it, agy ignores --mode plan.
    const args = ['-p', prompt, '--output-format', 'stream-json'];
    if (missionMode === 'observe') args.push('--mode', 'plan');
    if (model && model !== 'auto' && geminiModelIds().has(model)) args.push('--model', model);
    if (connectors?.ids.length && connectors.dir) args.push('--add-dir', connectors.dir, '--settings', JSON.stringify({ permissions: { allow: [...(connectors.allowed || []), ...connectors.ids.map((c) => `mcp(${c}/*)`)] } }));
    if (resume) args.push('--conversation', resume);
    return { cmd: bin, args, stdin: null };
  }
  if (id === 'grok') {
    const observe = missionMode === 'observe';
    // --trust: read the folder's AGENTS.md. --verbatim: a message starting with "/" is a message, not a Grok command.
    const args = ['--no-auto-update', '--trust', '--verbatim', '--output-format', 'streaming-json'];
    if (observe) args.push('--tools', 'read_file,grep,list_dir', '--deny', 'MCPTool', '--no-subagents');
    else args.push('--always-approve');
    // Without Nimbus's box Grok confines itself; it refuses to start where it can't.
    if (!boxed) args.push('--sandbox', observe ? 'read-only' : 'workspace');
    if (model) args.push('-m', model);
    if (resume) args.push('--resume', resume);
    args.push(`--single=${prompt}`); // one argument, so a message starting with "-" isn't read as an option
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
  if (id === 'grok') return parseGrok(j);
  return [];
}

function parseCodex(j: CodexMessage): ProviderEvent[] {
  const it = j.item;
  switch (j.type) {
    case 'thread.started':
      return j.thread_id ? [{ kind: 'session', id: String(j.thread_id) }] : [];
    case 'item.completed':
      if (it?.type === 'agent_message') return [{ kind: 'text', text: String(it.text || '') }];
      if (it?.type === 'mcp_tool_call') return [{ kind: 'tool_result', id: it.id, ok: it.status === 'completed', text: String(it.error?.message || (it.result?.content || []).map((c) => c.text || '').join('\n')) }];
      if (it?.type === 'command_execution') return [{ kind: 'tool_result', id: it.id, ok: it.exit_code === 0, text: String(it.aggregated_output || '') }];
      return [];
    case 'item.started':
      if (it?.type === 'mcp_tool_call') return [{ kind: 'tool', id: it.id, name: `mcp__${it.server}__${it.tool}`, input: it.arguments || {} }];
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

// Antigravity streams step_update events: text pieces on agent_response steps, tools on tool steps
// (a tool's first event may already be its last), then one result. Each step's id is conversation + step index.
const AGY_TOOLS: Record<string, string> = { run_command: 'Bash', write_file: 'Write', edit_file: 'Edit', replace_file_content: 'Edit', view_file: 'Read', read_file: 'Read', list_dir: 'LS', grep_search: 'Grep', find_by_name: 'Glob', search_web: 'WebSearch', read_url_content: 'WebFetch' };
function parseGemini(j: GeminiMessage): ProviderEvent[] {
  if (j.event === 'init') return j.conversation_id ? [{ kind: 'session', id: String(j.conversation_id) }] : [];
  if (j.event === 'result') {
    const r = j.result || {};
    const err = typeof r.error === 'string' ? r.error : r.error?.message;
    return [{ kind: 'done', ok: r.status === 'SUCCESS', usage: { input: r.usage?.input_tokens || 0, output: r.usage?.output_tokens || 0 } },
      ...(r.status === 'SUCCESS' ? [] : [{ kind: 'error' as const, message: String(err || r.status || 'The turn failed') }])];
  }
  if (j.event === 'error') return [{ kind: 'error', message: String(j.error?.message || j.message || 'Error') }];
  const u = j.step_update;
  if (j.event !== 'step_update' || !u) return [];
  if (u.step_type === 'agent_response') return u.text_delta ? [{ kind: 'text', text: String(u.text_delta) }] : [];
  if (u.step_type !== 'tool') return [];
  const id = `${u.conversation_id}:${u.step_index}`, info = u.tool_info || {}, raw = String(u.tool_name || info.name || 'Tool'), p = info.parameters || {};
  const mcp = raw === 'call_mcp_tool' && p.ServerName && p.ToolName;
  const name = mcp ? `mcp__${p.ServerName}__${p.ToolName}` : AGY_TOOLS[raw] || raw;
  const input: ToolInput = mcp ? (p.Arguments || {}) as ToolInput : name === 'Bash' ? { command: String(p.CommandLine ?? p.command ?? '') }
    : { ...p, file_path: p.TargetFile ?? p.Path ?? p.AbsolutePath ?? p.file_path, path: p.DirectoryPath ?? p.SearchPath ?? p.path };
  const out: ProviderEvent[] = [{ kind: 'tool', id, name, input }];
  if (u.state === 'DONE' || u.state === 'ERROR') out.push({ kind: 'tool_result', id, ok: u.state === 'DONE', text: String(info.error?.message || info.output || '') });
  return out;
}

// Grok streams text in pieces, each tool call with its updates, and one end (or error) line. Its session id comes with the end.
const GROK_TOOLS: Record<string, string> = { run_terminal_command: 'Bash', run_terminal_cmd: 'Bash', read_file: 'Read', search_replace: 'Edit', write: 'Write', list_dir: 'LS', grep: 'Grep', web_search: 'WebSearch', web_fetch: 'WebFetch' };
function parseGrok(j: GrokMessage): ProviderEvent[] {
  switch (j.type) {
    case 'text': return j.data ? [{ kind: 'text', text: String(j.data) }] : [];
    case 'tool_call': {
      if (!j.toolCallId) return [];
      const raw = String(j.toolName || j.title || 'Tool'), p = j.rawInput || {}, name = GROK_TOOLS[raw] || raw;
      if (raw === 'use_tool' && p.tool_name) return [{ kind: 'tool', id: j.toolCallId, name: 'mcp__' + p.tool_name, input: (p.tool_input || {}) as ToolInput }];
      return [{ kind: 'tool', id: j.toolCallId, name, input: { ...p, file_path: p.file_path ?? p.target_file, path: p.path ?? p.target_directory } }];
    }
    case 'tool_call_update': {
      if (!j.toolCallId || (j.status !== 'completed' && j.status !== 'failed')) return [];
      // A command that failed still counts as "completed"; its exit code tells.
      const ok = j.status === 'completed' && !j.rawOutput?.exit_code;
      return [{ kind: 'tool_result', id: j.toolCallId, ok, text: (j.content || []).map((c) => c.content?.text || '').join('') }];
    }
    case 'end': {
      const u = j.usage || {}, ok = j.stopReason === 'end_turn';
      return [...(j.sessionId ? [{ kind: 'session' as const, id: String(j.sessionId) }] : []),
        { kind: 'done', ok, usage: { input: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), output: u.output_tokens || 0 } },
        ...(ok ? [] : [{ kind: 'error' as const, message: `Grok stopped early (${j.stopReason || 'no reason given'})` }])];
    }
    case 'error': return [{ kind: 'error', message: String(j.message || 'Error') }];
    default: return [];
  }
}

// Reads one provider's stdout into a run's trace, with the same shape createStreamReader gives Claude runs:
//   const r = createProviderReader('openai', trace, { onChange }); r.feed(chunk: string | Uint8Array) ...; r.result -> { finalText, isError, ... }
// Steps appear as the tools run, and their results land on them. Codex sends whole messages; Gemini and Grok stream pieces.
export function createProviderReader(id: Provider, trace: Trace, { onChange = () => {}, onSession, onLive }: Pick<ReaderOptions, 'onChange' | 'onSession' | 'onLive'> = {}) {
  const steps = new Map<string, Step>();
  const texts: string[] = [], errors: string[] = [];
  // providerSession: the CLI's own session id (Codex's thread), kept apart from sessionId, which Claude resumes from.
  const result: RunResult = { sessionId: null, providerSession: null, finalText: null, isError: false, cost: null, compacted: null };
  let buf = '', said = '';
  const pieces = id === 'gemini' || id === 'grok', joiner = pieces ? '' : '\n\n';
  function apply(ev: ProviderEvent) {
    if (ev.kind === 'text') {
      if (id === 'grok' && !said && texts.length) texts.push('\n\n'); // what it says after a tool is a new paragraph
      texts.push(ev.text);
      if (!pieces && said) onLive?.('\n\n');
      onLive?.(ev.text, !pieces);
      said = pieces ? said + ev.text : ev.text;
      trace.lastThought = (id === 'grok' ? said : ev.text).trim().slice(0, 300);
      onChange();
    } else if (ev.kind === 'tool') {
      if (steps.has(ev.id)) return; // Antigravity repeats a tool on each of its updates
      const step: Step = { id: ev.id, tool: ev.name, text: summarizeTool(ev.name, ev.input), state: 'running' };
      if (ev.name === 'Bash' && typeof ev.input.command === 'string') step.cmd = ev.input.command;
      if (said.trim()) step.say = clipSay(said);
      said = ''; onLive?.(null);
      steps.set(ev.id, step); trace.steps.push(step);
      onChange();
    } else if (ev.kind === 'tool_result') {
      const step = steps.get(ev.id);
      if (step) { step.state = ev.ok ? 'done' : 'error'; if (!ev.ok && ev.text) step.err = clipErr(ev.text); if (step.cmd) step.out = ev.text.slice(-1500); onChange(); }
    } else if (ev.kind === 'session') {
      result.providerSession = ev.id; onSession?.(ev.id);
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

// Gemini (Antigravity) is signed in when `agy usage` can read the account.
let agyAuth: {at:number; ok:boolean|null} = { at: 0, ok: null };
export function geminiSignedIn() {
  // `agy usage` answers only when signed in; cached for a minute as it starts the CLI.
  if (Date.now() - agyAuth.at < 60_000) return agyAuth.ok;
  const r = spawnSync(PROVIDERS.gemini.bin, ['usage'], { encoding: 'utf8', timeout: 20000, cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
  const t = String(r.stdout || '') + String(r.stderr || '');
  agyAuth = { at: Date.now(), ok: r.status === 0 && !/sign in/i.test(t) && /limit|remaining|usage/i.test(t) };
  return agyAuth.ok;
}
export function forgetGeminiSignIn() { agyAuth = { at: 0, ok: null }; }

// Grok: `grok models` says whether you're signed in and lists your models. Cached for a minute, as Settings asks often.
// Signed out it still lists some, so those don't count.
export function parseGrokModels(text: string): {signedIn:boolean; models:Model[]} {
  const t = String(text || ''), signedIn = /available models/i.test(t) && !/not (authenticated|logged in|signed in)/i.test(t);
  const ids = [...t.matchAll(/^\s+[*-]\s+([\w./:-]+)/gm)].map((m) => m[1]);
  return { signedIn, models: signedIn ? ids.map((id) => ({ id, name: id })) : [] };
}
let grokSeen: {at:number; signedIn:boolean; models:Model[]; error:string} | null = null;
function readGrok() {
  if (grokSeen && Date.now() - grokSeen.at < 60_000) return grokSeen;
  const r = spawnSync(PROVIDERS.grok.bin, ['models'], { encoding: 'utf8', timeout: 20000, cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NO_COLOR: '1', ...GROK_PRIVACY } });
  const p = r.status === 0 ? parseGrokModels(String(r.stdout || '') + String(r.stderr || '')) : { signedIn: false, models: [] };
  return grokSeen = { at: Date.now(), ...p, error: r.status === 0 ? (p.signedIn ? '' : 'Not signed in') : String(r.stderr || r.error?.message || 'grok models failed').trim().split('\n').pop() || '' };
}
export function forgetGrokSignIn() { grokSeen = null; }

// Is this provider signed in? Asks the tool itself; null when there is no check for it yet.
export function signedIn(id: Provider) {
  const bin = PROVIDERS[id]?.bin;
  if (id === 'openai') {
    // Codex prints its status on stderr, even on success: read both streams.
    const r = spawnSync(bin, ['login', 'status'], { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] });
    return signedInFromStatus(String(r.stdout || '') + String(r.stderr || ''));
  }
  if (id === 'gemini') return geminiSignedIn();
  if (id === 'grok') return readGrok().signedIn;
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

// `agy models` prints one model per line: id, a tab, then its name.
export function parseAgyModels(text: string): Model[] {
  const rows = String(text || '').split('\n').map((l) => l.split('\t')).filter(([id, name]) => /^[\w.-]+$/.test(id || '') && !!name);
  return rows.length ? [{ id: 'auto', name: 'Auto (Antigravity default)' }, ...rows.map(([id, name]) => ({ id, name: name.trim() }))] : [];
}
// Model ids a Gemini bot may pass to agy; an old Gemini CLI id falls back to the default.
function geminiModelIds() {
  return new Set((providerModels('gemini').models || []).map((m: Model) => m.id));
}

const modelCache = new Map<Provider, {at:number; data:ModelResult}>(); // id -> { at, data }
// After signing in or out: ask the tool again instead of using what it said before.
export function forgetProvider(id: Provider) { modelCache.delete(id); if (id === 'gemini') forgetGeminiSignIn(); if (id === 'grok') forgetGrokSignIn(); }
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
    } else if (id === 'gemini') {
      const r = spawnSync(PROVIDERS.gemini.bin, ['models'], { encoding: 'utf8', timeout: 30000, cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
      if (r.status !== 0) throw new Error(String(r.stderr || r.stdout || r.error?.message || 'agy models failed').trim().split('\n').pop());
      models = parseAgyModels(r.stdout);
    }
    else if (id === 'grok') {
      const r = readGrok();
      if (!r.signedIn) throw new Error(r.error);
      models = r.models;
    }
    else throw new Error('No model list for this provider');
    if (!models.length) throw new Error('The CLI listed no models');
    data = { ok: true, models };
  } catch (e) { data = { ok: false, error: e instanceof Error ? e.message : String(e), models: [] }; }
  if (data.ok) modelCache.set(id, { at: Date.now(), data });
  return data;
}
