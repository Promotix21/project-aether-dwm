import type { AetherControlStatus, AetherFinding, AetherFindingStatus } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CheckCircle2Icon, PlayIcon, ShieldAlertIcon } from "lucide-react";
import { useState } from "react";

import { aether } from "../../state/aether";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import type { AetherPanelProps } from "./AetherWorkspacePage";
import { useAetherAction, useAetherQuery } from "./useAether";

const SEVERITY_VARIANT = {
  critical: "destructive",
  high: "error",
  medium: "warning",
  low: "info",
  info: "outline",
} as const;
const CONTROL_VARIANT = {
  verified: "success",
  failed: "error",
  unverified: "warning",
  "not-applicable": "outline",
} as const;
const RUN_VARIANT = {
  clean: "success",
  findings: "warning",
  error: "error",
  unavailable: "outline",
  "not-applicable": "outline",
} as const;
const FINDING_STATUSES: ReadonlyArray<AetherFindingStatus> = [
  "open",
  "remediated",
  "verified",
  "false-positive",
  "accepted-risk",
  "blocked",
];

export function AetherSecurityPanel(props: AetherPanelProps) {
  const gt = useGT();
  const [tab, setTab] = useState<"findings" | "controls" | "scans">("findings");
  const [statusFilter, setStatusFilter] = useState<AetherFindingStatus | "all">("open");
  const overview = useAetherQuery(
    aether.securityOverview,
    props.target,
    { projectId: props.projectId },
    `security:${props.projectId}`,
  );
  const scan = useAetherAction(aether.securityScan, props.target);
  const updateFinding = useAetherAction(aether.securityUpdateFinding, props.target);
  const updateControl = useAetherAction(aether.securityUpdateControl, props.target);
  const [editing, setEditing] = useState<{
    id: string;
    status: AetherFindingStatus;
    note: string;
  } | null>(null);
  const [controlEdit, setControlEdit] = useState<{
    id: string;
    status: AetherControlStatus["status"];
    note: string;
  } | null>(null);
  const data = overview.data;

  const run = async (scanners?: ReadonlyArray<string>) => {
    await scan.invoke({ projectId: props.projectId, ...(scanners ? { scanners } : {}) });
    overview.reload();
    props.onChanged();
  };
  const saveFinding = async () => {
    if (!editing) return;
    await updateFinding.invoke({
      projectId: props.projectId,
      id: editing.id,
      status: editing.status,
      ...(editing.note.trim() ? { note: editing.note } : {}),
    });
    setEditing(null);
    overview.reload();
    props.onChanged();
  };
  const saveControl = async () => {
    if (!controlEdit) return;
    const ok = await updateControl.invoke({ projectId: props.projectId, ...controlEdit });
    if (ok !== null) setControlEdit(null);
    overview.reload();
  };
  const findings = (data?.findings ?? []).filter(
    (finding) => statusFilter === "all" || finding.status === statusFilter,
  );
  const availableIds = (data?.scanners ?? [])
    .filter((s) => s.available && s.applicable)
    .map((s) => s.id);

  return (
    <div className="flex max-w-6xl flex-col gap-4 p-5">
      {!data ? (
        overview.error ? (
          <p className="text-sm text-destructive-foreground">{overview.error}</p>
        ) : (
          <Spinner className="size-5" />
        )
      ) : (
        <>
          <section
            className={cn(
              "flex flex-wrap items-start gap-3 rounded-lg border p-4",
              data.releaseReadiness.ready
                ? "border-success/40 bg-success/5"
                : "border-warning/40 bg-warning/5",
            )}
          >
            {data.releaseReadiness.ready ? (
              <CheckCircle2Icon className="mt-0.5 size-5 text-success" />
            ) : (
              <ShieldAlertIcon className="mt-0.5 size-5 text-warning" />
            )}
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold">
                {data.releaseReadiness.ready ? (
                  <T>Release ready for this revision</T>
                ) : (
                  <T>Not release ready</T>
                )}
              </h2>
              <p className="text-xs text-muted-foreground">
                {gt(
                  "Revision {revision}. Controls pass only after a person reviews evidence; scanners can fail a control but never verify one.",
                  { revision: data.revision?.slice(0, 10) ?? gt("unknown") },
                )}
                {data.releaseReadiness.stale
                  ? ` ${gt("Some verifications were recorded at an older revision and are stale.")}`
                  : ""}
              </p>
              {data.releaseReadiness.blockers.length > 0 ? (
                <ul className="mt-2 list-disc pl-5 text-sm">
                  {data.releaseReadiness.blockers.slice(0, 6).map((blocker) => (
                    <li key={blocker}>{blocker}</li>
                  ))}
                  {data.releaseReadiness.blockers.length > 6 ? (
                    <li>
                      {gt("{count} more", { count: data.releaseReadiness.blockers.length - 6 })}
                    </li>
                  ) : null}
                </ul>
              ) : null}
            </div>
            <Button
              onClick={() => void run(availableIds)}
              disabled={scan.pending || availableIds.length === 0}
            >
              {scan.pending ? <Spinner className="size-4" /> : <PlayIcon />}
              <T>Run available scanners</T>
            </Button>
          </section>
          {scan.error ? <p className="text-sm text-destructive-foreground">{scan.error}</p> : null}

          <div className="flex gap-1 border-b border-border">
            {(
              [
                [
                  "findings",
                  gt("Findings ({count})", {
                    count: data.findings.filter((f) => f.status === "open").length,
                  }),
                ],
                ["controls", gt("Controls ({count})", { count: data.controls.length })],
                ["scans", gt("Scanners and history")],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={cn(
                  "-mb-px border-b-2 px-3 py-1.5 text-sm",
                  tab === id
                    ? "border-foreground font-medium"
                    : "border-transparent text-muted-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "findings" ? (
            <div className="flex flex-col gap-2">
              <select
                aria-label={gt("Status")}
                className="h-8 w-48 rounded-md border border-input bg-background px-2 text-sm"
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(event.target.value as AetherFindingStatus | "all")
                }
              >
                <option value="all">{gt("All statuses")}</option>
                {FINDING_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
              {findings.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                  {data.runs.length === 0 ? (
                    <T>No scans have run yet, so nothing is known. Run the available scanners.</T>
                  ) : (
                    <T>No findings with this status.</T>
                  )}
                </p>
              ) : null}
              {findings.map((finding: AetherFinding) => (
                <div key={finding.id} className="rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={SEVERITY_VARIANT[finding.severity]}>{finding.severity}</Badge>
                    <span className="font-medium">{finding.title}</span>
                    {finding.controlId ? (
                      <Badge variant="outline">{finding.controlId}</Badge>
                    ) : null}
                    <Badge variant="secondary">{finding.status}</Badge>
                    <span className="ml-auto text-xs text-muted-foreground">
                      {finding.source} · {gt("confidence {level}", { level: finding.confidence })}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{finding.description}</p>
                  {finding.file ? (
                    <code className="mt-1 block text-xs">
                      {finding.file}
                      {finding.line ? `:${finding.line}` : ""}
                    </code>
                  ) : null}
                  {finding.evidence ? (
                    <pre className="mt-1 overflow-x-auto rounded bg-muted px-2 py-1 text-xs">
                      {finding.evidence}
                    </pre>
                  ) : null}
                  <p className="mt-1 text-xs">
                    <span className="font-medium">
                      <T>Remediation:</T>
                    </span>{" "}
                    {finding.remediation}
                  </p>
                  {finding.note ? (
                    <p className="mt-1 text-xs text-muted-foreground">{finding.note}</p>
                  ) : null}
                  {editing?.id === finding.id ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <select
                        aria-label={gt("New status")}
                        className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                        value={editing.status}
                        onChange={(event) =>
                          setEditing({
                            ...editing,
                            status: event.target.value as AetherFindingStatus,
                          })
                        }
                      >
                        {FINDING_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>
                      <Input
                        className="min-w-60 flex-1"
                        value={editing.note}
                        onChange={(event) => setEditing({ ...editing, note: event.target.value })}
                        placeholder={gt(
                          "Reason or evidence (required for false positive and accepted risk)",
                        )}
                        aria-label={gt("Note")}
                      />
                      <Button
                        size="compact"
                        onClick={() => void saveFinding()}
                        disabled={updateFinding.pending}
                      >
                        <T>Save</T>
                      </Button>
                      <Button size="compact" variant="ghost" onClick={() => setEditing(null)}>
                        <T>Cancel</T>
                      </Button>
                      {updateFinding.error ? (
                        <p className="w-full text-xs text-destructive-foreground">
                          {updateFinding.error}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <Button
                      className="mt-2"
                      size="compact"
                      variant="outline"
                      onClick={() =>
                        setEditing({ id: finding.id, status: finding.status, note: "" })
                      }
                    >
                      <T>Change status</T>
                    </Button>
                  )}
                </div>
              ))}
            </div>
          ) : null}

          {tab === "controls" ? (
            <div className="grid gap-2 md:grid-cols-2">
              {data.controls.map((control) => (
                <div key={control.id} className="rounded-lg border border-border p-3">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-xs text-muted-foreground">{control.id}</span>
                    <span className="text-sm font-medium">{control.name}</span>
                    <Badge className="ml-auto" variant={CONTROL_VARIANT[control.status]}>
                      {control.status}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{control.description}</p>
                  {control.openFindings > 0 ? (
                    <p className="mt-1 text-xs text-destructive-foreground">
                      {gt("{count} open findings", { count: control.openFindings })}
                    </p>
                  ) : null}
                  {control.note ? <p className="mt-1 text-xs">{control.note}</p> : null}
                  <p className="mt-1 text-xs text-muted-foreground">{control.skills.join(", ")}</p>
                  {controlEdit?.id === control.id ? (
                    <div className="mt-2 flex flex-col gap-2">
                      <select
                        aria-label={gt("Control status")}
                        className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                        value={controlEdit.status}
                        onChange={(event) =>
                          setControlEdit({
                            ...controlEdit,
                            status: event.target.value as AetherControlStatus["status"],
                          })
                        }
                      >
                        <option value="unverified">{gt("unverified")}</option>
                        <option value="verified">{gt("verified")}</option>
                        <option value="failed">{gt("failed")}</option>
                        <option value="not-applicable">{gt("not applicable")}</option>
                      </select>
                      <Input
                        value={controlEdit.note}
                        onChange={(event) =>
                          setControlEdit({ ...controlEdit, note: event.target.value })
                        }
                        placeholder={gt("Evidence reviewed")}
                        aria-label={gt("Evidence reviewed")}
                      />
                      {updateControl.error ? (
                        <p className="text-xs text-destructive-foreground">{updateControl.error}</p>
                      ) : null}
                      <div className="flex gap-2">
                        <Button size="compact" onClick={() => void saveControl()}>
                          <T>Save</T>
                        </Button>
                        <Button size="compact" variant="ghost" onClick={() => setControlEdit(null)}>
                          <T>Cancel</T>
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button
                      className="mt-2"
                      size="compact"
                      variant="outline"
                      onClick={() =>
                        setControlEdit({
                          id: control.id,
                          status: control.status === "failed" ? "unverified" : control.status,
                          note: "",
                        })
                      }
                    >
                      <T>Record review</T>
                    </Button>
                  )}
                </div>
              ))}
            </div>
          ) : null}

          {tab === "scans" ? (
            <div className="flex flex-col gap-4">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1">
                      <T>Scanner</T>
                    </th>
                    <th>
                      <T>Version</T>
                    </th>
                    <th>
                      <T>Controls</T>
                    </th>
                    <th>
                      <T>State</T>
                    </th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.scanners.map((scanner) => (
                    <tr key={scanner.id} className="border-t border-border">
                      <td className="py-2 font-medium">{scanner.name}</td>
                      <td className="font-mono text-xs">{scanner.version ?? "–"}</td>
                      <td className="text-xs">{scanner.controls.join(", ")}</td>
                      <td className="text-xs text-muted-foreground">{scanner.reason}</td>
                      <td className="text-right">
                        <Button
                          size="compact"
                          variant="outline"
                          disabled={!scanner.available || !scanner.applicable || scan.pending}
                          onClick={() => void run([scanner.id])}
                        >
                          <T>Run</T>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div>
                <h3 className="mb-1 text-sm font-semibold">
                  <T>Scan history</T>
                </h3>
                <ul className="flex flex-col gap-1 text-sm">
                  {data.runs.map((runEntry) => (
                    <li
                      key={runEntry.id}
                      className="flex flex-wrap items-center gap-2 border-b border-border/60 py-1"
                    >
                      <Badge variant={RUN_VARIANT[runEntry.status]}>{runEntry.status}</Badge>
                      <span className="font-medium">{runEntry.scanner}</span>
                      <span className="text-xs text-muted-foreground">
                        {new Date(runEntry.finishedAt).toLocaleString()} ·{" "}
                        {runEntry.revision?.slice(0, 10) ?? "–"} ·{" "}
                        {gt("{count} findings", { count: runEntry.findings })}
                      </span>
                      <span className="w-full text-xs text-muted-foreground">
                        {runEntry.message}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
