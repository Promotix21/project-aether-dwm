import { describe, expect, it } from "vite-plus/test";

import { delegationLimits } from "./delegationLimits.ts";
import { diskLevel, diskSpaceAt, diskThresholds, lowDiskRefusal } from "./diskGuard.ts";

const GB = 1024 ** 3;

describe("disk guard", () => {
  it("uses the owner's thresholds and accepts overrides", () => {
    const defaults = diskThresholds({});
    expect(defaults).toEqual({
      warningBytes: 30 * GB,
      restrictBytes: 20 * GB,
      criticalBytes: 10 * GB,
    });
    expect(diskLevel(35 * GB, defaults)).toBe("ok");
    expect(diskLevel(25 * GB, defaults)).toBe("warning");
    expect(diskLevel(15 * GB, defaults)).toBe("restricted");
    expect(diskLevel(5 * GB, defaults)).toBe("critical");
    expect(diskThresholds({ AETHER_DISK_CRITICAL_GB: "4" }).criticalBytes).toBe(4 * GB);
    expect(diskThresholds({ AETHER_DISK_CRITICAL_GB: "nope" }).criticalBytes).toBe(10 * GB);
  });

  it("measures the drive of the nearest existing folder", async () => {
    const space = await diskSpaceAt("/tmp/aether-does-not-exist/deeper/still");
    expect(space?.path).toBe("/tmp");
    expect(space?.totalBytes).toBeGreaterThan(0);
  });

  it("refuses worktrees and setup scripts below their limits only", async () => {
    const tiny = { warningBytes: 3, restrictBytes: 2, criticalBytes: 1 };
    expect(await lowDiskRefusal("/tmp", "worktree", tiny)).toBeNull();
    const huge = { warningBytes: Infinity, restrictBytes: Infinity, criticalBytes: Infinity };
    expect(await lowDiskRefusal("/tmp", "worktree", huge)).toMatch(/new worktree/);
    expect(await lowDiskRefusal("/tmp", "setup-script", huge)).toMatch(/setup script/);
    const restrictedOnly = { warningBytes: Infinity, restrictBytes: Infinity, criticalBytes: 1 };
    expect(await lowDiskRefusal("/tmp", "worktree", restrictedOnly)).toBeNull();
    expect(await lowDiskRefusal("/tmp", "setup-script", restrictedOnly)).not.toBeNull();
  });
});

describe("delegation limits", () => {
  it("defaults to depth 3 and 12 active tasks, configurable by environment", () => {
    expect(delegationLimits({})).toEqual({ maxDepth: 3, maxActive: 12 });
    expect(
      delegationLimits({ AETHER_DELEGATION_MAX_DEPTH: "1", AETHER_DELEGATION_MAX_ACTIVE: "4" }),
    ).toEqual({ maxDepth: 1, maxActive: 4 });
    expect(delegationLimits({ AETHER_DELEGATION_MAX_DEPTH: "0" }).maxDepth).toBe(3);
  });
});
