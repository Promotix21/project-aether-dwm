import { describe, expect, it } from "vite-plus/test";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts";

import { buildContinuationPacket } from "./contextRefresh.ts";

const base = (ordinal: number, runId: string) => ({
  id: `item-${ordinal}`,
  threadId: "thread",
  runId,
  nodeId: null,
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  ordinal,
  status: "completed",
});

const item = (value: Record<string, unknown>) => value as unknown as OrchestrationV2TurnItem;

const items: ReadonlyArray<OrchestrationV2TurnItem> = [
  item({
    ...base(1, "r1"),
    type: "user_message",
    messageId: "m1",
    text: "Build the invoice export feature",
  }),
  item({ ...base(2, "r1"), type: "assistant_message", messageId: "a1", text: "Plan drafted." }),
  item({ ...base(3, "r2"), type: "user_message", messageId: "m2", text: "/compact" }),
  item({
    ...base(4, "r2"),
    type: "user_message",
    messageId: "m3",
    text: "Never touch the billing tables",
  }),
  item({ ...base(5, "r2"), type: "file_change", fileName: "src/export.ts" }),
  item({ ...base(6, "r2"), type: "command_execution", input: "pnpm test export", exitCode: 1 }),
  item({
    ...base(7, "r2"),
    type: "todo_list",
    planId: "p",
    steps: [
      { id: "1", text: "CSV writer", status: "completed" },
      { id: "2", text: "Wire the download route", status: "pending" },
    ],
  }),
  item({
    ...base(8, "r2"),
    type: "assistant_message",
    messageId: "a2",
    text: "Tests fail on the route.",
  }),
];

const input = {
  items,
  cwd: "/work/app",
  branch: "feat/export",
  worktreePath: null,
  previous: { provider: "claude", model: "sonnet", usedTokens: 130_000, maxTokens: 200_000 },
};

describe("buildContinuationPacket", () => {
  it("keeps the objective, latest instructions, open work, edited files and failing checks", () => {
    const { text, turnCount, omitted } = buildContinuationPacket(input);
    expect(text).toContain("Build the invoice export feature");
    expect(text).toContain("Never touch the billing tables");
    expect(text).not.toContain("/compact");
    expect(text).toContain("[pending] Wire the download route");
    expect(text).not.toContain("CSV writer");
    expect(text).toContain("src/export.ts");
    expect(text).toContain("FAILED (exit 1): pnpm test export");
    expect(text).toContain("Tests fail on the route.");
    expect(text).toContain("branch feat/export");
    expect(text).toContain("130,000 of 200,000 tokens");
    expect(text).toContain("not lossless");
    expect(turnCount).toBe(2);
    expect(omitted).toEqual([]);
  });

  it("is deterministic and bounded, and says what it cut", () => {
    const long = item({
      ...base(1, "r1"),
      type: "user_message",
      messageId: "m",
      text: "x".repeat(50_000),
    });
    const a = buildContinuationPacket({
      ...input,
      items: [long, ...items.slice(1)],
      budgetChars: 2_000,
    });
    const b = buildContinuationPacket({
      ...input,
      items: [long, ...items.slice(1)],
      budgetChars: 2_000,
    });
    expect(a.text).toBe(b.text);
    expect(a.text.length).toBeLessThanOrEqual(2_600);
    expect(a.omitted.length).toBeGreaterThan(0);
    expect(a.text).toContain("left out:");
  });

  it("flags a missing objective instead of implying completeness", () => {
    const { text, omitted } = buildContinuationPacket({ ...input, items: [] });
    expect(omitted).toContain("original objective");
    expect(text).toContain("left out: original objective");
  });
});
