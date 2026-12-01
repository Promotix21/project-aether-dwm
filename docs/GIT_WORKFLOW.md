# Git workflow, publication and session recovery

## Canonical repository

| Item                | Value                                                |
| ------------------- | ---------------------------------------------------- |
| Project             | Project Aether                                       |
| Official repository | https://github.com/Promotix21/project-aether-dwm     |
| Primary remote      | `origin`                                             |
| Stable branch       | `main`                                               |
| Upstream remote     | `upstream` → https://github.com/pingdotgg/t3code.git |

`origin` is the only publication target. `upstream` exists so Aether can compare and merge
T3 Code changes; never push Aether work to `upstream`.

## Branch model

- `main` is always the latest validated development state.
- Substantial work happens on `feat/<topic>` or `maint/<topic>` branches, merged back into `main`
  after tests pass.
- Release checkpoints are annotated tags on `main` or on the release commit. Do not move, delete
  or retag an existing tag.
- Never force-push `main` or rewrite published history without explicit owner approval.

## Commits

- Conventional titles, imperative and specific: `fix(server): keep HOME-profile accounts isolated`.
- One logical change per commit. Do not stage unrelated files with `git add .`; review
  `git status` and `git diff` first.
- Do not commit generated installers, dependency directories, build output, runtime databases,
  logs, caches, provider authentication data or private evidence.
- Verify that no secret or personal data enters the diff before committing.

## Checkpoints before repository changes

Before changing remotes, tags or published history:

```sh
git for-each-ref --format='%(refname) %(objectname)' refs/heads refs/tags > /tmp/aether-refs.txt
git bundle create /outside/repo/aether-recovery-$(date +%F).bundle --all
```

Store the bundle and refs manifest outside the repository. `git bundle verify <file>` must report
a complete history.

## Publication checklist

1. `git status` is clean and the branch is `main` (or the intended release branch).
2. `git remote -v` shows `origin` as the canonical repository and `upstream` as T3 Code.
3. Type checks, lint and relevant tests pass.
4. A secret scan of the current tree and the reachable history is clean, or every finding is a
   reviewed test fixture in public upstream history.
5. Documentation status and handoff files reflect the published state.
6. Push explicitly; never use `git push --mirror`, `git push --all` or a bulk `--tags` push.

```sh
git push origin main
git push origin refs/tags/aether/v1.0.3-maint:refs/tags/aether/v1.0.3-maint
```

## Security rules for a public repository

Never publish:

- API keys, access tokens, OAuth credentials, refresh tokens or provider session cookies.
- Claude, Codex, Antigravity, OpenCode or other provider authentication data.
- SSH keys, signing keys, certificates containing private keys or real credential files.
- `.env` files with real values, local SQLite databases, Project Brain data or knowledge graphs.
- Conversation histories, agent transcripts, private session handovers or client data.
- `~/.aether-workspace`, provider home directories, logs, caches and machine-specific configs.

A clean working tree does not prove a clean history. A new sensitive file must also be checked
against every commit that will be published. If unsafe history is found, stop the push, preserve
the local repository and prepare a safe publication strategy; do not rewrite history without
explicit approval.

## Session recovery from a fresh clone

1. Clone the official repository and confirm `origin`:

   ```sh
   git clone https://github.com/Promotix21/project-aether-dwm.git aether
   cd aether
   git remote -v
   git log --oneline -5
   ```

2. Read `AGENTS.md`, `docs/DEVELOPMENT_STATUS.md`, this file and `docs/HANDOFF.md`.
3. Use the checked-in toolchain: Node from `.nvmrc`, pnpm from `packageManager`, and the
   lockfile. Run `corepack pnpm install --frozen-lockfile`.
4. Confirm the expected structure exists: `apps/` (desktop, web, server, mobile, marketing),
   `packages/` (contracts, client-runtime, provider adapters), `apps/server/src/aether/`
   (Brain, history, skills, security, graph, context), `docs/`, `scripts/`, `skills/` and the
   database schema/migrations under `apps/server`.
5. Run the checks named in `AGENTS.md` (`vp run check:changed` before pushing; targeted
   `vp test run <files>` while iterating).
6. Do not copy workstation state into the clone. Configure providers and accounts locally.

If the clone is missing a file that `docs/HANDOFF.md` says exists, treat the documentation as
stale and fix the documentation as part of the next commit.

## Release checkpoints

| Tag                        | Meaning                                             |
| -------------------------- | --------------------------------------------------- |
| `aether/upstream-baseline` | T3 Code revision the Aether foundation started from |
| `aether/v0.1.14`           | Installer release 0.1.14                            |
| `aether/v1.0.0`            | Project Aether V1                                   |
| `aether/v1.0.1-maint`      | Storage safety, disk guards, delegation limits      |
| `aether/v1.0.2-maint`      | Context meter, context warnings, Refresh Context    |
| `aether/v1.0.3-maint`      | Provider-independent OpenCode Browse                |

Maintenance continues through an external development session, never through the running Aether
application's own provider sessions.
