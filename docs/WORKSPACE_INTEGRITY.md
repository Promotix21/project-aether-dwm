# Workspace integrity and worktree hygiene

## Decision

A project's `workspaceRoot` is the one canonical source directory. Every provider adapter takes its
cwd from `RuntimePolicy.resolve` (`thread.worktreePath ?? project.workspaceRoot`). Brain context never
chooses a directory.

Named projects are scaffolded (README, `assets/icon.svg`) under the Aether data directory. That root is
valid but is not a place a person chose, so it is reported as `inside-app-data` and `placeholder-only`.

## What is enforced, and what is only detected

- Enforced: the process cwd of Claude, Codex and every ACP-based provider (`provider-acp` uses `runtimePolicy.cwd`).
- Guidance, brain independent: every fresh native session receives `workspaceDirective` (`WorkspaceIntegrity.ts`).
- Detected, not prevented: at the start of the next run, the previous run's `file_change` and write-style
  `command_execution` items are checked against the root, approved worktrees, tracked folders and expected
  external locations (temp, Downloads, caches, provider scratch). A competing tree produces a `system_notice`
  and a `workspace-integrity` log entry. Shell parsing is heuristic; no provider sandbox is claimed.
- Recovery: Aether workspace > Workspace directory previews and then applies a remap through
  `ProjectService.update`. It changes only the registered root. Conversations, files, Git history and remotes
  are untouched. Open sessions pick the new root on their next start.

## Worktrees

Managed storage already exists (`worktreesDirectory` setting, default `<baseDir>/worktrees`, previous
directories remembered). The clutter comes from external agent sessions running `git worktree add ../x`.
`WorktreeAudit.ts` and `WorktreeLifecycle.ts` are read-only: discovery from `git worktree list --porcelain`
and common dirs, lifecycle, a conservative cleanup dry run, an isolation policy and a `git worktree move`
migration plan. Nothing in them removes or moves a directory.

`node scripts/aether-worktree-audit.ts <dir> [--managed <dir>] [--already-managed <dir>]` prints the audit.

Cleanup treats every unknown as blocking. Pushed, merged and deployed are separate: only "merged into a known
integration ref" counts, and the integration ref is never assumed to be `main`.
