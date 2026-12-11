// @effect-diagnostics nodeBuiltinImport:off -- A read-only maintainer CLI over the local disk.
/**
 * Read-only audit of a development directory: which children are canonical repositories, linked
 * worktrees, independent clones or plain directories, with Git state and a cleanup dry run.
 * Usage: node scripts/aether-worktree-audit.ts <scanRoot> [--managed <dir>] [--already-managed <dir>]... [--sizes] [--json]
 * It never writes, moves or removes anything.
 */
import * as NodePath from "node:path";

import { auditDirectory } from "../apps/server/src/workspace/WorktreeAudit.ts";
import {
  cleanupReport,
  planMigration,
  runningProcessCwds,
} from "../apps/server/src/workspace/WorktreeLifecycle.ts";

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const values = (name: string) =>
  args.flatMap((arg, index) =>
    arg === name && args[index + 1] !== undefined ? [args[index + 1]!] : [],
  );
const optionValues = new Set(["--managed", "--already-managed"].flatMap(values));
const scanRoot = args.find((arg) => !arg.startsWith("--") && !optionValues.has(arg));
if (scanRoot === undefined) {
  console.error("Usage: aether-worktree-audit.ts <scanRoot> [--managed <dir>] [--sizes] [--json]");
  process.exit(2);
}
const managed =
  values("--managed")[0] ?? NodePath.join(process.env.HOME ?? "", ".aether-workspace", "worktrees");
const alreadyManaged = values("--already-managed");
const audit = auditDirectory(scanRoot, { withSize: flag("--sizes") });
const processCwds = runningProcessCwds();
const mb = (bytes: number | null) =>
  bytes === null ? "n/a" : `${(bytes / 1024 / 1024).toFixed(0)} MB`;

const lines: Array<string> = [`# Worktree audit: ${audit.scanRoot}`, ""];
const plan = [];
for (const entry of audit.repositories) {
  const repo = entry.repository;
  lines.push(
    `## ${repo.kind}: ${repo.path}`,
    `branch ${repo.branch ?? "(detached)"}, integration ref ${repo.integrationRef ?? "UNKNOWN"}, tracked changes ${repo.trackedChanges}, untracked ${repo.untracked}, unpushed ${repo.unpushedCommits ?? "?"}`,
  );
  if (repo.canonicalRepository !== repo.path && repo.canonicalRepository !== null)
    lines.push(`independent clone of ${repo.canonicalRepository}`);
  const report = cleanupReport(entry.worktrees, { activeSessionCwds: [], processCwds });
  for (const worktree of entry.worktrees) {
    const assessment = [...report.eligible, ...report.blocked].find(
      (candidate) => candidate.path === worktree.path,
    )!;
    lines.push(
      `- ${NodePath.basename(worktree.path)} [${worktree.branch ?? "detached"}] changes ${worktree.trackedChanges}/${worktree.untracked}/${worktree.significantIgnored}ig, unpushed ${worktree.unpushedCommits ?? "?"}, pushed ${worktree.pushed}, integrated ${worktree.integrated}, size ${mb(worktree.sizeBytes)}`,
      `    ${assessment.eligible ? `cleanup-eligible (dry run only): ${assessment.notes.join(" ")}` : `blocked: ${assessment.blockers.join(" | ")}`}`,
    );
  }
  plan.push(
    ...planMigration({
      alreadyManagedDirectories: alreadyManaged,
      canonicalRepository: repo.path,
      projectSlug: NodePath.basename(repo.path)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-"),
      managedDirectory: managed,
      worktrees: entry.worktrees,
      activeSessionCwds: [],
      processCwds,
    }),
  );
  lines.push("");
}
if (audit.unlisted.length > 0) {
  lines.push("## Linked worktrees of a repository outside this scan");
  for (const item of audit.unlisted)
    lines.push(
      `- ${item.path} (branch ${item.branch ?? "?"}) belongs to ${item.canonicalRepository ?? "unknown"}`,
    );
  lines.push("");
}
lines.push("## Other directories (classified by content, not name)");
for (const item of audit.others) lines.push(`- ${item.kind}: ${item.path}`);
lines.push("", `## Proposed migration into ${managed} (plan only, nothing executed)`);
for (const step of plan)
  lines.push(
    `- ${step.from} -> ${step.to}${step.preconditions.length ? `  [preconditions: ${step.preconditions.join("; ")}]` : ""}`,
    `    ${step.command.map((part) => (/\s/.test(part) ? JSON.stringify(part) : part)).join(" ")}`,
  );
console.log(flag("--json") ? JSON.stringify({ audit, plan }, null, 2) : lines.join("\n"));
