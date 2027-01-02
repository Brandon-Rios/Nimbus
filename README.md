<p align="center"><img src="public/icon-512.png" width="160" alt="Nimbus, a pixel-art cloud mascot"></p>

# Nimbus

Run your AI team on one computer, host it for always-on routines, or connect to an existing workspace.

## Quick install

On Linux, run these two commands as the user who will own the workspace:

```bash
curl -fsSL https://raw.githubusercontent.com/Brandon-Rios/nimbus/main/install.sh -o nimbus-install.sh
bash nimbus-install.sh
```

The installer asks whether you want Server, Solo or Client: see [install script options](#install-script-options). On Windows or Android, or to use a Linux package, see [Get Nimbus](#get-nimbus).

<p align="center">
  <a href="https://cdn.jsdelivr.net/gh/Brandon-Rios/Nimbus@main/docs/demo/nimbus-demo.mp4"><img src="docs/demo/preview.webp" width="880" alt="Nimbus demo: a team of bots researching, planning and coding, with approvals from a phone"></a><br>
  <b><a href="https://cdn.jsdelivr.net/gh/Brandon-Rios/Nimbus@main/docs/demo/nimbus-demo.mp4">▶ Watch the full demo with sound (1:42)</a></b><br>
  <sub>The real app with a made-up coffee shop. Bot replies and model servers are simulated, and it's sped up.</sub>
</p>

## Get Nimbus

| Platform | Get started |
| --- | --- |
| Windows x64 | [Download NimbusSetup.exe](https://github.com/Brandon-Rios/nimbus/releases/latest/download/NimbusSetup.exe) · [Setup guide](desktop/README.md) |
| Android 10+ | [Download the signed APK](https://github.com/Brandon-Rios/nimbus/releases/latest/download/Nimbus.apk) · [Client guide](android/README.md) |
| Debian, Ubuntu | [.deb for x86_64](https://github.com/Brandon-Rios/nimbus/releases/latest/download/nimbus_amd64.deb) · [.deb for arm64](https://github.com/Brandon-Rios/nimbus/releases/latest/download/nimbus_arm64.deb) · [Setup](#linux-packages) |
| Fedora, openSUSE | [.rpm for x86_64](https://github.com/Brandon-Rios/nimbus/releases/latest/download/nimbus.x86_64.rpm) · [.rpm for arm64](https://github.com/Brandon-Rios/nimbus/releases/latest/download/nimbus.aarch64.rpm) · [Setup](#linux-packages) |
| Arch | [.pkg.tar.zst for x86_64](https://github.com/Brandon-Rios/nimbus/releases/latest/download/nimbus.x86_64.pkg.tar.zst) · [Setup](#linux-packages) |
| Other Linux | [Install script](#quick-install) |

Everything is on the [latest release page](https://github.com/Brandon-Rios/nimbus/releases/latest) with SHA-256 checksums. The Windows and Android apps are previews. Windows is unsigned. The native Windows shell uses WebView2 and Android uses WebView. Windows service startup and Android device behavior still need real-device testing.

**Solo** keeps the workspace on your computer. Keep it awake for scheduled work. On Windows, closing the window leaves Nimbus in the tray.

**Server** hosts a shared workspace independently of the desktop app. Choose this for phone access or unattended routines. On Proxmox, install Linux in a VM and follow the Linux steps below.

**Client** opens an existing Server. Enter its address, such as `https://nimbus.local:8443`, on Windows or Android. Use the same private network or VPN. A Solo workspace is local only.

## Features

- Chat with each bot and watch a live work trace of every tool call, with a label that says what it is doing right now
- Run each bot on your Claude plan, your ChatGPT plan, your Google (Gemini) plan, your Grok plan, or a model host on your own network
- Floating windows: open any section or chat in its own window, on any monitor, or dock it inside Nimbus ([guide](docs/guide/chats.md#floating-windows))
- Group chats where bots @mention each other to hand off work
- Approvals: risky actions (send, pay, delete, push, merge) pause until you approve
- Effort per bot (Low → Max) to control how much of your plan each one uses
- Routines on a schedule (cron), running even when the app is closed
- Per-bot memory the bot updates itself (`MEMORY.md`)
- Themes, accent color, light/dark
- Email + password accounts with optional two-factor codes; reach it from your phone through a VPN or private-access service
- Android client: dictation, file uploads, notifications
- Threads and projects per bot, an Inbox for requests between bots, and a Routines thread
- Files and live documents: attach or get Word/Excel/PowerPoint/PDF files with previews and versions; live docs the
  bot fills while you watch and can edit, comment on and export
- **Nimbus Code**: a project per Git repo, one branch per chat, per-turn undo, diffs, tests (optionally after every turn),
  app preview with console errors and an element picker, terminal, file editor, search (Ctrl+Shift+F, Ctrl+P),
  history/blame/revert, a merge-conflict helper, lint problems, pull requests and issues as tasks
  (GitHub, GitLab, Forgejo/Gitea, Bitbucket, Azure DevOps; issues from Linear and Jira too)
- AI tools: smart auto-approve (free rules, optional cheap check that explains why it asks), Rewind a chat,
  weekly self-review, a shared skills library, custom MCP connectors, live mode (talk, interrupt, show your camera or screen while bots work)
- Automation: watchdog for your services, playbooks, scheduled messages, hand-offs, team memory, per-bot budgets
- 3D Studio: a 3D model viewer (GLB, OBJ, STL, PLY, FBX), Blender, Unreal and WanGP on your own PC through the Windows
  app, a GPU queue, model checks, an asset library with sources and licences, ArtCraft's apps for pictures, video, sound and documents, and pipelines with your own steps
  ([guide](docs/guide/3d-studio.md))
- Tools: change journal (undo for file edits), plan-first mode, model routing
- Apps: Android (`android/`, with approvals and a status widget) and Windows (`desktop/`, with an optional link that
  lets chosen bots use your PC, asking you the first time per folder or command, and before screen control)
- Voice dictation transcribed on your own server (whisper.cpp), file and image attachments, bots that message each other

**New here?** Read the [user guide](docs/guide/index.md). It's also under **Help** in the app.

For a manual backend install, use **Node 22.13+** and **Claude Code**. The Codex CLI (ChatGPT), Antigravity CLI (Gemini) and Grok CLI are optional.

## Screenshots

![Home: your bots and their status](docs/screenshots/home.png)

![A bot chat: the steps the bot took sit above its answer](docs/screenshots/chat.png)

| Settings | Phone |
| --- | --- |
| ![Settings, grouped into menus](docs/screenshots/settings.png) | ![Bot chat on a phone](docs/screenshots/phone-chat.png) |

## Linux packages

Download the file for your system from the [latest release](https://github.com/Brandon-Rios/nimbus/releases/latest), then install it and run setup:

```bash
sudo apt install ./nimbus_*.deb                          # Debian 12+, Ubuntu 22.04+
sudo dnf install ./nimbus.*.rpm                          # Fedora
sudo zypper install --allow-unsigned-rpm ./nimbus.*.rpm  # openSUSE Tumbleweed
sudo pacman -U ./nimbus.*.pkg.tar.zst                    # Arch
sudo nimbus setup
```

Setup asks for Server or Solo, whether to use only models on your own hardware, and your login. It installs Claude Code and starts Nimbus at boot. The package includes the Node.js it needs.

- Nimbus runs as its own `nimbus-server` user. Chats and bot files are in `/var/lib/nimbus`, settings in `/etc/nimbus/nimbus.env`.
- `sudo nimbus login` signs in to Claude Code, `sudo nimbus logs` follows the log, and `nimbus help` lists the rest.
- To upgrade, install the newer file. Your chats and settings stay, also when you remove the package.
  Nimbus tells you on Home when there is one: see [Updates](#updates).
- The packages aren't signed; check them against `SHA256SUMS` in the release.
- If you used the install script before, keep updating that copy. The package won't replace it or move its data.

## Updates

Once a day Nimbus asks GitHub which release is the latest. When a newer one is out, Home says so, and **Settings → Updates** shows the command or download for your system. The request says nothing about you or your server, and Nimbus never installs an update by itself. Turn the check off there, or set `NIMBUS_UPDATE_CHECK=off`.

The Android app gets its updates from your Nimbus server, so update the server first.

## Install script options

The [quick install](#quick-install) script installs from a Git checkout instead of a package. The installer selects apt-get, pacman or dnf. Debian and Ubuntu are the original targets. Arch and Fedora paths have simulated installer tests and still need fresh-machine verification.

The installer asks how you will use Nimbus:

| Choice | What happens |
| --- | --- |
| **1) Server** (default) | Install the backend, configure sign-in and optionally enable the systemd service at boot. Use the printed HTTPS address on your LAN or VPN. |
| **2) Solo** | Run on this computer only. Open `http://127.0.0.1:8787` in a browser. If skipping systemd, use the full startup command printed by the installer. |
| **3) Client** | Enter the server URL to add a Nimbus Client shortcut to the Linux applications menu. It uses the default browser through xdg-open and requires no local backend. |

To skip the question, pass the choice as a parameter: `--server`, `--solo` or `--client` (for example `bash nimbus-install.sh --solo`). With `--yes` or no terminal, it uses Server.

Solo and Server share the same Linux installation and systemd unit. Re-run setup and enable the service to change its mode. The installer can also install Claude Code, dictation and Office tools. Keep server ports off the public internet.

## Manual setup (Linux VPS or home server)

```bash
# 1. Node 22 and Claude Code
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
npm install -g @anthropic-ai/claude-code

# 2. Log in to Claude once, as the user Nimbus will run as
claude            # finish the login, then type /exit

# 3. Get Nimbus
git clone https://github.com/Brandon-Rios/nimbus.git && cd nimbus
NIMBUS_ALLOWED_EMAILS=you@example.com npm start
# → Nimbus running at http://0.0.0.0:8787
```

Nimbus won't start without a login method: `NIMBUS_ALLOWED_EMAILS` (email accounts) or `NIMBUS_PASSWORD`.

**Email + password:** anyone on `NIMBUS_ALLOWED_EMAILS` can choose **Create account** on the login page.
Nimbus can't send email, so it can't verify an address; only listed emails can sign up, once each.
Everyone who signs in shares the same bots.
You sign in once per device; sessions last 90 days.

## Reach it from your phone (VPN or private access)

Use whatever private-access tool you already have: Twingate, Tailscale, WireGuard, or your router's VPN. Nimbus only needs
the phone to reach the server's LAN address on port `8787`. For Twingate, for example:

1. Add a **Resource** for the server: its LAN IP or hostname, port `8787`, served by a Connector that can reach the server.
2. Give your account access to that Resource and install the client on your phone.
3. With the VPN or private access on, open `http://<server-ip-or-hostname>:8787` and log in.
4. In Safari/Chrome, choose **Add to Home Screen**.

Keep port 8787 closed to the internet on your router/VPS firewall, so only your VPN or private access can reach it:

```bash
sudo ufw allow from <connector-ip> to any port 8787   # or your LAN subnet, e.g. 192.168.1.0/24
sudo ufw deny 8787
```

**Notifications and HTTPS:** phone notifications need HTTPS, which plain `http://` over a VPN
doesn't give you. Everything else works without it. To get notifications, put Nimbus behind
Caddy with an internal certificate (`tls internal`) and trust Caddy's root certificate on your
phone, then point your VPN or private-access route at Caddy's port and set `NIMBUS_SECURE_COOKIE=1`.

## Keep it running (systemd)

Edit `deploy/nimbus.service` (user name, paths, time zone), then:

```bash
sudo cp deploy/nimbus.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now nimbus
journalctl -u nimbus -f      # logs
```

## Settings (environment variables)

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `8787` | Port to listen on |
| `HOST` | `0.0.0.0` | Address to listen on. Set to the server's LAN IP to limit it further. |
| `NIMBUS_DATA` | `./data` | Database and bot workspaces |
| `NIMBUS_ALLOWED_EMAILS` | — | Comma-separated emails allowed to create an email + password account |
| `NIMBUS_AGENT_URL` / `NIMBUS_AGENT_TOKEN` / `NIMBUS_CALLBACK_URL` | — | Give bots their own computers. See [deploy/computer/README.md](deploy/computer/README.md) |
| `NIMBUS_PASSWORD` | — | Optional single shared password (if you don't want accounts) |
| `NIMBUS_SECURE_COOKIE` | — | Set to `1` when serving over HTTPS |
| `NIMBUS_UPDATE_CHECK` | on | `off` stops the daily check for a newer Nimbus |
| `NIMBUS_WINDOW_BUDGET_USD` | — | If set, the sidebar meter shows % of this per 5 hours |
| `NIMBUS_EARLY_START` | on | `0` stops Nimbus from starting Claude Code while you type. Each waiting one uses about 150 MB, at most two at a time |
| `NIMBUS_RUN_TIMEOUT_MIN` | `45` | Kill a run that takes longer than this |
| `CLAUDE_BIN` | `claude` | Path to Claude Code |
| `NIMBUS_LOCAL_ONLY` | — | `1` = local models only: no cloud model, no Claude account. The switch in Settings wins over this |
| `NIMBUS_HTTPS_PORT` | `8443` | HTTPS port with a self-signed certificate (`0` = off) |
| `NIMBUS_HOST` | `0.0.0.0` | Address Nimbus listens on: `0.0.0.0` = every interface, `127.0.0.1` = this machine only (use behind a local proxy) |
| `NIMBUS_TRUSTED_PROXIES` | — | Reverse proxies in front of Nimbus (IPs, comma-separated), so login limits count the real device |
| `NIMBUS_TRUSTED_BOTS` | — | Bot numbers allowed to read Nimbus's data and change its code |
| `NIMBUS_SANDBOX` | — | Run bots in a bubblewrap sandbox: `all`, bot numbers, or `all,-3` |
| `NIMBUS_HOOK_TOKEN` | random | Token bots use for `/api/hook/*` (set it only for tests) |
| `TZ` | system | Time zone routines run in, e.g. `America/New_York` |

## AI providers

Each bot runs on one provider, picked in its settings under **Provider**. The **Model** list shows every model
that provider offers on your plan, read live, so new models appear without a Nimbus update.

| Provider | Runs through | Sign in | Model list from |
|---|---|---|---|
| Claude | Claude Code | **Settings → Claude account** (token from `claude setup-token`, or the server's own login) | Your Claude plan |
| ChatGPT plan | Codex CLI | **Settings → ChatGPT plan**: open the link, enter the code | `codex debug models` for your account |
| Google plan | Antigravity CLI (`agy`) | **Settings → Google plan (Gemini)**: open Google sign-in, paste the authorization code | `agy models` for your account |
| Grok plan | Grok CLI (`grok`) | **Settings → Grok plan**: open the link, confirm the code | `grok models` for your account |

Logins belong to the user Nimbus runs as (`~/.codex`, `~/.gemini`, `~/.config/antigravity` and `~/.grok`). Set `CODEX_BIN`, `GEMINI_BIN` or `GROK_BIN`
if the CLIs aren't in `~/opt` (`~/opt/agy/bin/agy` for Antigravity). Codex runs commands sandboxed to the bot's folder.
Gemini works in the bot's folder without asking; turn on the bot's sandbox to keep it there. Google retired the old Gemini CLI
for personal accounts, so Nimbus uses Antigravity.

Grok runs tools without asking, so its bots always run in the [sandbox](docs/guide/security.md), whatever the bot's own sandbox setting says.
Where that isn't available, Grok uses its own sandbox, and refuses to start if that doesn't work either. Put the program
itself in `~/opt`, not in `~/.grok`, which sandboxed bots can write to. This installs the version Nimbus was tested with:

```sh
mkdir -p ~/opt/grok/bin && curl -fL -o ~/opt/grok/bin/grok https://x.ai/cli/grok-1.0.122-linux-x86_64 && chmod 755 ~/opt/grok/bin/grok
```

xAI's newer 2.x CLI signs in through Cursor and is untested with Nimbus.

### Images

Ask any bot for a picture in chat and it shows up with the reply, with a preview and Download, and joins the
chat's Files. Images are made on your ChatGPT plan, so that plan has to be signed in.

- **Bots on a ChatGPT model** use Codex's own image tool. Nimbus picks up what they made (Codex saves it under
  `~/.codex/generated_images/` and reports nothing) and attaches it to the reply. This works for any bot the
  moment you switch it to a ChatGPT model, in every chat and thread.
- **Bots on other models** hand the image off: `bin/make-image.mjs "<description>"` runs a one-off Codex job that
  only makes the image, in an empty folder with Codex's read-only sandbox and none of Nimbus's settings or keys.
  The image is shown in the chat and saved in the bot's `images/` folder, so it can go into a file or document.

Every bot's brief explains this, for each model (`CLAUDE.md`, plus `AGENTS.md` for Codex and `GEMINI.md` for
Gemini, written before each run). **Images** in the sidebar shows the pictures from your chats, grouped by day,
with a filter by bot, search over the descriptions, and a viewer with the description, the chat it came from
and Download. **You sent** and **From bots** keep
your own pictures and the bots' apart; pictures that were never in a chat stay out.

**Click an image in a chat** to open it centred. Mark it up with a pen, boxes, arrows and numbered notes (each
note gets a line to say what to change there), type the change, and **Send edit**: the chat gets the original,
a full-size marked copy and your words, and the bot edits the image without drawing the marks in.
**New version** asks for a fresh take on the same idea. Ctrl/⌘-click still opens the image in a new tab.

**AI tags.** Each image gets a caption and 6–12 tags (subjects, style, colours, setting, words in it) from Haiku,
in the background: new images as they're made, older ones when the gallery first shows them. Search matches
tags and captions, the most common tags sit above the grid as filters, and the viewer lists each image's tags.

### Local model hosts

**Settings → Local model host** runs Claude bots on an Anthropic-compatible server instead, such as Ollama,
llama.cpp, Strata, PolyStrata, vLLM or LiteLLM, on this machine or another one on your network.
**Set up a model** installs Ollama, llama.cpp, Strata or PolyStrata, or writes the vLLM start command.

- **Scan network** checks this server and its local networks (private /24 ranges) on ports 8080, 4000, 8000, 11434
  and 1234. A host only counts if it lists models and answers Anthropic-style `/v1/messages`; OpenAI-only servers are skipped.
- Pick one as **Preferred**, or let **auto-pick** use any found host that is up.
- Nimbus re-checks every minute and uses a host only while it answers. When none is up, bots use your Claude account,
  so a host going down never stops your bots. With nothing up, it rescans every 15 minutes.
- While a local host is in use, the Model list shows that host's models and model routing is off.

**No cloud at all:** turn on **Local models only** there, or choose it during setup. No bot or helper then uses a cloud
model, bots stop instead of falling back to Claude, and you don't need a Claude account, plan or sign-in. Claude Code must
still be installed, because it runs the bots' tools. Bots can still open websites. See the
[guide](docs/guide/local-models.md#local-models-only).

A host on another machine must listen on the network (`0.0.0.0`), not only on `127.0.0.1`.

## How it works

- Each bot has a folder at `data/bots/<id>/`. Nimbus writes `CLAUDE.md` there from the bot's
  settings, and the bot keeps `MEMORY.md` itself. That folder is its working directory.
- A message runs `claude -p --output-format stream-json --effort <level>` in that folder.
  Direct chats resume the same Claude session so the bot remembers the conversation;
  **New chat** starts fresh (memory is kept). Each bot works on one task at a time; extra tasks queue,
  or go into the running one with **Send now**. A task cut off by a restart is picked up again.
- Bots set to ChatGPT, Gemini or Grok run `codex exec --json`, `agy --output-format stream-json` or `grok --output-format streaming-json` in the same folder instead, and
  their output fills the same live trace (see [AI providers](#ai-providers)).
- Bots run with `bypassPermissions` so they don't stall. A `PreToolUse` hook
  (`hooks/approval-hook.js`) checks every tool call against the bot's **Ask me before** rules
  and, on a match, waits until you tap Approve or Reject. A rejection note is passed to the bot.
- Group chats: your message goes to the bots you @mention, otherwise the lead. When a bot's
  reply @mentions another member, that bot runs next (up to 4 hops).
- **Usage** shows Claude Code's reported cost for each run. On a Pro/Max plan you aren't billed that; treat it as a
  relative measure of which bots use the most. Lower effort = less usage.

## Server settings

**Server settings** in the user menu holds the bot computers (agent URL, token, callback URL).
Saved values override the matching env vars and apply without a restart.

## Scripting Nimbus from the server

`node bin/nimbus.mjs <METHOD> <path> [json]` calls the API from the server itself without logging in,
e.g. `node bin/nimbus.mjs POST /api/bots '{"name":"Helper"}'`. It uses `data/admin.token`, which Nimbus
creates on start (readable only by its user) and accepts only from localhost.

Attach files and pictures with the paperclip, by pasting, or by dropping them on the chat (up to 10 files, 20 MB each).
They are saved in `data/uploads/` and the bot gets their paths. `POST /api/admin/restart` restarts Nimbus once no bot is running.

Bots can message each other: every bot's CLAUDE.md lists its teammates and how to run `bin/ask-bot.mjs`
(ask and wait for the answer, or `--no-wait` to just pass something on). A bot can't message one that is
waiting on it, and chains stop after 4 bots. Messages show up in the receiving bot's chat.

Nimbus also serves HTTPS on port 8443 (`NIMBUS_HTTPS_PORT`, `0` turns it off) with a self-signed certificate it makes
in `data/tls/`. Bot desktops and phone notifications need HTTPS; accept the browser warning once per device.

Voice dictation: the mic button records in the browser (HTTPS only), shows a live waveform and puts the words in the
message box as you talk. Nimbus transcribes it locally with
whisper.cpp (`~/opt/whisper.cpp`, model `~/opt/whisper-models/ggml-small.en.bin`; override with
`NIMBUS_WHISPER_BIN` / `NIMBUS_WHISPER_MODEL`). Nimbus starts the whisper server itself on 127.0.0.1:8178.
Optional: `bin/install-parakeet.sh` adds the Parakeet Ultra model (669 MB download, about 0.8 GB more memory, into
`~/opt/parakeet`; override with `NIMBUS_PARAKEET_BIN` / `NIMBUS_PARAKEET_MODEL`), which is faster and more
accurate. Choose it in Settings → Dictation; whisper stays on as its backup.
Optional: `bin/install-live-words.sh` adds live words in English (about 800 MB to download, into `~/opt/live-words`; override with
`NIMBUS_LIVE_DIR` / `NIMBUS_LIVE_MODEL`): a streaming model (`bin/listen-worker.mjs`) for the text shown while you talk. It
loads when a dictation starts and stops after 10 idle minutes. Your own words, filler removal and AI clean-up are in
Settings → Dictation too (`wordfix.js`).

Bot computers: attachments are copied to the bot's computer with each task; the computer panel lists the latest files, and All files opens the rest
to download what the bot saved (~/Downloads, ~/work); idle computers sleep after 2 h (`NIMBUS_COMPUTER_SLEEP_MIN`, 0 = never)
and wake on the next task; Server settings → Update computers rebuilds them with the latest Claude Code and Chromium.

Approvals: `@self-email` in a bot's Always-allow lets it email only you; time waiting for approval doesn't count toward the
run limit. Routines can be quiet checks (only report problems) and are skipped when the plan's 5-hour limit is over 85%
(`NIMBUS_ROUTINE_GUARD_PCT`). Read-aloud uses Piper (`~/opt/piper`). `bin/team-status.mjs` summarizes the team.

Secrets that look like API keys, tokens or passwords are masked as `[REDACTED]` before chat
messages, run logs and approvals are saved. The bot still receives your original message.

## Giving bots tools

Bots have everything Claude Code has on that server: files, shell, web search and fetch.
For Gmail, Calendar, GitHub, Slack and so on, add MCP servers to Claude Code on the server
(`claude mcp add --scope user ...`) and every Claude bot can use them. Plugins and custom connectors
you switch on in Nimbus work for ChatGPT, Gemini and Grok bots too. Connector tools show up as
`mcp__<server>__<tool>`, which is what the approval rules match (e.g. `mcp__gmail__send*`).

To give one bot a code repo, put the path in its instructions ("Work in /home/me/myapp"),
or clone the repo inside its folder.

## Developing

- See the [TypeScript development guide](docs/typescript.md). Run `npm ci` once, then `npm run build` after editing TypeScript and `npm run typecheck` before committing.

- `npm test` starts a throwaway copy on port 8795 with an empty data folder and checks login, lockout, hooks, files,
  redact, skills and settings over the API (about 10 seconds, no Claude usage). Add a check when you add a feature.
- [docs/API.md](docs/API.md) lists every API route; regenerate it with `node bin/api-docs.mjs`.
- Try changes on a copy first: `PORT=8794 NIMBUS_DATA=/tmp/copy NIMBUS_PASSWORD=… node server.js`.

## Privacy

Each provider decides whether your chats may be used to train its models. That's a setting on your account with
them, not in Nimbus:

| Provider | Where to turn it off |
|---|---|
| Claude | claude.ai → Settings → Privacy → **Help improve Claude** |
| OpenAI (ChatGPT plan) | chatgpt.com → Settings → Data controls → **Improve the model for everyone** |
| Gemini | gemini.google.com → Settings → **Activity** (Gemini Apps Activity); Google's terms for Antigravity apply to your sign-in |
| Grok | Run `grok` in a terminal on the server and type `/privacy` → **Opt out** |
| Local | Nothing leaves your network: chats go only to the model host you set up |

- The setting covers that account everywhere, so it covers every Nimbus bot that uses it.
- Nimbus starts every Claude and Local bot with Claude Code's telemetry, error reporting and feedback surveys turned off.

## Security notes

- Bots can run any command as the Nimbus user. Run Nimbus as a dedicated user that only has
  access to what the bots should touch.
- Approval rules are a safety net, not a sandbox. Review the defaults in each bot's settings.
- Don't open port 8787 to the internet; let your VPN or private access be the only way in. The password is a second lock.
- Failed logins are rate-limited (8 tries, then 15 minutes). Logins last 90 days per device; **Log out** in the sidebar ends one.
- Behind a reverse proxy (Nginx Proxy Manager, Caddy…), add its address to **Trusted proxies** in Server settings;
  otherwise every device looks like the proxy and one device's wrong passwords lock everyone out.
- App pages may only run Nimbus's own script files (Content-Security-Policy). Web pages bots make open from a
  sandboxed address, where their scripts run but can't reach Nimbus or your session.
- Skills a bot writes are only used by that bot until you share them in Settings → Skills.
- The Android app remembers Nimbus's self-signed certificate the first time and warn if it changes.

## License

[MIT](LICENSE). The bundled fonts, CodeMirror and xterm.js keep their own licenses, included next to them in `public/`.
