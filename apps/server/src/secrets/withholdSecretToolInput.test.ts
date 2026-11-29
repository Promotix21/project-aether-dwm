import { describe, expect, it } from "vite-plus/test";

import { WITHHELD_SECRET_INPUT, withholdSecretToolInput } from "./withholdSecretToolInput.ts";

const input = { label: "PIN", reason: "Unlocks the phone.", value: "482916" };

describe("withholdSecretToolInput", () => {
  it.each([
    "request_secret",
    "mcp__t3-code__request_secret",
    "t3-code-direct.request_secret",
    "t3-code.request_secret",
  ])("withholds the pasted value of %s", (toolName) => {
    const result = withholdSecretToolInput(toolName, input) as typeof input;
    expect(result).toEqual({ ...input, value: WITHHELD_SECRET_INPUT });
    expect(JSON.stringify(result)).not.toContain("482916");
    expect(input.value).toBe("482916");
  });

  it("withholds it when the call goes through the deferred tool_call wrapper", () => {
    const wrapped = { name: "request_secret", arguments: input };
    const result = withholdSecretToolInput("t3-code-direct.tool_call", wrapped);
    expect(result).toEqual({
      name: "request_secret",
      arguments: { ...input, value: WITHHELD_SECRET_INPUT },
    });
    expect(JSON.stringify(result)).not.toContain("482916");
  });

  it("leaves other tools, and a card request without a value, as they are", () => {
    const other = { value: "keep me" };
    expect(withholdSecretToolInput("apply_patch", other)).toBe(other);
    expect(
      withholdSecretToolInput("t3.tool_call", { name: "html_render", arguments: other }),
    ).toEqual({
      name: "html_render",
      arguments: other,
    });
    const card = { label: "Token", reason: "API" };
    expect(withholdSecretToolInput("request_secret", card)).toBe(card);
    expect(withholdSecretToolInput("not_request_secret_tool", other)).toBe(other);
  });

  it("is idempotent and tolerates odd input", () => {
    const once = withholdSecretToolInput("request_secret", input);
    expect(withholdSecretToolInput("request_secret", once)).toBe(once);
    expect(withholdSecretToolInput("request_secret", null)).toBeNull();
    expect(withholdSecretToolInput(null, input)).toBe(input);
    expect(withholdSecretToolInput("request_secret", "text")).toBe("text");
  });
});
