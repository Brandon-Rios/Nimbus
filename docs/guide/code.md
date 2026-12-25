# Nimbus Code

**Code** gives each Git repository its own project. Every chat works on its own branch, so bots never trip over each other.

- **Per-turn undo**: roll back any single bot turn.
- **Diffs** of every change, plus history, blame and revert.
- **Tests**, run on request or after every turn.
- **App preview** with console errors and an element picker. Click a part of your app to tell the bot what to change.
- **Terminal**, **file editor** and **search** (Ctrl+Shift+F for text, Ctrl+P for files).
- **Lint problems** and a **merge-conflict helper**.
- **Pull requests**, and **GitHub issues** as tasks.

To point an ordinary bot at a repo, put the path in its instructions, for example "Work in /home/me/myapp".

## Review

Open the **Review** tile (shield button in the header) to decide whether a task is done.

- **Requirements**: what must be true, each with an optional check command. A requirement is green only when its check passed on exactly the files on screen. A requirement without a command is for a person to judge and is never green on its own. A failure that also happens on the starting point is shown as "failed before".
- **Approve this revision**: an approval names the exact files. If anything changes afterwards, the approval no longer counts.
- **Request changes** sends the failing evidence back to the bot. **Copy PR summary** gives a summary without file paths or output.
- **Undo this turn** shows a preview first. Edits made after that turn, including your own, are kept, and a recovery point is saved before anything changes.

## Record a bug once

In the app preview, press **● Record**, do what triggers the bug, then add a check: **Check text** (click an element that should show some text) or **Check count** (click one of a list of items). Press **Stop and save**.

Under **Reproductions** in Review, **Replay before and after** starts two copies of the app, one at the task's starting point and one with the current files. Each copy has its own folder and data. The same steps run in headless Chrome at the size you recorded, a phone size included. The first step where the two copies behave differently is marked, and a failure that passes when repeated is marked flaky.

Passwords and other secret fields are never recorded: the step stores a placeholder. **Export test** downloads an editable Playwright test. **Keep as regression test** adds it to the project under `tests/nimbus/`. Replays need Chrome or Chromium on the server.

## Compare and combine attempts

After **Try another way**, both attempts start from the same point. **Compare** runs the same checks on each, in its own copy, and shows checks passed, files, lines and cost. A cost that could not be priced shows as unknown. **Blind** hides which bot made which attempt until you reveal it. **Cancel** stops the checks and keeps the results so far.

**Combine…** lets you pick changes from both. They are applied to a fresh copy of the starting point, and every check runs again on the combination. A pass in either attempt is never carried over. **Use this result** puts it into the task, after saving a recovery point.

## Working as a team

**Team → Set limits** links the task to a mission and sets which files it may change, which checks to run on trial merges, a budget, and **local only**.

**Check collisions** compares this task with the other open tasks in the project. It looks for the same files, a name one task changes and the other uses, and both tasks changing the database schema. It also does a trial merge in a scratch copy and, if that merges cleanly, runs the checks on it. Files outside the allowed paths are flagged.

**Handoff brief** writes what another agent needs to continue the work, and lists exactly what would leave the machine. File contents are not included, and secrets are removed from check output. A local-only task never hands off to a cloud model.

## Decisions and rules

**Record a decision** saves what was decided and why, with the files it applies to, the current revision, and the checks passing on it. Later tasks that change the same files show it in Review.

When you ask for the same correction in two or more tasks, Review suggests it as a rule. A rule applies only after you press **Make it a rule**.

## Editions

An edition is a copy of the project for somewhere else, such as a public repository. You choose:

- a destination checkout and branch
- the files to include and exclude
- text replacements
- private markers (text that must never go out)
- required checks

**Build** makes one new commit on top of the destination's own history from the committed files. Nothing from this project's history comes along. It refuses if a private file (`private/`, `secrets/`, `.env`) or a private marker would go out, or if a required check fails. Building again from the same files changes nothing. **Push…** asks you first every time, and succeeds without pushing again if the remote already has the commit.
