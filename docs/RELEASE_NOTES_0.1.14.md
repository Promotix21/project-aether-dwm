# Aether 0.1.14 release notes

Two verified changes on top of V1 (0.1.13): provider-switch continuity and credential request hardening.

## Provider-switch continuity (`feat/continuity-retrieval`)

Switching providers inside a conversation no longer loses the project's deployment knowledge or current design checkpoint.

- **Continuity block.** A fresh native session or a handoff receives the latest relevant `session` checkpoint, plus the newest `deployment` records when the task is about deploying and `test-evidence` when it is about verifying. It has its own 4,200-character budget, apart from keyword ranking, and unrelated operational history is not injected.
- **IDs and tools.** Memory IDs are listed, agent-written records are labeled unverified, truncated records point at `aether_brain_search id="mem_…"` (new `id` parameter returns the full text), and the receiver is told to recover established procedures before asking the user to repeat them.
- **Approvals.** Past deployments and approvals are reference only. They never authorize a new production release; the target, source and approval must be confirmed in the current conversation.
- **Explicit supersession.** `supersedes` on `aether_brain_record` and a new `supersede` memory action replace records by ID, validated within the project. Superseded records stop competing in retrieval and stay as history.
- **Query hygiene.** Keyword queries drop stopwords and no longer prefix-match two- and three-letter words, which had pushed deployment records out of the budget.
- **Workspace continuity.** The block states the session directory, its branch and the thread branch/worktree, and warns when a continuity record names another checkout that exists on disk. T3 stores no per-command working directory; a checkout that no record names is not detected.

## Credential request hardening (`feat/credential-hardening`, 8121869c)

Pasted values are withheld from stored events, registered secrets are redacted from Aether's own stores, default lifetime is 4 hours, a saved card can be revoked, and the card copy states plainly that values are unencrypted files. Plan and limits: `docs/roadmap/credential-hardening-plan.md`.

## Not covered

Model evaluations for the changed agent-facing text (`evals/mcp-tool-use`) call paid models and have not been run. Provider-owned logs (`~/.claude`, `~/.codex`) remain outside Aether's control.
