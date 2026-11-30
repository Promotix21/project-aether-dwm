import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";

import { appAtomRegistry } from "../../rpc/atomRegistry";

/** Threads whose next message starts a fresh provider session, keyed by thread, valued by when it was armed. */
const freshSessionArmsAtom = Atom.make<Readonly<Record<string, number>>>({}).pipe(Atom.keepAlive);

/** Armed fresh sessions that also carry Aether's continuation packet (Refresh Context, not `/clear`). */
const contextRefreshArmsAtom = Atom.make<Readonly<Record<string, number>>>({}).pipe(Atom.keepAlive);

export function armFreshSession(
  threadKey: string,
  options?: { readonly contextRefresh?: boolean },
): void {
  const armedAt = Date.now();
  appAtomRegistry.set(freshSessionArmsAtom, {
    ...appAtomRegistry.get(freshSessionArmsAtom),
    [threadKey]: armedAt,
  });
  const { [threadKey]: _previous, ...others } = appAtomRegistry.get(contextRefreshArmsAtom);
  appAtomRegistry.set(
    contextRefreshArmsAtom,
    options?.contextRefresh === true ? { ...others, [threadKey]: armedAt } : others,
  );
}

/** With `arm`, clears only that arm, so a send never consumes one made while it was in flight. */
export function disarmFreshSession(threadKey: string, arm?: number): void {
  const current = appAtomRegistry.get(freshSessionArmsAtom);
  if (current[threadKey] === undefined || (arm !== undefined && current[threadKey] !== arm)) return;
  const { [threadKey]: _removed, ...rest } = current;
  appAtomRegistry.set(freshSessionArmsAtom, rest);
  const { [threadKey]: _refresh, ...refreshRest } = appAtomRegistry.get(contextRefreshArmsAtom);
  appAtomRegistry.set(contextRefreshArmsAtom, refreshRest);
}

export function readContextRefreshArm(threadKey: string): boolean {
  return appAtomRegistry.get(contextRefreshArmsAtom)[threadKey] !== undefined;
}

export function useContextRefreshArmed(threadKey: string): boolean {
  return useAtomValue(contextRefreshArmsAtom)[threadKey] !== undefined;
}

export function readFreshSessionArm(threadKey: string): number | undefined {
  return appAtomRegistry.get(freshSessionArmsAtom)[threadKey];
}

export function useFreshSessionArmed(threadKey: string): boolean {
  return useAtomValue(freshSessionArmsAtom)[threadKey] !== undefined;
}
