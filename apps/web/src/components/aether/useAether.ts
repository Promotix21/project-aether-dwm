import { type AtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useAtomCommand } from "../../state/use-atom-command";

export interface AetherTarget {
  readonly environmentId: EnvironmentId;
}

type Command<I, A, E> = AtomCommand<{ environmentId: EnvironmentId; input: I }, A, E>;

const isUnavailable = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  (error as { _tag?: unknown })._tag === "EnvironmentRpcUnavailableError";

const describe = (error: unknown): string => {
  if (error && typeof error === "object") {
    const record = error as { reason?: unknown; message?: unknown };
    if (typeof record.reason === "string") return record.reason;
    if (typeof record.message === "string") return record.message;
  }
  return String(error);
};

/** Loads an Aether read RPC and reloads whenever `key` changes or `reload()` is called. */
export function useAetherQuery<I, A, E>(
  command: Command<I, A, E>,
  target: AetherTarget | null,
  input: I | null,
  key: string,
) {
  const run = useAtomCommand(command, { reportFailure: false });
  const [state, setState] = useState<{ key: string; data: A | null; error: string | null }>({
    key: "",
    data: null,
    error: null,
  });
  const [nonce, setNonce] = useState(0);
  const latest = useRef(0);
  const retries = useRef(0);
  const requestKey = target && input !== null ? `${target.environmentId}|${key}|${nonce}` : null;
  const fetchLatest = useEffectEvent((forKey: string) => {
    if (target === null || input === null) return;
    const id = ++latest.current;
    void run({ environmentId: target.environmentId, input }).then((result) => {
      if (id !== latest.current) return;
      const failure = result._tag === "Success" ? null : squashAtomCommandFailure(result);
      // The page can mount before the environment connects; retry instead of showing that.
      if (isUnavailable(failure) && retries.current < 20) {
        retries.current += 1;
        setTimeout(() => setNonce((n) => n + 1), 750);
        return;
      }
      retries.current = 0;
      setState(
        result._tag === "Success"
          ? { key: forKey, data: result.value, error: null }
          : { key: forKey, data: null, error: describe(squashAtomCommandFailure(result)) },
      );
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches server data for the selected project and query
  useEffect(() => {
    if (requestKey !== null) fetchLatest(requestKey);
  }, [requestKey]);

  return {
    ...state,
    loading: requestKey !== null && state.key !== requestKey,
    reload: () => setNonce((n) => n + 1),
  };
}

/** Runs an Aether mutation and reports its error text, if any. */
export function useAetherAction<I, A, E>(command: Command<I, A, E>, target: AetherTarget | null) {
  const run = useAtomCommand(command, { reportFailure: false });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invoke = async (input: I): Promise<A | null> => {
    if (!target) return null;
    setPending(true);
    setError(null);
    const result = await run({ environmentId: target.environmentId, input });
    setPending(false);
    if (result._tag === "Success") return result.value;
    setError(describe(squashAtomCommandFailure(result)));
    return null;
  };
  return { invoke, pending, error, clearError: () => setError(null) };
}
