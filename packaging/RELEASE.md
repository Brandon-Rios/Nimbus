Nimbus for Linux, Windows and Android.

| System | Download |
| --- | --- |
| Windows x64 | `NimbusSetup.exe` |
| Android 10+ | `Nimbus.apk` |
| Debian 12+, Ubuntu 22.04+ | `nimbus_amd64.deb` · `nimbus_arm64.deb` |
| Fedora, openSUSE Tumbleweed | `nimbus.x86_64.rpm` · `nimbus.aarch64.rpm` |
| Arch | `nimbus.x86_64.pkg.tar.zst` |

## What's new

- **Bots with their own computer can send you files:** web pages show in the chat as a live preview with their styles, scripts and pictures, and other files up to 50 MB work too. A page the bot made but forgot to send goes to the chat when it is done.
- **Skills work on bot computers:** bots with their own computer now get the skills saved in Nimbus and those of the plugins you install.
- **Commands run as commands:** a message that starts with a `/command` now loads that skill. Before, it could be ignored.
- **Better with smaller local models:** models with a context under 100K have more room before a chat is compacted. Bots on llama.cpp no longer get a web search that always came back empty; install Brave Search under **Plugins** for those.
- **Ajax on a Windows PC:** a new script finds the fastest settings for your card, and Ajax no longer fails on tool search results. Already set up? Run the setup script from the [guide](https://github.com/Brandon-Rios/Nimbus/blob/main/docs/guide/local-models.md#ajax-on-a-windows-pc) again to get the fix.

**Coming from a version before 2.11.1 and using bot computers?** After updating Nimbus, press **Update computers** in Settings → Bot computers. Files and sign-ins stay. Programs installed outside a bot's home folder need to be installed again. From before 2.11.0, also run the setup command from Settings → Bot computers again on their machine.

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
