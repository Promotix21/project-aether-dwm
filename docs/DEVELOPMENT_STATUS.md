# Aether development status

Canonical repository: https://github.com/Promotix21/project-aether-dwm (`origin`, stable branch `main`). Workflow: [GIT_WORKFLOW.md](GIT_WORKFLOW.md).

**Version 1 is complete** (tag `aether/v1.0.0`, 2026-11-28) and under feature freeze. Further work comes only from daily-use feedback. Each row says what exists and how it was verified; results are in [TEST_REPORT.md](TEST_REPORT.md).

| Area                                 | State at V1                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Providers and accounts               | Codex, Claude Code, OpenCode live. Several accounts per provider are separate provider instances (Provider → Account → Model). Two Claude profile homes (`claude`, `claude-d`) verified live, isolated, with cross-account handoff. Two Antigravity accounts configured, each with its own profile; Google sign-in is the owner's one-time action. |
| Provider recovery and fallback       | Wait / ask / auto, global and per-project chains of `instance + model`, Free Models Only, billing labels, loop and duplicate prevention. A real Claude usage limit handed off automatically to OpenCode Beam Free. Limits and failures are per account, never per provider.                                                                        |
| Historical sessions                  | Read-only, project-scoped index of Claude, Codex, OpenCode transcripts and Antigravity summaries across every account home configured on an instance (including secret-stored `HOME`), deduplicated per provider session, FTS search, recovery into Brain.                                                                                         |
| Project Brain, onboarding, retrieval | Done. Evidence-backed memories, deterministic onboarding, retrieval delivered on new sessions and every provider or account switch, delivery log.                                                                                                                                                                                                  |
| Skill Library and security skills    | 18 built-in skills (17 security) shipped inside the installers; project skills untrusted until approved.                                                                                                                                                                                                                                           |
| Security Center                      | 27-control registry; built-in secrets, sensitive files, npm/pnpm and Composer audit, Gitleaks, OSV-Scanner and Semgrep, all running in the installed app. Triage in [SECURITY_TRIAGE.md](SECURITY_TRIAGE.md).                                                                                                                                      |
| Knowledge graph                      | Evidence-only edges with interactive UI.                                                                                                                                                                                                                                                                                                           |
| Delegation and workspace             | Upstream `delegate_task` into isolated worktrees (verified live after the fallback); terminal, files, diff and browser preview verified in the installed app.                                                                                                                                                                                      |
| Desktop and packaging                | DEB and AppImage at version 0.1.14 with built-in skills, Aether identity, telemetry opt-in only, hardware GPU on Pop!_OS. Menu launch, restart and in-place upgrades keep all data.                                                                                                                                                                |

## Maintenance checkpoints

- `aether/v1.0.1-maint`: storage safety, disk guards, delegation limits.
- `aether/v1.0.2-maint`: live context meter, configurable context warnings and same-thread Refresh Context ([guide](user/context-refresh.md)).
- `aether/v1.0.3-maint`: provider-independent OpenCode Browse registration, host-HOME pinning, status indicator with bounded reconnect ([guide](user/signed-in-browser.md)).

## Post-V1 backlog (not started, feature freeze)

Kanban and roadmap, Environment Health Center beyond the disk guard (CPU/RAM, ports, processes), extra skill packs, the Granular-style redesign, orchestration enhancements (nesting-depth cap for `delegate_task`, boss-worker UI), preview annotations, quality gates and release governance beyond Security Center readiness, Claude plugin-MCP isolation, and the remaining inherited "T3 Code" copy.

## Known limitations

See [HANDOFF.md](HANDOFF.md#known-limitations).
