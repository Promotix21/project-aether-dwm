# Verification report

Upstream revision `38aaacd480fe4dba82d71fa7fe565cce15a7858f`, Pop!_OS 24.04 x86-64, Node `24.14.0` (host) / `26.13.1` (managed sandbox), pnpm `12.14.0`, Vite+ `1.8.0`.

## Milestone 03 — provider fallback (2026-11-28)

| Check                                          | Kind                                           | Result                                                                                                                 |
| ---------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `ProviderFallbackPolicy.test.ts` (8)           | Unit                                           | Passed: auto-pick, unready-provider skip, loop prevention, Free Models Only, ask/wait never auto-choose, retired model |
| `ProviderFallbackWorker.test.ts` (5)           | **Simulation** of structured provider failures | Passed: episode detection, back-to-back attempt tracking, ignored failure classes, idempotent command ids              |
| OpenCode package (316, 2 new)                  | Unit                                           | Passed: only gateway `-free` models are free; Vertex-style priced backends are usage                                   |
| Security registry (4)                          | Unit                                           | Passed: 27 controls, required fields, skill links, generated doc in sync                                               |
| Server boot from source with the new worker    | Real integration (smoke)                       | HTTP 200, 0 error/defect trace lines; an auto-mode `providerFallback` block decoded with 0 settings errors             |
| Fallback after a provider-enforced usage limit | **Not executed**                               | Requires a real usage-limit event; quotas are not exhausted on purpose                                                 |

## Milestone 02 — live provider continuity (2026-11-28)

One disposable git fixture and **one logical Aether thread**. It ran on the source server (`node apps/server/src/bin.ts serve --base-dir <scratch>`), driven by `t3 thread start/send/switch`. The receiving agents got only short "continue" messages, never a restatement of the task.

| Run | Provider / model                    | Entry                                                                                | Result                                                                                                      | Repo after                 |
| --- | ----------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | -------------------------- |
| 1   | codex / gpt-6-luna                  | `thread start` (Task 1)                                                              | completed                                                                                                   | `fea7e56`, 6/6 tests       |
| 2   | claudeAgent / claude-haiku-5-5      | **manual switch**, "Continue with the remaining work."                               | Handoff item came first. Claude inspected git before editing and chose Task 2 from the handoff and NOTES.md | `ad52460`, 16/16           |
| 3   | codex / gpt-6-luna                  | switch back, Task 3                                                                  | completed (delta handoff)                                                                                   | `ec2cd2b`                  |
| 4   | codex / gpt-6-luna                  | Task 4. **Codex process killed (SIGKILL) after its first file write**                | thread `failed`: "provider event stream closed unexpectedly". No final provider summary                     | `src/audit.js` uncommitted |
| 5   | claudeAgent / claude-haiku-5-5      | switch, "The previous provider stopped unexpectedly. Continue the interrupted work." | Found the partial file, validated it against the spec, kept it and finished steps b–e                       | `cb32651`, 26/26           |
| 6   | antigravity / gemini-4-hydrogen-low | switch, Task 5                                                                       | failed to open a session (`authenticate` needs browser sign-in in the isolated profile)                     | unchanged                  |
| 7   | opencode / opencode/beam-free       | switch, "Continue the pending Task 5 from the last request."                         | Task 5 existed only in failed run 6, and the handoff carried it                                             | `1bdfaf0`, 30/30           |

Server-side records (`orchestration_v2_projection_context_handoffs`) show three handoffs: `full_thread_summary` codex→claude (runs 1–1), then `delta_since_target_last_seen` claude→codex (2–2) and codex→claude (3–4, including the failed run and `audit.js`). All have `summaryMessageId: null`, so none relied on a summary from the outgoing provider. Every commit kept the required author, and no `eval`, `Function` or logging was introduced. Gaps: usage-limit _classification_ was not triggered live, since process loss stood in for exhaustion. Upstream `UsageLimitRecoveryWorker` only waits for the reset and resumes the same provider. Automatic cross-provider failover is not implemented.

Automated checks this milestone:

| Check                                        | Result                                                                           |
| -------------------------------------------- | -------------------------------------------------------------------------------- |
| `apps/server/src/cli/thread.test.ts`         | 25 passed, including 2 new `thread switch` tests                                 |
| `scripts/aether-disk-guard.test.ts`          | 5 passed                                                                         |
| `apps/server` typecheck (`vp run typecheck`) | exit 0, no diagnostics in changed files                                          |
| Full server suite                            | **Not run.** About 100 MiB free; the disk guard refuses below 20 GiB             |
| Sidebar browser failures (3)                 | Not rerun. Still classified as upstream: they fail on the pinned upstream source |

## Foundation checks (milestone 01)

| Check                                 | Status                  | Evidence                                                                                                   |
| ------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------- |
| Pinned build and launch               | Passed                  | Frozen install across 45 workspaces. Desktop pipeline and preload check passed. Electron launched in Xvfb. |
| Desktop tests                         | Passed on focused retry | 1,323 passed initially. Two file-mode failures came from a `077` umask and passed (27 tests) with `022`.   |
| Web tests                             | Failed (upstream)       | 8,219 passed. 3 `Sidebar.browser.test.tsx` assertions failed on the pinned upstream source.                |
| Marketing / OpenCode adapter packages | Passed                  | 5 and 314 tests.                                                                                           |
| Aether identity and continuity tests  | Passed                  | 23 desktop tests and 101 server tests.                                                                     |
