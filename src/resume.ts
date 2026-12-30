// Picking a task up again after Nimbus restarted in the middle of it. The bot's own conversation is on disk, so it can
// carry on; what it can't know is whether the step that was running took effect. Nimbus wrote down each step before
// it ran, so the bot is told exactly which ones to check. Pure rules: runner.ts reads the database and starts the run.
export interface CutStep { tool?: string; text?: string; state?: string; cmd?: string }
export interface Cut {
  source: string | null; startedAt: number; lastAt: number; // unix ms
  provider: string; botProvider: string; session: string | null; remote: boolean; compacting: boolean; alive: boolean;
  lost: boolean;    // it had done something, but its conversation isn't there to carry on in
  attempts: number; // how many times this task was already picked up
}
export const MAX_AGE = 6 * 3600_000, MAX_ATTEMPTS = 2;
const OWN = (s: string | null) => s === 'user' || s === 'the user' || s === 'schedule' || !s;

// Why this task can't be picked up at all, or null.
export function cannotResume(c: Cut): string | null {
  if (!OWN(c.source)) return c.source?.startsWith('mission:') ? 'missions resume on their own page' : 'another bot asked for it, and will ask again if it still needs it';
  if (c.compacting) return 'it was only shortening the chat';
  if (c.remote) return 'it ran on a bot computer, where it may still be going';
  if (c.alive) return 'the old task is still running';
  if (c.provider !== c.botProvider) return 'the bot uses another AI account now';
  return null;
}
// Why it shouldn't happen by itself (you can still press Continue), or null.
export function waitForYou(c: Cut, now: number, on: boolean): string | null {
  if (!on) return 'picking tasks up after a restart is switched off';
  if (c.lost) return 'its conversation wasn’t saved, so it can’t tell what it had done';
  if (c.attempts >= MAX_ATTEMPTS) return 'it was already picked up twice';
  if (now - c.lastAt > MAX_AGE) return 'it stopped more than 6 hours ago';
  return null;
}

const LOOKS = /^(Read|Grep|Glob|LS|WebSearch|WebFetch|TodoWrite|TaskList|TaskGet|ToolSearch|Skill)$/;
const line = (s: string) => '- ' + s.replace(/\s+/g, ' ').slice(0, 400);
// intent: the last step Nimbus let through before the restart (it can be newer than the step card).
export function resumePrompt({ steps, intent, request, updates }: { steps: CutStep[]; intent: string | null; request: string; updates: string[] }): string {
  const what = (s: CutStep) => s.cmd || s.text || s.tool || 'a step';
  const done = steps.filter((s) => s.state === 'done').length;
  const unsure = steps.filter((s) => s.state === 'running' && !LOOKS.test(s.tool || '')).map(what);
  const asked = steps.filter((s) => s.state === 'waiting').map(what);
  if (intent && !LOOKS.test(intent.split('(')[0]) && !steps.some((s) => s.text === intent)) unsure.push(intent);
  return ['(Nimbus restarted while you were working on this task, so you were cut off. Carry on from where you stopped, in the same conversation. Don’t start over.',
    done ? `${done} step${done === 1 ? '' : 's'} had finished: don’t repeat ${done === 1 ? 'it' : 'them'}.` : '',
    unsure.length ? `Running when it stopped, so ${unsure.length === 1 ? 'it' : 'each'} may or may not have taken effect. Check the result first, and only do it again if it clearly didn’t happen:\n${unsure.map(line).join('\n')}` : '',
    asked.length ? `Waiting for the user’s approval, so not done. Try again if it’s still needed, and Nimbus will ask the user again:\n${asked.map(line).join('\n')}` : '',
    'If you can’t tell whether something that sends, pays, deletes or publishes already happened, ask the user instead of doing it again.)',
    `\nThe user’s request was:\n${request.slice(0, 12000)}`,
    updates.length ? `\nThey added while you worked:\n${updates.map((u) => '- ' + u.slice(0, 4000)).join('\n')}` : '',
  ].filter(Boolean).join('\n');
}
