// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- Deterministic, read-only repository indexing.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import type {
  AetherEvidence,
  AetherMemoryCategory,
  AetherProjectProfile,
} from "@t3tools/contracts";

import { redact } from "./redact.ts";

/** A memory proposed by deterministic analysis; its fingerprint makes re-onboarding idempotent. */
export interface ObservedMemory {
  readonly fingerprint: string;
  readonly category: AetherMemoryCategory;
  readonly title: string;
  readonly content: string;
  readonly evidence: ReadonlyArray<AetherEvidence>;
}

export interface ObservedEdge {
  readonly from: {
    readonly id: string;
    readonly kind: string;
    readonly label: string;
    readonly detail?: string;
  };
  readonly to: {
    readonly id: string;
    readonly kind: string;
    readonly label: string;
    readonly detail?: string;
  };
  readonly kind: string;
  readonly evidence: string;
}

export interface RepoAnalysis {
  readonly profile: AetherProjectProfile;
  readonly memories: ReadonlyArray<ObservedMemory>;
  readonly edges: ReadonlyArray<ObservedEdge>;
  readonly files: ReadonlyArray<string>;
}

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  "vendor",
  "target",
  ".venv",
  "venv",
  "__pycache__",
  ".turbo",
  "coverage",
  ".cache",
  ".repos",
  "dist-exe",
  ".gradle",
  "Pods",
]);
const MAX_FILES = 40_000;
const MAX_READ_BYTES = 256 * 1024;

const LANGUAGES: Record<string, string> = {
  ".ts": "TypeScript",
  ".tsx": "TypeScript",
  ".mts": "TypeScript",
  ".cts": "TypeScript",
  ".js": "JavaScript",
  ".jsx": "JavaScript",
  ".mjs": "JavaScript",
  ".cjs": "JavaScript",
  ".php": "PHP",
  ".py": "Python",
  ".go": "Go",
  ".rs": "Rust",
  ".rb": "Ruby",
  ".java": "Java",
  ".kt": "Kotlin",
  ".kts": "Kotlin",
  ".swift": "Swift",
  ".cs": "C#",
  ".c": "C",
  ".h": "C",
  ".cpp": "C++",
  ".vue": "Vue",
  ".svelte": "Svelte",
  ".liquid": "Liquid",
  ".sql": "SQL",
  ".css": "CSS",
  ".scss": "CSS",
  ".html": "HTML",
  ".sh": "Shell",
  ".dart": "Dart",
};

const MANIFESTS = new Set([
  "package.json",
  "composer.json",
  "pyproject.toml",
  "requirements.txt",
  "go.mod",
  "Cargo.toml",
  "Gemfile",
  "build.gradle",
  "build.gradle.kts",
  "pom.xml",
  "Dockerfile",
  "docker-compose.yml",
  "docker-compose.yaml",
  "compose.yaml",
  "pnpm-workspace.yaml",
  "deno.json",
  "pubspec.yaml",
]);
const INSTRUCTION_FILES = new Set([
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  ".cursorrules",
  "copilot-instructions.md",
]);

const FRAMEWORK_DEPS: Record<string, string> = {
  react: "React",
  next: "Next.js",
  vue: "Vue",
  nuxt: "Nuxt",
  svelte: "Svelte",
  "@sveltejs/kit": "SvelteKit",
  express: "Express",
  fastify: "Fastify",
  hono: "Hono",
  "@nestjs/core": "NestJS",
  electron: "Electron",
  "react-native": "React Native",
  expo: "Expo",
  effect: "Effect",
  vite: "Vite",
  astro: "Astro",
  "@remix-run/react": "Remix",
  "@angular/core": "Angular",
  tailwindcss: "Tailwind CSS",
  prisma: "Prisma",
  "drizzle-orm": "Drizzle",
  typeorm: "TypeORM",
  mongoose: "Mongoose",
  "laravel/framework": "Laravel",
  "symfony/framework-bundle": "Symfony",
  "johnpbloch/wordpress": "WordPress",
  django: "Django",
  flask: "Flask",
  fastapi: "FastAPI",
  "@shopify/hydrogen": "Shopify Hydrogen",
  "@modelcontextprotocol/sdk": "MCP SDK",
};
const INTEGRATION_DEPS: Record<string, string> = {
  stripe: "Stripe",
  "@stripe/stripe-js": "Stripe",
  "laravel/cashier": "Stripe (Cashier)",
  "@sentry/node": "Sentry",
  "@sentry/react": "Sentry",
  "aws-sdk": "AWS",
  "@aws-sdk/client-s3": "AWS S3",
  openai: "OpenAI API",
  "@anthropic-ai/sdk": "Anthropic API",
  "@anthropic-ai/claude-agent-sdk": "Claude Agent SDK",
  "@supabase/supabase-js": "Supabase",
  firebase: "Firebase",
  "firebase-admin": "Firebase",
  "@google/genai": "Google GenAI",
  twilio: "Twilio",
  "@sendgrid/mail": "SendGrid",
  resend: "Resend",
  "@clerk/nextjs": "Clerk",
  "next-auth": "NextAuth",
  "@auth/core": "Auth.js",
  redis: "Redis",
  ioredis: "Redis",
  pg: "PostgreSQL",
  mysql2: "MySQL",
  "better-sqlite3": "SQLite",
  "@modelcontextprotocol/sdk": "MCP",
};

const git = (root: string, args: ReadonlyArray<string>): string | null => {
  try {
    return NodeChildProcess.execFileSync("git", [...args], {
      cwd: root,
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
    });
  } catch {
    return null;
  }
};

export const listRepoFiles = (root: string): ReadonlyArray<string> => {
  const listed = git(root, ["ls-files", "-co", "--exclude-standard", "-z"]);
  if (listed !== null) {
    return listed
      .split("\0")
      .filter((file) => file !== "" && !file.split("/").some((part) => IGNORED_DIRS.has(part)))
      .slice(0, MAX_FILES);
  }
  const files: Array<string> = [];
  const walk = (dir: string) => {
    if (files.length >= MAX_FILES) return;
    let entries: Array<NodeFS.Dirent>;
    try {
      entries = NodeFS.readdirSync(NodePath.join(root, dir), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= MAX_FILES) return;
      const rel = dir === "" ? entry.name : `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) walk(rel);
      } else if (entry.isFile()) files.push(rel);
    }
  };
  walk("");
  return files;
};

export const readText = (root: string, rel: string): string | null => {
  try {
    const path = NodePath.join(root, rel);
    const stat = NodeFS.statSync(path);
    if (!stat.isFile() || stat.size > MAX_READ_BYTES) return null;
    const buffer = NodeFS.readFileSync(path);
    if (buffer.subarray(0, 4096).includes(0)) return null;
    return buffer.toString("utf8");
  } catch {
    return null;
  }
};

const readJson = (root: string, rel: string): Record<string, unknown> | null => {
  const text = readText(root, rel);
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const docCategory = (rel: string): AetherMemoryCategory | null => {
  const name = rel.toLowerCase();
  if (/(^|\/)(adr|decisions?)(\/|[-_.])/.test(name)) return "decision";
  if (/security/.test(name)) return "security-requirement";
  if (/(handoff|status|roadmap|todo|backlog)/.test(name)) return "task-pending";
  if (/architecture|design|internals?\//.test(name)) return "architecture";
  if (/(spec|requirement|prd|product)/.test(name)) return "requirement";
  if (/(deploy|release|changelog)/.test(name)) return "deployment";
  if (/(test[_-]?report|verification)/.test(name)) return "test-evidence";
  return null;
};

const DOC_PRIORITY: ReadonlyArray<AetherMemoryCategory | null> = [
  "requirement",
  "decision",
  "security-requirement",
  "task-pending",
  "architecture",
  "deployment",
  "test-evidence",
];
/** Specs and decisions claim the section budget before general architecture notes. */
const docPriority = (rel: string) => {
  const index = DOC_PRIORITY.indexOf(docCategory(rel));
  return (index < 0 ? DOC_PRIORITY.length : index) * 10 + rel.split("/").length;
};

const markdownSections = (text: string) => {
  const lines = text.split("\n");
  const sections: Array<{ heading: string; line: number; body: string }> = [];
  let current: { heading: string; line: number; body: Array<string> } | null = null;
  let inFence = false;
  lines.forEach((line, index) => {
    if (line.startsWith("```")) inFence = !inFence;
    const match = !inFence ? /^(#{2,3})\s+(.+)$/.exec(line) : null;
    if (match) {
      if (current) sections.push({ ...current, body: current.body.join("\n").trim() });
      current = { heading: match[2]!.trim(), line: index + 1, body: [] };
    } else if (current) current.body.push(line);
  });
  if (current) {
    const last = current as { heading: string; line: number; body: Array<string> };
    sections.push({ ...last, body: last.body.join("\n").trim() });
  }
  return sections.filter((section) => section.body.length > 20);
};

const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`;

const SECURITY_PROFILE_RULES: ReadonlyArray<
  [
    string,
    (ctx: {
      deps: Set<string>;
      files: ReadonlyArray<string>;
      langs: Map<string, number>;
    }) => boolean,
  ]
> = [
  ["php-laravel", ({ deps }) => deps.has("laravel/framework")],
  ["js-ts", ({ langs }) => (langs.get("TypeScript") ?? 0) + (langs.get("JavaScript") ?? 0) > 0],
  [
    "react-node",
    ({ deps }) =>
      deps.has("react") || deps.has("express") || deps.has("fastify") || deps.has("next"),
  ],
  [
    "wordpress-woocommerce",
    ({ files }) => files.some((f) => /(^|\/)wp-content\/|wp-config(-sample)?\.php$/.test(f)),
  ],
  [
    "shopify",
    ({ files, langs }) =>
      (langs.get("Liquid") ?? 0) > 0 || files.some((f) => f.endsWith("shopify.app.toml")),
  ],
  ["multi-tenant-saas", ({ files }) => files.some((f) => /tenant/i.test(f))],
  ["android-kotlin", ({ files }) => files.some((f) => f.endsWith("AndroidManifest.xml"))],
  ["python", ({ langs }) => (langs.get("Python") ?? 0) > 0],
  ["electron", ({ deps }) => deps.has("electron")],
  [
    "docker-vps",
    ({ files }) =>
      files.some((f) => /(^|\/)(Dockerfile|docker-compose\.ya?ml|compose\.yaml)$/.test(f)),
  ],
  [
    "ai-agents-mcp",
    ({ deps }) =>
      [...deps].some((d) =>
        /modelcontextprotocol|anthropic|openai|claude-agent|@google\/genai|langchain/.test(d),
      ),
  ],
];

export const analyzeRepository = (root: string, name: string): RepoAnalysis => {
  const files = listRepoFiles(root);
  const fileSet = new Set(files);
  const memories: Array<ObservedMemory> = [];
  const edges: Array<ObservedEdge> = [];
  const languages = new Map<string, number>();
  for (const file of files) {
    const language = LANGUAGES[NodePath.extname(file).toLowerCase()];
    if (language) languages.set(language, (languages.get(language) ?? 0) + 1);
  }
  const manifests = files.filter((file) => MANIFESTS.has(NodePath.basename(file)));
  const instructionFiles = files.filter(
    (file) => INSTRUCTION_FILES.has(NodePath.basename(file)) && file.split("/").length <= 3,
  );
  const docs = files
    .filter((file) => /\.(md|mdx)$/i.test(file) && !instructionFiles.includes(file))
    // Skill packages are instructions for agents, not facts about the project.
    .filter(
      (file) =>
        NodePath.basename(file) !== "SKILL.md" &&
        !/(^|\/)(skills|\.claude|\.agents|\.aether)\//.test(file),
    )
    .filter((file) => file.split("/").length <= 3 || docCategory(file) !== null)
    .sort((a, b) => docPriority(a) - docPriority(b) || a.localeCompare(b))
    .slice(0, 400);

  const allDeps = new Set<string>();
  const frameworks = new Set<string>();
  const integrations = new Map<string, Set<string>>();
  const packageManagers = new Set<string>();
  const scripts: Array<{ manifest: string; name: string }> = [];
  const entryPoints = new Set<string>();
  const workspacePackages = new Map<string, string>();

  if (fileSet.has("pnpm-lock.yaml")) packageManagers.add("pnpm");
  if (fileSet.has("package-lock.json")) packageManagers.add("npm");
  if (fileSet.has("yarn.lock")) packageManagers.add("yarn");
  if (fileSet.has("bun.lockb") || fileSet.has("bun.lock")) packageManagers.add("bun");
  if (fileSet.has("composer.lock") || fileSet.has("composer.json")) packageManagers.add("composer");
  if (fileSet.has("poetry.lock")) packageManagers.add("poetry");
  if (fileSet.has("requirements.txt")) packageManagers.add("pip");
  if (fileSet.has("go.mod")) packageManagers.add("go");
  if (fileSet.has("Cargo.toml")) packageManagers.add("cargo");

  for (const manifest of manifests) {
    const base = NodePath.basename(manifest);
    const dir = NodePath.dirname(manifest) === "." ? "" : NodePath.dirname(manifest);
    if (base === "package.json") {
      const json = readJson(root, manifest);
      if (!json) continue;
      const deps = {
        ...record(json.dependencies),
        ...record(json.devDependencies),
        ...record(json.peerDependencies),
      };
      const pkgName = typeof json.name === "string" ? json.name : manifest;
      workspacePackages.set(pkgName, dir);
      for (const dep of Object.keys(deps)) {
        allDeps.add(dep);
        const framework = FRAMEWORK_DEPS[dep];
        if (framework) frameworks.add(framework);
        const integration = INTEGRATION_DEPS[dep];
        if (integration) {
          const set = integrations.get(integration) ?? new Set<string>();
          set.add(manifest);
          integrations.set(integration, set);
        }
      }
      for (const script of Object.keys(record(json.scripts)).slice(0, 60))
        scripts.push({ manifest, name: script });
      for (const field of [json.main, json.module]) {
        if (typeof field === "string") entryPoints.add(NodePath.posix.join(dir, field));
      }
      for (const bin of Object.values(
        typeof json.bin === "string" ? { bin: json.bin } : record(json.bin),
      )) {
        if (typeof bin === "string") entryPoints.add(NodePath.posix.join(dir, bin));
      }
      if (dir !== "") {
        memories.push({
          fingerprint: `component:${manifest}`,
          category: "component",
          title: `Package ${pkgName}`,
          content: clip(
            [
              typeof json.description === "string"
                ? json.description
                : `Workspace package at ${dir}.`,
              `Location: ${dir}.`,
              Object.keys(deps).length > 0
                ? `Depends on ${Object.keys(deps).length} packages.`
                : "",
            ]
              .filter(Boolean)
              .join(" "),
            800,
          ),
          evidence: [{ kind: "file", ref: manifest }],
        });
      }
      const pkgNode = {
        id: `package:${pkgName}`,
        kind: "package",
        label: pkgName,
        detail: dir || "(root)",
      };
      for (const dep of Object.keys(record(json.dependencies)).slice(0, 80)) {
        edges.push({
          from: pkgNode,
          to: { id: `dependency:${dep}`, kind: "dependency", label: dep },
          kind: "depends_on",
          evidence: manifest,
        });
      }
    } else if (base === "composer.json") {
      const json = readJson(root, manifest);
      if (!json) continue;
      const pkgNode = {
        id: `package:${typeof json.name === "string" ? json.name : manifest}`,
        kind: "package",
        label: typeof json.name === "string" ? json.name : manifest,
        detail: dir || "(root)",
      };
      for (const dep of Object.keys({ ...record(json.require), ...record(json["require-dev"]) })) {
        allDeps.add(dep);
        const framework = FRAMEWORK_DEPS[dep];
        if (framework) frameworks.add(framework);
        edges.push({
          from: pkgNode,
          to: { id: `dependency:${dep}`, kind: "dependency", label: dep },
          kind: "depends_on",
          evidence: manifest,
        });
      }
      for (const script of Object.keys(record(json.scripts)).slice(0, 40))
        scripts.push({ manifest, name: script });
    } else if (base === "requirements.txt" || base === "pyproject.toml") {
      const text = readText(root, manifest) ?? "";
      for (const match of text.matchAll(
        /^\s*"?([A-Za-z][A-Za-z0-9_.-]+)\s*(?:[=<>~!]=|>|<|"|$)/gm,
      )) {
        const dep = match[1]!.toLowerCase();
        allDeps.add(dep);
        const framework = FRAMEWORK_DEPS[dep];
        if (framework) frameworks.add(framework);
      }
    }
  }

  for (const candidate of [
    "src/main.ts",
    "src/index.ts",
    "src/main.tsx",
    "src/index.tsx",
    "src/main.js",
    "src/index.js",
    "index.php",
    "artisan",
    "manage.py",
    "app.py",
    "main.py",
    "main.go",
    "cmd/main.go",
    "src/main.rs",
  ]) {
    if (fileSet.has(candidate)) entryPoints.add(candidate);
  }

  const testPaths = files.filter((file) =>
    /(^|\/)(__tests__|tests?|spec)\/|\.(test|spec)\.[a-z]+$/i.test(file),
  );
  const migrationFiles = files.filter(
    (file) => /(^|\/)migrations?\//i.test(file) && /\.(ts|js|php|py|sql)$/.test(file),
  );
  const routeFiles = files.filter((file) =>
    /(^|\/)(routes?\/[^/]+\.(php|ts|js)$|app\/api\/.*route\.(ts|js)$|pages\/api\/|controllers?\/)/i.test(
      file,
    ),
  );

  const securityProfiles = SECURITY_PROFILE_RULES.filter(([, rule]) =>
    rule({ deps: allDeps, files, langs: languages }),
  ).map(([id]) => id);

  const head = git(root, ["rev-parse", "HEAD"])?.trim() ?? null;
  const gitInfo =
    head === null && !fileSet.has(".git")
      ? null
      : {
          branch: git(root, ["rev-parse", "--abbrev-ref", "HEAD"])?.trim() ?? null,
          head,
          // Remote URLs can embed credentials.
          remote:
            redact(git(root, ["remote", "get-url", "origin"])?.trim() ?? "").replace(
              /\/\/[^@/]+@/,
              "//",
            ) || null,
          recentCommits:
            Number(git(root, ["rev-list", "--count", "--since=90.days", "HEAD"])?.trim() ?? 0) || 0,
        };

  const sortedLanguages = [...languages.entries()].sort((a, b) => b[1] - a[1]);
  memories.push({
    fingerprint: "stack",
    category: "stack",
    title: "Technology stack",
    content: [
      `Languages: ${
        sortedLanguages
          .slice(0, 8)
          .map(([l, n]) => `${l} (${n} files)`)
          .join(", ") || "none detected"
      }.`,
      frameworks.size > 0 ? `Frameworks and libraries: ${[...frameworks].join(", ")}.` : "",
      packageManagers.size > 0 ? `Package managers: ${[...packageManagers].join(", ")}.` : "",
      securityProfiles.length > 0 ? `Security profiles: ${securityProfiles.join(", ")}.` : "",
    ]
      .filter(Boolean)
      .join(" "),
    evidence: manifests.slice(0, 12).map((ref) => ({ kind: "file" as const, ref })),
  });

  const topDirs = new Map<string, number>();
  for (const file of files) {
    const top = file.includes("/") ? file.slice(0, file.indexOf("/")) : "(root files)";
    topDirs.set(top, (topDirs.get(top) ?? 0) + 1);
  }
  memories.push({
    fingerprint: "layout",
    category: "architecture",
    title: "Repository layout",
    content: `${files.length} files. Top-level areas: ${[...topDirs.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([d, n]) => `${d} (${n})`)
      .join(", ")}.${
      workspacePackages.size > 1
        ? ` Workspace packages: ${[...workspacePackages.keys()].slice(0, 40).join(", ")}.`
        : ""
    }`,
    evidence: [{ kind: "file", ref: "." }],
  });
  if (entryPoints.size > 0) {
    memories.push({
      fingerprint: "entry-points",
      category: "architecture",
      title: "Entry points",
      content: [...entryPoints].slice(0, 30).join(", "),
      evidence: [...entryPoints]
        .filter((file) => fileSet.has(file))
        .slice(0, 10)
        .map((ref) => ({ kind: "file" as const, ref })),
    });
  }
  for (const [integration, sources] of integrations) {
    memories.push({
      fingerprint: `integration:${integration}`,
      category: "integration",
      title: `Integration: ${integration}`,
      content: `${integration} is declared as a dependency in ${[...sources].slice(0, 6).join(", ")}.`,
      evidence: [...sources].slice(0, 6).map((ref) => ({ kind: "file" as const, ref })),
    });
  }
  if (testPaths.length > 0) {
    const frameworksSeen = [...allDeps].filter((dep) =>
      /^(vitest|jest|mocha|playwright|@playwright\/test|cypress|phpunit\/phpunit|pest|pytest|vite-plus)$/.test(
        dep,
      ),
    );
    memories.push({
      fingerprint: "tests",
      category: "test-evidence",
      title: "Test suite",
      content: `${testPaths.length} test files.${frameworksSeen.length > 0 ? ` Test tooling: ${frameworksSeen.join(", ")}.` : ""} No tests were executed during onboarding.`,
      evidence: testPaths.slice(0, 8).map((ref) => ({ kind: "file" as const, ref })),
    });
  }
  if (migrationFiles.length > 0) {
    memories.push({
      fingerprint: "migrations",
      category: "database",
      title: "Database migrations",
      content: `${migrationFiles.length} migration files, latest: ${migrationFiles.slice(-5).join(", ")}.`,
      evidence: migrationFiles.slice(-5).map((ref) => ({ kind: "file" as const, ref })),
    });
  }
  for (const schema of files.filter((file) => file.endsWith("schema.prisma")).slice(0, 3)) {
    const models = [...(readText(root, schema) ?? "").matchAll(/^model\s+(\w+)/gm)].map(
      (m) => m[1]!,
    );
    if (models.length > 0) {
      memories.push({
        fingerprint: `prisma:${schema}`,
        category: "database",
        title: `Database entities (${schema})`,
        content: `Prisma models: ${models.join(", ")}.`,
        evidence: [{ kind: "file", ref: schema }],
      });
    }
  }
  if (routeFiles.length > 0) {
    memories.push({
      fingerprint: "api-routes",
      category: "api",
      title: "API and route definitions",
      content: `${routeFiles.length} route or controller files, for example ${routeFiles.slice(0, 10).join(", ")}.`,
      evidence: routeFiles.slice(0, 10).map((ref) => ({ kind: "file" as const, ref })),
    });
  }

  for (const file of instructionFiles) {
    const text = readText(root, file);
    if (!text) continue;
    const headings = text
      .split("\n")
      .filter((line) => /^#{1,3}\s/.test(line))
      .map((line) => line.replace(/^#+\s*/, ""));
    memories.push({
      fingerprint: `instructions:${file}`,
      category: "preference",
      title: `Agent instructions: ${file}`,
      content: clip(
        `Sections: ${headings.slice(0, 30).join("; ")}.\n\n${redact(text.slice(0, 1200))}`,
        2000,
      ),
      evidence: [{ kind: "file", ref: file, line: 1 }],
    });
  }

  let sectionBudget = 160;
  const mentionPattern =
    /`?((?:apps|packages|src|lib|app|docs|scripts|server|web|config)\/[\w./-]+\.[a-z]{1,5})`?/g;
  for (const doc of docs) {
    const category = docCategory(doc);
    const text = readText(root, doc);
    if (!text) continue;
    const docNode = { id: `file:${doc}`, kind: "document", label: doc };
    const mentioned = new Set<string>();
    for (const match of text.matchAll(mentionPattern)) {
      const target = match[1]!;
      if (fileSet.has(target) && target !== doc && !mentioned.has(target) && mentioned.size < 40) {
        mentioned.add(target);
        edges.push({
          from: docNode,
          to: { id: `file:${target}`, kind: "file", label: target },
          kind: "references",
          evidence: `${doc} mentions ${target}`,
        });
      }
    }
    if (category === null || sectionBudget <= 0) continue;
    for (const section of markdownSections(text).slice(0, 25)) {
      if (sectionBudget-- <= 0) break;
      memories.push({
        fingerprint: `doc:${doc}#${section.heading}`,
        category,
        title: `${section.heading} (${NodePath.basename(doc)})`,
        content: clip(redact(section.body), 1600),
        evidence: [{ kind: "file", ref: doc, line: section.line }],
      });
    }
  }

  const markers: Array<AetherEvidence> = [];
  let markerCount = 0;
  const sourceFiles = files
    .filter((file) => LANGUAGES[NodePath.extname(file).toLowerCase()] !== undefined)
    .slice(0, 6000);
  const workspaceNames = [...workspacePackages.keys()].filter(
    (pkg) => pkg.startsWith("@") || workspacePackages.size > 1,
  );
  const importEdgeSeen = new Set<string>();
  for (const file of sourceFiles) {
    const text = readText(root, file);
    if (!text) continue;
    const lines = text.split("\n");
    lines.forEach((line, index) => {
      if (/\b(TODO|FIXME|HACK|XXX)\b[:(]/.test(line)) {
        markerCount++;
        if (markers.length < 20)
          markers.push({
            kind: "file",
            ref: file,
            line: index + 1,
            excerpt: clip(redact(line.trim()), 200),
          });
      }
    });
    if (workspaceNames.length > 1 && /\.(ts|tsx|js|jsx|mts|mjs)$/.test(file)) {
      const owner = [...workspacePackages.entries()]
        .filter(([, dir]) => dir !== "" && file.startsWith(`${dir}/`))
        .sort((a, b) => b[1].length - a[1].length)[0];
      if (!owner) continue;
      for (const match of text.matchAll(/from\s+["'](@[\w-]+\/[\w.-]+)/g)) {
        const target = match[1]!;
        const key = `${owner[0]}->${target}`;
        if (target !== owner[0] && workspacePackages.has(target) && !importEdgeSeen.has(key)) {
          importEdgeSeen.add(key);
          edges.push({
            from: { id: `package:${owner[0]}`, kind: "package", label: owner[0], detail: owner[1] },
            to: {
              id: `package:${target}`,
              kind: "package",
              label: target,
              detail: workspacePackages.get(target) ?? "",
            },
            kind: "imports",
            evidence: `${file}:${text.slice(0, match.index).split("\n").length}`,
          });
        }
      }
    }
  }
  if (markerCount > 0) {
    memories.push({
      fingerprint: "code-markers",
      category: "known-issue",
      title: "TODO and FIXME markers",
      content: `${markerCount} TODO/FIXME/HACK markers in source. First entries:\n${markers.map((m) => `- ${m.ref}:${m.line} ${m.excerpt ?? ""}`).join("\n")}`,
      evidence: markers,
    });
  }

  if (gitInfo?.head) {
    const log = git(root, ["log", "-15", "--format=%h%x09%ad%x09%s", "--date=short"]) ?? "";
    if (log.trim() !== "") {
      memories.push({
        fingerprint: "git-recent",
        category: "task-completed",
        title: "Recent commits",
        content: `Branch ${gitInfo.branch ?? "?"} at ${gitInfo.head.slice(0, 10)}. ${gitInfo.recentCommits} commits in the last 90 days.\n${redact(log.trim())}`,
        evidence: [{ kind: "git", ref: gitInfo.head }],
      });
    }
  }

  return {
    profile: {
      root,
      name,
      languages: sortedLanguages.map(([language, count]) => ({ language, files: count })),
      frameworks: [...frameworks],
      packageManagers: [...packageManagers],
      manifests: manifests.slice(0, 200),
      instructionFiles,
      docs: docs.slice(0, 120),
      scripts: scripts.slice(0, 200),
      entryPoints: [...entryPoints].slice(0, 60),
      testPaths: testPaths.slice(0, 60),
      migrations: migrationFiles.length,
      apiRoutes: routeFiles.length,
      securityProfiles,
      git: gitInfo,
      fileCount: files.length,
      onboardedAt: new Date().toISOString(),
    },
    memories,
    edges,
    files,
  };
};
