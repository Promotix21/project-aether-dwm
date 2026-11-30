// @effect-diagnostics nodeBuiltinImport:off -- Static scan of this repo's own source files.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { describe, expect, it } from "vite-plus/test";

const providerDir = NodePath.resolve(import.meta.dirname);
const adapterDir = NodePath.resolve(providerDir, "../orchestration-v2/Adapters");

const antigravityFiles = [
  ...NodeFS.readdirSync(NodePath.join(providerDir, "Drivers"))
    .filter((name) => /antigravity/i.test(name) && !name.endsWith(".test.ts"))
    .map((name) => NodePath.join(providerDir, "Drivers", name)),
  ...NodeFS.readdirSync(providerDir)
    .filter(
      (name) => /antigravity/i.test(name) && name.endsWith(".ts") && !name.endsWith(".test.ts"),
    )
    .map((name) => NodePath.join(providerDir, name)),
  NodePath.join(adapterDir, "AntigravityAdapterV2.ts"),
];

describe("Antigravity stays out of quota and subscription monitoring", () => {
  it("scans the Antigravity driver and adapter sources", () => {
    expect(antigravityFiles.length).toBeGreaterThanOrEqual(3);
  });

  it.each(antigravityFiles.map((file) => [NodePath.relative(providerDir, file), file] as const))(
    "%s publishes no usage limits and names no Google quota API",
    (_name, file) => {
      const source = NodeFS.readFileSync(file, "utf8");
      // A passive parse of an error the agent already returned is allowed; requests are not.
      expect(source).not.toMatch(/usageLimits\s*[:=(]/);
      expect(source).not.toMatch(/makeUnavailableUsageLimits|ProviderUsageLimitsUpdate/);
      expect(source).not.toMatch(/retrieveUserQuota|fetchAvailableModels|loadCodeAssist/);
      expect(source).not.toMatch(/v1internal|cloudcode-pa|quotaResetTime|getQuota|fetchQuota/i);
    },
  );
});
