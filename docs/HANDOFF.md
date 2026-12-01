# Aether development handoff

Stable branch `main`; V1 tag `aether/v1.0.0` (run `git log -1 --oneline` for the head). The rollback tag `aether/upstream-baseline` is pinned to `38aaacd480fe4dba82d71fa7fe565cce15a7858f`, and `upstream` points to the original T3 Code repository. Requirements: [product spec](PRODUCT_SPEC.md) and [security controls](SECURITY_CONTROLS.md). Status: [development status](DEVELOPMENT_STATUS.md). Results: [test report](TEST_REPORT.md), [providers](PROVIDER_CAPABILITIES.md), [feature matrix](FEATURE_MATRIX.md).

The canonical public repository is **https://github.com/Promotix21/project-aether-dwm** (`origin`). `upstream` is the T3 Code repository. Release `aether/v0.1.14` carries the installers; checkpoint tags `aether/v1.0.x-maint` mark V1 maintenance work. Releases are installed by hand with `dpkg -i`; nothing is auto-deployed. Git identity is repository-local and is not published. Workstation-specific details (provider logins, verification state, evidence directories, build outputs) stay outside this repository.

## State at V1

- **Aether service** (`apps/server/src/aether/`): Project Brain, history index, Skill Library, Security Center and knowledge graph over its own `aether.sqlite` in the server state dir, separate from upstream's `statev2.sqlite`. Schema changes bump `SCHEMA_VERSION` in `store.ts`. Wire contracts: `packages/contracts/src/aether.ts`, `aetherRpc.ts`.
- **Accounts are provider instances.** Upstream's `providerInstances` (id, display name, accent color, environment, enabled, driver config) already models Provider → Account → Model; Aether adds no parallel account system. Fallback chains, usage-limit episodes, handoffs and provider sessions are keyed by instance id, so one account's limit or sign-in failure never marks its siblings unavailable.
- **Claude HOME profiles**: an instance `HOME` environment variable selects a profile home the same way a per-account wrapper script does. The driver resolves `~/.claude` and `~/.claude.json` against that `HOME` (`claudeAccountHome` in `provider/claudeResetCredits.ts`), so continuation group, capabilities cache, account config and usage directory are per account. Different accounts never resume each other's native sessions; switching uses the portable context handoff.
- **Antigravity accounts**: each instance gets its own `GEMINI_HOME` under `<state>/providers/antigravity/<sha256(instanceId)>` with file-stored sign-in (`antigravityAuthSupport.ts`). agy 1.5 keeps its own login in a single OS keyring entry and has no profile flag, so the owner's terminal `agy` login is neither reused nor touched; each Aether account signs in once through **Sign in**.
- **Context delivery**: `ProviderTurnStartService` asks `AetherService.turnContext` when a session has no native history or a handoff is pending. `carriesPendingContext` must include it.
- **Context meter and Refresh Context** (`aether/v1.0.2-maint`): `ComposerContextIndicator` reads the existing snapshot (`deriveLatestContextWindowSnapshot`) and the instance's `usageLimits`; Antigravity is hard-coded to the unavailable notice. Refresh arms the upstream `/clear` fresh session with `contextRefresh: true` on the send. `ProviderTurnStartService` then builds `buildContinuationPacket` (`aether/contextRefresh.ts`, deterministic, 6,500 characters) from the thread's stored items since the last boundary, passes it through `AetherService.turnContext({continuation})`, and writes a `Context refreshed` `system_notice`. The packet is delivered only while the run's provider thread has no native ref, so it reaches one session once. Warning thresholds are client settings (`contextWarning*`).
- **OpenCode Browse** (`aether/v1.0.3-maint`): `browse` keeps its relay token and Chrome pairing under `$HOME`, so a session with another HOME (Claude profile home, Antigravity `GEMINI_HOME`, a stray launch) got 401 from the one relay on port 19988. `provider-core/server/browseMcp.ts` resolves HOME from the account database and builds one stdio spec; the Claude, Codex, Antigravity and OpenCode adapters register it as `browse` only when the T3 MCP session exists. `aether/browse.ts` supervises health and relay restarts (3 tries, backoff, no timers), exposed as `aether.browse.status|reconnect` RPCs, the `aether_browse_status` MCP tool and the composer indicator. Browser-choice guidance is the `### Browsers` section of the shared orchestration instructions. T3 Preview is untouched.
- **Fallback**: global policy in server settings, per-project override in `projects.fallback_json`, honored by `ProviderFallbackWorker`; recovery actions in `AetherRecoveryActions.tsx`.
- **Packaging**: the server build copies `skills/` into `apps/server/dist/skills`. Upstream analytics is opt-in (`T3CODE_TELEMETRY_ENABLED=true`).

## Install, launch, rebuild

```sh
# Release artifacts are built outside the repository; substitute your own directory.
sudo dpkg -i "$AETHER_RELEASE_DIR/Aether-0.1.14-amd64.deb"     # or run Aether-0.1.14-x86_64.AppImage
# Launch: Activities → "Aether (Beta)", or `aether-workspace`. Data: ~/.aether-workspace (kept on upgrade/uninstall).
# Rebuild (vp on PATH, staging outside the repository, ~5 min):
PATH="$PWD/node_modules/.bin:$PATH" CARGO_NET_RETRY=10 TMPDIR="$AETHER_BUILD_TMP" \
  node scripts/build-desktop-artifact.ts --platform linux --target AppImage --arch x64 --output-dir "$AETHER_RELEASE_DIR"
```

A configured profile typically has Codex, two Claude accounts, OpenCode and two Antigravity Google accounts. Isolated verification state belongs in a throwaway `T3CODE_HOME` outside this repository; never point a server at `~/.t3/userdata`. Test evidence is kept locally, not committed.

## Repository workflow and recovery

See [GIT_WORKFLOW.md](GIT_WORKFLOW.md) for branch, commit, checkpoint, publication and fresh-clone recovery procedures.

## Known limitations

- **Credential cards** (`request_secret`): values are unencrypted files readable by the OS user, kept 4 hours by default (`ttlMinutes`, `lifetime: "run"`), revocable from the card, and redacted from Aether's own stores. Provider-owned logs (`~/.claude`, `~/.codex`) are not protected. Plan: `docs/roadmap/credential-hardening-plan.md`; long-term design: `docs/roadmap/credential-broker-prd.md`.
- **Antigravity**: both accounts signed in and verified live (2026-11-28). Account 1 lists 5 models, account 2 lists 11; Gemini models offer Low/Medium/High (Hydrogen and Neon also Extra) thinking.
- Claude transcripts do not record which account wrote them, and both configured Claude profiles symlink `projects/` to the shared `~/.claude/projects`, so History shows those sessions under Claude Code without an account. Aether threads do record the account of every turn.
- Claude sessions load the owner's global plugin MCP servers (about 15–18 sign-in notices per session); Codex loads its global MCP servers.
- About 140 inherited "T3 Code" strings remain in rarely seen remote/Connect copy and in the add-account note.
- The manual model picker lists paid OpenCode Vertex models without a billing badge; automatic fallback never picks them. Subscription Claude and Codex models show billing "unknown", so Free Models Only never falls back to them.
- `delegate_task` is capped at depth 3 and 12 active tasks (`AETHER_DELEGATION_MAX_DEPTH`, `AETHER_DELEGATION_MAX_ACTIVE`, `apps/server/src/aether/delegationLimits.ts`).
- Storage: Settings → Maintenance → Storage & Cleanup (scan, then clean). Free-space guard in `apps/server/src/aether/diskGuard.ts` (worktree creation and setup scripts). Upstream #25843 and #9085 are only partly fixed upstream: orphaned worktrees and worktrees of archived threads deleted from the web are listed, never removed. That matches the "never delete uncertain data" rule.
- `storageCleanup.test.ts` "on a git worktree's dev home, a custom worktrees folder ends kept" fails on this checkout with and without Aether changes (environment-dependent dev-home detection).
- Product name "Aether (Beta)" at version 0.1.14 (upstream version line); the V1 checkpoint is the git tag.
- 5 dependency advisories remain open ([SECURITY_TRIAGE.md](SECURITY_TRIAGE.md)). OSV-Scanner sends package names and versions to osv.dev; Semgrep fetches `p/default` with metrics off.
- 24 `scripts/build-desktop-artifact.test.ts` failures pre-date Aether (upstream assertions and macOS fixtures).
