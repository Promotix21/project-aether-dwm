// @effect-diagnostics nodeBuiltinImport:off -- Skill packages are plain files read synchronously.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import type { AetherSkill, AetherSkillActivation, AetherSkillTrust } from "@t3tools/contracts";

import type { AetherDb } from "./store.ts";

type Scope = AetherSkill["scope"];

export interface SkillRoot {
  readonly scope: Scope;
  readonly path: string;
}

const MAX_SKILL_BYTES = 128 * 1024;
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Skills only shape instructions; these are the capabilities Aether lets a skill ask for. */
const GRANTABLE_PERMISSIONS = new Set(["read", "run-scanners"]);

const findBuiltinRoot = (): string | null => {
  const fromEnv = process.env.AETHER_BUILTIN_SKILLS_DIR;
  if (fromEnv && NodeFS.existsSync(fromEnv)) return fromEnv;
  let dir = NodePath.dirname(NodeURL.fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 8; depth++) {
    const candidate = NodePath.join(dir, "skills");
    if (NodeFS.existsSync(NodePath.join(candidate, "security"))) return candidate;
    const parent = NodePath.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
};

export const skillRoots = (
  workspaceRoot: string | null,
  home = NodeOS.homedir(),
): ReadonlyArray<SkillRoot> => {
  const roots: Array<SkillRoot> = [];
  const builtin = findBuiltinRoot();
  if (builtin) roots.push({ scope: "builtin", path: builtin });
  roots.push({ scope: "global", path: NodePath.join(home, ".aether", "skills") });
  if (workspaceRoot) {
    for (const rel of [".aether/skills", ".agents/skills", ".claude/skills"]) {
      roots.push({ scope: "project", path: NodePath.join(workspaceRoot, rel) });
    }
  }
  return roots;
};

/** The YAML subset SKILL.md frontmatter uses: scalars plus one level of nested maps. */
export const parseFrontmatter = (
  text: string,
): { data: Record<string, string | Record<string, string>>; body: string } | null => {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) return null;
  const data: Record<string, string | Record<string, string>> = {};
  let nested: Record<string, string> | null = null;
  const unquote = (value: string) => {
    const trimmed = value.trim();
    return /^(["']).*\1$/.test(trimmed) ? trimmed.slice(1, -1) : trimmed;
  };
  for (const line of match[1]!.split(/\r?\n/)) {
    if (line.trim() === "" || line.trim().startsWith("#")) continue;
    const indented = /^\s+([\w.-]+):\s*(.*)$/.exec(line);
    if (indented && nested) {
      nested[indented[1]!] = unquote(indented[2]!);
      continue;
    }
    const top = /^([\w.-]+):\s*(.*)$/.exec(line);
    if (!top) continue;
    if (top[2]!.trim() === "") {
      nested = {};
      data[top[1]!] = nested;
    } else {
      nested = null;
      data[top[1]!] = unquote(top[2]!);
    }
  }
  return { data, body: match[2]! };
};

const list = (value: string | undefined) =>
  (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");

interface LoadedSkill {
  readonly skill: Omit<AetherSkill, "trust" | "enabled" | "autoActivate">;
  readonly body: string;
}

const loadSkill = (scope: Scope, dir: string): LoadedSkill | null => {
  const file = NodePath.join(dir, "SKILL.md");
  let text: string;
  try {
    const stat = NodeFS.statSync(file);
    if (!stat.isFile()) return null;
    text = NodeFS.readFileSync(file, "utf8").slice(0, MAX_SKILL_BYTES);
  } catch {
    return null;
  }
  const problems: Array<string> = [];
  const parsed = parseFrontmatter(text);
  if (!parsed) problems.push("Missing YAML frontmatter.");
  const data = parsed?.data ?? {};
  const metadata = typeof data.metadata === "object" ? data.metadata : {};
  const name = typeof data.name === "string" ? data.name : NodePath.basename(dir);
  const description = typeof data.description === "string" ? data.description : "";
  if (!NAME.test(name) || name.length > 64)
    problems.push("Name must be 1-64 lowercase letters, digits and hyphens.");
  if (name !== NodePath.basename(dir))
    problems.push(`Name "${name}" does not match its directory.`);
  if (description === "" || description.length > 1024)
    problems.push("Description must be 1-1024 characters.");
  const permissions = list(
    metadata.permissions ??
      (typeof data["allowed-tools"] === "string" ? data["allowed-tools"] : "read"),
  );
  const ungrantable = permissions.filter((permission) => !GRANTABLE_PERMISSIONS.has(permission));
  if (ungrantable.length > 0) {
    problems.push(
      `Requests ${ungrantable.join(", ")}; Aether never widens provider permissions for a skill.`,
    );
  }
  return {
    skill: {
      id: `${scope}:${name}`,
      name,
      description,
      scope,
      category:
        metadata.category ??
        (scope === "builtin" ? NodePath.basename(NodePath.dirname(dir)) : "general"),
      version: metadata.version ?? "0.0.0",
      path: file,
      permissions,
      controls: list(metadata.controls),
      activation: {
        keywords: list(metadata["activation-keywords"]).map((keyword) => keyword.toLowerCase()),
        paths: list(metadata["activation-paths"]),
        dependencies: list(metadata["activation-dependencies"]),
      },
      problems,
    },
    body: parsed?.body ?? text,
  };
};

const skillDirs = (root: string): ReadonlyArray<string> => {
  const dirs: Array<string> = [];
  const visit = (dir: string, depth: number) => {
    let entries: Array<NodeFS.Dirent>;
    try {
      entries = NodeFS.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (entries.some((entry) => entry.isFile() && entry.name === "SKILL.md")) {
      dirs.push(dir);
      return;
    }
    if (depth >= 2) return;
    for (const entry of entries)
      if (entry.isDirectory() && !entry.name.startsWith("."))
        visit(NodePath.join(dir, entry.name), depth + 1);
  };
  visit(root, 0);
  return dirs;
};

const DEFAULT_TRUST: Record<Scope, AetherSkillTrust> = {
  builtin: "trusted",
  global: "trusted",
  // Repository content may be written by anyone; it stays inert until the user trusts it.
  project: "untrusted",
};

export interface SkillCatalog {
  readonly skills: ReadonlyArray<AetherSkill>;
  readonly bodies: ReadonlyMap<string, string>;
  readonly roots: ReadonlyArray<SkillRoot>;
}

export const loadSkillCatalog = (
  db: AetherDb,
  projectId: string,
  roots: ReadonlyArray<SkillRoot>,
): SkillCatalog => {
  const state = new Map(
    (
      db
        .prepare(
          "SELECT skill_id, trust, enabled, auto_activate FROM skill_state WHERE project_id IN (?, '*')",
        )
        .all(projectId) as unknown as Array<{
        skill_id: string;
        trust: string | null;
        enabled: number | null;
        auto_activate: number | null;
      }>
    ).map((row) => [row.skill_id, row]),
  );
  const skills: Array<AetherSkill> = [];
  const bodies = new Map<string, string>();
  const byName = new Map<string, AetherSkill>();
  for (const root of roots) {
    for (const dir of skillDirs(root.path)) {
      const loaded = loadSkill(root.scope, dir);
      if (!loaded || bodies.has(loaded.skill.id)) continue;
      const saved = state.get(loaded.skill.id);
      const trust = (saved?.trust as AetherSkillTrust | null) ?? DEFAULT_TRUST[root.scope];
      const skill: AetherSkill = {
        ...loaded.skill,
        trust,
        enabled:
          saved?.enabled === null || saved?.enabled === undefined
            ? trust === "trusted"
            : saved.enabled === 1,
        autoActivate:
          saved?.auto_activate === null || saved?.auto_activate === undefined
            ? true
            : saved.auto_activate === 1,
      };
      const shadowed = byName.get(skill.name);
      if (shadowed) {
        skills.push({
          ...skill,
          enabled: false,
          problems: [...skill.problems, `Shadowed by ${shadowed.id}.`],
        });
      } else {
        byName.set(skill.name, skill);
        skills.push(skill);
      }
      bodies.set(skill.id, loaded.body);
    }
  }
  return { skills, bodies, roots };
};

export const updateSkillState = (
  db: AetherDb,
  projectId: string,
  id: string,
  patch: { trust?: AetherSkillTrust; enabled?: boolean; autoActivate?: boolean },
) => {
  const prior = db
    .prepare(
      "SELECT trust, enabled, auto_activate FROM skill_state WHERE project_id = ? AND skill_id = ?",
    )
    .get(projectId, id) as
    | { trust: string | null; enabled: number | null; auto_activate: number | null }
    | undefined;
  const bool = (value: boolean | undefined, fallback: number | null | undefined) =>
    value === undefined ? (fallback ?? null) : value ? 1 : 0;
  db.prepare(
    `INSERT INTO skill_state (project_id, skill_id, trust, enabled, auto_activate) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (project_id, skill_id) DO UPDATE SET trust = excluded.trust, enabled = excluded.enabled, auto_activate = excluded.auto_activate`,
  ).run(
    projectId,
    id,
    patch.trust ?? prior?.trust ?? null,
    // Blocking a skill also turns it off.
    patch.trust === "blocked" ? 0 : bool(patch.enabled, prior?.enabled),
    bool(patch.autoActivate, prior?.auto_activate),
  );
};

const globToRegExp = (glob: string) =>
  new RegExp(
    `^${glob
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*\//g, "\u0001")
      .replace(/\*\*/g, "\u0002")
      .replace(/\*/g, "[^/]*")
      .replace(/\?/g, "[^/]")
      .replace(/\u0001/g, "(?:.*/)?")
      .replace(/\u0002/g, ".*")}$`,
    "i",
  );

const keywordHit = (text: string, keyword: string) =>
  new RegExp(
    `(^|[^\\p{L}\\p{N}])${keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`,
    "u",
  ).test(text);

/**
 * Automatic activation needs task evidence: a keyword or a touched path. A dependency alone
 * only strengthens it, so a Stripe dependency does not pull payment-security into every task.
 */
export const activateSkills = (
  skills: ReadonlyArray<AetherSkill>,
  input: {
    task: string;
    files: ReadonlyArray<string>;
    dependencies: ReadonlySet<string>;
    explicit?: ReadonlyArray<string>;
  },
): ReadonlyArray<AetherSkillActivation> => {
  const text = input.task.toLowerCase();
  const activations: Array<AetherSkillActivation & { score: number }> = [];
  for (const skill of skills) {
    if (!skill.enabled || skill.trust !== "trusted") continue;
    const reasons: Array<string> = [];
    let score = 0;
    if (input.explicit?.some((name) => name === skill.name || name === skill.id)) {
      reasons.push("requested explicitly");
      score += 10;
    }
    if (skill.autoActivate) {
      const keywords = skill.activation.keywords.filter((keyword) => keywordHit(text, keyword));
      if (keywords.length > 0) {
        reasons.push(
          `task mentions ${keywords
            .slice(0, 4)
            .map((k) => `"${k}"`)
            .join(", ")}`,
        );
        score += 2 * Math.min(keywords.length, 3);
      }
      const paths = skill.activation.paths.map(globToRegExp);
      const files = input.files.filter((file) => paths.some((path) => path.test(file)));
      if (files.length > 0) {
        reasons.push(`touches ${files.slice(0, 3).join(", ")}`);
        score += 2;
      }
      const deps = skill.activation.dependencies.filter((dep) => input.dependencies.has(dep));
      if (deps.length > 0 && score > 0) {
        reasons.push(`project depends on ${deps.slice(0, 3).join(", ")}`);
        score += 1;
      }
    }
    if (score >= 2) activations.push({ id: skill.id, name: skill.name, reasons, score });
  }
  return activations
    .sort((a, b) => b.score - a.score)
    .map(({ score: _score, ...activation }) => activation);
};

export const renderSkillContext = (
  activations: ReadonlyArray<AetherSkillActivation>,
  catalog: SkillCatalog,
  budgetChars: number,
): string => {
  const parts: Array<string> = [];
  let size = 0;
  for (const activation of activations.slice(0, 4)) {
    const skill = catalog.skills.find((entry) => entry.id === activation.id);
    const body = catalog.bodies.get(activation.id);
    if (!skill || body === undefined) continue;
    // Progressive loading: the instructions section first, the full file stays on disk.
    const instructions =
      /## Instructions\n([\s\S]*?)(?=\n## )/.exec(body)?.[1]?.trim() ?? body.trim();
    const acceptance =
      /## Acceptance criteria\n([\s\S]*?)(?=\n## |$)/.exec(body)?.[1]?.trim() ?? "";
    const remaining = Math.min(3_000, budgetChars - size);
    if (remaining < 400) break;
    const block =
      `### Skill: ${skill.name} (${activation.reasons.join("; ")})\n${skill.description}\n${instructions}${acceptance ? `\nAcceptance criteria:\n${acceptance}` : ""}`.slice(
        0,
        remaining,
      );
    parts.push(`${block}\nFull skill: ${skill.path}`);
    size += block.length;
  }
  return parts.join("\n\n");
};
