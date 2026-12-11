import type { AetherWorkspaceInspection, AetherWorkspaceRemapResult } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { aether } from "../../state/aether";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import type { AetherPanelProps } from "./AetherWorkspacePage";
import { useAetherAction, useAetherQuery } from "./useAether";

function Row(props: { label: string; value: string | null; mono?: boolean }) {
  const gt = useGT();
  return (
    <div className="flex gap-3 py-1 text-sm">
      <dt className="w-44 shrink-0 text-muted-foreground">{props.label}</dt>
      <dd className={props.mono ? "min-w-0 break-all font-mono text-xs" : "min-w-0 break-all"}>
        {props.value ?? gt("None")}
      </dd>
    </div>
  );
}

function Details(props: { inspection: AetherWorkspaceInspection }) {
  const { inspection } = props;
  const gt = useGT();
  return (
    <dl className="rounded-lg border border-border bg-card px-4 py-2">
      <Row label={gt("Source directory")} value={inspection.root} mono />
      <Row label={gt("Git repository root")} value={inspection.gitRoot} mono />
      <Row label={gt("Branch")} value={inspection.branch} />
      <Row label={gt("Remote")} value={inspection.remote} mono />
      <Row label={gt("Source files")} value={String(inspection.sourceFileCount)} />
      <Row label={gt("Top-level entries")} value={inspection.entries.join(", ") || null} />
    </dl>
  );
}

export function AetherWorkspaceIntegrityPanel(props: AetherPanelProps) {
  const gt = useGT();
  const query = useAetherQuery(
    aether.workspaceInspect,
    props.target,
    { projectId: props.projectId },
    `workspace:${props.projectId}`,
  );
  const remap = useAetherAction(aether.workspaceRemap, props.target);
  const [preview, setPreview] = useState<{
    path: string;
    result: AetherWorkspaceRemapResult;
  } | null>(null);
  const [manual, setManual] = useState("");
  const data = query.loading ? null : query.data;

  const review = async (path: string) => {
    if (!data) return;
    const result = await remap.invoke({
      projectId: props.projectId,
      newRoot: path,
      expectedCurrentRoot: data.registered.root,
      confirm: false,
    });
    if (result) setPreview({ path, result });
  };
  const confirm = async () => {
    if (!data || !preview) return;
    const result = await remap.invoke({
      projectId: props.projectId,
      newRoot: preview.path,
      expectedCurrentRoot: data.registered.root,
      confirm: true,
    });
    if (result?.applied) {
      setPreview(null);
      query.reload();
      props.onChanged();
    } else if (result) setPreview({ path: preview.path, result });
  };

  return (
    <div className="flex max-w-4xl flex-col gap-6 p-5">
      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-base font-semibold">
            <T>Workspace directory</T>
          </h2>
          <p className="text-sm text-muted-foreground">
            <T>
              Every agent, terminal and Git action for this project uses this one directory. Nothing
              here moves, copies or deletes files.
            </T>
          </p>
        </div>
        {query.error ? <p className="text-sm text-destructive-foreground">{query.error}</p> : null}
        {data ? (
          <>
            <Details inspection={data.registered} />
            {data.registered.issues.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {data.registered.issues.map((issue) => (
                  <li key={issue.code} className="flex items-start gap-2 text-sm">
                    <Badge variant="warning">{issue.code}</Badge>
                    <span>{issue.message}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Badge variant="success">{gt("Workspace verified")}</Badge>
            )}
            <div className="text-sm text-muted-foreground">
              <T>Active agent working directories</T>:{" "}
              <span className="font-mono text-xs">
                {data.sessionCwds.length > 0 ? data.sessionCwds.join(", ") : gt("None")}
              </span>
            </div>
          </>
        ) : null}
      </section>

      {data && data.candidates.length > 0 ? (
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="text-base font-semibold">
              <T>Other directories agents wrote to</T>
            </h2>
            <p className="text-sm text-muted-foreground">
              <T>
                Found in this project&apos;s transcripts. If one is the real project, review it and
                point this project at it.
              </T>
            </p>
          </div>
          {data.candidates.map((candidate) => (
            <div key={candidate.path} className="flex flex-col gap-2">
              <Details inspection={candidate.inspection} />
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                {candidate.fileChanges} <T>file changes recorded</T>
                <Button size="sm" variant="outline" onClick={() => void review(candidate.path)}>
                  <T>Review as project directory</T>
                </Button>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">
          <T>Repair mapping</T>
        </h2>
        <div className="flex gap-2">
          <input
            className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-1.5 font-mono text-xs"
            value={manual}
            placeholder={gt("/absolute/path/to/the/real/project")}
            onChange={(event) => setManual(event.target.value)}
          />
          <Button
            variant="outline"
            disabled={manual.trim() === ""}
            onClick={() => void review(manual.trim())}
          >
            <T>Preview</T>
          </Button>
        </div>
        {remap.error ? <p className="text-sm text-destructive-foreground">{remap.error}</p> : null}
      </section>

      {preview ? (
        <section className="flex flex-col gap-3 rounded-lg border border-border p-4">
          <h3 className="text-sm font-semibold">
            <T>Preview of the corrected mapping</T>
          </h3>
          <Row label={gt("Current")} value={preview.result.previousRoot} mono />
          <Details inspection={preview.result.proposed} />
          {preview.result.blockers.map((blocker) => (
            <p key={blocker} className="text-sm text-destructive-foreground">
              {blocker}
            </p>
          ))}
          {preview.result.warnings.map((warning) => (
            <p key={warning} className="text-sm text-muted-foreground">
              {warning}
            </p>
          ))}
          <div className="flex gap-2">
            <Button
              disabled={preview.result.blockers.length > 0 || remap.pending}
              onClick={() => void confirm()}
            >
              <T>Confirm new project directory</T>
            </Button>
            <Button variant="ghost" onClick={() => setPreview(null)}>
              <T>Cancel</T>
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
