// Compile-only checks for JavaScript callers. No test runner or emitted files.
import { findMentions } from '../src/mentions.js';
import { createStreamReader } from '../src/stream.js';
import type { Trace } from './stream.js';

const bots = [{ id: 1, name: 'Sam', role: 'reviewer' }];
const [target] = findMentions('@Sam', bots);
target.role.toUpperCase();
// @ts-expect-error Bot IDs must be numeric.
findMentions('@Sam', bots, '1');

const trace: Trace = { steps: [] };
const reader = createStreamReader(trace, {
  onToolDone(step) {
    // @ts-expect-error Only known step states can be recorded.
    step.state = 'success';
  },
});
reader.feed('{"type":"result"}\n');
// @ts-expect-error A reply may still be pending.
reader.result.finalText.trim();

import { buildCommand, missionSupports } from '../src/providers.js';
import { parsePlan } from '../src/mission-plan.js';
import { createRunQueue } from '../src/run-queue.js';
import type { ApprovalDecision } from './domain.js';

buildCommand('openai', {prompt:'hello',cwd:'.',missionMode:'observe'});
// @ts-expect-error Unknown providers cannot dispatch a job.
buildCommand('unregistered', {prompt:'hello',cwd:'.'});
// @ts-expect-error Access modes must use the shared vocabulary.
missionSupports('claude', 'unrestricted');
const [step] = parsePlan('[]', [1]);
// @ts-expect-error The scheduler does not recognize this state.
step.status = 'succeeded';
// @ts-expect-error An ask decision must reference an approval.
const invalid: ApprovalDecision = {decision:'ask'};
declare const queue: ReturnType<typeof createRunQueue>;
// @ts-expect-error Dispatch requires the complete persisted job identity.
queue.enqueue({botId:1, prompt:'hello'});
