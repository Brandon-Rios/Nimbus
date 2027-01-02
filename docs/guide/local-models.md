# Run a model on your own computer

A **local model host** is an app that runs AI models on a computer you own, such as a PC with a good graphics card. Bots that use it are free to run, and nothing leaves your network.

Nimbus works with the common ones:

| App | Version | Port |
|---|---|---|
| **Ollama** | 0.14 or newer | 11434 |
| **LM Studio** | 0.4.1 or newer | 1234 |
| **llama.cpp** (`llama-server`) | builds from 2026 | 8080 |
| **vLLM** | recent releases | 8000 |
| **Strata** | any | 8080 |
| **PolyStrata** | any | 8080 |
| **LiteLLM** | any | 4000 |

Any other server works too if it has Anthropic's API (`/v1/models` and `/v1/messages`).

## Set it up from Nimbus

Open **Settings → Local model host → Set up a model**. Pick **Ollama**, **llama.cpp**, **Strata**, **PolyStrata** or **vLLM**, then pick **This server** or a linked Windows PC.

Nimbus reads the graphics card, memory and free disk, and recommends a model that can use tools with at least 32K context. Press **Set up**. On a linked PC, that PC asks you to allow the install. Nimbus downloads the app and the model, starts the host on the network, tests it and saves it.

- **Ollama**, **llama.cpp**, **Strata** and **PolyStrata** can be installed this way.
- **vLLM** is not installed for you. Copy the command Nimbus writes, start it on the GPU machine, then press **I've started it**.
- After setup, **Start host** and **Stop host** work for the host Nimbus started, on this server or the linked PC.

You can still connect a host you started yourself, below.

## 1. Set up your app

Each app needs to do two things. It must **listen on the network**, so Nimbus can reach it from another computer. It must also give the model **enough context**: bots need at least 32K tokens (32768), because their instructions and tools take up a lot of room.

### Ollama

1. Set two environment variables, then restart Ollama:
   - `OLLAMA_HOST=0.0.0.0`
   - `OLLAMA_CONTEXT_LENGTH=32768`
2. Download a model that can use tools, for example: `ollama pull qwen3-coder`

On Windows, set the variables in **System → Environment variables**, then quit Ollama from the tray and start it again.

### LM Studio

1. Open the **Developer** tab and start the server.
2. Turn on **Serve on Local Network**.
3. Load a model, and set its **context length** to 32768 or more.

### llama.cpp

Start the server with your model, listening on the network, with enough context and tool support:

```bash
llama-server -m your-model.gguf --host 0.0.0.0 -c 32768 --jinja
```

#### Ajax on a Windows PC

[Ajax](https://data.pewdiepie.com) is a 9B model made for using tools. It needs llama.cpp, an adapter file and a changed chat template: with its own template, every bot fails with an error 500. [`tools/ajax-setup.ps1`](../../tools/ajax-setup.ps1) sets all of that up. Copy it to the PC and run it there with your Nimbus server's address:

```powershell
powershell -ExecutionPolicy Bypass -File ajax-setup.ps1 -NimbusIp 10.0.0.20
```

Bots with their own computer connect from the machine that runs those computers, so add its address too: `-NimbusIp 10.0.0.20,10.0.0.30`. Then start `start-ajax.bat` in `%LOCALAPPDATA%\Ajax`. To find the fastest settings for your card with a 64K context, run [`tools/ajax-tune.ps1`](../../tools/ajax-tune.ps1) the same way with `-Context 65536`. Ajax's refusals were removed by its makers, so be careful with what you let its bots do.

### vLLM

```bash
vllm serve <model> --host 0.0.0.0 --max-model-len 32768
```

### Strata

On Windows, clone [Strata](https://github.com/Niko1221/Strata) and run `START-HERE.bat`. Make it listen on the network if Nimbus is on another computer.

### PolyStrata and LiteLLM

Make them listen on the network. If you set an API key, you'll paste it into Nimbus in the next step.

## 2. Connect it to Nimbus

1. Open **Settings → Local model host**. Nimbus scans your network and lists what it finds, such as **Ollama 10.0.0.50:11434**. If yours isn't listed, type its address.
2. If the host shows **needs a key**, paste the API key from the host's settings.
3. Press **Test connection**. Nimbus checks, in order:
   - ✓ It can reach the host, and which app and version it is
   - ✓ The host has Anthropic's API, and accepts the key
   - ✓ A model is available
   - ✓ The context is big enough (a **!** means it works but is too small)
   - ✓ The model replied to a short test message

   If a step fails, Nimbus says what to fix for your app.
4. Press **Save and use**.

When Nimbus finds a host on your network that isn't connected yet, **Home** offers to set it up. A host marked **needs an update** is too old to have Anthropic's API; update the app.

## 3. Use it for a bot

Open a bot's settings and set **Provider** to **Local model host**. Then pick a model. Bots set to Claude stay on Claude.

If the host goes down, Local bots (unless [Local models only](#local-models-only) is on) fall back to your Claude account, so they never get stuck. Nimbus checks the host every minute and switches back as soon as it answers.

Nimbus tells the bot how much context the model really has, when the host reports it. Long chats are then compacted before they overflow. The **Auto-compact** percentage in Server settings doesn’t apply to models under 200K.

**Pick a model that can use tools.** Bots read files, run commands and search, and they do all of that through tools. Coding models such as Qwen3-Coder, GLM or gpt-oss work well. Small chat-only models may answer but can't do the work.

**Skills work on local models too.** Bots get the skills saved in Nimbus and those of the plugins you install, whichever model they use. Bots with their own computer get a copy with each message; a skill over 5 MB is left out. Smaller models follow skills less exactly, so name the skill you want in your message.

**Web pages and search.** Local bots can read web pages and use the **Browser** plugin. Claude Code's own web search needs a host that provides one; llama.cpp doesn't, so bots on it don't get that tool. Install **Brave Search** under **Plugins** for those.

### Change the model's settings

Open **Settings → Local model host → Model settings**. The settings apply to every local bot from its next message. An empty box means the default.

| Setting | What it does |
|---|---|
| **Thinking** | **Off** skips the reasoning before an answer, which is faster. **Limited** caps it at a number of tokens. Some models always think, and some hosts ignore the cap. |
| **Temperature**, **Top P**, **Top K** | How varied the answers are. Lower values are steadier, which suits tools and code. |
| **Context limit** | Uses less context than the host has, so long chats are compacted sooner. It can't go above what the host loaded. |
| **Longest reply** | The most tokens one reply may use, up to half the context. |

The model's full context and its GPU use are fixed when the host starts the model, so change those in the host (see step 1). For Ajax, that is `start-ajax.bat`. **Live voice** never uses limited thinking, and Nimbus's own helpers, such as image tags, don't use these settings.

### Switch the model on PolyStrata

PolyStrata keeps one model in memory, and every bot on that host uses it. The model menu next to the message box lists all your installed models under **Local**. Pick one marked **not loaded** and Nimbus loads it, then sets the bot to it. You can also open **Settings → Local model host**, pick another under **Model on the host** and press **Switch**. The list shows the models installed in PolyStrata.

- Running replies finish first, then the new model loads. That can take a few minutes. If the switch fails, Nimbus shows what PolyStrata said.
- Bots that were set to the old model move to the new one.
- To add a model to the list, install it in PolyStrata: `START-HERE.bat --setup`, or `START-HERE.bat --custom-gguf <file>` for a GGUF you already have.

To give bots on the same host different models, add `"switch_on_request": true` to the PolyStrata run config you start with, then restart PolyStrata. It then loads whichever model a bot asks for, and all of them appear in the bot's model list. Each change of model makes the next reply wait for it to load.

## Local models only

Turn on **Settings → Local model host → Local models only** and Nimbus uses no cloud model at all. You don't need a Claude account, plan or sign-in. Nimbus still uses the free Claude Code program to run your bots' tools, pointed at your own host.

While it's on:

- Your Claude, ChatGPT and Gemini bots move to your local host. They go back to what they were when you turn it off, unless you gave them a local model in the meantime.
- If your host is down, bots stop and say so. They never fall back to Claude.
- Automatic learning and image tags run on your local model. Image tags need a model that can see; Nimbus tests that first and leaves them off if it can't.
- **Smart auto-approve** sends you every command its rules can't decide. You can let your local model decide, but small models make mistakes.
- Making images is off, because it uses ChatGPT.
- A host on a public internet address isn't used, and neither are Ollama's cloud models (names ending in `-cloud`).

What it doesn't do: it doesn't take your bots offline. They can still open websites and use the plugins you connect, and Nimbus still checks GitHub for updates unless you turn that off. Claude Code's own web search may not work, because it needs a host that provides one. If your host is LiteLLM or another gateway, make sure it isn't passing requests on to a cloud model; Nimbus can't see that.

During setup, choose local models only when asked, or set `NIMBUS_LOCAL_ONLY=1`.

## Live monitor

For hosts with a `/metrics` page, such as PolyStrata, **Settings → Local model host** shows the host live: what it's doing, its speed in tokens per second, GPU, VRAM, temperature, CPU, RAM and recent requests. **Full monitor ↗** opens the host's own page.

## If it doesn't work

| What you see | What to do |
|---|---|
| Can't reach the host | Check the app is running and listening on the network (see step 1), and that the computer's firewall allows the port. |
| Too old / needs an update | Update the app to the version in the table above. |
| Turned down the API key | Copy the key again from the host's settings and paste it. |
| No models are available | Download or load a model in the app. |
| Context too small | Raise it to 32768 or more (see step 1). Bots forget things or stop early with less. |
| "Autocompact is thrashing" | The context is too small for the task. Bots use about 12K for their own instructions. Under 48K they go without Claude Code's largest extras (sub-agents, workflows, timers), read big files in parts and compact often: start a new thread for each job, or use 65536 if the model fits. |
| No reply within 2 minutes | The model may still be loading; try again in a minute. |
| A bot with its own computer waits and never answers | The model PC's firewall must also allow the machine that runs the bots' computers. |
| The bot answers but never does anything | The model can't use tools. Pick a coding model, and on llama.cpp add `--jinja`. |

### Start and stop PolyStrata on Windows

1. On the model PC, install the current Nimbus desktop app, choose Client and link the PC. Keep Nimbus running in the tray with PC access on.
2. In the Nimbus app on that PC, open **Settings → Your PC** and press **Choose…** next to PolyStrata launcher. Choose the local shortcut, batch file or executable you normally run. For a custom command, save a Windows shortcut with your arguments first. Approving the launcher lets signed-in Nimbus users start and stop that program. You can disable this in the same tray menu.
3. Use the model PC’s LAN IP or Windows computer name in the saved model address. Close any manually started model first. In **Settings → Local model host**, select the linked PC and choose **Start host**. Allow 30 seconds for PC changes to appear and a few minutes for the model to load.
4. **Stop host** ends the managed launcher and its child processes, interrupting active requests. Windows stays on. Other model hosts or Claude may still be used according to your fallback settings.

Choose a launcher that runs the model directly. A shortcut that only sends commands to an existing app or service cannot give Nimbus control over that process.
