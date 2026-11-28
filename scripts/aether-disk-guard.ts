// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - Standalone preflight that must run before installs and builds.
// Aether: refuses write-heavy development operations (installs, builds, full
// test suites, packaging) when the target filesystem is nearly full. It only
// measures; it never deletes anything.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const GIB = 1024 ** 3;

export const DISK_GUARD_PROFILES = {
  /** Source edits, focused tests, single-package typechecks. */
  light: 1 * GIB,
  /** Full test suites, single-app builds. */
  heavy: 20 * GIB,
  /** Dependency installs, desktop packaging. */
  install: 30 * GIB,
} as const;
export type DiskGuardProfile = keyof typeof DISK_GUARD_PROFILES;

export interface DiskAssessment {
  readonly path: string;
  readonly freeBytes: number;
  readonly totalBytes: number;
  readonly requiredBytes: number;
  readonly ok: boolean;
  readonly message: string;
}

export function formatBytes(bytes: number): string {
  if (bytes >= GIB) return `${(bytes / GIB).toFixed(1)} GiB`;
  return `${Math.round(bytes / 1024 ** 2)} MiB`;
}

export function assessDiskSpace(input: {
  readonly path: string;
  readonly freeBytes: number;
  readonly totalBytes: number;
  readonly requiredBytes: number;
  readonly operation: string;
}): DiskAssessment {
  const ok = input.freeBytes >= input.requiredBytes;
  const free = formatBytes(input.freeBytes);
  const need = formatBytes(input.requiredBytes);
  const message = ok
    ? `${input.operation}: ${free} free on ${input.path} (needs ${need}).`
    : `${input.operation} refused: only ${free} free on ${input.path}, needs at least ${need}. ` +
      "Free space first, or rerun with --force if you accept the risk. Nothing was deleted.";
  return { ...input, ok, message };
}

/** Free space for an unprivileged user, from the filesystem holding `path`. */
export function measureDiskSpace(path: string): { freeBytes: number; totalBytes: number } {
  const stats = NodeFS.statfsSync(path);
  return { freeBytes: stats.bavail * stats.bsize, totalBytes: stats.blocks * stats.bsize };
}

export function parseDiskGuardArgs(argv: ReadonlyArray<string>): {
  readonly profile: DiskGuardProfile;
  readonly minBytes: number | undefined;
  readonly path: string;
  readonly operation: string;
  readonly force: boolean;
} {
  let profile: DiskGuardProfile = "heavy";
  let minBytes: number | undefined;
  let path = ".";
  let operation = "Operation";
  let force = false;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const next = () => {
      const value = argv[++index];
      if (value === undefined) throw new Error(`${arg} needs a value.`);
      return value;
    };
    if (arg === "--profile") {
      const value = next();
      if (!(value in DISK_GUARD_PROFILES)) {
        throw new Error(`Unknown --profile ${value}. Use light, heavy or install.`);
      }
      profile = value as DiskGuardProfile;
    } else if (arg === "--min-gib") {
      const value = Number(next());
      if (!Number.isFinite(value) || value <= 0) throw new Error("--min-gib must be positive.");
      minBytes = value * GIB;
    } else if (arg === "--path") path = next();
    else if (arg === "--operation") operation = next();
    else if (arg === "--force") force = true;
    else throw new Error(`Unknown argument ${arg}.`);
  }
  return { profile, minBytes, path, operation, force };
}

function main() {
  const args = parseDiskGuardArgs(process.argv.slice(2));
  const path = NodePath.resolve(args.path);
  const measured = measureDiskSpace(path);
  const assessment = assessDiskSpace({
    path,
    ...measured,
    requiredBytes: args.minBytes ?? DISK_GUARD_PROFILES[args.profile],
    operation: args.operation,
  });
  if (assessment.ok) {
    console.log(assessment.message);
    return;
  }
  if (args.force) {
    console.warn(`WARNING (--force): ${assessment.message}`);
    return;
  }
  console.error(assessment.message);
  process.exitCode = 3;
}

if (process.argv[1] && NodeURL.pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
