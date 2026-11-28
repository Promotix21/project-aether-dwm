# Aether development handoff

Branch `aether/main`. Run `git log -1 --oneline` for the head. The rollback tag `aether/upstream-baseline` is pinned to `38aaacd480fe4dba82d71fa7fe565cce15a7858f`, and `upstream` points to the original T3 Code repository. Requirements: [product spec](PRODUCT_SPEC.md) and [security controls](SECURITY_CONTROLS.md). Status: [development status](DEVELOPMENT_STATUS.md). Results: [test report](TEST_REPORT.md), [providers](PROVIDER_CAPABILITIES.md), [feature matrix](FEATURE_MATRIX.md). All commits are local; nothing has been pushed.

## State at milestone 04

- **Aether service** (`apps/server/src/aether/`): Project Brain, history index, Skill Library, Security Center and knowledge graph over its own `aether.sqlite` in the server state dir. It is deliberately separate from upstream's `statev2.sqlite` migrations; schema changes bump `SCHEMA_VERSION` in `store.ts`. Wire contracts are `packages/contracts/src/aether.ts` and `aetherRpc.ts` (`aether.*` WebSocket methods, scopes in `auth/RpcAuthorization.ts`).
- **Context delivery**: `ProviderTurnStartService` asks `AetherService.turnContext` (optional dependency) when a provider session has no native history or a handoff is pending. The context is inline before the user message, never on native resumes, and every delivery is logged (`deliveries` table, shown on the Aether overview). `carriesPendingContext` must include it, or the wrapper silently drops it. That bug was caught live.
- **Fallback**: per-project override (`projects.fallback_json`) is honored by `ProviderFallbackWorker`; global policy stays in server settings. The UI is in Aether → Provider fallback. The usage-limit banner has recovery actions (`AetherRecoveryActions.tsx`).
- **Skills**: built-in root is found by walking up from the server module to `skills/security`; packaged installers must set `AETHER_BUILTIN_SKILLS_DIR` or copy `skills/` (not done yet). Project skills are untrusted until the user trusts them.
- **Security**: scanners never verify controls; only a recorded review (with a note) does. Gitleaks/OSV-Scanner/Semgrep adapters exist but the binaries are not installed. Installing them is a binary download that needs the owner's approval.
- **MCP**: `mcp/toolkits/aether/` adds `aether_brain_search`, `aether_brain_record` and `aether_skill_read` for thread callers only (hidden from outside clients). `AetherService` is optional there too. `agentContextBudget.json` was raised by 1,566 bytes for them.
- **Web**: `/aether` route, sidebar item, command palette action. `useAether.ts` loads via plain RPC commands and retries while the environment connects.

## Durable evidence

`/data/projects/aether-evidence/`: `milestone-01-foundation/`, `milestone-02-continuity/`, and `milestone-04-workspace/` (UI screenshots, OpenCode→Codex fixture run, delivery log, scan runs). Emails, user IDs and tokens are redacted. The isolated dev state used for verification is `/data/projects/aether-dev/` (disposable; fixture repo `fixture-shop`).

## Resume development

```sh
corepack pnpm run aether:guard:disk --profile light
# Isolated dev server + web (never point at ~/.t3/userdata):
npx vp run dev --home-dir /data/projects/aether-dev/home --no-seed     # web :5733, server :13773
node apps/server/src/bin.ts project add <repo> --base-dir /data/projects/aether-dev/home
node apps/server/src/bin.ts pair --base-dir /data/projects/aether-dev/home   # one-time browser link
node apps/server/src/bin.ts thread start <repo> "<task>" --provider opencode --model opencode/beam-free --base-dir /data/projects/aether-dev/home --wait
cd apps/server && npx vp test run src/aether/aether.test.ts
```

A fresh base dir has OpenCode and Codex disabled; enable them in its `userdata/settings.json` `providerInstances`. Desktop: `corepack pnpm run aether:build:desktop` passed at this milestone. Under Xvfb, Chromium's GPU process aborts after the window is created, so check the desktop on a real display.

## Blockers and next work

1. **Owner actions:** sign in to Antigravity once (Settings → Providers → Antigravity), and approve installing Gitleaks, OSV-Scanner and Semgrep (binary downloads) to activate those adapters.
2. **Triage** the first real scan of this repo: 3 critical OpenAI-key-pattern hits in upstream `evals/mcp-tool-use/cases/secrets.ndjson` (likely synthetic), 2 high assignment hits in `EnvironmentAuth.ts`/`serverSettings.ts` (likely false positives), 7 pnpm advisories.
3. **Next engineering:** run the MCP tool-use evals for the new `aether_*` tool descriptions (`evals/README.md`; they call real models, so they were not run); add a regression test for Aether context in `ProviderTurnStartService`; move onboarding and history indexing off the server event loop (currently synchronous, ~0.5 s for 9k files) before supporting very large repos; bundle `skills/` into packaged builds; associate history sessions whose cwd is a parent of the project when they touched project files; native resume from history.
4. Then §8: boss-worker orchestration and delegation (reuse `delegated_task.request`), Kanban/roadmap, Environment Health Center (CPU/RAM, ports, processes), quality gates and release governance on top of Security Center readiness, file workspace and preview annotations, further skill packs, the Granular-inspired redesign.
5. Hardening carried over: Claude provider sessions inherit the user's global plugin MCP servers (isolation decision pending).
