import type { AetherBrowseState } from "@t3tools/contracts";

export type BrowseTone = "ok" | "warn" | "bad";

export const BROWSE_POLL_MS = 20_000;

export function browseTone(state: AetherBrowseState): BrowseTone {
  if (state === "ready") return "ok";
  return state === "no-browser" ? "warn" : "bad";
}

/** Reconnect helps only when the relay itself is down or rejecting; Chrome-side gaps need the browser. */
export function browseCanReconnect(state: AetherBrowseState): boolean {
  return state !== "ready" && state !== "no-browser";
}
