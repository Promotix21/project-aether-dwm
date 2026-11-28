# Local JavaScript environment audit

Verified on Pop!_OS 24.04 on November 28, 2026. Node `26.13.1` is both the latest stable version and the latest LTS at the time of the audit. Node `24.22.3` is the latest patch on the existing Krypton LTS line. The Node `27.0.0` alpha is a prerelease. [Node release index](https://nodejs.org/dist/index.json) · [Release schedule](https://nodejs.org/en/about/previous-releases)

| Tool           | Before                       | After and availability                                                                                                                                                                                                                                          |
| -------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js        | NVM `24.14.0`                | **Default is now `26.13.1`** (latest LTS, Lithium; `nvm alias default 26.13.1`, NVM LTS aliases refreshed). `24.14.0` stays installed for projects whose `.nvmrc` says `24`.                                                                                    |
| npm            | `11.9.0`                     | `11.9.0` with Node 24 and stable `12.2.3` with Node 26. The latest npm requires at least Node `24.15.0` on the 24.x line. [npm metadata](https://registry.npmjs.org/npm/12.2.3)                                                                                 |
| pnpm           | `10.30.3`                    | `10.30.3` with Node 24, stable `12.23.0` with Node 26, and exact `12.14.0` for Aether. [pnpm release](https://github.com/pnpm/pnpm/releases/tag/v12.23.0)                                                                                                       |
| Corepack       | `0.34.6`                     | `0.34.6` with Node 24 and `0.36.0` with Node 26. The new Corepack version has the same Node 24 minimum as npm 12. [Corepack release](https://github.com/nodejs/corepack/releases/tag/v0.36.0) · [Corepack metadata](https://registry.npmjs.org/corepack/0.36.0) |
| Yarn           | Classic `1.22.22`            | Classic remains available in the Node 24 profile. Modern Yarn `4.19.0` is separately available to projects that pin it. [Classic registry](https://registry.npmjs.org/yarn/latest) · [Modern registry](https://registry.npmjs.org/@yarnpkg/cli-dist/latest)     |
| Bun            | Absent from PATH             | Available upstream at `1.4.5`. No project in this audit required a host installation. [Bun release](https://github.com/oven-sh/bun/releases/tag/bun-v1.4.5)                                                                                                     |
| NVM            | `0.40.1`                     | Kept the existing manager. Fresh-shell switching verified. `0.41.0` is available upstream. No fnm, Volta, mise or asdf executable was found on PATH. [NVM release](https://github.com/nvm-sh/nvm/releases/tag/v0.41.0)                                          |
| Vite and Vite+ | Absent from global PATH      | Aether uses its locked Vite catalog and Vite+ `1.8.0`. Standalone Vite `8.4.0` is available. [Vite registry](https://registry.npmjs.org/vite/latest) · [Vite+ registry](https://registry.npmjs.org/vite-plus/latest)                                            |
| TypeScript     | Global `5.9.3` under Node 24 | Kept for older projects. Current stable is `7.0.2`. Aether uses the upstream-pinned native checker and workspace tooling. [TypeScript registry](https://registry.npmjs.org/typescript/latest)                                                                   |
| Git            | `/usr/bin/git` `2.43.0`      | System Git remains installed. The upstream stable `2.56.1` tag was observed. [Git tags](https://github.com/git/git/tags)                                                                                                                                        |
| Codex CLI      | `0.172.0` in NVM Node 24     | Continues to resolve from the default Node 24 profile.                                                                                                                                                                                                          |

## Executable precedence and compatibility

**2026-11-28 maintenance.** New terminals resolve Node `26.13.1`, npm `12.2.3`, Corepack `0.36.0` and pnpm `12.23.0` (installed as Corepack's global default, so unpinned folders don't prompt). Projects with a `packageManager` field still get their pinned pnpm (Aether: `12.14.0`). Global CLIs that were installed under Node 24 (`codex`, `opencode`, `eslint`, `pm2`, `tsc`, `vercel`, `wrangler`, …) were not reinstalled or upgraded: a guard in `.bashrc` and `.profile` appends `~/.nvm/versions/node/v24.14.0/bin` after the active NVM bin, so they stay on PATH and run on the selected Node. The root-owned `/usr/local/bin/node`, `/usr/local/bin/npm` and the `~/.local/bin` links still point at `24.14.0` for programs started without a login shell. Backup of the NVM aliases and startup files: `~/.nvm/.aether-maint-backup-20261128-230855/`. To roll back: `nvm alias default 24.14.0`, then remove the `_legacy_node_globals` block from both files.

Both `~/.local/bin` and `/usr/local/bin` have compatibility links for Node and npm that resolve to NVM's `24.14.0` installation. `~/.local/bin/npx` also resolves there. The last user PATH exports had placed the local links ahead of NVM. An end-of-file guard in `.bashrc` and `.profile` now gives the selected NVM bin directory precedence when it contains a Node executable. The existing links and NVM default alias are intact.

No global webpack, Rollup, esbuild, Turbo or Nx executable was found on PATH. Existing global tooling includes ESLint, Playwright, nodemon, PM2, provider CLIs and other application-specific tools in the Node 24 profile. These tools stay with the profile that installed them. Availability on Node 26 is project-specific. GitHub and npm registry connectivity were verified directly.

The SessionForge manifest requires Node `>=24.0.0` and has an npm lockfile. The named SynergyHub directories inspected here expose no root JavaScript pin. A usable JavaScript manifest for the active Velaro or KalpAI checkout was not identified in the bounded directory check. The audit did not build or update existing projects. Their manifests, lockfiles and project-local version selections remain the authority when opening them.

## Switching and rollback

```sh
nvm use 26.13.1
node --version
npm --version
pnpm --version
nvm use 24.14.0
```

The new toolchain resides in `~/.nvm/versions/node/v26.13.1/`. Bash startup backups are in `/home/rajthecypher/.nvm/.aether-shell-backup.qPPvuW/`. To undo the precedence fix, remove the appended guard from each startup file or restore its backup after checking for later user edits. To roll back Node selection, run `nvm use 24.14.0`. Removing the new version is optional and should be done only after switching away from it and checking that Aether has another Node `26.13.1` toolchain available.

For Aether use official Node `26.13.1`, `pnpm@12.14.0` and the checked-in lockfile. In a managed shell with a read-only `/run/user` location, give pnpm a private, user-owned `XDG_RUNTIME_DIR` with mode `0700`. Keep the desktop runtime environment separate so the desktop session retains its ordinary graphical and keyring plumbing.
