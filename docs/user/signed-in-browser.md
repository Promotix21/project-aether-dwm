# Signed-in browser (OpenCode Browse)

Aether gives agents two browsers. Pick by task; the agents are told the same rule.

| Browser                                                           | Use it for                                                                                                         |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **T3 Preview** (`preview_*` tools)                                | localhost and dev servers, UI inspection, responsive and design checks. It has no sign-ins.                        |
| **OpenCode Browse** (`browse` tools: `status`, `tabs`, `execute`) | Your real Chrome with your sign-ins: Shopify Admin, production CMSs, external dashboards, anything behind a login. |

## What Aether does for you

- Registers Browse once for Claude, Codex, Antigravity and OpenCode, whichever account is active. Switching provider, model or account keeps the same Chrome connection and the same authorized tabs, because they live in the shared Browse relay and not in a provider session.
- Always runs Browse under your real home directory, so a Claude profile home or an Aether-managed Antigravity home can no longer make the relay look offline.
- Shows a globe with a status dot next to the context ring: green connected, amber relay up but Chrome not connected, red relay problem. Click it for details and **Reconnect**.
- Restarts a stopped or rejecting relay on its own at most three times, with a pause between tries, then stops and asks you to press Reconnect. A closed Chrome is never "fixed" by restarting the relay; open Chrome with the Browse extension enabled.
- Agents can call `aether_browse_status`. If Browse is not `ready` and a task needs a signed-in site, the agent stops and tells you. It does not fall back to T3 Preview.

## Limits

- Aether never shows or forwards cookies, tokens, storage or tab URLs. The indicator only shows connection state, browser names and a tab count.
- Browse calls keep their normal permission prompts. Agents can drive only tabs Browse already lists.
- Install Browse first (`browse install`) and pair the Chrome extension once. Set `AETHER_BROWSE_BIN` if the binary is somewhere unusual.
