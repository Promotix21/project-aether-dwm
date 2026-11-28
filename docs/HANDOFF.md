# Aether development handoff

The current milestone is the locally runnable Aether desktop foundation. The branch is `aether/main`. Run `git log -1 --oneline` for the committed checkout's current head. The rollback tag `aether/upstream-baseline` is pinned to `38aaacd480fe4dba82d71fa7fe565cce15a7858f` and `upstream` points to the original T3 Code repository.

The locked install, upstream desktop build, upstream web and desktop launch, and branded Aether launch were verified on Linux. Aether now owns its native title, window identity, protocol, browser icon, profile and default state directory. It avoids copying the upstream Chromium profile or automatically installing the upstream CLI on first launch. Upstream provider, persistence and event contracts remain in use. See [test results](TEST_REPORT.md), [capabilities](PROVIDER_CAPABILITIES.md) and [feature matrix](FEATURE_MATRIX.md).

## Resume development

```sh
nvm use
corepack pnpm install --frozen-lockfile
corepack pnpm exec vp run --filter @t3tools/desktop ensure:electron
corepack pnpm run build:desktop
corepack pnpm --filter @t3tools/desktop start
```

For the managed sandbox, the verified toolchain and logs live under `/tmp/aether-dev.cByH0k`. Source its `env.sh` and set `XDG_RUNTIME_DIR` to its private `runtime/` for pnpm commands if the host runtime directory is read-only. The shell audit and rollback notes are in [Development environment](DEVELOPMENT_ENVIRONMENT.md). Pairing credentials remain in the local run context.

The full web suite has three upstream sidebar failures. Aether adds a budgeted workspace verification instruction to both portable delivery paths. The focused handoff suite passed 18 tests. The full server suite had not reported completion at the checkpoint. This machine had under 400 MiB of free space after installing and building the monorepo. Local generated asset copies were hard-linked after verifying their contents to retain both output locations. Ensure adequate disk headroom before another full build or native packaging run.

## Next engineering milestone

A live disposable fixture reached Aether but stopped before its first provider turn. Resolve the Codex app-server initialization or catalog timeout, or verify another native subscription provider, then run the task in one logical thread. The targeted `CODEX_SQLITE_HOME` setting removed the initial read-only SQLite error. Both managed-shell and host-side probes still timed out. Preserve the existing native credential profiles. Demonstrate that the receiving agent checks the repository and continues from observable context. Use `ContextHandoffService.ts`, `ContextHandoffDelivery.ts`, `ProviderSwitchService.ts`, `ProviderRuntimeRecoveryService.ts` and existing persistence migrations. Record real sessions, application-side evidence, coverage limitations and any provider-specific blockers. Keep security checks and imported-context permission boundaries in the receiving path.
