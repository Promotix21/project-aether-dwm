import { describe, expect, it } from "vite-plus/test";

import {
  contextLevel,
  contextMeasurement,
  decideContextWarning,
  normalizeContextThresholds,
  subscriptionRows,
  type ContextLevel,
} from "./contextMonitor.logic";

const t = normalizeContextThresholds(undefined);

describe("contextLevel", () => {
  it("uses the suggested defaults", () => {
    expect([0, 39, 40, 59, 60, 79, 80, 100].map((p) => contextLevel(p, t))).toEqual([
      "normal",
      "normal",
      "awareness",
      "awareness",
      "refresh",
      "refresh",
      "strong",
      "strong",
    ]);
  });
  it("honours custom thresholds and orders crossed ones", () => {
    const custom = normalizeContextThresholds({ awareness: 70, refresh: 30, strong: 50 });
    expect(custom).toEqual({ awareness: 30, refresh: 50, strong: 70 });
    expect(contextLevel(55, custom)).toBe("refresh");
    expect(contextLevel(null, custom)).toBe("normal");
  });
});

describe("decideContextWarning", () => {
  const run = (steps: ReadonlyArray<readonly [string, ContextLevel]>, enabled = true) => {
    let previous: Parameters<typeof decideContextWarning>[0]["previous"];
    return steps.map(([sessionKey, level]) => {
      const result = decideContextWarning({ previous, sessionKey, level, enabled });
      previous = result.next;
      return result.warn;
    });
  };
  it("warns once per threshold, not on every update", () => {
    expect(
      run([
        ["s1", "normal"],
        ["s1", "awareness"],
        ["s1", "awareness"],
        ["s1", "refresh"],
        ["s1", "refresh"],
        ["s1", "strong"],
        ["s1", "strong"],
      ]),
    ).toEqual([null, "awareness", null, "refresh", null, "strong", null]);
  });
  it("re-arms after compaction lowers the level", () => {
    expect(
      run([
        ["s1", "strong"],
        ["s1", "normal"],
        ["s1", "awareness"],
      ]),
    ).toEqual(["strong", null, "awareness"]);
  });
  it("starts over for a new native session", () => {
    expect(
      run([
        ["s1", "strong"],
        ["s2", "normal"],
        ["s2", "awareness"],
      ]),
    ).toEqual(["strong", null, "awareness"]);
  });
  it("stays silent when disabled and never warns for normal", () => {
    expect(run([["s1", "strong"]], false)).toEqual([null]);
    expect(run([["s1", "normal"]])).toEqual([null]);
  });
});

describe("contextMeasurement", () => {
  const snapshot = { usedTokens: 10, maxTokens: 100, updatedAt: "2026-01-01T00:00:00.000Z" };
  const base = { driver: "claudeAgent", snapshot, workStartedAt: null, isWorking: false };
  it("separates measured, stale, partial, missing and unsupported", () => {
    expect(contextMeasurement(base)).toBe("measured");
    expect(
      contextMeasurement({ ...base, isWorking: true, workStartedAt: "2026-01-01T00:05:00.000Z" }),
    ).toBe("stale");
    expect(contextMeasurement({ ...base, snapshot: { ...snapshot, maxTokens: null } })).toBe(
      "no-capacity",
    );
    expect(contextMeasurement({ ...base, snapshot: null })).toBe("unavailable");
    expect(contextMeasurement({ ...base, driver: "antigravity" })).toBe("unsupported");
  });
});

describe("subscriptionRows", () => {
  it("orders session before weekly and invents nothing", () => {
    const { rows } = subscriptionRows({
      checkedAt: "2026-01-01T00:00:00.000Z",
      windows: [
        { id: "w", kind: "weekly", label: "Weekly", usedPercent: 30 },
        {
          id: "s",
          kind: "session",
          label: "Session",
          usedPercent: 85.4,
          resetsAt: "2026-01-01T03:00:00.000Z",
        },
      ],
    });
    expect(rows.map((row) => [row.kind, row.leftPercent])).toEqual([
      ["session", 15],
      ["weekly", 70],
    ]);
    expect(subscriptionRows(undefined).rows).toEqual([]);
    expect(
      subscriptionRows({
        checkedAt: "2026-01-01T00:00:00.000Z",
        windows: [],
        unavailable: { reason: "unsupported" },
      }).rows,
    ).toEqual([]);
  });
});
