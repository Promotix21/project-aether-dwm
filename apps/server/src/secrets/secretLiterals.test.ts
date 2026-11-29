import { afterEach, describe, expect, it } from "vite-plus/test";

import {
  MAX_SECRET_LITERALS,
  MIN_SECRET_LITERAL_LENGTH,
  SECRET_LITERAL_PLACEHOLDER,
  clearSecretLiterals,
  pruneSecretLiterals,
  redactSecretLiterals,
  redactSecretLiteralsDeep,
  registerSecretLiteral,
  secretLiteralCount,
} from "./secretLiterals.ts";

const FAR = Number.MAX_SAFE_INTEGER;
const SECRET = "demo-reviewer-pass-77";

afterEach(clearSecretLiterals);

describe("redactSecretLiterals", () => {
  it("replaces the value and its base64, base64url and URL-encoded forms", () => {
    registerSecretLiteral("a", "p@ss/w0rd+value?", FAR, 0);
    const value = "p@ss/w0rd+value?";
    const forms = [
      value,
      Buffer.from(value).toString("base64"),
      Buffer.from(value).toString("base64url"),
      Buffer.from(value).toString("base64").replace(/=+$/, ""),
      encodeURIComponent(value),
    ];
    for (const form of forms) {
      const out = redactSecretLiterals(`before ${form} after`);
      expect(out).toBe(`before ${SECRET_LITERAL_PLACEHOLDER} after`);
    }
  });

  it("leaves everything alone while nothing is registered", () => {
    const text = `plain ${SECRET} text`;
    expect(redactSecretLiterals(text)).toBe(text);
    const value = { a: [text, { b: text }] };
    expect(redactSecretLiteralsDeep(value)).toBe(value);
  });

  it("does not register values too short to match safely", () => {
    registerSecretLiteral("pin", "x".repeat(MIN_SECRET_LITERAL_LENGTH - 1), FAR, 0);
    expect(secretLiteralCount()).toBe(0);
    expect(redactSecretLiterals("xxxxxxx and more")).toBe("xxxxxxx and more");
  });

  it("does not change ordinary text that merely resembles the value's words", () => {
    registerSecretLiteral("a", SECRET, FAR, 0);
    const prose = "Enter the reviewer password for the demo account, then pass the form.";
    expect(redactSecretLiterals(prose)).toBe(prose);
  });

  it("replaces a longer value that contains a shorter one whole", () => {
    registerSecretLiteral("short", "tokenvalue1", FAR, 0);
    registerSecretLiteral("long", "tokenvalue1-extended", FAR, 0);
    expect(redactSecretLiterals("a tokenvalue1-extended b")).toBe(
      `a ${SECRET_LITERAL_PLACEHOLDER} b`,
    );
  });

  it("stops redacting a value once it has expired and been pruned", () => {
    registerSecretLiteral("a", SECRET, 1000, 0);
    expect(redactSecretLiterals(SECRET)).toBe(SECRET_LITERAL_PLACEHOLDER);
    pruneSecretLiterals(1000);
    expect(secretLiteralCount()).toBe(0);
    expect(redactSecretLiterals(SECRET)).toBe(SECRET);
  });

  it("keeps the registry bounded, dropping the soonest-expiring value first", () => {
    for (let index = 0; index < MAX_SECRET_LITERALS + 5; index += 1) {
      registerSecretLiteral(`k${index}`, `secret-value-${index}-xxxx`, 1000 + index, 0);
    }
    expect(secretLiteralCount()).toBe(MAX_SECRET_LITERALS);
    expect(redactSecretLiterals("secret-value-0-xxxx")).toBe("secret-value-0-xxxx");
    expect(redactSecretLiterals("secret-value-68-xxxx")).toBe(SECRET_LITERAL_PLACEHOLDER);
  });
});

describe("redactSecretLiteralsDeep", () => {
  it("redacts nested strings, copying only what changed", () => {
    registerSecretLiteral("a", SECRET, FAR, 0);
    const untouched = { keep: ["fine"] };
    const input = { out: `x ${SECRET}`, list: [`${SECRET}`, 1], untouched };
    const result = redactSecretLiteralsDeep(input);
    expect(result).toEqual({
      out: `x ${SECRET_LITERAL_PLACEHOLDER}`,
      list: [SECRET_LITERAL_PLACEHOLDER, 1],
      untouched,
    });
    expect(result.untouched).toBe(untouched);
    expect(input.out).toContain(SECRET);
  });

  it("passes class instances through", () => {
    registerSecretLiteral("a", SECRET, FAR, 0);
    const instance = new Map([["token", SECRET]]);
    expect(redactSecretLiteralsDeep({ instance }).instance).toBe(instance);
  });

  it("never scans a payload while nothing is registered", () => {
    const payload = {
      get output(): string {
        throw new Error("read while the registry was empty");
      },
    };
    expect(redactSecretLiteralsDeep(payload)).toBe(payload);
    expect(redactSecretLiterals("x".repeat(1_000_000))).toHaveLength(1_000_000);
  });

  it("returns a large clean payload unchanged, with a full registry's scan still bounded", () => {
    for (let index = 0; index < MAX_SECRET_LITERALS + 10; index += 1) {
      registerSecretLiteral(`k${index}`, `secret-value-${index}-${"y".repeat(24)}`, FAR, 0);
    }
    expect(secretLiteralCount()).toBe(MAX_SECRET_LITERALS);
    const line = "ordinary build output line with paths /usr/lib and numbers 12345\n";
    const payload = { output: line.repeat(Math.ceil(1_000_000 / line.length)) };
    expect(redactSecretLiteralsDeep(payload)).toBe(payload);
  });
});
