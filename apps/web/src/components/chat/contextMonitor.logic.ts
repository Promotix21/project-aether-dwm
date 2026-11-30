import type { ServerProviderUsageLimits, ServerProviderUsageWindow } from "@t3tools/contracts";
import { DEFAULT_CONTEXT_WARNING_PERCENTS } from "@t3tools/contracts/settings";

export type ContextLevel = "normal" | "awareness" | "refresh" | "strong";

const LEVEL_RANK: Record<ContextLevel, number> = { normal: 0, awareness: 1, refresh: 2, strong: 3 };

export interface ContextWarningThresholds {
  readonly awareness: number;
  readonly refresh: number;
  readonly strong: number;
}

/** User-entered thresholds may cross each other; read them in ascending order so levels stay meaningful. */
export function normalizeContextThresholds(
  input: Partial<ContextWarningThresholds> | undefined,
): ContextWarningThresholds {
  const [awareness, refresh, strong] = [
    input?.awareness ?? DEFAULT_CONTEXT_WARNING_PERCENTS.awareness,
    input?.refresh ?? DEFAULT_CONTEXT_WARNING_PERCENTS.refresh,
    input?.strong ?? DEFAULT_CONTEXT_WARNING_PERCENTS.strong,
  ].toSorted((a, b) => a - b);
  return { awareness: awareness!, refresh: refresh!, strong: strong! };
}

export function contextLevel(
  percent: number | null,
  thresholds: ContextWarningThresholds,
): ContextLevel {
  if (percent === null) return "normal";
  if (percent >= thresholds.strong) return "strong";
  if (percent >= thresholds.refresh) return "refresh";
  if (percent >= thresholds.awareness) return "awareness";
  return "normal";
}

export interface ContextWarningMemory {
  /** Identity of the native session the level was observed on. A refresh or provider switch changes it. */
  readonly sessionKey: string;
  readonly level: ContextLevel;
}

/**
 * Warns once each time a session's level rises past the highest one already reported. A drop, such
 * as native compaction, lowers the remembered level so a later climb is reported again; a new session
 * starts from normal.
 */
export function decideContextWarning(input: {
  readonly previous: ContextWarningMemory | undefined;
  readonly sessionKey: string;
  readonly level: ContextLevel;
  readonly enabled: boolean;
}): { readonly warn: Exclude<ContextLevel, "normal"> | null; readonly next: ContextWarningMemory } {
  const before =
    input.previous?.sessionKey === input.sessionKey ? LEVEL_RANK[input.previous.level] : 0;
  const rose = LEVEL_RANK[input.level] > before;
  const next: ContextWarningMemory = { sessionKey: input.sessionKey, level: input.level };
  if (!input.enabled) return { warn: null, next: { ...next, level: input.level } };
  return { warn: rose && input.level !== "normal" ? input.level : null, next };
}

export type ContextMeasurement =
  /** Reported by the provider runtime for the current native session. */
  | "measured"
  /** The last provider report, with a newer turn still running that has not reported yet. */
  | "stale"
  /** Tokens reported, but the runtime did not report the window size. */
  | "no-capacity"
  /** Nothing reported yet, for example just after a refresh. */
  | "unavailable"
  /** The provider has no supported monitoring in Aether. */
  | "unsupported";

export function contextMeasurement(input: {
  readonly driver: string | null;
  readonly snapshot: {
    readonly usedTokens: number;
    readonly maxTokens?: number | null | undefined;
    readonly updatedAt: string;
  } | null;
  readonly workStartedAt: string | null;
  readonly isWorking: boolean;
}): ContextMeasurement {
  if (input.driver === "antigravity") return "unsupported";
  if (input.snapshot === null) return "unavailable";
  if (input.snapshot.maxTokens == null) return "no-capacity";
  if (
    input.isWorking &&
    input.workStartedAt !== null &&
    Date.parse(input.snapshot.updatedAt) < Date.parse(input.workStartedAt)
  ) {
    return "stale";
  }
  return "measured";
}

export interface SubscriptionRow {
  readonly id: string;
  readonly kind: ServerProviderUsageWindow["kind"];
  readonly label: string;
  readonly leftPercent: number;
  readonly resetsAt: string | undefined;
}

/** Session and weekly windows come first; nothing is inferred when the provider reports none. */
export function subscriptionRows(limits: ServerProviderUsageLimits | undefined): {
  readonly rows: ReadonlyArray<SubscriptionRow>;
  readonly checkedAt: string | null;
} {
  if (limits === undefined || limits.unavailable !== undefined) {
    return { rows: [], checkedAt: limits?.checkedAt ?? null };
  }
  const order = { session: 0, weekly: 1, monthly: 2, other: 3 } as const;
  const rows = limits.windows
    .map((window) => ({
      id: window.id,
      kind: window.kind,
      label: window.label,
      leftPercent: Math.round(100 - Math.max(0, Math.min(100, window.usedPercent))),
      resetsAt: window.resetsAt,
    }))
    .toSorted((a, b) => order[a.kind] - order[b.kind]);
  return { rows, checkedAt: limits.checkedAt };
}
