# Bot computers

Gives each bot its own desktop: its own files, browser and saved sign-ins, which you can
watch and take over from Nimbus. Each one is a Docker container, so any Linux machine with
Docker can run them. Proxmox isn't needed.

```
Nimbus ──HTTP──▶ agent.mjs (helper, :8788) ──docker──▶ nimbus-bot-1, nimbus-bot-2, …
   ▲                                                       │ desktops on :3100, :3101, …
   └────────── approval checks (callback URL) ─────────────┘
```

## Where to run them

| Machine | Notes |
|---|---|
| A VM (Proxmox, Hyper-V, VMware, VirtualBox, …) | Best choice: bots are kept apart from everything else |
| A spare PC or home server | Works the same way |
| The machine Nimbus runs on | Nothing extra to buy or manage, but bots share its memory and are less separated from Nimbus |
| A cloud server | Only over a private network such as Tailscale. The script refuses a public address |
| Windows or a Mac | Use a Linux VM on it |
| A Proxmox container (LXC) | Needs nesting turned on. A VM is simpler |

It needs a 64-bit system with systemd. 4 cores, 8 GB of RAM and 64 GB of disk are enough for several
bots; a busy desktop uses about 0.5–1 GB of RAM. Give the machine a fixed address (a DHCP
reservation on your router). Ubuntu and Debian are the easiest: there the script can also install Node.

## Set it up

1. In Nimbus, open **Settings → Bot computers** and press **Set up bot computers**.
2. Paste the command it shows into a terminal on the Linux machine. That can be the one Nimbus runs on.
   The command installs Docker and Node 22 if they're missing, builds the desktop image, starts the
   helper and connects to Nimbus by itself. The first time takes several minutes, and Nimbus shows how far it is.
3. Open a bot's settings and turn on **Own computer**. The bot must use Claude or a local model.

A monitor button appears in the chat header: open it to watch the screen, or sign the bot into websites.
A sleeping computer wakes up when you open it. The bot's next task runs on its computer.

The command works for 30 minutes and connects one machine. It checks that it is talking to your Nimbus before
it runs anything. Nimbus must answer on your network (`NIMBUS_HOST` not `127.0.0.1`). If the server has several
addresses and picks the wrong one, set `NIMBUS_COMPUTERS_ADDRESS`.

### By hand

Copy the Nimbus folder to the machine, run `sudo bash deploy/computer/setup.sh` in it, and paste the three
values it prints under **Settings → Bot computers → Connect by hand**.

**Without questions:** `sudo bash deploy/computer/setup.sh --nimbus http://10.0.0.20:8787 --yes`.
`--address` picks which of the machine's addresses to use, and `--port` moves the helper.

**Claude sign-in:** bots use the token saved in **Settings → Claude account**. If there is none, make one with
`claude setup-token` and paste it when the script asks. Treat it like a password.

## If something doesn't work

| Problem | Try |
|---|---|
| The screen stays empty | Behind a reverse proxy, turn on WebSockets for Nimbus's address |
| The script warns that bot computers can't reach Nimbus | Let the machine through the firewall of the Nimbus server on port 8787. With both on one machine and `ufw` on: `sudo ufw allow from 172.17.0.0/16 to any port 8787 proto tcp` |
| Nimbus can't reach the machine | On the machine: `systemctl status nimbus-agent`, then `journalctl -u nimbus-agent -n 30` |
| The machine's address changed | Run the script again with `--address`, and paste the new values |
| Every action is refused | The host in **Agent URL** must be the address that the machine's calls come from. Use the IP address the script printed, not a name |

If Nimbus runs on Windows, allow the bot computers in (PowerShell as admin, with the machine's address):

```powershell
New-NetFirewallRule -DisplayName "Nimbus 8787" -Direction Inbound -Protocol TCP -LocalPort 8787 -RemoteAddress 10.0.0.60 -Action Allow
```

## Good to know

- **Run the script again** to update the helper. It keeps your tokens and the bots' files, and it takes over
  a setup made by hand in `/opt/nimbus`. For newer Claude Code and Chromium, use **Update computers** in Nimbus.
  It also brings the newest look of the desktop. Home folders and sign-ins stay; programs installed outside the home folder don't.
- The base desktop is one exact version, named in `Dockerfile`: newer ones don't work with the bot's browser and the pictures yet.
- **Storage:** each bot's home folder is a Docker volume (`nimbus-bot-<id>`), so files and
  sign-ins survive restarts. **Delete computer** in Nimbus erases it.
- **Security:** the helper and the screens listen only on the address you chose. Computers made before
  this script listen on every address until you press **Update computers**. Keep those ports inside your
  own network. Each screen has its own password. Bots can run anything inside their own container and can
  reach your network from it, but have no access to the machine's own files.
- **What it installs:** the helper in `/opt/nimbus-computers`, its settings in `/etc/nimbus-computers.env`, the
  service `nimbus-agent`, and a user `nimbus-agent`. That user can control Docker, which is as strong as root,
  so it is kept apart from the user Nimbus and its bots run as.
- **Memory:** Nimbus sends the bot's instructions and memory in with each task and saves
  its updated memory back afterwards, so the Memory screen in Nimbus stays current.
