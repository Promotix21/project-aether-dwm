import type { ComponentProps } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { ComposerContextIndicator } from "./ComposerContextIndicator";

const snapshot = {
  usedTokens: 130_000,
  maxTokens: 200_000,
  usedPercentage: 65,
  remainingTokens: 70_000,
  remainingPercentage: 35,
  updatedAt: "2026-11-30T10:00:00.000Z",
} as ComponentProps<typeof ComposerContextIndicator>["snapshot"];

const base = (): ComponentProps<typeof ComposerContextIndicator> => ({
  threadKey: `thread-${Math.random()}`,
  sessionKey: "claude:pt-1",
  driver: "claudeAgent",
  providerLabel: "Claude (claude-d)",
  model: "Sonnet",
  effortLabel: "High",
  snapshot,
  limits: {
    checkedAt: "2026-11-30T10:00:00.000Z",
    windows: [
      {
        id: "s",
        kind: "session",
        label: "Session",
        usedPercent: 40,
        resetsAt: "2099-01-01T00:00:00.000Z",
      },
      { id: "w", kind: "weekly", label: "Weekly", usedPercent: 10 },
    ],
  },
  isWorking: false,
  workStartedAt: null,
  refreshArmed: false,
  refreshAvailable: true,
  compactAvailable: true,
  onRefresh: vi.fn(),
  onCancelRefresh: vi.fn(),
  onCompact: vi.fn(),
});

it("shows measured context and allowances, and refreshes only after confirmation", async () => {
  const props = base();
  await using screen = await render(<ComposerContextIndicator {...props} />, { router: false });
  await userEvent.click(screen.getByRole("button", { name: "Context usage and refresh" }));
  await expect.element(page.getByText("Claude (claude-d)")).toBeInTheDocument();
  await expect.element(page.getByText("Sonnet · High")).toBeInTheDocument();
  await expect.element(page.getByText(/130k \/ 200k · 65%/)).toBeInTheDocument();
  await expect.element(page.getByText("60% left", { exact: false })).toBeInTheDocument();
  await expect.element(page.getByText("90% left")).toBeInTheDocument();
  await userEvent.click(page.getByRole("button", { name: "Refresh context" }));
  expect(props.onRefresh).not.toHaveBeenCalled();
  await expect.element(page.getByText("Refresh context?")).toBeInTheDocument();
  await expect.element(page.getByText(/not lossless/)).toBeInTheDocument();
  const confirm = page.getByRole("alertdialog").getByRole("button", { name: "Refresh context" });
  await expect.element(confirm).toBeEnabled();
  // The dialog animates in; drive the keyboard so the check does not depend on animation timing.
  confirm.element().focus();
  await userEvent.keyboard("{Enter}");
  expect(props.onRefresh).toHaveBeenCalledTimes(1);
});

it("disables the refresh while the agent is working", async () => {
  await using screen = await render(<ComposerContextIndicator {...base()} isWorking />, {
    router: false,
  });
  await userEvent.click(screen.getByRole("button", { name: "Context usage and refresh" }));
  await expect.element(page.getByRole("button", { name: "Refresh context" })).toBeDisabled();
});

it("shows only the unavailable notice for Antigravity", async () => {
  await using screen = await render(
    <ComposerContextIndicator {...base()} driver="antigravity" providerLabel="Antigravity 1" />,
    { router: false },
  );
  await userEvent.click(screen.getByRole("button", { name: "Context usage and refresh" }));
  await expect
    .element(page.getByText("Context and subscription limit monitoring unavailable."))
    .toBeInTheDocument();
  await expect.element(page.getByText("Session")).not.toBeInTheDocument();
  await expect.element(page.getByText(/65%/)).not.toBeInTheDocument();
});
