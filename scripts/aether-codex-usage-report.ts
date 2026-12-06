#!/usr/bin/env node
/**
 * Sanitized Codex usage report from rollout files; --live adds only account and rate-limit queries.
 * Run: node scripts/aether-codex-usage-report.ts [--since YYYY-MM-DD] [--codex-home DIR] [--json] [--live]
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

export interface UsageTotals {
  uncachedInput: number;
  cachedInput: number;
  output: number;
  reasoning: number;
}

export interface SessionReport {
  readonly file: string;
  readonly originator: string;
  readonly cwd: string;
  readonly models: ReadonlyArray<string>;
  readonly efforts: ReadonlyArray<string>;
  readonly serviceTiers: ReadonlyArray<string>;
  readonly requests: number;
  readonly turns: number;
  readonly totals: UsageTotals;
  /** Largest single-request input, i.e. the context the model read. */
  readonly maxContextTokens: number;
  readonly contextWindow: number | undefined;
  readonly compactions: number;
  readonly toolCalls: number;
  readonly fiveHourPercent: { readonly first: number; readonly last: number } | undefined;
  readonly weeklyPercent: { readonly first: number; readonly last: number } | undefined;
}

interface RolloutLine {
  readonly timestamp?: string;
  readonly type?: string;
  readonly payload?: Record<string, any>;
}

/** Cumulative counters are never summed: each response is counted once, keyed by response id. */
export function analyzeRollout(
  file: string,
  lines: ReadonlyArray<string>,
): SessionReport | undefined {
  let originator = "unknown";
  let cwd = "unknown";
  const models = new Set<string>();
  const efforts = new Set<string>();
  const tiers = new Set<string>();
  const responses = new Map<string, Record<string, number>>();
  const turns = new Set<string>();
  let maxContext = 0;
  let contextWindow: number | undefined;
  let compactions = 0;
  let toolCalls = 0;
  let fiveFirst: number | undefined;
  let fiveLast: number | undefined;
  let weekFirst: number | undefined;
  let weekLast: number | undefined;
  for (const line of lines) {
    let row: RolloutLine;
    try {
      row = JSON.parse(line) as RolloutLine;
    } catch {
      continue;
    }
    const p = row.payload ?? {};
    if (row.type === "session_meta") {
      originator = String(p.originator ?? originator);
      cwd =
        String(p.cwd ?? cwd)
          .split("/")
          .slice(-1)[0] ?? cwd;
    } else if (row.type === "turn_context") {
      if (typeof p.model === "string") models.add(p.model);
      if (typeof p.effort === "string") efforts.add(p.effort);
    } else if (row.type === "event_msg" && p.type === "thread_settings_applied") {
      const tier = p.thread_settings?.service_tier;
      if (typeof tier === "string") tiers.add(tier);
    } else if (row.type === "token_usage_record" && typeof p.response_id === "string") {
      responses.set(p.response_id, p.usage ?? {});
      if (typeof p.turn_id === "string") turns.add(p.turn_id);
    } else if (row.type === "event_msg" && p.type === "token_count" && p.info) {
      maxContext = Math.max(maxContext, Number(p.info.last_token_usage?.input_tokens ?? 0));
      if (typeof p.info.model_context_window === "number")
        contextWindow = p.info.model_context_window;
      const five = p.rate_limits?.primary?.used_percent;
      const week = p.rate_limits?.secondary?.used_percent;
      if (typeof five === "number") {
        fiveFirst ??= five;
        fiveLast = five;
      }
      if (typeof week === "number") {
        weekFirst ??= week;
        weekLast = week;
      }
    } else if (row.type === "compacted" || p.type === "context_compacted") {
      compactions++;
    } else if (
      row.type === "response_item" &&
      (p.type === "custom_tool_call" || p.type === "function_call" || p.type === "local_shell_call")
    ) {
      toolCalls++;
    }
  }
  if (responses.size === 0) return undefined;
  const totals: UsageTotals = { uncachedInput: 0, cachedInput: 0, output: 0, reasoning: 0 };
  for (const usage of responses.values()) {
    totals.uncachedInput += (usage.input_tokens ?? 0) - (usage.cached_input_tokens ?? 0);
    totals.cachedInput += usage.cached_input_tokens ?? 0;
    totals.output += usage.output_tokens ?? 0;
    totals.reasoning += usage.reasoning_output_tokens ?? 0;
  }
  return {
    file,
    originator,
    cwd,
    models: [...models],
    efforts: [...efforts],
    serviceTiers: [...tiers],
    requests: responses.size,
    turns: turns.size,
    totals,
    maxContextTokens: maxContext,
    contextWindow,
    compactions,
    toolCalls,
    fiveHourPercent:
      fiveFirst === undefined || fiveLast === undefined
        ? undefined
        : { first: fiveFirst, last: fiveLast },
    weeklyPercent:
      weekFirst === undefined || weekLast === undefined
        ? undefined
        : { first: weekFirst, last: weekLast },
  };
}

export function maskEmail(email: string | undefined): string {
  if (!email) return "unavailable";
  const [name = "", domain = ""] = email.split("@");
  return `${name.slice(0, 2)}***@${domain}`;
}

function listRollouts(codexHome: string, since: string): string[] {
  const root = NodePath.join(codexHome, "sessions");
  if (!NodeFS.existsSync(root)) return [];
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of NodeFS.readdirSync(dir, { withFileTypes: true })) {
      const path = NodePath.join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.startsWith("rollout-") && entry.name.endsWith(".jsonl")) {
        if (entry.name.slice(8, 18) >= since) out.push(path);
      }
    }
  };
  walk(root);
  return out.sort();
}

async function liveAccount(codexHome: string) {
  const child = NodeChildProcess.spawn("codex", ["app-server"], {
    env: { ...process.env, CODEX_HOME: codexHome },
    stdio: ["pipe", "pipe", "ignore"],
  });
  const pending = new Map<number, (value: any) => void>();
  let buffer = "";
  child.stdout.on("data", (chunk) => {
    buffer += String(chunk);
    for (let nl = buffer.indexOf("\n"); nl >= 0; nl = buffer.indexOf("\n")) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      try {
        const message = JSON.parse(line);
        pending.get(message.id)?.(message);
      } catch {}
    }
  });
  const call = (id: number, method: string, params?: unknown) =>
    new Promise<any>((resolve) => {
      const timer = setTimeout(() => resolve(undefined), 20_000);
      pending.set(id, (value) => {
        clearTimeout(timer);
        resolve(value);
      });
      child.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) })}\n`,
      );
    });
  await call(1, "initialize", { clientInfo: { name: "aether-usage-report", version: "1" } });
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "initialized" })}\n`);
  const account = await call(2, "account/read", { refreshToken: false });
  const limits = await call(3, "account/rateLimits/read");
  child.kill();
  const snapshot = limits?.result?.rateLimits;
  const iso = (epoch: number | undefined) =>
    epoch ? new Date(epoch * 1000).toISOString() : "unavailable";
  return {
    source: "provider-reported (account/read, account/rateLimits/read)",
    plan: account?.result?.account?.planType ?? "unavailable",
    identity: maskEmail(account?.result?.account?.email),
    fiveHour: snapshot?.primary
      ? { usedPercent: snapshot.primary.usedPercent, resetsAt: iso(snapshot.primary.resetsAt) }
      : "unavailable",
    weekly: snapshot?.secondary
      ? { usedPercent: snapshot.secondary.usedPercent, resetsAt: iso(snapshot.secondary.resetsAt) }
      : "unavailable",
    // Counted only: a banked reset is never redeemed here.
    bankedResetsAvailable: limits?.result?.rateLimitResetCredits?.availableCount ?? 0,
    checkedAt: new Date().toISOString(),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const option = (name: string, fallback: string) => {
    const index = args.indexOf(name);
    return index >= 0 && args[index + 1] ? args[index + 1]! : fallback;
  };
  const codexHome = option(
    "--codex-home",
    process.env.CODEX_HOME ?? NodePath.join(NodeOS.homedir(), ".codex"),
  );
  const since = option("--since", new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10));
  const sessions = listRollouts(codexHome, since).flatMap((file) => {
    const report = analyzeRollout(
      file.split("/").slice(-1)[0]!,
      NodeFS.readFileSync(file, "utf8").split("\n"),
    );
    return report ? [report] : [];
  });
  const account = args.includes("--live") ? await liveAccount(codexHome) : undefined;
  if (args.includes("--json")) {
    console.log(
      JSON.stringify({ account, sessions, note: "locally calculated from rollout files" }, null, 2),
    );
    return;
  }
  if (account) console.log("Account (provider-reported):", JSON.stringify(account, null, 2));
  console.log(
    "\nSessions (locally calculated; percentages are provider-reported and account-wide):",
  );
  for (const s of sessions) {
    const m = (n: number) => `${(n / 1e6).toFixed(2)}M`;
    console.log(
      `${s.file.slice(8, 27)} ${s.originator.slice(0, 8).padEnd(8)} ${s.cwd.slice(0, 22).padEnd(22)} ` +
        `${s.models.join(",").slice(0, 22).padEnd(22)} effort=${s.efforts.join(",") || "?"} tier=${s.serviceTiers.join(",") || "?"} ` +
        `req=${s.requests} uncached=${m(s.totals.uncachedInput)} cached=${m(s.totals.cachedInput)} ` +
        `out=${Math.round(s.totals.output / 1000)}k reasoning=${Math.round(s.totals.reasoning / 1000)}k ` +
        `ctx=${Math.round(s.maxContextTokens / 1000)}k/${s.contextWindow ? Math.round(s.contextWindow / 1000) + "k" : "?"} ` +
        `compact=${s.compactions} 5h=${s.fiveHourPercent ? `${s.fiveHourPercent.first}->${s.fiveHourPercent.last}` : "n/a"} ` +
        `wk=${s.weeklyPercent ? `${s.weeklyPercent.first}->${s.weeklyPercent.last}` : "n/a"}`,
    );
  }
}

if (process.argv[1]?.endsWith("aether-codex-usage-report.ts")) {
  await main();
}
