import type {
  AetherGraph,
  AetherGraphEdge,
  AetherGraphInput,
  AetherGraphNode,
  AetherSkill,
} from "@t3tools/contracts";

import { SECURITY_CONTROLS } from "../security/controls.ts";
import type { ObservedEdge } from "./repoAnalysis.ts";
import { type AetherDb, nowIso, transaction } from "./store.ts";

/**
 * Rebuilds the project graph. Every edge carries the evidence that produced it: a manifest,
 * an import line, a document mention, a memory's citation, a finding's location, a session's
 * tool call, or the control registry. Nothing is inferred beyond that.
 */
export const rebuildGraph = (
  db: AetherDb,
  projectId: string,
  repoEdges: ReadonlyArray<ObservedEdge>,
  skills: ReadonlyArray<AetherSkill>,
) => {
  const nodes = new Map<string, AetherGraphNode>();
  const edges = new Map<string, AetherGraphEdge>();
  const node = (n: { id: string; kind: string; label: string; detail?: string | null }) => {
    if (!nodes.has(n.id))
      nodes.set(n.id, { id: n.id, kind: n.kind, label: n.label, detail: n.detail ?? null });
    return n.id;
  };
  const edge = (from: string, to: string, kind: string, evidence: string) => {
    if (from !== to) edges.set(`${from}|${to}|${kind}`, { from, to, kind, evidence });
  };
  for (const observed of repoEdges)
    edge(node(observed.from), node(observed.to), observed.kind, observed.evidence);

  const memories = db
    .prepare(
      "SELECT id, category, title, evidence_json FROM memories WHERE project_id = ? AND status = 'current' AND verification != 'rejected'",
    )
    .all(projectId) as unknown as Array<{
    id: string;
    category: string;
    title: string;
    evidence_json: string;
  }>;
  const graphKind = (category: string) =>
    category === "requirement" || category === "security-requirement"
      ? "requirement"
      : category === "decision"
        ? "decision"
        : category.startsWith("task")
          ? "task"
          : "memory";
  for (const memory of memories) {
    const evidence = JSON.parse(memory.evidence_json) as Array<{
      kind: string;
      ref: string;
      line?: number;
    }>;
    const fileEvidence = evidence.filter((e) => e.kind === "file" && e.ref !== ".");
    if (fileEvidence.length === 0) continue;
    const id = node({
      id: `memory:${memory.id}`,
      kind: graphKind(memory.category),
      label: memory.title,
      detail: memory.category,
    });
    for (const e of fileEvidence.slice(0, 12)) {
      edge(
        id,
        node({
          id: `file:${e.ref}`,
          kind: e.ref.endsWith(".md") ? "document" : "file",
          label: e.ref,
        }),
        "cites",
        e.line ? `${e.ref}:${e.line}` : e.ref,
      );
    }
  }

  const findings = db
    .prepare(
      "SELECT id, control_id, title, file, line, severity FROM findings WHERE project_id = ? AND status = 'open'",
    )
    .all(projectId) as unknown as Array<{
    id: string;
    control_id: string | null;
    title: string;
    file: string | null;
    line: number | null;
    severity: string;
  }>;
  for (const finding of findings) {
    const id = node({
      id: `finding:${finding.id}`,
      kind: "finding",
      label: finding.title,
      detail: finding.severity,
    });
    if (finding.file)
      edge(
        id,
        node({ id: `file:${finding.file}`, kind: "file", label: finding.file }),
        "found_in",
        finding.line ? `${finding.file}:${finding.line}` : finding.file,
      );
    if (finding.control_id) {
      const control = SECURITY_CONTROLS.find((c) => c.id === finding.control_id);
      edge(
        id,
        node({
          id: `control:${finding.control_id}`,
          kind: "control",
          label: `${finding.control_id} ${control?.name ?? ""}`.trim(),
        }),
        "violates",
        "scanner mapping",
      );
    }
  }

  const sessions = db
    .prepare("SELECT key, provider, title, files_json FROM history_sessions WHERE project_id = ?")
    .all(projectId) as unknown as Array<{
    key: string;
    provider: string;
    title: string;
    files_json: string;
  }>;
  for (const session of sessions) {
    const files = JSON.parse(session.files_json) as Array<string>;
    if (files.length === 0) continue;
    const id = node({
      id: `session:${session.key}`,
      kind: "session",
      label: session.title,
      detail: session.provider,
    });
    for (const file of files.slice(0, 30))
      edge(
        id,
        node({ id: `file:${file}`, kind: "file", label: file }),
        "touched",
        `${session.provider} tool call`,
      );
  }

  // Controls and skills link only through the registry, and only when something else references them.
  for (const control of SECURITY_CONTROLS) {
    const controlId = `control:${control.id}`;
    if (!nodes.has(controlId)) continue;
    for (const name of control.skills) {
      const skill = skills.find((s) => s.name === name);
      if (skill)
        edge(
          node({
            id: `skill:${skill.name}`,
            kind: "skill",
            label: skill.name,
            detail: skill.scope,
          }),
          controlId,
          "covers",
          "security control registry",
        );
    }
  }

  transaction(db, () => {
    db.prepare("DELETE FROM graph_nodes WHERE project_id = ?").run(projectId);
    db.prepare("DELETE FROM graph_edges WHERE project_id = ?").run(projectId);
    const insertNode = db.prepare(
      "INSERT INTO graph_nodes (project_id, id, kind, label, detail) VALUES (?, ?, ?, ?, ?)",
    );
    for (const n of nodes.values()) insertNode.run(projectId, n.id, n.kind, n.label, n.detail);
    const insertEdge = db.prepare(
      "INSERT INTO graph_edges (project_id, src, dst, kind, evidence) VALUES (?, ?, ?, ?, ?)",
    );
    for (const e of edges.values()) insertEdge.run(projectId, e.from, e.to, e.kind, e.evidence);
    db.prepare("UPDATE projects SET graph_built_at = ? WHERE project_id = ?").run(
      nowIso(),
      projectId,
    );
  });
  return { nodes: nodes.size, edges: edges.size };
};

export const graphCounts = (db: AetherDb, projectId: string) => ({
  nodes: Number(
    (
      db.prepare("SELECT count(*) AS n FROM graph_nodes WHERE project_id = ?").get(projectId) as {
        n: number;
      }
    ).n,
  ),
  edges: Number(
    (
      db.prepare("SELECT count(*) AS n FROM graph_edges WHERE project_id = ?").get(projectId) as {
        n: number;
      }
    ).n,
  ),
});

export const queryGraph = (db: AetherDb, input: AetherGraphInput): AetherGraph => {
  const limit = Math.min(input.limit ?? 400, 1500);
  const all = db
    .prepare("SELECT id, kind, label, detail FROM graph_nodes WHERE project_id = ?")
    .all(input.projectId) as unknown as Array<AetherGraphNode>;
  const allEdges = (
    db
      .prepare("SELECT src, dst, kind, evidence FROM graph_edges WHERE project_id = ?")
      .all(input.projectId) as unknown as Array<{
      src: string;
      dst: string;
      kind: string;
      evidence: string;
    }>
  ).map((e): AetherGraphEdge => ({ from: e.src, to: e.dst, kind: e.kind, evidence: e.evidence }));
  const kinds = input.kinds && input.kinds.length > 0 ? new Set(input.kinds) : null;
  const query = input.query?.trim().toLowerCase() ?? "";
  const degree = new Map<string, number>();
  for (const e of allEdges) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }
  const seeds = all.filter(
    (n) =>
      (!kinds || kinds.has(n.kind)) &&
      (query === "" || n.label.toLowerCase().includes(query) || n.id.toLowerCase().includes(query)),
  );
  const keep = new Set<string>();
  for (const seed of seeds.sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))) {
    if (keep.size >= limit) break;
    keep.add(seed.id);
  }
  // A search also shows each match's direct neighbours, so relationships stay visible.
  if (query !== "") {
    for (const e of allEdges) {
      if (keep.size >= limit) break;
      if (keep.has(e.from) && !keep.has(e.to)) keep.add(e.to);
      else if (keep.has(e.to) && !keep.has(e.from)) keep.add(e.from);
    }
  }
  const builtAt =
    (
      db
        .prepare("SELECT graph_built_at FROM projects WHERE project_id = ?")
        .get(input.projectId) as { graph_built_at: string | null } | undefined
    )?.graph_built_at ?? null;
  return {
    nodes: all.filter((n) => keep.has(n.id)),
    edges: allEdges.filter((e) => keep.has(e.from) && keep.has(e.to)),
    totalNodes: all.length,
    totalEdges: allEdges.length,
    builtAt,
  };
};
