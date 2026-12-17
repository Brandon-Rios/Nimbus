# Security

Nimbus bots can run commands on your server, so set it up with care.

- **Run Nimbus as its own user**, with access only to what your bots should touch.
- **Keep it off the internet.** Don't open its ports on your router. Use a private network to reach it.
- **Use the sandbox.** With the sandbox on, bots work in a sealed box that sees only their own folder plus folders you allow. Turn it on in **Settings → Trusted bots and sandbox**.
- **Review approval rules.** They catch risky actions, but they're a safety net, not a wall.
- **Trusted proxies.** Behind a reverse proxy, add its address to **Trusted proxies** in **Server settings** (in your user menu). Otherwise one device's wrong passwords can lock everyone out.

## What Nimbus protects for you

- Failed sign-ins are limited to 8 tries, then 15 minutes' wait.
- Anything that looks like a key, token or password is saved as `[REDACTED]` in chats and logs.
- Pages bots make open on a separate, sandboxed address, so their scripts can't reach your session.
- API keys you save, like a local model host's key, stay on the server. They're never sent to your browser.

## Privacy

Whether Anthropic may use your chats to improve Claude is an account setting: open claude.ai and go to **Settings → Privacy**. Nimbus turns off Claude Code's telemetry and error reporting for every bot.
