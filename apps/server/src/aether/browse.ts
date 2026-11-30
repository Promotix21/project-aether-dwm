// @effect-diagnostics nodeBuiltinImport:off globalDate:off -- the relay CLI is spawned and timestamped below the Effect service boundary.
/**
 * Browse health checks and bounded relay recovery. The shared registration spec (host HOME, binary
 * lookup, environment) lives in provider-core so every provider package uses the same one.
 */
import * as NodeChildProcess from "node:child_process";

import type { AetherBrowseStatus } from "@t3tools/contracts";
import {
  browseMcpSpec,
  resolveHostHome,
  type BrowseSpawnSpec,
} from "@t3tools/provider-core/server/browseMcp";

export {
  browseEnvironment,
  browseMcpSpec,
  locateBrowseBinary,
  resolveHostHome,
  type BrowseSpawnSpec,
} from "@t3tools/provider-core/server/browseMcp";

export const BROWSE_MAX_AUTO_RECONNECTS = 3;
const BROWSE_RECONNECT_BACKOFF_MS = [0, 15_000, 45_000] as const;
const PROBE_TIMEOUT_MS = 8_000;
const RESTART_TIMEOUT_MS = 20_000;

export interface BrowseExecResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type BrowseExec = (spec: BrowseSpawnSpec, timeoutMs: number) => Promise<BrowseExecResult>;

const execBrowse: BrowseExec = (spec, timeoutMs) =>
  new Promise((resolve) => {
    NodeChildProcess.execFile(
      spec.command,
      [...spec.args],
      { env: { ...spec.env }, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        const code =
          error === null
            ? 0
            : typeof error.code === "number"
              ? error.code
              : (null as number | null);
        resolve({ code, stdout, stderr: stderr || (error?.message ?? "") });
      },
    );
  });

const str = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

/**
 * Maps `browse status --json` (or its failure) to the wire status. Only counts, browser names and
 * versions are read; tab URLs, titles, tokens and pairing material are never copied.
 */
export function interpretBrowseStatus(
  result: BrowseExecResult | null,
  input: { readonly hostHome: string; readonly now: string },
): Omit<AetherBrowseStatus, "reconnectAttempts" | "reconnectExhausted"> {
  const base = {
    version: null,
    browsers: [],
    tabCount: 0,
    hostHome: input.hostHome,
    checkedAt: input.now,
  } as const;
  if (result === null) {
    return {
      ...base,
      state: "not-installed",
      detail:
        "The OpenCode Browse CLI was not found. Install it (`browse install`) or set AETHER_BROWSE_BIN.",
    };
  }
  const text = result.stdout.trim();
  if (result.code !== 0 || !text.startsWith("{")) {
    const firstLine = (result.stderr || result.stdout).trim().split("\n")[0] ?? "";
    const unauthorized = /401|invalid browse relay token/i.test(firstLine);
    return {
      ...base,
      state: unauthorized ? "error" : "relay-stopped",
      detail: unauthorized
        ? "The Browse relay rejected this account's token; Aether will reconnect it under the host profile."
        : `The Browse relay is not answering${firstLine ? `: ${firstLine.slice(0, 160)}` : "."}`,
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ...base, state: "error", detail: "Browse returned unreadable status output." };
  }
  const root = (parsed ?? {}) as Record<string, unknown>;
  const relay = (root.relay ?? null) as Record<string, unknown> | null;
  const extension = (root.extension ?? {}) as Record<string, unknown>;
  const browserList = Array.isArray(extension.browsers) ? extension.browsers : [];
  const browsers = browserList.flatMap((entry) => {
    const record = (entry ?? {}) as Record<string, unknown>;
    return record.connected === false ? [] : [str(record.name) ?? str(record.id) ?? "browser"];
  });
  const tabCount = Array.isArray(root.tabs) ? root.tabs.length : 0;
  const version = str(relay?.version);
  if (relay === null) {
    return {
      ...base,
      version,
      state: "relay-stopped",
      detail: "The Browse relay is not running; Aether will start it.",
    };
  }
  if (root.connected !== true && browsers.length === 0) {
    return {
      ...base,
      version,
      state: "no-browser",
      detail:
        str(root.nextStep) ??
        "The relay is running but Chrome is not connected. Open Chrome with the Browse extension enabled.",
    };
  }
  return {
    ...base,
    version,
    browsers,
    tabCount,
    state: "ready",
    detail:
      tabCount === 0
        ? "Connected. No tab is open for the agent yet; navigate opens one."
        : `Connected to ${browsers.join(", ")} with ${tabCount} usable tab${tabCount === 1 ? "" : "s"}.`,
  };
}

export interface BrowseSupervisorOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly hostHome?: string;
  readonly exec?: BrowseExec;
  readonly now?: () => number;
}

/**
 * Health checks plus bounded relay recovery. No timers: callers (the UI poll, the agent status
 * tool, session start) drive it, so a closed app never keeps restarting a relay.
 */
export function makeBrowseSupervisor(options: BrowseSupervisorOptions = {}) {
  const env = options.env ?? process.env;
  const exec = options.exec ?? execBrowse;
  const clock = options.now ?? Date.now;
  let attempts = 0;
  let lastAttemptAt = 0;
  let inFlight: Promise<AetherBrowseStatus> | null = null;

  const hostHome = () => options.hostHome ?? resolveHostHome();

  const probeOnce = async (): Promise<AetherBrowseStatus> => {
    const home = hostHome();
    const spec = browseMcpSpec(env, home);
    const now = new Date(clock()).toISOString();
    const interpreted = interpretBrowseStatus(
      spec === null ? null : await exec({ ...spec, args: ["status", "--json"] }, PROBE_TIMEOUT_MS),
      { hostHome: home, now },
    );
    return { ...interpreted, reconnectAttempts: attempts, reconnectExhausted: false };
  };

  const restartRelay = async (): Promise<void> => {
    const spec = browseMcpSpec(env, hostHome());
    if (spec === null) return;
    await exec({ ...spec, args: ["restart"] }, RESTART_TIMEOUT_MS);
  };

  const check = async (input: { readonly recover: boolean }): Promise<AetherBrowseStatus> => {
    let status = await probeOnce();
    if (status.state === "ready" || status.state === "no-browser") {
      // A relay answering means recovery worked; a missing browser is Chrome's side, not ours.
      if (status.state === "ready") attempts = 0;
      return { ...status, reconnectAttempts: attempts };
    }
    const recoverable = status.state === "relay-stopped" || status.state === "error";
    if (!recoverable || !input.recover) {
      return {
        ...status,
        reconnectExhausted: recoverable && attempts >= BROWSE_MAX_AUTO_RECONNECTS,
      };
    }
    const wait =
      BROWSE_RECONNECT_BACKOFF_MS[Math.min(attempts, BROWSE_RECONNECT_BACKOFF_MS.length - 1)]!;
    if (attempts >= BROWSE_MAX_AUTO_RECONNECTS) return { ...status, reconnectExhausted: true };
    if (clock() - lastAttemptAt < wait) return status;
    attempts += 1;
    lastAttemptAt = clock();
    await restartRelay();
    status = await probeOnce();
    if (status.state === "ready") attempts = 0;
    return {
      ...status,
      reconnectAttempts: attempts,
      reconnectExhausted: status.state !== "ready" && attempts >= BROWSE_MAX_AUTO_RECONNECTS,
    };
  };

  const singleFlight = (input: { readonly recover: boolean }) => {
    inFlight ??= check(input).finally(() => {
      inFlight = null;
    });
    return inFlight;
  };

  return {
    /** Health check; recovers a stopped relay within the bounded retry budget. */
    status: () => singleFlight({ recover: true }),
    /** Operator-requested reconnect: resets the budget and restarts the relay once now. */
    reconnect: async (): Promise<AetherBrowseStatus> => {
      attempts = 0;
      lastAttemptAt = 0;
      await restartRelay();
      const status = await probeOnce();
      return status.state === "ready" ? status : singleFlight({ recover: true });
    },
  };
}

export type BrowseSupervisor = ReturnType<typeof makeBrowseSupervisor>;

let shared: BrowseSupervisor | undefined;
/** Process-wide supervisor so every provider and the UI see one retry budget. */
export const sharedBrowseSupervisor = (): BrowseSupervisor => (shared ??= makeBrowseSupervisor());
