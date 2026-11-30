import { describe, expect, it } from "vite-plus/test";

import { codexThreadRuntimeParams } from "./CodexAdapterV2.ts";

describe("Codex Browse registration", () => {
  const browse = {
    command: "/home/owner/.local/bin/browse",
    args: ["mcp"],
    env: { HOME: "/home/owner" },
  };

  it("pins the shared Browse server per thread for every Codex account", () => {
    const { config } = codexThreadRuntimeParams({ threadId: null, mcpSession: undefined, browse });
    expect(config["mcp_servers.browse"]).toEqual(browse);
  });

  it("omits Browse when it is not installed", () => {
    const { config } = codexThreadRuntimeParams({
      threadId: null,
      mcpSession: undefined,
      browse: null,
    });
    expect(config["mcp_servers.browse"]).toBeUndefined();
  });
});
