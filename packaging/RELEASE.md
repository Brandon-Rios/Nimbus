Nimbus for Linux, Windows and Android.

| System | Download |
| --- | --- |
| Windows x64 | `NimbusSetup.exe` |
| Android 10+ | `Nimbus.apk` |
| Debian 12+, Ubuntu 22.04+ | `nimbus_amd64.deb` · `nimbus_arm64.deb` |
| Fedora, openSUSE Tumbleweed | `nimbus.x86_64.rpm` · `nimbus.aarch64.rpm` |
| Arch | `nimbus.x86_64.pkg.tar.zst` |

## What's new

- **Grok bots:** use your Grok plan next to Claude, ChatGPT and Gemini. Install the Grok CLI on your server, sign in under Settings → Grok plan, then pick Grok for any bot. They always run in the sandbox. [Set it up](https://github.com/Brandon-Rios/Nimbus/blob/main/README.md#ai-providers)
- **Grok usage:** your plan's limit shows in the usage strip and on the Usage page, like the others.
- **Disconnect a provider:** ChatGPT, Gemini and Grok now have a **Disconnect** button in Settings. It signs out on the server and moves their bots to Claude.
- **Tune your local model:** set thinking, temperature, top P, top K, the context limit and the longest reply under Settings → Local model host → Model settings.
- **Small local models get further:** on a model with a small context, a big file is now read in parts. Before, one file could end the task.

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
