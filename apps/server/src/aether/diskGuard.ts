// @effect-diagnostics nodeBuiltinImport:off -- statfs and du run below the Effect service boundary.
/**
 * Free-space guard for storage-intensive work (new worktrees, setup/install scripts).
 *
 * Levels follow the owner's thresholds and are checked on the filesystem that will actually
 * receive the data (the nearest existing ancestor of the target path), not on `/` blindly.
 * Each threshold can be changed with an environment variable in gigabytes.
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

const GB = 1024 ** 3;

export type DiskLevel = "ok" | "warning" | "restricted" | "critical";

export interface DiskThresholds {
  /** Below this: warn. */
  readonly warningBytes: number;
  /** Below this: refuse setup/install scripts. */
  readonly restrictBytes: number;
  /** Below this: refuse new worktrees. */
  readonly criticalBytes: number;
}

const envGb = (name: string, fallback: number, env: NodeJS.ProcessEnv): number => {
  const raw = env[name]?.trim();
  if (!raw) return fallback * GB;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value * GB : fallback * GB;
};

export function diskThresholds(env: NodeJS.ProcessEnv = process.env): DiskThresholds {
  return {
    warningBytes: envGb("AETHER_DISK_WARNING_GB", 30, env),
    restrictBytes: envGb("AETHER_DISK_RESTRICT_GB", 20, env),
    criticalBytes: envGb("AETHER_DISK_CRITICAL_GB", 10, env),
  };
}

export function diskLevel(
  freeBytes: number,
  thresholds: DiskThresholds = diskThresholds(),
): DiskLevel {
  if (freeBytes < thresholds.criticalBytes) return "critical";
  if (freeBytes < thresholds.restrictBytes) return "restricted";
  if (freeBytes < thresholds.warningBytes) return "warning";
  return "ok";
}

export interface DiskSpace {
  /** The existing directory that was measured. */
  readonly path: string;
  readonly freeBytes: number;
  readonly totalBytes: number;
  readonly level: DiskLevel;
}

/** Measures the filesystem that holds `target`, walking up to the nearest existing directory. */
export async function diskSpaceAt(
  target: string,
  thresholds: DiskThresholds = diskThresholds(),
): Promise<DiskSpace | null> {
  let current = NodePath.resolve(target);
  for (;;) {
    try {
      const stats = await NodeFSP.statfs(current);
      const freeBytes = Number(stats.bavail) * Number(stats.bsize);
      const totalBytes = Number(stats.blocks) * Number(stats.bsize);
      return { path: current, freeBytes, totalBytes, level: diskLevel(freeBytes, thresholds) };
    } catch {
      const parent = NodePath.dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  }
}

const formatGb = (bytes: number) => `${(bytes / GB).toFixed(1)} GB`;

/**
 * Returns a refusal message when `target`'s filesystem is below the level that blocks `operation`,
 * or null when the operation may proceed (including when space cannot be measured).
 */
export async function lowDiskRefusal(
  target: string,
  operation: "worktree" | "setup-script",
  thresholds: DiskThresholds = diskThresholds(),
): Promise<string | null> {
  const space = await diskSpaceAt(target, thresholds);
  if (space === null) return null;
  const blocked =
    operation === "worktree"
      ? space.freeBytes < thresholds.criticalBytes
      : space.freeBytes < thresholds.restrictBytes;
  if (!blocked) return null;
  const limit = operation === "worktree" ? thresholds.criticalBytes : thresholds.restrictBytes;
  const what = operation === "worktree" ? "a new worktree" : "the project setup script";
  return `Not enough free disk space for ${what}: ${formatGb(space.freeBytes)} free on the drive holding ${space.path}, below the ${formatGb(limit)} safety limit. Free space with Settings → Maintenance → Storage & Cleanup → Scan storage, or move worktrees to a larger drive in Settings → Worktrees → Worktree location.`;
}

/** Size of a directory on its own filesystem (hard links counted once), or null if unknown. */
function directoryBytes(target: string, timeoutMs = 30_000): Promise<number | null> {
  // `du` is absent on Windows; the failed spawn yields null like any unmeasurable folder.
  return new Promise((resolve) => {
    NodeChildProcess.execFile(
      "du",
      ["-skx", target],
      { timeout: timeoutMs, maxBuffer: 1024 * 1024 },
      (_error, stdout) => {
        const kib = Number(String(stdout).trim().split(/\s+/)[0]);
        resolve(Number.isFinite(kib) && String(stdout).trim() !== "" ? kib * 1024 : null);
      },
    );
  });
}

/** Free space per drive and size per Aether storage category, for the Storage panel. */
export async function storageDiskUsage(input: {
  readonly categories: ReadonlyArray<{ readonly label: string; readonly path: string }>;
  readonly volumes: ReadonlyArray<{ readonly label: string; readonly path: string }>;
}) {
  const thresholds = diskThresholds();
  const volumes = (
    await Promise.all(
      input.volumes.map(async (volume) => {
        const space = await diskSpaceAt(volume.path, thresholds);
        return space === null
          ? null
          : {
              label: volume.label,
              path: volume.path,
              freeBytes: space.freeBytes,
              totalBytes: space.totalBytes,
              level: space.level,
            };
      }),
    )
  ).filter((volume) => volume !== null);
  const categories = await Promise.all(
    input.categories.map(async (category) => ({
      label: category.label,
      path: category.path,
      bytes: await directoryBytes(category.path),
    })),
  );
  return { volumes, categories, thresholds };
}
