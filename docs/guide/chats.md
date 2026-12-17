# Chats and approvals

## Chatting with a bot

Open a bot from **Conversations** or the sidebar and type. While it works, the **live trace** shows each step: files it reads, commands it runs, pages it opens. The label at the top says what it's doing right now.

- **New chat** starts fresh. The bot keeps its memory.
- **Threads** keep separate topics apart in one bot.
- **Attach files** with the paperclip, by pasting, or by dropping them on the chat. You can attach up to 10 files of up to 20 MB each.
- **Rewind** takes a chat back to an earlier point.
- The **mic** button dictates, and **voice mode** lets you talk with a bot. Both need HTTPS.

Each bot works on one task at a time. Further messages wait in a queue.

## Group chats

Make a group with **+ → New group chat**. Your message goes to the bots you @mention, or to the group's lead. When a bot's reply @mentions another bot, that bot goes next, up to 4 in a row. Use a group to hand work along a chain, like research → writing → review.

Bots can also ask each other things directly. Requests between bots show up in their **Inbox**.

## Approvals

Before risky actions, the bot pauses and asks you. Risky actions include sending, paying, deleting, pushing and merging. You get a card in the chat and on **Home**, plus a phone notification if you've turned those on. Tap **Approve** or **Reject**, and add a note if you like. The bot reads your note.

Change what each bot asks about in its settings:

- **Ask me before**: the actions that need your OK.
- **Always allow**: actions that never ask. For example, `@self-email` lets a bot email only you.
- **Smart auto-approve**: free rules, plus an optional quick check that explains why it's asking.

Approval rules are a safety net, not a wall. Give each bot only what it needs. See [Security](security.md).
