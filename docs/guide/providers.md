# AI accounts

Each bot runs on one AI account. Pick it in the bot's settings under **Provider**. The **Model** list shows the models your plan offers, read live, so new models appear without updating Nimbus.

| Provider | Connect it in | Good for |
|---|---|---|
| **Claude** | Settings → Claude account | Most work: coding, research, long tasks |
| **ChatGPT plan** | Settings → ChatGPT plan | Making [images](images.md), and a second opinion |
| **Google plan (Gemini)** | Settings → Google plan | Long documents, a second opinion |
| **Local model host** | Settings → Local model host | Free and private, on your own hardware. See [Run a model on your own computer](local-models.md) |

## Connecting

- **Claude.** Paste a token from `claude setup-token`, or use the server's own Claude login.
- **ChatGPT.** Open the link Nimbus shows, sign in, and enter the code.
- **Google.** Open Google sign-in, then paste the authorization code back into Nimbus. Gemini bots run through Google's Antigravity CLI, because Google retired the old Gemini CLI for personal accounts.

Gemini bots act in their own folder without asking you first. Turn on the bot's sandbox to keep them there. In a read-only mission they run in Antigravity's plan mode, which refuses edits and commands. They can't run with the network off.

A green check in Settings means the account is connected.

## Effort and usage

Each bot has an **Effort** setting, from Low to Max. Lower effort uses less of your plan. **Usage** shows what each run cost, as Claude Code reports it. On a Pro or Max plan you're not billed that amount; use it to compare which bots use the most.

With **model routing** on, short questions go to a smaller, faster Claude model automatically.

## Switching a bot

Change **Provider** in the bot's settings at any time. Its memory and files stay. The next message uses the new account.
