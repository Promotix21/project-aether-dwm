# Aether V1: install, launch and daily use

Aether is a desktop workspace for Codex, Claude Code, Google Antigravity and OpenCode. One conversation can move between providers and accounts without losing its task, decisions or project knowledge.

## Install and launch

```sh
sudo dpkg -i /data/projects/aether-build/release/Aether-0.1.14-amd64.deb
# or run the portable build directly:
/data/projects/aether-build/release/Aether-0.1.14-x86_64.AppImage
```

Launch from **Activities → Aether (Beta)**, or run `aether-workspace`. Your data lives in `~/.aether-workspace` and survives upgrades: install a newer `.deb` over the old one. To uninstall, run `sudo apt remove aether-workspace`. Your data stays in place.

## Start a project

1. Click **Add project** and pick the repository folder.
2. Open **Aether** in the sidebar, then **Brain → Initialize**. Aether reads the repository (manifests, docs, git history) and records what it learns, with evidence.
3. Open **History** to find earlier Claude, Codex, OpenCode and Antigravity sessions that ran in this folder. **Recover into Brain** turns a past session into project knowledge.

Each new conversation, and each provider or account switch, receives the relevant Brain knowledge automatically. The Aether overview lists every delivery.

## Accounts

Every provider can have several accounts. In Aether, each account is a provider **instance**: **Settings → Providers → Add provider**, pick the provider, then name the account. Aether never copies credentials; each account uses its own existing login.

| Account kind         | How to point Aether at it                                                                                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code profile  | **Binary path**: the profile's own `claude`, e.g. `~/.claude-digitalmato/.local/bin/claude`. **Environment**: `HOME` = the profile home, e.g. `/home/you/.claude-digitalmato`. This matches what a `claude-d` style wrapper does. |
| Antigravity (Google) | Add one Antigravity instance per Google account, then **Sign in** on each. Every instance keeps its own sign-in, so your terminal `agy` login is not touched.                                                                     |
| Codex, OpenCode      | Use the existing login and configuration. Nothing to set up.                                                                                                                                                                      |

Rename an account by editing its display name. Turn it off with its switch. Removing an account only deletes Aether's settings for it, never the provider's own login or sessions.

## Pick a provider, account and model

In the model picker under the message box, each account has its own entry in the left rail (for example "Claude (claude)" and "Claude (claude-d)"). Pick an account and model before sending, or switch during a conversation. The conversation carries over: the new account receives a handoff with the task, decisions, changed files, pending work and Brain knowledge. Accounts never open each other's private sessions. The "Context handoff" line in the conversation shows each switch. Hover a model there to see which account ran it. To tell accounts apart at a glance, give one an **Accent color** in its provider settings.

## Fallback when a limit is reached

**Aether → Provider fallback** sets what happens when an account hits its usage limit or stops responding:

- **Wait** for the limit to reset and resume the same account.
- **Ask** offers the other ready accounts, each labelled free, subscription or usage-billed.
- **Auto** moves to the first ready entry in your priority list.

Order the list globally, or override it for one project under **This project**. Each account is a separate entry, so you choose whether a second account of the same provider is allowed. **Free Models Only** restricts automatic moves to free models, such as OpenCode's `-free` models. Aether never moves a conversation to a usage-billed model on its own, never tries the same account twice in one recovery, and only uses accounts you listed. A limit on one account does not block your other accounts.

## Skills, security and delegation

- **Skills**: built-in security skills activate from the task. Project skills stay inactive until you trust them.
- **Security**: run a scan from **Aether → Security**. Gitleaks, OSV-Scanner and Semgrep are used when installed ([scanner setup](./security-scanners.md)).
- **Delegation**: an agent can hand part of a task to a worker in its own git worktree and review the result before anything merges.

The terminal, files, diff and browser preview are in the panels on the right of each conversation.

## Storage and disk safety

Open **Settings → Maintenance → Storage & Cleanup**.

1. Click **Scan storage**. Nothing is deleted. The scan shows free space on the drive that holds Aether's data and on the worktree drive, the size of Aether's application data, logs, browser artifacts, provider caches and worktrees, worktree size per project, and the amount that can be recovered.
2. Open **Scan and cleanup results** to see every item. **Can be removed** items give the reason. **Protected** items say why they are kept.
3. Click **Clean safe items** to remove only what the scan marked removable. Each item is checked again just before removal, and the result shows the space actually recovered.

What a manual cleanup may remove when you have not set your own worktree rules:

- Worktrees whose thread was archived or settled and that have no commits beyond the project branch, worktrees whose branch was merged, and worktrees whose threads you deleted.
- Rotated logs older than 14 days and browser artifacts older than 30 days. The current log files are never touched.

Always kept: worktrees with an open terminal, a running agent or an active thread, worktrees shared by other active threads, uncommitted or hidden edits, unpushed or unmerged commits, untracked or ignored files (only `node_modules` counts as disposable), nested repositories or worktrees, submodules with local work, locked or paused (rebase, merge) worktrees, worktrees no thread owns, and your project folders. Removal uses `git worktree remove`; local branches are never deleted.

If cleanup removed a conversation's worktree, the conversation shows **This conversation's worktree was cleaned up**. Its history and branch are kept, and your next message recreates the worktree from that branch.

Automatic worktree cleanup stays **off** until you turn on a rule under **Settings → Worktrees → Cleanup**. Rotated logs and browser artifacts expire automatically (14 and 30 days); change either under **Artifacts and logs** in the same Maintenance page.

**Where things are stored**

| What                                       | Location                                                            |
| ------------------------------------------ | ------------------------------------------------------------------- |
| Conversations, settings, Brain, accounts   | `~/.aether-workspace/userdata` (never cleaned)                      |
| Logs (bounded: 10 rotated files per trace) | `~/.aether-workspace/userdata/logs`                                 |
| Provider catalog caches                    | `~/.aether-workspace/caches`                                        |
| New worktrees                              | `/data/aether-worktrees` (Settings → Worktrees → Worktree location) |
| Electron cache                             | `~/.config/aether-workspace`                                        |

**Low disk protection.** Aether checks the drive that will receive the files. Below 30 GB free the Storage page shows **Low**. Below 20 GB it pauses project setup scripts (dependency installs and builds). Below 10 GB it refuses to create new worktrees. To change a limit, start Aether with `AETHER_DISK_WARNING_GB`, `AETHER_DISK_RESTRICT_GB` or `AETHER_DISK_CRITICAL_GB` set.

**Delegation limits.** An agent can delegate at most 3 levels deep, and at most 12 delegated tasks run at once. Set `AETHER_DELEGATION_MAX_DEPTH` or `AETHER_DELEGATION_MAX_ACTIVE` to change them.
