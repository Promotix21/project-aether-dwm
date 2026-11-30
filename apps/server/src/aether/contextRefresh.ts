import type { OrchestrationV2TurnItem } from "@t3tools/contracts";

import { redact } from "./redact.ts";

/** Character budget of the whole packet. About 1.6k tokens; the existing handoff budget stays separate. */
const CONTINUATION_PACKET_BUDGET_CHARS = 6_500;

const OBJECTIVE_CHARS = 1_400;
const INSTRUCTION_CHARS = 700;
const OUTCOME_CHARS = 1_400;
const MAX_RECENT_INSTRUCTIONS = 3;
const MAX_OPEN_STEPS = 10;
const MAX_FILES = 25;
const MAX_COMMANDS = 6;

const VERIFICATION_COMMAND =
  /\b(test|vitest|jest|pytest|tsc|typecheck|lint|oxlint|eslint|build|check|cargo (?:test|check|build)|go (?:test|vet|build))\b/i;

type PacketItem = Pick<OrchestrationV2TurnItem, "type" | "ordinal"> & Record<string, unknown>;

export interface ContinuationPacketInput {
  /** Turn items of earlier runs only, in thread order. */
  readonly items: ReadonlyArray<OrchestrationV2TurnItem>;
  /** Message text by id, for user messages whose item body is deduplicated. */
  readonly messageText?: ReadonlyMap<string, string>;
  readonly cwd: string;
  readonly branch: string | null;
  readonly worktreePath: string | null;
  readonly previous: {
    readonly provider: string;
    readonly model: string;
    readonly usedTokens: number | null;
    readonly maxTokens: number | null;
  };
  readonly budgetChars?: number;
}

export interface ContinuationPacket {
  readonly text: string;
  readonly turnCount: number;
  /** Sections cut for budget or missing evidence, so the receiver is never told this is complete. */
  readonly omitted: ReadonlyArray<string>;
}

const clip = (value: string, limit: number): string => {
  const collapsed = value.replace(/\r/g, "").trim();
  return collapsed.length <= limit ? collapsed : `${collapsed.slice(0, limit - 1).trimEnd()}…`;
};

const userText = (
  item: Extract<OrchestrationV2TurnItem, { type: "user_message" }>,
  messageText: ReadonlyMap<string, string> | undefined,
): string => {
  const text = item.text.length > 0 ? item.text : (messageText?.get(item.messageId) ?? "");
  return text.trim();
};

const isSlashCommand = (text: string) => /^\/[a-z-]+(?:\s|$)/i.test(text);

/**
 * A deterministic continuation packet for a fresh native session on the same logical thread. It reuses
 * records Aether already holds, runs no model, and states plainly that it is a bounded extract.
 */
export function buildContinuationPacket(input: ContinuationPacketInput): ContinuationPacket {
  const budget = input.budgetChars ?? CONTINUATION_PACKET_BUDGET_CHARS;
  const omitted: Array<string> = [];
  const items = input.items as ReadonlyArray<PacketItem & OrchestrationV2TurnItem>;

  const users = items
    .filter(
      (item): item is Extract<OrchestrationV2TurnItem, { type: "user_message" }> =>
        item.type === "user_message",
    )
    .map((item) => userText(item, input.messageText))
    .filter((text) => text !== "" && !isSlashCommand(text));

  const assistants = items.filter(
    (item): item is Extract<OrchestrationV2TurnItem, { type: "assistant_message" }> =>
      item.type === "assistant_message" && item.text.trim() !== "",
  );
  const lastOutcome = assistants.at(-1);

  const todo = items
    .filter(
      (item): item is Extract<OrchestrationV2TurnItem, { type: "todo_list" }> =>
        item.type === "todo_list",
    )
    .at(-1);
  const openSteps = (todo?.steps ?? []).filter((step) => step.status !== "completed");

  const files = new Map<string, number>();
  for (const item of items) {
    if (item.type === "file_change") files.set(item.fileName, (files.get(item.fileName) ?? 0) + 1);
  }
  const fileNames = [...files.keys()];

  const commands = items.filter(
    (item): item is Extract<OrchestrationV2TurnItem, { type: "command_execution" }> =>
      item.type === "command_execution" &&
      item.status !== "running" &&
      VERIFICATION_COMMAND.test(item.input),
  );
  const recentCommands = commands.slice(-MAX_COMMANDS);

  const runIds = new Set(items.map((item) => item.runId).filter((id) => id !== null));
  const objective = users[0];
  const recent = users.slice(1).slice(-MAX_RECENT_INSTRUCTIONS);

  const sections: Array<{ readonly name: string; readonly body: string }> = [];
  if (objective !== undefined) {
    sections.push({ name: "Original objective", body: clip(objective, OBJECTIVE_CHARS) });
  } else omitted.push("original objective");
  if (recent.length > 0) {
    sections.push({
      name: "Latest instructions from the user (oldest first)",
      body: recent.map((text) => `- ${clip(text, INSTRUCTION_CHARS)}`).join("\n"),
    });
  }
  if (lastOutcome !== undefined) {
    sections.push({
      name: "Last reported outcome from the previous session",
      body: clip(lastOutcome.text, OUTCOME_CHARS),
    });
  } else omitted.push("previous outcome");
  if (openSteps.length > 0) {
    sections.push({
      name: "Unfinished plan steps",
      body: openSteps
        .slice(0, MAX_OPEN_STEPS)
        .map((step) => `- [${step.status}] ${clip(step.text, 200)}`)
        .join("\n"),
    });
  }
  if (fileNames.length > 0) {
    const shown = fileNames.slice(-MAX_FILES);
    sections.push({
      name: `Files this conversation edited (${fileNames.length})`,
      body: `${shown.map((name) => `- ${name}`).join("\n")}${
        fileNames.length > shown.length
          ? `\n- … and ${fileNames.length - shown.length} earlier`
          : ""
      }`,
    });
  }
  if (recentCommands.length > 0) {
    sections.push({
      name: "Recent build, test and check commands (results are exit codes only)",
      body: recentCommands
        .map((item) => {
          const failed = item.outputIndicatesFailure === true || (item.exitCode ?? 0) !== 0;
          const code = item.exitCode === undefined ? "" : ` (exit ${item.exitCode})`;
          return `- ${failed ? "FAILED" : "ok"}${code}: ${clip(item.input, 160)}`;
        })
        .join("\n"),
    });
  }

  const header = [
    "AETHER CONTEXT REFRESH: your native context was reset on purpose. This thread continues the same development objective.",
    `Previous session: ${input.previous.provider} · ${input.previous.model}${
      input.previous.usedTokens === null
        ? ""
        : ` · ${input.previous.usedTokens.toLocaleString("en-US")}${
            input.previous.maxTokens === null
              ? ""
              : ` of ${input.previous.maxTokens.toLocaleString("en-US")}`
          } tokens in context when refreshed`
    }.`,
    `Workspace: ${input.cwd}${input.branch === null ? "" : ` · branch ${input.branch}`}${
      input.worktreePath === null ? "" : ` · worktree ${input.worktreePath}`
    }. Committed and uncommitted changes are on disk, not in this packet.`,
  ].join("\n");

  const footerFor = (cut: ReadonlyArray<string>) =>
    [
      `This packet is a bounded extract of ${runIds.size} earlier turn${runIds.size === 1 ? "" : "s"}. It is not lossless${
        cut.length === 0 ? "" : `; left out: ${cut.join(", ")}`
      }.`,
      "Before editing, check `git status` and `git diff --stat`. Read only the files the task needs rather than re-reading the repository. For decisions, constraints or prior findings, use `aether_brain_search` before asking the user to repeat them. Ask the user when something essential is missing.",
    ].join("\n");

  const fixed = header.length + footerFor(omitted).length + 160;
  let remaining = Math.max(0, budget - fixed);
  const kept: Array<string> = [];
  for (const section of sections) {
    const block = `## ${section.name}\n${section.body}`;
    if (block.length + 2 <= remaining) {
      kept.push(block);
      remaining -= block.length + 2;
    } else if (remaining > 240) {
      kept.push(`## ${section.name}\n${clip(section.body, remaining - section.name.length - 12)}`);
      omitted.push(`part of "${section.name}"`);
      remaining = 0;
    } else {
      omitted.push(`"${section.name}"`);
    }
  }

  const text = redact([header, ...kept, footerFor(omitted)].join("\n\n"));
  return { text, turnCount: runIds.size, omitted };
}
