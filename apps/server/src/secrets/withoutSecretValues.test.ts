import { afterEach, describe, expect, it } from "vite-plus/test";

import { clearSecretLiterals, registerSecretLiteral } from "./secretLiterals.ts";
import { WITHHELD_SECRET_INPUT } from "./withholdSecretToolInput.ts";
import { withoutSecretValues } from "./withoutSecretValues.ts";

afterEach(clearSecretLiterals);

const toolItem = (toolName: string, input: unknown, output?: unknown) =>
  ({
    type: "turn-item.updated",
    threadId: "thread-1",
    payload: { type: "dynamic_tool", toolName, input, ...(output === undefined ? {} : { output }) },
  }) as never;

describe("withoutSecretValues", () => {
  it("withholds a pasted request_secret value before the event is stored", () => {
    const event = toolItem("t3-code.request_secret", { label: "PIN", value: "482916" });
    const { events } = withoutSecretValues({ events: [event] });
    const stored = JSON.stringify(events);
    expect(stored).not.toContain("482916");
    expect(stored).toContain(WITHHELD_SECRET_INPUT);
  });

  it("redacts a registered value that a tool printed", () => {
    registerSecretLiteral("a", "demo-reviewer-pass-77", Number.MAX_SAFE_INTEGER, 0);
    const event = toolItem("shell", { cmd: "echo" }, "login ok: demo-reviewer-pass-77");
    const { events } = withoutSecretValues({ events: [event] });
    expect(JSON.stringify(events)).not.toContain("demo-reviewer-pass-77");
  });

  it("returns the same input object when nothing needed changing", () => {
    const input = { events: [toolItem("shell", { cmd: "ls" }, "file.txt")] };
    expect(withoutSecretValues(input)).toBe(input);
  });

  it("keeps unrelated events in the batch untouched", () => {
    registerSecretLiteral("a", "demo-reviewer-pass-77", Number.MAX_SAFE_INTEGER, 0);
    const clean = toolItem("shell", { cmd: "ls" }, "file.txt");
    const dirty = toolItem("shell", { cmd: "cat" }, "demo-reviewer-pass-77");
    const { events } = withoutSecretValues({ events: [clean, dirty] });
    expect(events[0]).toBe(clean);
    expect(events[1]).not.toBe(dirty);
  });
});
