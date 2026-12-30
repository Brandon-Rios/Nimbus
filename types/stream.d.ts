// The subset of Claude stream-json fields Nimbus consumes.
export type ToolInput = Record<string, unknown>;
export interface ToolUse {
  type: 'tool_use';
  id: string;
  name: string;
  input: ToolInput;
}
export interface ToolResult {
  type: 'tool_result';
  tool_use_id: string;
  is_error?: boolean;
  content?: unknown;
}
interface Usage {
  input_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  output_tokens?: number;
}
export interface StreamEvent {
  type: string;
  session_id?: string;
  parent_tool_use_id?: string | null;
  /** With --include-partial-messages: a piece of the reply as it is written. */
  event?: { type: string; content_block?: { type: string }; delta?: { type: string; text?: string } };
  subtype?: string;
  compact_metadata?: { pre_tokens?: number; post_tokens?: number; trigger?: string };
  message?: {
    content?: (ToolUse | ToolResult | { type: 'text'; text: string })[];
    usage?: Usage;
  };
  result?: string;
  is_error?: boolean;
  total_cost_usd?: number;
  usage?: Usage;
  modelUsage?: Record<string, { contextWindow?: number }>;
}

interface Compaction {
  pre: number;
  post: number;
  trigger: string;
}
export interface Step {
  id: string;
  tool: string;
  text: string;
  state: 'running' | 'waiting' | 'done' | 'rejected' | 'error' | 'stopped';
  cmd?: string;
  file?: string;
  out?: string;
  diff?: { old: string; new: string }[];
  /** What the bot said just before this step: it starts a chapter. */
  say?: string;
  /** 3D apps: the tool that really ran (behind Unreal's call_tool), and its script or arguments. */
  act?: string;
  args?: string;
  /** Why it failed, shortened. */
  err?: string;
  /** Viewport picture this step took (an upload that isn't in the chat's Files). */
  shot?: { id: string; name: string };
}
export interface Trace {
  steps: Step[];
  context?: number;
  contextWindow?: number;
  compacted?: Compaction;
  tokens?: { in: number; out: number };
  lastThought?: string;
  /** Counts the card's versions (tracepatch.ts). */
  v?: number;
}
export interface ReaderOptions {
  onChange?: () => void;
  stepExtra?: (block: ToolUse) => Pick<Step, 'cmd' | 'file' | 'diff' | 'act' | 'args'> | null;
  onToolDone?: (step: Step, block: ToolResult) => void;
  /** The conversation's id, as soon as it is known. */
  onSession?: (id: string) => void;
  onLive?: LiveText;
  /** The turn is over. A message sent into the run just before this gets a turn, and a result, of its own. */
  onResult?: () => void;
}
/** Text the bot is writing now: a new piece, the end of a passage, or null when it led to a step. */
export type LiveText = (piece: string | null, settled?: boolean) => void;
export interface RunResult {
  sessionId: string | null;
  finalText: string | null;
  /** Each turn's reply, when a run had more than one. */
  replies?: string[];
  isError: boolean;
  providerSession?: string | null;
  cost: number | null;
  compacted: Compaction | null;
}
