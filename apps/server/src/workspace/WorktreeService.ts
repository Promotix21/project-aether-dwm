// @effect-diagnostics nodeBuiltinImport:off -- Compares worktree paths and checks that they still exist.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import {
  AetherError,
  type AetherWorktreeEntry,
  type AetherWorktreeInspectInput,
  type AetherWorktreeInspectResult,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";

import type * as ProjectService from "../project/ProjectService.ts";
import type * as VcsProcess from "../vcs/VcsProcess.ts";
import { auditRepository, type GitRunner, type WorktreeFacts } from "./WorktreeAudit.ts";
import { assessCleanup, deriveLifecycle, runningProcessCwds } from "./WorktreeLifecycle.ts";

const GIT_OUTPUT_LIMIT = 32 * 1024 * 1024;
const toError = (cause: unknown) =>
  new AetherError({ reason: cause instanceof Error ? cause.message : String(cause) });

const within = (parent: string, child: string) => {
  const relative = NodePath.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !NodePath.isAbsolute(relative));
};

const realOrResolved = (target: string) => {
  try {
    return NodeFS.realpathSync(target);
  } catch {
    return NodePath.resolve(target);
  }
};

/**
 * Read-only worktree inventory for a project, built from Git's own worktree list and run through
 * the server's asynchronous VCS process layer so it never blocks the event loop. It reports and
 * explains; it never removes, moves or prunes anything.
 */
export const makeWorktreeInspection = Effect.fn("WorktreeInspection.make")(function* (deps: {
  readonly projects: ProjectService.ProjectService["Service"];
  readonly sql: SqlClient.SqlClient;
  readonly vcs: VcsProcess.VcsProcess["Service"];
  /** Folder new Aether-managed worktrees are created in, followed by earlier locations. */
  readonly managedDirectories: () => Effect.Effect<ReadonlyArray<string>>;
}) {
  const { projects, sql, vcs } = deps;
  const services = yield* Effect.context<never>();
  const runPromise = Effect.runPromiseWith(services);

  const run: GitRunner = async (cwd, args, timeoutMs) => {
    try {
      const output = await runPromise(
        vcs.run({
          operation: "AetherWorktree.inspect",
          command: "git",
          args: ["--no-optional-locks", ...args],
          cwd,
          allowNonZeroExit: true,
          timeoutMs: timeoutMs ?? 15_000,
          maxOutputBytes: GIT_OUTPUT_LIMIT,
        }),
      );
      return { exitCode: output.exitCode, stdout: output.stdout };
    } catch {
      return null;
    }
  };

  const repositoryOf = async (root: string): Promise<string | null> => {
    const common = await run(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    if (common === null || common.exitCode !== 0) return null;
    const dir = common.stdout.trim();
    if (dir === "") return null;
    return NodePath.basename(dir) === ".git" ? NodePath.dirname(dir) : dir;
  };

  const sessionCwds = Effect.fn("WorktreeInspection.sessions")(function* (projectId: string) {
    const rows = yield* sql<{ cwd: string | null }>`
      SELECT json_extract(s.payload_json, '$.cwd') AS cwd
      FROM orchestration_v2_projection_provider_sessions s
      JOIN orchestration_v2_projection_threads t ON t.thread_id = s.thread_id
      WHERE t.project_id = ${projectId}
        AND t.deleted_at IS NULL
        AND json_extract(s.payload_json, '$.status') IN ('ready', 'starting', 'running')`;
    return rows.flatMap((row) => (row.cwd === null || row.cwd === "" ? [] : [row.cwd]));
  });

  const inspect = Effect.fn("WorktreeInspection.inspect")(function* (
    input: AetherWorktreeInspectInput,
  ) {
    const found = yield* projects.getById(input.projectId).pipe(Effect.mapError(toError));
    if (found._tag === "None")
      return yield* new AetherError({ reason: `Project ${input.projectId} does not exist.` });
    const projectRoot = found.value.workspaceRoot;
    const managedDirectories = yield* deps.managedDirectories();
    const managedDirectory = managedDirectories[0] ?? "";
    const active = yield* sessionCwds(input.projectId).pipe(Effect.mapError(toError));
    const processCwds = yield* Effect.promise(() => runningProcessCwds());

    const repository = yield* Effect.promise(() => repositoryOf(projectRoot));
    const empty = {
      projectId: input.projectId,
      projectRoot,
      repository,
      managedDirectory,
      hasRemote: false,
      worktrees: [],
      sharedCheckoutWarning: null,
      summary: {
        total: 0,
        outsideManagedStorage: 0,
        cleanupEligible: 0,
        cleanupBlocked: 0,
        reclaimableBytes: 0,
      },
    } satisfies AetherWorktreeInspectResult;
    if (repository === null) return empty;

    const audit = yield* Effect.promise(() => auditRepository(repository, { run }));
    const remotes = yield* Effect.promise(() => run(repository, ["remote"]));
    const hasRemote = (remotes?.stdout ?? "").trim() !== "";

    const all: ReadonlyArray<WorktreeFacts> = [audit.repository, ...audit.worktrees];
    const paths = all.map((facts) => facts.path);
    const sessionsFor = (path: string) =>
      active.filter((cwd) => {
        if (!within(path, cwd)) return false;
        // A session inside a more specific worktree belongs to that one.
        return !paths.some((other) => other !== path && within(path, other) && within(other, cwd));
      }).length;

    const entries: Array<AetherWorktreeEntry> = all.map((facts, index) => {
      const sessions = sessionsFor(facts.path);
      const assessment = assessCleanup(facts, {
        activeSessionCwds: active,
        processCwds,
      });
      const resolved = realOrResolved(facts.path);
      return {
        path: facts.path,
        isPrimary: index === 0,
        managed: managedDirectories.some((directory) =>
          within(realOrResolved(directory), resolved),
        ),
        branch: facts.branch,
        head: facts.head,
        lifecycle: deriveLifecycle(facts, null, sessions) as AetherWorktreeEntry["lifecycle"],
        locked: facts.locked,
        missing: facts.prunable || !NodeFS.existsSync(facts.path),
        trackedChanges: facts.trackedChanges,
        untracked: facts.untracked,
        significantIgnored: facts.significantIgnored,
        unpushedCommits: facts.unpushedCommits,
        pushed: facts.pushed,
        integrationRef: facts.integrationRef,
        integrated: facts.integrated,
        lastActivityMs: facts.lastActivityMs,
        sizeBytes: facts.sizeBytes,
        activeSessions: sessions,
        cleanup: {
          eligible: assessment.eligible,
          blockers: assessment.blockers,
          notes: assessment.notes,
        },
      };
    });

    const crowded = entries.find((entry) => entry.activeSessions > 1);
    const linked = entries.filter((entry) => !entry.isPrimary);
    const eligible = linked.filter((entry) => entry.cleanup.eligible);
    return {
      projectId: input.projectId,
      projectRoot,
      repository,
      managedDirectory,
      hasRemote,
      worktrees: entries,
      sharedCheckoutWarning:
        crowded === undefined
          ? null
          : `${crowded.activeSessions} live sessions are working in ${crowded.path}. Concurrent agents editing one checkout can overwrite each other; start parallel work in a managed worktree.`,
      summary: {
        total: linked.length,
        outsideManagedStorage: linked.filter((entry) => !entry.managed).length,
        cleanupEligible: eligible.length,
        cleanupBlocked: linked.length - eligible.length,
        reclaimableBytes: eligible.reduce((total, entry) => total + (entry.sizeBytes ?? 0), 0),
      },
    } satisfies AetherWorktreeInspectResult;
  });

  return { inspect };
});
