# Run a model on your own computer

A **local model host** is an AI model running on a computer you own, such as a PC with a good graphics card. Bots that use it are free to run, and nothing leaves your network.

Nimbus works with servers that speak Anthropic's API (`/v1/models` and `/v1/messages`), such as **PolyStrata** and **LiteLLM**.

## Connect it

1. Start the model server on your computer. Make it listen on the network (`0.0.0.0`), not only on `127.0.0.1`.
2. In Nimbus, open **Settings → Local model host**. Nimbus scans your network and lists what it finds, such as **PolyStrata 10.0.0.50:8080 · 64K context**. If yours isn't listed, type its address.
3. If the host shows **needs a key**, paste the API key from the host's settings.
4. Press **Test connection**. Nimbus checks four things, in order:
   - ✓ It can reach the host
   - ✓ The host accepted the key
   - ✓ A model is loaded
   - ✓ The model replied to a short test message

   If a step fails, Nimbus says what to fix.
5. Press **Save and use**.

When Nimbus finds a host on your network that isn't connected yet, **Home** offers to set it up.

## Use it for a bot

Open a bot's settings and set **Provider** to **Local model host**. Then pick a model. Bots set to Claude stay on Claude.

If the host goes down, Local bots fall back to your Claude account, so they never get stuck. Nimbus checks the host every minute and switches back as soon as it answers.

## Live monitor

Once you're connected, **Settings → Local model host** shows the host live: what it's doing, its speed in tokens per second, GPU, VRAM, temperature, CPU, RAM and recent requests. This works for hosts with a `/metrics` page, such as PolyStrata. **Full monitor ↗** opens the host's own page.

## If it doesn't work

| What you see | What to do |
|---|---|
| Can't reach the host | Check that the model server is running and listens on `0.0.0.0`, and that the computer's firewall allows the port. |
| Turned down the API key | Copy the key again from the host's settings and paste it. |
| Doesn't answer like an Anthropic-style API | You may have the web page's port instead of the API's. Ollama needs a proxy such as LiteLLM in front of it. |
| No reply within 2 minutes | The model may still be loading. Try again in a minute. |
| Replies get cut off or forget things | Raise the host's context size if your graphics card has room. |
