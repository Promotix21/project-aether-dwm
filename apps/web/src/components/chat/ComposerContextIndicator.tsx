import type { ServerProviderUsageLimits } from "@t3tools/contracts";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { T, useGT } from "gt-react";
import { RefreshCwIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { usePrimarySettings } from "../../hooks/useSettings";
import { useNowMinute } from "../../hooks/useNowMinute";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { toastManager } from "../ui/toast";
import {
  contextLevel,
  contextMeasurement,
  decideContextWarning,
  normalizeContextThresholds,
  subscriptionRows,
  type ContextLevel,
  type ContextMeasurement,
  type ContextWarningMemory,
} from "./contextMonitor.logic";

export interface ComposerContextIndicatorProps {
  readonly threadKey: string;
  /** Changes whenever the native session does: a refresh, a provider switch or a new account. */
  readonly sessionKey: string;
  readonly driver: string | null;
  readonly providerLabel: string;
  readonly model: string;
  readonly effortLabel: string | null;
  readonly snapshot: ContextWindowSnapshot | null;
  readonly limits: ServerProviderUsageLimits | undefined;
  readonly isWorking: boolean;
  readonly workStartedAt: string | null;
  /** The next message already starts a refreshed session. */
  readonly refreshArmed: boolean;
  /** Server supports fresh sessions and nothing is pending on the thread. */
  readonly refreshAvailable: boolean;
  readonly compactAvailable: boolean;
  readonly onRefresh: () => void;
  readonly onCancelRefresh: () => void;
  readonly onCompact: () => void;
}

// Warning memory outlives the component so switching threads does not repeat a warning.
const warningMemory = new Map<string, ContextWarningMemory>();

const TONE: Record<ContextLevel, string> = {
  normal: "text-muted-foreground",
  awareness: "text-info-foreground",
  refresh: "text-warning-foreground",
  strong: "text-destructive-foreground",
};

function Ring({
  percent,
  level,
}: {
  readonly percent: number | null;
  readonly level: ContextLevel;
}) {
  const radius = 6;
  const circumference = 2 * Math.PI * radius;
  const filled = percent === null ? 0 : Math.max(0, Math.min(100, percent)) / 100;
  return (
    <svg viewBox="0 0 16 16" className={cn("size-4 shrink-0 -rotate-90", TONE[level])} aria-hidden>
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.25"
        strokeWidth="2"
      />
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={`${filled * circumference} ${circumference}`}
      />
    </svg>
  );
}

function measurementNote(
  measurement: ContextMeasurement,
  gt: ReturnType<typeof useGT>,
  driver: string | null,
): string | null {
  switch (measurement) {
    case "measured":
      return driver === "opencode"
        ? gt("Reported by the provider at the end of each turn.")
        : gt("Measured: the provider's last report for this native session.");
    case "stale":
      return gt("Stale: a newer turn is running and has not reported yet.");
    case "no-capacity":
      return gt("The provider did not report the context window size, so no percentage is shown.");
    case "unavailable":
      return gt("No measurement yet for this native session. It appears after the next reply.");
    case "unsupported":
      return null;
  }
}

export function ComposerContextIndicator(props: ComposerContextIndicatorProps) {
  const gt = useGT();
  const now = Date.parse(useNowMinute());
  const enabled = usePrimarySettings((s) => s.contextWarningsEnabled);
  const awareness = usePrimarySettings((s) => s.contextWarningAwarenessPercent);
  const refresh = usePrimarySettings((s) => s.contextWarningRefreshPercent);
  const strong = usePrimarySettings((s) => s.contextWarningStrongPercent);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const thresholds = normalizeContextThresholds({ awareness, refresh, strong });
  const measurement = contextMeasurement({
    driver: props.driver,
    snapshot: props.snapshot,
    workStartedAt: props.workStartedAt,
    isWorking: props.isWorking,
  });
  const percent =
    measurement === "unsupported" || measurement === "unavailable" || measurement === "no-capacity"
      ? null
      : (props.snapshot?.usedPercentage ?? null);
  const level = contextLevel(percent, thresholds);

  const { threadKey, sessionKey } = props;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Raises a toast, an external system, once per rising level; the memory keeps re-renders and thread switches from repeating it.
  useEffect(() => {
    const decision = decideContextWarning({
      previous: warningMemory.get(threadKey),
      sessionKey,
      level,
      enabled,
    });
    warningMemory.set(threadKey, decision.next);
    if (decision.warn === null || percent === null) return;
    const shown = Math.round(percent);
    toastManager.add({
      id: `context-warning:${threadKey}`,
      type: decision.warn === "strong" ? "warning" : "info",
      title: gt("Context usage"),
      description: {
        awareness: gt("Context is at {percent}%. Keep an eye on how much the next task needs.", {
          percent: shown,
        }),
        refresh: gt(
          "Context is at {percent}%. Consider refreshing before another substantial task.",
          { percent: shown },
        ),
        strong: gt("Context is at {percent}%. Compact or refresh before continuing a large task.", {
          percent: shown,
        }),
      }[decision.warn],
      timeout: 8000,
    });
  }, [threadKey, sessionKey, level, enabled, percent, gt]);

  const sub = subscriptionRows(props.limits);
  const checkedAt = sub.checkedAt === null ? null : Date.parse(sub.checkedAt);
  const unsupported = measurement === "unsupported";
  const label =
    percent === null
      ? props.refreshArmed
        ? gt("Fresh")
        : "–"
      : `${Math.round(percent)}%${measurement === "stale" ? "~" : ""}`;

  const refreshDisabled = !props.refreshAvailable || props.isWorking || props.refreshArmed;
  const used = props.snapshot?.usedTokens ?? null;
  const max = props.snapshot?.maxTokens ?? null;

  return (
    <>
      <Popover open={detailsOpen} onOpenChange={setDetailsOpen}>
        <PopoverTrigger
          render={
            <Button
              size="xs"
              variant="ghost-muted"
              aria-label={gt("Context usage and refresh")}
              data-chat-composer-context-indicator="true"
              className="shrink-0"
            />
          }
        >
          <Ring percent={percent} level={props.refreshArmed ? "normal" : level} />
          <span className={cn("text-xs", TONE[props.refreshArmed ? "normal" : level])}>
            {label}
          </span>
        </PopoverTrigger>
        <PopoverPopup
          side="top"
          align="end"
          aria-label={gt("Context details")}
          className="w-72 max-w-[calc(100vw-2rem)]"
        >
          <div className="flex flex-col gap-2 text-xs">
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-foreground">{props.providerLabel}</span>
              <span className="text-muted-foreground">
                {props.model}
                {props.effortLabel ? ` · ${props.effortLabel}` : ""}
              </span>
            </div>
            {unsupported ? (
              <p className="text-muted-foreground">
                {gt("Context and subscription limit monitoring unavailable.")}
              </p>
            ) : (
              <>
                <div className="flex flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-muted-foreground">{gt("Context in use")}</span>
                    <span className="tabular-nums text-foreground">
                      {used === null
                        ? "–"
                        : `${formatContextWindowTokens(used)}${
                            max === null ? "" : ` / ${formatContextWindowTokens(max)}`
                          }${percent === null ? "" : ` · ${Math.round(percent)}%`}`}
                    </span>
                  </div>
                  <p className="text-muted-foreground">
                    {measurementNote(measurement, gt, props.driver)}
                  </p>
                  {props.snapshot ? (
                    <p className="text-muted-foreground">
                      {gt("Updated {time}", {
                        time: new Date(props.snapshot.updatedAt).toLocaleTimeString(undefined, {
                          hour: "numeric",
                          minute: "2-digit",
                        }),
                      })}
                    </p>
                  ) : null}
                </div>
                {sub.rows.length > 0 ? (
                  <div className="flex flex-col gap-1 border-t border-border pt-2">
                    {sub.rows.map((row) => (
                      <div key={row.id} className="flex items-baseline justify-between gap-2">
                        <span className="text-muted-foreground">{row.label}</span>
                        <span className="tabular-nums text-foreground">
                          {gt("{left}% left", { left: row.leftPercent })}
                          {row.resetsAt !== undefined && Date.parse(row.resetsAt) > now
                            ? ` · ${gt("resets in {time}", {
                                time: formatDuration(Date.parse(row.resetsAt) - now),
                              })}`
                            : ""}
                        </span>
                      </div>
                    ))}
                    {checkedAt !== null ? (
                      <p className="text-muted-foreground">
                        {gt("Allowance checked {time}", {
                          time: new Date(checkedAt).toLocaleTimeString(undefined, {
                            hour: "numeric",
                            minute: "2-digit",
                          }),
                        })}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="border-t border-border pt-2 text-muted-foreground">
                    {gt("This provider reports no subscription allowance here.")}
                  </p>
                )}
                <p className="text-muted-foreground">
                  {gt(
                    "Warning levels are your own prompts, not accuracy limits. Change them in Settings.",
                  )}
                </p>
              </>
            )}
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-2">
              {props.refreshArmed ? (
                <Button size="xs" variant="outline" onClick={props.onCancelRefresh}>
                  {gt("Cancel refresh")}
                </Button>
              ) : (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={refreshDisabled}
                  onClick={() => {
                    setDetailsOpen(false);
                    setConfirmOpen(true);
                  }}
                >
                  <RefreshCwIcon />
                  {gt("Refresh context")}
                </Button>
              )}
              {props.compactAvailable && !unsupported ? (
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={props.isWorking}
                  onClick={props.onCompact}
                >
                  {gt("Compact")}
                </Button>
              ) : null}
              {props.isWorking ? (
                <span className="text-muted-foreground">
                  {gt("Available when the agent is idle.")}
                </span>
              ) : null}
            </div>
          </div>
        </PopoverPopup>
      </Popover>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>Refresh context?</T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              {percent === null
                ? gt(
                    "{provider} · {model}. Your next message starts a fresh native session of the same account and model. This thread keeps every message, and the old session stays in its history.",
                    { provider: props.providerLabel, model: props.model },
                  )
                : gt(
                    "{provider} · {model}, context at {percent}%. Your next message starts a fresh native session of the same account and model. This thread keeps every message, and the old session stays in its history.",
                    {
                      provider: props.providerLabel,
                      model: props.model,
                      percent: Math.round(percent),
                    },
                  )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-2 px-6 pb-2 text-sm text-muted-foreground">
            <p>
              <T>
                <b>Carried over:</b> the original objective, your latest instructions, the last
                reported outcome, unfinished plan steps, edited files, recent check results, the
                working directory and branch, Project Brain records and matching skills. Permissions
                and the selected account, model and effort stay as they are.
              </T>
            </p>
            <p>
              <T>
                <b>May be lost:</b> detailed reasoning, tool output and earlier discussion. The
                packet is bounded, not lossless, and says so to the agent.
              </T>
            </p>
            <p>
              <T>
                No extra AI request is made to write it. The packet is built from stored records and
                sent as input with your next message, so it uses input tokens. Refreshing does not
                restore any session or weekly allowance.
              </T>
            </p>
          </div>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button
              onClick={() => {
                setConfirmOpen(false);
                props.onRefresh();
              }}
            >
              <T>Refresh context</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}
