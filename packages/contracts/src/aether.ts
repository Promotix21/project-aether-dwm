import * as Schema from "effect/Schema";

import { IsoDateTime, NonNegativeInt, ProjectId } from "./baseSchemas.ts";
import { ProviderOptionSelections } from "./model.ts";

export const AetherMemoryCategory = Schema.Literals([
  "requirement",
  "architecture",
  "stack",
  "component",
  "api",
  "database",
  "integration",
  "decision",
  "preference",
  "correction",
  "approach-approved",
  "approach-rejected",
  "known-issue",
  "task-pending",
  "task-completed",
  "deployment",
  "security-requirement",
  "session",
  "test-evidence",
]);
export type AetherMemoryCategory = typeof AetherMemoryCategory.Type;

/** `evidence`: derived deterministically from a cited source. `unverified`: an agent's claim. */
export const AetherMemoryVerification = Schema.Literals([
  "verified",
  "evidence",
  "unverified",
  "rejected",
]);
export type AetherMemoryVerification = typeof AetherMemoryVerification.Type;

export const AetherMemoryStatus = Schema.Literals(["current", "superseded"]);
export type AetherMemoryStatus = typeof AetherMemoryStatus.Type;

export const AetherOriginator = Schema.Literals(["user", "agent", "aether"]);
export type AetherOriginator = typeof AetherOriginator.Type;

export const AetherEvidence = Schema.Struct({
  kind: Schema.Literals(["file", "git", "session", "finding", "user", "url"]),
  ref: Schema.String,
  line: Schema.optional(Schema.Number),
  excerpt: Schema.optional(Schema.String),
});
export type AetherEvidence = typeof AetherEvidence.Type;

export const AetherMemory = Schema.Struct({
  id: Schema.String,
  projectId: ProjectId,
  category: AetherMemoryCategory,
  title: Schema.String,
  content: Schema.String,
  source: Schema.String,
  evidence: Schema.Array(AetherEvidence),
  verification: AetherMemoryVerification,
  status: AetherMemoryStatus,
  supersededBy: Schema.NullOr(Schema.String),
  pinned: Schema.Boolean,
  originator: AetherOriginator,
  relatedIds: Schema.Array(Schema.String),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type AetherMemory = typeof AetherMemory.Type;

export const AetherProjectProfile = Schema.Struct({
  root: Schema.String,
  name: Schema.String,
  languages: Schema.Array(Schema.Struct({ language: Schema.String, files: NonNegativeInt })),
  frameworks: Schema.Array(Schema.String),
  packageManagers: Schema.Array(Schema.String),
  manifests: Schema.Array(Schema.String),
  instructionFiles: Schema.Array(Schema.String),
  docs: Schema.Array(Schema.String),
  scripts: Schema.Array(Schema.Struct({ manifest: Schema.String, name: Schema.String })),
  entryPoints: Schema.Array(Schema.String),
  testPaths: Schema.Array(Schema.String),
  migrations: NonNegativeInt,
  apiRoutes: NonNegativeInt,
  securityProfiles: Schema.Array(Schema.String),
  git: Schema.NullOr(
    Schema.Struct({
      branch: Schema.NullOr(Schema.String),
      head: Schema.NullOr(Schema.String),
      remote: Schema.NullOr(Schema.String),
      recentCommits: NonNegativeInt,
    }),
  ),
  fileCount: NonNegativeInt,
  onboardedAt: IsoDateTime,
});
export type AetherProjectProfile = typeof AetherProjectProfile.Type;

export const AetherProjectInput = Schema.Struct({ projectId: ProjectId });
export type AetherProjectInput = typeof AetherProjectInput.Type;

export const AetherOverview = Schema.Struct({
  projectId: ProjectId,
  workspaceRoot: Schema.String,
  title: Schema.String,
  profile: Schema.NullOr(AetherProjectProfile),
  memoryCount: NonNegativeInt,
  historySessionCount: NonNegativeInt,
  openFindingCount: NonNegativeInt,
  skillCount: NonNegativeInt,
  graph: Schema.Struct({ nodes: NonNegativeInt, edges: NonNegativeInt }),
  /** Recent automatic context deliveries to provider sessions. */
  deliveries: Schema.Array(
    Schema.Struct({
      at: IsoDateTime,
      task: Schema.String,
      memories: Schema.Array(Schema.String),
      skills: Schema.Array(Schema.String),
      chars: NonNegativeInt,
    }),
  ),
});
export type AetherOverview = typeof AetherOverview.Type;

export const AetherOnboardResult = Schema.Struct({
  profile: AetherProjectProfile,
  created: NonNegativeInt,
  updated: NonNegativeInt,
  superseded: NonNegativeInt,
  unchanged: NonNegativeInt,
});
export type AetherOnboardResult = typeof AetherOnboardResult.Type;

export const AetherMemoryListInput = Schema.Struct({
  projectId: ProjectId,
  /** Exact record, as cited in injected context. */
  id: Schema.optional(Schema.String),
  query: Schema.optional(Schema.String),
  category: Schema.optional(AetherMemoryCategory),
  includeSuperseded: Schema.optional(Schema.Boolean),
  limit: Schema.optional(NonNegativeInt),
});
export type AetherMemoryListInput = typeof AetherMemoryListInput.Type;

export const AetherMemoryListResult = Schema.Struct({ memories: Schema.Array(AetherMemory) });
export type AetherMemoryListResult = typeof AetherMemoryListResult.Type;

export const AetherMemoryUpsertInput = Schema.Struct({
  projectId: ProjectId,
  id: Schema.optional(Schema.String),
  category: AetherMemoryCategory,
  title: Schema.String,
  content: Schema.String,
  evidence: Schema.optional(Schema.Array(AetherEvidence)),
  verification: Schema.optional(AetherMemoryVerification),
  pinned: Schema.optional(Schema.Boolean),
  originator: Schema.optional(AetherOriginator),
  /** Supersede this record with the new one, as when a decision changes. */
  supersedes: Schema.optional(Schema.String),
});
export type AetherMemoryUpsertInput = typeof AetherMemoryUpsertInput.Type;

export const AetherMemoryActionInput = Schema.Struct({
  projectId: ProjectId,
  id: Schema.String,
  action: Schema.Literals(["pin", "unpin", "verify", "reject", "restore", "delete", "supersede"]),
  /** For `supersede`: the current record in this project that replaces `id`. */
  supersededBy: Schema.optional(Schema.String),
});
export type AetherMemoryActionInput = typeof AetherMemoryActionInput.Type;

export const AetherRetrieveInput = Schema.Struct({
  projectId: ProjectId,
  task: Schema.String,
  files: Schema.optional(Schema.Array(Schema.String)),
  budgetChars: Schema.optional(NonNegativeInt),
});
export type AetherRetrieveInput = typeof AetherRetrieveInput.Type;

export const AetherRetrieveResult = Schema.Struct({
  context: Schema.String,
  memories: Schema.Array(
    Schema.Struct({ id: Schema.String, title: Schema.String, score: Schema.Number }),
  ),
  skills: Schema.Array(Schema.Struct({ id: Schema.String, reasons: Schema.Array(Schema.String) })),
  omitted: NonNegativeInt,
});
export type AetherRetrieveResult = typeof AetherRetrieveResult.Type;

export const AetherHistoryProvider = Schema.Literals([
  "claudeAgent",
  "codex",
  "opencode",
  "antigravity",
]);
export type AetherHistoryProvider = typeof AetherHistoryProvider.Type;

export const AetherHistorySession = Schema.Struct({
  key: Schema.String,
  provider: AetherHistoryProvider,
  sessionId: Schema.String,
  title: Schema.String,
  cwd: Schema.String,
  startedAt: Schema.NullOr(IsoDateTime),
  updatedAt: Schema.NullOr(IsoDateTime),
  messageCount: NonNegativeInt,
  /** Antigravity transcripts are opaque; only its own summary index is readable. */
  summaryOnly: Schema.Boolean,
  snippet: Schema.optional(Schema.String),
  files: Schema.Array(Schema.String),
});
export type AetherHistorySession = typeof AetherHistorySession.Type;

export const AetherHistoryIndexResult = Schema.Struct({
  providers: Schema.Array(
    Schema.Struct({
      provider: AetherHistoryProvider,
      location: Schema.NullOr(Schema.String),
      scanned: NonNegativeInt,
      indexed: NonNegativeInt,
      unchanged: NonNegativeInt,
      error: Schema.NullOr(Schema.String),
    }),
  ),
  indexedAt: IsoDateTime,
});
export type AetherHistoryIndexResult = typeof AetherHistoryIndexResult.Type;

export const AetherHistorySearchInput = Schema.Struct({
  projectId: ProjectId,
  query: Schema.optional(Schema.String),
  provider: Schema.optional(AetherHistoryProvider),
  from: Schema.optional(IsoDateTime),
  to: Schema.optional(IsoDateTime),
  limit: Schema.optional(NonNegativeInt),
});
export type AetherHistorySearchInput = typeof AetherHistorySearchInput.Type;

export const AetherHistorySearchResult = Schema.Struct({
  sessions: Schema.Array(AetherHistorySession),
});
export type AetherHistorySearchResult = typeof AetherHistorySearchResult.Type;

export const AetherHistorySessionInput = Schema.Struct({
  projectId: ProjectId,
  key: Schema.String,
});
export type AetherHistorySessionInput = typeof AetherHistorySessionInput.Type;

export const AetherHistoryMessage = Schema.Struct({
  role: Schema.String,
  text: Schema.String,
  at: Schema.NullOr(IsoDateTime),
});
export type AetherHistoryMessage = typeof AetherHistoryMessage.Type;

export const AetherHistorySessionDetail = Schema.Struct({
  session: AetherHistorySession,
  messages: Schema.Array(AetherHistoryMessage),
});
export type AetherHistorySessionDetail = typeof AetherHistorySessionDetail.Type;

export const AetherHistoryRecoverInput = Schema.Struct({
  projectId: ProjectId,
  key: Schema.String,
});
export type AetherHistoryRecoverInput = typeof AetherHistoryRecoverInput.Type;

export const AetherGraphNode = Schema.Struct({
  id: Schema.String,
  kind: Schema.String,
  label: Schema.String,
  detail: Schema.NullOr(Schema.String),
});
export type AetherGraphNode = typeof AetherGraphNode.Type;

export const AetherGraphEdge = Schema.Struct({
  from: Schema.String,
  to: Schema.String,
  kind: Schema.String,
  evidence: Schema.String,
});
export type AetherGraphEdge = typeof AetherGraphEdge.Type;

export const AetherGraphInput = Schema.Struct({
  projectId: ProjectId,
  query: Schema.optional(Schema.String),
  kinds: Schema.optional(Schema.Array(Schema.String)),
  limit: Schema.optional(NonNegativeInt),
});
export type AetherGraphInput = typeof AetherGraphInput.Type;

export const AetherGraph = Schema.Struct({
  nodes: Schema.Array(AetherGraphNode),
  edges: Schema.Array(AetherGraphEdge),
  totalNodes: NonNegativeInt,
  totalEdges: NonNegativeInt,
  builtAt: Schema.NullOr(IsoDateTime),
});
export type AetherGraph = typeof AetherGraph.Type;

export const AetherSkillScope = Schema.Literals(["builtin", "global", "project"]);
export const AetherSkillTrust = Schema.Literals(["trusted", "untrusted", "blocked"]);
export type AetherSkillTrust = typeof AetherSkillTrust.Type;

export const AetherSkill = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  description: Schema.String,
  scope: AetherSkillScope,
  category: Schema.String,
  version: Schema.String,
  path: Schema.String,
  trust: AetherSkillTrust,
  enabled: Schema.Boolean,
  autoActivate: Schema.Boolean,
  permissions: Schema.Array(Schema.String),
  controls: Schema.Array(Schema.String),
  activation: Schema.Struct({
    keywords: Schema.Array(Schema.String),
    paths: Schema.Array(Schema.String),
    dependencies: Schema.Array(Schema.String),
  }),
  problems: Schema.Array(Schema.String),
});
export type AetherSkill = typeof AetherSkill.Type;

export const AetherSkillListResult = Schema.Struct({
  skills: Schema.Array(AetherSkill),
  roots: Schema.Array(Schema.Struct({ scope: AetherSkillScope, path: Schema.String })),
});
export type AetherSkillListResult = typeof AetherSkillListResult.Type;

export const AetherSkillReadInput = Schema.Struct({ projectId: ProjectId, id: Schema.String });
export const AetherSkillReadResult = Schema.Struct({ skill: AetherSkill, body: Schema.String });
export type AetherSkillReadResult = typeof AetherSkillReadResult.Type;

export const AetherSkillUpdateInput = Schema.Struct({
  projectId: ProjectId,
  id: Schema.String,
  trust: Schema.optional(AetherSkillTrust),
  enabled: Schema.optional(Schema.Boolean),
  autoActivate: Schema.optional(Schema.Boolean),
});
export type AetherSkillUpdateInput = typeof AetherSkillUpdateInput.Type;

export const AetherSkillActivateInput = Schema.Struct({
  projectId: ProjectId,
  task: Schema.String,
  files: Schema.optional(Schema.Array(Schema.String)),
});
export const AetherSkillActivation = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  reasons: Schema.Array(Schema.String),
});
export type AetherSkillActivation = typeof AetherSkillActivation.Type;
export const AetherSkillActivateResult = Schema.Struct({
  activations: Schema.Array(AetherSkillActivation),
});
export type AetherSkillActivateResult = typeof AetherSkillActivateResult.Type;

export const AetherSeverity = Schema.Literals(["critical", "high", "medium", "low", "info"]);
export type AetherSeverity = typeof AetherSeverity.Type;

export const AetherFindingStatus = Schema.Literals([
  "open",
  "remediated",
  "verified",
  "false-positive",
  "accepted-risk",
  "blocked",
]);
export type AetherFindingStatus = typeof AetherFindingStatus.Type;

export const AetherFinding = Schema.Struct({
  id: Schema.String,
  projectId: ProjectId,
  controlId: Schema.NullOr(Schema.String),
  title: Schema.String,
  description: Schema.String,
  severity: AetherSeverity,
  confidence: Schema.Literals(["high", "medium", "low"]),
  component: Schema.NullOr(Schema.String),
  file: Schema.NullOr(Schema.String),
  line: Schema.NullOr(Schema.Number),
  source: Schema.String,
  evidence: Schema.String,
  remediation: Schema.String,
  status: AetherFindingStatus,
  revision: Schema.NullOr(Schema.String),
  note: Schema.NullOr(Schema.String),
  firstSeenAt: IsoDateTime,
  lastSeenAt: IsoDateTime,
});
export type AetherFinding = typeof AetherFinding.Type;

export const AetherScanner = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  available: Schema.Boolean,
  version: Schema.NullOr(Schema.String),
  applicable: Schema.Boolean,
  reason: Schema.String,
  controls: Schema.Array(Schema.String),
});
export type AetherScanner = typeof AetherScanner.Type;

export const AetherScanRun = Schema.Struct({
  id: Schema.String,
  scanner: Schema.String,
  status: Schema.Literals(["clean", "findings", "error", "unavailable", "not-applicable"]),
  revision: Schema.NullOr(Schema.String),
  findings: NonNegativeInt,
  message: Schema.String,
  startedAt: IsoDateTime,
  finishedAt: IsoDateTime,
});
export type AetherScanRun = typeof AetherScanRun.Type;

export const AetherControlStatus = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  description: Schema.String,
  status: Schema.Literals(["not-applicable", "unverified", "verified", "failed"]),
  openFindings: NonNegativeInt,
  skills: Schema.Array(Schema.String),
  lastCheckedRevision: Schema.NullOr(Schema.String),
  note: Schema.NullOr(Schema.String),
});
export type AetherControlStatus = typeof AetherControlStatus.Type;

export const AetherSecurityOverview = Schema.Struct({
  revision: Schema.NullOr(Schema.String),
  controls: Schema.Array(AetherControlStatus),
  scanners: Schema.Array(AetherScanner),
  findings: Schema.Array(AetherFinding),
  runs: Schema.Array(AetherScanRun),
  releaseReadiness: Schema.Struct({
    ready: Schema.Boolean,
    blockers: Schema.Array(Schema.String),
    stale: Schema.Boolean,
  }),
});
export type AetherSecurityOverview = typeof AetherSecurityOverview.Type;

export const AetherScanInput = Schema.Struct({
  projectId: ProjectId,
  scanners: Schema.optional(Schema.Array(Schema.String)),
});
export type AetherScanInput = typeof AetherScanInput.Type;

export const AetherScanResult = Schema.Struct({ runs: Schema.Array(AetherScanRun) });
export type AetherScanResult = typeof AetherScanResult.Type;

export const AetherFindingUpdateInput = Schema.Struct({
  projectId: ProjectId,
  id: Schema.String,
  status: AetherFindingStatus,
  note: Schema.optional(Schema.String),
});
export type AetherFindingUpdateInput = typeof AetherFindingUpdateInput.Type;

export const AetherControlUpdateInput = Schema.Struct({
  projectId: ProjectId,
  id: Schema.String,
  status: Schema.Literals(["not-applicable", "unverified", "verified", "failed"]),
  note: Schema.String,
});
export type AetherControlUpdateInput = typeof AetherControlUpdateInput.Type;

export const AetherProjectFallback = Schema.Struct({
  projectId: ProjectId,
  /** Null inherits the global `providerFallback` setting. */
  override: Schema.NullOr(
    Schema.Struct({
      mode: Schema.Literals(["wait", "ask", "auto"]),
      freeModelsOnly: Schema.Boolean,
      chain: Schema.Array(
        Schema.Struct({
          instanceId: Schema.String,
          model: Schema.optional(Schema.String),
          options: Schema.optional(ProviderOptionSelections),
        }),
      ),
    }),
  ),
});
export type AetherProjectFallback = typeof AetherProjectFallback.Type;

/**
 * Aether-managed OpenCode Browse (authenticated real-Chrome automation). Deliberately carries no
 * cookies, tokens, relay secrets or tab URLs: only whether the shared relay and extension are up.
 */
export const AetherBrowseState = Schema.Literals([
  "ready",
  "no-browser",
  "relay-stopped",
  "not-installed",
  "error",
]);
export type AetherBrowseState = typeof AetherBrowseState.Type;

export const AetherBrowseStatus = Schema.Struct({
  state: AetherBrowseState,
  /** Operator-readable cause and next step; never contains credentials. */
  detail: Schema.String,
  version: Schema.NullOr(Schema.String),
  /** Names of connected browsers (e.g. "Chrome on pop-os"). */
  browsers: Schema.Array(Schema.String),
  /** Tabs the agent is currently authorized to drive. */
  tabCount: Schema.Number,
  /** Home directory the shared relay state lives under, identical for every provider session. */
  hostHome: Schema.String,
  checkedAt: Schema.String,
  /** Consecutive automatic reconnect attempts made since the last healthy check. */
  reconnectAttempts: Schema.Number,
  /** True when automatic reconnection stopped; a manual Reconnect is needed. */
  reconnectExhausted: Schema.Boolean,
});
export type AetherBrowseStatus = typeof AetherBrowseStatus.Type;

export const AetherWorkspaceInspection = Schema.Struct({
  root: Schema.String,
  exists: Schema.Boolean,
  gitRoot: Schema.NullOr(Schema.String),
  branch: Schema.NullOr(Schema.String),
  remote: Schema.NullOr(Schema.String),
  sourceFileCount: Schema.Number,
  entries: Schema.Array(Schema.String),
  placeholderOnly: Schema.Boolean,
  insideAppData: Schema.Boolean,
  issues: Schema.Array(Schema.Struct({ code: Schema.String, message: Schema.String })),
});
export type AetherWorkspaceInspection = typeof AetherWorkspaceInspection.Type;

export const AetherWorkspaceInspectInput = Schema.Struct({ projectId: ProjectId });
export type AetherWorkspaceInspectInput = typeof AetherWorkspaceInspectInput.Type;

export const AetherWorkspaceInspectResult = Schema.Struct({
  projectId: ProjectId,
  title: Schema.String,
  /** The one canonical source directory every agent, terminal and Git action uses. */
  registered: AetherWorkspaceInspection,
  /** Working directories of this project's provider sessions, newest first. */
  sessionCwds: Schema.Array(Schema.String),
  /** Other directories this project's agents wrote source into, found in transcripts. */
  candidates: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      fileChanges: Schema.Number,
      inspection: AetherWorkspaceInspection,
    }),
  ),
});
export type AetherWorkspaceInspectResult = typeof AetherWorkspaceInspectResult.Type;

export const AetherWorktreeLifecycle = Schema.Literals([
  "active",
  "awaiting-review",
  "ready-for-integration",
  "integrated",
  "abandoned",
  "archived",
]);
export type AetherWorktreeLifecycle = typeof AetherWorktreeLifecycle.Type;

export const AetherWorktreeEntry = Schema.Struct({
  path: Schema.String,
  /** The primary checkout is listed first and is never a cleanup candidate. */
  isPrimary: Schema.Boolean,
  /** True when the directory is inside Aether's managed worktree storage. */
  managed: Schema.Boolean,
  branch: Schema.NullOr(Schema.String),
  head: Schema.NullOr(Schema.String),
  lifecycle: AetherWorktreeLifecycle,
  locked: Schema.Boolean,
  /** Git lists it, but its directory is gone. */
  missing: Schema.Boolean,
  trackedChanges: Schema.Number,
  untracked: Schema.Number,
  significantIgnored: Schema.Number,
  unpushedCommits: Schema.NullOr(Schema.Number),
  pushed: Schema.NullOr(Schema.Boolean),
  integrationRef: Schema.NullOr(Schema.String),
  integrated: Schema.NullOr(Schema.Boolean),
  lastActivityMs: Schema.NullOr(Schema.Number),
  sizeBytes: Schema.NullOr(Schema.Number),
  activeSessions: Schema.Number,
  /** Dry run only. Nothing is removed by Aether from this report. */
  cleanup: Schema.Struct({
    eligible: Schema.Boolean,
    blockers: Schema.Array(Schema.String),
    notes: Schema.Array(Schema.String),
  }),
});
export type AetherWorktreeEntry = typeof AetherWorktreeEntry.Type;

export const AetherWorktreeInspectInput = Schema.Struct({ projectId: ProjectId });
export type AetherWorktreeInspectInput = typeof AetherWorktreeInspectInput.Type;

export const AetherWorktreeInspectResult = Schema.Struct({
  projectId: ProjectId,
  /** The registered project directory the inspection started from. */
  projectRoot: Schema.String,
  /** The primary repository the worktrees belong to, or null when the project is not a Git repository. */
  repository: Schema.NullOr(Schema.String),
  managedDirectory: Schema.String,
  /** Whether the repository has any remote; with none, every commit exists only on this machine. */
  hasRemote: Schema.Boolean,
  worktrees: Schema.Array(AetherWorktreeEntry),
  /** Several live sessions share one checkout: an isolated worktree would avoid conflicting edits. */
  sharedCheckoutWarning: Schema.NullOr(Schema.String),
  summary: Schema.Struct({
    total: Schema.Number,
    outsideManagedStorage: Schema.Number,
    cleanupEligible: Schema.Number,
    cleanupBlocked: Schema.Number,
    reclaimableBytes: Schema.Number,
  }),
});
export type AetherWorktreeInspectResult = typeof AetherWorktreeInspectResult.Type;

export const AetherWorkspaceRemapInput = Schema.Struct({
  projectId: ProjectId,
  newRoot: Schema.String,
  /** The root the caller saw; a mismatch means the mapping changed meanwhile. */
  expectedCurrentRoot: Schema.String,
  /** False previews the change; true applies it. Files are never moved, copied or deleted. */
  confirm: Schema.Boolean,
});
export type AetherWorkspaceRemapInput = typeof AetherWorkspaceRemapInput.Type;

export const AetherWorkspaceRemapResult = Schema.Struct({
  applied: Schema.Boolean,
  previousRoot: Schema.String,
  proposed: AetherWorkspaceInspection,
  /** Reasons the mapping cannot be applied, or things worth reading before confirming. */
  blockers: Schema.Array(Schema.String),
  warnings: Schema.Array(Schema.String),
});
export type AetherWorkspaceRemapResult = typeof AetherWorkspaceRemapResult.Type;

export class AetherError extends Schema.TaggedError<AetherError>()("AetherError", {
  reason: Schema.String,
}) {
  override get message(): string {
    return this.reason;
  }
}
