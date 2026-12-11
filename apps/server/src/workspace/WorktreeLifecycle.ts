// @effect-diagnostics nodeBuiltinImport:off -- The registry is a small atomic JSON file; /proc is read to find processes using a tree.
/**
 * Worktree lifecycle, conservative cleanup assessment, isolation policy and migration planning.
 *
 * Nothing in this module removes, moves or rewrites a worktree. Cleanup produces a dry-run report
 * and migration produces a plan; applying either is a separate, explicitly confirmed action.
 */
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import type { WorktreeFacts } from "./WorktreeAudit.ts";

export type WorktreeLifecycle =
  | "active"
  | "awaiting-review"
  | "ready-for-integration"
  | "integrated"
  | "abandoned"
  | "archived"
  | "cleanup-eligible";

/** Metadata Git cannot hold: who owns the tree, why it exists, and what the user decided. */
export interface WorktreeRecord {
  readonly id: string;
  readonly projectId: string;
  readonly path: string;
  readonly branch: string | null;
  readonly baseCommit: string | null;
  readonly createdAt: string;
  readonly lastActivityAt: string;
  readonly ownerSessionId: string | null;
  readonly task: string | null;
  /** A person's explicit decision; derived state never overwrites it. */
  readonly declared: "awaiting-review" | "abandoned" | "archived" | null;
}

export const deriveLifecycle = (
  facts: WorktreeFacts,
  record: Pick<WorktreeRecord, "declared"> | null,
  activeSessions: number,
): WorktreeLifecycle => {
  if (record?.declared === "archived") return "archived";
  if (activeSessions > 0) return "active";
  if (facts.integrated === true && facts.trackedChanges === 0) return "integrated";
  if (record?.declared === "abandoned") return "abandoned";
  if (record?.declared === "awaiting-review") return "awaiting-review";
  if (facts.trackedChanges > 0 || facts.untracked > 0) return "active";
  if (facts.pushed === true && facts.unpushedCommits === 0 && facts.integrated === false)
    return "ready-for-integration";
  return "active";
};

export interface CleanupContext {
  /** Working directories of agent sessions that are not finished. */
  readonly activeSessionCwds: ReadonlyArray<string>;
  /** Working directories of running processes, such as preview and dev servers. */
  readonly processCwds: ReadonlyArray<string>;
  /** Paths whose removal needs a release artifact or document preserved first. */
  readonly pinnedPaths?: ReadonlyArray<string>;
}

export interface CleanupAssessment {
  readonly path: string;
  readonly branch: string | null;
  readonly eligible: boolean;
  readonly blockers: ReadonlyArray<string>;
  readonly notes: ReadonlyArray<string>;
  readonly sizeBytes: number | null;
}

const within = (parent: string, child: string) => {
  const relative = NodePath.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !NodePath.isAbsolute(relative));
};

/**
 * Eligible only when every safety condition is known and satisfied. An unknown fact blocks: the
 * assessment never guesses that work is safe. Pushed, merged and deployed are different states;
 * only `integrated` into a known integration ref allows removal, and deployment is never inferred.
 */
export const assessCleanup = (facts: WorktreeFacts, context: CleanupContext): CleanupAssessment => {
  const blockers: Array<string> = [];
  const notes: Array<string> = [];
  const path = facts.path;
  if (facts.kind !== "linked-worktree")
    blockers.push(
      "Not a linked Git worktree; the primary repository and independent clones are never removed here.",
    );
  if (facts.locked) blockers.push("The worktree is locked in Git.");
  if (context.activeSessionCwds.some((cwd) => within(path, cwd)))
    blockers.push("An active agent session is using this worktree.");
  if (context.processCwds.some((cwd) => within(path, cwd)))
    blockers.push(
      "A running process, such as a preview or development server, uses this worktree.",
    );
  if ((context.pinnedPaths ?? []).some((pinned) => within(path, pinned)))
    blockers.push("Release artifacts or documentation inside it are pinned.");
  if (facts.prunable) {
    notes.push(
      "Git reports this worktree as prunable: its directory is gone. Pruning only removes Git's bookkeeping.",
    );
  } else {
    if (facts.trackedChanges > 0)
      blockers.push(`${facts.trackedChanges} uncommitted tracked change(s).`);
    if (facts.untracked > 0) blockers.push(`${facts.untracked} untracked file(s) would be lost.`);
    if (facts.significantIgnored > 0)
      blockers.push(
        `${facts.significantIgnored} ignored file(s) outside rebuildable directories would be lost.`,
      );
    if (facts.unpushedCommits === null)
      blockers.push("Unpushed commit state could not be determined.");
    else if (facts.unpushedCommits > 0)
      blockers.push(
        `${facts.unpushedCommits} commit(s) exist only in this repository (not on any remote).`,
      );
    if (facts.integrationRef === null)
      blockers.push(
        "No integration branch is declared or discoverable, so merge status is unknown.",
      );
    else if (facts.integrated === null)
      blockers.push(`Merge status against ${facts.integrationRef} could not be determined.`);
    else if (facts.integrated === false) {
      blockers.push(
        facts.pushed === true
          ? `Pushed but not merged into ${facts.integrationRef}; the branch is still live work.`
          : `Not merged into ${facts.integrationRef}.`,
      );
    }
  }
  if (blockers.length === 0)
    notes.push(
      "Merged into the integration ref and clean. Removal still needs explicit confirmation; deployment status is not checked.",
    );
  return {
    path,
    branch: facts.branch,
    eligible: blockers.length === 0,
    blockers,
    notes,
    sizeBytes: facts.sizeBytes,
  };
};

export interface CleanupReport {
  readonly eligible: ReadonlyArray<CleanupAssessment>;
  readonly blocked: ReadonlyArray<CleanupAssessment>;
  readonly reclaimableBytes: number;
}

/** Dry run. Lists what could be removed and why everything else cannot; removes nothing. */
export const cleanupReport = (
  worktrees: ReadonlyArray<WorktreeFacts>,
  context: CleanupContext,
): CleanupReport => {
  const assessments = worktrees.map((facts) => assessCleanup(facts, context));
  const eligible = assessments.filter((assessment) => assessment.eligible);
  return {
    eligible,
    blocked: assessments.filter((assessment) => !assessment.eligible),
    reclaimableBytes: eligible.reduce(
      (total, assessment) => total + (assessment.sizeBytes ?? 0),
      0,
    ),
  };
};

export type IsolationDecision =
  | { readonly action: "use-canonical"; readonly path: string; readonly reason: string }
  | { readonly action: "reuse-worktree"; readonly path: string; readonly reason: string }
  | { readonly action: "create-worktree"; readonly reason: string }
  | { readonly action: "blocked"; readonly reason: string };

export interface IsolationRequest {
  readonly canonicalPath: string;
  /** Another agent is currently working in the canonical directory. */
  readonly canonicalBusy: boolean;
  readonly reason:
    | "routine"
    | "concurrent"
    | "experiment"
    | "release"
    | "security"
    | "user-requested";
  readonly worktrees: ReadonlyArray<{
    readonly path: string;
    readonly branch: string | null;
    readonly lifecycle: WorktreeLifecycle;
    readonly activeSessions: number;
    readonly ownerSessionId: string | null;
    readonly task: string | null;
  }>;
  readonly requestingSessionId: string;
  /** Task the caller wants a tree for, to match against an existing owner. */
  readonly task?: string | null;
}

/**
 * Project isolation policy. Routine sequential work reuses the canonical directory or an existing
 * suitable worktree. A new worktree is created only for a reason that needs isolation, and two
 * agents are never given the same working tree.
 */
export const decideIsolation = (request: IsolationRequest): IsolationDecision => {
  const needsIsolation = request.reason !== "routine";
  const own = request.worktrees.find(
    (candidate) =>
      candidate.ownerSessionId === request.requestingSessionId &&
      candidate.lifecycle !== "archived" &&
      candidate.lifecycle !== "integrated",
  );
  if (own !== undefined)
    return {
      action: "reuse-worktree",
      path: own.path,
      reason: "This session already owns an environment.",
    };
  if (!needsIsolation) {
    if (!request.canonicalBusy)
      return {
        action: "use-canonical",
        path: request.canonicalPath,
        reason: "Routine sequential work reuses the canonical directory.",
      };
    const free = request.worktrees.find(
      (candidate) =>
        candidate.activeSessions === 0 &&
        (candidate.lifecycle === "active" || candidate.lifecycle === "awaiting-review") &&
        (request.task == null || candidate.task === request.task),
    );
    if (free !== undefined)
      return {
        action: "reuse-worktree",
        path: free.path,
        reason: "An idle registered worktree for this task exists.",
      };
    return {
      action: "create-worktree",
      reason:
        "The canonical directory is in use by another agent; concurrent work needs its own worktree.",
    };
  }
  const reusable = request.worktrees.find(
    (candidate) =>
      candidate.activeSessions === 0 &&
      candidate.lifecycle !== "archived" &&
      candidate.lifecycle !== "integrated" &&
      candidate.lifecycle !== "abandoned" &&
      request.task != null &&
      candidate.task === request.task,
  );
  if (reusable !== undefined)
    return {
      action: "reuse-worktree",
      path: reusable.path,
      reason: "An idle worktree already exists for this task.",
    };
  return { action: "create-worktree", reason: `Isolation requested (${request.reason}).` };
};

/** Refuses to hand one working tree to two sessions. */
export const claimWorktree = (
  worktrees: ReadonlyArray<{
    readonly path: string;
    readonly activeSessionIds: ReadonlyArray<string>;
  }>,
  path: string,
  sessionId: string,
): { readonly granted: boolean; readonly heldBy: ReadonlyArray<string> } => {
  const holders = (
    worktrees.find((candidate) => NodePath.resolve(candidate.path) === NodePath.resolve(path))
      ?.activeSessionIds ?? []
  ).filter((holder) => holder !== sessionId);
  return { granted: holders.length === 0, heldBy: holders };
};

export interface MigrationStep {
  readonly from: string;
  readonly to: string;
  readonly branch: string | null;
  /** Git-supported operation to run only after approval. */
  readonly command: ReadonlyArray<string>;
  readonly preconditions: ReadonlyArray<string>;
  readonly risks: ReadonlyArray<string>;
}

/**
 * Proposes moving linked worktrees into managed storage with `git worktree move`, which updates
 * both sides of the link. This is a plan only; nothing is moved until a person approves it.
 */
export const planMigration = (input: {
  readonly canonicalRepository: string;
  readonly projectSlug: string;
  readonly managedDirectory: string;
  /** Other storage locations already under Aether management, for example an earlier setting. */
  readonly alreadyManagedDirectories?: ReadonlyArray<string>;
  readonly worktrees: ReadonlyArray<WorktreeFacts>;
  readonly activeSessionCwds: ReadonlyArray<string>;
  readonly processCwds: ReadonlyArray<string>;
}): ReadonlyArray<MigrationStep> =>
  input.worktrees
    .filter(
      (facts) =>
        facts.kind === "linked-worktree" &&
        !facts.prunable &&
        ![input.managedDirectory, ...(input.alreadyManagedDirectories ?? [])].some((dir) =>
          within(dir, facts.path),
        ),
    )
    .map((facts) => {
      const to = NodePath.join(
        input.managedDirectory,
        input.projectSlug,
        NodePath.basename(facts.path),
      );
      const preconditions: Array<string> = [];
      const risks: Array<string> = [
        "Dependencies installed with absolute paths (node_modules, virtualenvs, build caches) may need reinstalling.",
      ];
      if (input.activeSessionCwds.some((cwd) => within(facts.path, cwd)))
        preconditions.push("Stop the agent session using this worktree first.");
      if (input.processCwds.some((cwd) => within(facts.path, cwd)))
        preconditions.push("Stop the running preview or development server first.");
      if (facts.locked)
        preconditions.push("The worktree is locked; unlock it deliberately before moving.");
      if (facts.trackedChanges + facts.untracked > 0)
        risks.push(
          "Uncommitted work exists; it moves with the directory but should be committed or stashed first.",
        );
      if ((facts.unpushedCommits ?? 0) > 0)
        risks.push("Unpushed commits exist; push or back up the branch before moving.");
      risks.push(
        "Existing agent session records that stored this path keep the old path until remapped.",
      );
      return {
        from: facts.path,
        to,
        branch: facts.branch,
        command: ["git", "-C", input.canonicalRepository, "worktree", "move", facts.path, to],
        preconditions,
        risks,
      };
    });

/** Atomic JSON registry. Git stays authoritative for what exists; this keeps what Git cannot hold. */
export class WorktreeRegistry {
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  private read(): Array<WorktreeRecord> {
    try {
      const parsed = JSON.parse(NodeFS.readFileSync(this.file, "utf8")) as {
        records?: Array<WorktreeRecord>;
      };
      return Array.isArray(parsed.records) ? parsed.records : [];
    } catch {
      return [];
    }
  }

  private write(records: ReadonlyArray<WorktreeRecord>) {
    NodeFS.mkdirSync(NodePath.dirname(this.file), { recursive: true });
    const temp = `${this.file}.${process.pid}.tmp`;
    NodeFS.writeFileSync(temp, JSON.stringify({ version: 1, records }, null, 2));
    NodeFS.renameSync(temp, this.file);
  }

  list(projectId?: string): ReadonlyArray<WorktreeRecord> {
    return this.read().filter(
      (record) => projectId === undefined || record.projectId === projectId,
    );
  }

  register(record: WorktreeRecord): WorktreeRecord {
    const records = this.read();
    const key = NodePath.resolve(record.path);
    const existing = records.find((candidate) => NodePath.resolve(candidate.path) === key);
    if (existing !== undefined) return existing;
    this.write([...records, { ...record, path: key }]);
    return record;
  }

  update(
    path: string,
    patch: Partial<Omit<WorktreeRecord, "id" | "projectId" | "path">>,
  ): WorktreeRecord | null {
    const key = NodePath.resolve(path);
    let updated: WorktreeRecord | null = null;
    this.write(
      this.read().map((record) => {
        if (NodePath.resolve(record.path) !== key) return record;
        updated = { ...record, ...patch };
        return updated;
      }),
    );
    return updated;
  }
}

/** Working directories of live processes on Linux; empty elsewhere, where the caller must say so. */
export const runningProcessCwds = async (): Promise<ReadonlyArray<string>> => {
  try {
    const pids = (await NodeFS.promises.readdir("/proc")).filter((name) => /^\d+$/.test(name));
    const cwds = await Promise.all(
      pids.map((pid) => NodeFS.promises.readlink(`/proc/${pid}/cwd`).catch(() => null)),
    );
    return cwds.filter((cwd): cwd is string => cwd !== null);
  } catch {
    return [];
  }
};
