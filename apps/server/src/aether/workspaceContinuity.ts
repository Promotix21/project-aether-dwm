// @effect-diagnostics nodeBuiltinImport:off -- Reads git HEAD files to validate checkout hints on disk.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const ABSOLUTE_PATH = /(?:\/[\w.@+~-]+){3,}/g;
const MAX_CANDIDATES = 3;

/** The branch a checkout is on, read from its HEAD file so no git process is needed. */
export const readCheckoutBranch = (dir: string): string | null => {
  try {
    const dotGit = NodePath.join(dir, ".git");
    const stat = NodeFS.statSync(dotGit);
    let gitDir = dotGit;
    if (stat.isFile()) {
      const pointer = /^gitdir:\s*(.+)$/m.exec(NodeFS.readFileSync(dotGit, "utf8"))?.[1];
      if (!pointer) return null;
      gitDir = NodePath.resolve(dir, pointer.trim());
    }
    const head = NodeFS.readFileSync(NodePath.join(gitDir, "HEAD"), "utf8").trim();
    const ref = /^ref:\s*refs\/heads\/(.+)$/.exec(head)?.[1];
    return ref ?? `detached ${head.slice(0, 12)}`;
  } catch {
    return null;
  }
};

const isCheckout = (dir: string) => {
  try {
    return NodeFS.statSync(NodePath.join(dir, ".git")) !== undefined;
  } catch {
    return false;
  }
};

/**
 * Where the session will run, and any other checkout a continuity record names. Hints come from
 * prose but are only offered after they are validated against the disk, and only as a warning.
 */
export const workspaceContinuityNote = (input: {
  readonly cwd: string;
  readonly threadBranch?: string | null | undefined;
  readonly worktreePath?: string | null | undefined;
  readonly texts: ReadonlyArray<string>;
}): string => {
  const cwd = NodePath.resolve(input.cwd);
  const seen = new Set<string>([cwd]);
  const others: Array<{ path: string; branch: string | null }> = [];
  for (const text of input.texts) {
    for (const match of text.matchAll(ABSOLUTE_PATH)) {
      const candidate = NodePath.resolve(match[0].replace(/[.,;:)]+$/, ""));
      if (seen.has(candidate) || !isCheckout(candidate)) continue;
      seen.add(candidate);
      others.push({ path: candidate, branch: readCheckoutBranch(candidate) });
      if (others.length >= MAX_CANDIDATES) break;
    }
  }
  const here = readCheckoutBranch(cwd);
  const lines = [
    `Workspace of record: this session runs in ${cwd}${here ? ` (checked-out branch: ${here})` : ""}${input.worktreePath ? `; thread worktree: ${input.worktreePath}` : ""}${input.threadBranch ? `; thread branch: ${input.threadBranch}` : ""}.`,
  ];
  for (const other of others)
    lines.push(
      `A continuity record names another checkout: ${other.path}${other.branch ? ` (on branch ${other.branch})` : ""}. Previous work may live there, not in the session directory. Before editing, confirm which checkout the task belongs to (git -C <path> status) and work in that one; do not silently continue in the wrong checkout.`,
    );
  return lines.join("\n");
};
