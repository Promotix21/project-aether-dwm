# Provider capabilities — live verification (V1, 2026-11-28)

Primary providers: **Codex, Claude Code, Google Antigravity CLI and OpenCode** (see [PRODUCT_SPEC.md](PRODUCT_SPEC.md#2-providers)). The standalone Gemini CLI is not a required provider and is not enabled by default. It is listed below only to record its blocker; Gemini models are reached through Antigravity.

Verified on Linux against an isolated Aether server (`t3 serve --base-dir <disposable>`), started from source, plus direct protocol probes. All live turns used existing subscriptions and the cheapest catalog model. No API keys were added.

| Provider                          | Version | Aether status and auth                                                         | Live turn in Aether                                                                                                                                                                      | Notes                                                                                                                                                                                                                                                                |
| --------------------------------- | ------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex                             | 0.172.0 | ready · authenticated (subscription)                                           | Passed: edits, `node --test`, git commit (`gpt-6-luna`)                                                                                                                                  | App-server `initialize` 0.4 s and `model/list` 2–2.6 s under either Codex home. The earlier timeout came from the nested agent sandbox, where `CODEX_HOME` was read-only (`os error 30`). It was not caused by Aether's profile.                                     |
| Claude Code (2 accounts)          | 2.1.332 | both ready · authenticated (subscription), distinct accounts and organizations | Passed: second-account Haiku turn, switch to the first account in the same thread (portable handoff, codename recalled), then OpenCode                                                   | Each account is an instance with its profile's own binary and `HOME` (matching a per-account wrapper script). The default `~/.claude` is logged out. Sessions load global plugin MCP servers (15–18 sign-in notices).                                                |
| OpenCode                          | 1.19.6  | ready · authenticated · 3 backends                                             | Passed: continued a pending task from a failed run (`opencode/beam-free`)                                                                                                                | Disabled by default. One configured backend is **Google Vertex (paid)**, so pick only free or subscription models.                                                                                                                                                   |
| Antigravity (2 accounts)          | 1.5.19  | both ready · authenticated (OAuth), separate profile per account               | Passed (2026-11-28, installed app): one Gemini 3.8 Flash/Low turn per account, account 1 → account 2 → OpenCode handoff in one thread, both accounts answered again after an app restart | agy has no profile flag and keeps its own login in one OS keyring entry, so Aether gives each instance a private `GEMINI_HOME` with file-stored sign-in. The terminal `agy` login is untouched. Exposes Gemini 4 Hydrogen, Gemini 3.8 Flash, Claude 4.6 and GPT-OSS. |
| Gemini CLI (hidden, not required) | 0.70.0  | warning · unauthenticated (local ACP)                                          | Deprioritized: account-side block                                                                                                                                                        | `gemini --acp` initializes. Under the real home, `session/new` fails because the Cloud Code Private API is disabled for the bound Google project. Enable it on that account, or use Gemini models through Antigravity.                                               |

## How to enable the extra providers

Add instances to `settings.json` under `providerInstances`, or use Settings → Providers:

```json
{
  "opencode": { "driver": "opencode", "enabled": true },
  "antigravity": { "driver": "antigravity", "enabled": true, "config": { "binaryPath": "agy" } },
  "gemini": {
    "driver": "acpRegistry",
    "displayName": "Gemini CLI",
    "enabled": true,
    "config": { "source": "local", "commandPath": "gemini", "commandArgs": ["--acp"] }
  }
}
```

A per-instance `environment` entry such as `{ "name": "HOME", "value": "…" }` points a provider at the home that holds its login. Add one instance per account; see [the V1 guide](user/aether-v1.md#accounts).

## Context meter and allowance sources (maintenance `aether/v1.0.2-maint`)

| Provider                  | Context in use / window                                                                                       | Allowance windows                                            | Not shown                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------- |
| Claude Code (per account) | Last request's occupancy from the Claude runtime; window from the runtime result, catalog first-turn fallback | SDK usage report: session (5 h), weekly and per-model weekly |                                                                |
| Codex                     | App-server `thread/tokenUsage/updated` (last request) and `modelContextWindow`                                | `account/rateLimits/read` primary and secondary windows      | Managed sign-in shows none                                     |
| OpenCode                  | Last step usage at the end of each turn; window from the model's catalog limit                                | OpenCode Go session, weekly and monthly only                 | No percentage when no window is catalogued                     |
| Antigravity               | Not monitored by Aether                                                                                       | Not monitored by Aether                                      | Shows "Context and subscription limit monitoring unavailable." |

Antigravity makes no quota requests. `antigravityNoQuotaMonitoring.test.ts` fails if its driver or adapter sources start publishing usage limits or naming a Google quota API.

## Claude reasoning effort and permission mode

- **Reasoning is Auto by default.** Every built-in Claude model's effort selector starts with `Auto` (default), then only the levels that model offers (Low, Medium, High, Extra High, Max). `Auto` sends no `effort` to the Claude Agent SDK, so Claude Code applies the owner's own settings (`effortLevel`) or the model default. Before this change the manifest's per-model `isDefault` level (often High) was resolved and sent on every turn as an explicit override. `Auto` and "Provider Default" are the same here (the SDK has no separate `auto` value), so there is one option. Explicit picks still send exactly the chosen level (through the model's `effortMap`).
- Switching back to Auto from an explicit level restarts the Claude process so user settings reload (`canApplyClaudeSelectionLive`); no extra inference request.
- Fast mode is sent only when the owner turns it on. Custom models keep their own descriptors.
- **Permission mode is separate** (`runtimeMode`): Supervised, Auto-accept edits, Auto (Claude's classifier review, downgraded with a stated reason when disabled by settings or account), Full access; Plan is the interaction mode. Source: `permissionModeForClaudeRuntimePolicy`.

## Codex defaults and usage diagnostics

- **Default model is `gpt-6.2-sol` at Medium** (`DEFAULT_MODEL`, `codexDefaultReasoningEffortOverride`). The inherited default `gpt-6-astra` drained the Codex allowance about six times faster per token on a Plus account (windows dominated by astra reached 99–100% on 6–13M cached tokens; `gpt-6.2-sol` windows needed 40–55M). Astra stays selectable. Explicit model and effort picks are unchanged. An already saved `defaultModelSelection` in `settings.json` is not rewritten by an upgrade.
- **Usage report:** `node scripts/aether-codex-usage-report.ts [--since YYYY-MM-DD] [--json] [--live]` reads Codex rollout files only, never sends a prompt, deduplicates by response id and does not sum cumulative counters. `--live` adds `account/read` and `account/rateLimits/read` (plan, masked identity, five-hour and weekly percent and reset, count of banked resets, never redeemed). Output separates provider-reported from locally calculated figures; it never estimates subscription use from API prices.
- **Rate-limit mapping** (`codexUsageLimits.ts`) passes the provider's percent, window length and reset time through unchanged and updates from `account/rateLimits/updated`; a regression test pins a captured Plus payload.
