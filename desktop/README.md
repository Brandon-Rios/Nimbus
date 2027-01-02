# Nimbus for Windows x64

The native Windows Forms shell uses WebView2 for the Nimbus workspace. Run NimbusSetup.exe and choose a mode. Quit from the system tray and open **Nimbus Setup** from Start to change it. Existing installations keep their configuration.

* **Solo** runs the bundled Node server at 127.0.0.1 on port 8797. Closing the window leaves the tray app running. Quitting stops the backend. Personal data stays in %APPDATA%\Nimbus when you uninstall.
* **Client** connects to an existing server. Enter its HTTPS origin, including the port, and verify the certificate fingerprint with the host.
* **Server** requires administrator approval. It installs an automatic Windows service named NimbusServer under its own virtual account. This mode is a preview for Windows with Desktop Experience. Keep the computer awake. The desktop window can close independently.

## Installation scope

New installations default to Just me, a per-user install in LocalAppData, which updates itself. Choose Everyone for Program Files. Browse selects a parent directory for a dedicated Nimbus folder. Shared installations require administrator approval. To migrate from the original per-user location, choose Everyone when updating. Quit Nimbus before switching. The shared installation uses common shortcuts and keeps each user’s workspace separate. To update, quit Nimbus from the tray and run the new NimbusSetup.exe. Settings → Updates in the workspace tells you when there is one.

## Hosting

Re-run Server setup to upgrade hosting. Setup stops the service and moves the existing workspace from %ProgramFiles%\NimbusServer\workspace to %ProgramData%\Nimbus. Back up the old folder first. Setup stops if both locations exist.

Install Git for Windows for all users. For Claude, install the native Claude Code executable in the installing administrator's .local\bin directory before choosing Server. Setup copies claude.exe into the service runtime. Sign in through the Claude account settings in Nimbus. The service does not inherit your interactive Claude login. Re-run Server setup to refresh the runtime and copied CLI. Linux bubblewrap isolation is unavailable on Windows.

The installer displays the HTTPS address, certificate fingerprint and a generated shared password. Connect from other devices using https://HOSTNAME:8443. Allow inbound TCP 8443 only from your trusted network or VPN. Setup does not open the firewall. Plain HTTP on 8787 is local only. The password file, service.log, certificate and SQLite data are under %ProgramData%\Nimbus. Restrict this folder to administrators and the service. Back it up with the service stopped.

Use Services or PowerShell to manage NimbusServer. To remove hosting, run the following as administrator. This leaves the files and data for recovery.

```powershell
Stop-Service NimbusServer
sc.exe delete NimbusServer
```

The desktop uninstaller is separate. Switching modes does not migrate any data.

## Build

On Linux with Git, curl, zip, unzip and the .NET 10 SDK, run `bash desktop/build.sh` from a checkout. Set DOTNET_ROOT to the SDK directory if different from ~/opt/dotnet. The script bundles Windows x64 Node and the tracked backend and writes public/NimbusSetup.exe and its checksum metadata. Build public installers only in the public checkout.

## Server-aware downloads

On a build host with both private signing and Windows build prerequisites, run
    bash deploy/build-downloads.sh https://nimbus.example.com https://192.0.2.10:8443
to publish packages for explicitly approved server origins. Run the same script without arguments to refresh the configured set on subsequent releases. Individual platform builds only refresh the generic files. The server uses app-downloads/current when present. Keep the original Host header at the reverse proxy. A host with no matching build gets the generic app.

Windows Client and Android prefill the server for confirmation on first use. A saved connection takes priority. No credentials or certificate pins travel in the installers. Standard GitHub downloads remain generic. Uninstall removes desktop program files and shortcuts and keeps workspace data and the Windows service.

## Separate windows

Sections and chats opened with the window icon are `FloatWindow.cs` forms. `node test/smoke-desktop.mjs <Nimbus.exe>` checks them on a throwaway Windows machine: it overwrites the app's settings.
