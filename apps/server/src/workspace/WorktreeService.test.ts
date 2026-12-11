// @effect-diagnostics nodeBuiltinImport:off -- Real Git repositories stand in for project checkouts.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { ProjectId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { it } from "@effect/vitest";
import { afterEach, beforeEach, describe, expect } from "vite-plus/test";

import { makeWorktreeInspection } from "./WorktreeService.ts";

let base: string;
const git = (cwd: string, ...args: Array<string>) =>
  NodeChildProcess.execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.com", "-C", cwd, ...args],
    { encoding: "utf8" },
  );

const makeRepo = (name: string, withRemote: boolean) => {
  const repo = NodePath.join(base, name);
  NodeFS.mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q", "-b", "release");
  NodeFS.writeFileSync(NodePath.join(repo, "a.txt"), "a");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "init");
  if (withRemote) {
    const remote = NodePath.join(base, `${name}-remote.git`);
    NodeChildProcess.execFileSync("git", ["init", "--bare", "-q", "-b", "release", remote]);
    git(repo, "remote", "add", "origin", remote);
    git(repo, "push", "-q", "origin", "release");
  }
  return repo;
};

/** The same `run` contract as the server's VCS process layer, backed by the real git binary. */
const vcs = {
  run: (input: { readonly args: ReadonlyArray<string>; readonly cwd: string }) =>
    Effect.sync(() => {
      const result = NodeChildProcess.spawnSync("git", ["-C", input.cwd, ...input.args], {
        encoding: "utf8",
      });
      return {
        exitCode: result.status ?? 1,
        stdout: result.stdout,
        stderr: result.stderr,
        stdoutTruncated: false,
        stderrTruncated: false,
      };
    }),
} as never;

const harness = (root: string, managed: ReadonlyArray<string>, sessionCwds: Array<string>) =>
  makeWorktreeInspection({
    projects: {
      getById: () => Effect.succeed(Option.some({ workspaceRoot: root })),
    } as never,
    sql: (() => Effect.succeed(sessionCwds.map((cwd) => ({ cwd })))) as never,
    vcs,
    managedDirectories: () => Effect.succeed(managed),
  });

const pid = ProjectId.make("p1");

beforeEach(() => {
  base = NodeFS.realpathSync(NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "wts-")));
});
afterEach(() => NodeFS.rmSync(base, { recursive: true, force: true }));

describe("worktree inspection service", () => {
  it.effect(
    "lists primary and linked worktrees, tells managed from outside storage, and explains blockers",
    () =>
      Effect.gen(function* () {
        const repo = makeRepo("proj", true);
        const managedDir = NodePath.join(base, "managed");
        const inside = NodePath.join(managedDir, "proj", "feat-a");
        const outside = NodePath.join(base, "studio-sibling");
        NodeFS.mkdirSync(NodePath.dirname(inside), { recursive: true });
        git(repo, "worktree", "add", "-q", "-b", "feat/a", inside, "release");
        git(repo, "worktree", "add", "-q", "-b", "feat/b", outside, "release");
        NodeFS.writeFileSync(NodePath.join(outside, "wip.txt"), "unsaved");

        const service = yield* harness(repo, [managedDir], []);
        const result = yield* service.inspect({ projectId: pid });

        expect(result.repository).toBe(repo);
        expect(result.hasRemote).toBe(true);
        expect(result.worktrees.map((entry) => entry.branch)).toEqual([
          "release",
          "feat/a",
          "feat/b",
        ]);
        expect(result.worktrees[0]?.isPrimary).toBe(true);
        const a = result.worktrees.find((entry) => entry.branch === "feat/a")!;
        const b = result.worktrees.find((entry) => entry.branch === "feat/b")!;
        expect(a.managed).toBe(true);
        expect(b.managed).toBe(false);
        expect(result.summary.outsideManagedStorage).toBe(1);
        expect(b.untracked).toBe(1);
        expect(b.cleanup.eligible).toBe(false);
        expect(b.cleanup.blockers.join(" ")).toContain("untracked");
        // No integration branch is declared and origin/HEAD is not set, so merge status is unknown.
        expect(a.integrated).toBeNull();
        expect(a.cleanup.blockers.join(" ")).toContain("merge status is unknown");
        expect(result.worktrees[0]?.cleanup.eligible).toBe(false);
        // The inspection removes nothing.
        expect(NodeFS.existsSync(inside)).toBe(true);
        expect(NodeFS.existsSync(outside)).toBe(true);
      }),
  );

  it.effect("flags a repository with no remote, where every commit exists only locally", () =>
    Effect.gen(function* () {
      const repo = makeRepo("solo", false);
      const wt = NodePath.join(base, "solo-wt");
      git(repo, "worktree", "add", "-q", "-b", "feat/x", wt, "release");
      const service = yield* harness(repo, [NodePath.join(base, "managed")], []);
      const result = yield* service.inspect({ projectId: pid });
      expect(result.hasRemote).toBe(false);
      const entry = result.worktrees.find((candidate) => candidate.branch === "feat/x")!;
      expect(entry.unpushedCommits).toBe(1);
      expect(entry.cleanup.blockers.join(" ")).toContain("not on any remote");
    }),
  );

  it.effect("counts live sessions per worktree and warns when several share one checkout", () =>
    Effect.gen(function* () {
      const repo = makeRepo("busy", true);
      const wt = NodePath.join(base, "busy-wt");
      git(repo, "worktree", "add", "-q", "-b", "feat/y", wt, "release");
      const service = yield* harness(repo, [], [repo, repo, wt]);
      const result = yield* service.inspect({ projectId: pid });
      const primary = result.worktrees[0]!;
      const linked = result.worktrees[1]!;
      expect(primary.activeSessions).toBe(2);
      expect(linked.activeSessions).toBe(1);
      expect(linked.lifecycle).toBe("active");
      expect(linked.cleanup.blockers.join(" ")).toContain("active agent session");
      expect(result.sharedCheckoutWarning).toContain("2 live sessions");
    }),
  );

  it.effect("answers a project that is not a Git repository without failing", () =>
    Effect.gen(function* () {
      const plain = NodePath.join(base, "plain");
      NodeFS.mkdirSync(plain);
      const service = yield* harness(plain, [], []);
      const result = yield* service.inspect({ projectId: pid });
      expect(result.repository).toBeNull();
      expect(result.worktrees).toEqual([]);
    }),
  );
});
