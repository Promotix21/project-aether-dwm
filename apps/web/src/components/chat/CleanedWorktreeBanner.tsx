import type { EnvironmentId } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { FolderXIcon } from "lucide-react";
import { useState } from "react";
import { formatBytes } from "../../lib/formatBytes";
import { serverEnvironment } from "../../state/server";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";

/** Tells the user a storage cleanup removed this conversation's worktree and how it continues. */
export function useCleanedWorktreeBannerItem(input: {
  readonly environmentId: EnvironmentId;
  readonly threadId: string | null;
  readonly worktreePath: string | null;
  readonly branch: string | null;
}): ComposerBannerStackItem | null {
  const gt = useGT();
  const [dismissedPath, setDismissedPath] = useState<string | null>(null);
  const report = useAtomValue(
    serverEnvironment.storageCleanupReport({ environmentId: input.environmentId, input: {} }),
  );
  if (input.threadId === null || input.worktreePath === null) return null;
  if (report._tag !== "Success" || report.value === null || report.value.dryRun) return null;
  const removed = report.value.entries.find(
    (entry) =>
      entry.kind === "worktree" &&
      entry.outcome === "removed" &&
      entry.threadId === input.threadId &&
      entry.path === input.worktreePath,
  );
  if (removed === undefined || dismissedPath === input.worktreePath) return null;
  return {
    id: "cleaned-worktree",
    variant: "info",
    group: "environment",
    icon: <FolderXIcon />,
    title: gt("This conversation's worktree was cleaned up"),
    description:
      input.branch === null
        ? gt(
            "Storage cleanup removed {path}{freed}. The conversation history is kept. Your next message recreates the worktree.",
            {
              path: input.worktreePath,
              freed: removed.bytes === null ? "" : ` (${formatBytes(removed.bytes)})`,
            },
          )
        : gt(
            "Storage cleanup removed {path}{freed}. The conversation history and branch {branch} are kept. Your next message recreates the worktree from that branch.",
            {
              path: input.worktreePath,
              branch: input.branch,
              freed: removed.bytes === null ? "" : ` (${formatBytes(removed.bytes)})`,
            },
          ),
    dismissLabel: gt("Dismiss"),
    onDismiss: () => setDismissedPath(input.worktreePath),
  };
}
