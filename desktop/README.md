# Nimbus for Windows x64

The native Windows Forms shell uses WebView2 for the Nimbus workspace. Run NimbusSetup.exe and choose a mode. Quit from the system tray and open **Nimbus Setup** from Start to change it. Existing installations keep their configuration.

* **Solo** runs the bundled Node server at 127.0.0.1 on port 8797. Closing the window leaves the tray app running. Quitting stops the backend. Back up %APPDATA%\Nimbus before uninstalling.
* **Client** connects to an existing server. Enter its HTTPS origin, including the port, and verify the certificate fingerprint with the host.
* **Server** requires administrator approval. It installs an automatic Windows service named NimbusServer under its own virtual account. This mode is a preview for Windows with Desktop Experience. Keep the computer awake. The desktop window can close independently.

## Hosting

Install Git for Windows for all users. For Claude, install the native Claude Code executable in the installing administrator's .local\bin directory before choosing Server. Setup copies claude.exe into the service runtime. Sign in through the Claude account settings in Nimbus. The service does not inherit your interactive Claude login. Re-run Server setup to refresh the runtime and copied CLI. Linux bubblewrap isolation is unavailable on Windows.

The installer displays the HTTPS address, certificate fingerprint and a generated shared password. Connect from other devices using https://HOSTNAME:8443. Allow inbound TCP 8443 only from your trusted network or VPN. Setup does not open the firewall. Plain HTTP on 8787 is local only. The password file, service.log, certificate and SQLite data are under %ProgramFiles%\NimbusServer\workspace. Restrict this folder to administrators and the service. Back it up with the service stopped.

Use Services or PowerShell to manage NimbusServer. To remove hosting, run the following as administrator. This leaves the files and data for recovery.

```powershell
Stop-Service NimbusServer
sc.exe delete NimbusServer
```

The desktop uninstaller is separate. Switching modes does not migrate any data.

## Build

On Linux with Git, curl, zip, unzip and the .NET 10 SDK, run `bash desktop/build.sh` from a checkout. Set DOTNET_ROOT to the SDK directory if different from ~/opt/dotnet. The script bundles Windows x64 Node and the tracked backend and writes public/NimbusSetup.exe and its checksum metadata. Build public installers only in the public checkout.
