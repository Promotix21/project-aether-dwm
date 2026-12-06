import { describe, expect, it } from "vite-plus/test";

import { analyzeRollout, maskEmail } from "./aether-codex-usage-report.ts";

const line = (type: string, payload: Record<string, unknown>) => JSON.stringify({ type, payload });
const usage = (input: number, cached: number, output: number) => ({
  input_tokens: input,
  cached_input_tokens: cached,
  output_tokens: output,
  reasoning_output_tokens: 1,
  total_tokens: input + output,
});
const tokenCount = (last: number, five: number, week: number) =>
  line("event_msg", {
    type: "token_count",
    info: { last_token_usage: { input_tokens: last }, model_context_window: 475000 },
    rate_limits: {
      primary: { used_percent: five, window_minutes: 300 },
      secondary: { used_percent: week, window_minutes: 10080 },
    },
  });

describe("analyzeRollout", () => {
  it("counts each response once and never sums cumulative counters", () => {
    const report = analyzeRollout("rollout-2026-12-05T00-00-00-x.jsonl", [
      line("session_meta", { originator: "T3 Code", cwd: "/a/b/project" }),
      line("turn_context", { turn_id: "t1", model: "gpt-6.2-sol", effort: "medium" }),
      line("event_msg", {
        type: "thread_settings_applied",
        thread_settings: { service_tier: "default" },
      }),
      line("token_usage_record", { response_id: "r1", turn_id: "t1", usage: usage(1000, 600, 50) }),
      tokenCount(1000, 1, 70),
      // A replayed record for the same response, and a cumulative thread total, must not add again.
      line("token_usage_record", { response_id: "r1", turn_id: "t1", usage: usage(1000, 600, 50) }),
      line("token_usage_record", {
        response_id: "r2",
        turn_id: "t1",
        usage: usage(1500, 1000, 70),
      }),
      tokenCount(1500, 3, 71),
      line("response_item", { type: "custom_tool_call", name: "x" }),
      "not json",
    ]);
    expect(report).toMatchObject({
      originator: "T3 Code",
      cwd: "project",
      models: ["gpt-6.2-sol"],
      efforts: ["medium"],
      serviceTiers: ["default"],
      requests: 2,
      turns: 1,
      toolCalls: 1,
      maxContextTokens: 1500,
      contextWindow: 475000,
      totals: { uncachedInput: 900, cachedInput: 1600, output: 120, reasoning: 2 },
      fiveHourPercent: { first: 1, last: 3 },
      weeklyPercent: { first: 70, last: 71 },
    });
  });

  it("reports nothing for a rollout without token usage and masks identities", () => {
    expect(analyzeRollout("r.jsonl", [line("session_meta", {})])).toBeUndefined();
    expect(maskEmail("someone@example.com")).toBe("so***@example.com");
    expect(maskEmail(undefined)).toBe("unavailable");
  });
});
