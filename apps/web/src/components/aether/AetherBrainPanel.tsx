import { AetherMemoryCategory, type AetherMemory } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { PinIcon, PlusIcon } from "lucide-react";
import { useState } from "react";

import { aether } from "../../state/aether";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import type { AetherPanelProps } from "./AetherWorkspacePage";
import { useAetherAction, useAetherQuery } from "./useAether";

const VERIFICATION_VARIANT = {
  verified: "success",
  evidence: "info",
  unverified: "warning",
  rejected: "error",
} as const;

interface Draft {
  readonly id?: string;
  readonly supersedes?: string;
  readonly category: AetherMemory["category"];
  readonly title: string;
  readonly content: string;
}

export function AetherBrainPanel(props: AetherPanelProps) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<AetherMemory["category"] | "">("");
  const [showSuperseded, setShowSuperseded] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [task, setTask] = useState("");
  const list = useAetherQuery(
    aether.brainList,
    props.target,
    {
      projectId: props.projectId,
      ...(query.trim() ? { query } : {}),
      ...(category ? { category } : {}),
      includeSuperseded: showSuperseded,
    },
    `brain:${props.projectId}:${query}:${category}:${showSuperseded}`,
  );
  const upsert = useAetherAction(aether.brainUpsert, props.target);
  const action = useAetherAction(aether.brainAction, props.target);
  const retrieve = useAetherAction(aether.brainRetrieve, props.target);
  const [retrieved, setRetrieved] = useState<Awaited<ReturnType<typeof retrieve.invoke>>>(null);

  const refresh = () => {
    list.reload();
    props.onChanged();
  };
  const act = async (
    id: string,
    kind: "pin" | "unpin" | "verify" | "reject" | "restore" | "delete",
  ) => {
    await action.invoke({ projectId: props.projectId, id, action: kind });
    refresh();
  };
  const save = async () => {
    if (!draft || !draft.title.trim() || !draft.content.trim()) return;
    const saved = await upsert.invoke({
      projectId: props.projectId,
      ...(draft.id ? { id: draft.id } : {}),
      ...(draft.supersedes ? { supersedes: draft.supersedes } : {}),
      category: draft.category,
      title: draft.title,
      content: draft.content,
    });
    if (saved) {
      setDraft(null);
      refresh();
    }
  };

  return (
    <div className="flex max-w-5xl flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-60 flex-1">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={gt("Search memories")}
            aria-label={gt("Search memories")}
          />
        </div>
        <select
          aria-label={gt("Category")}
          className="h-8 rounded-md border border-input bg-background px-2 text-sm"
          value={category}
          onChange={(event) => setCategory(event.target.value as AetherMemory["category"] | "")}
        >
          <option value="">{gt("All categories")}</option>
          {AetherMemoryCategory.literals.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={showSuperseded}
            onChange={(event) => setShowSuperseded(event.target.checked)}
          />
          <T>Show superseded</T>
        </label>
        <Button
          variant="outline"
          onClick={() => setDraft({ category: "decision", title: "", content: "" })}
        >
          <PlusIcon />
          <T>Add memory</T>
        </Button>
      </div>

      {draft ? (
        <div className="flex flex-col gap-2 rounded-lg border border-primary/40 bg-card p-4">
          <div className="text-sm font-semibold">
            {draft.supersedes ? (
              <T>Supersede memory</T>
            ) : draft.id ? (
              <T>Correct memory</T>
            ) : (
              <T>New memory</T>
            )}
          </div>
          <div className="flex gap-2">
            <select
              aria-label={gt("Category")}
              className="h-8 rounded-md border border-input bg-background px-2 text-sm"
              value={draft.category}
              onChange={(event) =>
                setDraft({ ...draft, category: event.target.value as AetherMemory["category"] })
              }
            >
              {AetherMemoryCategory.literals.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <Input
              value={draft.title}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
              placeholder={gt("Title")}
              aria-label={gt("Title")}
            />
          </div>
          <Textarea
            rows={5}
            value={draft.content}
            onChange={(event) => setDraft({ ...draft, content: event.target.value })}
            placeholder={gt("What should every agent know?")}
            aria-label={gt("Content")}
          />
          {upsert.error ? (
            <p className="text-sm text-destructive-foreground">{upsert.error}</p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDraft(null)}>
              <T>Cancel</T>
            </Button>
            <Button onClick={() => void save()} disabled={upsert.pending}>
              <T>Save</T>
            </Button>
          </div>
        </div>
      ) : null}

      {action.error ? <p className="text-sm text-destructive-foreground">{action.error}</p> : null}
      {list.loading && !list.data ? <Spinner className="size-5" /> : null}
      {list.data && list.data.memories.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          {query ? (
            <T>No memories match this search.</T>
          ) : (
            <T>No memories yet. Initialize the Brain from the overview, or add one.</T>
          )}
        </p>
      ) : null}
      <ul className="flex flex-col gap-2">
        {list.data?.memories.map((memory) => (
          <li
            key={memory.id}
            className={cn(
              "rounded-lg border border-border p-3",
              memory.status === "superseded" && "opacity-60",
            )}
          >
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {memory.pinned ? (
                    <PinIcon className="size-3.5 text-primary" aria-label={gt("Pinned")} />
                  ) : null}
                  <span className="font-medium">{memory.title}</span>
                  <Badge variant="outline">{memory.category}</Badge>
                  <Badge variant={VERIFICATION_VARIANT[memory.verification]}>
                    {memory.verification}
                  </Badge>
                  {memory.status === "superseded" ? (
                    <Badge variant="secondary">{gt("superseded")}</Badge>
                  ) : null}
                  <span className="text-xs text-muted-foreground">
                    {memory.originator} · {new Date(memory.updatedAt).toLocaleDateString()}
                  </span>
                </div>
                <p className="mt-1 line-clamp-4 text-sm whitespace-pre-wrap text-muted-foreground">
                  {memory.content}
                </p>
                {memory.evidence.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {memory.evidence.slice(0, 4).map((evidence) => (
                      <code
                        key={`${evidence.kind}:${evidence.ref}:${evidence.line ?? ""}`}
                        className="rounded bg-muted px-1.5 py-0.5 text-xs"
                      >
                        {evidence.kind}:{evidence.ref}
                        {evidence.line ? `:${evidence.line}` : ""}
                      </code>
                    ))}
                    {memory.evidence.length > 4 ? (
                      <span className="text-xs text-muted-foreground">
                        +{memory.evidence.length - 4}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <div className="flex shrink-0 flex-wrap justify-end gap-1">
                {memory.status === "superseded" ? (
                  <Button
                    size="compact"
                    variant="ghost"
                    onClick={() => void act(memory.id, "restore")}
                  >
                    <T>Restore</T>
                  </Button>
                ) : (
                  <>
                    <Button
                      size="compact"
                      variant="ghost"
                      onClick={() => void act(memory.id, memory.pinned ? "unpin" : "pin")}
                    >
                      {memory.pinned ? gt("Unpin") : gt("Pin")}
                    </Button>
                    {memory.verification !== "verified" ? (
                      <Button
                        size="compact"
                        variant="ghost"
                        onClick={() => void act(memory.id, "verify")}
                      >
                        <T>Verify</T>
                      </Button>
                    ) : null}
                    {memory.verification !== "rejected" ? (
                      <Button
                        size="compact"
                        variant="ghost"
                        onClick={() => void act(memory.id, "reject")}
                      >
                        <T>Reject</T>
                      </Button>
                    ) : null}
                    <Button
                      size="compact"
                      variant="ghost"
                      onClick={() =>
                        setDraft({
                          id: memory.id,
                          category: memory.category,
                          title: memory.title,
                          content: memory.content,
                        })
                      }
                    >
                      <T>Edit</T>
                    </Button>
                    <Button
                      size="compact"
                      variant="ghost"
                      onClick={() =>
                        setDraft({
                          supersedes: memory.id,
                          category: memory.category,
                          title: memory.title,
                          content: memory.content,
                        })
                      }
                    >
                      <T>Supersede</T>
                    </Button>
                  </>
                )}
                <Button
                  size="compact"
                  variant="ghost-destructive"
                  onClick={() => void act(memory.id, "delete")}
                >
                  <T>Delete</T>
                </Button>
              </div>
            </div>
          </li>
        ))}
      </ul>

      <section className="mt-4 rounded-lg border border-border p-4">
        <h3 className="text-sm font-semibold">
          <T>Preview retrieval</T>
        </h3>
        <p className="mb-2 text-sm text-muted-foreground">
          <T>See exactly what a new provider session would receive for a task.</T>
        </p>
        <div className="flex gap-2">
          <Input
            value={task}
            onChange={(event) => setTask(event.target.value)}
            placeholder={gt("Describe a development task")}
            aria-label={gt("Task")}
          />
          <Button
            variant="outline"
            disabled={!task.trim() || retrieve.pending}
            onClick={() =>
              void retrieve.invoke({ projectId: props.projectId, task }).then(setRetrieved)
            }
          >
            <T>Retrieve</T>
          </Button>
        </div>
        {retrieved ? (
          <div className="mt-3 flex flex-col gap-2">
            <div className="text-xs text-muted-foreground">
              {gt("{count, plural, one {{count} memory} other {{count} memories}}", {
                count: retrieved.memories.length,
              })}
              {retrieved.skills.length > 0
                ? ` · ${retrieved.skills.map((skill) => `${skill.id.split(":").pop()} (${skill.reasons.join("; ")})`).join(", ")}`
                : ""}
              {retrieved.omitted > 0
                ? ` · ${gt("{count} omitted by the budget", { count: retrieved.omitted })}`
                : ""}
            </div>
            <pre className="max-h-96 overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap">
              {retrieved.context ||
                gt("Nothing relevant; the session would start without Brain context.")}
            </pre>
          </div>
        ) : null}
      </section>
    </div>
  );
}
