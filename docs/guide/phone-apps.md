# Phone and apps

## On your phone

1. Make Nimbus reachable from your phone without opening it to the internet, using Twingate, Tailscale or your home VPN.
2. Open your Nimbus address in Safari or Chrome and sign in.
3. Choose **Add to Home Screen**, and it opens like an app.

**Phone notifications** need HTTPS. Use Nimbus's HTTPS port (8443) or put it behind a proxy with a certificate.

## Android app

Download the Android app from your Nimbus at `/nimbus.apk`, for example `https://your-nimbus:8443/nimbus.apk`. When you update Nimbus and it brings a newer app, your phone offers to install it. It shows approvals and has a status widget for your home screen. The first time it connects, it remembers Nimbus's certificate, and it warns you if that ever changes.

## Windows app

The Windows app (`desktop/`) can optionally let chosen bots use your PC. It asks you the first time a bot uses a folder or runs a command, and before it controls the screen. **Always allow** remembers that folder or that exact command.
