import { describe, expect, it } from "vite-plus/test";

import {
  assessDiskSpace,
  DISK_GUARD_PROFILES,
  formatBytes,
  measureDiskSpace,
  parseDiskGuardArgs,
} from "./aether-disk-guard.ts";

const GIB = 1024 ** 3;

describe("aether disk guard", () => {
  it("refuses a heavy operation on a nearly full disk and says nothing was deleted", () => {
    const result = assessDiskSpace({
      path: "/",
      freeBytes: 438 * 1024 ** 2,
      totalBytes: 431 * GIB,
      requiredBytes: DISK_GUARD_PROFILES.heavy,
      operation: "Full server test suite",
    });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("only 438 MiB free");
    expect(result.message).toContain("needs at least 20.0 GiB");
    expect(result.message).toContain("Nothing was deleted");
  });

  it("allows an operation exactly at its threshold", () => {
    const result = assessDiskSpace({
      path: "/",
      freeBytes: DISK_GUARD_PROFILES.light,
      totalBytes: 100 * GIB,
      requiredBytes: DISK_GUARD_PROFILES.light,
      operation: "Focused tests",
    });
    expect(result.ok).toBe(true);
  });

  it("parses profiles, explicit thresholds and rejects unknown input", () => {
    expect(parseDiskGuardArgs([])).toMatchObject({ profile: "heavy", force: false, path: "." });
    expect(
      parseDiskGuardArgs(["--profile", "install", "--min-gib", "2.5", "--force"]),
    ).toMatchObject({ profile: "install", minBytes: 2.5 * GIB, force: true });
    expect(() => parseDiskGuardArgs(["--profile", "huge"])).toThrow("Unknown --profile");
    expect(() => parseDiskGuardArgs(["--min-gib", "0"])).toThrow("positive");
    expect(() => parseDiskGuardArgs(["--path"])).toThrow("needs a value");
  });

  it("measures the real filesystem holding this directory", () => {
    const measured = measureDiskSpace(import.meta.dirname);
    expect(measured.totalBytes).toBeGreaterThan(0);
    expect(measured.freeBytes).toBeGreaterThanOrEqual(0);
    expect(measured.freeBytes).toBeLessThanOrEqual(measured.totalBytes);
  });

  it("formats small and large sizes", () => {
    expect(formatBytes(512 * 1024 ** 2)).toBe("512 MiB");
    expect(formatBytes(21.25 * GIB)).toBe("21.3 GiB");
  });
});
