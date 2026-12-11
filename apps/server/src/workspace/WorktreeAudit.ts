// @effect-diagnostics nodeBuiltinImport:off -- Read-only inspection shells out to git and reads the disk.
/**
 * Read-only discovery of repositories and Git worktrees. Everything is derived from Git's own
 * structure (`git worktree list --porcelain`, common dirs, root commits, remotes), never from a
 * directory's name. No command here writes to a repository: `--no-optional-locks` keeps even
 * `git status` from refreshing the index.
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

export type DirectoryKind =
  | "canonical-repository"
  | "linked-worktree"
  | "independent-clone"
  | "standalone-project"
  | "release-archive"
  | "documents"
  | "directory";

export interface WorktreeFacts {
  readonly path: string;
  readonly kind: DirectoryKind;
  /** The repository this directory is a worktree or clone of. */
  readonly canonicalRepository: string | null;
  readonly branch: string | null;
  readonly head: string | null;
  readonly locked: boolean;
  readonly prunable: boolean;
  /** Tracked files modified, staged or deleted. */
  readonly trackedChanges: number;
  /** Untracked files that are not ignored. */
  readonly untracked: number;
  /** Ignored files outside well-known rebuildable directories; deleting the tree would lose them. */
  readonly significantIgnored: number;
  /** Commits reachable from HEAD that no remote-tracking ref contains. */
  readonly unpushedCommits: number | null;
  readonly pushed: boolean | null;
  /** Ref the tree was compared with, or null when no integration branch is declared or known. */
  readonly integrationRef: string | null;
  readonly integrated: boolean | null;
  readonly lastActivityMs: number | null;
  readonly sizeBytes: number | null;
}

const REBUILDABLE = new Set([
  "node_modules",
  ".next",
  ".turbo",
  "dist",
  "build",
  ".venv",
  "__pycache__",
  ".cache",
  "target",
  ".pnpm-store",
  "coverage",
]);
const ARCHIVE_EXTENSIONS = new Set([".zip", ".tar", ".gz", ".tgz", ".7z", ".rar"]);
const DOCUMENT_EXTENSIONS = new Set([
  ".md",
  ".pdf",
  ".docx",
  ".txt",
  ".png",
  ".jpg",
  ".jpeg",
  ".csv",
  ".xlsx",
  ".html",
]);
const PROJECT_MARKERS = [
  "package.json",
  "pyproject.toml",
  "Cargo.toml",
  "go.mod",
  "composer.json",
  "pom.xml",
  "index.html",
];

const git = (cwd: string, args: ReadonlyArray<string>, timeoutMs = 15_000): string | null => {
  try {
    return NodeChildProcess.execFileSync("git", ["--no-optional-locks", "-C", cwd, ...args], {
      encoding: "utf8",
      timeout: timeoutMs,
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
    });
  } catch {
    return null;
  }
};

const real = (target: string) => {
  try {
    return NodeFS.realpathSync(target);
  } catch {
    return NodePath.resolve(target);
  }
};

export interface PorcelainWorktree {
  readonly path: string;
  readonly head: string | null;
  readonly branch: string | null;
  readonly bare: boolean;
  readonly locked: boolean;
  readonly prunable: boolean;
}

export const parseWorktreePorcelain = (text: string): ReadonlyArray<PorcelainWorktree> =>
  text
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean)
    .flatMap((block) => {
      const lines = block.split("\n");
      const path = lines.find((line) => line.startsWith("worktree "))?.slice(9);
      if (path === undefined) return [];
      const head = lines.find((line) => line.startsWith("HEAD "))?.slice(5) ?? null;
      const branch =
        lines
          .find((line) => line.startsWith("branch "))
          ?.slice(7)
          .replace(/^refs\/heads\//, "") ?? null;
      return [
        {
          path,
          head,
          branch,
          bare: lines.includes("bare"),
          locked: lines.some((line) => line === "locked" || line.startsWith("locked ")),
          prunable: lines.some((line) => line === "prunable" || line.startsWith("prunable ")),
        },
      ];
    });

/** Directory structure alone says whether this is a repository, a linked worktree, or neither. */
const gitStructure = (
  dir: string,
):
  | { readonly type: "repository"; readonly commonDir: string }
  | { readonly type: "linked-worktree"; readonly commonDir: string; readonly canonical: string }
  | null => {
  try {
    const dotGit = NodePath.join(dir, ".git");
    const stat = NodeFS.statSync(dotGit);
    if (stat.isDirectory()) return { type: "repository", commonDir: real(dotGit) };
    const pointer = /^gitdir:\s*(.+)$/m.exec(NodeFS.readFileSync(dotGit, "utf8"))?.[1]?.trim();
    if (pointer === undefined) return null;
    const gitDir = NodePath.resolve(dir, pointer);
    const commonFile = NodePath.join(gitDir, "commondir");
    const commonDir = NodeFS.existsSync(commonFile)
      ? real(NodePath.resolve(gitDir, NodeFS.readFileSync(commonFile, "utf8").trim()))
      : real(gitDir);
    return { type: "linked-worktree", commonDir, canonical: NodePath.dirname(commonDir) };
  } catch {
    return null;
  }
};

const rootCommits = (dir: string): string | null =>
  git(dir, ["rev-list", "--max-parents=0", "HEAD"])?.trim().split("\n").toSorted().join(",") ||
  null;

/** The declared integration ref wins; otherwise the remote's default branch. Never assumed to be main. */
const resolveIntegrationRef = (dir: string, declared?: string | undefined): string | null => {
  if (declared !== undefined && declared !== "") {
    return git(dir, ["rev-parse", "--verify", "--quiet", `${declared}^{commit}`]) === null
      ? null
      : declared;
  }
  const head = git(dir, ["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"])?.trim();
  return head ? head.replace(/^refs\/remotes\//, "") : null;
};

const directorySize = (dir: string): number | null => {
  try {
    const out = NodeChildProcess.execFileSync("du", ["-sk", dir], {
      encoding: "utf8",
      timeout: 30_000,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return Number.parseInt(out.split(/\s/)[0] ?? "", 10) * 1024;
  } catch {
    return null;
  }
};

const lastActivity = (dir: string, structure: ReturnType<typeof gitStructure>): number | null => {
  const log = git(dir, ["log", "-1", "--format=%ct"])?.trim();
  const committed = log ? Number.parseInt(log, 10) * 1000 : null;
  const stamps: Array<number> = committed === null || Number.isNaN(committed) ? [] : [committed];
  try {
    const gitDir = structure?.type === "repository" ? NodePath.join(dir, ".git") : null;
    if (gitDir !== null) stamps.push(NodeFS.statSync(NodePath.join(gitDir, "index")).mtimeMs);
  } catch {
    // No index yet.
  }
  return stamps.length === 0 ? null : Math.max(...stamps);
};

/** Git state for one checkout. Safe on any directory: returns neutral facts when it is not Git. */
export const inspectCheckout = (
  dir: string,
  options: {
    readonly integrationRef?: string | undefined;
    readonly canonicalRepository?: string | null | undefined;
    readonly kind?: DirectoryKind | undefined;
    readonly withSize?: boolean | undefined;
  } = {},
): WorktreeFacts => {
  const path = NodePath.resolve(dir);
  const structure = gitStructure(path);
  const base: WorktreeFacts = {
    path,
    kind: options.kind ?? classifyPlainDirectory(path),
    canonicalRepository: options.canonicalRepository ?? null,
    branch: null,
    head: null,
    locked: false,
    prunable: false,
    trackedChanges: 0,
    untracked: 0,
    significantIgnored: 0,
    unpushedCommits: null,
    pushed: null,
    integrationRef: null,
    integrated: null,
    lastActivityMs: null,
    sizeBytes: options.withSize === false ? null : directorySize(path),
  };
  if (structure === null) return base;
  const branchOut = git(path, ["symbolic-ref", "--quiet", "--short", "HEAD"])?.trim() ?? null;
  const head = git(path, ["rev-parse", "HEAD"])?.trim() ?? null;
  const status = git(
    path,
    ["status", "--porcelain=v1", "--untracked-files=all", "--ignored=matching"],
    60_000,
  );
  let trackedChanges = 0;
  let untracked = 0;
  let significantIgnored = 0;
  for (const line of (status ?? "").split("\n").filter(Boolean)) {
    const code = line.slice(0, 2);
    const file = line.slice(3);
    if (code === "??") untracked += 1;
    else if (code === "!!") {
      const top = file.replace(/\/$/, "").split("/");
      if (!top.some((segment) => REBUILDABLE.has(segment))) significantIgnored += 1;
    } else trackedChanges += 1;
  }
  const unpushedRaw = git(path, ["rev-list", "--count", "HEAD", "--not", "--remotes"])?.trim();
  const unpushedCommits =
    unpushedRaw === undefined || unpushedRaw === "" ? null : Number.parseInt(unpushedRaw, 10);
  const remotes = (git(path, ["branch", "-r", "--contains", "HEAD"]) ?? "").trim();
  const pushed = unpushedCommits === null ? null : remotes !== "" || unpushedCommits === 0;
  const integrationRef = resolveIntegrationRef(path, options.integrationRef);
  let integrated: boolean | null = null;
  if (integrationRef !== null && head !== null) {
    const ancestor = execGitStatus(path, ["merge-base", "--is-ancestor", "HEAD", integrationRef]);
    integrated = ancestor;
  }
  const kind: DirectoryKind =
    options.kind ??
    (structure.type === "linked-worktree" ? "linked-worktree" : "canonical-repository");
  return {
    ...base,
    kind,
    canonicalRepository:
      options.canonicalRepository ??
      (structure.type === "linked-worktree" ? structure.canonical : path),
    branch: branchOut,
    head,
    trackedChanges,
    untracked,
    significantIgnored,
    unpushedCommits,
    pushed,
    integrationRef,
    integrated,
    lastActivityMs: lastActivity(path, structure),
  };
};

const execGitStatus = (cwd: string, args: ReadonlyArray<string>): boolean | null => {
  try {
    NodeChildProcess.execFileSync("git", ["--no-optional-locks", "-C", cwd, ...args], {
      stdio: "ignore",
      timeout: 15_000,
    });
    return true;
  } catch (error) {
    const status = (error as { status?: number }).status;
    return status === 1 ? false : null;
  }
};

/** Non-Git directories are classified by what they hold, not by what they are called. */
export const classifyPlainDirectory = (dir: string): DirectoryKind => {
  let names: Array<string>;
  try {
    names = NodeFS.readdirSync(dir);
  } catch {
    return "directory";
  }
  if (names.some((name) => PROJECT_MARKERS.includes(name))) return "standalone-project";
  const extensions = names.map((name) => NodePath.extname(name).toLowerCase()).filter(Boolean);
  if (extensions.length > 0 && extensions.every((ext) => ARCHIVE_EXTENSIONS.has(ext)))
    return "release-archive";
  if (
    extensions.length > 0 &&
    extensions.filter((ext) => DOCUMENT_EXTENSIONS.has(ext)).length / extensions.length >= 0.8
  )
    return "documents";
  return "directory";
};

export interface RepositoryAudit {
  readonly repository: WorktreeFacts;
  /** Linked worktrees reported by Git itself, wherever they live on disk. */
  readonly worktrees: ReadonlyArray<WorktreeFacts>;
}

/** The canonical repository plus every worktree Git says belongs to it. */
export const auditRepository = (
  repositoryPath: string,
  options: {
    readonly integrationRef?: string | undefined;
    readonly withSize?: boolean | undefined;
  } = {},
): RepositoryAudit => {
  const root = NodePath.resolve(repositoryPath);
  const repository = inspectCheckout(root, {
    ...options,
    kind: "canonical-repository",
    canonicalRepository: root,
  });
  const listing = git(root, ["worktree", "list", "--porcelain"]);
  const entries = listing === null ? [] : parseWorktreePorcelain(listing);
  const worktrees = entries
    .filter((entry) => !entry.bare && real(entry.path) !== real(root))
    .map((entry) => {
      const facts = NodeFS.existsSync(entry.path)
        ? inspectCheckout(entry.path, {
            ...options,
            kind: "linked-worktree",
            canonicalRepository: root,
          })
        : {
            ...inspectCheckout(entry.path, {
              ...options,
              kind: "linked-worktree",
              canonicalRepository: root,
              withSize: false,
            }),
          };
      return {
        ...facts,
        branch: facts.branch ?? entry.branch,
        head: facts.head ?? entry.head,
        locked: entry.locked,
        prunable: entry.prunable,
      };
    });
  return { repository, worktrees };
};

export interface DirectoryAudit {
  readonly scanRoot: string;
  readonly repositories: ReadonlyArray<RepositoryAudit>;
  /** Directories that are not Git-linked to any audited repository, including independent clones. */
  readonly others: ReadonlyArray<WorktreeFacts>;
  /** Worktrees found beside the project but not listed by Git (stale `.git` pointers). */
  readonly unlisted: ReadonlyArray<WorktreeFacts>;
}

/**
 * Audits every immediate child of `scanRoot`. A child that is a clone of an already audited
 * repository (same root commit and remote) is reported as an independent clone, not as a worktree.
 */
export const auditDirectory = (
  scanRoot: string,
  options: {
    readonly withSize?: boolean | undefined;
    readonly integrationRefs?: Readonly<Record<string, string>> | undefined;
  } = {},
): DirectoryAudit => {
  const root = NodePath.resolve(scanRoot);
  const children = NodeFS.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => NodePath.join(root, entry.name));
  const repoDirs = children.filter((dir) => gitStructure(dir)?.type === "repository");
  const repositories = repoDirs.map((dir) =>
    auditRepository(dir, {
      withSize: options.withSize,
      integrationRef: options.integrationRefs?.[dir],
    }),
  );
  const claimed = new Set<string>();
  for (const audit of repositories) {
    claimed.add(real(audit.repository.path));
    for (const worktree of audit.worktrees) claimed.add(real(worktree.path));
  }
  const others: Array<WorktreeFacts> = [];
  const unlisted: Array<WorktreeFacts> = [];
  for (const dir of children) {
    if (claimed.has(real(dir))) continue;
    const structure = gitStructure(dir);
    if (structure?.type === "linked-worktree") {
      unlisted.push(inspectCheckout(dir, { kind: "linked-worktree", withSize: options.withSize }));
      continue;
    }
    if (structure?.type === "repository") continue;
    others.push(inspectCheckout(dir, { withSize: options.withSize }));
  }
  // Repositories sharing a root commit are one project. The one carrying the linked worktrees is
  // canonical; the rest are independent clones of it, so they are never mistaken for worktrees.
  const groups = new Map<string, Array<RepositoryAudit>>();
  for (const audit of repositories) {
    const key = rootCommits(audit.repository.path) ?? `unique:${audit.repository.path}`;
    groups.set(key, [...(groups.get(key) ?? []), audit]);
  }
  const finalRepositories = [...groups.values()].flatMap((group) => {
    const canonical = group.toSorted(
      (left, right) =>
        right.worktrees.length - left.worktrees.length ||
        left.repository.path.length - right.repository.path.length,
    )[0];
    return group.map((audit) =>
      audit === canonical
        ? audit
        : {
            ...audit,
            repository: {
              ...audit.repository,
              kind: "independent-clone" as const,
              canonicalRepository: canonical?.repository.path ?? null,
            },
          },
    );
  });
  return { scanRoot: root, repositories: finalRepositories, others, unlisted };
};
