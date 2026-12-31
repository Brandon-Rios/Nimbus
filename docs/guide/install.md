# Install Nimbus

Nimbus runs on a Linux server: a home server, a VM or a VPS. It needs **Node 22.13 or newer** and **Claude Code**. It has no other dependencies.

## Linux packages

The quickest way on Debian, Ubuntu, Fedora, openSUSE and Arch: download the package from the [releases page](https://github.com/Brandon-Rios/nimbus/releases), install it, then run `sudo nimbus setup`. It includes Node, installs Claude Code, and starts Nimbus at boot. The commands for each system are in the [README](https://github.com/Brandon-Rios/nimbus#linux-packages).

The steps below set Nimbus up by hand instead.

## 1. Install

```bash
# Node 22 and Claude Code
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
npm install -g @anthropic-ai/claude-code

# Get Nimbus and start it
git clone https://github.com/Brandon-Rios/Nimbus.git nimbus && cd nimbus
NIMBUS_ALLOWED_EMAILS=you@example.com npm start
```

Open `http://<your-server>:8787`. Choose **Create account** and use an email on the allowed list.

Nimbus won't start without a way to sign in. Set `NIMBUS_ALLOWED_EMAILS` (who can create an account) or `NIMBUS_PASSWORD`, or both.

## 2. Keep it running

Edit `deploy/nimbus.service` to set the user name, paths and time zone. Then run:

```bash
sudo cp deploy/nimbus.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now nimbus
journalctl -u nimbus -f      # logs
```

Run Nimbus as its own user. Bots can do anything that user can do.

## 3. Accounts

Anyone on `NIMBUS_ALLOWED_EMAILS` can create an account with an email and password, once per email. Nimbus can't send email, so it doesn't verify addresses.

**The Windows app updates itself.** It looks for a new version every hour, downloads it in the background, and installs it when you close the window or step away for 2 minutes. To do it now, open **Settings → Updates** in the app and use the buttons under **Windows app**. The app and the server are separate programs with their own version numbers; **Nimbus server** on the same page is the one that runs your bots. This needs Nimbus installed for **Just me**. If it's installed for everyone on the PC, Windows asks for administrator approval at every update; the next update offers to move Nimbus to your account.

Everyone who signs in shares the same bots. Sign-ins last 90 days on each device.

## 4. Reach it safely

Don't open port 8787 to the internet. Use a private network like Twingate or Tailscale, or a reverse proxy on your network. Phone notifications, voice and bot desktops need HTTPS. Nimbus also serves HTTPS on port 8443 with its own certificate; accept the browser warning once on each device. See [Phone and apps](phone-apps.md).

## 5. Give bots their own computers (optional)

Each bot can have its own desktop, with its own files, browser and sign-ins. It works on any Linux machine or VM with Docker, also the one Nimbus runs on. Press **Set up bot computers** in **Settings → Bot computers** and paste the command it shows into a terminal there. The machine connects by itself. See [Bot computers](../../deploy/computer/README.md).

## Settings

Most settings are in **Settings** inside the app. You can also set them with environment variables; the full list is in the [README](../../README.md#settings-environment-variables).
