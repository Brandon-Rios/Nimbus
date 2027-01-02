export type Provider = 'claude' | 'local' | 'openai' | 'gemini' | 'grok';
export type MissionMode = 'off' | 'observe' | 'ask' | 'normal';
export type MissionKind = 'plan' | 'direct' | 'compare';
export interface Bot {
  id: number;
  name: string;
  provider: Provider;
  approval_rules: string[];
  allow_rules: string[];
}
export interface MissionTask {
  title: string;
  bot: Bot['id'];
  deps: number[];
  status: 'waiting' | 'running' | 'done' | 'blocked' | 'cancelled' | 'verifying' | 'preparing' | 'starting';
  attempts: number;
}
export interface QueuedMessage {
  botId: number;
  thread: string;
  msgId: number;
  text: string;
  suffix: string;
}
export type ApprovalDecision =
  | { decision: 'deny'; reason: string }
  | { decision: 'allow' }
  | { decision: 'ask'; approvalId: number };

export interface Mission {
  id: number;
  state: 'running' | 'proposed' | 'paused' | 'blocked' | 'done' | 'cancelled' | 'limit';
  goal: string;
  kind: MissionKind;
  mode: MissionMode;
  route: 'default' | 'auto' | 'fast' | 'balanced' | 'quality' | 'economy' | 'local';
  team: number[];
  minutes: number;
  cap: number;
  spent: number;
  review: boolean;
  repair: boolean;
  verify?: string;
  expected?: string;
  routing?: Record<number, string>;
  note?: string;
  error?: string;
  planThread?: string;
  project?: number;
  workspace?: 'shared' | 'isolated';
  sandbox?: boolean;
  network?: string;
  room?: number;
  checks?: {tests:boolean; files:string[]; health:string};
  steps: (MissionTask & {
    thread?: string;
    after?: number;
    run?: number;
    result?: string;
    reason?: string;
    review?: boolean;
    deleted?: boolean;
    pass?: boolean;
    tests?: {id:number; tries:number};
    evidence?: {ok:boolean; check:string; detail?:string; note?:string}[];
    artifacts?: {branch?:string; files:string[]};
    checkpoint?: {state:string; tool:string; text?:string}[];
  })[];
}
