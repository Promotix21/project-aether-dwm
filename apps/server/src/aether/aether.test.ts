// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Builds disposable fixture repositories.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";

import type { ProjectId } from "@t3tools/contracts";
import { afterEach, describe, expect, it } from "vite-plus/test";

import {
  applyOnboarding,
  listMemories,
  memoryAction,
  retrieveMemories,
  upsertMemory,
} from "./brain.ts";
import { queryGraph, rebuildGraph } from "./graph.ts";
import { instanceHistoryHomes } from "./AetherService.ts";
import { historyLocationsFor, indexHistory, readHistorySession, searchHistory } from "./history.ts";
import { redact } from "./redact.ts";
import { analyzeRepository } from "./repoAnalysis.ts";
import { listFindings, runScans, securityOverview, updateFinding } from "./security.ts";
import {
  activateSkills,
  loadSkillCatalog,
  parseFrontmatter,
  skillRoots,
  updateSkillState,
} from "./skills.ts";
import { openAetherDb } from "./store.ts";

const P1 = "project-one" as ProjectId;
const P2 = "project-two" as ProjectId;
// Assembled at runtime so this file never contains a literal credential.
const FAKE_AWS_KEY = ["AKIA", "Z7QW3RTY5UIOPASD"].join("");

const dirs: Array<string> = [];
const tempDir = (name: string) => {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), `aether-${name}-`));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) NodeFS.rmSync(dir, { recursive: true, force: true });
});

const write = (root: string, rel: string, text: string) => {
  NodeFS.mkdirSync(NodePath.dirname(NodePath.join(root, rel)), { recursive: true });
  NodeFS.writeFileSync(NodePath.join(root, rel), text);
};

const fixtureRepo = () => {
  const root = tempDir("repo");
  write(
    root,
    "package.json",
    JSON.stringify({
      name: "shop",
      scripts: { build: "vite build", test: "vitest" },
      dependencies: { react: "19", stripe: "17", express: "5" },
      devDependencies: { vitest: "3" },
    }),
  );
  write(root, "AGENTS.md", "# Shop agents\n\n## Rules\n\nAlways compute prices on the server.\n");
  write(
    root,
    "docs/PRODUCT_SPEC.md",
    "# Spec\n\n## Checkout\n\nCheckout must use Stripe Payment Intents and compute totals in `src/server/checkout.ts`.\n\n## Accounts\n\nUsers sign in with email magic links only, never passwords.\n",
  );
  write(
    root,
    "src/server/checkout.ts",
    "// TODO: handle refunds\nexport const total = (items) => items.length;\n",
  );
  write(root, "src/server/config.ts", `export const awsKey = "${FAKE_AWS_KEY}";\n`);
  write(root, "src/routes/orders.ts", "export const route = '/orders';\n");
  write(root, "tests/checkout.test.ts", "test('x', () => {});\n");
  write(root, ".env", "SECRET=1\n");
  const git = (...args: Array<string>) =>
    NodeChildProcess.execFileSync("git", args, { cwd: root, stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("-c", "user.email=test@example.invalid", "-c", "user.name=Test", "add", "-A");
  git(
    "-c",
    "user.email=test@example.invalid",
    "-c",
    "user.name=Test",
    "commit",
    "-qm",
    "Initial shop",
  );
  return root;
};

describe("Project Brain", () => {
  it("onboards deterministically with evidence and stays idempotent", () => {
    const root = fixtureRepo();
    const db = openAetherDb(NodePath.join(tempDir("state"), "aether.sqlite"));
    const analysis = analyzeRepository(root, "shop");
    expect(analysis.profile.frameworks).toEqual(expect.arrayContaining(["React", "Express"]));
    expect(analysis.profile.securityProfiles).toEqual(
      expect.arrayContaining(["js-ts", "react-node"]),
    );
    expect(analysis.profile.git?.head).toMatch(/^[0-9a-f]{40}$/);
    const first = applyOnboarding(db, P1, root, analysis);
    expect(first.created).toBeGreaterThan(5);
    const memories = listMemories(db, { projectId: P1 });
    expect(memories.every((m) => m.evidence.length > 0 && m.verification === "evidence")).toBe(
      true,
    );
    expect(memories.find((m) => m.title.startsWith("Checkout"))?.evidence[0]).toMatchObject({
      ref: "docs/PRODUCT_SPEC.md",
      line: 3,
    });
    expect(memories.some((m) => m.category === "integration" && m.title.includes("Stripe"))).toBe(
      true,
    );
    // The credential in config.ts must never reach the Brain.
    expect(JSON.stringify(memories)).not.toContain(FAKE_AWS_KEY);

    const again = applyOnboarding(db, P1, root, analyzeRepository(root, "shop"));
    expect(again).toMatchObject({ created: 0, superseded: 0 });

    NodeFS.rmSync(NodePath.join(root, "docs/PRODUCT_SPEC.md"));
    const refreshed = applyOnboarding(db, P1, root, analyzeRepository(root, "shop"));
    expect(refreshed.superseded).toBeGreaterThanOrEqual(2);
    expect(listMemories(db, { projectId: P1 }).some((m) => m.title.startsWith("Checkout"))).toBe(
      false,
    );
    expect(
      listMemories(db, { projectId: P1, includeSuperseded: true }).find((m) =>
        m.title.startsWith("Checkout"),
      )?.status,
    ).toBe("superseded");
  });

  it("keeps user corrections across refreshes and excludes superseded or rejected memories from retrieval", () => {
    const root = fixtureRepo();
    const db = openAetherDb(NodePath.join(tempDir("state"), "aether.sqlite"));
    applyOnboarding(db, P1, root, analyzeRepository(root, "shop"));
    const stack = listMemories(db, { projectId: P1, category: "stack" })[0]!;
    upsertMemory(db, {
      projectId: P1,
      id: stack.id,
      category: "stack",
      title: stack.title,
      content: "Corrected: React 19 with Express 5 and Stripe.",
    });
    applyOnboarding(db, P1, root, analyzeRepository(root, "shop"));
    expect(listMemories(db, { projectId: P1, category: "stack" })[0]?.content).toContain(
      "Corrected",
    );

    const oldDecision = upsertMemory(db, {
      projectId: P1,
      category: "decision",
      title: "Use PayPal for checkout payments",
      content: "Payments go through PayPal.",
    });
    const newDecision = upsertMemory(db, {
      projectId: P1,
      category: "decision",
      title: "Use Stripe for checkout payments",
      content: "Payments go through Stripe Payment Intents.",
      supersedes: oldDecision.id,
    });
    const agentClaim = upsertMemory(db, {
      projectId: P1,
      category: "decision",
      title: "Checkout payments are cached",
      content: "An agent said checkout payments are cached.",
      originator: "agent",
    });
    expect(agentClaim.verification).toBe("unverified");
    memoryAction(db, { projectId: P1, id: agentClaim.id, action: "reject" });

    const retrieved = retrieveMemories(db, P1, "implement checkout payments");
    const ids = retrieved.map((r) => r.memory.id);
    expect(ids[0]).toBe(newDecision.id);
    expect(ids).not.toContain(oldDecision.id);
    expect(ids).not.toContain(agentClaim.id);
  });

  it("isolates projects", () => {
    const db = openAetherDb(NodePath.join(tempDir("state"), "aether.sqlite"));
    const memory = upsertMemory(db, {
      projectId: P1,
      category: "requirement",
      title: "Only project one",
      content: "secret plan",
    });
    expect(listMemories(db, { projectId: P2, query: "secret plan" })).toHaveLength(0);
    expect(() => memoryAction(db, { projectId: P2, id: memory.id, action: "delete" })).toThrow();
    expect(retrieveMemories(db, P2, "secret plan")).toHaveLength(0);
  });

  it("persists across reopening the database", () => {
    const path = NodePath.join(tempDir("state"), "aether.sqlite");
    const db = openAetherDb(path);
    upsertMemory(db, {
      projectId: P1,
      category: "preference",
      title: "Tabs",
      content: "Use two-space indentation.",
      pinned: true,
    });
    db.close();
    const reopened = openAetherDb(path);
    expect(listMemories(reopened, { projectId: P1 })[0]).toMatchObject({
      title: "Tabs",
      pinned: true,
    });
  });
});

describe("redaction", () => {
  it("removes common credentials", () => {
    expect(redact(`key=${FAKE_AWS_KEY} and ghp_${"a".repeat(36)}`)).toBe(
      "key=[redacted:aws-access-key] and [redacted:github-token]",
    );
  });
});

const BUILTIN_ROOT = NodePath.resolve(import.meta.dirname, "../../../../skills");

describe("Skill Library", () => {
  it("parses SKILL.md frontmatter with nested metadata", () => {
    const parsed = parseFrontmatter(
      '---\nname: demo\ndescription: "A demo"\nmetadata:\n  category: security\n  controls: "SC-01, SC-02"\n---\n# Body',
    );
    expect(parsed?.data).toEqual({
      name: "demo",
      description: "A demo",
      metadata: { category: "security", controls: "SC-01, SC-02" },
    });
  });

  it("loads all 17 built-in security skills and activates them from task evidence", () => {
    const db = openAetherDb(NodePath.join(tempDir("state"), "aether.sqlite"));
    const catalog = loadSkillCatalog(db, P1, [{ scope: "builtin", path: BUILTIN_ROOT }]);
    const security = catalog.skills.filter((s) => s.category === "security");
    expect(security).toHaveLength(17);
    expect(security.flatMap((s) => s.problems)).toEqual([]);
    const deps = new Set(["stripe"]);
    const names = (task: string, files: Array<string> = []) =>
      activateSkills(catalog.skills, { task, files, dependencies: deps }).map((a) => a.name);
    expect(names("Add a Stripe checkout with refunds")).toContain("payment-security");
    expect(names("Fix the login session expiry bug")).toContain("authentication-security");
    expect(names("Expose a new MCP tool for agents")).toContain("ai-agent-security");
    expect(names("Prepare the production release and deploy")).toContain("release-readiness");
    // A dependency alone does not activate a skill.
    expect(names("Rename a button label")).not.toContain("payment-security");
  });

  it("keeps project skills inert until trusted", () => {
    const db = openAetherDb(NodePath.join(tempDir("state"), "aether.sqlite"));
    const root = tempDir("proj");
    write(
      root,
      ".aether/skills/deploy-notes/SKILL.md",
      '---\nname: deploy-notes\ndescription: Deploy notes\nmetadata:\n  activation-keywords: "deploy"\n  permissions: "read, network"\n---\nRun deploys.',
    );
    const roots = skillRoots(root, tempDir("home")).filter((r) => r.scope === "project");
    let skill = loadSkillCatalog(db, P1, roots).skills[0]!;
    expect(skill).toMatchObject({ trust: "untrusted", enabled: false });
    expect(skill.problems.join(" ")).toContain("network");
    expect(
      activateSkills([skill], { task: "deploy now", files: [], dependencies: new Set() }),
    ).toHaveLength(0);
    updateSkillState(db, P1, skill.id, { trust: "trusted", enabled: true });
    skill = loadSkillCatalog(db, P1, roots).skills[0]!;
    expect(
      activateSkills([skill], { task: "deploy now", files: [], dependencies: new Set() }),
    ).toHaveLength(1);
  });
});

describe("historical sessions", () => {
  it("indexes Claude, Codex and OpenCode sessions for the project only, incrementally and read-only", () => {
    const root = fixtureRepo();
    const home = tempDir("home");
    const db = openAetherDb(NodePath.join(tempDir("state"), "aether.sqlite"));
    const claudeDir = NodePath.join(
      home,
      "claude/projects",
      NodeFS.realpathSync(root).replace(/[^a-zA-Z0-9]/g, "-"),
    );
    write(
      claudeDir,
      "s1.jsonl",
      [
        JSON.stringify({
          type: "user",
          cwd: root,
          sessionId: "claude-1",
          timestamp: "2026-10-01T10:00:00Z",
          message: { content: "Build the checkout refund flow" },
        }),
        JSON.stringify({
          type: "assistant",
          cwd: root,
          sessionId: "claude-1",
          timestamp: "2026-10-01T10:01:00Z",
          message: {
            content: [
              { type: "text", text: `Done. Key ${FAKE_AWS_KEY}` },
              { type: "tool_use", input: { file_path: `${root}/src/server/checkout.ts` } },
            ],
          },
        }),
      ].join("\n"),
    );
    const codexDir = NodePath.join(home, "codex/sessions/2026/10/02");
    write(
      codexDir,
      "rollout-a.jsonl",
      [
        JSON.stringify({
          timestamp: "2026-10-02T09:00:00Z",
          type: "session_meta",
          payload: { id: "codex-1", cwd: root },
        }),
        JSON.stringify({
          timestamp: "2026-10-02T09:00:01Z",
          type: "response_item",
          payload: {
            type: "message",
            role: "user",
            content: [
              { type: "input_text", text: "# AGENTS.md instructions for /repo\n\nGlobal rules" },
            ],
          },
        }),
        JSON.stringify({
          timestamp: "2026-10-02T09:00:01Z",
          type: "response_item",
          payload: {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: "Add order routes" }],
          },
        }),
      ].join("\n"),
    );
    write(
      codexDir,
      "rollout-other.jsonl",
      JSON.stringify({ type: "session_meta", payload: { id: "codex-x", cwd: "/somewhere/else" } }),
    );
    const opencodeDb = NodePath.join(home, "opencode.db");
    const oc = new NodeSqlite.DatabaseSync(opencodeDb);
    oc.exec(
      "CREATE TABLE session (id TEXT, directory TEXT, title TEXT, time_created INTEGER, time_updated INTEGER, time_archived INTEGER); CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT); CREATE TABLE part (id TEXT, message_id TEXT, session_id TEXT, time_created INTEGER, data TEXT);",
    );
    oc.prepare(
      "INSERT INTO session VALUES ('oc-1', ?, 'Free model tests', 1764000000000, 1764000100000, NULL)",
    ).run(root);
    oc.prepare("INSERT INTO message VALUES ('m1', 'oc-1', 1764000000000, ?)").run(
      JSON.stringify({ role: "user" }),
    );
    oc.prepare("INSERT INTO part VALUES ('p1', 'm1', 'oc-1', 1764000000000, ?)").run(
      JSON.stringify({ type: "text", text: "Write tests for checkout" }),
    );
    oc.close();
    const before = NodeFS.readFileSync(NodePath.join(claudeDir, "s1.jsonl"), "utf8");
    const locations = {
      claude: [NodePath.join(home, "claude/projects")],
      codex: [NodePath.join(home, "codex/sessions")],
      opencode: [opencodeDb],
      antigravity: [NodePath.join(home, "none.db")],
    };

    const result = indexHistory(db, P1, root, locations);
    expect(Object.fromEntries(result.providers.map((p) => [p.provider, p.indexed]))).toEqual({
      claudeAgent: 1,
      codex: 1,
      opencode: 1,
      antigravity: 0,
    });
    expect(NodeFS.readFileSync(NodePath.join(claudeDir, "s1.jsonl"), "utf8")).toBe(before);
    const again = indexHistory(db, P1, root, locations);
    expect(again.providers.reduce((n, p) => n + p.indexed, 0)).toBe(0);

    const hits = searchHistory(db, { projectId: P1, query: "refund" });
    expect(hits.map((h) => h.key)).toEqual(["claudeAgent:claude-1"]);
    expect(hits[0]?.files).toEqual(["src/server/checkout.ts"]);
    expect(searchHistory(db, { projectId: P1, provider: "codex" }).map((h) => h.title)).toEqual([
      "Add order routes",
    ]);
    expect(
      searchHistory(db, {
        projectId: P1,
        from: "2026-10-02T00:00:00Z",
        to: "2026-10-03T00:00:00Z",
      }).map((h) => h.provider),
    ).toEqual(["codex"]);
    expect(searchHistory(db, { projectId: P2 })).toHaveLength(0);
    expect(JSON.stringify(readHistorySession(db, P1, "claudeAgent:claude-1"))).not.toContain(
      FAKE_AWS_KEY,
    );
  });
});

describe("Security Center and graph", () => {
  it("titles sessions by what the user wrote, not by Aether's injected context", () => {
    const root = fixtureRepo();
    const home = tempDir("home");
    const db = openAetherDb(NodePath.join(tempDir("state"), "aether.sqlite"));
    const claudeDir = NodePath.join(
      home,
      ".claude/projects",
      NodeFS.realpathSync(root).replace(/[^a-zA-Z0-9]/g, "-"),
    );
    write(
      claudeDir,
      "c.jsonl",
      JSON.stringify({
        type: "user",
        cwd: root,
        sessionId: "claude-ctx",
        timestamp: "2026-11-28T10:00:00Z",
        message: {
          content:
            "Project Brain (Aether, provider-independent; verify against the workspace before relying on it):\n- [decision] Use integer cents\n\nActive Aether skills:\n- payment-security\n\nUser message:\nAdd a taxCents helper",
        },
      }),
    );
    const userLine = (text: string) =>
      JSON.stringify({
        timestamp: "2026-11-28T11:00:01Z",
        type: "response_item",
        payload: { type: "message", role: "user", content: [{ type: "input_text", text }] },
      });
    write(
      NodePath.join(home, ".codex/sessions/2026/11/28"),
      "rollout-h.jsonl",
      [
        JSON.stringify({
          timestamp: "2026-11-28T11:00:00Z",
          type: "session_meta",
          payload: { id: "codex-handoff", cwd: root },
        }),
        userLine(
          "Before modifying files or running project scripts, inspect the current workspace. Reconcile the transferred history.",
        ),
        userLine("[Historical user; user_message; thread=t1] Add a formatCents helper"),
        userLine("Continue with formatRefund"),
      ].join("\n"),
    );
    indexHistory(db, P1, root, historyLocationsFor([{ home }]));
    expect(
      searchHistory(db, { projectId: P1 })
        .map((h) => h.title)
        .toSorted(),
    ).toEqual(["Add a taxCents helper", "Continue with formatRefund"]);
  });

  it("finds sessions under account homes configured on provider instances", () => {
    const root = fixtureRepo();
    const profile = tempDir("profile-home");
    const codexHome = tempDir("codex-home");
    const db = openAetherDb(NodePath.join(tempDir("state"), "aether.sqlite"));
    const session = (id: string) =>
      [
        { timestamp: "2026-10-02T09:00:00Z", type: "session_meta", payload: { id, cwd: root } },
        {
          timestamp: "2026-10-02T09:00:01Z",
          type: "response_item",
          payload: {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: `Work started in ${id}` }],
          },
        },
      ]
        .map((line) => JSON.stringify(line))
        .join("\n");
    write(
      NodePath.join(profile, ".codex/sessions/2026/10/02"),
      "rollout-p.jsonl",
      session("in-profile"),
    );
    write(
      NodePath.join(codexHome, "sessions/2026/10/03"),
      "rollout-c.jsonl",
      session("in-codex-home"),
    );
    const homes = instanceHistoryHomes({
      claudeProfile: { driver: "claudeAgent", environment: [{ name: "HOME", value: profile }] },
      codexWork: { driver: "codex", config: { homePath: codexHome } },
      plain: { driver: "opencode" },
    });
    expect(homes).toHaveLength(2);
    expect(indexHistory(db, P1, root, historyLocationsFor(homes)).providers).toContainEqual(
      expect.objectContaining({ provider: "codex", indexed: 2 }),
    );
  });

  it("detects a synthetic secret, persists redacted findings per project and never marks controls verified", async () => {
    const root = fixtureRepo();
    const db = openAetherDb(NodePath.join(tempDir("state"), "aether.sqlite"));
    const runs = await runScans(db, P1, root, null, ["aether-secrets", "aether-sensitive-files"]);
    expect(runs.map((r) => r.status)).toEqual(["findings", "findings"]);
    const findings = listFindings(db, P1);
    const secret = findings.find((f) => f.source === "aether-secrets")!;
    expect(secret).toMatchObject({
      file: "src/server/config.ts",
      line: 1,
      controlId: "SC-02",
      status: "open",
    });
    expect(JSON.stringify(findings)).not.toContain(FAKE_AWS_KEY);
    expect(findings.some((f) => f.file === ".env" && f.controlId === "SC-23")).toBe(true);
    expect(listFindings(db, P2)).toHaveLength(0);

    // OSV-Scanner exits with an error when nothing is extractable; that is "not applicable", not a failure.
    const [osv] = await runScans(db, P2, root, null, ["osv-scanner"]);
    expect(["not-applicable", "unavailable"]).toContain(osv!.status);

    await runScans(db, P1, root, null, ["aether-secrets"]);
    expect(listFindings(db, P1).filter((f) => f.source === "aether-secrets")).toHaveLength(1);

    const overview = await securityOverview(db, P1, root, null);
    expect(overview.controls).toHaveLength(27);
    expect(overview.controls.find((c) => c.id === "SC-02")?.status).toBe("failed");
    expect(overview.controls.some((c) => c.status === "verified")).toBe(false);
    expect(overview.releaseReadiness.ready).toBe(false);
    expect(overview.scanners.find((s) => s.id === "aether-secrets")?.available).toBe(true);

    expect(() => updateFinding(db, P1, secret.id, "false-positive")).toThrow(/reason/);
    NodeFS.writeFileSync(
      NodePath.join(root, "src/server/config.ts"),
      "export const awsKey = process.env.AWS_KEY;\n",
    );
    await runScans(db, P1, root, null, ["aether-secrets"]);
    expect(listFindings(db, P1).find((f) => f.id === secret.id)?.status).toBe("remediated");

    applyOnboarding(db, P1, root, analyzeRepository(root, "shop"));
    const edges = analyzeRepository(root, "shop").edges;
    rebuildGraph(db, P1, edges, []);
    const graph = queryGraph(db, { projectId: P1, query: "checkout" });
    expect(graph.edges.length).toBeGreaterThan(0);
    expect(graph.edges.every((e) => e.evidence.length > 0)).toBe(true);
    expect(graph.nodes.some((n) => n.id === "file:src/server/checkout.ts")).toBe(true);
    expect(queryGraph(db, { projectId: P2 }).totalNodes).toBe(0);
  });
});
