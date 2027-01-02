# Chats and approvals

## Chatting with a bot

Open a bot from **Conversations** or the sidebar and type. While it works, the **live trace** shows each step: files it reads, commands it runs, pages it opens. The label at the top says what it's doing right now, and the reply appears as it is written. (ChatGPT, Gemini, Grok and local model bots still show theirs once it's finished.)

- **3D work** ends with a **Result** under the reply: the last picture the bot took in the app, with other angles if it took them. Click one to look through every picture from that job. A finished model is there too, as a [3D view you can turn](3d-studio.md#look-at-a-3d-model).
- **New chat** starts fresh. The bot keeps its memory.
- **Threads** keep separate topics apart in one bot.
- **Attach files** with the paperclip, by pasting, or by dropping them on the chat. You can attach up to 10 files of up to 20 MB each.
- **Rewind** takes a chat back to an earlier point.
- The **mic** button lets you dictate (see below), and **live mode** (the wave button) lets you talk with a bot like on a call (see below). Both need HTTPS.

### Dictating a message

Press the **mic** and talk. The sound wave moves with your voice, and your words appear in the message box as you speak. They may change a little as Nimbus hears more of the sentence. Anything you had already typed stays, and the new words go in where your cursor was.

- **✓** (or **Enter**) stops and keeps the text, so you can check it before sending.
- **✕** (or **Esc**) cancels and puts the box back as it was.
- Opening another chat or page also turns the microphone off. The words so far stay in the first chat's message box.

One dictation can last up to 5 minutes. Your voice is turned into text on your own Nimbus server. Only if speech recognition isn't running there does Nimbus use your browser's own, which may send the sound to the browser's maker; it tells you when that happens.

Choose the **speech engine** and the language it listens for under **Settings → Dictation**. **Whisper** is the standard one. **Parakeet**, if it's installed on your server, is faster and more accurate on clear speech; Whisper steps in when it misses something, such as with other people talking nearby.

More options in the same place:

- **Live words** shows your words as you say them, using a streaming model that only listens to the new sound. The speech engine you chose still writes the final text after each pause. English only, and it has to be installed on the server first.
- **Your words** is a list of names and terms that get misheard, one on each line. Near misses are corrected too: with *Proxmox* in the list, "proxmux" becomes Proxmox. If something is heard as quite different words, list those after a colon, such as `Kubernetes: cooper netties`.
- **Leave out "um" and "uh"** drops the sounds between words. It's on to begin with.
- **Clean up with AI** lets a model fix punctuation and self-corrections ("at two, no, at three") when you finish. It takes a few seconds; press **✓** again to skip it. The text goes to Claude, or to your own model host if only local models are allowed. The sound is never sent.

If nothing happens, check that your browser or phone allows Nimbus to use the microphone.

### While a bot is working

Each bot works on one task at a time. Further messages wait in a queue.

To change what it's doing **now**, press **Send now** under the waiting message, or send with **Ctrl+Enter** (**⌘ Enter** on a Mac). The bot reads it after the step it's on, and one reply covers both. This works for Claude bots; others take the message when the task is done, as do commands like `/compact`.

### If Nimbus restarts in the middle of a task

The bot picks the task up in the same conversation. It's told which steps finished, and to check first whether the step that was running took effect, so nothing is sent, paid or deleted twice. Work still waiting for your approval asks again.

Some tasks wait for you instead, with a **Continue** button on the card: ones stopped more than 6 hours ago, ones cut off twice already, and ones where the conversation wasn't saved. To always decide yourself, change **Tasks cut off by a restart** under **Settings → Chats and limits**.


## Live mode

Press the **wave** button in a bot's chat and just talk. Nimbus keeps listening the whole time, so there is nothing to press between turns.

- **Interrupt whenever you like.** The voice goes quiet as soon as you speak and stops when you say something. An "mm-hmm" doesn't stop it.
- **Take your time.** If you pause in the middle of a sentence, the bot waits for the rest. It also stays out of it when you're talking to someone else.
- **Ask for real work.** "Check last night's backups" goes to the bot, which works in the chat with its usual tools while you keep talking. Add to it, stop it, or ask how it's going. You hear the result when it's done.
- **Show it something.** 📷 turns on the camera and 🖥 shares your screen (computers only). A picture goes along with what you say. Turn on 👁 to let the bot speak up when the picture changes, for example while you fix something.
- **–** makes the call small, so you can use Nimbus while you talk.

Risky steps still wait for you to press **Approve**. Saying "yes" isn't enough. What you both say is saved in the chat.

A small, fast model does the talking (Claude Haiku, or your own model for Local bots), and the bot's own model does the work. Your voice is turned into text on your Nimbus server. The text and any pictures go to the model. Live mode uses some of your Claude plan, more with 👁 on. Headphones help if the bot keeps hearing itself.

## Sounds

Nimbus plays short, soft sounds that belong together: rising when something starts or turns on, falling when it ends or turns off.

- **Live calls**: calling, starting, ending or losing a call, mute, camera and screen, a task handed over or finished, and a soft pulse while the bot thinks. You also hear when a bot looks at your PC, takes control of it, and is done with it. The call shows the same in words.
- **Finished replies**: a light note in the chat you have open, a fuller one when another chat finishes, and one for pictures, videos and models from the 3D Studio queue. Automations stay silent.
- **Needs you**: a bot waits for you, or something you asked for failed.
- **Small touches**: sending a message, and dictation going on and off.

Turn each group on or off, set the volume and try every sound under **Settings → Sounds**. It's set for each device. Browsers stay silent until you've clicked or typed on the page once.

## Floating windows

Open Projects, Code, Files, Images, Assets, 3D Studio, Automations, Memory, Help or any chat in its own window. It's a real window, so you can drag it anywhere, including to another monitor, and minimize or maximize it like any other.

- **Open one**: point at it in the sidebar and click the window icon. In a chat, use the same icon at the top, or press **Ctrl+Alt+O**. Right-clicking a bot or thread has it too. The first time, your browser may ask you to allow pop-ups for Nimbus.
- **The bar at the bottom** of Nimbus lists your windows. Click one to bring it to the front. A green dot means the bot is working.
- **Dock inside Nimbus**: the arrow in the bar puts a window inside the Nimbus page. There you drag its title bar or edges, double-click the title bar to fill the page, and minimize it to the bar. The arrow in its title bar moves it back out.
- **In the Windows app** each one has its own taskbar button and stays open when you close the main window to the tray. An app update waits until you close them.
- **On a phone or tablet** windows open inside Nimbus and the icon always shows. On a phone a window fills the screen; minimize it to get back.

You can have up to 10 at once. Nimbus remembers where each one was. After you restart the browser, separate windows wait in the bar: click one to open it again. Keep the main Nimbus page open while you use them; without it they only update every few seconds.

## Usage strip

The strip along the bottom of every screen shows how much of your Claude plan you've used and how much is left: the 5-hour limit, the weekly limit, and any separate weekly limit for a model. In a bot's chat it also names the bot's model. It turns amber at 70% used and red at 90%. Click it for details. **Settings → Usage** shows each limit with its exact reset time.

ChatGPT, Google and Grok plans show here too once you've signed in to them in Settings. In a ChatGPT, Gemini or Grok bot's chat, the strip leads with that plan's limits; the others shrink to one entry each, showing whichever limit is closest to running out.

With a Claude token pasted in Settings, the numbers come from your bots' own replies, so they update whenever a bot answers and show their age when none has for a while. Bots that run outside the sandbox don't update them. To keep the strip current all the time, use **Settings → Usage → Sign in for live usage**: Nimbus then checks about once a minute while it's open. That sign-in is kept apart from your bots and only reads your usage. With the server's own Claude login they refresh about once a minute.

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
