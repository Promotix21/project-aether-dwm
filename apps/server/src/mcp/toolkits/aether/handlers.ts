import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as AetherService from "../../../aether/AetherService.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { readThread } from "../../threadAccess.ts";
import { AetherToolkit } from "./tools.ts";

const failed = (cause: { readonly message: string }) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message: cause.message });

// Optional so hosts and test harnesses without the Aether service still build the toolkit.
const aetherService = Effect.serviceOption(AetherService.AetherService).pipe(
  Effect.flatMap((service) =>
    service._tag === "Some"
      ? Effect.succeed(service.value)
      : Effect.fail(
          new OrchestratorMcpFailure({
            code: "invalid_request",
            message: "Aether is not available on this server.",
          }),
        ),
  ),
);

const callerProject = readThread().pipe(
  Effect.map(({ projection }) => projection.thread.projectId),
);

const truncate = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

const handlers = {
  aether_brain_search: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const projectId = yield* callerProject;
      const aether = yield* aetherService;
      const result = yield* aether
        .listMemories({
          projectId,
          ...(input.query ? { query: input.query } : {}),
          ...(input.id ? { id: input.id } : {}),
          limit: input.limit ?? 10,
        })
        .pipe(Effect.mapError(failed));
      return {
        memories: result.memories
          .filter((memory) => memory.verification !== "rejected")
          .map((memory) => ({
            id: memory.id,
            category: memory.category,
            title: memory.title,
            content: truncate(memory.content, input.id ? 8000 : 1500),
            verification: memory.verification,
            sources: memory.evidence
              .slice(0, 4)
              .map((e) => (e.line ? `${e.ref}:${e.line}` : e.ref)),
          })),
      };
    }),
  ),
  aether_brain_record: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const projectId = yield* callerProject;
      const aether = yield* aetherService;
      const memory = yield* aether
        .upsertMemory({
          projectId,
          category: input.category,
          title: input.title,
          content: input.content,
          originator: "agent",
          ...(input.supersedes ? { supersedes: input.supersedes } : {}),
          evidence: (input.files ?? []).slice(0, 12).map((ref) => ({ kind: "file" as const, ref })),
        })
        .pipe(Effect.mapError(failed));
      return { id: memory.id, verification: memory.verification };
    }),
  ),
  aether_skill_read: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const projectId = yield* callerProject;
      const aether = yield* aetherService;
      const { skills } = yield* aether.listSkills(projectId).pipe(Effect.mapError(failed));
      const skill = skills.find(
        (entry) => entry.name === input.name && entry.trust === "trusted" && entry.enabled,
      );
      if (!skill) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: `No trusted, enabled skill named ${input.name}.`,
        });
      }
      const { body } = yield* aether.readSkill(projectId, skill.id).pipe(Effect.mapError(failed));
      return { name: skill.name, description: skill.description, instructions: body };
    }),
  ),
  aether_browse_status: McpToolAccess.readsAsCaller(() =>
    Effect.gen(function* () {
      const aether = yield* aetherService;
      const status = yield* aether.browseStatus().pipe(Effect.mapError(failed));
      const ready = status.state === "ready";
      return {
        state: status.state,
        ready,
        detail: status.detail,
        browsers: status.browsers,
        tabCount: status.tabCount,
        next: ready
          ? "Use the browse tools (status, tabs, execute) for authenticated sites; use preview_* only for localhost and UI checks."
          : "Do not use T3 Preview for authenticated sites. Tell the user the signed-in browser is unavailable and to press Reconnect in Aether.",
      };
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof AetherToolkit.tools>;

export const layer = McpToolAccess.toLayer(AetherToolkit, handlers);
