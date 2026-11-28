import type { ProviderFallbackSettings, ServerProvider } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { fallbackTrigger, modelBilling, planProviderFallback } from "./ProviderFallbackPolicy.ts";

// Shapes mirror the live provider snapshots recorded in docs/PROVIDER_CAPABILITIES.md.
const provider = (overrides: Partial<ServerProvider> & Pick<ServerProvider, "instanceId">) =>
  ({
    displayName: overrides.instanceId,
    driver: overrides.instanceId,
    enabled: true,
    installed: true,
    version: "1",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-11-28T00:00:00.000Z",
    models: [],
    slashCommands: [],
    skills: [],
    ...overrides,
  }) as unknown as ServerProvider;
const model = (slug: string, extra: Record<string, unknown> = {}) => ({
  slug,
  name: slug,
  isCustom: false,
  capabilities: null,
  ...extra,
});

const codex = provider({
  instanceId: "codex" as ServerProvider["instanceId"],
  auth: { status: "authenticated", type: "chatgpt", label: "ChatGPT Plus Subscription" },
  models: [model("gpt-6-luna", { isDefault: true })],
} as never);
const claude = provider({
  instanceId: "claudeAgent" as ServerProvider["instanceId"],
  auth: { status: "authenticated", type: "Claude Pro", label: "Claude Pro Subscription" },
  models: [model("claude-haiku-5-5"), model("claude-sonnet-5-5", { isDefault: true })],
} as never);
const antigravity = provider({
  instanceId: "antigravity" as ServerProvider["instanceId"],
  status: "warning",
  auth: { status: "unauthenticated" },
  models: [model("gemini-4-hydrogen-high")],
} as never);
const opencode = provider({
  instanceId: "opencode" as ServerProvider["instanceId"],
  auth: { status: "authenticated", type: "opencode" },
  models: [
    model("opencode/beam-free", { subProvider: "OpenCode", billing: "free" }),
    model("google-vertex/claude-fable-5@default", { subProvider: "Vertex", billing: "usage" }),
    model("opencode/big-pickle", { subProvider: "OpenCode", billing: "unknown" }),
  ],
} as never);
const providers = [codex, claude, antigravity, opencode];

const settings = (overrides: Partial<ProviderFallbackSettings> = {}): ProviderFallbackSettings => ({
  mode: "auto",
  chain: [
    { instanceId: "claudeAgent", model: "claude-haiku-5-5" },
    { instanceId: "antigravity", model: "gemini-4-hydrogen-high" },
    { instanceId: "opencode", model: "opencode/beam-free" },
  ],
  freeModelsOnly: false,
  ...overrides,
});
const failed = { instanceId: "codex", model: "gpt-6-luna" };

describe("fallbackTrigger", () => {
  it("moves on usage limits and on errors from a provider that is no longer ready", () => {
    expect(fallbackTrigger({ failureClass: "usage_limit", failedProvider: codex })).toBe(
      "usage_limit",
    );
    expect(
      fallbackTrigger({ failureClass: "transport_error", failedProvider: { status: "error" } }),
    ).toBe("provider_unavailable");
    expect(fallbackTrigger({ failureClass: "transport_error", failedProvider: codex })).toBeNull();
    expect(
      fallbackTrigger({ failureClass: "validation_error", failedProvider: undefined }),
    ).toBeNull();
  });
});

describe("modelBilling", () => {
  it("prefers the adapter's classification, including an explicit unknown", () => {
    expect(modelBilling(opencode, "opencode/beam-free")).toBe("free");
    expect(modelBilling(opencode, "google-vertex/claude-fable-5@default")).toBe("usage");
    expect(modelBilling(opencode, "opencode/big-pickle")).toBe("unknown");
  });

  it("treats signed-in plans as subscription and API keys or custom endpoints as not free", () => {
    expect(modelBilling(codex, "gpt-6-luna")).toBe("subscription");
    expect(modelBilling(claude, "claude-haiku-5-5")).toBe("subscription");
    expect(
      modelBilling({ auth: { status: "authenticated", type: "apiKey" }, models: [] }, "x"),
    ).toBe("usage");
    expect(
      modelBilling(
        {
          auth: { status: "authenticated", type: "chatgpt", endpoint: "https://proxy" },
          models: [],
        },
        "x",
      ),
    ).toBe("unknown");
  });
});

describe("planProviderFallback", () => {
  it("auto mode picks the first eligible configured target, skipping unready providers", () => {
    const plan = planProviderFallback({
      trigger: "usage_limit",
      failed,
      settings: settings(),
      providers,
      attemptedInstanceIds: new Set(),
    });
    expect(plan.next).toEqual({ instanceId: "claudeAgent", model: "claude-haiku-5-5" });
    expect(plan.candidates.find((c) => c.target.instanceId === "antigravity")?.ineligible).toBe(
      "provider-not-ready",
    );
  });

  it("never retries a provider that already failed in this episode, so it cannot loop", () => {
    const plan = planProviderFallback({
      trigger: "usage_limit",
      failed: { instanceId: "claudeAgent", model: "claude-haiku-5-5" },
      settings: settings(),
      providers,
      attemptedInstanceIds: new Set(["codex", "claudeAgent"]),
    });
    expect(plan.next).toEqual({ instanceId: "opencode", model: "opencode/beam-free" });
    const exhausted = planProviderFallback({
      trigger: "usage_limit",
      failed: { instanceId: "opencode", model: "opencode/beam-free" },
      settings: settings(),
      providers,
      attemptedInstanceIds: new Set(["codex", "claudeAgent", "opencode"]),
    });
    expect(exhausted.next).toBeNull();
  });

  it("Free Models Only rejects subscription, usage-billed and unknown models", () => {
    const plan = planProviderFallback({
      trigger: "usage_limit",
      failed,
      settings: settings({
        freeModelsOnly: true,
        chain: [
          { instanceId: "claudeAgent", model: "claude-haiku-5-5" },
          { instanceId: "opencode", model: "google-vertex/claude-fable-5@default" },
          { instanceId: "opencode", model: "opencode/big-pickle" },
          { instanceId: "opencode", model: "opencode/beam-free" },
        ],
      }),
      providers,
      attemptedInstanceIds: new Set(),
    });
    expect(plan.candidates.slice(0, 3).map((c) => c.ineligible)).toEqual([
      "not-free",
      "not-free",
      "not-free",
    ]);
    expect(plan.next).toEqual({ instanceId: "opencode", model: "opencode/beam-free" });
  });

  it("ask and wait modes never choose on their own but still list labelled options", () => {
    for (const mode of ["ask", "wait"] as const) {
      const plan = planProviderFallback({
        trigger: "usage_limit",
        failed,
        settings: settings({ mode, chain: [] }),
        providers,
        attemptedInstanceIds: new Set(),
      });
      expect(plan.next).toBeNull();
      expect(plan.candidates.map((c) => [c.target.instanceId, c.billing, c.ineligible])).toEqual([
        ["codex", "subscription", "failed-provider"],
        ["claudeAgent", "subscription", null],
        ["antigravity", "unknown", "provider-not-ready"],
        ["opencode", "free", null],
      ]);
    }
  });

  it("rejects a configured model the provider no longer lists", () => {
    const plan = planProviderFallback({
      trigger: "provider_unavailable",
      failed,
      settings: settings({ chain: [{ instanceId: "claudeAgent", model: "claude-retired" }] }),
      providers,
      attemptedInstanceIds: new Set(),
    });
    expect(plan.candidates[0]?.ineligible).toBe("model-missing");
    expect(plan.next).toBeNull();
  });
});
