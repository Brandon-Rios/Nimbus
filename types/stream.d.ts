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
}
export interface Trace {
  steps: Step[];
  context?: number;
  contextWindow?: number;
  compacted?: Compaction;
  tokens?: { in: number; out: number };
  lastThought?: string;
}
export interface ReaderOptions {
  onChange?: () => void;
  stepExtra?: (block: ToolUse) => Pick<Step, 'cmd' | 'file' | 'diff'> | null;
  onToolDone?: (step: Step, block: ToolResult) => void;
}
export interface RunResult {
  sessionId: string | null;
  finalText: string | null;
  isError: boolean;
  providerSession?: string | null;
  cost: number | null;
  compacted: Compaction | null;
}
