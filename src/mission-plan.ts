import type { MissionTask } from '../types/domain.js';
import { redact } from './redact.js';

export const step = (title: string, bot: number, deps: number[] = []): MissionTask =>
  ({ title, bot, deps, status: 'waiting', attempts: 0 });

function check(value: unknown): asserts value {
  if (!value) throw Error('Invalid mission');
}

// The planner is an external JSON source. Validate every field before scheduling.
export function parsePlan(text: string, team: readonly number[]): MissionTask[] {
  const plan: unknown = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
  check(Array.isArray(plan) && plan.length && plan.length <= 10);
  return plan.map((entry: unknown, i) => {
    check(entry && typeof entry === 'object' && 'title' in entry && 'bot' in entry);
    const { title, bot } = entry;
    const deps = 'deps' in entry ? entry.deps : [];
    check(typeof title === 'string' && title.trim() && typeof bot === 'number' && team.includes(bot));
    check(Array.isArray(deps) && deps.length <= 10 && deps.every(n => Number.isInteger(n) && n >= 1 && n <= i));
    return step(redact(title.trim()).slice(0, 600), bot, [...new Set<number>(deps)]);
  });
}
