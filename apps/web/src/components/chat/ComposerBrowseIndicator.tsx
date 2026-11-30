import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { GlobeIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { aether } from "../../state/aether";
import { useAetherAction, useAetherQuery } from "../aether/useAether";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { BROWSE_POLL_MS, browseCanReconnect, browseTone } from "./browseIndicator.logic";

const DOT: Record<ReturnType<typeof browseTone>, string> = {
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  bad: "bg-destructive",
};

/**
 * Compact signed-in-browser (OpenCode Browse) status. `sessionKey` changes on provider or account
 * switches, so the check is repeated then; the state itself is shared, not per provider.
 */
export function ComposerBrowseIndicator(props: {
  readonly environmentId: EnvironmentId;
  readonly sessionKey: string;
}) {
  const gt = useGT();
  const target = { environmentId: props.environmentId };
  const [tick, setTick] = useState(0);
  const status = useAetherQuery(
    aether.browseStatus,
    target,
    {},
    `browse:${props.sessionKey}:${tick}`,
  );
  const reconnect = useAetherAction(aether.browseReconnect, target);
  const [override, setOverride] = useState<typeof status.data>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls the relay, an external process.
  useEffect(() => {
    const id = window.setInterval(() => setTick((value) => value + 1), BROWSE_POLL_MS);
    return () => window.clearInterval(id);
  }, []);

  const current = override ?? status.data;
  if (current === null) return null;
  const tone = browseTone(current.state);
  const onReconnect = async () => {
    const next = await reconnect.invoke({});
    setOverride(next);
    setTick((value) => value + 1);
  };

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            size="xs"
            variant="ghost-muted"
            aria-label={gt("Signed-in browser status")}
            data-chat-composer-browse-indicator={current.state}
            className="shrink-0"
          />
        }
      >
        <GlobeIcon className="size-3.5" />
        <span className={cn("size-1.5 rounded-full", DOT[tone])} />
      </PopoverTrigger>
      <PopoverPopup side="top" align="end" className="w-72 max-w-[calc(100vw-2rem)]">
        <div className="flex flex-col gap-2 text-xs">
          <span className="font-medium text-foreground">{gt("Signed-in browser (Browse)")}</span>
          <p className="text-muted-foreground">{current.detail}</p>
          {current.browsers.length > 0 ? (
            <span className="text-muted-foreground">{current.browsers.join(", ")}</span>
          ) : null}
          {current.reconnectExhausted ? (
            <p className="text-destructive">
              {gt("Automatic reconnection stopped. Press Reconnect to try again.")}
            </p>
          ) : null}
          <p className="text-muted-foreground">
            {gt("T3 Preview stays available for localhost and UI checks.")}
          </p>
          {reconnect.error ? <p className="text-destructive">{reconnect.error}</p> : null}
          {browseCanReconnect(current.state) || current.reconnectExhausted ? (
            <Button size="xs" disabled={reconnect.pending} onClick={() => void onReconnect()}>
              {reconnect.pending ? gt("Reconnecting…") : gt("Reconnect")}
            </Button>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
