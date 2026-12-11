import type { AetherWorktreeEntry, AetherWorktreeInspectResult } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { aether } from "../../state/aether";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import type { AetherPanelProps } from "./AetherWorkspacePage";
import { useAetherQuery } from "./useAether";

const formatSize = (bytes: number | null) => {
  if (bytes === null) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${Math.round(bytes / 1024 / 1024)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
};

const LIFECYCLE_VARIANT = {
  active: "info",
  "awaiting-review": "warning",
  "ready-for-integration": "warning",
  integrated: "success",
  abandoned: "outline",
  archived: "outline",
} as const;

function Fact(props: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2 text-xs">
      <dt className="w-24 shrink-0 text-muted-foreground">{props.label}</dt>
      <dd className="min-w-0 break-words">{props.children}</dd>
    </div>
  );
}

function RemoteStatus(props: { entry: AetherWorktreeEntry; hasRemote: boolean }) {
  const gt = useGT();
  const { entry } = props;
  if (!props.hasRemote)
    return (
      <span className="text-warning-foreground">
        {gt("No remote: commits exist only on this machine")}
      </span>
    );
  if (entry.unpushedCommits === null) return <span>{gt("Unknown")}</span>;
  if (entry.unpushedCommits > 0)
    return (
      <span className="text-warning-foreground">
        {gt("{n} local-only commit(s)", { n: entry.unpushedCommits })}
      </span>
    );
  return <span>{entry.pushed === true ? gt("Pushed") : gt("Unknown")}</span>;
}

function MergeStatus(props: { entry: AetherWorktreeEntry }) {
  const gt = useGT();
  const { entry } = props;
  if (entry.integrationRef === null)
    return <span>{gt("Unknown: no integration branch is declared")}</span>;
  if (entry.integrated === null) return <span>{gt("Unknown")}</span>;
  return entry.integrated ? (
    <span>{gt("Merged into {ref}", { ref: entry.integrationRef })}</span>
  ) : (
    <span>{gt("Not merged into {ref}", { ref: entry.integrationRef })}</span>
  );
}

function WorktreeCard(props: { entry: AetherWorktreeEntry; hasRemote: boolean }) {
  const gt = useGT();
  const { entry } = props;
  const [open, setOpen] = useState(false);
  const changes = entry.trackedChanges + entry.untracked;
  const size = formatSize(entry.sizeBytes);
  return (
    <li
      className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3"
      data-testid="worktree-card"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm font-medium">
          {entry.branch ?? gt("(detached HEAD)")}
        </span>
        {entry.isPrimary ? <Badge variant="outline">{gt("Primary checkout")}</Badge> : null}
        <Badge variant={LIFECYCLE_VARIANT[entry.lifecycle]}>{entry.lifecycle}</Badge>
        {!entry.isPrimary ? (
          <Badge variant={entry.managed ? "success" : "warning"}>
            {entry.managed ? gt("Managed storage") : gt("Outside managed storage")}
          </Badge>
        ) : null}
        {entry.missing ? <Badge variant="warning">{gt("Directory missing")}</Badge> : null}
        {entry.locked ? <Badge variant="outline">{gt("Locked")}</Badge> : null}
        {entry.activeSessions > 0 ? (
          <Badge variant="info">{gt("{n} open session(s)", { n: entry.activeSessions })}</Badge>
        ) : null}
      </div>
      <p className="break-all font-mono text-xs text-muted-foreground">{entry.path}</p>
      <dl className="flex flex-col gap-1">
        <Fact label={gt("Changes")}>
          {changes === 0
            ? gt("Clean")
            : gt("{tracked} modified, {untracked} untracked", {
                tracked: entry.trackedChanges,
                untracked: entry.untracked,
              })}
          {entry.significantIgnored > 0
            ? `, ${gt("{n} ignored file(s) that would be lost", { n: entry.significantIgnored })}`
            : ""}
        </Fact>
        <Fact label={gt("Remote")}>
          <RemoteStatus entry={entry} hasRemote={props.hasRemote} />
        </Fact>
        <Fact label={gt("Merge status")}>
          <MergeStatus entry={entry} />
        </Fact>
        {size ? <Fact label={gt("Disk")}>{size}</Fact> : null}
      </dl>
      {entry.isPrimary ? null : (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-sm">
            <Badge variant={entry.cleanup.eligible ? "success" : "outline"}>
              {entry.cleanup.eligible
                ? gt("Cleanup eligible (preview only)")
                : gt("Cannot be removed")}
            </Badge>
            <Button size="sm" variant="ghost" onClick={() => setOpen((value) => !value)}>
              {open ? gt("Hide reasons") : gt("Why?")}
            </Button>
          </div>
          {open ? (
            <ul className="list-disc pl-5 text-xs text-muted-foreground">
              {[...entry.cleanup.blockers, ...entry.cleanup.notes].map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </li>
  );
}

function Summary(props: { data: AetherWorktreeInspectResult }) {
  const gt = useGT();
  const { summary } = props.data;
  const reclaim = formatSize(summary.reclaimableBytes);
  return (
    <p className="text-sm text-muted-foreground" data-testid="worktree-summary">
      {gt(
        "{total} linked worktree(s): {eligible} could be cleaned up, {blocked} are blocked, {outside} sit outside managed storage.",
        {
          total: summary.total,
          eligible: summary.cleanupEligible,
          blocked: summary.cleanupBlocked,
          outside: summary.outsideManagedStorage,
        },
      )}
      {summary.cleanupEligible > 0 && reclaim
        ? ` ${gt("Reclaimable: {size}.", { size: reclaim })}`
        : ""}
    </p>
  );
}

export function AetherWorktreesPanel(props: AetherPanelProps) {
  const gt = useGT();
  const query = useAetherQuery(
    aether.worktreeInspect,
    props.target,
    { projectId: props.projectId },
    `worktrees:${props.projectId}`,
  );
  const data = query.loading ? null : query.data;
  return (
    <div className="flex max-w-4xl flex-col gap-5 p-5">
      <section className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">
              <T>Worktrees and development branches</T>
            </h2>
            <p className="text-sm text-muted-foreground">
              <T>
                Every Git worktree of this project, read from Git itself. This view only reports:
                Aether never removes, moves or merges a worktree from here.
              </T>
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={query.loading}
            onClick={() => query.reload()}
          >
            {query.loading ? gt("Reading…") : gt("Refresh")}
          </Button>
        </div>
        {query.error ? <p className="text-sm text-destructive-foreground">{query.error}</p> : null}
        {query.loading && !data ? (
          <p className="text-sm text-muted-foreground">
            <T>Reading worktrees from Git…</T>
          </p>
        ) : null}
        {data ? (
          <>
            <dl className="rounded-lg border border-border bg-card px-4 py-2">
              <Fact label={gt("Repository")}>
                <span className="font-mono">{data.repository ?? gt("Not a Git repository")}</span>
              </Fact>
              <Fact label={gt("Managed storage")}>
                <span className="font-mono">{data.managedDirectory}</span>
              </Fact>
            </dl>
            {data.repository !== null && !data.hasRemote ? (
              <p
                className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm"
                data-testid="no-remote-warning"
              >
                <T>
                  This repository has no Git remote. Every commit on every branch exists only on
                  this machine. Back it up before cleaning anything up.
                </T>
              </p>
            ) : null}
            {data.sharedCheckoutWarning ? (
              <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
                {data.sharedCheckoutWarning}
              </p>
            ) : null}
            {data.repository === null ? (
              <p className="text-sm text-muted-foreground">
                <T>
                  The registered project directory is not a Git repository, so it has no worktrees.
                </T>
              </p>
            ) : (
              <>
                <Summary data={data} />
                <ul className="flex flex-col gap-3">
                  {data.worktrees.map((entry) => (
                    <WorktreeCard key={entry.path} entry={entry} hasRemote={data.hasRemote} />
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">
                  <T>
                    New agent worktrees are created in the managed storage folder above when a
                    thread starts in worktree mode. Aether does not create one per task.
                  </T>
                </p>
              </>
            )}
          </>
        ) : null}
      </section>
    </div>
  );
}
