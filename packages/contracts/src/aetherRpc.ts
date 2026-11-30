import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";

import {
  AetherBrowseStatus,
  AetherControlUpdateInput,
  AetherError,
  AetherFindingUpdateInput,
  AetherGraph,
  AetherGraphInput,
  AetherHistoryIndexResult,
  AetherHistoryRecoverInput,
  AetherHistorySearchInput,
  AetherHistorySearchResult,
  AetherHistorySessionDetail,
  AetherHistorySessionInput,
  AetherMemory,
  AetherMemoryActionInput,
  AetherMemoryListInput,
  AetherMemoryListResult,
  AetherMemoryUpsertInput,
  AetherOnboardResult,
  AetherOverview,
  AetherProjectFallback,
  AetherProjectInput,
  AetherRetrieveInput,
  AetherRetrieveResult,
  AetherScanInput,
  AetherScanResult,
  AetherSecurityOverview,
  AetherSkillActivateInput,
  AetherSkillActivateResult,
  AetherSkillListResult,
  AetherSkillReadInput,
  AetherSkillReadResult,
  AetherSkillUpdateInput,
} from "./aether.ts";
import { EnvironmentAuthorizationError } from "./auth.ts";

export const AETHER_WS_METHODS = {
  aetherOverview: "aether.overview",
  aetherBrainOnboard: "aether.brain.onboard",
  aetherBrainList: "aether.brain.list",
  aetherBrainUpsert: "aether.brain.upsert",
  aetherBrainAction: "aether.brain.action",
  aetherBrainRetrieve: "aether.brain.retrieve",
  aetherHistoryIndex: "aether.history.index",
  aetherHistorySearch: "aether.history.search",
  aetherHistorySession: "aether.history.session",
  aetherHistoryRecover: "aether.history.recover",
  aetherGraphGet: "aether.graph.get",
  aetherSkillsList: "aether.skills.list",
  aetherSkillsRead: "aether.skills.read",
  aetherSkillsUpdate: "aether.skills.update",
  aetherSkillsActivate: "aether.skills.activate",
  aetherSecurityOverview: "aether.security.overview",
  aetherSecurityScan: "aether.security.scan",
  aetherSecurityUpdateFinding: "aether.security.updateFinding",
  aetherSecurityUpdateControl: "aether.security.updateControl",
  aetherFallbackGet: "aether.fallback.get",
  aetherFallbackSet: "aether.fallback.set",
  aetherBrowseStatus: "aether.browse.status",
  aetherBrowseReconnect: "aether.browse.reconnect",
} as const;

const error = Schema.Union([AetherError, EnvironmentAuthorizationError]);
const M = AETHER_WS_METHODS;

export const AETHER_RPCS = [
  Rpc.make(M.aetherOverview, { payload: AetherProjectInput, success: AetherOverview, error }),
  Rpc.make(M.aetherBrainOnboard, {
    payload: AetherProjectInput,
    success: AetherOnboardResult,
    error,
  }),
  Rpc.make(M.aetherBrainList, {
    payload: AetherMemoryListInput,
    success: AetherMemoryListResult,
    error,
  }),
  Rpc.make(M.aetherBrainUpsert, { payload: AetherMemoryUpsertInput, success: AetherMemory, error }),
  Rpc.make(M.aetherBrainAction, { payload: AetherMemoryActionInput, success: Schema.Void, error }),
  Rpc.make(M.aetherBrainRetrieve, {
    payload: AetherRetrieveInput,
    success: AetherRetrieveResult,
    error,
  }),
  Rpc.make(M.aetherHistoryIndex, {
    payload: AetherProjectInput,
    success: AetherHistoryIndexResult,
    error,
  }),
  Rpc.make(M.aetherHistorySearch, {
    payload: AetherHistorySearchInput,
    success: AetherHistorySearchResult,
    error,
  }),
  Rpc.make(M.aetherHistorySession, {
    payload: AetherHistorySessionInput,
    success: AetherHistorySessionDetail,
    error,
  }),
  Rpc.make(M.aetherHistoryRecover, {
    payload: AetherHistoryRecoverInput,
    success: AetherMemory,
    error,
  }),
  Rpc.make(M.aetherGraphGet, { payload: AetherGraphInput, success: AetherGraph, error }),
  Rpc.make(M.aetherSkillsList, {
    payload: AetherProjectInput,
    success: AetherSkillListResult,
    error,
  }),
  Rpc.make(M.aetherSkillsRead, {
    payload: AetherSkillReadInput,
    success: AetherSkillReadResult,
    error,
  }),
  Rpc.make(M.aetherSkillsUpdate, { payload: AetherSkillUpdateInput, success: Schema.Void, error }),
  Rpc.make(M.aetherSkillsActivate, {
    payload: AetherSkillActivateInput,
    success: AetherSkillActivateResult,
    error,
  }),
  Rpc.make(M.aetherSecurityOverview, {
    payload: AetherProjectInput,
    success: AetherSecurityOverview,
    error,
  }),
  Rpc.make(M.aetherSecurityScan, { payload: AetherScanInput, success: AetherScanResult, error }),
  Rpc.make(M.aetherSecurityUpdateFinding, {
    payload: AetherFindingUpdateInput,
    success: Schema.Void,
    error,
  }),
  Rpc.make(M.aetherSecurityUpdateControl, {
    payload: AetherControlUpdateInput,
    success: Schema.Void,
    error,
  }),
  Rpc.make(M.aetherFallbackGet, {
    payload: AetherProjectInput,
    success: AetherProjectFallback,
    error,
  }),
  Rpc.make(M.aetherFallbackSet, { payload: AetherProjectFallback, success: Schema.Void, error }),
  Rpc.make(M.aetherBrowseStatus, {
    payload: Schema.Struct({}),
    success: AetherBrowseStatus,
    error,
  }),
  Rpc.make(M.aetherBrowseReconnect, {
    payload: Schema.Struct({}),
    success: AetherBrowseStatus,
    error,
  }),
] as const;
