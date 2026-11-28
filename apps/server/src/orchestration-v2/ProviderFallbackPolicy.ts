import type {
  OrchestrationV2ProviderFailureClass,
  ProviderFallbackSettings,
  ProviderFallbackTarget,
  ServerProvider,
  ServerProviderModelBilling,
} from "@t3tools/contracts";

export type FallbackTrigger = "usage_limit" | "provider_unavailable";

export type FallbackIneligibleReason =
  | "failed-provider"
  | "already-tried"
  | "provider-missing"
  | "provider-disabled"
  | "provider-not-ready"
  | "not-authenticated"
  | "model-missing"
  | "not-free";

export interface FallbackCandidate {
  readonly target: ProviderFallbackTarget;
  readonly displayName: string;
  readonly billing: ServerProviderModelBilling;
  /** True for entries from the configured chain; false for extra options offered to the user. */
  readonly configured: boolean;
  readonly ineligible: FallbackIneligibleReason | null;
}

export interface FallbackPlan {
  readonly trigger: FallbackTrigger;
  readonly mode: ProviderFallbackSettings["mode"];
  readonly candidates: ReadonlyArray<FallbackCandidate>;
  /** The target automatic mode switches to; null when no configured target is eligible. */
  readonly next: ProviderFallbackTarget | null;
}

/** Which failures may move a thread to another provider. Other failures stay put. */
export function fallbackTrigger(input: {
  readonly failureClass: OrchestrationV2ProviderFailureClass | undefined;
  readonly failedProvider: Pick<ServerProvider, "status"> | undefined;
}): FallbackTrigger | null {
  if (input.failureClass === "usage_limit") return "usage_limit";
  if (
    (input.failureClass === "provider_error" || input.failureClass === "transport_error") &&
    (input.failedProvider === undefined || input.failedProvider.status !== "ready")
  ) {
    return "provider_unavailable";
  }
  return null;
}

const SUBSCRIPTION_AUTH =
  /subscription|chatgpt|claude (pro|max|team|enterprise)|google (ai|account)|oauth-personal/i;
const USAGE_AUTH = /api[ -]?key|vertex|console|agent-platform|enterprise api/i;

/**
 * A model's billing. The adapter's own classification wins, including `unknown`; otherwise a signed-in plan
 * marks the instance's models as subscription-covered. Anything unproven is `unknown`.
 */
export function modelBilling(
  provider: Pick<ServerProvider, "auth" | "models">,
  slug: string,
): ServerProviderModelBilling {
  const model = provider.models.find(
    (candidate) => candidate.slug === slug || candidate.aliases?.includes(slug),
  );
  if (model?.billing !== undefined) return model.billing;
  if (provider.auth.endpoint !== undefined) return "unknown";
  const auth = `${provider.auth.type ?? ""} ${provider.auth.label ?? ""}`;
  if (USAGE_AUTH.test(auth)) return "usage";
  if (provider.auth.status === "authenticated" && SUBSCRIPTION_AUTH.test(auth)) {
    return "subscription";
  }
  return "unknown";
}

const defaultModel = (provider: ServerProvider) =>
  provider.models.find((model) => model.isDefault && !model.isLegacy) ??
  provider.models.find((model) => !model.isLegacy);

export function planProviderFallback(input: {
  readonly trigger: FallbackTrigger;
  readonly failed: ProviderFallbackTarget;
  readonly settings: ProviderFallbackSettings;
  readonly providers: ReadonlyArray<ServerProvider>;
  /** Instances that already failed in this recovery episode; never retried, so no loops. */
  readonly attemptedInstanceIds: ReadonlySet<string>;
}): FallbackPlan {
  const byId = new Map(
    input.providers.map((provider) => [provider.instanceId as string, provider]),
  );
  const judge = (target: ProviderFallbackTarget, configured: boolean): FallbackCandidate => {
    const provider = byId.get(target.instanceId);
    const billing = provider ? modelBilling(provider, target.model) : "unknown";
    const ineligible: FallbackIneligibleReason | null =
      target.instanceId === input.failed.instanceId
        ? "failed-provider"
        : input.attemptedInstanceIds.has(target.instanceId)
          ? "already-tried"
          : provider === undefined
            ? "provider-missing"
            : !provider.enabled
              ? "provider-disabled"
              : provider.status !== "ready"
                ? "provider-not-ready"
                : provider.auth.status === "unauthenticated"
                  ? "not-authenticated"
                  : !provider.models.some(
                        (model) =>
                          model.slug === target.model || model.aliases?.includes(target.model),
                      )
                    ? "model-missing"
                    : input.settings.freeModelsOnly && billing !== "free" && billing !== "local"
                      ? "not-free"
                      : null;
    return {
      target,
      displayName: provider?.displayName ?? target.instanceId,
      billing,
      configured,
      ineligible,
    };
  };

  const configured = input.settings.chain.map((target) => judge(target, true));
  const listed = new Set(input.settings.chain.map((target) => target.instanceId));
  // Ask mode also offers every other ready provider at its default model, labelled with billing.
  const offered = input.providers
    .filter((provider) => !listed.has(provider.instanceId) && provider.enabled)
    .flatMap((provider) => {
      const model = defaultModel(provider);
      return model ? [judge({ instanceId: provider.instanceId, model: model.slug }, false)] : [];
    });
  const candidates = [...configured, ...offered];
  return {
    trigger: input.trigger,
    mode: input.settings.mode,
    candidates,
    next:
      input.settings.mode === "auto"
        ? (configured.find((candidate) => candidate.ineligible === null)?.target ?? null)
        : null,
  };
}
