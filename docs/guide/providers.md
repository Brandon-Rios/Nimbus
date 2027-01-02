# AI accounts

Each bot runs on one AI account. Pick it in the bot's settings under **Provider**. The **Model** list shows the models your plan offers, read live, so new models appear without updating Nimbus.

| Provider | Connect it in | Good for |
|---|---|---|
| **Claude** | Settings → Claude account | Most work: coding, research, long tasks |
| **ChatGPT plan** | Settings → ChatGPT plan | Making [images](images.md), and a second opinion |
| **Google plan (Gemini)** | Settings → Google plan | Long documents, a second opinion |
| **Grok plan** | Settings → Grok plan | A second opinion |
| **Local model host** | Settings → Local model host | Free and private, on your own hardware. See [Run a model on your own computer](local-models.md) |

## Connecting

- **Claude.** Paste a token from `claude setup-token`, or use the server's own Claude login.
- **ChatGPT.** Open the link Nimbus shows, sign in, and enter the code.
- **Google.** Open Google sign-in, then paste the authorization code back into Nimbus. Gemini bots run through Google's Antigravity CLI, because Google retired the old Gemini CLI for personal accounts.
- **Grok.** Open the link Nimbus shows, sign in with your Grok account, and confirm the code.

Grok bots always run in the sandbox, because Grok works without asking. In a read-only mission they only get tools that read and search. They can't run with the network off.

Gemini bots act in their own folder without asking you first. Turn on the bot's sandbox to keep them there. In a read-only mission they run in Antigravity's plan mode, which refuses edits and commands. They can't run with the network off.

A green check in Settings means the account is connected.

To stop using ChatGPT, Gemini or Grok, open it in Settings and press **Disconnect**. Nimbus signs out of it on the server, and its bots move to Claude. Wait until none of them is working.

## Effort and usage

Each bot has an **Effort** setting, from Low to Max. Lower effort uses less of your plan. **Usage** shows what each run cost, as Claude Code reports it. On a Pro or Max plan you're not billed that amount; use it to compare which bots use the most.

With **model routing** on, short questions go to a smaller, faster Claude model automatically.

## Switching a bot

You can switch in the middle of a chat. Click the model name next to the message box, pick **Claude**, **ChatGPT**, **Gemini**, **Grok** or **Local** at the top, then pick a model. You can also type `/model` and a name, like `/model chatgpt`. **Provider** in the bot's settings does the same.

- The next message uses the new account. A reply already on its way finishes on the old one.
- The new model gets the recent part of the chat, so you can carry on where you were. Switch back, and Claude gets what was said while it was away.
- The switch covers all of that bot's chats and routines. Its memory and files stay.
- ChatGPT, Gemini and Grok work in the bot's own folder. They don't ask before running commands or changing files there.
- Connectors switched on for the bot under **Connectors → Nimbus plugins** work on every provider, your own custom ones included, and **Ask first** rules such as “send” or “delete” apply to them everywhere. Connectors from your Claude account (Gmail, Google Calendar and so on) work only on Claude. Grok needs the sandbox to use connectors.
- In a read-only mission or one with the network off, ChatGPT, Gemini and Grok get no connectors.
- A bot with its own computer can only use Claude or a local model.
