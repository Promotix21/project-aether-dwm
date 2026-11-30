// @effect-diagnostics nodeBuiltinImport:off -- Opens the Aether state file next to the server state.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import {
  AetherError,
  type AetherBrowseStatus,
  type AetherControlUpdateInput,
  type AetherGraph,
  type AetherHistoryIndexResult,
  type AetherHistorySearchResult,
  type AetherHistorySessionDetail,
  type AetherMemory,
  type AetherMemoryListResult,
  type AetherOnboardResult,
  type AetherOverview,
  type AetherScanResult,
  type AetherSecurityOverview,
  type AetherSkillActivateResult,
  type AetherSkillListResult,
  type AetherSkillReadResult,
  type AetherFindingUpdateInput,
  type AetherGraphInput,
  type AetherHistorySearchInput,
  type AetherMemoryActionInput,
  type AetherMemoryListInput,
  type AetherMemoryUpsertInput,
  type AetherProjectFallback,
  type AetherRetrieveInput,
  type AetherRetrieveResult,
  type AetherScanInput,
  type AetherSkillUpdateInput,
  type ProjectId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import * as SecretResolver from "@t3tools/secret-provider-core/server/SecretResolver";
import * as Option from "effect/Option";

import { ServerConfig } from "../config.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ProjectService from "../project/ProjectService.ts";
import {
  applyOnboarding,
  countMemories,
  getMemory,
  getProfile,
  listMemories,
  memoryAction,
  CONTINUITY_GUIDANCE,
  renderContinuityContext,
  renderMemoryContext,
  retrieveContinuity,
  retrieveMemories,
  upsertMemory,
} from "./brain.ts";
import { workspaceContinuityNote } from "./workspaceContinuity.ts";
import { graphCounts, queryGraph, rebuildGraph } from "./graph.ts";
import {
  countHistory,
  defaultHistoryHome,
  type HistoryHome,
  historyLocationsFor,
  indexHistory,
  readHistorySession,
  recapSession,
  searchHistory,
} from "./history.ts";
import { analyzeRepository, type ObservedEdge } from "./repoAnalysis.ts";
import {
  countOpenFindings,
  runScans,
  securityOverview,
  updateControl,
  updateFinding,
} from "./security.ts";
import {
  activateSkills,
  loadSkillCatalog,
  renderSkillContext,
  skillRoots,
  updateSkillState,
} from "./skills.ts";
import { redact } from "./redact.ts";
import { sharedBrowseSupervisor } from "./browse.ts";
import { type AetherDb, nowIso, openAetherDb } from "./store.ts";

const isAetherError = Schema.is(AetherError);
const toError = (cause: unknown) =>
  isAetherError(cause)
    ? cause
    : new AetherError({ reason: cause instanceof Error ? cause.message : String(cause) });

const attempt = <A>(body: () => A) => Effect.try({ try: body, catch: toError });
const attemptAsync = <A>(body: () => Promise<A>) =>
  Effect.tryPromise({ try: body, catch: toError });

const DEFAULT_CONTEXT_BUDGET = 6_000;
const CONTINUITY_BUDGET = 4_200;

const defaultHome = defaultHistoryHome().home;
const HOME_VARIABLES = new Set(["HOME", "CODEX_HOME", "CLAUDE_CONFIG_DIR", "XDG_DATA_HOME"]);

/** Account homes configured on provider instances: an instance `HOME`, or a driver's config dir. */
export const instanceHistoryHomes = (
  instances: Readonly<
    Record<
      string,
      {
        readonly driver: string;
        readonly environment?: ReadonlyArray<{ readonly name: string; readonly value?: unknown }>;
        readonly config?: unknown;
      }
    >
  >,
): ReadonlyArray<HistoryHome> =>
  Object.values(instances).flatMap((instance) => {
    // Secret-backed values are references, not paths, so only plain strings count.
    const env = new Map(
      (instance.environment ?? []).flatMap((v) =>
        typeof v.value === "string" && v.value.trim() !== "" ? [[v.name, v.value.trim()]] : [],
      ),
    );
    const homePath = (instance.config as { homePath?: unknown } | undefined)?.homePath;
    const configured =
      typeof homePath === "string" && homePath.trim() !== ""
        ? expandHomePath(homePath.trim(), defaultHome)
        : undefined;
    const home = env.get("HOME") ? expandHomePath(env.get("HOME")!, defaultHome) : defaultHome;
    const entry: HistoryHome = {
      home,
      claudeConfigDir:
        env.get("CLAUDE_CONFIG_DIR") ||
        (instance.driver === "claudeAgent" ? configured : undefined),
      codexHome: env.get("CODEX_HOME") || (instance.driver === "codex" ? configured : undefined),
      xdgDataHome: env.get("XDG_DATA_HOME") || undefined,
    };
    return home === defaultHome && !entry.claudeConfigDir && !entry.codexHome && !entry.xdgDataHome
      ? []
      : [entry];
  });

const make = Effect.gen(function* () {
  const config = yield* ServerConfig;
  const projects = yield* ProjectService.ProjectService;
  const settings = yield* Effect.serviceOption(ServerSettings.ServerSettingsService);
  const secrets = yield* Effect.serviceOption(SecretResolver.SecretResolver);
  type Instances = Parameters<typeof instanceHistoryHomes>[0];
  // The settings UI stores new variables as secrets by default; read back only the home/path ones.
  const resolveHomeVariables = Effect.fn("AetherService.resolveHomeVariables")(function* (
    instances: Instances,
  ) {
    if (Option.isNone(secrets)) return instances;
    const isStoredHome = (v: { readonly name: string; readonly value?: unknown }) =>
      HOME_VARIABLES.has(v.name) && typeof v.value === "object" && v.value !== null;
    const references = Object.values(instances).flatMap((instance) =>
      (instance.environment ?? []).filter(isStoredHome).map((v) => v.value),
    );
    if (references.length === 0) return instances;
    const values = yield* secrets.value.read(
      references as Parameters<typeof secrets.value.read>[0],
    );
    let next = 0;
    return Object.fromEntries(
      Object.entries(instances).map(([id, instance]) => [
        id,
        {
          ...instance,
          environment: (instance.environment ?? []).map((v) =>
            isStoredHome(v) ? { ...v, value: values[next++] ?? "" } : v,
          ),
        },
      ]),
    ) as Instances;
  });
  // Provider instances may run under another account home (profile switchers, CODEX_HOME, CLAUDE_CONFIG_DIR);
  // their past sessions live there, so index those homes too.
  const historyHomes = Option.match(settings, {
    onNone: () => Effect.succeed([defaultHistoryHome()]),
    onSome: (service) =>
      service.getSettings.pipe(
        Effect.flatMap((current) => resolveHomeVariables(current.providerInstances ?? {})),
        Effect.map((instances) => [defaultHistoryHome(), ...instanceHistoryHomes(instances)]),
        Effect.orElseSucceed(() => [defaultHistoryHome()]),
      ),
  });
  let db: AetherDb | null = null;
  const database = () => {
    if (db === null) {
      NodeFS.mkdirSync(config.stateDir, { recursive: true });
      db = openAetherDb(NodePath.join(config.stateDir, "aether.sqlite"));
    }
    return db;
  };
  yield* Effect.addFinalizer(() => Effect.sync(() => db?.close()));

  const project = Effect.fn("AetherService.project")(function* (projectId: ProjectId) {
    const found = yield* projects.getById(projectId).pipe(Effect.mapError(toError));
    return yield* Effect.fromOption(found).pipe(
      Effect.mapError(() => new AetherError({ reason: `Project ${projectId} does not exist.` })),
    );
  });

  const repoEdges = (projectId: string): ReadonlyArray<ObservedEdge> => {
    const row = database()
      .prepare("SELECT repo_edges_json FROM projects WHERE project_id = ?")
      .get(projectId) as { repo_edges_json: string | null } | undefined;
    return row?.repo_edges_json ? JSON.parse(row.repo_edges_json) : [];
  };

  const catalog = (projectId: string, root: string) =>
    loadSkillCatalog(database(), projectId, skillRoots(root));

  const refreshGraph = (projectId: string, root: string) =>
    rebuildGraph(database(), projectId, repoEdges(projectId), catalog(projectId, root).skills);

  const dependencies = (projectId: string) =>
    new Set(
      (
        database()
          .prepare("SELECT label FROM graph_nodes WHERE project_id = ? AND kind = 'dependency'")
          .all(projectId) as unknown as Array<{ label: string }>
      ).map((row) => row.label),
    );

  const retrieveExcluding = Effect.fn("AetherService.retrieve")(function* (
    input: AetherRetrieveInput,
    exclude: ReadonlySet<string>,
  ) {
    const { workspaceRoot } = yield* project(input.projectId);
    return yield* attempt((): AetherRetrieveResult => {
      const budget = input.budgetChars ?? DEFAULT_CONTEXT_BUDGET;
      const files = input.files ?? [];
      const memories = renderMemoryContext(
        retrieveMemories(database(), input.projectId, input.task, files).filter(
          (entry) => !exclude.has(entry.memory.id),
        ),
        Math.floor(budget * 0.6),
      );
      const skills = catalog(input.projectId, workspaceRoot);
      const activations = activateSkills(skills.skills, {
        task: input.task,
        files,
        dependencies: dependencies(input.projectId),
      });
      const skillText = renderSkillContext(activations, skills, budget - memories.text.length);
      const context = [
        memories.text
          ? `Project Brain (Aether, provider-independent; verify against the workspace before relying on it):\n${memories.text}`
          : "",
        skillText ? `Active Aether skills:\n${skillText}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      return {
        context,
        memories: memories.used.map((entry) => ({
          id: entry.memory.id,
          title: entry.memory.title,
          score: Math.round(entry.score * 100) / 100,
        })),
        skills: activations.map((activation) => ({
          id: activation.id,
          reasons: activation.reasons,
        })),
        omitted: memories.omitted,
      };
    });
  });

  const retrieve = (input: AetherRetrieveInput) => retrieveExcluding(input, new Set());

  return AetherService.of({
    overview: Effect.fn("AetherService.overview")(function* (projectId) {
      const { workspaceRoot, title } = yield* project(projectId);
      return yield* attempt(() => ({
        projectId,
        workspaceRoot,
        title,
        profile: getProfile(database(), projectId),
        memoryCount: countMemories(database(), projectId),
        historySessionCount: countHistory(database(), projectId),
        openFindingCount: countOpenFindings(database(), projectId),
        skillCount: catalog(projectId, workspaceRoot).skills.length,
        graph: graphCounts(database(), projectId),
        deliveries: (
          database()
            .prepare(
              "SELECT at, task, memories_json, skills_json, chars FROM deliveries WHERE project_id = ? ORDER BY at DESC LIMIT 20",
            )
            .all(projectId) as unknown as Array<{
            at: string;
            task: string;
            memories_json: string;
            skills_json: string;
            chars: number;
          }>
        ).map((row) => ({
          at: row.at,
          task: row.task,
          memories: JSON.parse(row.memories_json),
          skills: JSON.parse(row.skills_json),
          chars: row.chars,
        })),
      }));
    }),
    onboard: Effect.fn("AetherService.onboard")(function* (projectId) {
      const { workspaceRoot, title } = yield* project(projectId);
      return yield* attempt(() => {
        if (!NodeFS.existsSync(workspaceRoot))
          throw new Error(`Workspace ${workspaceRoot} is not on this machine.`);
        const analysis = analyzeRepository(workspaceRoot, title);
        const counts = applyOnboarding(database(), projectId, workspaceRoot, analysis);
        database()
          .prepare("UPDATE projects SET repo_edges_json = ? WHERE project_id = ?")
          .run(JSON.stringify(analysis.edges), projectId);
        refreshGraph(projectId, workspaceRoot);
        return { profile: analysis.profile, ...counts };
      });
    }),
    listMemories: Effect.fn("AetherService.listMemories")(function* (input: AetherMemoryListInput) {
      return yield* project(input.projectId).pipe(
        Effect.flatMap(() => attempt(() => ({ memories: listMemories(database(), input) }))),
      );
    }),
    upsertMemory: Effect.fn("AetherService.upsertMemory")(function* (
      input: AetherMemoryUpsertInput,
    ) {
      return yield* project(input.projectId).pipe(
        Effect.flatMap(() => attempt(() => upsertMemory(database(), input))),
      );
    }),
    memoryAction: Effect.fn("AetherService.memoryAction")(function* (
      input: AetherMemoryActionInput,
    ) {
      yield* project(input.projectId);
      return yield* attempt(() => memoryAction(database(), input));
    }),
    retrieve,
    indexHistory: Effect.fn("AetherService.indexHistory")(function* (projectId) {
      const { workspaceRoot } = yield* project(projectId);
      const locations = historyLocationsFor(yield* historyHomes);
      return yield* attempt(() => {
        database()
          .prepare(
            "INSERT INTO projects (project_id, workspace_root) VALUES (?, ?) ON CONFLICT (project_id) DO NOTHING",
          )
          .run(projectId, workspaceRoot);
        const result = indexHistory(database(), projectId, workspaceRoot, locations);
        refreshGraph(projectId, workspaceRoot);
        return result;
      });
    }),
    searchHistory: Effect.fn("AetherService.searchHistory")(function* (
      input: AetherHistorySearchInput,
    ) {
      return yield* project(input.projectId).pipe(
        Effect.flatMap(() => attempt(() => ({ sessions: searchHistory(database(), input) }))),
      );
    }),
    readHistory: Effect.fn("AetherService.readHistory")(function* (
      projectId: ProjectId,
      key: string,
    ) {
      return yield* project(projectId).pipe(
        Effect.flatMap(() =>
          attempt(() => {
            const detail = readHistorySession(database(), projectId, key);
            if (!detail) throw new Error(`History session ${key} is not indexed for this project.`);
            return detail;
          }),
        ),
      );
    }),
    recoverHistory: Effect.fn("AetherService.recoverHistory")(function* (
      projectId: ProjectId,
      key: string,
    ) {
      return yield* project(projectId).pipe(
        Effect.flatMap(() =>
          attempt(() => {
            const detail = readHistorySession(database(), projectId, key);
            if (!detail) throw new Error(`History session ${key} is not indexed for this project.`);
            const existing = (
              database()
                .prepare("SELECT id FROM memories WHERE project_id = ? AND fingerprint = ?")
                .get(projectId, `session:${key}`) as { id: string } | undefined
            )?.id;
            const memory = upsertMemory(database(), {
              projectId,
              ...(existing ? { id: existing } : {}),
              category: "session",
              title: `Session: ${detail.session.title}`,
              content: recapSession(detail),
              evidence: [
                { kind: "session", ref: key },
                ...detail.session.files.slice(0, 8).map((ref) => ({ kind: "file" as const, ref })),
              ],
              verification: "evidence",
              originator: "aether",
              source: "history",
            });
            database()
              .prepare("UPDATE memories SET fingerprint = ? WHERE id = ?")
              .run(`session:${key}`, memory.id);
            return getMemory(database(), projectId, memory.id)!;
          }),
        ),
      );
    }),
    graph: Effect.fn("AetherService.graph")(function* (input: AetherGraphInput) {
      yield* project(input.projectId);
      return yield* attempt(() => queryGraph(database(), input));
    }),
    listSkills: Effect.fn("AetherService.listSkills")(function* (projectId) {
      const { workspaceRoot } = yield* project(projectId);
      return yield* attempt(() => {
        const result = catalog(projectId, workspaceRoot);
        return { skills: result.skills, roots: result.roots };
      });
    }),
    readSkill: Effect.fn("AetherService.readSkill")(function* (projectId, id) {
      const { workspaceRoot } = yield* project(projectId);
      return yield* attempt(() => {
        const result = catalog(projectId, workspaceRoot);
        const skill = result.skills.find((entry) => entry.id === id);
        if (!skill) throw new Error(`Skill ${id} was not found.`);
        return { skill, body: result.bodies.get(id) ?? "" };
      });
    }),
    updateSkill: Effect.fn("AetherService.updateSkill")(function* (input: AetherSkillUpdateInput) {
      return yield* project(input.projectId).pipe(
        Effect.flatMap(() =>
          attempt(() =>
            updateSkillState(database(), input.projectId, input.id, {
              ...(input.trust ? { trust: input.trust } : {}),
              ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
              ...(input.autoActivate === undefined ? {} : { autoActivate: input.autoActivate }),
            }),
          ),
        ),
      );
    }),
    activateSkills: Effect.fn("AetherService.activateSkills")(function* (projectId, task, files) {
      const { workspaceRoot } = yield* project(projectId);
      return yield* attempt(() => ({
        activations: activateSkills(catalog(projectId, workspaceRoot).skills, {
          task,
          files: files ?? [],
          dependencies: dependencies(projectId),
        }),
      }));
    }),
    securityOverview: Effect.fn("AetherService.securityOverview")(function* (projectId) {
      const { workspaceRoot } = yield* project(projectId);
      return yield* attemptAsync(() =>
        securityOverview(database(), projectId, workspaceRoot, getProfile(database(), projectId)),
      );
    }),
    scan: Effect.fn("AetherService.scan")(function* (input: AetherScanInput) {
      const { workspaceRoot } = yield* project(input.projectId);
      const runs = yield* attemptAsync(() =>
        runScans(
          database(),
          input.projectId,
          workspaceRoot,
          getProfile(database(), input.projectId),
          input.scanners,
        ),
      );
      yield* attempt(() => refreshGraph(input.projectId, workspaceRoot));
      return { runs };
    }),
    updateFinding: Effect.fn("AetherService.updateFinding")(function* (
      input: AetherFindingUpdateInput,
    ) {
      return yield* project(input.projectId).pipe(
        Effect.flatMap(() =>
          attempt(() =>
            updateFinding(database(), input.projectId, input.id, input.status, input.note),
          ),
        ),
      );
    }),
    updateControl: Effect.fn("AetherService.updateControl")(function* (
      input: AetherControlUpdateInput,
    ) {
      return yield* project(input.projectId).pipe(
        Effect.flatMap(() =>
          attempt(() =>
            updateControl(
              database(),
              input.projectId,
              input.id,
              input.status,
              input.note,
              getProfile(database(), input.projectId)?.git?.head ?? null,
            ),
          ),
        ),
      );
    }),
    getFallback: Effect.fn("AetherService.getFallback")(function* (projectId: ProjectId) {
      return yield* attempt((): AetherProjectFallback => {
        const row = database()
          .prepare("SELECT fallback_json FROM projects WHERE project_id = ?")
          .get(projectId) as { fallback_json: string | null } | undefined;
        return { projectId, override: row?.fallback_json ? JSON.parse(row.fallback_json) : null };
      });
    }),
    setFallback: Effect.fn("AetherService.setFallback")(function* (input: AetherProjectFallback) {
      return yield* project(input.projectId).pipe(
        Effect.flatMap(({ workspaceRoot }) =>
          attempt(() => {
            database()
              .prepare(
                `INSERT INTO projects (project_id, workspace_root, fallback_json) VALUES (?, ?, ?)
                 ON CONFLICT (project_id) DO UPDATE SET fallback_json = excluded.fallback_json`,
              )
              .run(
                input.projectId,
                workspaceRoot,
                input.override === null ? null : JSON.stringify(input.override),
              );
          }),
        ),
      );
    }),
    /**
     * Context for a fresh provider session or handoff: continuity records allocated apart from
     * ranking, the workspace of record, then ranked memories and skills. Empty when the project has none.
     */
    browseStatus: Effect.fn("AetherService.browseStatus")(function* () {
      return yield* browseProbe(() => sharedBrowseSupervisor().status());
    }),
    browseReconnect: Effect.fn("AetherService.browseReconnect")(function* () {
      return yield* browseProbe(() => sharedBrowseSupervisor().reconnect());
    }),
    turnContext: Effect.fn("AetherService.turnContext")(
      function* (input: {
        projectId: ProjectId;
        task: string;
        threadBranch?: string | null;
        worktreePath?: string | null;
        continuation?: string;
      }) {
        const { workspaceRoot } = yield* project(input.projectId);
        const continuity = yield* attempt(() =>
          retrieveContinuity(database(), input.projectId, input.task),
        );
        const result = yield* retrieveExcluding(
          {
            projectId: input.projectId,
            task: input.task,
            budgetChars: DEFAULT_CONTEXT_BUDGET,
          },
          new Set(continuity.map((entry) => entry.memory.id)),
        );
        const continuityText = renderContinuityContext(continuity, CONTINUITY_BUDGET);
        const context = [
          input.continuation ?? "",
          continuityText === "" ? "" : `${CONTINUITY_GUIDANCE}\n${continuityText}`,
          continuityText === "" && result.context === ""
            ? ""
            : workspaceContinuityNote({
                cwd: input.worktreePath ?? workspaceRoot,
                threadBranch: input.threadBranch,
                worktreePath: input.worktreePath,
                texts: continuity.map((entry) => `${entry.memory.title}\n${entry.memory.content}`),
              }),
          result.context,
        ]
          .filter(Boolean)
          .join("\n\n");
        if (context !== "") {
          yield* attempt(() =>
            database()
              .prepare(
                "INSERT INTO deliveries (project_id, at, task, memories_json, skills_json, chars) VALUES (?, ?, ?, ?, ?, ?)",
              )
              .run(
                input.projectId,
                nowIso(),
                redact(input.task.slice(0, 200)),
                JSON.stringify([
                  ...continuity.map((entry) => entry.memory.title),
                  ...result.memories.map((m) => m.title),
                ]),
                JSON.stringify(result.skills.map((s) => s.id)),
                context.length,
              ),
          );
        }
        return context;
      },
      Effect.orElseSucceed(() => ""),
    ),
  });
});

const browseProbe = (run: () => Promise<AetherBrowseStatus>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) =>
      new AetherError({
        reason: `Browse check failed: ${cause instanceof Error ? cause.message : String(cause)}`,
      }),
  });

type Shape = {
  readonly overview: (projectId: ProjectId) => Effect.Effect<AetherOverview, AetherError>;
  readonly onboard: (projectId: ProjectId) => Effect.Effect<AetherOnboardResult, AetherError>;
  readonly listMemories: (
    input: AetherMemoryListInput,
  ) => Effect.Effect<AetherMemoryListResult, AetherError>;
  readonly upsertMemory: (
    input: AetherMemoryUpsertInput,
  ) => Effect.Effect<AetherMemory, AetherError>;
  readonly memoryAction: (input: AetherMemoryActionInput) => Effect.Effect<void, AetherError>;
  readonly retrieve: (
    input: AetherRetrieveInput,
  ) => Effect.Effect<AetherRetrieveResult, AetherError>;
  readonly indexHistory: (
    projectId: ProjectId,
  ) => Effect.Effect<AetherHistoryIndexResult, AetherError>;
  readonly searchHistory: (
    input: AetherHistorySearchInput,
  ) => Effect.Effect<AetherHistorySearchResult, AetherError>;
  readonly readHistory: (
    projectId: ProjectId,
    key: string,
  ) => Effect.Effect<AetherHistorySessionDetail, AetherError>;
  readonly recoverHistory: (
    projectId: ProjectId,
    key: string,
  ) => Effect.Effect<AetherMemory, AetherError>;
  readonly graph: (input: AetherGraphInput) => Effect.Effect<AetherGraph, AetherError>;
  readonly listSkills: (projectId: ProjectId) => Effect.Effect<AetherSkillListResult, AetherError>;
  readonly readSkill: (
    projectId: ProjectId,
    id: string,
  ) => Effect.Effect<AetherSkillReadResult, AetherError>;
  readonly updateSkill: (input: AetherSkillUpdateInput) => Effect.Effect<void, AetherError>;
  readonly activateSkills: (
    projectId: ProjectId,
    task: string,
    files?: ReadonlyArray<string>,
  ) => Effect.Effect<AetherSkillActivateResult, AetherError>;
  readonly securityOverview: (
    projectId: ProjectId,
  ) => Effect.Effect<AetherSecurityOverview, AetherError>;
  readonly scan: (input: AetherScanInput) => Effect.Effect<AetherScanResult, AetherError>;
  readonly updateFinding: (input: AetherFindingUpdateInput) => Effect.Effect<void, AetherError>;
  readonly updateControl: (input: AetherControlUpdateInput) => Effect.Effect<void, AetherError>;
  readonly getFallback: (projectId: ProjectId) => Effect.Effect<AetherProjectFallback, AetherError>;
  readonly setFallback: (input: AetherProjectFallback) => Effect.Effect<void, AetherError>;
  readonly browseStatus: () => Effect.Effect<AetherBrowseStatus, AetherError>;
  readonly browseReconnect: () => Effect.Effect<AetherBrowseStatus, AetherError>;
  readonly turnContext: (input: {
    projectId: ProjectId;
    task: string;
    threadBranch?: string | null;
    worktreePath?: string | null;
    /** Deterministic continuation packet for a user-requested context refresh. */
    continuation?: string;
  }) => Effect.Effect<string>;
};

export class AetherService extends Context.Service<AetherService, Shape>()(
  "t3/aether/AetherService",
) {}

export const layer = Layer.effect(AetherService, make);
