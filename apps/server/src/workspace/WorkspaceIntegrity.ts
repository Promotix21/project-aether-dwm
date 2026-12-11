// @effect-diagnostics nodeBuiltinImport:off -- Reads the checkout on disk (no git process) to verify the registered workspace.
/**
 * Workspace integrity: the registered project root is the one canonical source directory.
 *
 * Everything here is provider- and brain-independent. It inspects the registered root, classifies
 * paths an agent touched against it, and finds competing source trees an agent created elsewhere.
 * It never moves, deletes or merges files.
 */
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { readCheckoutBranch } from "../aether/workspaceContinuity.ts";

/** Files a freshly scaffolded project has and that do not count as source. */
const PLACEHOLDER_FILES = new Set([
  "readme.md",
  "readme",
  "license",
  "license.md",
  "icon.svg",
  ".gitignore",
  ".gitattributes",
  ".ds_store",
]);
const SKIPPED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  ".next",
  ".turbo",
  "dist",
  "build",
  ".venv",
  "__pycache__",
  ".cache",
]);
const MANIFESTS = [
  ".git",
  "package.json",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
  "composer.json",
  "pom.xml",
];
const SCAN_ENTRY_LIMIT = 4_000;
const SCAN_DEPTH_LIMIT = 5;

export type WorkspaceIssueCode =
  | "missing"
  | "not-directory"
  | "placeholder-only"
  | "inside-app-data"
  | "no-git"
  | "git-root-mismatch"
  | "session-cwd-mismatch";

export interface WorkspaceIssue {
  readonly code: WorkspaceIssueCode;
  readonly message: string;
}

export interface WorkspaceInspection {
  readonly root: string;
  readonly exists: boolean;
  readonly isDirectory: boolean;
  readonly gitRoot: string | null;
  readonly branch: string | null;
  /** Remote URL with any embedded credentials removed. */
  readonly remote: string | null;
  readonly sourceFileCount: number;
  /** Top-level entries other than `.git`, capped, so a person can see what is there. */
  readonly entries: ReadonlyArray<string>;
  /** True when the directory holds only scaffold files (README, icon, ...). */
  readonly placeholderOnly: boolean;
  /** True when the root lives inside Aether's own data directory. */
  readonly insideAppData: boolean;
  readonly issues: ReadonlyArray<WorkspaceIssue>;
}

const isInside = (parent: string, child: string): boolean => {
  const relative = NodePath.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !NodePath.isAbsolute(relative));
};

const identity = (target: string): string | null => {
  try {
    const stat = NodeFS.statSync(target);
    return `${stat.dev}:${stat.ino}`;
  } catch {
    return null;
  }
};

/**
 * Like `isInside`, but a bind mount or other alias of the same directory counts as the same place:
 * `/data/projects/x` and `/home/u/projects/x` are one directory with two spellings. Textual
 * containment is tried first; only a miss walks the child's existing ancestors comparing device
 * and inode with the parent.
 */
const isInsideOrAlias = (parent: string, child: string): boolean => {
  if (isInside(parent, child)) return true;
  const wanted = identity(parent);
  if (wanted === null) return false;
  let current = NodePath.resolve(child);
  for (;;) {
    if (identity(current) === wanted) return true;
    const next = NodePath.dirname(current);
    if (next === current) return false;
    current = next;
  }
};

const realOrResolved = (target: string): string => {
  try {
    return NodeFS.realpathSync(target);
  } catch {
    return NodePath.resolve(target);
  }
};

const findGitRoot = (start: string): string | null => {
  let current = NodePath.resolve(start);
  for (;;) {
    if (NodeFS.existsSync(NodePath.join(current, ".git"))) return current;
    const parent = NodePath.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
};

const redactRemote = (url: string): string => url.replace(/^(\w+:\/\/)[^@/\s]+@/, "$1");

/** `remote.origin.url` (or the first remote) from the git config, without spawning git. */
const readCheckoutRemote = (dir: string): string | null => {
  try {
    const dotGit = NodePath.join(dir, ".git");
    let gitDir = dotGit;
    if (NodeFS.statSync(dotGit).isFile()) {
      const pointer = /^gitdir:\s*(.+)$/m.exec(NodeFS.readFileSync(dotGit, "utf8"))?.[1];
      if (!pointer) return null;
      gitDir = NodePath.resolve(dir, pointer.trim());
    }
    const commonFile = NodePath.join(gitDir, "commondir");
    const configDir = NodeFS.existsSync(commonFile)
      ? NodePath.resolve(gitDir, NodeFS.readFileSync(commonFile, "utf8").trim())
      : gitDir;
    const config = NodeFS.readFileSync(NodePath.join(configDir, "config"), "utf8");
    const sections = [...config.matchAll(/\[remote "([^"]+)"\]([^[]*)/g)];
    const origin = sections.find((section) => section[1] === "origin") ?? sections[0];
    const url = origin?.[2]?.match(/^\s*url\s*=\s*(.+)$/m)?.[1]?.trim();
    return url === undefined ? null : redactRemote(url);
  } catch {
    return null;
  }
};

interface SourceScan {
  readonly sourceFileCount: number;
  readonly entries: ReadonlyArray<string>;
}

/** Bounded walk. Counts files that are not scaffold files; stops early on huge trees. */
const scanSource = (root: string): SourceScan => {
  let seen = 0;
  let count = 0;
  const walk = (dir: string, depth: number) => {
    if (depth > SCAN_DEPTH_LIMIT || seen > SCAN_ENTRY_LIMIT) return;
    let children: Array<NodeFS.Dirent>;
    try {
      children = NodeFS.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const child of children) {
      seen += 1;
      if (seen > SCAN_ENTRY_LIMIT) return;
      if (child.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(child.name)) walk(NodePath.join(dir, child.name), depth + 1);
      } else if (!PLACEHOLDER_FILES.has(child.name.toLowerCase())) {
        count += 1;
      }
    }
  };
  walk(root, 0);
  let entries: Array<string> = [];
  try {
    entries = NodeFS.readdirSync(root)
      .filter((name) => name !== ".git")
      .toSorted()
      .slice(0, 24);
  } catch {
    entries = [];
  }
  return { sourceFileCount: count, entries };
};

export interface InspectWorkspaceInput {
  readonly root: string;
  /** Aether's own data directory; a project root inside it mixes source with app metadata. */
  readonly appDataDir?: string | undefined;
  /** The working directory a provider session is actually running in, when known. */
  readonly sessionCwd?: string | null | undefined;
  /** Registered worktrees or tracked folders that may legitimately differ from the root. */
  readonly approvedRoots?: ReadonlyArray<string> | undefined;
}

/** Read-only inspection of a registered workspace root. */
export const inspectWorkspace = (input: InspectWorkspaceInput): WorkspaceInspection => {
  const root = NodePath.resolve(input.root);
  const issues: Array<WorkspaceIssue> = [];
  let exists = false;
  let isDirectory = false;
  try {
    const stat = NodeFS.statSync(root);
    exists = true;
    isDirectory = stat.isDirectory();
  } catch {
    exists = false;
  }
  const insideAppData =
    input.appDataDir !== undefined &&
    isInside(realOrResolved(input.appDataDir), realOrResolved(root));
  if (!exists) {
    issues.push({
      code: "missing",
      message: `The registered project directory ${root} does not exist.`,
    });
  } else if (!isDirectory) {
    issues.push({ code: "not-directory", message: `${root} is not a directory.` });
  }
  if (!exists || !isDirectory) {
    return {
      root,
      exists,
      isDirectory,
      gitRoot: null,
      branch: null,
      remote: null,
      sourceFileCount: 0,
      entries: [],
      placeholderOnly: false,
      insideAppData,
      issues,
    };
  }
  const gitRoot = findGitRoot(root);
  const scan = scanSource(root);
  const placeholderOnly = scan.sourceFileCount === 0;
  if (gitRoot === null) {
    issues.push({
      code: "no-git",
      message: "The project directory is not inside a Git repository.",
    });
  } else if (realOrResolved(gitRoot) !== realOrResolved(root)) {
    issues.push({
      code: "git-root-mismatch",
      message: `The project directory is inside the repository at ${gitRoot}, so Git operations act on that repository, not on ${root}.`,
    });
  }
  if (placeholderOnly) {
    issues.push({
      code: "placeholder-only",
      message: `The project directory contains only scaffold files (${scan.entries.join(", ") || "none"}); no source files were found.`,
    });
  }
  if (insideAppData) {
    issues.push({
      code: "inside-app-data",
      message:
        "The project directory is inside Aether's own data directory, not a source location you chose.",
    });
  }
  const cwd = input.sessionCwd;
  if (cwd !== undefined && cwd !== null && cwd !== "") {
    const resolvedCwd = realOrResolved(cwd);
    const allowed = [root, ...(input.approvedRoots ?? [])].map(realOrResolved);
    if (!allowed.some((candidate) => isInsideOrAlias(candidate, resolvedCwd))) {
      issues.push({
        code: "session-cwd-mismatch",
        message: `The agent session is running in ${cwd}, which is neither the project directory nor an approved worktree.`,
      });
    }
  }
  const gitBase = gitRoot ?? root;
  return {
    root,
    exists,
    isDirectory,
    gitRoot,
    branch: gitRoot === null ? null : readCheckoutBranch(gitBase),
    remote: gitRoot === null ? null : readCheckoutRemote(gitBase),
    sourceFileCount: scan.sourceFileCount,
    entries: scan.entries,
    placeholderOnly,
    insideAppData,
    issues,
  };
};

export type PathVerdictKind = "inside" | "approved" | "allowed-external" | "external";

export interface ClassifyContext {
  readonly root: string;
  /** Registered worktrees and tracked folders. */
  readonly approvedRoots?: ReadonlyArray<string> | undefined;
  readonly appDataDir?: string | undefined;
  readonly homeDir?: string | undefined;
  readonly tmpDirs?: ReadonlyArray<string> | undefined;
}

const SYSTEM_PREFIXES = [
  "/usr",
  "/opt",
  "/etc",
  "/dev",
  "/proc",
  "/sys",
  "/var/cache",
  "/var/lib",
  "/var/tmp",
  "/tmp",
  "/nix",
  "/snap",
  "/lib",
  "/bin",
  "/sbin",
];
const HOME_ALLOWED = [
  "Downloads",
  ".cache",
  ".npm",
  ".pnpm-store",
  ".local",
  ".config",
  ".cargo",
  ".rustup",
  ".bun",
  ".nvm",
  ".volta",
  ".yarn",
  ".claude",
  ".codex",
  ".gemini",
  ".antigravity",
  ".cursor",
  ".opencode",
  ".agents",
  ".aether",
  ".ssh",
];

/**
 * Where a path sits relative to the registered project. `external` is the only verdict that
 * warrants attention: reading Downloads, using temp directories, caches and provider scratch
 * space is expected, while other locations are where a competing source tree would live.
 */
export const classifyPath = (target: string, context: ClassifyContext): PathVerdictKind => {
  const resolved = NodePath.resolve(target);
  if (isInsideOrAlias(NodePath.resolve(context.root), resolved)) return "inside";
  if (
    (context.approvedRoots ?? []).some((approved) =>
      isInsideOrAlias(NodePath.resolve(approved), resolved),
    )
  )
    return "approved";
  const home = NodePath.resolve(context.homeDir ?? NodeOS.homedir());
  const tmpDirs = context.tmpDirs ?? [NodeOS.tmpdir()];
  if (tmpDirs.some((tmp) => isInside(NodePath.resolve(tmp), resolved))) return "allowed-external";
  if (SYSTEM_PREFIXES.some((prefix) => isInside(prefix, resolved))) return "allowed-external";
  if (context.appDataDir !== undefined) {
    const appData = NodePath.resolve(context.appDataDir);
    // Other named projects live under appData/projects: those are source trees, not scratch.
    if (isInside(NodePath.join(appData, "projects"), resolved)) return "external";
    if (isInside(appData, resolved)) return "allowed-external";
  }
  if (HOME_ALLOWED.some((name) => isInside(NodePath.join(home, name), resolved)))
    return "allowed-external";
  // Provider config dirs relocated by account profiles, for example ~/.claude-hiraya.
  const relative = NodePath.relative(home, resolved);
  const first = relative.split(NodePath.sep)[0] ?? "";
  if (!relative.startsWith("..") && first.startsWith(".")) return "allowed-external";
  return "external";
};

/** Nearest ancestor that looks like a project root; falls back to the file's own directory. */
const externalTreeRoot = (target: string, homeDir?: string): string => {
  const home = NodePath.resolve(homeDir ?? NodeOS.homedir());
  const resolved = NodePath.resolve(target);
  const isExistingDirectory = (() => {
    try {
      return NodeFS.statSync(resolved).isDirectory();
    } catch {
      return false;
    }
  })();
  let current = isExistingDirectory ? resolved : NodePath.dirname(resolved);
  const fallback = current;
  // The enclosing Git checkout wins; other manifests only identify a tree that has no checkout.
  const ancestors: Array<string> = [];
  for (
    let walk = current;
    walk !== home && walk !== NodePath.dirname(walk);
    walk = NodePath.dirname(walk)
  )
    ancestors.push(walk);
  const checkoutRoot = ancestors.find((dir) => NodeFS.existsSync(NodePath.join(dir, ".git")));
  if (checkoutRoot !== undefined) return checkoutRoot;
  const manifestRoot = ancestors.findLast((dir) =>
    MANIFESTS.some((name) => name !== ".git" && NodeFS.existsSync(NodePath.join(dir, name))),
  );
  if (manifestRoot !== undefined) return manifestRoot;
  // Nothing on disk: take the first directory below the shallowest container (home/x/<tree>).
  const relative = NodePath.relative(home, resolved);
  if (!relative.startsWith("..")) {
    const parts = relative.split(NodePath.sep);
    if (parts.length >= 3) return NodePath.join(home, parts[0] ?? "", parts[1] ?? "");
  }
  return fallback;
};

export interface TouchedItem {
  readonly id?: string | undefined;
  readonly type: string;
  /** `file_change.fileName`. */
  readonly fileName?: string | undefined;
  readonly changes?: ReadonlyArray<{ readonly path: string }> | undefined;
  /** `command_execution.input`. */
  readonly input?: string | undefined;
}

export interface ExternalSourceFinding {
  readonly treeRoot: string;
  readonly paths: ReadonlyArray<string>;
  readonly via: ReadonlyArray<"file_change" | "command">;
  readonly evidence: string;
  /** True when the tree is a Git checkout, so it can be registered as a project or worktree. */
  readonly isCheckout: boolean;
  readonly branch: string | null;
}

const WRITE_COMMAND =
  /(?:\bmkdir\b|\bgit\s+(?:init|clone|worktree\s+add)\b|\b(?:npm|pnpm|yarn|bun)\s+(?:init|create)\b|\bnpx\s+(?:--yes\s+)?create-|\b(?:cp|mv|rsync|tee|touch|ln)\b|\bsed\s+-i\b|\bcat\s*>|<<-?\s*['"]?\w+['"]?|(?:^|[^>=-])>>?\s*[~/$"'])/;

const expandHome = (value: string, home: string): string =>
  value.replace(/^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/, home);

const commandPaths = (command: string, home: string): ReadonlyArray<string> => {
  const found = new Set<string>();
  for (const match of command.matchAll(/(?:~|\$HOME|\$\{HOME\})?\/[\w.@+~/-]+/g)) {
    const raw = match[0];
    if (raw === "/" || raw.length < 3) continue;
    // Skip flags like --foo/bar and URL path tails.
    const start = match.index ?? 0;
    const before = command[start - 1];
    if (
      before !== undefined &&
      /[\w:.]/.test(before) &&
      !raw.startsWith("~") &&
      !raw.startsWith("$")
    )
      continue;
    found.add(expandHome(raw, home).replace(/[.,;:)]+$/, ""));
  }
  return [...found];
};

/**
 * Competing source trees an agent created outside the registered project: file writes and
 * write-style shell commands that target a path classified `external`. Detection, not
 * enforcement: shell parsing is heuristic, so this reports what the transcript shows.
 */
export const findExternalSourceTrees = (
  items: ReadonlyArray<TouchedItem>,
  context: ClassifyContext,
): ReadonlyArray<ExternalSourceFinding> => {
  const home = NodePath.resolve(context.homeDir ?? NodeOS.homedir());
  const trees = new Map<
    string,
    { paths: Set<string>; via: Set<"file_change" | "command">; evidence: string }
  >();
  const record = (path: string, via: "file_change" | "command", evidence: string) => {
    if (!NodePath.isAbsolute(path)) return;
    if (classifyPath(path, context) !== "external") return;
    // Absolute-looking text in commands is often a URL path or a project-relative path; only a
    // location whose parent really exists can be a tree an agent created or wrote into.
    if (via === "command" && !NodeFS.existsSync(NodePath.dirname(path))) return;
    if (path.split(NodePath.sep).includes("node_modules")) return;
    const treeRoot = externalTreeRoot(path, home);
    if (treeRoot === home || isInside(treeRoot, home) || treeRoot.split(NodePath.sep).length < 3)
      return;
    if (classifyPath(treeRoot, context) !== "external") return;
    const hasMarker = MANIFESTS.some((name) => NodeFS.existsSync(NodePath.join(treeRoot, name)));
    const depthBelowHome = NodePath.relative(home, treeRoot).split(NodePath.sep).length;
    // A bare container such as ~/projects, or a tool cache outside home, is not a source tree.
    if (!hasMarker && (depthBelowHome < 2 || NodePath.relative(home, treeRoot).startsWith("..")))
      return;
    const entry = trees.get(treeRoot) ?? { paths: new Set(), via: new Set(), evidence };
    entry.paths.add(path);
    entry.via.add(via);
    trees.set(treeRoot, entry);
  };
  for (const item of items) {
    if (item.type === "file_change") {
      const targets = [
        ...(item.fileName === undefined ? [] : [item.fileName]),
        ...(item.changes ?? []).map((change) => change.path),
      ];
      for (const target of targets) record(expandHome(target, home), "file_change", target);
    } else if (item.type === "command_execution" && item.input !== undefined) {
      if (!WRITE_COMMAND.test(item.input)) continue;
      for (const target of commandPaths(item.input, home))
        record(target, "command", item.input.replace(/\s+/g, " ").slice(0, 160));
    }
  }
  const roots = [...trees.keys()];
  const outermost = [...trees.entries()].filter(
    ([treeRoot]) => !roots.some((other) => other !== treeRoot && isInside(other, treeRoot)),
  );
  return outermost.map(([treeRoot, entry]) => ({
    treeRoot,
    paths: [...entry.paths].slice(0, 8),
    via: [...entry.via],
    evidence: entry.evidence,
    isCheckout: NodeFS.existsSync(NodePath.join(treeRoot, ".git")),
    branch: readCheckoutBranch(treeRoot),
  }));
};

/**
 * The workspace directive every fresh provider session receives, whether or not Project Brain is
 * enabled. It is guidance; enforcement is the process cwd plus the post-turn detection above.
 */
export const workspaceDirective = (input: {
  readonly inspection: WorkspaceInspection;
  readonly worktreePath?: string | null | undefined;
}): string => {
  const { inspection } = input;
  const lines = [
    `WORKSPACE OF RECORD (set by Aether, not by this conversation): the canonical source directory of this project is ${inspection.root}.`,
    `Your shell and file tools start there${input.worktreePath ? `; this thread uses the approved worktree ${input.worktreePath}` : ""}.${inspection.branch ? ` Checked-out branch: ${inspection.branch}.` : ""}${inspection.remote ? ` Remote: ${inspection.remote}.` : ""}`,
    "Create and edit all application source, assets, configuration, build scripts and documentation inside it. Do not create a separate project directory elsewhere and continue there; the user chose this folder as the project. Reading Downloads, shared libraries and reference documents, using temp directories and installing dependencies are fine.",
    "If the work genuinely needs a different directory, stop and ask the user: they can create and register a new Aether project, register an approved worktree, or keep using this one.",
  ];
  if (inspection.placeholderOnly)
    lines.push(
      "This directory currently holds only scaffold files (README, icon). That is expected for a new project: it is still the project, so build here.",
    );
  return lines.join("\n");
};

/** Human-readable warning for a competing-tree finding, with the safe options spelled out. */
export const externalTreeNotice = (
  findings: ReadonlyArray<ExternalSourceFinding>,
  root: string,
): string =>
  [
    `Workspace directory mismatch detected. This turn wrote files outside the registered project directory ${root}:`,
    ...findings.map(
      (finding) =>
        `- ${finding.treeRoot}${finding.isCheckout ? ` (Git checkout${finding.branch ? `, branch ${finding.branch}` : ""})` : ""}: ${finding.paths.slice(0, 3).join(", ")}`,
    ),
    "Nothing was moved, deleted or merged. Choose how to proceed: use Workspace → Repair mapping to point this project at that directory, register it as a new Aether project or an approved worktree, or continue in the registered directory.",
  ].join("\n");
