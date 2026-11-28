/** Caps on delegate_task so recursive agents cannot spawn unbounded threads and worktrees. */
const positiveInt = (raw: string | undefined, fallback: number): number => {
  const value = Number(raw?.trim());
  return Number.isInteger(value) && value > 0 ? value : fallback;
};

export function delegationLimits(env: NodeJS.ProcessEnv = process.env) {
  return {
    /** A top-level thread's delegate is depth 1; its own delegate is depth 2. */
    maxDepth: positiveInt(env.AETHER_DELEGATION_MAX_DEPTH, 3),
    /** Delegated tasks running at once across this server. */
    maxActive: positiveInt(env.AETHER_DELEGATION_MAX_ACTIVE, 12),
  };
}
