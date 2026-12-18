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

Missions support Claude and Local bots running on the server. A Local mission run fails if the host is unavailable. Outside missions, ordinary Local chats can still fall back to Claude. Mixed teams share reports across providers. Select **Local models only** to limit a mission to Local bots.

- **No tools** disables tools. **Observe** permits Read, Glob and Grep.
- **Confirm every tool** asks before each call. **Use bot approval rules** applies the configured approval system. Check [security settings](security.md) before granting access.
- For a direct mission, choose **Confirm every tool** and optionally enter an exact final command. Nimbus checks that the last tool other than Read, Glob or Grep was a successful Bash call with that command. Inspect the directory and command before approval. A command can succeed without testing everything you intended.
- A positive spending limit serializes tasks. Nimbus checks reported cost between runs. A single run may exceed the remaining budget and providers can omit costs. The time limit includes waiting and pauses. Approving a proposed plan starts a fresh execution timer.

## Recover and continue

Pause prevents further dispatch. Already queued or running jobs can finish. Updated instructions apply to future tasks. Cancel requests a stop and leaves previous changes in place.

After a restart, completed tasks stay complete. If a task was interrupted, inspect **Last recorded actions** and the chat before retrying. A trace can be incomplete. Check external systems for effects before resuming. Nimbus includes recent recorded steps in the retry. Tool-free rate limits can retry twice automatically.

For an interrupted ordinary chat, choose **History → Copy progress to new chat**. Pick a destination bot and review the pinned reference under **Context** before sending. Right-click a message to bookmark it or fork a recent excerpt to a different bot. Pins are shared within the workspace and sent on future user turns. Forks copy text excerpts only.

**Insights** groups the latest 300 finished runs by bot and recorded model. Completion tracks process outcomes. Token, tool and cost totals depend on available provider data. Earlier runs may lack model and usage records.
