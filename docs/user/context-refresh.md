# Context meter and Refresh Context

A small ring next to the send button shows how full the active native session's context is. Click it for the details and the Refresh and Compact actions.

## What the meter shows

- The provider and account, model and reasoning effort of the conversation.
- Context in use, the window size and the percentage, as last reported by the provider for the current native session. It is not lifetime tokens, cached tokens or subscription use.
- Session and weekly allowance left with reset countdowns, where the provider reports them (Claude Code and Codex, and OpenCode Go). Each Claude account reads its own allowance.
- A note on how each number was obtained: measured, stale (a newer turn is running and has not reported), no window size reported, or no measurement yet.
- OpenCode reports its context at the end of each turn, so the figure moves once per turn.
- Google Antigravity shows "Context and subscription limit monitoring unavailable." Aether sends no extra requests for it.

## Warnings

Settings → Appearance → Context warnings. A quiet notice appears once as a conversation first passes each percentage (defaults 40, 60 and 80). Compaction, a refresh or a provider switch re-arms them. The levels are your own prompts to compact or refresh, not accuracy limits. Turn them off or change the percentages there.

## Refresh Context

Refresh Context keeps one visible thread but gives the agent a fresh native session of the same account, model and effort.

1. Open the meter and choose **Refresh context**. It is unavailable while the agent is working. Nothing running is touched.
2. Read the confirmation and confirm. The next message you send starts the fresh session. Cancel from the notice above the composer if you change your mind.
3. That message carries a bounded continuation packet: the original objective, your latest instructions, the last reported outcome, unfinished plan steps, edited files, recent build and test exit codes, the working directory and branch, matching Project Brain records and skills.

The packet is built from stored records. No model writes it and no background request is made. It is sent as input with your message, so it uses input tokens, and it does not restore any session or weekly allowance. It is bounded and not lossless: reasoning and tool output are gone, and the agent is told to check `git status` and use Brain search before asking you to repeat anything. The thread shows a "Context refreshed" marker, keeps every message, and the previous native session stays in the thread's history.

**Compact** is separate: it asks the provider to compress the existing session. Use it when you want to keep the same session.
