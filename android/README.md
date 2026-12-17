# Nimbus Android app

[Download the Android preview](https://github.com/Brandon-Rios/nimbus/releases/download/apps-preview-1/Nimbus.apk) on Android 10 or newer. Connect to your server over its private network or VPN. Check the fingerprint before accepting a self-signed certificate. Solo stays local to the host computer.

A small Java app (no third-party libraries) that shows Nimbus in a WebView and adds what a browser tab can't:
microphone access for dictation, file uploads from the phone, and notifications for approvals and bot replies
(a foreground service listening to `/api/events`).

- **First launch:** asks for the server address (no preset). Nimbus's self-signed
  certificate is trusted on first use: its SHA-256 fingerprint is saved and only that certificate is accepted
  afterwards (`Trust.java`). Change the address later from the user menu: **App: server address**.
- **Build with a configured signing key:** `android/build.sh` → signed `public/nimbus.apk`, downloadable at `/nimbus.apk`.
- **Toolchain** (all under `~/opt`, no root): JDK 17 (`jdk17`), Android SDK (`android-sdk`), Gradle (`gradle`).
- **Signing key:** `~/opt/android-keystore-public/` (not in git). Back it up: Android only installs updates signed with
  the same key; losing it means uninstalling the app to install a new build.
