import type { AetherSkill } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { ShieldAlertIcon } from "lucide-react";
import { useState } from "react";

import { aether } from "../../state/aether";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import type { AetherPanelProps } from "./AetherWorkspacePage";
import { useAetherAction, useAetherQuery } from "./useAether";

const TRUST_VARIANT = { trusted: "success", untrusted: "warning", blocked: "error" } as const;

export function AetherSkillsPanel(props: AetherPanelProps) {
  const gt = useGT();
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [task, setTask] = useState("");
  const list = useAetherQuery(
    aether.skillsList,
    props.target,
    { projectId: props.projectId },
    `skills:${props.projectId}`,
  );
  const body = useAetherQuery(
    aether.skillsRead,
    props.target,
    selected ? { projectId: props.projectId, id: selected } : null,
    `skill:${selected ?? ""}`,
  );
  const update = useAetherAction(aether.skillsUpdate, props.target);
  const activate = useAetherAction(aether.skillsActivate, props.target);
  const [activations, setActivations] = useState<Awaited<ReturnType<typeof activate.invoke>>>(null);

  const change = async (
    skill: AetherSkill,
    patch: { trust?: AetherSkill["trust"]; enabled?: boolean; autoActivate?: boolean },
  ) => {
    await update.invoke({ projectId: props.projectId, id: skill.id, ...patch });
    list.reload();
  };
  const needle = filter.trim().toLowerCase();
  const skills = (list.data?.skills ?? []).filter(
    (skill) =>
      needle === "" ||
      skill.name.includes(needle) ||
      skill.description.toLowerCase().includes(needle) ||
      skill.category.includes(needle),
  );
  const groups = Array.from(
    new Set(skills.map((skill) => `${skill.scope}/${skill.category}`)),
  ).sort();
  const current = list.data?.skills.find((skill) => skill.id === selected);

  return (
    <div className="flex h-full min-h-0">
      <div className="flex w-[24rem] shrink-0 flex-col border-r border-border">
        <div className="flex flex-col gap-2 border-b border-border p-3">
          <div className="relative">
            <Input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder={gt("Filter skills")}
              aria-label={gt("Filter skills")}
            />
          </div>
          <div className="flex gap-2">
            <Input
              value={task}
              onChange={(event) => setTask(event.target.value)}
              placeholder={gt("Test activation for a task")}
              aria-label={gt("Task")}
            />
            <Button
              variant="outline"
              disabled={!task.trim()}
              onClick={() =>
                void activate.invoke({ projectId: props.projectId, task }).then(setActivations)
              }
            >
              <T>Test</T>
            </Button>
          </div>
          {activations ? (
            <div className="text-xs">
              {activations.activations.length === 0 ? (
                <span className="text-muted-foreground">
                  <T>No skill would activate for this task.</T>
                </span>
              ) : (
                activations.activations.map((entry) => (
                  <div key={entry.id}>
                    <span className="font-medium">{entry.name}</span>{" "}
                    <span className="text-muted-foreground">({entry.reasons.join("; ")})</span>
                  </div>
                ))
              )}
            </div>
          ) : null}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {groups.map((group) => (
            <div key={group}>
              <div className="sticky top-0 bg-background/95 px-3 pt-3 pb-1 text-xs font-medium text-muted-foreground uppercase">
                {group}
              </div>
              {skills
                .filter((skill) => `${skill.scope}/${skill.category}` === group)
                .map((skill) => (
                  <button
                    key={skill.id}
                    type="button"
                    onClick={() => setSelected(skill.id)}
                    className={cn(
                      "flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-accent",
                      selected === skill.id && "bg-accent",
                      !skill.enabled && "opacity-60",
                    )}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-medium">{skill.name}</span>
                      <Badge variant={TRUST_VARIANT[skill.trust]}>{skill.trust}</Badge>
                      {skill.problems.length > 0 ? (
                        <ShieldAlertIcon
                          className="size-3.5 text-warning"
                          aria-label={gt("Has problems")}
                        />
                      ) : null}
                      <span className="ml-auto text-xs text-muted-foreground">
                        v{skill.version}
                      </span>
                    </div>
                    <span className="line-clamp-2 text-xs text-muted-foreground">
                      {skill.description}
                    </span>
                  </button>
                ))}
            </div>
          ))}
          {list.data ? (
            <div className="border-t border-border p-3 text-xs text-muted-foreground">
              <T>Skill folders:</T>
              <ul className="mt-1 font-mono">
                {list.data.roots.map((root) => (
                  <li key={root.path} className="break-all">
                    {root.scope}: {root.path}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
      <div className="min-w-0 flex-1 overflow-y-auto p-5">
        {current ? (
          <div className="flex flex-col gap-4">
            <div>
              <h2 className="text-lg font-semibold">{current.name}</h2>
              <p className="text-sm text-muted-foreground">{current.description}</p>
              <code className="text-xs break-all text-muted-foreground">{current.path}</code>
            </div>
            <div className="grid gap-3 rounded-lg border border-border p-4 text-sm md:grid-cols-3">
              <label className="flex items-center justify-between gap-2">
                <T>Enabled</T>
                <Switch
                  checked={current.enabled}
                  disabled={current.trust !== "trusted"}
                  onCheckedChange={(enabled) => void change(current, { enabled })}
                />
              </label>
              <label className="flex items-center justify-between gap-2">
                <T>Activate automatically</T>
                <Switch
                  checked={current.autoActivate}
                  onCheckedChange={(autoActivate) => void change(current, { autoActivate })}
                />
              </label>
              <div className="flex items-center justify-between gap-2">
                <T>Trust</T>
                <select
                  aria-label={gt("Trust")}
                  className="h-8 rounded-md border border-input bg-background px-2"
                  value={current.trust}
                  onChange={(event) =>
                    void change(current, {
                      trust: event.target.value as AetherSkill["trust"],
                      ...(event.target.value === "trusted" ? { enabled: true } : {}),
                    })
                  }
                >
                  <option value="trusted">{gt("trusted")}</option>
                  <option value="untrusted">{gt("untrusted")}</option>
                  <option value="blocked">{gt("blocked")}</option>
                </select>
              </div>
            </div>
            {current.trust !== "trusted" ? (
              <p className="rounded-md border border-warning/30 bg-warning/5 p-3 text-sm">
                <T>
                  Untrusted skills never reach a provider. Read the instructions below before
                  trusting a skill that came with a repository.
                </T>
              </p>
            ) : null}
            {current.problems.length > 0 ? (
              <ul className="rounded-md border border-warning/30 bg-warning/5 p-3 text-sm">
                {current.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            ) : null}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">
                <T>Permissions</T>
              </dt>
              <dd>{current.permissions.join(", ")}</dd>
              <dt className="text-muted-foreground">
                <T>Controls</T>
              </dt>
              <dd>{current.controls.join(", ") || "–"}</dd>
              <dt className="text-muted-foreground">
                <T>Keywords</T>
              </dt>
              <dd className="text-xs">{current.activation.keywords.join(", ") || "–"}</dd>
              <dt className="text-muted-foreground">
                <T>Paths</T>
              </dt>
              <dd className="font-mono text-xs">{current.activation.paths.join(", ") || "–"}</dd>
              <dt className="text-muted-foreground">
                <T>Dependencies</T>
              </dt>
              <dd className="font-mono text-xs">
                {current.activation.dependencies.join(", ") || "–"}
              </dd>
            </dl>
            {update.error ? (
              <p className="text-sm text-destructive-foreground">{update.error}</p>
            ) : null}
            <pre className="rounded-md bg-muted p-4 text-xs whitespace-pre-wrap">
              {body.data?.body ?? ""}
            </pre>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            <T>
              Skills are portable SKILL.md packages. Applicable trusted skills are added to provider
              sessions automatically, including after a provider switch.
            </T>
          </p>
        )}
      </div>
    </div>
  );
}
