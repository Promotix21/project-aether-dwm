// @effect-diagnostics globalDate:off -- Plain synchronous store code below the Effect service boundary.
import type {
  AetherMemory,
  AetherMemoryActionInput,
  AetherMemoryCategory,
  AetherMemoryListInput,
  AetherMemoryUpsertInput,
  AetherProjectProfile,
  ProjectId,
} from "@t3tools/contracts";

import type { RepoAnalysis } from "./repoAnalysis.ts";
import { redact } from "./redact.ts";
import { type AetherDb, FTS_STOPWORD_SET, ftsQuery, newId, nowIso, transaction } from "./store.ts";

interface MemoryRow {
  id: string;
  project_id: string;
  category: string;
  title: string;
  content: string;
  source: string;
  evidence_json: string;
  verification: string;
  status: string;
  superseded_by: string | null;
  pinned: number;
  originator: string;
  related_json: string;
  created_at: string;
  updated_at: string;
}

const toMemory = (row: MemoryRow): AetherMemory => ({
  id: row.id,
  projectId: row.project_id as ProjectId,
  category: row.category as AetherMemoryCategory,
  title: row.title,
  content: row.content,
  source: row.source,
  evidence: JSON.parse(row.evidence_json),
  verification: row.verification as AetherMemory["verification"],
  status: row.status as AetherMemory["status"],
  supersededBy: row.superseded_by,
  pinned: row.pinned === 1,
  originator: row.originator as AetherMemory["originator"],
  relatedIds: JSON.parse(row.related_json),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const syncFts = (db: AetherDb, id: string) => {
  db.prepare("DELETE FROM memories_fts WHERE id = ?").run(id);
  const row = db
    .prepare("SELECT id, project_id, title, content FROM memories WHERE id = ?")
    .get(id) as { id: string; project_id: string; title: string; content: string } | undefined;
  if (row)
    db.prepare("INSERT INTO memories_fts (id, project_id, title, content) VALUES (?, ?, ?, ?)").run(
      row.id,
      row.project_id,
      row.title,
      row.content,
    );
};

export const getMemory = (db: AetherDb, projectId: string, id: string): AetherMemory | null => {
  const row = db
    .prepare("SELECT * FROM memories WHERE id = ? AND project_id = ?")
    .get(id, projectId) as MemoryRow | undefined;
  return row ? toMemory(row) : null;
};

export const countMemories = (db: AetherDb, projectId: string) =>
  Number(
    (
      db
        .prepare("SELECT count(*) AS n FROM memories WHERE project_id = ? AND status = 'current'")
        .get(projectId) as { n: number }
    ).n,
  );

export const listMemories = (
  db: AetherDb,
  input: AetherMemoryListInput,
): ReadonlyArray<AetherMemory> => {
  const limit = Math.min(input.limit ?? 200, 500);
  const filters: Array<string> = ["m.project_id = ?"];
  const params: Array<string | number> = [input.projectId];
  if (!input.includeSuperseded) filters.push("m.status = 'current'");
  if (input.id) {
    filters.push("m.id = ?");
    params.push(input.id);
  }
  if (input.category) {
    filters.push("m.category = ?");
    params.push(input.category);
  }
  const query = input.query ? ftsQuery(input.query) : null;
  const rows = query
    ? (db
        .prepare(
          `SELECT m.* FROM memories_fts f JOIN memories m ON m.id = f.id
           WHERE memories_fts MATCH ? AND ${filters.join(" AND ")}
           ORDER BY m.pinned DESC, bm25(memories_fts, 0, 0, 4.0, 1.0) LIMIT ?`,
        )
        .all(query, ...params, limit) as unknown as Array<MemoryRow>)
    : (db
        .prepare(
          `SELECT m.* FROM memories m WHERE ${filters.join(" AND ")} ORDER BY m.pinned DESC, m.updated_at DESC LIMIT ?`,
        )
        .all(...params, limit) as unknown as Array<MemoryRow>);
  return rows.map(toMemory);
};

export const upsertMemory = (
  db: AetherDb,
  input: AetherMemoryUpsertInput & { source?: string },
): AetherMemory =>
  transaction(db, () => {
    const now = nowIso();
    const content = redact(input.content);
    const title = redact(input.title);
    if (input.id) {
      const existing = getMemory(db, input.projectId, input.id);
      if (!existing) throw new Error(`Memory ${input.id} does not exist in this project.`);
      db.prepare(
        `UPDATE memories SET category = ?, title = ?, content = ?, evidence_json = ?, verification = ?, pinned = ?, updated_at = ?,
         source = CASE WHEN source = 'onboarding' THEN 'onboarding+user' ELSE source END
         WHERE id = ? AND project_id = ?`,
      ).run(
        input.category,
        title,
        content,
        JSON.stringify(input.evidence ?? existing.evidence),
        // An edit by the user is a correction they stand behind.
        input.verification ?? (input.originator === "agent" ? "unverified" : "verified"),
        (input.pinned ?? existing.pinned) ? 1 : 0,
        now,
        input.id,
        input.projectId,
      );
      syncFts(db, input.id);
      return getMemory(db, input.projectId, input.id)!;
    }
    const id = newId("mem");
    const originator = input.originator ?? "user";
    db.prepare(
      `INSERT INTO memories (id, project_id, category, title, content, source, evidence_json, verification, status, superseded_by, pinned, originator, related_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'current', NULL, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.projectId,
      input.category,
      title,
      content,
      input.source ?? originator,
      JSON.stringify(
        input.evidence ??
          (originator === "user" ? [{ kind: "user", ref: "entered in Aether" }] : []),
      ),
      // Agent statements never become authoritative on their own.
      originator === "agent" ? "unverified" : (input.verification ?? "verified"),
      input.pinned ? 1 : 0,
      originator,
      JSON.stringify(input.supersedes ? [input.supersedes] : []),
      now,
      now,
    );
    if (input.supersedes) {
      const result = db
        .prepare(
          "UPDATE memories SET status = 'superseded', superseded_by = ?, pinned = 0, updated_at = ? WHERE id = ? AND project_id = ?",
        )
        .run(id, now, input.supersedes, input.projectId);
      if (result.changes === 0)
        throw new Error(`Memory ${input.supersedes} does not exist in this project.`);
    }
    syncFts(db, id);
    return getMemory(db, input.projectId, id)!;
  });

export const memoryAction = (db: AetherDb, input: AetherMemoryActionInput) => {
  const now = nowIso();
  const where = "WHERE id = ? AND project_id = ?";
  const args = [input.id, input.projectId] as const;
  const action = input.action;
  if (action === "supersede") {
    transaction(db, () => {
      const replacementId = input.supersededBy;
      if (!replacementId || replacementId === input.id)
        throw new Error("Superseding needs a different replacement memory.");
      const replacement = getMemory(db, input.projectId, replacementId);
      if (
        !replacement ||
        replacement.status !== "current" ||
        replacement.verification === "rejected"
      )
        throw new Error(`Memory ${replacementId} is not a current record in this project.`);
      const result = db
        .prepare(
          "UPDATE memories SET status = 'superseded', superseded_by = ?, pinned = 0, updated_at = ? WHERE id = ? AND project_id = ?",
        )
        .run(replacementId, now, input.id, input.projectId);
      if (result.changes === 0)
        throw new Error(`Memory ${input.id} does not exist in this project.`);
      syncFts(db, input.id);
    });
    return;
  }
  const statements: Record<Exclude<AetherMemoryActionInput["action"], "supersede">, string> = {
    pin: `UPDATE memories SET pinned = 1, updated_at = ? ${where}`,
    unpin: `UPDATE memories SET pinned = 0, updated_at = ? ${where}`,
    verify: `UPDATE memories SET verification = 'verified', updated_at = ? ${where}`,
    reject: `UPDATE memories SET verification = 'rejected', pinned = 0, updated_at = ? ${where}`,
    restore: `UPDATE memories SET status = 'current', superseded_by = NULL, updated_at = ? ${where}`,
    delete: `DELETE FROM memories ${where}`,
  };
  transaction(db, () => {
    const result =
      action === "delete"
        ? db.prepare(statements.delete).run(...args)
        : db.prepare(statements[action]).run(now, ...args);
    if (result.changes === 0) throw new Error(`Memory ${input.id} does not exist in this project.`);
    syncFts(db, input.id);
  });
};

/** Applies a deterministic analysis: new observations are added, changed ones updated, vanished ones superseded. */
export const applyOnboarding = (
  db: AetherDb,
  projectId: string,
  workspaceRoot: string,
  analysis: RepoAnalysis,
) =>
  transaction(db, () => {
    const now = nowIso();
    const existing = new Map(
      (
        db
          .prepare(
            "SELECT id, fingerprint, title, content, evidence_json, status, source FROM memories WHERE project_id = ? AND fingerprint IS NOT NULL",
          )
          .all(projectId) as unknown as Array<{
          id: string;
          fingerprint: string;
          title: string;
          content: string;
          evidence_json: string;
          status: string;
          source: string;
        }>
      ).map((row) => [row.fingerprint, row]),
    );
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    let superseded = 0;
    const seen = new Set<string>();
    for (const memory of analysis.memories) {
      if (seen.has(memory.fingerprint)) continue;
      seen.add(memory.fingerprint);
      const prior = existing.get(memory.fingerprint);
      const evidenceJson = JSON.stringify(memory.evidence);
      if (!prior) {
        const id = newId("mem");
        db.prepare(
          `INSERT INTO memories (id, project_id, category, title, content, source, evidence_json, verification, status, superseded_by, pinned, originator, related_json, fingerprint, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'onboarding', ?, 'evidence', 'current', NULL, 0, 'aether', '[]', ?, ?, ?)`,
        ).run(
          id,
          projectId,
          memory.category,
          memory.title,
          memory.content,
          evidenceJson,
          memory.fingerprint,
          now,
          now,
        );
        syncFts(db, id);
        created++;
      } else if (prior.source !== "onboarding") {
        // The user corrected this observation; their version wins over re-analysis.
        unchanged++;
      } else if (
        prior.content !== memory.content ||
        prior.title !== memory.title ||
        prior.evidence_json !== evidenceJson ||
        prior.status !== "current"
      ) {
        db.prepare(
          "UPDATE memories SET category = ?, title = ?, content = ?, evidence_json = ?, status = 'current', superseded_by = NULL, updated_at = ? WHERE id = ?",
        ).run(memory.category, memory.title, memory.content, evidenceJson, now, prior.id);
        syncFts(db, prior.id);
        updated++;
      } else unchanged++;
    }
    for (const [fingerprint, prior] of existing) {
      if (!seen.has(fingerprint) && prior.source === "onboarding" && prior.status === "current") {
        db.prepare("UPDATE memories SET status = 'superseded', updated_at = ? WHERE id = ?").run(
          now,
          prior.id,
        );
        superseded++;
      }
    }
    db.prepare(
      `INSERT INTO projects (project_id, workspace_root, profile_json, onboarded_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (project_id) DO UPDATE SET workspace_root = excluded.workspace_root, profile_json = excluded.profile_json, onboarded_at = excluded.onboarded_at`,
    ).run(projectId, workspaceRoot, JSON.stringify(analysis.profile), now);
    return { created, updated, superseded, unchanged };
  });

export const getProfile = (db: AetherDb, projectId: string): AetherProjectProfile | null => {
  const row = db
    .prepare("SELECT profile_json FROM projects WHERE project_id = ?")
    .get(projectId) as { profile_json: string | null } | undefined;
  return row?.profile_json ? JSON.parse(row.profile_json) : null;
};

const CATEGORY_WEIGHT: Partial<Record<AetherMemoryCategory, number>> = {
  decision: 1.6,
  correction: 1.8,
  preference: 1.4,
  "approach-rejected": 1.5,
  "approach-approved": 1.4,
  "security-requirement": 1.4,
  requirement: 1.3,
  "known-issue": 1.2,
  "task-pending": 1.3,
};
const VERIFICATION_WEIGHT = { verified: 1.5, evidence: 1.2, unverified: 0.6, rejected: 0 } as const;

export interface RetrievedMemory {
  readonly memory: AetherMemory;
  readonly score: number;
}

/**
 * Ranks current memories for a task: text relevance, file overlap, pins, decision precedence,
 * verification and recency. Rejected and superseded records are never retrieved.
 */
export const retrieveMemories = (
  db: AetherDb,
  projectId: string,
  task: string,
  files: ReadonlyArray<string> = [],
  limit = 12,
): ReadonlyArray<RetrievedMemory> => {
  const query = ftsQuery(`${task} ${files.map((f) => f.split("/").pop() ?? "").join(" ")}`);
  const scored = new Map<string, RetrievedMemory>();
  const consider = (row: MemoryRow, relevance: number) => {
    const memory = toMemory(row);
    if (memory.verification === "rejected") return;
    const fileHit = files.some((file) =>
      memory.evidence.some(
        (e) => e.kind === "file" && (e.ref === file || file.startsWith(`${e.ref}/`)),
      ),
    );
    const ageDays = (Date.now() - Date.parse(memory.updatedAt)) / 86_400_000;
    const score =
      (relevance + (fileHit ? 2 : 0) + (memory.pinned ? 3 : 0)) *
      (CATEGORY_WEIGHT[memory.category] ?? 1) *
      VERIFICATION_WEIGHT[memory.verification] *
      (1 / (1 + Math.max(0, ageDays) / 180));
    const prior = scored.get(memory.id);
    if (!prior || prior.score < score) scored.set(memory.id, { memory, score });
  };
  if (query) {
    const rows = db
      .prepare(
        `SELECT m.*, bm25(memories_fts, 0, 0, 4.0, 1.0) AS rank FROM memories_fts f JOIN memories m ON m.id = f.id
         WHERE memories_fts MATCH ? AND m.project_id = ? AND m.status = 'current' ORDER BY rank LIMIT 60`,
      )
      .all(query, projectId) as unknown as Array<MemoryRow & { rank: number }>;
    for (const row of rows) consider(row, Math.min(6, -row.rank));
  }
  const pinned = db
    .prepare(
      "SELECT * FROM memories WHERE project_id = ? AND status = 'current' AND (pinned = 1 OR category IN ('correction', 'preference')) LIMIT 40",
    )
    .all(projectId) as unknown as Array<MemoryRow>;
  for (const row of pinned) consider(row, 0.5);
  return [...scored.values()]
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
};

const verificationLabel = (memory: AetherMemory) =>
  memory.verification === "verified"
    ? "verified"
    : memory.verification === "evidence"
      ? "evidence-backed"
      : memory.originator === "agent"
        ? "unverified agent record"
        : "unverified";

export const renderMemoryContext = (
  entries: ReadonlyArray<RetrievedMemory>,
  budgetChars: number,
): { text: string; used: ReadonlyArray<RetrievedMemory>; omitted: number } => {
  const used: Array<RetrievedMemory> = [];
  const parts: Array<string> = [];
  let size = 0;
  for (const entry of entries) {
    const { memory } = entry;
    const evidence = memory.evidence
      .slice(0, 2)
      .map((e) => (e.line ? `${e.ref}:${e.line}` : e.ref))
      .join(", ");
    const truncated = memory.content.length > 700;
    const body = truncated ? `${memory.content.slice(0, 699)}…` : memory.content;
    const block = `- [${memory.id} · ${memory.category} · ${verificationLabel(memory)}${memory.pinned ? " · pinned" : ""}] ${memory.title}${evidence ? ` (source: ${evidence})` : ""}\n  ${body.replaceAll("\n", "\n  ")}${truncated ? `\n  (truncated; full text: aether_brain_search id="${memory.id}")` : ""}`;
    if (size + block.length > budgetChars) continue;
    size += block.length;
    parts.push(block);
    used.push(entry);
  }
  return { text: parts.join("\n"), used, omitted: entries.length - used.length };
};

/** Why a record was placed in the continuity slot, which ranking does not decide. */
export type ContinuityReason = "checkpoint" | "deployment" | "test-evidence";

export interface ContinuityMemory {
  readonly memory: AetherMemory;
  readonly reason: ContinuityReason;
}

// Operational records are recovered only when the task is about that operation.
const DEPLOYMENT_INTENT =
  /\b(deploy\w*|releas\w*|publish\w*|ship\w*|roll\s?out|roll\s?back|go\s+live|push\s+live|production|staging|rsync|ssh|hosting)\b/i;
const VERIFICATION_INTENT = /\b(test\w*|verif\w+|regression|acceptance|qa|evidence|validate\w*)\b/i;

const CHECKPOINT_CANDIDATES = 30;
const TERM = /[\p{L}\p{N}_]{3,}/gu;

const currentByCategory = (
  db: AetherDb,
  projectId: string,
  category: AetherMemoryCategory,
  limit: number,
) =>
  (
    db
      .prepare(
        "SELECT * FROM memories WHERE project_id = ? AND category = ? AND status = 'current' AND verification != 'rejected' ORDER BY updated_at DESC LIMIT ?",
      )
      .all(projectId, category, limit) as unknown as Array<MemoryRow>
  ).map(toMemory);

/**
 * Continuity for a fresh provider session or handoff, allocated apart from relevance ranking:
 * the latest checkpoint that overlaps the task (else the newest one), plus the newest operational
 * records when the task is about deploying or verifying. Superseded and rejected records never qualify.
 */
export const retrieveContinuity = (
  db: AetherDb,
  projectId: string,
  task: string,
): ReadonlyArray<ContinuityMemory> => {
  const taskTerms = new Set(
    (task.toLowerCase().match(TERM) ?? []).filter((term) => !FTS_STOPWORD_SET.has(term)),
  );
  const result: Array<ContinuityMemory> = [];
  const checkpoints = currentByCategory(db, projectId, "session", CHECKPOINT_CANDIDATES);
  let best: AetherMemory | undefined;
  let bestOverlap = 0;
  for (const memory of checkpoints) {
    const words = new Set(`${memory.title} ${memory.content}`.toLowerCase().match(TERM) ?? []);
    let overlap = 0;
    for (const term of taskTerms) if (words.has(term)) overlap++;
    // Newest first, so a strictly greater overlap is required to displace a more recent checkpoint.
    if (overlap > bestOverlap) {
      best = memory;
      bestOverlap = overlap;
    }
  }
  const checkpoint = best ?? checkpoints[0];
  if (checkpoint) result.push({ memory: checkpoint, reason: "checkpoint" });
  if (DEPLOYMENT_INTENT.test(task))
    for (const memory of currentByCategory(db, projectId, "deployment", 2))
      result.push({ memory, reason: "deployment" });
  if (VERIFICATION_INTENT.test(task))
    for (const memory of currentByCategory(db, projectId, "test-evidence", 1))
      result.push({ memory, reason: "test-evidence" });
  return result;
};

export const CONTINUITY_GUIDANCE =
  "Project Brain continuity (Aether, provider-independent). Records are listed with IDs. Agent-written records are unverified: newer records, the workspace and the user's current instructions override older ones. If something you need is missing or truncated, call aether_brain_search (by words, or id=\"mem_…\" for the full text) before asking the user to repeat project information. For deployment requests, recover the established project procedure from these records and the repository's deploy docs before asking. Past deployments and past approvals are reference only: they never authorize a new production release. Confirm the exact target, source and approval with the user in this conversation before any deploy.";

/** Fits entries into a separate budget, shrinking later ones before dropping any. */
export const renderContinuityContext = (
  entries: ReadonlyArray<ContinuityMemory>,
  budgetChars: number,
  perEntryChars = 1800,
): string => {
  const parts: Array<string> = [];
  let remaining = budgetChars;
  entries.forEach((entry, index) => {
    const { memory } = entry;
    const head = `- [${memory.id} · ${memory.category} · ${verificationLabel(memory)} · updated ${memory.updatedAt.slice(0, 10)} · ${entry.reason}] ${memory.title}\n  `;
    const share = Math.min(perEntryChars, Math.floor(remaining / (entries.length - index)));
    const hint = `\n  (truncated; full text: aether_brain_search id="${memory.id}")`;
    // One for the newline joining entries; indentation of continuation lines is counted below.
    const room = share - head.length - hint.length - 1;
    if (room < 200) return;
    const truncated = memory.content.length > room;
    const raw = truncated ? `${memory.content.slice(0, room - 1)}…` : memory.content;
    let body = raw.replaceAll("\n", "\n  ");
    // Indenting adds characters; trim the body, not the hint, to stay inside the share.
    const over = head.length + body.length + (truncated ? hint.length : 0) + 1 - share;
    if (over > 0) body = `${body.slice(0, Math.max(0, body.length - over - 1))}…`;
    const block = `${head}${body}${truncated ? hint : ""}`;
    parts.push(block);
    remaining -= block.length + 1;
  });
  return parts.join("\n");
};
