# Aether development handoff

Branch `aether/main`. Run `git log -1 --oneline` for the head. The rollback tag `aether/upstream-baseline` is pinned to `38aaacd480fe4dba82d71fa7fe565cce15a7858f`, and `upstream` points to the original T3 Code repository. Requirements: [product spec](PRODUCT_SPEC.md) and [security controls](SECURITY_CONTROLS.md). Status: [development status](DEVELOPMENT_STATUS.md). Results: [test report](TEST_REPORT.md), [providers](PROVIDER_CAPABILITIES.md), [feature matrix](FEATURE_MATRIX.md).

## State at milestone 02

- **Codex connectivity is resolved.** Aether reports Codex ready and authenticated with a live catalog, and runs real turns. The milestone 01 timeout was environmental: the probing agent ran inside a nested sandbox where `CODEX_HOME` was read-only. Before diagnosing provider startup again, run a direct app-server `initialize` + `model/list` probe outside any agent sandbox.
- **Real cross-provider continuity is verified** in one logical thread across Codex, Claude and OpenCode. It covers a manual switch and recovery after the provider process was killed mid-turn, with no outgoing summary. Evidence is in the test report.
- **`t3 thread switch <thread> --provider <id> --model <slug>`** exposes the existing `provider.switch` path to the terminal.
- **Disk safeguard.** Run `corepack pnpm run aether:guard:disk` (plus `--profile light|heavy|install`). The `aether:install`, `aether:build:desktop` and `aether:test:server` wrappers refuse to run when space is short and never delete anything.
- Logins are per `HOME`. On this machine Claude is logged in under the profile-switched home, while Gemini's OAuth is in the real home. Launch Aether from the right home, or set per-instance `homePath` or `environment`.

## Durable evidence

Sanitized evidence lives outside the repo at `/data/projects/aether-evidence/`: `milestone-01-foundation/` (build, test and launch logs, screenshots) and `milestone-02-continuity/` (handoff records, per-turn results, the disposable fixture repository with its git history, and the protocol probe scripts). Emails, user IDs and tokens are redacted.

## Resume development

```sh
corepack pnpm run aether:guard:disk -- --profile light
# Headless server from source, isolated state (never point it at ~/.t3/userdata):
node apps/server/src/bin.ts serve --base-dir <scratch>/aether-base --port 41873 --host 127.0.0.1 --no-browser <project>
node apps/server/src/bin.ts project add <project> --base-dir <scratch>/aether-base
node apps/server/src/bin.ts thread start <project> "<task>" --provider codex --model gpt-6-luna --base-dir <scratch>/aether-base --wait
node apps/server/src/bin.ts thread switch <thread> --provider claudeAgent --model claude-haiku-5-5 --base-dir <scratch>/aether-base
```

Desktop (once at least 20 GiB is free): `corepack pnpm run aether:build:desktop && corepack pnpm --filter @t3tools/desktop start`. The previous build output in `apps/*/dist` is from milestone 01 and does not include `thread switch`. Use the source CLI until the next rebuild.

## Blockers and next work

1. **Disk.** About 100 MiB was free at the checkpoint, from activity outside this work. The full server suite, rebuilds and the Sidebar rerun wait for at least 20 GiB.
2. **Antigravity:** sign in once in Settings → Providers → Antigravity (isolated profile), then rerun the Hydrogen turn. **Gemini CLI:** enable the Cloud Code Private API on the bound Google project, or use Gemini through Antigravity.
3. **Security skill pack:** the 27-point baseline control registry text is needed as input. Do not invent it.
4. Then follow directive priority: automatic usage-limit failover to another provider (reuse `ContextHandoffService` and `ProviderSwitchService`); Gemini CLI and OpenCode transcript parsers on top of `AgentSessionScanner`; Project Brain on existing persistence; the skill registry; Security Center findings.
5. Hardening noted live: Claude provider sessions inherit the user's global plugin MCP servers, so provider-session isolation needs a decision. OpenCode exposes a paid Vertex backend, so Aether should flag billable backends in the model picker.
