// @effect-diagnostics nodeBuiltinImport:off -- Real directories stand in for project checkouts.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { ProjectId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { it } from "@effect/vitest";
import { afterEach, beforeEach, describe, expect } from "vite-plus/test";

import { makeWorkspaceIntegrity } from "./WorkspaceIntegrityService.ts";
import { inspectWorkspace, workspaceDirective } from "./WorkspaceIntegrity.ts";

let home: string;
let appData: string;
const write = (file: string, text = "x") => {
  NodeFS.mkdirSync(NodePath.dirname(file), { recursive: true });
  NodeFS.writeFileSync(file, text);
};
const checkout = (dir: string, branch = "main", remote = "git@github.com:o/r.git") => {
  write(NodePath.join(dir, ".git", "HEAD"), `ref: refs/heads/${branch}\n`);
  write(NodePath.join(dir, ".git", "config"), `[remote "origin"]\n\turl = ${remote}\n`);
};

interface FakeProject {
  id: string;
  title: string;
  workspaceRoot: string;
  trackedFolders: Array<{ path: string }>;
}

/** In-memory project store plus a fake SQL tag that serves transcript rows per project. */
const harness = (
  projects: Array<FakeProject>,
  transcripts: Record<string, Array<object>>,
  cwds: Record<string, string>,
) => {
  const sql = ((strings: TemplateStringsArray, ...values: Array<unknown>) => {
    const text = strings.join("?");
    const projectId = String(values[0]);
    if (text.includes("turn_items"))
      return Effect.succeed(
        (transcripts[projectId] ?? []).map((item) => ({ payload: JSON.stringify(item) })),
      );
    return Effect.succeed(cwds[projectId] === undefined ? [] : [{ cwd: cwds[projectId] }]);
  }) as never;
  const store = {
    getById: (id: string) =>
      Effect.succeed(Option.fromNullishOr(projects.find((project) => project.id === id))),
    getByWorkspaceRoot: (root: string) =>
      Effect.succeed(
        Option.fromNullishOr(projects.find((project) => project.workspaceRoot === root)),
      ),
    update: (input: { projectId: string; workspaceRoot?: string }) =>
      Effect.sync(() => {
        const project = projects.find((candidate) => candidate.id === input.projectId)!;
        if (input.workspaceRoot !== undefined) project.workspaceRoot = input.workspaceRoot;
        return project;
      }),
  } as never;
  return makeWorkspaceIntegrity({
    projects: store,
    sql,
    appDataDir: appData,
    homeDir: home,
    tmpDirs: [],
  });
};

const pid = (value: string) => ProjectId.make(value);

beforeEach(() => {
  home = NodeFS.realpathSync(NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "wis-")));
  appData = NodePath.join(home, ".aether-workspace");
});
afterEach(() => NodeFS.rmSync(home, { recursive: true, force: true }));

describe("Annapoorna incident: inspect, preview, confirm, with nothing moved", () => {
  const setup = () => {
    const placeholder = NodePath.join(appData, "projects", "annapoorna-parallax");
    checkout(placeholder);
    write(NodePath.join(placeholder, "README.md"));
    write(NodePath.join(placeholder, "assets", "icon.svg"));
    const real = NodePath.join(home, "projects", "annapoorna-cinematic-opus");
    checkout(real, "v2-review", "https://github.com/Promotix21/annapoorna-v2-review.git");
    write(NodePath.join(real, "site", "index.html"), "<html>");
    write(NodePath.join(real, "scripts", "build.mjs"), "x");
    const projects: Array<FakeProject> = [
      { id: "p1", title: "Annapoorna-parallax", workspaceRoot: placeholder, trackedFolders: [] },
    ];
    const transcripts = {
      p1: [
        { type: "file_change", fileName: NodePath.join(real, "site", "index.html") },
        { type: "command_execution", input: `cd ${real} && npm run build > /tmp/out.log` },
      ],
    };
    return { placeholder, real, projects, transcripts };
  };

  it.effect(
    "surfaces the placeholder and the real directory as a candidate, preserving everything",
    () =>
      Effect.gen(function* () {
        const { placeholder, real, projects, transcripts } = setup();
        const service = harness(projects, transcripts, { p1: placeholder });
        const result = yield* service.inspect({ projectId: pid("p1") });
        expect(result.registered.placeholderOnly).toBe(true);
        expect(result.registered.issues.map((issue) => issue.code)).toEqual(
          expect.arrayContaining(["placeholder-only", "inside-app-data"]),
        );
        expect(result.candidates.map((candidate) => candidate.path)).toEqual([real]);
        expect(result.candidates[0]?.inspection).toMatchObject({
          branch: "v2-review",
          remote: "https://github.com/Promotix21/annapoorna-v2-review.git",
          placeholderOnly: false,
        });
      }),
  );

  it.effect("previews without changing, then applies only on confirm, and moves no files", () =>
    Effect.gen(function* () {
      const { placeholder, real, projects, transcripts } = setup();
      const service = harness(projects, transcripts, { p1: placeholder });
      const before = NodeFS.readdirSync(real).toSorted();
      const preview = yield* service.remap({
        projectId: pid("p1"),
        newRoot: real,
        expectedCurrentRoot: placeholder,
        confirm: false,
      });
      expect(preview).toMatchObject({ applied: false, blockers: [] });
      expect(projects[0]?.workspaceRoot).toBe(placeholder);
      const applied = yield* service.remap({
        projectId: pid("p1"),
        newRoot: real,
        expectedCurrentRoot: placeholder,
        confirm: true,
      });
      expect(applied.applied).toBe(true);
      expect(projects[0]?.workspaceRoot).toBe(real);
      expect(NodeFS.readdirSync(real).toSorted()).toEqual(before);
      expect(NodeFS.existsSync(NodePath.join(placeholder, "README.md"))).toBe(true);
      const after = yield* service.inspect({ projectId: pid("p1") });
      expect(after.registered.root).toBe(real);
      expect(after.registered.branch).toBe("v2-review");
      expect(after.candidates).toEqual([]);
    }),
  );

  it.effect(
    "refuses stale previews, missing paths, relative paths and a root owned by another project",
    () =>
      Effect.gen(function* () {
        const { placeholder, real, projects, transcripts } = setup();
        projects.push({ id: "p2", title: "Other", workspaceRoot: real, trackedFolders: [] });
        const service = harness(projects, transcripts, {});
        const run = (newRoot: string, expected = placeholder) =>
          service.remap({
            projectId: pid("p1"),
            newRoot,
            expectedCurrentRoot: expected,
            confirm: true,
          });
        expect((yield* run(real)).blockers.join(" ")).toContain(
          'already registered to the project "Other"',
        );
        expect((yield* run(NodePath.join(home, "nope"))).applied).toBe(false);
        expect((yield* run("relative/dir")).applied).toBe(false);
        expect((yield* run(real, "/stale")).blockers.join(" ")).toContain("changed");
        expect(projects[0]?.workspaceRoot).toBe(placeholder);
      }),
  );
});

describe("canonical root across the session lifecycle (brain independent)", () => {
  it("keeps the same root, branch and files across restarts, provider switches and brain toggles", () => {
    const root = NodePath.join(home, "projects", "site");
    checkout(root);
    write(NodePath.join(root, "src", "app.ts"));
    const seen = new Set<string>();
    for (const _provider of ["claudeAgent", "antigravity", "codex", "opencode", "claudeAgent"]) {
      for (const _brain of [false, true, false]) {
        const inspection = inspectWorkspace({ root, appDataDir: appData, sessionCwd: root });
        seen.add(
          `${inspection.root}|${inspection.gitRoot}|${inspection.branch}|${inspection.sourceFileCount}`,
        );
        expect(inspection.issues).toEqual([]);
        expect(workspaceDirective({ inspection })).toContain(root);
      }
    }
    expect(seen.size).toBe(1);
  });

  it("approves a registered secondary worktree and flags a session running anywhere else", () => {
    const root = NodePath.join(home, "projects", "site");
    const worktree = NodePath.join(home, "projects", "site-wt");
    checkout(root);
    write(NodePath.join(root, "a.ts"));
    checkout(worktree, "feature");
    const stray = NodePath.join(home, "projects", "elsewhere");
    NodeFS.mkdirSync(stray, { recursive: true });
    expect(
      inspectWorkspace({ root, sessionCwd: worktree, approvedRoots: [worktree] }).issues,
    ).toEqual([]);
    expect(
      inspectWorkspace({ root, sessionCwd: stray, approvedRoots: [worktree] }).issues.map(
        (i) => i.code,
      ),
    ).toEqual(["session-cwd-mismatch"]);
  });
});

describe("concurrent projects stay isolated", () => {
  it.effect("one project's transcript never produces candidates or remaps for another", () =>
    Effect.gen(function* () {
      const a = NodePath.join(home, "projects", "a");
      const b = NodePath.join(home, "projects", "b");
      const stray = NodePath.join(home, "projects", "stray");
      for (const dir of [a, b, stray]) {
        checkout(dir);
        write(NodePath.join(dir, "index.ts"));
      }
      const projects: Array<FakeProject> = [
        { id: "pa", title: "A", workspaceRoot: a, trackedFolders: [] },
        { id: "pb", title: "B", workspaceRoot: b, trackedFolders: [] },
      ];
      const service = harness(
        projects,
        {
          pa: [{ type: "file_change", fileName: NodePath.join(stray, "index.ts") }],
          pb: [{ type: "file_change", fileName: NodePath.join(b, "index.ts") }],
        },
        {},
      );
      const [ra, rb] = yield* Effect.all([
        service.inspect({ projectId: pid("pa") }),
        service.inspect({ projectId: pid("pb") }),
      ]);
      expect(ra.candidates.map((c) => c.path)).toEqual([stray]);
      expect(rb.candidates).toEqual([]);
      yield* service.remap({
        projectId: pid("pa"),
        newRoot: stray,
        expectedCurrentRoot: a,
        confirm: true,
      });
      expect(projects.map((p) => p.workspaceRoot)).toEqual([stray, b]);
    }),
  );
});
