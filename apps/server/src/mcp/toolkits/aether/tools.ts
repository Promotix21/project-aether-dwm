import { AetherMemoryCategory, OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const dependencies = [
  McpInvocationContext.McpInvocationContext,
  ThreadManagementService.ThreadManagementService,
];

const BrainSearchTool = Tool.make("aether_brain_search", {
  description:
    "Search this project's Aether Project Brain: requirements, decisions, corrections, known issues and past-session recaps, each with its source. Results ranked by relevance, pins and verification; superseded and rejected records are excluded. Pass id (a record ID shown in your context) to read one record in full when it was truncated. Verify against the workspace before relying on them.",
  parameters: Schema.Struct({
    query: Schema.optional(Schema.String),
    id: Schema.optional(Schema.String),
    limit: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 30 }))),
  }),
  success: Schema.Struct({
    memories: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        category: Schema.String,
        title: Schema.String,
        content: Schema.String,
        verification: Schema.String,
        sources: Schema.Array(Schema.String),
      }),
    ),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Search the Project Brain")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const BrainRecordTool = Tool.make("aether_brain_record", {
  description:
    "Record a durable project fact you established, such as a decision the user made, a rejected approach, a known issue or pending work, so later sessions on any provider know it. Cite files you checked. To replace an outdated record, pass its ID as supersedes (it is kept as history and stops being retrieved). Saved as unverified until the user verifies it; never record secrets.",
  parameters: Schema.Struct({
    category: AetherMemoryCategory,
    title: Schema.String,
    content: Schema.String,
    files: Schema.optional(Schema.Array(Schema.String)),
    supersedes: Schema.optional(Schema.String),
  }),
  success: Schema.Struct({ id: Schema.String, verification: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Record a Project Brain memory")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const SkillReadTool = Tool.make("aether_skill_read", {
  description:
    "Read the full instructions of a trusted Aether skill by name, for example one listed under Active Aether skills in your context.",
  parameters: Schema.Struct({ name: Schema.String }),
  success: Schema.Struct({
    name: Schema.String,
    description: Schema.String,
    instructions: Schema.String,
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Read an Aether skill")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const BrowseStatusTool = Tool.make("aether_browse_status", {
  description:
    "Check the owner's signed-in Chrome (OpenCode Browse) that Aether shares across providers. Call it before authenticated browser work, and after a provider or account switch. `ready` means the browse tools can drive the listed browser; any other state means authenticated work must stop and the user should press Reconnect in Aether. It never returns cookies, tokens or tab URLs, and it never falls back to T3 Preview.",
  success: Schema.Struct({
    state: Schema.String,
    ready: Schema.Boolean,
    detail: Schema.String,
    browsers: Schema.Array(Schema.String),
    tabCount: Schema.Number,
    next: Schema.String,
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies,
})
  .annotate(Tool.Title, "Check the signed-in browser")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const AetherToolkit = Toolkit.make(
  BrainSearchTool,
  BrainRecordTool,
  SkillReadTool,
  BrowseStatusTool,
);
