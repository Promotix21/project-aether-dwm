import { describe, expect, it } from "vite-plus/test";

import { browseCanReconnect, browseTone } from "./browseIndicator.logic";

describe("browse indicator", () => {
  it("is green only when ready, amber when Chrome is missing, red otherwise", () => {
    expect(browseTone("ready")).toBe("ok");
    expect(browseTone("no-browser")).toBe("warn");
    for (const state of ["relay-stopped", "not-installed", "error"] as const) {
      expect(browseTone(state)).toBe("bad");
    }
  });

  it("offers Reconnect for relay faults but not for a Chrome that is simply closed", () => {
    expect(browseCanReconnect("ready")).toBe(false);
    expect(browseCanReconnect("no-browser")).toBe(false);
    expect(browseCanReconnect("relay-stopped")).toBe(true);
    expect(browseCanReconnect("error")).toBe(true);
  });
});
