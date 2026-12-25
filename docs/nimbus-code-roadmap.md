# Nimbus Code product roadmap

**Proposed direction — make every change explainable, reproducible and reversible.** A developer should be able to leave several agents working, come back on a phone, and understand what changed, what was proven and what still needs a decision.

## The flagship experience

A user selects a broken Save button in Preview and records a short reproduction. “On mobile, editing a document and tapping Save twice creates a duplicate. Keep offline drafts working.”

1. Nimbus turns the report into two editable acceptance checks. The user confirms scope, permitted tools, time and spend. The default is one agent.
2. Nimbus replays the failure against the starting revision in a disposable workspace with fixture data. If it cannot reproduce the issue, it shows the missing evidence and offers a manual check.
3. An agent fixes the bug. The review opens on a paired replay showing two records before and one after. It shows the database assertion and the offline draft test separately. Selecting either opens the relevant run, diff and logs.
4. The user keeps the fix and drops an unrelated formatting change. Nimbus rechecks the resulting revision. A failing check can be sent back to the same agent or handed to another provider with the relevant evidence.
5. The user approves a draft PR. Nimbus attaches the evidence summary, omits private artifacts and offers to save the reproduction as a permanent regression test.

This single scenario is the release demo and a repeatable end-to-end benchmark.

## Why build this

Nimbus already has project worktrees, change snapshots, tests, previews, element selection, GitHub integration and branch comparison. [Cursor already offers parallel model comparisons and browser annotation](https://cursor.com/changelog/3-0). The product bet is connecting a reported behavior to a verified change, then keeping that connection accurate as the user edits, combines or undoes work.

## Workspace design

- **Project home** shows active tasks across chats, current branch, owner, last verified revision, cost where available and the next decision. Group by Needs you, Running, Ready and Finished. Start from a prompt, issue, selected code, failing test or recorded preview.
- **Task view** keeps a compact task brief above the conversation. The main surface switches between Preview, Changes and Checks. The terminal, files, search and history stay available in a collapsible drawer. Persist the layout per device and preserve existing keyboard shortcuts.
- **Review** opens with each requirement and its evidence. Show failed and untested requirements first. Let users expand into the conventional file diff, comment on a line, request a targeted fix or stage a hunk. Distinguish automated checks, agent opinions and human sign-off.
- **Mobile** opens on decisions. One card shows the request, affected files, before/after evidence, remaining uncertainty and cost. Allow pause, request changes and approval for the displayed revision. Warn when evidence cannot reasonably be reviewed on a small screen.
- **Every surface** needs an empty state, reconnect state, keyboard navigation, visible focus, accessible status labels and a path out of errors. Never hide an active process when its panel closes.

## Delivery order

### 1. Trustworthy review and undo — first release

Build a persistent task record linked to the existing thread, branch and checkpoints. Add editable requirements, a review page and a timeline of runs, diffs and check results. Start with existing test and lint commands. Track baseline failures separately from new failures.

Replace whole-file turn rollback with a preview of the inverse patch against current work. Preserve staged and unstaged edits. When changes overlap, show a three-way conflict preview and leave the original untouched. Save a recovery snapshot before applying anything. Include rename, deletion, binary and untracked-file handling.

**Release gate** — edit a file in two turns, then manually edit it again. Undo the first turn without losing later work, or stop safely on conflict. Restart Nimbus and recover the task. Editing the candidate or changing a check invalidates the previous approval. A missing test command never produces a green check.

### 2. Record a bug once — flagship release

Extend the preview picker into an opt-in recorder for application interactions, viewport, relevant console errors and user-defined assertions. Start with navigation, click, input and visible-text checks. Redact sensitive input before storage, exclude credentials and session state, and use disposable test accounts. Offer a manual fallback for unsupported interactions.

Replay the same scenario against baseline and candidate using separate data stores. Sync playback by action, highlight the first divergent step and offer an editable browser test export. Detect flaky results by repeating failures. Keep raw artifacts local unless explicitly shared.

**Release gate** — demonstrate the Save example at phone and desktop widths. A screenshot alone cannot prove the record count. Confirm a password entered during recording never appears in stored steps, logs or PR text.

### 3. Compare and combine solutions

Extend existing comparison tools with optional independent candidates from a common checkpoint. Run the same user-approved checks under comparable conditions. Hide provider names during the first review if requested. Show passing requirements, regressions, duration, measured cost and changed files. Mark unavailable cost as unknown.

Let the user select one candidate's implementation and another's tests. Apply selected changes to a fresh integration worktree, flag conflicts, and rerun the checks. Show where each retained hunk came from. Never transfer a passing result from an individual candidate to the combined version.

**Release gate** — two candidates pass alone but break together. Nimbus detects the regression before offering a verified PR. Cancelling a candidate stops its processes, preserves its evidence and does not affect the others.

### 4. Make multiple agents work as a team

Connect Mission Control to Code tasks. Give each task explicit dependencies, permitted paths, shared interfaces, check commands and a budget. Predict collisions from overlapping files, imported symbols and schema changes. Distinguish likely overlap from a confirmed merge conflict. Offer sequencing or a trial merge in a temporary worktree.

Add provider handoff with a compact brief containing the goal, accepted decisions, rejected approaches, current revision, failing checks and next action. Show exactly what will leave the machine before a cloud handoff. Respect local-only routing and existing approval rules.

**Release gate** — two tasks change opposite ends of an API. A trial integration check detects the mismatch even when Git merges cleanly. A third agent can resume from the brief without needing the entire chat.

### 5. Make projects learn and support multiple editions

Offer a project decision log tied to code, checks and review comments. Suggest a rule when a user repeatedly requests the same correction. Require confirmation and let users inspect, edit, expire or delete rules. Flag decisions whose supporting code changed.

Build an optional multi-edition release workflow for projects like Nimbus. Define each destination, allowed files, excluded modules, replacements and required checks. Build public exports from the public base. Show a destination-specific diff, unexpected files, privacy checks and independent test results. Require explicit destination approval and report partial success accurately.

**Release gate** — a private-only fixture is blocked before publication. Independent public edits survive the export. A failed push can be retried without duplicating the successful one. No private commit ancestry reaches the public branch.

## Engineering plan

| Area | Existing integration | Proposed change |
| --- | --- | --- |
| Git and recovery | src/code.ts, src/codeide.ts | Extract strict TypeScript services for snapshot identity, inverse patches and disposable integration worktrees. Serialize mutations per worktree. |
| Storage | src/database.ts | Add versioned SQLite migrations for tasks, requirements, attempts, checks, artifacts and approvals. Reference existing run and checkpoint IDs. Store large artifacts outside SQLite with quotas and expiry. |
| Execution | src/runner.ts, src/run-queue.ts, src/missions.ts | Reuse queue limits, cancellation, provider selection and permissions. Give every attempt a durable ID and reconcile interrupted runs on restart. |
| Review state | src/server.ts and existing Code routes | Expose task summaries, evidence and preview/apply operations. Bind approvals to task, candidate tree, baseline and check configuration. Revalidate immediately before mutations. |
| Interface | src/public/codeui.ts, src/public/codeide.ts | Add focused task, evidence, replay and comparison modules. Reuse current editor, preview, terminal and event stream. Preserve deep links into chats. |
| Verification | src/test, benchmarks | Use temporary Git repositories, simulated providers and browser fixtures. Test restart recovery, concurrent edits, artifact redaction, stale approvals and cleanup in CI. |

Use strict TypeScript for new modules. Keep Git worktrees separate from process isolation. Run untrusted project commands under the configured sandbox and approval policy. Never expose server credentials to project commands. Preserve existing projects and chats through additive migrations. Ship each phase behind a project setting until its release gate passes.

## How to judge success

Measure the current workflow first using the same repository fixtures and task prompts. Track median time from request to reviewed change, human interventions, accepted changes reopened for defects, cost per accepted change and mobile review completion. Separate first attempts from retries and report sample sizes.

Initial targets are a 30% reduction in median review time, no increase in reopened defects, zero lost edits in the recovery suite and zero stale approvals accepted in automated tests. Treat the 30% as a hypothesis until measured.

## First engineering backlog

1. Write regression tests for same-file undo, staged edits, concurrent writes and stale check results.
2. Add task and evidence records around existing checkpoints and test runs.
3. Ship a read-only review screen showing requirements, baseline, current diff and check history.
4. Add previewable undo, conflict handling and recovery.
5. Add revision-bound review actions and a draft PR summary.
6. Test the full workflow on desktop and phone, measure the baseline, then begin recording and replay.

Defer a replacement editor, a new terminal, unrestricted autonomous publishing and a provider leaderboard. They do not unblock the flagship scenario.
