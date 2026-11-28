import { AetherHistoryProvider } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { RefreshCwIcon } from "lucide-react";
import { useState } from "react";

import { aether } from "../../state/aether";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import type { AetherPanelProps } from "./AetherWorkspacePage";
import { useAetherAction, useAetherQuery } from "./useAether";

const PROVIDER_LABEL: Record<AetherHistoryProvider, string> = {
  claudeAgent: "Claude Code",
  codex: "Codex",
  opencode: "OpenCode",
  antigravity: "Antigravity",
};

const Snippet = ({ text }: { text: string }) => (
  <span>
    {text.split(/(«[^»]*»)/).map((part, index, parts) =>
      part.startsWith("«") ? (
        <mark
          key={parts.slice(0, index).join("").length}
          className="rounded bg-warning/30 px-0.5 text-foreground"
        >
          {part.slice(1, -1)}
        </mark>
      ) : (
        part
      ),
    )}
  </span>
);

export function AetherHistoryPanel(props: AetherPanelProps) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [provider, setProvider] = useState<AetherHistoryProvider | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const search = useAetherQuery(
    aether.historySearch,
    props.target,
    {
      projectId: props.projectId,
      ...(query.trim() ? { query } : {}),
      ...(provider ? { provider } : {}),
      ...(from ? { from: new Date(from).toISOString() } : {}),
      ...(to ? { to: new Date(`${to}T23:59:59`).toISOString() } : {}),
    },
    `history:${props.projectId}:${query}:${provider}:${from}:${to}`,
  );
  const detail = useAetherQuery(
    aether.historySession,
    props.target,
    selected ? { projectId: props.projectId, key: selected } : null,
    `session:${selected ?? ""}`,
  );
  const index = useAetherAction(aether.historyIndex, props.target);
  const recover = useAetherAction(aether.historyRecover, props.target);
  const [indexSummary, setIndexSummary] = useState<string | null>(null);
  const [recovered, setRecovered] = useState<string | null>(null);

  const reindex = async () => {
    const result = await index.invoke({ projectId: props.projectId });
    if (!result) return;
    setIndexSummary(
      result.providers
        .map((entry) =>
          entry.error
            ? `${PROVIDER_LABEL[entry.provider]}: ${entry.error}`
            : entry.location === null
              ? gt("{provider}: no history found on this machine", {
                  provider: PROVIDER_LABEL[entry.provider],
                })
              : gt("{provider}: {indexed} new, {unchanged} unchanged", {
                  provider: PROVIDER_LABEL[entry.provider],
                  indexed: entry.indexed,
                  unchanged: entry.unchanged,
                }),
        )
        .join(" · "),
    );
    search.reload();
    props.onChanged();
  };

  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-[26rem] shrink-0 flex-col border-r border-border">
        <div className="flex flex-col gap-2 border-b border-border p-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={gt("Search past conversations")}
                aria-label={gt("Search past conversations")}
              />
            </div>
            <Button
              variant="outline"
              size="icon"
              onClick={() => void reindex()}
              disabled={index.pending}
              aria-label={gt("Index history")}
              title={gt("Index history")}
            >
              {index.pending ? <Spinner className="size-4" /> : <RefreshCwIcon />}
            </Button>
          </div>
          <div className="flex gap-2 text-sm">
            <select
              aria-label={gt("Provider")}
              className="h-8 flex-1 rounded-md border border-input bg-background px-2"
              value={provider}
              onChange={(event) => setProvider(event.target.value as AetherHistoryProvider | "")}
            >
              <option value="">{gt("All providers")}</option>
              {AetherHistoryProvider.literals.map((value) => (
                <option key={value} value={value}>
                  {PROVIDER_LABEL[value]}
                </option>
              ))}
            </select>
            <input
              type="date"
              aria-label={gt("From date")}
              className="h-8 rounded-md border border-input bg-background px-1.5"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
            <input
              type="date"
              aria-label={gt("To date")}
              className="h-8 rounded-md border border-input bg-background px-1.5"
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </div>
          {indexSummary ? <p className="text-xs text-muted-foreground">{indexSummary}</p> : null}
          {index.error ? (
            <p className="text-xs text-destructive-foreground">{index.error}</p>
          ) : null}
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {search.data?.sessions.length === 0 ? (
            <li className="p-6 text-center text-sm text-muted-foreground">
              <T>
                No indexed sessions. Index history to discover past sessions for this folder. Source
                files are only read, never changed.
              </T>
            </li>
          ) : null}
          {search.data?.sessions.map((session) => (
            <li key={session.key}>
              <button
                type="button"
                onClick={() => setSelected(session.key)}
                className={cn(
                  "w-full border-b border-border/60 px-3 py-2 text-left hover:bg-accent",
                  selected === session.key && "bg-accent",
                )}
              >
                <div className="flex items-center gap-1.5">
                  <Badge variant="outline">{PROVIDER_LABEL[session.provider]}</Badge>
                  {session.summaryOnly ? (
                    <Badge variant="secondary">{gt("summary only")}</Badge>
                  ) : null}
                  <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                    {session.updatedAt ? new Date(session.updatedAt).toLocaleDateString() : ""}
                  </span>
                </div>
                <div className="mt-1 line-clamp-2 text-sm font-medium">{session.title}</div>
                {session.snippet ? (
                  <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                    <Snippet text={session.snippet} />
                  </div>
                ) : (
                  <div className="text-xs text-muted-foreground">
                    {gt("{count, plural, one {{count} message} other {{count} messages}}", {
                      count: session.messageCount,
                    })}
                  </div>
                )}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="min-w-0 flex-1 overflow-y-auto">
        {!selected ? (
          <p className="p-8 text-center text-sm text-muted-foreground">
            <T>Select a session to inspect the conversation.</T>
          </p>
        ) : detail.data ? (
          <div className="flex flex-col gap-3 p-5">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold">{detail.data.session.title}</h2>
                <div className="font-mono text-xs text-muted-foreground">
                  {PROVIDER_LABEL[detail.data.session.provider]} · {detail.data.session.sessionId} ·{" "}
                  {detail.data.session.cwd}
                </div>
              </div>
              <Button
                variant="outline"
                disabled={recover.pending}
                onClick={() =>
                  void recover
                    .invoke({ projectId: props.projectId, key: detail.data!.session.key })
                    .then((memory) => {
                      if (memory) {
                        setRecovered(memory.title);
                        props.onChanged();
                      }
                    })
                }
              >
                <T>Recover into Brain</T>
              </Button>
            </div>
            {recovered ? (
              <p className="text-sm text-success-foreground">
                {gt("Saved “{title}”. New sessions can now retrieve this context.", {
                  title: recovered,
                })}
              </p>
            ) : null}
            {recover.error ? (
              <p className="text-sm text-destructive-foreground">{recover.error}</p>
            ) : null}
            {detail.data.session.files.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {detail.data.session.files.slice(0, 20).map((file) => (
                  <code key={file} className="rounded bg-muted px-1.5 py-0.5 text-xs">
                    {file}
                  </code>
                ))}
              </div>
            ) : null}
            <ol className="flex flex-col gap-2">
              {detail.data.messages.map((message) => (
                <li
                  key={`${message.role}:${message.at ?? ""}:${message.text.slice(0, 48)}`}
                  className={cn(
                    "rounded-lg border border-border p-3 text-sm",
                    message.role === "user" ? "bg-card" : "bg-muted/40",
                  )}
                >
                  <div className="mb-1 text-xs font-medium text-muted-foreground uppercase">
                    {message.role}
                    {message.at ? ` · ${new Date(message.at).toLocaleString()}` : ""}
                  </div>
                  <div className="max-h-72 overflow-y-auto whitespace-pre-wrap">{message.text}</div>
                </li>
              ))}
            </ol>
          </div>
        ) : detail.error ? (
          <p className="p-5 text-sm text-destructive-foreground">{detail.error}</p>
        ) : (
          <Spinner className="m-5 size-5" />
        )}
      </div>
    </div>
  );
}
