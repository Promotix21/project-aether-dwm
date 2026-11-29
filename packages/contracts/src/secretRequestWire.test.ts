import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import { OrchestrationV2TurnItemJson } from "./orchestrationV2.ts";
import { OrchestratorMcpRequestSecretInput } from "./orchestratorMcp.ts";
import { SecretRequestAnswerInput } from "./secretRequest.ts";

const base = {
  id: "turn-item:secret-request:1",
  threadId: "thread-1",
  runId: "run-1",
  nodeId: "node-1",
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  ordinal: 1,
  status: "completed",
  title: "Token",
  startedAt: "2026-11-29T00:00:00.000Z",
  completedAt: "2026-11-29T00:00:01.000Z",
  updatedAt: "2026-11-29T00:00:01.000Z",
  type: "secret_request",
  label: "Token",
  reason: "API access",
  secretStatus: "saved",
};

const decodeItem = Schema.decodeUnknownSync(OrchestrationV2TurnItemJson);

describe("secret request wire contract", () => {
  it("keeps a revoked card on a status every client already decodes", () => {
    const item = decodeItem({ ...base, revoked: true, lifetime: "run", ttlMinutes: 30 });
    expect(item).toMatchObject({ secretStatus: "saved", revoked: true, lifetime: "run" });
    // Cards saved before revoking existed decode unchanged.
    expect(decodeItem(base)).toMatchObject({ secretStatus: "saved" });
    expect(() => decodeItem({ ...base, secretStatus: "revoked" })).toThrow();
  });

  it("bounds ttlMinutes to one minute through 24 hours", () => {
    const decode = Schema.decodeUnknownSync(OrchestratorMcpRequestSecretInput);
    const card = { label: "Token", reason: "API access" };
    expect(decode({ ...card, ttlMinutes: 1 }).ttlMinutes).toBe(1);
    expect(decode({ ...card, ttlMinutes: 1440, lifetime: "run" })).toMatchObject({
      ttlMinutes: 1440,
      lifetime: "run",
    });
    for (const ttlMinutes of [0, 1441, 1.5, -5]) {
      expect(() => decode({ ...card, ttlMinutes })).toThrow();
    }
    expect(() => decode({ ...card, lifetime: "forever" })).toThrow();
  });

  it("accepts a revoke answer for a card", () => {
    const decode = Schema.decodeUnknownSync(SecretRequestAnswerInput);
    expect(decode({ threadId: "t", turnItemId: "i", answer: { type: "revoke" } }).answer).toEqual({
      type: "revoke",
    });
  });
});
