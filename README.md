# Aether

Canonical repository: **https://github.com/Promotix21/project-aether-dwm** (stable branch `main`, upstream T3 Code remote `upstream`).

Aether is an independent, local-first workspace for software projects and coding agents. Its goal is to keep a project's work and decisions available as developers move between agent providers.

This development foundation derives from T3 Code. It uses the upstream provider adapters, logical threads, Git integration, terminal support, and durable orchestration. See the [foundation audit](docs/UPSTREAM_AUDIT.md) and [feature matrix](docs/FEATURE_MATRIX.md) for verified capabilities and remaining work.

## Develop on Linux

Use Node `26.13.1`, pnpm `12.14.0`, and the checked-in lockfile. Vite+ is installed by the workspace. The desktop build uses a C compiler and `pkg-config` with libsecret development headers.

```sh
nvm use
corepack pnpm install --frozen-lockfile
corepack pnpm exec vp run --filter @t3tools/desktop ensure:electron
corepack pnpm run build:desktop
corepack pnpm --filter @t3tools/desktop start
```

For source iteration, use `corepack pnpm run dev:desktop`. Use `corepack pnpm run dev` for web development, then open the local pairing URL printed by the runner. [Environment and rollback notes](docs/DEVELOPMENT_ENVIRONMENT.md) · [Development handoff](docs/HANDOFF.md)

## Attribution

Aether is an unofficial project independent of T3 Tools Inc. and Granular. T3 Code source is used under its MIT license. Preserve the [upstream license](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES) in distributions.
