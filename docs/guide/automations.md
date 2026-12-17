# Automations

Bots can work without you asking each time.

## Routines

A **routine** runs a bot on a schedule, even when the app is closed. Examples are "every weekday at 8am, summarise the news on my topics" and "every hour, check the website is up".

- Open **Automations → Routines by bot**, pick a bot, and add a routine. The schedule is a cron expression, such as `0 8 * * 1-5`.
- **Quiet checks** only message you when something is wrong.
- Routines are skipped while your plan's 5-hour limit is over 85%, so they never use up what you need.

Routine results go to each bot's **Routines** thread.

## Playbooks

A **playbook** is a saved set of steps you can run again. Save any chat that went well as a playbook from its menu.

## Hand-offs and scheduled messages

**Hand-offs** pass work from one bot to another when it's done. **Scheduled messages** send a message to a bot later.

## Watchdog

The **watchdog** keeps an eye on your services and tells you on **Home** when one goes down.

## Budgets

Give each bot a **budget**, so one busy bot can't use your whole plan.
