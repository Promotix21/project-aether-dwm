// @effect-diagnostics nodeBuiltinImport:off -- Builds real temp checkouts to verify disk inspection.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  classifyPath,
  externalTreeNotice,
  findExternalSourceTrees,
  inspectWorkspace,
  workspaceDirective,
} from "./WorkspaceIntegrity.ts";

let home: string;
const write = (file: string, text = "x") => {
  NodeFS.mkdirSync(NodePath.dirname(file), { recursive: true });
  NodeFS.writeFileSync(file, text);
};
const gitInit = (dir: string, remote?: string, branch = "main") => {
  NodeFS.mkdirSync(NodePath.join(dir, ".git"), { recursive: true });
  write(NodePath.join(dir, ".git", "HEAD"), `ref: refs/heads/${branch}\n`);
  if (remote !== undefined)
    write(NodePath.join(dir, ".git", "config"), `[remote "origin"]\n\turl = ${remote}\n`);
};

beforeEach(() => {
  home = NodeFS.realpathSync(NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "wi-home-")));
});
afterEach(() => NodeFS.rmSync(home, { recursive: true, force: true }));

describe("inspectWorkspace", () => {
  it("flags the incident shape: a placeholder root inside app data", () => {
    const appData = NodePath.join(home, ".aether-workspace");
    const root = NodePath.join(appData, "projects", "annapoorna-parallax");
    gitInit(root);
    write(NodePath.join(root, "README.md"));
    write(NodePath.join(root, "assets", "icon.svg"));
    const result = inspectWorkspace({ root, appDataDir: appData });
    expect(result.placeholderOnly).toBe(true);
    expect(result.insideAppData).toBe(true);
    expect(result.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(["placeholder-only", "inside-app-data"]),
    );
  });

  it("reports a healthy checkout with branch, remote (credentials stripped) and sources", () => {
    const root = NodePath.join(home, "projects", "site");
    gitInit(root, "https://user:token@github.com/o/site.git", "v2-review");
    write(NodePath.join(root, "src", "index.ts"));
    const result = inspectWorkspace({ root });
    expect(result.issues).toEqual([]);
    expect(result.branch).toBe("v2-review");
    expect(result.remote).toBe("https://github.com/o/site.git");
    expect(result.sourceFileCount).toBe(1);
  });

  it("reports a missing root, a nested git root and a session cwd mismatch", () => {
    expect(inspectWorkspace({ root: NodePath.join(home, "nope") }).issues[0]?.code).toBe("missing");
    const repo = NodePath.join(home, "repo");
    gitInit(repo);
    const nested = NodePath.join(repo, "packages", "a");
    write(NodePath.join(nested, "a.ts"));
    expect(inspectWorkspace({ root: nested }).issues.map((i) => i.code)).toContain(
      "git-root-mismatch",
    );
    write(NodePath.join(repo, "a.ts"));
    const other = NodePath.join(home, "other");
    NodeFS.mkdirSync(other);
    expect(inspectWorkspace({ root: repo, sessionCwd: other }).issues.map((i) => i.code)).toContain(
      "session-cwd-mismatch",
    );
    expect(
      inspectWorkspace({ root: repo, sessionCwd: other, approvedRoots: [other] }).issues,
    ).toEqual([]);
  });
});

describe("classifyPath", () => {
  const ctx = () => ({
    root: NodePath.join(home, "projects", "site"),
    approvedRoots: [NodePath.join(home, "projects", "site-wt")],
    appDataDir: NodePath.join(home, ".aether-workspace"),
    homeDir: home,
    tmpDirs: ["/tmp/aether-wi-scratch"],
  });
  it("separates the project, approved worktrees, expected external use and competing locations", () => {
    expect(classifyPath(NodePath.join(home, "projects", "site", "a.ts"), ctx())).toBe("inside");
    expect(classifyPath(NodePath.join(home, "projects", "site-wt", "a.ts"), ctx())).toBe(
      "approved",
    );
    expect(classifyPath(NodePath.join(home, "Downloads", "ref.png"), ctx())).toBe(
      "allowed-external",
    );
    expect(classifyPath("/tmp/aether-wi-scratch/y.js", ctx())).toBe("allowed-external");
    expect(classifyPath(NodePath.join(home, ".claude", "projects", "s.jsonl"), ctx())).toBe(
      "allowed-external",
    );
    expect(classifyPath(NodePath.join(home, ".aether-workspace", "userdata", "x"), ctx())).toBe(
      "allowed-external",
    );
    expect(
      classifyPath(NodePath.join(home, ".aether-workspace", "projects", "other", "a"), ctx()),
    ).toBe("external");
    expect(
      classifyPath(NodePath.join(home, "projects", "annapoorna-cinematic-opus", "a.html"), ctx()),
    ).toBe("external");
  });
});

describe("findExternalSourceTrees", () => {
  const ctx = () => ({
    root: NodePath.join(home, ".aether-workspace", "projects", "annapoorna-parallax"),
    appDataDir: NodePath.join(home, ".aether-workspace"),
    homeDir: home,
    tmpDirs: ["/tmp/aether-wi-scratch"],
  });
  it("detects file writes and write commands that build a competing tree, once per tree", () => {
    const tree = NodePath.join(home, "projects", "annapoorna-cinematic-opus");
    gitInit(tree, undefined, "v2-review");
    const findings = findExternalSourceTrees(
      [
        { type: "file_change", fileName: NodePath.join(tree, "site", "index.html") },
        { type: "command_execution", input: `mkdir -p ${tree}/work && cd ${tree}` },
        { type: "command_execution", input: "ls -la ~/projects" },
        { type: "file_change", fileName: "/tmp/aether-wi-scratch/shot.png" },
        { type: "file_change", fileName: NodePath.join(ctx().root, "ok.ts") },
      ],
      ctx(),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ treeRoot: tree, isCheckout: true, branch: "v2-review" });
    expect(findings[0]?.via).toEqual(expect.arrayContaining(["file_change", "command"]));
    expect(externalTreeNotice(findings, ctx().root)).toContain(
      "Nothing was moved, deleted or merged",
    );
  });

  it("does not flag reads, Downloads, temp, approved worktrees or in-project writes", () => {
    const approved = NodePath.join(home, "projects", "wt");
    const findings = findExternalSourceTrees(
      [
        { type: "command_execution", input: `cat ${home}/projects/other/README.md` },
        { type: "command_execution", input: `cp ${home}/Downloads/a.png ${ctx().root}/assets/` },
        {
          type: "command_execution",
          input: "mkdir -p /tmp/aether-wi-scratch/x && git init /tmp/aether-wi-scratch/x",
        },
        { type: "file_change", fileName: NodePath.join(approved, "a.ts") },
      ],
      { ...ctx(), approvedRoots: [approved] },
    );
    expect(findings).toEqual([]);
  });
});

describe("workspaceDirective", () => {
  it("names the canonical root and works with no brain", () => {
    const root = NodePath.join(home, "p");
    NodeFS.mkdirSync(root);
    const text = workspaceDirective({ inspection: inspectWorkspace({ root }) });
    expect(text).toContain(root);
    expect(text).toContain("build here");
  });
});

describe("aliased spellings of one directory", () => {
  it("does not report a mismatch when the session uses another spelling of the same directory", () => {
    const real = NodePath.join(home, "data", "projects", "site");
    gitInit(real);
    write(NodePath.join(real, "index.html"));
    const alias = NodePath.join(home, "projects-alias");
    NodeFS.symlinkSync(NodePath.join(home, "data", "projects"), alias);
    const root = NodePath.join(alias, "site");
    const result = inspectWorkspace({ root, sessionCwd: real });
    expect(result.issues.map((issue) => issue.code)).not.toContain("session-cwd-mismatch");
    const context = { root, approvedRoots: [], homeDir: home, tmpDirs: [] };
    expect(classifyPath(NodePath.join(real, "src", "a.ts"), context)).toBe("inside");
  });

  it("still flags a genuinely different directory", () => {
    const root = NodePath.join(home, "a");
    const other = NodePath.join(home, "b");
    gitInit(root);
    write(NodePath.join(root, "index.html"));
    NodeFS.mkdirSync(other);
    const result = inspectWorkspace({ root, sessionCwd: other });
    expect(result.issues.map((issue) => issue.code)).toContain("session-cwd-mismatch");
    expect(classifyPath(NodePath.join(other, "x.ts"), { root, homeDir: home, tmpDirs: [] })).toBe(
      "external",
    );
  });
});
