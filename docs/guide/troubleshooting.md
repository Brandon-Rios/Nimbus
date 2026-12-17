# Troubleshooting

| Problem | Try this |
|---|---|
| A bot doesn't answer | Check its AI account in **Settings**. A red mark means it needs to sign in again. |
| "Plan limit reached" | Wait for the limit to reset, lower the bot's **Effort**, or switch it to another provider. |
| A bot is stuck waiting | It may be waiting for your approval. Look on **Home** or in the chat. |
| Images don't appear | Connect your **ChatGPT plan**. Images are made with it. |
| No phone notifications | They need HTTPS. See [Phone and apps](phone-apps.md). |
| Can't sign in after mistakes | After 8 failed tries, sign-in pauses for 15 minutes. |
| Local model isn't used | Check the bot's Provider is **Local model host**, then use **Test connection**. See [Run a model on your own computer](local-models.md). |
| Something else | Read the server's log: `journalctl -u nimbus -f`. |
