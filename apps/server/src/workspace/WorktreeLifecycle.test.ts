// @effect-diagnostics nodeBuiltinImport:off -- Real Git repositories in temp directories verify the Git-derived state.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  auditDirectory,
  auditRepository,
  classifyPlainDirectory,
  inspectCheckout,
  parseWorktreePorcelain,
} from "./WorktreeAudit.ts";
import {
  assessCleanup,
  claimWorktree,
  cleanupReport,
  decideIsolation,
  deriveLifecycle,
  planMigration,
  WorktreeRegistry,
  type WorktreeRecord,
} from "./WorktreeLifecycle.ts";

let base: string;
const git = (cwd: string, ...args: Array<string>) =>
  NodeChildProcess.execFileSync(
    "git",
    [
      "-C",
      cwd,
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
const write = (file: string, text = "x") => {
  NodeFS.mkdirSync(NodePath.dirname(file), { recursive: true });
  NodeFS.writeFileSync(file, text);
};
const commit = (cwd: string, file: string, message: string) => {
  write(NodePath.join(cwd, file), message);
  git(cwd, "add", file);
  git(cwd, "commit", "-m", message);
};
const none = { activeSessionCwds: [], processCwds: [] };

/** A project with a bare remote, an integration branch `release`, and the canonical checkout. */
const makeProject = () => {
  const remote = NodePath.join(base, "remote.git");
  NodeChildProcess.execFileSync("git", ["init", "--bare", "-b", "release", remote], {
    stdio: "ignore",
  });
  const canonical = NodePath.join(base, "projects", "studio");
  NodeFS.mkdirSync(canonical, { recursive: true });
  git(canonical, "init", "-b", "release");
  commit(canonical, "a.txt", "init");
  git(canonical, "remote", "add", "origin", remote);
  git(canonical, "push", "-u", "origin", "release");
  git(canonical, "remote", "set-head", "origin", "release");
  return { remote, canonical };
};
const managed = () => NodePath.join(base, "managed");
const addWorktree = (
  canonical: string,
  name: string,
  branch: string,
  where = NodePath.join(managed(), "studio"),
) => {
  const path = NodePath.join(where, name);
  NodeFS.mkdirSync(where, { recursive: true });
  git(canonical, "worktree", "add", "-b", branch, path, "release");
  return path;
};
const facts = async (path: string) =>
  inspectCheckout(path, { withSize: false, kind: "linked-worktree" });

beforeEach(() => {
  base = NodeFS.realpathSync(NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "wt-")));
});
afterEach(() => NodeFS.rmSync(base, { recursive: true, force: true }));

describe("isolation policy", () => {
  const worktree = (
    over: Partial<Parameters<typeof decideIsolation>[0]["worktrees"][number]> = {},
  ) => ({
    path: "/w/a",
    branch: "feat/a",
    lifecycle: "active" as const,
    activeSessions: 0,
    ownerSessionId: null,
    task: null,
    ...over,
  });
  it("reuses the canonical directory for sequential routine tasks, whatever the provider", async () => {
    for (const session of ["claude-1", "antigravity-2", "codex-3"]) {
      expect(
        decideIsolation({
          canonicalPath: "/p",
          canonicalBusy: false,
          reason: "routine",
          worktrees: [],
          requestingSessionId: session,
        }),
      ).toMatchObject({
        action: "use-canonical",
        path: "/p",
      });
    }
  });
  it("creates an isolated worktree for concurrent work and refuses to share one tree", async () => {
    const decision = decideIsolation({
      canonicalPath: "/p",
      canonicalBusy: true,
      reason: "routine",
      worktrees: [],
      requestingSessionId: "s2",
    });
    expect(decision.action).toBe("create-worktree");
    const tree = [{ path: "/w/a", activeSessionIds: ["s1"] }];
    expect(claimWorktree(tree, "/w/a", "s2")).toEqual({ granted: false, heldBy: ["s1"] });
    expect(claimWorktree(tree, "/w/a", "s1").granted).toBe(true);
  });
  it("reuses a session's own environment and an idle one for the same task before creating another", async () => {
    const owned = worktree({ ownerSessionId: "s1" });
    expect(
      decideIsolation({
        canonicalPath: "/p",
        canonicalBusy: true,
        reason: "experiment",
        worktrees: [owned],
        requestingSessionId: "s1",
      }),
    ).toMatchObject({ action: "reuse-worktree", path: "/w/a" });
    const idle = worktree({ task: "billing" });
    expect(
      decideIsolation({
        canonicalPath: "/p",
        canonicalBusy: false,
        reason: "experiment",
        task: "billing",
        worktrees: [idle],
        requestingSessionId: "s9",
      }),
    ).toMatchObject({ action: "reuse-worktree" });
    expect(
      decideIsolation({
        canonicalPath: "/p",
        canonicalBusy: false,
        reason: "experiment",
        task: "other",
        worktrees: [idle],
        requestingSessionId: "s9",
      }).action,
    ).toBe("create-worktree");
  });
});

describe("audit from Git structure", () => {
  it("parses porcelain output and reports managed-storage worktrees with correct status", async () => {
    const { canonical } = makeProject();
    const wt = addWorktree(canonical, "feat-a", "feat/a");
    commit(wt, "b.txt", "work");
    const audit = await auditRepository(canonical, { withSize: false });
    expect(audit.worktrees.map((entry) => entry.path)).toEqual([wt]);
    expect(audit.worktrees[0]).toMatchObject({
      branch: "feat/a",
      kind: "linked-worktree",
      trackedChanges: 0,
      untracked: 0,
      unpushedCommits: 1,
      integrated: false,
    });
    expect(parseWorktreePorcelain(git(canonical, "worktree", "list", "--porcelain")).length).toBe(
      2,
    );
  });

  it("finds external sibling worktrees, and tells independent clones, projects and documents apart by content", async () => {
    const { canonical, remote } = makeProject();
    const parent = NodePath.dirname(canonical);
    const sibling = addWorktree(canonical, "studio-billing", "feat/billing", parent);
    const clone = NodePath.join(parent, "studio-copy");
    NodeChildProcess.execFileSync("git", ["clone", "-q", remote, clone]);
    write(NodePath.join(parent, "notes", "plan.md"));
    write(NodePath.join(parent, "notes", "audit.pdf"));
    write(NodePath.join(parent, "app", "package.json"), "{}");
    write(NodePath.join(parent, "dumps", "a.zip"));
    const audit = await auditDirectory(parent, { withSize: false });
    const kinds = new Map(
      audit.repositories.map((entry) => [entry.repository.path, entry.repository.kind]),
    );
    expect(kinds.get(canonical)).toBe("canonical-repository");
    expect(kinds.get(clone)).toBe("independent-clone");
    const canonicalAudit = audit.repositories.find((entry) => entry.repository.path === canonical)!;
    expect(canonicalAudit.worktrees.map((entry) => entry.path)).toEqual([sibling]);
    expect(
      audit.repositories.flatMap((entry) => entry.worktrees).some((entry) => entry.path === clone),
    ).toBe(false);
    const other = new Map(audit.others.map((entry) => [NodePath.basename(entry.path), entry.kind]));
    expect(other.get("notes")).toBe("documents");
    expect(other.get("app")).toBe("standalone-project");
    expect(other.get("dumps")).toBe("release-archive");
    expect(classifyPlainDirectory(NodePath.join(parent, "notes"))).toBe("documents");
  });

  it("does not trust names: a folder called studio-x with no Git link is just a directory", async () => {
    const { canonical } = makeProject();
    const parent = NodePath.dirname(canonical);
    write(NodePath.join(parent, "studio-fake", "readme.bin"));
    const audit = await auditDirectory(parent, { withSize: false });
    expect(audit.repositories.flatMap((entry) => entry.worktrees)).toEqual([]);
    expect(audit.others.find((entry) => entry.path.endsWith("studio-fake"))?.kind).toBe(
      "directory",
    );
  });
});

describe("cleanup safety", () => {
  it("blocks uncommitted tracked changes, untracked files and ignored files", async () => {
    const { canonical } = makeProject();
    const dirty = addWorktree(canonical, "dirty", "feat/dirty");
    write(NodePath.join(dirty, "a.txt"), "changed");
    expect(assessCleanup(await facts(dirty), none).blockers.join(" ")).toContain(
      "uncommitted tracked",
    );
    const loose = addWorktree(canonical, "loose", "feat/loose");
    write(NodePath.join(loose, "scratch.md"));
    expect(assessCleanup(await facts(loose), none).blockers.join(" ")).toContain("untracked");
    const ignored = addWorktree(canonical, "ign", "feat/ign");
    write(NodePath.join(ignored, ".git-ignore-marker"));
    write(NodePath.join(canonical, ".gitignore"), "evidence/\n");
    git(canonical, "add", ".gitignore");
    git(canonical, "commit", "-m", "ignore");
    git(ignored, "merge", "-q", "release");
    write(NodePath.join(ignored, "evidence", "proof.png"));
    expect(assessCleanup(await facts(ignored), none).blockers.join(" ")).toContain("ignored file");
  });

  it("blocks unpushed commits; a pushed but unmerged branch stays identifiable as live work", async () => {
    const { canonical } = makeProject();
    const local = addWorktree(canonical, "local", "feat/local");
    commit(local, "l.txt", "local only");
    const localAssessment = assessCleanup(await facts(local), none);
    expect(localAssessment.eligible).toBe(false);
    expect(localAssessment.blockers.join(" ")).toContain("not on any remote");
    git(local, "push", "-u", "origin", "feat/local");
    const pushed = await facts(local);
    expect(pushed).toMatchObject({ pushed: true, unpushedCommits: 0, integrated: false });
    const assessment = assessCleanup(pushed, none);
    expect(assessment.eligible).toBe(false);
    expect(assessment.blockers.join(" ")).toContain("Pushed but not merged into origin/release");
    expect(deriveLifecycle(pushed, null, 0)).toBe("ready-for-integration");
  });

  it("makes an integrated, clean worktree eligible, and reports savings without removing anything", async () => {
    const { canonical } = makeProject();
    const done = addWorktree(canonical, "done", "feat/done");
    commit(done, "d.txt", "done");
    git(done, "push", "-u", "origin", "feat/done");
    git(canonical, "merge", "-q", "--no-ff", "feat/done", "-m", "merge");
    git(canonical, "push", "origin", "release");
    git(done, "fetch", "origin");
    const state = { ...(await facts(done)), sizeBytes: 4096 };
    expect(state.integrated).toBe(true);
    expect(deriveLifecycle(state, null, 0)).toBe("integrated");
    const report = cleanupReport([state], none);
    expect(report.eligible.map((entry) => entry.path)).toEqual([done]);
    expect(report.reclaimableBytes).toBe(4096);
    expect(NodeFS.existsSync(done)).toBe(true);
  });

  it("blocks removal while a session or preview server uses the tree, and treats unknown merge status as blocked", async () => {
    const { canonical } = makeProject();
    const done = addWorktree(canonical, "busy", "feat/busy");
    git(done, "push", "-u", "origin", "feat/busy");
    git(canonical, "merge", "-q", "--ff-only", "feat/busy");
    git(canonical, "push", "origin", "release");
    git(done, "fetch", "origin");
    const state = await facts(done);
    expect(assessCleanup(state, none).eligible).toBe(true);
    expect(
      assessCleanup(state, {
        ...none,
        activeSessionCwds: [NodePath.join(done, "src")],
      }).blockers.join(" "),
    ).toContain("active agent session");
    expect(assessCleanup(state, { ...none, processCwds: [done] }).blockers.join(" ")).toContain(
      "preview or development server",
    );
    expect(
      assessCleanup({ ...state, integrationRef: null, integrated: null }, none).blockers.join(" "),
    ).toContain("merge status is unknown");
    expect(assessCleanup({ ...state, kind: "canonical-repository" }, none).eligible).toBe(false);
  });
});

describe("registry and migration", () => {
  const record = (path: string): WorktreeRecord => ({
    id: "wt-1",
    projectId: "proj",
    path,
    branch: "feat/a",
    baseCommit: "abc",
    createdAt: "2026-12-11T00:00:00Z",
    lastActivityAt: "2026-12-11T00:00:00Z",
    ownerSessionId: "s1",
    task: "billing",
    declared: null,
  });
  it("survives a restart and keeps session-to-environment ownership after the session ends", async () => {
    const file = NodePath.join(base, "registry", "worktrees.json");
    new WorktreeRegistry(file).register(record("/w/a"));
    const restarted = new WorktreeRegistry(file);
    expect(restarted.list("proj")).toHaveLength(1);
    restarted.update("/w/a", { declared: "abandoned" });
    expect(new WorktreeRegistry(file).list("proj")[0]).toMatchObject({
      ownerSessionId: "s1",
      declared: "abandoned",
      task: "billing",
    });
    expect(new WorktreeRegistry(file).register(record("/w/a")).declared).toBe("abandoned");
  });

  it("plans a Git-supported move into managed storage and the move keeps the repository intact", async () => {
    const { canonical } = makeProject();
    const parent = NodePath.dirname(canonical);
    const sibling = addWorktree(canonical, "studio-e2", "feat/e2", parent);
    commit(sibling, "e.txt", "e2 work");
    const audit = await auditRepository(canonical, { withSize: false });
    const steps = planMigration({
      canonicalRepository: canonical,
      projectSlug: "studio",
      managedDirectory: managed(),
      worktrees: audit.worktrees,
      activeSessionCwds: [sibling],
      processCwds: [],
    });
    expect(steps).toHaveLength(1);
    expect(steps[0]?.to).toBe(NodePath.join(managed(), "studio", "studio-e2"));
    expect(steps[0]?.preconditions.join(" ")).toContain("Stop the agent session");
    expect(NodeFS.existsSync(sibling)).toBe(true);
    const [command, ...args] = steps[0]!.command;
    NodeFS.mkdirSync(NodePath.dirname(steps[0]!.to), { recursive: true });
    NodeChildProcess.execFileSync(command!, args);
    const moved = (await auditRepository(canonical, { withSize: false })).worktrees;
    expect(moved.map((entry) => entry.path)).toEqual([steps[0]!.to]);
    expect(moved[0]).toMatchObject({ branch: "feat/e2", trackedChanges: 0, unpushedCommits: 1 });
    expect(git(steps[0]!.to, "fsck", "--no-progress")).toBeDefined();
    expect(NodeFS.existsSync(sibling)).toBe(false);
    expect(
      planMigration({
        canonicalRepository: canonical,
        projectSlug: "studio",
        managedDirectory: managed(),
        worktrees: moved,
        activeSessionCwds: [],
        processCwds: [],
      }),
    ).toEqual([]);
  });
});
