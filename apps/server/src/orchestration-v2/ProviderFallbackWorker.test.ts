import {
  ProviderFallbackSettings,
  type OrchestrationV2ThreadProjection,
  type ThreadId,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { fallbackCommands, fallbackEpisode } from "./ProviderFallbackWorker.ts";

// SIMULATION: structured provider failures shaped like the ProviderEventIngestor's error
// items. No provider quota is consumed; real usage-limit enforcement is tested separately.
type Projection = Pick<OrchestrationV2ThreadProjection, "runs" | "turnItems">;
const run = (ordinal: number, instanceId: string, status: string) => ({
  id: `run-${ordinal}`,
  ordinal,
  providerInstanceId: instanceId,
  modelSelection: { instanceId, model: `${instanceId}-model` },
  status,
});
const failure = (ordinal: number, cls: string) => ({
  type: "error",
  runId: `run-${ordinal}`,
  failure: { class: cls, message: `${cls} on run ${ordinal}`, code: null, retryable: false },
});
const projection = (runs: Array<unknown>, turnItems: Array<unknown>) =>
  ({ runs, turnItems }) as unknown as Projection;

describe("fallbackEpisode", () => {
  it("opens an episode when the latest run failed on a usage limit", () => {
    const episode = fallbackEpisode(
      projection(
        [run(1, "codex", "completed"), run(2, "codex", "failed")],
        [failure(2, "usage_limit")],
      ),
    );
    expect(episode?.failed).toEqual({ instanceId: "codex", model: "codex-model" });
    expect(episode?.failureClass).toBe("usage_limit");
    expect([...(episode?.attemptedInstanceIds ?? [])]).toEqual(["codex"]);
  });

  it("collects every provider that failed back to back, and stops at the last success", () => {
    const episode = fallbackEpisode(
      projection(
        [
          run(1, "opencode", "failed"),
          run(2, "codex", "completed"),
          run(3, "codex", "failed"),
          run(4, "claudeAgent", "failed"),
        ],
        [failure(1, "usage_limit"), failure(3, "usage_limit"), failure(4, "transport_error")],
      ),
    );
    expect([...(episode?.attemptedInstanceIds ?? [])].toSorted()).toEqual(["claudeAgent", "codex"]);
  });

  it("ignores completed runs and failures fallback must not handle", () => {
    expect(fallbackEpisode(projection([run(1, "codex", "completed")], []))).toBeNull();
    expect(
      fallbackEpisode(projection([run(1, "codex", "failed")], [failure(1, "validation_error")])),
    ).toBeNull();
    expect(
      fallbackEpisode(projection([run(1, "codex", "failed")], [failure(1, "permission_error")])),
    ).toBeNull();
  });
});

describe("fallbackCommands", () => {
  it("switches and continues with ids derived from the failed run, so repeats are no-ops", () => {
    const episode = fallbackEpisode(
      projection([run(7, "codex", "failed")], [failure(7, "usage_limit")]),
    )!;
    const threadId = "thread-1" as ThreadId;
    const target = { instanceId: "opencode", model: "opencode/beam-free" };
    const [switchCommand, continueCommand] = fallbackCommands({
      threadId,
      episode,
      target,
      reason: "usage_limit",
    });
    expect(switchCommand).toMatchObject({
      type: "provider.switch",
      threadId,
      modelSelection: target,
      commandId: "provider-fallback-switch:run-7:opencode",
    });
    expect(continueCommand).toMatchObject({
      type: "message.dispatch",
      commandId: "provider-fallback-continue:run-7:opencode",
      createdBy: "agent",
      creationSource: "server",
    });
    expect((continueCommand as { text: string }).text).toContain("codex) reached its usage limit");
    expect((continueCommand as { text: string }).text).toContain(
      "Check the workspace and git state",
    );
    expect(fallbackCommands({ threadId, episode, target, reason: "usage_limit" })).toEqual([
      switchCommand,
      continueCommand,
    ]);
  });

  it("switches with the entry's reasoning effort, and with none when the entry has none", () => {
    const episode = fallbackEpisode(
      projection([run(7, "codex", "failed")], [failure(7, "usage_limit")]),
    )!;
    const threadId = "thread-1" as ThreadId;
    const withEffort = {
      instanceId: "claudeAgent",
      model: "claude-sonnet-5-5",
      options: [{ id: "effort", value: "medium" }],
    };
    const [switched] = fallbackCommands({
      threadId,
      episode,
      target: withEffort,
      reason: "usage_limit",
    });
    expect((switched as { modelSelection: unknown }).modelSelection).toEqual(withEffort);
    const [plain] = fallbackCommands({
      threadId,
      episode,
      target: { instanceId: "opencode", model: "opencode/beam-free" },
      reason: "usage_limit",
    });
    expect((plain as { modelSelection: object }).modelSelection).not.toHaveProperty("options");
  });
});

describe("ProviderFallbackSettings", () => {
  it("decodes chains saved before per-entry effort existed, and entries that carry one", () => {
    const decode = Schema.decodeUnknownSync(ProviderFallbackSettings);
    expect(
      decode({ mode: "auto", chain: [{ instanceId: "codex", model: "gpt-6-astra" }] }).chain,
    ).toEqual([{ instanceId: "codex", model: "gpt-6-astra" }]);
    expect(
      decode({
        chain: [
          {
            instanceId: "codex",
            model: "gpt-6-astra",
            options: [{ id: "reasoningEffort", value: "high" }],
          },
        ],
      }).chain[0]?.options,
    ).toEqual([{ id: "reasoningEffort", value: "high" }]);
  });
});
