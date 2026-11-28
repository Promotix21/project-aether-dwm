# Aether V1: install, launch and daily use

Aether is a desktop workspace for Codex, Claude Code, Google Antigravity and OpenCode. One conversation can move between providers and accounts without losing its task, decisions or project knowledge.

## Install and launch

```sh
sudo dpkg -i /data/projects/aether-build/release/Aether-0.1.13-amd64.deb
# or run the portable build directly:
/data/projects/aether-build/release/Aether-0.1.13-x86_64.AppImage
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
