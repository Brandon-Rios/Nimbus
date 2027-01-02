# Mission Control

Open **My Team**, or press **Ctrl+K** and search for **Mission Control**. The Live tab shows pending approvals and recent results. Marking results read affects this browser.

## Try a mission

1. Choose **New mission**. Enter a goal and explain how you will judge the result. Try “Draft a release checklist and have a second bot look for missing rollback steps.”
2. Select two server bots. The first checked bot in list order leads. Enable **Review reports** to reserve the last checked bot for review. You can create a group and bots from a template below the form.
3. Keep **Plan for my approval** and **No tools** for this example. Press **Start**. Planning uses your model account.
4. In **Missions**, check the assignments and dependencies. Approve the plan or cancel it. Independent tasks can run concurrently. Each task has its own chat and runs in its bot’s workspace. Dependent tasks receive report excerpts. Files stay in their original locations.
5. Open the reports and check the evidence. The reviewer evaluates the written reports with tools disabled. Enabling repair allows one corrective task and another review after a failed review.

**Run first bot now** skips planning. **Compare answers** sends the same prompt to selected bots in separate chats with tools disabled. The phrase check is case sensitive. Bots retain their own instructions, so comparisons reflect bot configuration as well as model choice. **Use as template** fills in a new mission for you to edit before starting.

## Access and limits

Missions support server bots. Bot computers are excluded. A Local mission run fails if the host is unavailable. Outside missions, ordinary Local chats can still fall back to Claude. Mixed teams share reports across providers. Select **Local models only** to limit a mission to Local bots.

- **No tools** disables tools. **Observe** permits Read, Glob and Grep.
- **Confirm every tool** asks before each call. **Use bot approval rules** applies the configured approval system. Check [security settings](security.md) before granting access.
- For a direct mission, choose **Confirm every tool** and optionally enter an exact final command. Nimbus checks that the last tool other than Read, Glob or Grep was a successful Bash call with that command. Inspect the directory and command before approval. A command can succeed without testing everything you intended.
- **Codex, Gemini and Grok bots** work only where their command-line tool can enforce the access mode. **Observe** runs Codex in its read-only sandbox, and Gemini in read-only plan mode with extensions and MCP servers off. Grok gets only its read, search and list tools. **Use bot approval rules** keeps their normal settings. They can't disable every tool or ask before each one, so planner, compare and reviewer roles and **Confirm every tool** need a Claude or Local bot. Nimbus refuses a team it can't enforce rather than weakening access. **Where each bot runs** on a mission explains the routing. Speed and quality choices apply to Claude only, and work never moves to another provider.
- **Require the sandbox** runs every task in the bwrap box, where only the bot's folder and the task repository are writable. The mission is refused if bwrap doesn't work on the server.
- **Network off** gives Claude and Local tasks a box with no network. Only the Claude login proxy, Nimbus itself (for approvals) and a Local host on this server stay reachable. Claude needs a saved Claude token so its traffic goes through the proxy. Codex keeps network access off inside its own sandbox. Gemini and Grok can't run with the network off.
- A positive spending limit serializes tasks. Nimbus checks reported cost between runs. A single run may exceed the remaining budget. If a Claude run reports no cost, the mission stops so you can check the provider's usage, and continues when you resume it. Codex, Gemini and Grok run on flat plans and report no per-run cost. The time limit includes waiting and pauses. Approving a proposed plan starts a fresh execution timer.

## Projects, checks and boards

- **Code project** puts worker tasks in a Nimbus Code repository. **Shared repository** runs one writing task at a time. **Isolated branch per task** gives each task its own branch folder. Dependent tasks receive the earlier branch names and changed files, and must merge or read those branches themselves.
- **Server checks** run on the server after a worker reports COMPLETE: the project tests, files that must exist and a health URL on this server, which must be a loopback address. A task counts as done only when every check passes. With checks set, they decide the outcome even if the bot forgets its final COMPLETE line; a BLOCKED report still stops the task. The results show under **Server checks**, and a retry receives them. Passing checks show that those conditions held. They don't prove the work is correct.
- **Group board** mirrors each task onto a group's board, with its owner and status kept up to date.
- While a plan is proposed or paused, or a task is blocked, **Edit task** changes that task's instructions or worker.
- **Share a team** exports the bots you ticked, with their roles, instructions, rules, skills and routines, as a file you can import on another Nimbus. Chats, keys and secrets aren't included, and imported routines start switched off.
- Mission Control shows a toast, or a browser notification when the tab is hidden, when a mission needs approval, is blocked, finishes or hits its limit.

## Quality and benchmarks

**Insights → Verified quality by model** scores mission tasks. A task counts as verified only when its server checks passed. A task completed without checks counts half, and the cost includes every retry. **Benchmarks** copy a fixed fixture into a fresh repository and run it as an isolated-branch mission, so models and bots can be compared on the same task. Fixtures live in `benchmarks/` as JSON files.

## Recover and continue

Pause prevents further dispatch. Already queued or running jobs can finish. **Update instructions** applies to future tasks. Choose **Apply now** to send the update to running Claude and Local tasks while they work; they act on it in the same turn. Codex, Gemini and Grok tasks stop and restart with the update, their recorded actions and their earlier session. Cancel requests a stop and leaves previous changes in place.

After a restart, completed tasks stay complete. If a task was interrupted, inspect **Last recorded actions** and the chat before retrying. A trace can be incomplete. Check external systems for effects before resuming. A retry resumes the task's earlier session (Claude, Local, Codex, Gemini or Grok) and includes its recent recorded steps. Tool-free rate limits can retry twice automatically.

For an interrupted ordinary chat, choose **History → Copy progress to new chat**. Pick a destination bot and review the pinned reference under **Context** before sending. Right-click a message to bookmark it or fork a recent excerpt to a different bot. Pins are shared within the workspace and sent on future user turns. Forks copy text excerpts only.

**Insights** groups the latest 300 finished runs by bot and recorded model. Completion tracks process outcomes. Token, tool and cost totals depend on available provider data. Earlier runs may lack model and usage records.

If the server stops while a task is starting, Nimbus picks up the run it already created instead of starting a second one, or blocks the task for review. Deleting a chat also removes the reports and recorded actions a mission copied from it.

## Verified on this server

- A real mission with **Network off** couldn't reach the internet, while the model and Nimbus stayed reachable. **Apply now** reached the running task without a restart, and the server's file check passed.
- Both benchmarks passed their server checks on Claude (Haiku, about $0.003 per verified success) and on Codex.
- A Codex retry resumed its earlier session.
- A Gemini bot, through Antigravity, passed a file check and the fizzbuzz benchmark. In read-only mode it changed nothing, and a retry resumed its conversation.
