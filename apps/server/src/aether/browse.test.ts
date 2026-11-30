// @effect-diagnostics nodeBuiltinImport:off -- the test builds a throwaway home directory on disk.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  T3_CODE_ORCHESTRATION_INSTRUCTIONS,
  t3CodeOrchestrationSections,
  t3OrchestrationSystemPrompt,
} from "@t3tools/provider-core/server/orchestrationInstructions";

import {
  BROWSE_MAX_AUTO_RECONNECTS,
  browseEnvironment,
  browseMcpSpec,
  interpretBrowseStatus,
  locateBrowseBinary,
  makeBrowseSupervisor,
  resolveHostHome,
  type BrowseExec,
  type BrowseExecResult,
} from "./browse.ts";

const READY_JSON = JSON.stringify({
  connected: true,
  relay: { version: "0.1.5", endpoint: "http://127.0.0.1:19988", pid: 1 },
  extension: {
    connected: true,
    browsers: [{ id: "chrome-a", name: "Chrome on host", connected: true, tabs: 1 }],
  },
  tabs: [
    { tab: 7, url: "https://admin.shopify.com/secret?token=abc", title: "Shop", owner: "relay" },
  ],
});
const ok = (stdout: string): BrowseExecResult => ({ code: 0, stdout, stderr: "" });
const unauthorized: BrowseExecResult = {
  code: 1,
  stdout: "",
  stderr: "browse: relay answered 401: Missing or invalid browse relay token",
};

let dir: string;
beforeEach(() => {
  dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "aether-browse-"));
});
afterEach(() => NodeFS.rmSync(dir, { recursive: true, force: true }));

const installBinary = (home: string) => {
  const bin = NodePath.join(home, ".local", "bin");
  NodeFS.mkdirSync(bin, { recursive: true });
  const file = NodePath.join(bin, "browse");
  NodeFS.writeFileSync(file, "#!/bin/sh\n", { mode: 0o755 });
  return file;
};

describe("browse host environment", () => {
  it("pins HOME to the host home whatever HOME the session carries", () => {
    const env = browseEnvironment({ HOME: "/some/profile/home", PATH: "/usr/bin" }, "/home/owner");
    expect(env.HOME).toBe("/home/owner");
    expect(env.PATH).toBe("/usr/bin");
  });

  it("drops state-relocating variables that point outside the host home", () => {
    const env = browseEnvironment(
      {
        XDG_DATA_HOME: "/home/owner/.claude-profile/.local/share",
        XDG_CONFIG_HOME: "/home/owner/.config",
        OPENCODE_BROWSER_HOME: "/elsewhere/browse",
      },
      "/home/owner",
    );
    expect(env.XDG_DATA_HOME).toBe("/home/owner/.claude-profile/.local/share");
    expect(env.XDG_CONFIG_HOME).toBe("/home/owner/.config");
    expect(env.OPENCODE_BROWSER_HOME).toBeUndefined();
  });

  it("does not pass unrelated secrets to the browse process", () => {
    const env = browseEnvironment(
      { ANTHROPIC_API_KEY: "sk-x", GITHUB_TOKEN: "ghp_x", PATH: "/bin" },
      "/home/owner",
    );
    expect(Object.keys(env).sort()).toEqual(["HOME", "PATH"]);
  });

  it("resolves the real user home from the account database, not $HOME", () => {
    const saved = process.env.HOME;
    process.env.HOME = "/tmp/not-the-real-home";
    try {
      expect(resolveHostHome()).toBe(NodeOS.userInfo().homedir);
    } finally {
      process.env.HOME = saved;
    }
  });

  it("finds the installer's binary under the host home and skips xdg-open", () => {
    const file = installBinary(dir);
    expect(locateBrowseBinary({ PATH: "" }, dir)).toBe(file);
    expect(locateBrowseBinary({ PATH: "", AETHER_BROWSE_BIN: "/nope/browse" }, dir)).toBeNull();
    const fakeBin = NodePath.join(dir, "bin");
    NodeFS.mkdirSync(fakeBin);
    NodeFS.symlinkSync("/usr/bin/xdg-open", NodePath.join(fakeBin, "browse"));
    expect(locateBrowseBinary({ PATH: fakeBin }, NodePath.join(dir, "empty"))).toBeNull();
  });

  it("builds the same registration for every provider", () => {
    const file = installBinary(dir);
    const claude = browseMcpSpec({ HOME: "/claude/profile", PATH: "" }, dir);
    const codex = browseMcpSpec({ HOME: "/codex/home", PATH: "" }, dir);
    expect(claude).toEqual(codex);
    expect(claude).toEqual({ command: file, args: ["mcp"], env: { HOME: dir } });
    expect(browseMcpSpec({ PATH: "" }, NodePath.join(dir, "none"))).toBeNull();
  });
});

describe("browse status", () => {
  const input = { hostHome: "/home/owner", now: "2026-11-30T00:00:00.000Z" };

  it("reports ready and never carries tab URLs, titles or tokens", () => {
    const status = interpretBrowseStatus(ok(READY_JSON), input);
    expect(status.state).toBe("ready");
    expect(status.browsers).toEqual(["Chrome on host"]);
    expect(status.tabCount).toBe(1);
    const wire = JSON.stringify(status);
    expect(wire).not.toContain("shopify");
    expect(wire).not.toContain("token=abc");
    expect(wire).not.toContain("Shop");
  });

  it("distinguishes missing install, rejected token, stopped relay and missing Chrome", () => {
    expect(interpretBrowseStatus(null, input).state).toBe("not-installed");
    expect(interpretBrowseStatus(unauthorized, input).state).toBe("error");
    expect(
      interpretBrowseStatus({ code: 1, stdout: "", stderr: "connect ECONNREFUSED" }, input).state,
    ).toBe("relay-stopped");
    expect(
      interpretBrowseStatus(
        ok(
          JSON.stringify({
            connected: false,
            relay: { version: "0.1.5" },
            extension: { browsers: [] },
            tabs: [],
          }),
        ),
        input,
      ).state,
    ).toBe("no-browser");
  });
});

describe("browse supervisor", () => {
  const scripted = (results: ReadonlyArray<BrowseExecResult>) => {
    const calls: string[] = [];
    let index = 0;
    const exec: BrowseExec = async (spec) => {
      calls.push(spec.args.join(" "));
      if (spec.args[0] === "restart") return ok("");
      const result = results[Math.min(index, results.length - 1)]!;
      index += 1;
      return result;
    };
    return { exec, calls };
  };
  const make = (exec: BrowseExec, now: () => number) => {
    installBinary(dir);
    return makeBrowseSupervisor({ env: { PATH: "" }, hostHome: dir, exec, now });
  };

  it("restarts a rejecting relay once and reports ready when it recovers", async () => {
    const { exec, calls } = scripted([unauthorized, ok(READY_JSON)]);
    const status = await make(exec, () => 1_000).status();
    expect(status.state).toBe("ready");
    expect(calls).toEqual(["status --json", "restart", "status --json"]);
    expect(status.reconnectAttempts).toBe(0);
  });

  it("stops automatic reconnects after the bound and flags it for manual action", async () => {
    const { exec, calls } = scripted([unauthorized]);
    let clock = 0;
    const supervisor = make(exec, () => (clock += 60_000));
    let last = await supervisor.status();
    for (let i = 0; i < BROWSE_MAX_AUTO_RECONNECTS + 2; i += 1) last = await supervisor.status();
    expect(calls.filter((call) => call === "restart")).toHaveLength(BROWSE_MAX_AUTO_RECONNECTS);
    expect(last.reconnectExhausted).toBe(true);
  });

  it("never restarts the relay because Chrome is disconnected", async () => {
    const noBrowser = ok(
      JSON.stringify({
        connected: false,
        relay: { version: "0.1.5" },
        extension: { browsers: [] },
        tabs: [],
      }),
    );
    const { exec, calls } = scripted([noBrowser]);
    const status = await make(exec, () => 1_000).status();
    expect(status.state).toBe("no-browser");
    expect(calls).toEqual(["status --json"]);
  });

  it("manual reconnect resets an exhausted budget", async () => {
    const { exec } = scripted([
      unauthorized,
      unauthorized,
      unauthorized,
      unauthorized,
      unauthorized,
      ok(READY_JSON),
    ]);
    let clock = 0;
    const supervisor = make(exec, () => (clock += 60_000));
    for (let i = 0; i < 6; i += 1) await supervisor.status();
    const status = await supervisor.reconnect();
    expect(status.state).toBe("ready");
    expect(status.reconnectExhausted).toBe(false);
  });
});

describe("agent instructions", () => {
  const delivered = {
    "Claude system append / ACP": T3_CODE_ORCHESTRATION_INSTRUCTIONS,
    "Codex additional context": t3CodeOrchestrationSections(true).join("\n\n"),
    "OpenCode system prompt": t3OrchestrationSystemPrompt(true, false) ?? "",
  };

  it.each(Object.entries(delivered))(
    "reaches %s: which browser to use, and no silent fallback",
    (_provider, text) => {
      expect(text).toContain("`browse` MCP tools");
      expect(text).toContain("aether_browse_status");
      expect(text).toContain("never substitute T3 Preview for an authenticated site");
      expect(text).toContain("never read, copy or print cookies");
    },
  );

  it("is withheld when the T3 MCP session is absent, as the other guidance is", () => {
    expect(t3OrchestrationSystemPrompt(false, false)).toBeUndefined();
  });
});
