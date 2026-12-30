export interface RunJob {
  runId: number;
  botId: number;
  thread: string;
  prompt: string;
  depth: number;
  source: string;
  quiet: boolean;
  voice?: string | null;
  /** Picks up a task Nimbus was restarted in the middle of (resume.ts). */
  resume?: { session: string | null; root: number; attempts: number; provider: string };
}
interface Services {
  threadLimit(): number;
  planHasRoom(): Promise<boolean>;
  queued(runId: number): boolean;
  refresh(botId: number): void;
  execute(job: RunJob): Promise<unknown>;
}

// Serialize by chat. Parallel user threads share the bot's plan allowance.
// A background job waits for exclusive admission even when other jobs may overlap.
export function createRunQueue(services: Services) {
  const queues = new Map<string, Promise<void>>();
  const active = new Map<number, number>();
  const waiting: {botId: number; limit: number; go: () => void}[] = [];
  const count = (id: number) => active.get(id) ?? 0;

  async function acquire({ botId, source }: RunJob) {
    const user = source === 'user' || source === 'the user';
    const limit = user && services.threadLimit() > 1 && await services.planHasRoom() ? services.threadLimit() : 1;
    if (count(botId) < limit) active.set(botId, count(botId) + 1);
    else await new Promise<void>(go => waiting.push({botId, limit, go}));
  }

  function release(botId: number) {
    active.set(botId, Math.max(0, count(botId) - 1));
    for (let i = 0; i < waiting.length; i++) {
      const w = waiting[i];
      if (w.botId !== botId || count(botId) >= w.limit) continue;
      waiting.splice(i--, 1);
      active.set(botId, count(botId) + 1);
      w.go();
    }
    if (!count(botId)) active.delete(botId);
    services.refresh(botId);
  }

  function enqueue(job: RunJob) {
    const key = job.botId + '|' + job.thread;
    const prev = queues.get(key) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(async () => {
      if (!services.queued(job.runId)) return services.refresh(job.botId);
      await acquire(job);
      try {
        if (services.queued(job.runId)) await services.execute(job);
      } finally {
        release(job.botId);
      }
    });
    queues.set(key, next);
    const cleanup = () => { if (queues.get(key) === next) queues.delete(key); };
    next.then(cleanup, cleanup);
    return next;
  }
  return { count, enqueue };
}
