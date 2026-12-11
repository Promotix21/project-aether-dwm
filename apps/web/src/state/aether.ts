import { WS_METHODS } from "@t3tools/contracts";
import { createEnvironmentRpcCommand } from "@t3tools/client-runtime/state/runtime";

import { connectionAtomRuntime } from "../connection/runtime";

// Aether pages load on demand and refresh after each action, so plain commands suffice.
export const aether = {
  overview: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:overview",
    tag: WS_METHODS.aetherOverview,
  }),
  brainOnboard: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:brain:onboard",
    tag: WS_METHODS.aetherBrainOnboard,
  }),
  brainList: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:brain:list",
    tag: WS_METHODS.aetherBrainList,
  }),
  brainUpsert: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:brain:upsert",
    tag: WS_METHODS.aetherBrainUpsert,
  }),
  brainAction: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:brain:action",
    tag: WS_METHODS.aetherBrainAction,
  }),
  brainRetrieve: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:brain:retrieve",
    tag: WS_METHODS.aetherBrainRetrieve,
  }),
  historyIndex: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:history:index",
    tag: WS_METHODS.aetherHistoryIndex,
  }),
  historySearch: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:history:search",
    tag: WS_METHODS.aetherHistorySearch,
  }),
  historySession: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:history:session",
    tag: WS_METHODS.aetherHistorySession,
  }),
  historyRecover: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:history:recover",
    tag: WS_METHODS.aetherHistoryRecover,
  }),
  graphGet: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:graph:get",
    tag: WS_METHODS.aetherGraphGet,
  }),
  skillsList: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:skills:list",
    tag: WS_METHODS.aetherSkillsList,
  }),
  skillsRead: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:skills:read",
    tag: WS_METHODS.aetherSkillsRead,
  }),
  skillsUpdate: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:skills:update",
    tag: WS_METHODS.aetherSkillsUpdate,
  }),
  skillsActivate: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:skills:activate",
    tag: WS_METHODS.aetherSkillsActivate,
  }),
  securityOverview: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:security:overview",
    tag: WS_METHODS.aetherSecurityOverview,
  }),
  securityScan: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:security:scan",
    tag: WS_METHODS.aetherSecurityScan,
  }),
  securityUpdateFinding: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:security:update-finding",
    tag: WS_METHODS.aetherSecurityUpdateFinding,
  }),
  securityUpdateControl: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:security:update-control",
    tag: WS_METHODS.aetherSecurityUpdateControl,
  }),
  fallbackGet: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:fallback:get",
    tag: WS_METHODS.aetherFallbackGet,
  }),
  fallbackSet: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:fallback:set",
    tag: WS_METHODS.aetherFallbackSet,
  }),
  browseStatus: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:browse:status",
    tag: WS_METHODS.aetherBrowseStatus,
  }),
  workspaceInspect: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:workspace:inspect",
    tag: WS_METHODS.aetherWorkspaceInspect,
  }),
  worktreeInspect: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:worktree:inspect",
    tag: WS_METHODS.aetherWorktreeInspect,
  }),
  workspaceRemap: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:workspace:remap",
    tag: WS_METHODS.aetherWorkspaceRemap,
  }),
  browseReconnect: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:aether:browse:reconnect",
    tag: WS_METHODS.aetherBrowseReconnect,
  }),
};
