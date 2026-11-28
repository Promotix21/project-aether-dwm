# Provider capabilities — live verification (2026-11-28)

Primary providers: **Codex, Claude Code, Google Antigravity CLI and OpenCode** (see [PRODUCT_SPEC.md](PRODUCT_SPEC.md#2-providers)). The standalone Gemini CLI is not a required provider and is not enabled by default. It is listed below only to record its blocker; Gemini models are reached through Antigravity.

Verified on Linux against an isolated Aether server (`t3 serve --base-dir <disposable>`), started from source, plus direct protocol probes. All live turns used existing subscriptions and the cheapest catalog model. No API keys were added.

| Provider                          | Version | Aether status and auth                | Live turn in Aether                                                                      | Notes                                                                                                                                                                                                                                                                                              |
| --------------------------------- | ------- | ------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex                             | 0.172.0 | ready · authenticated (ChatGPT Plus)  | Passed: edits, `node --test`, git commit (`gpt-6-luna`)                                  | App-server `initialize` 0.4 s and `model/list` 2–2.6 s under either Codex home. The earlier timeout came from the nested agent sandbox, where `CODEX_HOME` was read-only (`os error 30`). It was not caused by Aether's profile.                                                                   |
| Claude Code                       | 2.1.332 | ready · authenticated (claude.ai)     | Passed: received handoffs, inspected the repo, edits, tests, commit (`claude-haiku-5-5`) | Login is per `HOME`. The real `~/.claude` is logged out, and the active login is in the profile-switched home. Launch Aether from the home that holds the login, or set the instance's `homePath`. Sessions also load the user's global plugin MCP servers (15 sign-in notices).                   |
| OpenCode                          | 1.19.5  | ready · authenticated · 3 backends    | Passed: continued a pending task from a failed run (`opencode/beam-free`)                | Disabled by default. One configured backend is **Google Vertex (paid)**, so pick only free or subscription models.                                                                                                                                                                                 |
| Antigravity                       | 1.5.18  | warning · sign-in not checked         | Blocked: `authenticate` needs browser sign-in                                            | Direct `agy acp` works, reports the Google AI Pro tier and exposes **Gemini 4 Hydrogen** (`gemini-4-hydrogen-{low,medium,high,xhigh}`), Gemini 3.8 Flash, Claude 4.6 and GPT-OSS. Aether uses an isolated per-instance profile on purpose, so sign in once via Settings → Providers → Antigravity. |
| Gemini CLI (hidden, not required) | 0.70.0  | warning · unauthenticated (local ACP) | Deprioritized: account-side block                                                        | `gemini --acp` initializes. Under the real home, `session/new` fails because the Cloud Code Private API is disabled for the bound Google project. Enable it on that account, or use Gemini models through Antigravity.                                                                             |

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

A per-instance `environment` entry such as `{ "name": "HOME", "value": "…" }` points a provider at the home that holds its login.
