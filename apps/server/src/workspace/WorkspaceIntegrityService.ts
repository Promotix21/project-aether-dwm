// @effect-diagnostics nodeBuiltinImport:off -- Resolves candidate paths against the local disk.
import * as NodePath from "node:path";

import {
  AetherError,
  CommandId,
  type AetherWorkspaceInspectInput,
  type AetherWorkspaceInspectResult,
  type AetherWorkspaceRemapInput,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as SqlClient from "effect/sql/SqlClient";

import type * as ProjectService from "../project/ProjectService.ts";
import {
  findExternalSourceTrees,
  inspectWorkspace,
  type TouchedItem,
  type WorkspaceInspection,
} from "./WorkspaceIntegrity.ts";

const ITEM_ROW_LIMIT = 6_000;
const toError = (cause: unknown) =>
  new AetherError({ reason: cause instanceof Error ? cause.message : String(cause) });

const plain = (inspection: WorkspaceInspection) => ({
  root: inspection.root,
  exists: inspection.exists,
  gitRoot: inspection.gitRoot,
  branch: inspection.branch,
  remote: inspection.remote,
  sourceFileCount: inspection.sourceFileCount,
  entries: inspection.entries,
  placeholderOnly: inspection.placeholderOnly,
  insideAppData: inspection.insideAppData,
  issues: inspection.issues,
});

/**
 * Brain-independent workspace inspection and safe remapping for one project. Remapping only
 * changes the registered root: files, Git history, remotes and conversations stay where they are.
 */
export const makeWorkspaceIntegrity = (deps: {
  readonly projects: ProjectService.ProjectService["Service"];
  readonly sql: SqlClient.SqlClient;
  readonly appDataDir: string;
  /** Overrides for tests; production uses the OS defaults. */
  readonly homeDir?: string;
  readonly tmpDirs?: ReadonlyArray<string>;
}) => {
  const { projects, sql, appDataDir } = deps;
  const environment = {
    ...(deps.homeDir === undefined ? {} : { homeDir: deps.homeDir }),
    ...(deps.tmpDirs === undefined ? {} : { tmpDirs: deps.tmpDirs }),
  };

  const project = Effect.fn("WorkspaceIntegrity.project")(function* (
    projectId: AetherWorkspaceInspectInput["projectId"],
  ) {
    const found = yield* projects.getById(projectId).pipe(Effect.mapError(toError));
    return yield* Effect.fromOption(found).pipe(
      Effect.mapError(() => new AetherError({ reason: `Project ${projectId} does not exist.` })),
    );
  });

  const rowsFor = Effect.fn("WorkspaceIntegrity.rows")(function* (projectId: string) {
    const items = yield* sql<{ payload: string }>`
      SELECT i.payload_json AS payload
      FROM orchestration_v2_projection_turn_items i
      JOIN orchestration_v2_projection_threads t ON t.thread_id = i.thread_id
      WHERE t.project_id = ${projectId} AND i.type IN ('file_change', 'command_execution')
      ORDER BY i.updated_at DESC
      LIMIT ${ITEM_ROW_LIMIT}`;
    const cwds = yield* sql<{ cwd: string | null }>`
      SELECT DISTINCT json_extract(s.payload_json, '$.cwd') AS cwd
      FROM orchestration_v2_projection_provider_sessions s
      JOIN orchestration_v2_projection_threads t ON t.thread_id = s.thread_id
      WHERE t.project_id = ${projectId}
      ORDER BY s.updated_at DESC`;
    return { items, cwds };
  });

  const inspect = Effect.fn("WorkspaceIntegrity.inspect")(function* (
    input: AetherWorkspaceInspectInput,
  ) {
    const found = yield* project(input.projectId);
    const rows = yield* rowsFor(input.projectId).pipe(Effect.mapError(toError));
    const touched: Array<TouchedItem> = [];
    for (const row of rows.items) {
      try {
        const item = JSON.parse(row.payload) as TouchedItem;
        touched.push(item);
      } catch {
        // A malformed row cannot be evidence.
      }
    }
    const context = {
      root: found.workspaceRoot,
      appDataDir,
      approvedRoots: found.trackedFolders.map((folder) => folder.path),
      ...environment,
    };
    const sessionCwds = rows.cwds.flatMap((row) => (row.cwd === null ? [] : [row.cwd]));
    const registered = inspectWorkspace({
      root: found.workspaceRoot,
      appDataDir,
      sessionCwd: sessionCwds[0] ?? null,
      approvedRoots: context.approvedRoots,
    });
    const candidates = findExternalSourceTrees(touched, context).map((finding) => ({
      path: finding.treeRoot,
      fileChanges: touched.filter(
        (item) =>
          item.type === "file_change" &&
          item.fileName !== undefined &&
          NodePath.resolve(item.fileName).startsWith(finding.treeRoot + NodePath.sep),
      ).length,
      inspection: plain(inspectWorkspace({ root: finding.treeRoot, appDataDir })),
    }));
    candidates.sort((left, right) => right.fileChanges - left.fileChanges);
    return {
      projectId: input.projectId,
      title: found.title,
      registered: plain(registered),
      sessionCwds,
      candidates,
    } satisfies AetherWorkspaceInspectResult;
  });

  const remap = Effect.fn("WorkspaceIntegrity.remap")(function* (input: AetherWorkspaceRemapInput) {
    const found = yield* project(input.projectId);
    const blockers: Array<string> = [];
    const warnings: Array<string> = [];
    const previousRoot = found.workspaceRoot;
    const newRoot = NodePath.resolve(input.newRoot);
    const proposed = inspectWorkspace({ root: newRoot, appDataDir });
    if (!NodePath.isAbsolute(input.newRoot))
      blockers.push("The new directory must be an absolute path.");
    if (!proposed.exists) blockers.push(`${newRoot} does not exist.`);
    if (newRoot === previousRoot) blockers.push("That is already the registered directory.");
    if (previousRoot !== input.expectedCurrentRoot)
      blockers.push(
        `The registered directory changed to ${previousRoot} since this was previewed; preview again.`,
      );
    if (proposed.exists && proposed.placeholderOnly)
      warnings.push("The new directory has no source files, only scaffold files.");
    if (proposed.exists && proposed.gitRoot === null)
      warnings.push("The new directory is not a Git repository.");
    if (proposed.gitRoot !== null && proposed.gitRoot !== newRoot)
      warnings.push(`Git operations will act on the enclosing repository at ${proposed.gitRoot}.`);
    const owner = yield* projects.getByWorkspaceRoot(newRoot).pipe(Effect.mapError(toError));
    if (Option.isSome(owner) && owner.value.id !== input.projectId)
      blockers.push(`${newRoot} is already registered to the project "${owner.value.title}".`);
    warnings.push(
      "Files, Git history, remotes and conversation history are not moved or changed. Open agent sessions keep their old directory until they restart; start a new turn after stopping them.",
    );
    if (!input.confirm || blockers.length > 0)
      return { applied: false, previousRoot, proposed: plain(proposed), blockers, warnings };
    yield* projects
      .update({
        commandId: CommandId.make(`workspace-remap:${input.projectId}:${Date.now()}`),
        projectId: input.projectId,
        workspaceRoot: newRoot,
      })
      .pipe(Effect.mapError(toError));
    return { applied: true, previousRoot, proposed: plain(proposed), blockers, warnings };
  });

  return { inspect, remap };
};
