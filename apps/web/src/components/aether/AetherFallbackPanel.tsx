import {
  modelBilling,
  type EnvironmentId,
  type ProviderFallbackSettings,
  type ServerProvider,
} from "@t3tools/contracts";
import { isReasoningSelect } from "@t3tools/client-runtime/model-traits";
import { T, useGT } from "gt-react";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { aether } from "../../state/aether";
import { useEnvironmentProviders } from "../../state/environments";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";
import type { AetherPanelProps } from "./AetherWorkspacePage";
import { useAetherAction, useAetherQuery } from "./useAether";

type Policy = ProviderFallbackSettings;

const BILLING_VARIANT = {
  free: "success",
  local: "success",
  subscription: "info",
  usage: "error",
  unknown: "warning",
} as const;

/** Shared by the global setting and the project override. */
function FallbackPolicyEditor(props: {
  readonly environmentId: EnvironmentId;
  readonly value: Policy;
  readonly onChange: (next: Policy) => void;
  readonly disabled?: boolean;
}) {
  const gt = useGT();
  const providers: ReadonlyArray<ServerProvider> =
    useEnvironmentProviders().get(props.environmentId) ?? [];
  const [adding, setAdding] = useState("");
  const policy = props.value;
  const providerOf = (instanceId: string) => providers.find((p) => p.instanceId === instanceId);
  // Same classification automatic fallback uses, so the badge matches what it will pick.
  const billingOf = (instanceId: string, slug: string) => {
    const provider = providerOf(instanceId);
    return provider ? modelBilling(provider, slug) : "unknown";
  };
  const modelOf = (instanceId: string, slug: string) =>
    providerOf(instanceId)?.models.find((m) => m.slug === slug || m.aliases?.includes(slug));
  const set = (patch: Partial<Policy>) => props.onChange({ ...policy, ...patch });
  // An empty value drops the selection, so the switch uses the provider's default effort.
  const setEffort = (index: number, optionId: string, value: string) =>
    set({
      chain: policy.chain.map((target, i) => {
        if (i !== index) return target;
        const kept = (target.options ?? []).filter((option) => option.id !== optionId);
        const options = value ? [...kept, { id: optionId, value }] : kept;
        const { options: _previous, ...rest } = target;
        return options.length > 0 ? { ...rest, options } : rest;
      }),
    });
  const move = (index: number, delta: number) => {
    const chain = [...policy.chain];
    const [entry] = chain.splice(index, 1);
    chain.splice(index + delta, 0, entry!);
    set({ chain });
  };
  const options = providers.flatMap((provider) =>
    provider.enabled
      ? provider.models.map((model) => ({
          key: `${provider.instanceId}|${model.slug}`,
          label: `${provider.displayName ?? provider.instanceId} · ${model.name}`,
          billing: modelBilling(provider, model.slug),
        }))
      : [],
  );
  const modes: ReadonlyArray<{ id: Policy["mode"]; title: string; body: string }> = [
    {
      id: "ask",
      title: gt("Ask me"),
      body: gt(
        "Stop and offer the eligible providers in the conversation. Nothing switches without you.",
      ),
    },
    {
      id: "wait",
      title: gt("Wait and resume"),
      body: gt("Keep the current provider and resume when its limit resets."),
    },
    {
      id: "auto",
      title: gt("Continue automatically"),
      body: gt("Hand the thread to the next eligible provider in the chain below."),
    },
  ];

  return (
    <fieldset disabled={props.disabled} className="flex flex-col gap-4 disabled:opacity-60">
      <div className="grid gap-2 md:grid-cols-3">
        {modes.map((mode) => (
          <label
            key={mode.id}
            className="flex cursor-pointer gap-2 rounded-lg border border-border p-3 has-checked:border-primary has-checked:bg-primary/5"
          >
            <input
              type="radio"
              name={`mode-${props.environmentId}`}
              checked={policy.mode === mode.id}
              onChange={() => set({ mode: mode.id })}
              className="mt-1"
            />
            <span>
              <span className="block text-sm font-medium">{mode.title}</span>
              <span className="block text-xs text-muted-foreground">{mode.body}</span>
            </span>
          </label>
        ))}
      </div>
      <label className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
        <span>
          <span className="block text-sm font-medium">
            <T>Free Models Only</T>
          </span>
          <span className="block text-xs text-muted-foreground">
            <T>
              Automatic fallback never picks a usage-billed model or one whose billing is unknown.
            </T>
          </span>
        </span>
        <Switch
          checked={policy.freeModelsOnly}
          onCheckedChange={(freeModelsOnly) => set({ freeModelsOnly })}
        />
      </label>
      <div>
        <h4 className="mb-2 text-sm font-medium">
          <T>Fallback order</T>
        </h4>
        <ol className="flex flex-col gap-1.5">
          {policy.chain.map((target, index) => {
            const billing = billingOf(target.instanceId, target.model);
            const model = modelOf(target.instanceId, target.model);
            const effort = model?.capabilities?.optionDescriptors?.find(isReasoningSelect);
            // Prompt-injected values (such as ultrathink) only work from the composer.
            const choices =
              effort?.options.filter(
                (choice) => !effort.promptInjectedValues?.includes(choice.id),
              ) ?? [];
            const selected = effort
              ? target.options?.find((option) => option.id === effort.id)?.value
              : undefined;
            const defaultChoice = choices.find((choice) => choice.isDefault);
            const blocked = policy.freeModelsOnly && billing !== "free" && billing !== "local";
            return (
              <li
                key={`${target.instanceId}|${target.model}`}
                className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm"
              >
                <span className="w-5 text-xs text-muted-foreground tabular-nums">{index + 1}</span>
                <span className="min-w-0 flex-1 truncate">
                  {providerOf(target.instanceId)?.displayName ?? target.instanceId} ·{" "}
                  <span className="font-mono text-xs">{target.model}</span>
                </span>
                {effort && choices.length > 0 ? (
                  <select
                    aria-label={gt("Reasoning effort")}
                    className="h-7 rounded-md border border-input bg-background px-1.5 text-xs"
                    value={typeof selected === "string" ? selected : ""}
                    onChange={(event) => setEffort(index, effort.id, event.target.value)}
                  >
                    <option value="">
                      {defaultChoice
                        ? gt("Default ({label})", { label: defaultChoice.label })
                        : gt("Provider default")}
                    </option>
                    {choices.map((choice) => (
                      <option key={choice.id} value={choice.id}>
                        {choice.label}
                      </option>
                    ))}
                    {typeof selected === "string" && !choices.some((c) => c.id === selected) ? (
                      <option value={selected}>{selected}</option>
                    ) : null}
                  </select>
                ) : null}
                <Badge variant={BILLING_VARIANT[billing]}>{billing}</Badge>
                {blocked ? (
                  <span className="text-xs text-warning-foreground">
                    {gt("skipped by Free Models Only")}
                  </span>
                ) : null}
                {!model ? (
                  <span className="text-xs text-muted-foreground">
                    {gt("not currently available")}
                  </span>
                ) : null}
                <Button
                  size="icon-micro"
                  variant="ghost"
                  aria-label={gt("Move up")}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUpIcon />
                </Button>
                <Button
                  size="icon-micro"
                  variant="ghost"
                  aria-label={gt("Move down")}
                  disabled={index === policy.chain.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDownIcon />
                </Button>
                <Button
                  size="icon-micro"
                  variant="ghost"
                  aria-label={gt("Remove")}
                  onClick={() => set({ chain: policy.chain.filter((_, i) => i !== index) })}
                >
                  <XIcon />
                </Button>
              </li>
            );
          })}
        </ol>
        {policy.chain.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            <T>No fallback providers yet. Add them in the order Aether should try them.</T>
          </p>
        ) : null}
        <div className="mt-2 flex gap-2">
          <select
            aria-label={gt("Provider and model")}
            className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm"
            value={adding}
            onChange={(event) => setAdding(event.target.value)}
          >
            <option value="">{gt("Choose a provider and model")}</option>
            {options.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label} ({option.billing})
              </option>
            ))}
          </select>
          <Button
            variant="outline"
            disabled={!adding}
            onClick={() => {
              const [instanceId, model] = adding.split("|") as [string, string];
              if (!policy.chain.some((t) => t.instanceId === instanceId && t.model === model))
                set({ chain: [...policy.chain, { instanceId, model }] });
              setAdding("");
            }}
          >
            <PlusIcon />
            <T>Add</T>
          </Button>
        </div>
      </div>
    </fieldset>
  );
}

export function AetherFallbackPanel(props: AetherPanelProps) {
  const gt = useGT();
  const global = useEnvironmentSettings(
    props.target.environmentId,
    (settings) => settings.providerFallback,
  );
  const updateSettings = useUpdateEnvironmentSettings(props.target.environmentId);
  const project = useAetherQuery(
    aether.fallbackGet,
    props.target,
    { projectId: props.projectId },
    `fallback:${props.projectId}`,
  );
  const save = useAetherAction(aether.fallbackSet, props.target);
  const override = project.data?.override ?? null;
  const overridePolicy: Policy | null = override
    ? {
        mode: override.mode,
        freeModelsOnly: override.freeModelsOnly,
        chain: override.chain.flatMap((t) =>
          t.model ? [{ instanceId: t.instanceId, model: t.model }] : [],
        ),
      }
    : null;
  const setOverride = async (next: Policy | null) => {
    await save.invoke({ projectId: props.projectId, override: next });
    project.reload();
  };

  return (
    <div className="flex max-w-4xl flex-col gap-6 p-5">
      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-base font-semibold">
            <T>This project</T>
          </h2>
          <p className="text-sm text-muted-foreground">
            <T>
              Override what happens when this project&apos;s provider hits a usage limit or becomes
              unavailable.
            </T>
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Switch
            checked={overridePolicy !== null}
            onCheckedChange={(on) =>
              void setOverride(
                on
                  ? {
                      mode: global.mode,
                      freeModelsOnly: global.freeModelsOnly,
                      chain: [...global.chain],
                    }
                  : null,
              )
            }
          />
          {overridePolicy ? <T>Using a project-specific policy</T> : <T>Using the global policy</T>}
        </label>
        {overridePolicy ? (
          <FallbackPolicyEditor
            environmentId={props.target.environmentId}
            value={overridePolicy}
            onChange={(next) => void setOverride(next)}
            disabled={save.pending}
          />
        ) : null}
        {save.error ? <p className="text-sm text-destructive-foreground">{save.error}</p> : null}
      </section>
      <section className="flex flex-col gap-3 border-t border-border pt-5">
        <div>
          <h2 className="text-base font-semibold">
            <T>Global default</T>
          </h2>
          <p className="text-sm text-muted-foreground">
            {gt("Applies to every project without an override on this environment.")}
          </p>
        </div>
        <FallbackPolicyEditor
          environmentId={props.target.environmentId}
          value={global}
          onChange={(next) => updateSettings({ providerFallback: next })}
        />
      </section>
    </div>
  );
}
