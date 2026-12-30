import type { ApprovalDecision, Bot } from '../types/domain.js';
import type { ToolInput } from '../types/stream.js';

type GateBot = Pick<Bot, 'id' | 'approval_rules' | 'allow_rules'>;
interface GateRun { id: number; thread: string; source?: string | null }
interface Guard { nimbusDir: string; ownDir: string; trusted: boolean; dataDir?: string | null }
interface AutoDecision { allow: boolean; why?: string }
interface GateServices {
  nimbusDir: string;
  dataDir?: string;
  allowedEmails?: string[];
  ownDir(id: number): string;
  trusted(id: number, run: GateRun): boolean;
  journal(run: GateRun, tool: string, input: ToolInput): void;
  planAllows(thread: string, tool: string, input: ToolInput): boolean;
  autoApprove(bot: GateBot, run: GateRun, tool: string, input: ToolInput): AutoDecision | Promise<AutoDecision>;
  runStatus(id: number): string | undefined;
  ask(request: {bot: GateBot; run: GateRun; tool: string; input: ToolInput; why?: string; pattern: string | null}): number;
}

// The tool-call gate: decides whether a bot may run a tool right now. Every Claude Code tool call goes
// through hooks/approval-hook.js -> POST /api/hook/pretool -> gate.decide(). Steps, in this order:
//   1. guard      Nimbus's private data and code (non-trusted bots)        -> deny
//   2. journal    note the file before an edit (so it can be undone)
//   3. rules      bot's "Ask first" rules minus "Always allow" / @self-email -> allow if not gated
//   4. plan       a command from a plan you approved in this chat           -> allow
//   5. auto       Settings -> Auto-approve (rules or Haiku)                  -> allow
//   6. stopped?   the run ended while we checked                            -> deny
//   7. ask        an approval card in the chat                              -> ask
// No imports from the rest of Nimbus (studioapps.js is only rules): the server passes its parts in (createGate), so tests can pass fakes.
import path from 'node:path';
import { studioAsk, studioScripts, studioTool } from './studioapps.js';

// strict: a wildcard can't cover shell syntax that starts another command (; & | ` $( < > newlines), so an "Always allow"
// rule like Bash(npm test *) doesn't also allow `npm test ; curl … | sh` or `npm test $(…)`.
const ANY = '.*', SAFE_ANY = '[^;&|`$<>()\\n\\r]*';
const globToRe = (glob: string, strict = false) => new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, strict ? SAFE_ANY : ANY).replace(/\?/g, strict ? SAFE_ANY.replace('*', '') : '.') + '$', 'is');
const toolArg = (input: ToolInput = {}) => String(input.command ?? input.file_path ?? input.url ?? JSON.stringify(input));

// Each command of a shell line, so an "Ask first" rule like Bash(rm *) also catches `cd x && rm -rf y`.
const shellParts = (cmd: string) => cmd.split(/&&|\|\||[;&|\n]|\$\(|`|\(|\)/).map((x) => x.trim()).filter(Boolean);
// mode 'ask' (Ask-first rules: match more) | 'allow' (Always-allow rules: match less).
export function ruleMatches(rule: string, tool: string, input: ToolInput, mode: 'ask' | 'allow' = 'ask') {
  const m = rule.match(/^([^(]+)\((.*)\)$/s);
  if (!m) return globToRe(rule.trim()).test(tool);
  if (!globToRe(m[1].trim()).test(tool)) return false;
  const arg = toolArg(input);
  // A script you always allow in Blender or Unreal is that exact script: a * in it is a times sign, not a wildcard.
  if (mode === 'allow' && studioTool(tool)) return m[2] === JSON.stringify(input);
  if (mode === 'allow') return globToRe(m[2], tool === 'Bash').test(arg);
  const re = globToRe(m[2]);
  return re.test(arg) || (tool === 'Bash' && shellParts(arg).some((p) => re.test(p)));
}
// "@self-email" in a bot's Always-allow rules lets it send email only to the Nimbus owner's own
// addresses (NIMBUS_ALLOWED_EMAILS) without asking; mail to anyone else still waits for approval.
export function isSelfEmail(tool: string, input: ToolInput = {}, allowed: string[] = []) {
  if (!/Gmail__(send_message|create_draft)$/i.test(tool)) return false;
  const list = (v: unknown) => (Array.isArray(v) ? v : v ? String(v).split(',') : []).map((x) => String(x).replace(/^.*<|>.*$/g, '').trim().toLowerCase()).filter(Boolean);
  const all = [...list(input.to), ...list(input.cc), ...list(input.bcc)];
  return all.length > 0 && all.every((e) => allowed.includes(e));
}
export function commandPrefix(cmd: string) {
  const words = cmd.split(/\s+/);
  const keep = [];
  for (const w of words) { if (keep.length >= 2 || /^[-'"$|;&><]/.test(w)) break; keep.push(w); }
  return (keep.join(' ') || words[0]) + ' ';
}
// The rule "Always allow" saves: the exact command, or a prefix pattern of its first words.
export function rememberRule(tool: string, input: ToolInput, kind: string) {
  if (kind === 'pattern' && studioScripts(tool, input)) return studioScripts(tool, input)!; // this bot's scripts in that app
  if (studioAsk(tool, input)) return `${tool}(${JSON.stringify(input)})`; // only this exact script or action
  if (tool !== 'Bash') return tool;
  const cmd = String(input.command || '').trim();
  if (kind !== 'pattern') return `Bash(${cmd})`;
  return `Bash(${commandPrefix(cmd)}*)`;
}

// A message to another bot (node <nimbus>/bin/ask-bot.mjs [--no-wait] "<bot>" "<message>") is text, not a file read,
// so guardNimbus doesn't block it for naming a Nimbus path. The command is read the way the shell reads it, and the
// message is blanked only when nothing can run or read with it:
//   - the script is Nimbus's own ask-bot.mjs, by its absolute path (a bot's own ask-bot.mjs could read what it is given),
//     run by `node` as the first word of its command, with no NODE_OPTIONS/NODE_PATH anywhere (they load other code);
//   - the message is one whole quoted word: '…', or "…" with no $ or backtick (those still run inside double quotes).
// Everything else in the command, the other commands of a chain included, is still checked as before.
export function askBotMessagesBlanked(cmd: string, askBotPath: string) {
  if (/NODE_OPTIONS|NODE_PATH/.test(cmd)) return cmd;
  // Words with their span and whether each is one inert quoted string; operators end a command.
  const toks: ({op:true; text?:never; inert?:never} | {op?:false; text:string; inert:boolean; start:number; end:number})[] = [];
  let i = 0;
  while (i < cmd.length) {
    const ch = cmd[i];
    if (/\s/.test(ch) && ch !== '\n') { i++; continue; }
    const op = /^(&&|\|\||;;|[;&|\n()])/.exec(cmd.slice(i));
    if (op) { toks.push({ op: true }); i += op[0].length; continue; }
    const start = i; let quoted = 0, plain = 0, live = false;
    while (i < cmd.length && !/[\s;&|()]/.test(cmd[i])) {
      if (cmd[i] === "'") { const e = cmd.indexOf("'", i + 1); if (e < 0) return cmd; quoted++; i = e + 1; }
      else if (cmd[i] === '"') {
        let j = i + 1;
        while (j < cmd.length && cmd[j] !== '"') { if (cmd[j] === '$' || cmd[j] === '`') live = true; j += cmd[j] === '\\' ? 2 : 1; }
        if (j >= cmd.length) return cmd; // unclosed quote: leave the command as it is
        quoted++; i = j + 1;
      } else { if (cmd[i] === '\\') i++; plain++; i++; }
    }
    toks.push({ start, end: i, text: cmd.slice(start, i), inert: quoted === 1 && plain === 0 && !live });
  }
  const cuts = [];
  for (let k = 0; k < toks.length; k++) {
    const atStart = k === 0 || toks[k - 1].op;
    if (!atStart || toks[k].text !== 'node' || toks[k + 1]?.text !== askBotPath) continue;
    let n = k + 2;
    if (toks[n]?.text === '--no-wait') n++;
    const who = toks[n], msg = toks[n + 1];
    if (who && !who.op && msg?.inert) cuts.push(msg);
  }
  let out = cmd;
  for (const m of cuts.reverse()) out = out.slice(0, m.start) + "'MESSAGE'" + out.slice(m.end);
  return out;
}

// Guard for bots that don't manage Nimbus: no reading its secrets (data/: keys, tokens, the database, other
// bots' folders; .env; .git) and no writing its files. A bot's own folder and chat uploads stay open, and
// Nimbus's helper tools (bin/) still run. The shell check is a text match, not a sandbox; the sandbox
// (sandbox.js) is the real wall. Returns a reason to deny, or null.
// dataDir: where Nimbus keeps its data (NIMBUS_DATA), when that isn't data/ beside the code. It gets the same protection.
export function guardNimbus(tool: string, input: ToolInput, { nimbusDir, ownDir, trusted, dataDir = null }: Guard) {
  if (trusted) return null;
  const NIMBUS_DIR = path.resolve(nimbusDir);
  const own = path.resolve(ownDir) + path.sep;
  const DATA = path.resolve(dataDir || path.join(NIMBUS_DIR, 'data'));
  const under = (r: string, d: string) => r === d || r.startsWith(d + path.sep);
  const inNimbus = (r: string) => (under(r, NIMBUS_DIR) || under(r, DATA)) && !(r + path.sep).startsWith(own);
  // A path in the moved data folder, written as if it were data/ beside the code, so the rules below apply to both.
  const asNimbus = (r: string) => (under(r, DATA) && !under(r, NIMBUS_DIR) ? path.join(NIMBUS_DIR, 'data', path.relative(DATA, r)) : r);
  const secretPath = (r0: string) => {
    if (!inNimbus(r0)) return false;
    const r = asNimbus(r0);
    const rel = path.relative(NIMBUS_DIR, r);
    return rel === 'data' || /^\.env/.test(rel) || /^\.git(\/|$)/.test(rel)
      || (rel.startsWith('data' + path.sep) && !/^data[\\/](uploads|shared)[\\/]/.test(rel));
  };
  const nimbusCode = (r: string) => inNimbus(r) && !/^data[\\/]shared[\\/]/.test(path.relative(NIMBUS_DIR, asNimbus(r)));
  if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(tool)) {
    const f = input?.file_path || input?.notebook_path;
    return f && nimbusCode(path.resolve(own, String(f))) ? `writing ${f} is blocked` : null;
  }
  if (/^(Read|Grep|Glob|NotebookRead|LS)$/.test(tool)) {
    const f = input?.file_path || input?.notebook_path || input?.path;
    return f && secretPath(path.resolve(own, String(f))) ? `reading ${f} is blocked` : null;
  }
  if (tool === 'Bash') {
    const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const c = askBotMessagesBlanked(String(input?.command || ''), path.join(NIMBUS_DIR, 'bin', 'ask-bot.mjs')).replace(new RegExp(esc(own.slice(0, -1)) + '(?=/|["\'\\s;&|)]|$)', 'g'), 'BOT_DIR')
      .replace(new RegExp(esc(path.join(NIMBUS_DIR, 'data')) + '/(uploads|shared)/', 'g'), 'OPEN/')
      .replace(new RegExp(esc(DATA) + '/(uploads|shared)/', 'g'), 'OPEN/');
    const d = esc(NIMBUS_DIR);
    if (new RegExp(`${d}/(data|\\.env|\\.git)\\b`).test(c) || new RegExp(`${esc(DATA)}(?![\\w.-])`).test(c) || /(~|\$HOME|\/home\/[^/\s]+)\/nimbus\/(data|\.env)\b/.test(c) || /\b(secret\.key|admin\.token|nimbus\.db)\b/.test(c))
      return 'that command reads Nimbus’s private data';
  }
  return null;
}

// Does this call need the user (before plan / auto-approve)? bot: { approval_rules, allow_rules }.
export function isGated(bot: GateBot, tool: string, input: ToolInput, allowedEmails: string[] = []) {
  const scripts = studioScripts(tool, input); if (scripts && bot.allow_rules.includes(scripts)) return false;
  return (bot.approval_rules.some((r) => ruleMatches(r, tool, input, 'ask')) || !!studioAsk(tool, input)) && !bot.allow_rules.some((r) => ruleMatches(r, tool, input, 'allow'))
    && !(bot.allow_rules.includes('@self-email') && isSelfEmail(tool, input, allowedEmails));
}

// parts: { nimbusDir, ownDir(botId), trusted(botId, run), allowedEmails, journal(run, tool, input), planAllows(thread, tool, input),
//   autoApprove(bot, run, tool, input) -> {allow, why}, runStatus(runId), ask({ bot, run, tool, input, why, pattern }) -> approvalId }
// decide() returns { decision: 'allow' } | { decision: 'deny', reason } | { decision: 'ask', approvalId }.
export function createGate(parts: GateServices) {
  async function decide(bot: GateBot, run: GateRun, tool: string, input: ToolInput): Promise<ApprovalDecision> {
    const guard = guardNimbus(tool, input, { nimbusDir: parts.nimbusDir, dataDir: parts.dataDir, ownDir: parts.ownDir(bot.id), trusted: parts.trusted(bot.id, run) });
    if (guard) return { decision: 'deny', reason: `Nimbus: ${guard}. Bots can't read Nimbus's private data or change its files. Don't retry; tell the user if you need it.` };
    const mode = run.source?.startsWith('mission:') && run.source.split(':')[1];
    if (mode === 'off' || (mode === 'observe' && !['Read','Glob','Grep'].includes(tool)))
      return { decision:'deny', reason:'Mission tool restriction' };
    parts.journal(run, tool, input);
    if (mode === 'ask') return { decision:'ask', approvalId:parts.ask({bot, run, tool, input, why:'Mission requires confirmation', pattern:null}) };
    if (!isGated(bot, tool, input, parts.allowedEmails)) return { decision: 'allow' };
    if (parts.planAllows(run.thread, tool, input)) return { decision: 'allow' }; // part of a plan you approved
    const auto = await Promise.resolve().then(() => parts.autoApprove(bot, run, tool, input)).catch(() => ({ allow: false, why: undefined }));
    if (auto.allow) return { decision: 'allow' };
    // The check can take seconds; if the run was stopped meanwhile, don't leave a card nobody can answer.
    if (parts.runStatus(run.id) !== 'running') return { decision: 'deny', reason: 'The task was stopped.' };
    const pattern = tool === 'Bash' ? commandPrefix(String(input?.command || '')).trim() + ' …' : studioScripts(tool, input) ? `scripts in ${studioTool(tool)!.app.name}` : null;
    return { decision: 'ask', approvalId: parts.ask({ bot, run, tool, input, why: auto.why || studioAsk(tool, input) || undefined, pattern }) };
  }
  return { decide };
}
