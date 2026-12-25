Nimbus packages for Linux. Each one includes the Node.js it needs, a systemd service and the `nimbus` command.

| Distribution | x86_64 | arm64 |
| --- | --- | --- |
| Debian 12+, Ubuntu 22.04+, Mint, Pop!_OS | `_amd64.deb` | `_arm64.deb` |
| Fedora, openSUSE Tumbleweed | `.x86_64.rpm` | `.aarch64.rpm` |
| Arch, Manjaro, EndeavourOS | `.pkg.tar.zst` | |

Install the file for your system, then run `sudo nimbus setup`:

```bash
sudo apt install ./nimbus_*.deb                          # Debian, Ubuntu
sudo dnf install ./nimbus-*.rpm                          # Fedora
sudo zypper install --allow-unsigned-rpm ./nimbus-*.rpm  # openSUSE
sudo pacman -U ./nimbus-*.pkg.tar.zst                    # Arch
```

Setup asks for your login, installs Claude Code and starts Nimbus. To upgrade, install the newer file the same way; your chats and settings stay.

Every package was installed, set up, rebooted, upgraded and removed automatically on Debian 12 and 13, Ubuntu 22.04 and 24.04, Fedora, openSUSE Tumbleweed and Arch before this release. On arm64, Debian 13 and Fedora were tested. The other distributions named above are related but not tested.

The packages are not signed. Check them against `SHA256SUMS`. Keep Nimbus off the public internet: bots can run commands as the `nimbus-server` user.
