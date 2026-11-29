// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Builds disposable fixture repositories.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import type { ProjectId } from "@t3tools/contracts";
import { afterEach, describe, expect, it } from "vite-plus/test";

import {
  CONTINUITY_GUIDANCE,
  listMemories,
  memoryAction,
  renderContinuityContext,
  retrieveContinuity,
  retrieveMemories,
  upsertMemory,
} from "./brain.ts";
import { ftsQuery, openAetherDb } from "./store.ts";
import { readCheckoutBranch, workspaceContinuityNote } from "./workspaceContinuity.ts";

const P1 = "project-one" as ProjectId;
const P2 = "project-two" as ProjectId;

const dirs: Array<string> = [];
const tempDir = (name: string) => {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), `aether-${name}-`));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) NodeFS.rmSync(dir, { recursive: true, force: true });
});

const openDb = () => openAetherDb(NodePath.join(tempDir("state"), "aether.sqlite"));

const agent = (
  db: ReturnType<typeof openDb>,
  projectId: ProjectId,
  category: Parameters<typeof upsertMemory>[1]["category"],
  title: string,
  content: string,
  supersedes?: string,
) =>
  upsertMemory(db, {
    projectId,
    category,
    title,
    content,
    originator: "agent",
    ...(supersedes ? { supersedes } : {}),
  });

// Mirrors the WebXCommerce shape: a stale "not deployed" checkpoint, the deployment record that
// replaced it, ranked-noise checkpoints and the newest design checkpoint.
const seedWebXCommerce = (db: ReturnType<typeof openDb>, projectId = P1) => {
  const stale = agent(
    db,
    projectId,
    "session",
    "WA UI Release 1 checkpoint: approved, NOT yet deployed (network blocked)",
    "Approved for release. Deployment is blocked by the network; nothing is deployed.",
  );
  const deployment = agent(
    db,
    projectId,
    "deployment",
    "WA UI Release 1 DEPLOYED to production (1409bb0); continuation checkpoint",
    `Deployed ${"x".repeat(200)} via git archive staging, backup, dry-run inspected, rsync -rtOc without --delete, sha256 match on every path. Rollback: restore from the backup directory. ${"detail ".repeat(260)}`,
    stale.id,
  );
  agent(
    db,
    projectId,
    "session",
    "WhatsApp Visual Craft prototypes ready for owner review",
    "Release 1.1 prototypes ready; owner reviews cms preview locally and in the browser.",
  );
  agent(
    db,
    projectId,
    "session",
    "WebXCommerce CMS Creative Signature foundation",
    "Creative Signature approved for the CMS; local preview of the cms in a nested checkout.",
  );
  const checkpoint = agent(
    db,
    projectId,
    "session",
    "CMS Creative Signature local implementation and review evidence",
    "Local branch feat/cms-creative-signature. Local preview of the cms is a fixture server. No deployment or production changes.",
  );
  return { stale, deployment, checkpoint };
};

const DEPLOY_TASK = "i cant open local cms you need to deploy in order for me to preview";

describe("provider-switch continuity", () => {
  it("replays the WebXCommerce handoff: deployment record and newest design checkpoint arrive", () => {
    const db = openDb();
    const { deployment, checkpoint } = seedWebXCommerce(db);

    // Before: ranked retrieval alone, as shipped, drops the deployment record to the budget.
    const ranked = retrieveMemories(db, P1, DEPLOY_TASK).map((entry) => entry.memory.id);
    expect(ranked).toContain(deployment.id);

    const continuity = retrieveContinuity(db, P1, DEPLOY_TASK);
    const ids = continuity.map((entry) => entry.memory.id);
    expect(ids).toContain(checkpoint.id);
    expect(ids).toContain(deployment.id);
    const text = renderContinuityContext(continuity, 4_200);
    expect(text).toContain(deployment.id);
    expect(text).toContain(checkpoint.id);
    expect(text).toContain("rsync -rtOc");
    expect(text.length).toBeLessThanOrEqual(4_200);
  });

  it("never lets a superseded 'not deployed' record compete with its replacement", () => {
    const db = openDb();
    const { stale, deployment } = seedWebXCommerce(db);
    const continuity = retrieveContinuity(db, P1, DEPLOY_TASK).map((entry) => entry.memory.id);
    expect(continuity).not.toContain(stale.id);
    expect(
      retrieveMemories(db, P1, "deployed network blocked").map((e) => e.memory.id),
    ).not.toContain(stale.id);
    const history = listMemories(db, { projectId: P1, id: stale.id, includeSuperseded: true });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ status: "superseded", supersededBy: deployment.id });
  });

  it("validates supersession by ID inside the project", () => {
    const db = openDb();
    const other = agent(db, P2, "session", "Other project", "belongs to project two");
    expect(() => agent(db, P1, "session", "Replacement", "text", other.id)).toThrow(
      /does not exist in this project/,
    );
    expect(listMemories(db, { projectId: P2, id: other.id })[0]?.status).toBe("current");
    expect(listMemories(db, { projectId: P1 })).toHaveLength(0);
    expect(() => agent(db, P1, "session", "Replacement", "text", "mem_missing")).toThrow();
  });

  it("supersedes an existing record by ID, validated within the project, keeping history", () => {
    const db = openDb();
    const stale = agent(db, P1, "session", "Not yet deployed", "blocked");
    const fresh = agent(db, P1, "deployment", "Deployed", "done");
    const foreign = agent(db, P2, "deployment", "Foreign", "other project");
    expect(() =>
      memoryAction(db, {
        projectId: P1,
        id: stale.id,
        action: "supersede",
        supersededBy: foreign.id,
      }),
    ).toThrow(/not a current record/);
    expect(() =>
      memoryAction(db, {
        projectId: P1,
        id: stale.id,
        action: "supersede",
        supersededBy: stale.id,
      }),
    ).toThrow();
    expect(() => memoryAction(db, { projectId: P1, id: stale.id, action: "supersede" })).toThrow();
    expect(() =>
      memoryAction(db, {
        projectId: P2,
        id: stale.id,
        action: "supersede",
        supersededBy: foreign.id,
      }),
    ).toThrow(/does not exist in this project/);
    memoryAction(db, { projectId: P1, id: stale.id, action: "supersede", supersededBy: fresh.id });
    expect(retrieveContinuity(db, P1, "continue").map((e) => e.memory.id)).not.toContain(stale.id);
    expect(
      listMemories(db, { projectId: P1, id: stale.id, includeSuperseded: true })[0],
    ).toMatchObject({
      status: "superseded",
      supersededBy: fresh.id,
    });
  });

  it("recovers an operational record only for tasks about that operation", () => {
    const db = openDb();
    const { deployment, checkpoint } = seedWebXCommerce(db);
    const design = retrieveContinuity(db, P1, "adjust the spacing of the login cms panel");
    expect(design.map((entry) => entry.memory.id)).not.toContain(deployment.id);
    expect(design.map((entry) => entry.reason)).toEqual(["checkpoint"]);
    expect(design[0]?.memory.id).toBe(checkpoint.id);

    agent(db, P1, "test-evidence", "Acceptance evidence", "85 route visits returned 200");
    const verify = retrieveContinuity(db, P1, "verify the regression results");
    expect(verify.map((entry) => entry.reason)).toContain("test-evidence");
    expect(verify.map((entry) => entry.reason)).not.toContain("deployment");
  });

  it("picks the latest checkpoint that overlaps the task, else the newest", () => {
    const db = openDb();
    const old = agent(db, P1, "session", "Invoice export checkpoint", "invoice csv export pending");
    const newest = agent(db, P1, "session", "Navigation checkpoint", "sidebar navigation work");
    expect(retrieveContinuity(db, P1, "continue the invoice csv export")[0]?.memory.id).toBe(
      old.id,
    );
    expect(retrieveContinuity(db, P1, "continue")[0]?.memory.id).toBe(newest.id);
  });

  it("isolates projects and tolerates missing checkpoints", () => {
    const db = openDb();
    seedWebXCommerce(db, P2);
    expect(retrieveContinuity(db, P1, DEPLOY_TASK)).toEqual([]);
    agent(db, P1, "deployment", "Only deployment", "ssh host backup rsync");
    const onlyDeployment = retrieveContinuity(db, P1, DEPLOY_TASK);
    expect(onlyDeployment.map((entry) => entry.reason)).toEqual(["deployment"]);
    expect(retrieveContinuity(db, P1, "tweak colors")).toEqual([]);
  });

  it("keeps rejected records out and labels verified versus unverified records", () => {
    const db = openDb();
    const trusted = upsertMemory(db, {
      projectId: P1,
      category: "deployment",
      title: "Verified procedure",
      content: "use the documented backup first",
      originator: "user",
    });
    const rejected = agent(db, P1, "deployment", "Bogus procedure", "skip the backup");
    upsertMemory(db, {
      projectId: P1,
      category: "deployment",
      id: rejected.id,
      title: "Bogus procedure",
      content: "skip the backup",
      verification: "rejected",
      originator: "user",
    });
    const entries = retrieveContinuity(db, P1, "deploy it");
    expect(entries.map((entry) => entry.memory.id)).toEqual([trusted.id]);
    const text = renderContinuityContext(entries, 4_200);
    expect(text).toContain("verified");
    agent(db, P1, "deployment", "Agent note", "agent-written note");
    const mixed = renderContinuityContext(retrieveContinuity(db, P1, "deploy it"), 4_200);
    expect(mixed).toContain("unverified agent record");
  });

  it("holds the continuity budget while keeping every entry and a way to the full text", () => {
    const db = openDb();
    for (let index = 0; index < 2; index++)
      agent(db, P1, "deployment", `Procedure ${index}`, "long ".repeat(3_000));
    agent(db, P1, "session", "Checkpoint", "long ".repeat(3_000));
    const entries = retrieveContinuity(db, P1, "deploy it");
    expect(entries).toHaveLength(3);
    const text = renderContinuityContext(entries, 4_200);
    expect(text.length).toBeLessThanOrEqual(4_200);
    for (const entry of entries) {
      expect(text).toContain(entry.memory.id);
      expect(text).toContain(`aether_brain_search id="${entry.memory.id}"`);
    }
    expect(renderContinuityContext(entries, 300)).toBe("");
  });

  it("states that history never authorizes a new release and points at the Brain tools", () => {
    expect(CONTINUITY_GUIDANCE).toContain("never authorize a new production release");
    expect(CONTINUITY_GUIDANCE).toContain("aether_brain_search");
    expect(CONTINUITY_GUIDANCE).toContain("before asking the user to repeat");
    expect(CONTINUITY_GUIDANCE).toContain("unverified");
    const db = openDb();
    agent(
      db,
      P1,
      "deployment",
      "Approved earlier",
      "Owner approved deploying release 1 to production.",
    );
    const text = `${CONTINUITY_GUIDANCE}\n${renderContinuityContext(retrieveContinuity(db, P1, "deploy"), 4_200)}`;
    expect(text.indexOf("never authorize")).toBeLessThan(text.indexOf("Owner approved"));
  });

  it("drops stopwords and short prefix wildcards from the keyword query", () => {
    expect(ftsQuery("i cant open local cms you need to deploy in order for me to preview")).toBe(
      '"open"* OR "local"* OR "cms" OR "need"* OR "deploy"* OR "order"* OR "preview"*',
    );
    expect(ftsQuery("to in for me")).toBeNull();
  });
});

describe("workspace continuity", () => {
  const git = (cwd: string, ...args: Array<string>) =>
    NodeChildProcess.execFileSync("git", args, { cwd, stdio: "pipe" });
  const initRepo = (dir: string, branch: string) => {
    NodeFS.mkdirSync(dir, { recursive: true });
    git(dir, "init", "-q", "-b", branch);
    git(
      dir,
      "-c",
      "user.email=t@example.invalid",
      "-c",
      "user.name=T",
      "commit",
      "--allow-empty",
      "-qm",
      "init",
    );
  };

  it("flags a checkpoint-named checkout that differs from the session directory", () => {
    const root = tempDir("ws");
    initRepo(root, "main");
    const nested = NodePath.join(root, "cms-creative-signature");
    initRepo(nested, "feat/cms-creative-signature");
    const note = workspaceContinuityNote({
      cwd: root,
      threadBranch: null,
      worktreePath: null,
      texts: [`Work lives in ${nested} on a local branch.`, `Nonexistent ${root}/does/not/exist.`],
    });
    expect(note).toContain(`runs in ${root} (checked-out branch: main)`);
    expect(note).toContain(`${nested} (on branch feat/cms-creative-signature)`);
    expect(note).toContain("do not silently continue in the wrong checkout");
    expect(note).not.toContain("does/not/exist");
  });

  it("stays quiet about checkouts when the record names none, and reads linked worktrees", () => {
    const root = tempDir("ws");
    initRepo(root, "main");
    const note = workspaceContinuityNote({ cwd: root, texts: ["no paths here"] });
    expect(note).not.toContain("another checkout");
    const linked = tempDir("linked");
    NodeFS.rmSync(linked, { recursive: true });
    git(root, "worktree", "add", "-q", "-b", "feat/linked", linked);
    expect(readCheckoutBranch(linked)).toBe("feat/linked");
    expect(readCheckoutBranch(tempDir("plain"))).toBeNull();
  });
});
