Nimbus for Linux, Windows and Android.

| System | Download |
| --- | --- |
| Windows x64 | `NimbusSetup.exe` |
| Android 10+ | `Nimbus.apk` |
| Debian 12+, Ubuntu 22.04+ | `nimbus_amd64.deb` · `nimbus_arm64.deb` |
| Fedora, openSUSE Tumbleweed | `nimbus.x86_64.rpm` · `nimbus.aarch64.rpm` |
| Arch | `nimbus.x86_64.pkg.tar.zst` |

## What's new

- **3D models in the chat:** a model shows as a live 3D view right in the message, with lighting and angles. Models a bot finishes appear under its reply by themselves.
- **Better 3D view:** an angle now stops the spin and stays, Bottom is new, and turning Scale off returns to the view you had.
- **Sounds:** soft sounds for live calls, finished replies and alerts, and for when a bot looks at or uses your PC. Choose them and the volume in Settings → Sounds.
- **Bot computers beside the chat:** the bot's screen opens in a side panel with its latest steps and files. Take control pauses the bot until you hand it back, and a bot that needs a password or a code asks you to step in.
- **Easier bot computer setup:** Settings → Bot computers gives one command to paste on any Linux machine with Docker. Screens now also work behind a reverse proxy.
- **Updates:** Settings → Updates shows the Windows app and the Nimbus server separately, each with its own version and buttons. The Windows app no longer gets stuck when a new version doesn't open.

**Already using bot computers?** Run the new setup command from Settings → Bot computers on their machine to update its helper. The instant picture of the screen needs it.

## Install

**Windows (preview):** run NimbusSetup.exe and choose Solo, Server or Client. It isn't signed, so Windows SmartScreen will warn you. WebView2 is required.

**Android (preview):** install Nimbus.apk and enter your server's HTTPS address. It needs a Nimbus server on your network or VPN.

**Linux:** install the file for your system, then run `sudo nimbus setup`. It includes the Node.js it needs, installs Claude Code and starts Nimbus at boot.

```bash
sudo apt install ./nimbus_*.deb                          # Debian, Ubuntu
sudo dnf install ./nimbus.*.rpm                          # Fedora
sudo zypper install --allow-unsigned-rpm ./nimbus.*.rpm  # openSUSE
sudo pacman -U ./nimbus.*.pkg.tar.zst                    # Arch
```

**No Claude account?** Choose only models on your own hardware during Linux setup, or turn on Settings → Local model host → Local models only. No bot then uses a cloud model. [How it works](https://github.com/Brandon-Rios/Nimbus/blob/main/docs/guide/local-models.md#local-models-only)

To upgrade, install the newer file the same way; your chats and settings stay.

**Tested automatically before this release:** the Linux packages were installed, set up, rebooted, upgraded and removed on Debian 12 and 13, Ubuntu 22.04 and 24.04, Fedora, openSUSE Tumbleweed and Arch (arm64: Debian 13 and Fedora). The Windows installer was installed on Windows Server, and its Server mode started and answered. The setup windows, Solo mode and the Android app were not tested automatically.

Check downloads against `SHA256SUMS`; only the Android app is signed. Keep Nimbus off the public internet: bots can run commands on the computer that hosts it.
