// Generated from src/run-queue.ts by npm run build. Edit the TypeScript source.
// Serialize by chat. Parallel user threads share the bot's plan allowance.
// A background job waits for exclusive admission even when other jobs may overlap.
export function createRunQueue(services) {
    const queues = new Map();
    const active = new Map();
    const waiting = [];
    const count = (id) => active.get(id) ?? 0;
    async function acquire({ botId, source }) {
        const user = source === 'user' || source === 'the user';
        const limit = user && services.threadLimit() > 1 && await services.planHasRoom() ? services.threadLimit() : 1;
        if (count(botId) < limit)
            active.set(botId, count(botId) + 1);
        else
            await new Promise(go => waiting.push({ botId, limit, go }));
    }
    function release(botId) {
        active.set(botId, Math.max(0, count(botId) - 1));
        for (let i = 0; i < waiting.length; i++) {
            const w = waiting[i];
            if (w.botId !== botId || count(botId) >= w.limit)
                continue;
            waiting.splice(i--, 1);
            active.set(botId, count(botId) + 1);
            w.go();
        }
        if (!count(botId))
            active.delete(botId);
        services.refresh(botId);
    }
    function enqueue(job) {
        const key = job.botId + '|' + job.thread;
        const prev = queues.get(key) ?? Promise.resolve();
        const next = prev.catch(() => { }).then(async () => {
            if (!services.queued(job.runId))
                return services.refresh(job.botId);
            await acquire(job);
            try {
                if (services.queued(job.runId))
                    await services.execute(job);
            }
            finally {
                release(job.botId);
            }
        });
        queues.set(key, next);
        const cleanup = () => { if (queues.get(key) === next)
            queues.delete(key); };
        next.then(cleanup, cleanup);
        return next;
    }
    return { count, enqueue };
}
