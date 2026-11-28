import {
  CommandId,
  MessageId,
  type OrchestrationV2Command,
  type OrchestrationV2ProviderFailureClass,
  type OrchestrationV2ThreadProjection,
  type ProviderFallbackTarget,
  type RunId,
} from "@t3tools/contracts";
import * as AetherService from "../aether/AetherService.ts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as Orchestrator from "./Orchestrator.ts";
import {
  fallbackTrigger,
  planProviderFallback,
  type FallbackPlan,
} from "./ProviderFallbackPolicy.ts";
import * as ThreadManagement from "./ThreadManagementService.ts";

const TRIGGER_CLASSES = new Set<OrchestrationV2ProviderFailureClass>([
  "usage_limit",
  "provider_error",
  "transport_error",
]);

export interface FallbackEpisode {
  readonly failedRunId: RunId;
  readonly failed: ProviderFallbackTarget;
  readonly failureClass: OrchestrationV2ProviderFailureClass;
  readonly failureMessage: string;
  /** Every instance that failed back to back in this episode, the failed one included. */
  readonly attemptedInstanceIds: ReadonlySet<string>;
}

type EpisodeProjection = Pick<OrchestrationV2ThreadProjection, "runs" | "turnItems">;

const runFailure = (projection: EpisodeProjection, runId: RunId) => {
  const errors = projection.turnItems.filter(
    (item) => item.type === "error" && item.runId === runId,
  );
  const last = errors.at(-1);
  return last?.type === "error" ? last.failure : undefined;
};

/** The episode a thread is in when its latest run failed in a way fallback may handle. */
export function fallbackEpisode(projection: EpisodeProjection): FallbackEpisode | null {
  const runs = projection.runs.toSorted((left, right) => right.ordinal - left.ordinal);
  const latest = runs[0];
  if (latest === undefined || latest.status !== "failed") return null;
  const failure = runFailure(projection, latest.id);
  if (failure === undefined || !TRIGGER_CLASSES.has(failure.class)) return null;
  const attempted = new Set<string>();
  for (const run of runs) {
    const runFailed = run.status === "failed" ? runFailure(projection, run.id) : undefined;
    if (runFailed === undefined || !TRIGGER_CLASSES.has(runFailed.class)) break;
    attempted.add(run.providerInstanceId);
  }
  return {
    failedRunId: latest.id,
    failed: { instanceId: latest.providerInstanceId, model: latest.modelSelection.model },
    failureClass: failure.class,
    failureMessage: failure.message,
    attemptedInstanceIds: attempted,
  };
}

/**
 * Switch and continue. Command ids derive from the failed run, so a repeated event, a
 * second server or a restart cannot start the fallback twice.
 */
export function fallbackCommands(input: {
  readonly threadId: OrchestrationV2ThreadProjection["thread"]["id"];
  readonly episode: FallbackEpisode;
  readonly target: ProviderFallbackTarget;
  readonly reason: FallbackPlan["trigger"];
}): readonly [OrchestrationV2Command, OrchestrationV2Command] {
  const key = `${input.episode.failedRunId}:${input.target.instanceId}`;
  const why = input.reason === "usage_limit" ? "reached its usage limit" : "became unavailable";
  return [
    {
      type: "provider.switch",
      commandId: CommandId.make(`provider-fallback-switch:${key}`),
      threadId: input.threadId,
      modelSelection: {
        instanceId: input.target.instanceId,
        model: input.target.model,
        ...(input.target.options ? { options: input.target.options } : {}),
      } as never,
    },
    {
      type: "message.dispatch",
      commandId: CommandId.make(`provider-fallback-continue:${key}`),
      messageId: MessageId.make(`provider-fallback-continue:${key}`),
      threadId: input.threadId,
      text:
        `The previous provider (${input.episode.failed.instanceId}) ${why} and stopped mid-task. ` +
        "Check the workspace and git state, then continue the interrupted work from where it stopped.",
      attachments: [],
      dispatchMode: { type: "start_immediately" },
      createdBy: "agent",
      creationSource: "server",
    } as OrchestrationV2Command,
  ];
}

export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const threads = yield* ThreadManagement.ThreadManagementService;
    const registry = yield* ProviderRegistry.ProviderRegistry;
    const settings = yield* ServerSettings.ServerSettingsService;
    const aether = yield* Effect.serviceOption(AetherService.AetherService);
    const handle = Effect.fn("ProviderFallbackWorker.handle")(function* (
      threadId: OrchestrationV2ThreadProjection["thread"]["id"],
    ) {
      const global = (yield* settings.getSettings).providerFallback;
      const projection = yield* threads.getThreadProjection(threadId);
      // A project can override the global recovery mode, chain and Free Models Only setting.
      const override = Option.isSome(aether)
        ? yield* aether.value.getFallback(projection.thread.projectId).pipe(
            Effect.map((entry) => entry.override),
            Effect.orElseSucceed(() => null),
          )
        : null;
      const preferences = override
        ? {
            mode: override.mode,
            freeModelsOnly: override.freeModelsOnly,
            chain: override.chain.flatMap((target) =>
              target.model
                ? [
                    {
                      instanceId: target.instanceId,
                      model: target.model,
                      ...(target.options ? { options: target.options } : {}),
                    },
                  ]
                : [],
            ),
          }
        : global;
      if (preferences.mode !== "auto") return;
      const episode = fallbackEpisode(projection);
      if (episode === null) return;
      const providers = yield* registry.getProviders;
      const trigger = fallbackTrigger({
        failureClass: episode.failureClass,
        failedProvider: providers.find((p) => p.instanceId === episode.failed.instanceId),
      });
      if (trigger === null) return;
      const plan = planProviderFallback({
        trigger,
        failed: episode.failed,
        settings: preferences,
        providers,
        attemptedInstanceIds: episode.attemptedInstanceIds,
      });
      if (plan.next === null) {
        yield* Effect.logInfo("orchestration-v2.provider-fallback.exhausted", { threadId });
        return;
      }
      for (const command of fallbackCommands({
        threadId,
        episode,
        target: plan.next,
        reason: trigger,
      })) {
        yield* threads.dispatch(command);
      }
      yield* Effect.logInfo("orchestration-v2.provider-fallback.switched", {
        threadId,
        from: episode.failed.instanceId,
        to: plan.next.instanceId,
        trigger,
      });
    });
    yield* forkParked(
      Stream.runForEach(orchestrator.streamDomainEvents, (event) =>
        event.type === "run.updated" && event.payload.status === "failed"
          ? handle(event.payload.threadId).pipe(
              Effect.catchCause((cause) =>
                Effect.logWarning("orchestration-v2.provider-fallback.failed", { cause }),
              ),
            )
          : Effect.void,
      ),
    );
  }),
);
