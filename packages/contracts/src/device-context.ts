import type {
  CapabilityDescriptorV1,
  DeviceCapabilitySnapshotV1,
  DeviceObservationV1,
  JsonValue,
} from "./device.js";
import { isDeviceCapabilitySnapshotV1, isDeviceObservationV1 } from "./device.js";
import { isDevicePlaybookReportV1, type DevicePlaybookReportV1 } from "./device-playbook.js";
import {
  DEVICE_GRAPH_NODE_KINDS_V1,
  DEVICE_GRAPH_OWNER_KINDS_V1,
  type DeviceTaskGraphEdgeV1,
  type DeviceTaskGraphNodeKindV1,
  type DeviceGraphOwnerKindV1,
} from "./device-fabric.js";
import { isDeviceTaskGraphEdgeV1 } from "./device-fabric.js";

export const DEVICE_CONTEXT_SCHEMA_VERSION_V1 = "1.0" as const;
export const DEVICE_CONTEXT_PROVIDERS_V1 = ["model", "local_playbook"] as const;
export type DeviceContextProviderV1 = (typeof DEVICE_CONTEXT_PROVIDERS_V1)[number];
export const DEVICE_CONTEXT_REDACTION_CLASSES_V1 = ["public", "sensitive", "secret_adjacent", "untrusted"] as const;
export type DeviceContextRedactionClassV1 = (typeof DEVICE_CONTEXT_REDACTION_CLASSES_V1)[number];

export interface DeviceContextBudgetV1 {
  readonly maxTokens: number;
  readonly maxBytes: number;
  readonly usedTokens: number;
  readonly usedBytes: number;
}

export interface DeviceContextRelationshipV1 {
  readonly sourceDeviceId: string;
  readonly relation: string;
  readonly targetDeviceId: string;
  readonly provenance: readonly string[];
}

/** Runtime owners that a planner may assign graph nodes to for this context. */
export interface DeviceContextOwnerBindingV1 {
  readonly ownerKind: DeviceGraphOwnerKindV1;
  readonly ownerId: string;
  readonly targetDeviceIds: readonly string[];
}

export interface DeviceContextFactV1 {
  readonly id: string;
  readonly subjectId: string;
  readonly value: JsonValue;
  readonly source: string;
  readonly observedAt: string;
  readonly freshnessUntil: string;
  readonly provenance: readonly string[];
  readonly redactionClass: DeviceContextRedactionClassV1;
  readonly untrusted: boolean;
}

export interface DeviceContextPackV1 {
  readonly schemaVersion: typeof DEVICE_CONTEXT_SCHEMA_VERSION_V1;
  readonly id: string;
  readonly revision: string;
  readonly goal: string;
  readonly provider: DeviceContextProviderV1;
  readonly targetDeviceIds: readonly string[];
  /** Optional on records written before owner fencing was introduced. */
  readonly ownerBindings?: readonly DeviceContextOwnerBindingV1[];
  readonly relationships: readonly DeviceContextRelationshipV1[];
  readonly capabilitySnapshots: readonly DeviceCapabilitySnapshotV1[];
  readonly facts: readonly DeviceContextFactV1[];
  readonly policyRefs: readonly string[];
  readonly safetyRefs: readonly string[];
  readonly evidenceRefs: readonly string[];
  readonly budget: DeviceContextBudgetV1;
  readonly builtAt: string;
  readonly sourceDigest: string;
}

export interface DeviceGraphProposalNodeV1 {
  readonly id: string;
  readonly kind: DeviceTaskGraphNodeKindV1;
  readonly ownerKind: DeviceGraphOwnerKindV1;
  readonly ownerId: string;
  readonly targetDeviceId?: string;
  readonly capabilityId?: string;
  readonly dependencyNodeIds: readonly string[];
}

export interface DeviceGraphProposalV1 {
  readonly schemaVersion: typeof DEVICE_CONTEXT_SCHEMA_VERSION_V1;
  readonly proposalId: string;
  readonly contextPackId: string;
  readonly provider: DeviceContextProviderV1;
  readonly goal: string;
  readonly nodes: readonly DeviceGraphProposalNodeV1[];
  readonly edges: readonly DeviceTaskGraphEdgeV1[];
  readonly planningInputDigest: string;
  readonly generatedAt: string;
  readonly observationIds: readonly string[];
}

/** Concrete provider/model identity captured for a model planning attempt. */
export interface DeviceContextModelBindingV1 {
  readonly providerId: string;
  readonly providerRevision: string;
  readonly modelId: string;
  readonly modelRevision: string;
  /** Conversation and model-turn references carried into the durable trace. */
  readonly conversationId?: string;
  readonly modelTurnId?: string;
  /** Optional installed resource identity used by the planning runtime. */
  readonly resourceId?: string;
}

export const DEVICE_CONTEXT_HANDOFF_REASONS_V1 = [
  "provider_unavailable",
  "provider_error",
  "invalid_result",
  "provider_changed",
  "interrupted",
] as const;
export type DeviceContextHandoffReasonV1 = (typeof DEVICE_CONTEXT_HANDOFF_REASONS_V1)[number];

/** Evidence that a planning attempt moved to another provider or local playbook. */
export interface DeviceContextHandoffV1 {
  readonly fromPlanId: string;
  readonly fromProvider: DeviceContextProviderV1;
  readonly fromRevision: string;
  readonly toPlanId: string;
  readonly toProvider: DeviceContextProviderV1;
  readonly toRevision: string;
  readonly reason: DeviceContextHandoffReasonV1;
  readonly evidenceRefs: readonly string[];
  readonly handedOffAt: string;
}

/** Explicit recovery observation attached after an interrupted or unknown attempt. */
export interface DeviceContextRecoveryV1 {
  readonly sourcePlanId: string;
  readonly state: "recovered" | "unknown";
  readonly evidenceRefs: readonly string[];
  readonly recoveredAt: string;
}

export const DEVICE_CONTEXT_PLAN_STATES_V1 = ["planned", "running", "succeeded", "partial", "failed", "unknown"] as const;
export type DeviceContextPlanStateV1 = (typeof DEVICE_CONTEXT_PLAN_STATES_V1)[number];

/** Durable planning input/output link for model or deterministic local execution. */
export interface DeviceContextPlanJournalV1 {
  readonly schemaVersion: typeof DEVICE_CONTEXT_SCHEMA_VERSION_V1;
  readonly planId: string;
  readonly contextPackId: string;
  readonly provider: DeviceContextProviderV1;
  readonly revision: string;
  readonly modelBinding?: DeviceContextModelBindingV1;
  readonly state: DeviceContextPlanStateV1;
  readonly proposalId?: string;
  readonly playbookId?: string;
  readonly inputDigest: string;
  readonly evidenceRefs: readonly string[];
  readonly handoff?: DeviceContextHandoffV1;
  readonly recovery?: DeviceContextRecoveryV1;
  readonly report?: DevicePlaybookReportV1;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Portable, redacted planning state for an explicit PC/Mobile/Edge handoff.
 * The transport carrying this envelope supplies authentication separately.
 */
export interface DeviceContextRuntimeHandoffV1 {
  readonly schemaVersion: typeof DEVICE_CONTEXT_SCHEMA_VERSION_V1;
  readonly handoffId: string;
  readonly sourceRuntimeId: string;
  readonly targetRuntimeId: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly contextPack: DeviceContextPackV1;
  readonly plan: DeviceContextPlanJournalV1;
  readonly proposal?: DeviceGraphProposalV1;
  readonly payloadDigest: string;
}

export interface DeviceContextInputV1 {
  readonly id: string;
  readonly revision: string;
  readonly goal: string;
  readonly provider: DeviceContextProviderV1;
  readonly targetDeviceIds: readonly string[];
  readonly ownerBindings?: readonly DeviceContextOwnerBindingV1[];
  readonly relationships?: readonly DeviceContextRelationshipV1[];
  readonly capabilitySnapshots: readonly DeviceCapabilitySnapshotV1[];
  readonly observations: readonly DeviceObservationV1[];
  readonly policyRefs?: readonly string[];
  readonly safetyRefs?: readonly string[];
  readonly evidenceRefs?: readonly string[];
  readonly budget: { readonly maxTokens: number; readonly maxBytes: number };
  readonly builtAt: string;
  readonly sourceDigest: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown, max = 512): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const isTimestamp = (v: unknown): v is string => isString(v, 80) && Number.isFinite(Date.parse(v));
const isDigest = (v: unknown): v is string => typeof v === "string" && /^sha256:[0-9a-f]{64}$/u.test(v);
const isJson = (v: unknown): v is JsonValue => v === null || typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v)) || (Array.isArray(v) && v.every(isJson)) || (isRecord(v) && Object.values(v).every(isJson));
const only = (v: Record<string, unknown>, keys: readonly string[]) => Object.keys(v).every(k => keys.includes(k));
const strings = (v: unknown, max = 256): v is readonly string[] => Array.isArray(v) && v.length <= max && v.every(x => isString(x));
const uniqueStrings = (v: readonly string[]) => new Set(v).size === v.length;

function isDeviceContextOwnerBindingV1(v: unknown): v is DeviceContextOwnerBindingV1 {
  return isRecord(v) && only(v, ["ownerKind", "ownerId", "targetDeviceIds"])
    && DEVICE_GRAPH_OWNER_KINDS_V1.includes(v.ownerKind as DeviceGraphOwnerKindV1)
    && isString(v.ownerId)
    && strings(v.targetDeviceIds)
    && uniqueStrings(v.targetDeviceIds);
}

function isOwnerBindings(v: unknown): v is readonly DeviceContextOwnerBindingV1[] {
  return v === undefined || (Array.isArray(v) && v.length <= 64 && v.every(isDeviceContextOwnerBindingV1));
}

export function isDeviceContextBudgetV1(v: unknown): v is DeviceContextBudgetV1 {
  if (!isRecord(v) || !only(v, ["maxTokens", "maxBytes", "usedTokens", "usedBytes"])) return false;
  const maxTokens = v.maxTokens;
  const maxBytes = v.maxBytes;
  const usedTokens = v.usedTokens;
  const usedBytes = v.usedBytes;
  const isNonNegativeInteger = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
  return isNonNegativeInteger(maxTokens) && isNonNegativeInteger(maxBytes)
    && isNonNegativeInteger(usedTokens) && isNonNegativeInteger(usedBytes)
    && usedTokens <= maxTokens && usedBytes <= maxBytes;
}

export function isDeviceContextRelationshipV1(v: unknown): v is DeviceContextRelationshipV1 {
  return isRecord(v) && only(v, ["sourceDeviceId", "relation", "targetDeviceId", "provenance"])
    && isString(v.sourceDeviceId) && isString(v.relation, 128) && isString(v.targetDeviceId) && strings(v.provenance) && v.provenance.length > 0;
}

export function isDeviceContextFactV1(v: unknown): v is DeviceContextFactV1 {
  return isRecord(v) && only(v, ["id", "subjectId", "value", "source", "observedAt", "freshnessUntil", "provenance", "redactionClass", "untrusted"])
    && isString(v.id) && isString(v.subjectId) && isJson(v.value) && isString(v.source)
    && isTimestamp(v.observedAt) && isTimestamp(v.freshnessUntil) && Date.parse(v.freshnessUntil) >= Date.parse(v.observedAt)
    && strings(v.provenance) && v.provenance.length > 0 && typeof v.untrusted === "boolean"
    && ["public", "sensitive", "secret_adjacent", "untrusted"].includes(v.redactionClass as string);
}

export function isDeviceContextPackV1(v: unknown): v is DeviceContextPackV1 {
  const targetDeviceIds = isRecord(v) && Array.isArray(v.targetDeviceIds) ? v.targetDeviceIds : [];
  const ownerBindings = isRecord(v) && Array.isArray(v.ownerBindings) ? v.ownerBindings : [];
  const ownerKeys = ownerBindings.filter(isDeviceContextOwnerBindingV1).map(binding => `${binding.ownerKind}:${binding.ownerId}`);
  return isRecord(v) && only(v, ["schemaVersion", "id", "revision", "goal", "provider", "targetDeviceIds", "ownerBindings", "relationships", "capabilitySnapshots", "facts", "policyRefs", "safetyRefs", "evidenceRefs", "budget", "builtAt", "sourceDigest"])
    && v.schemaVersion === DEVICE_CONTEXT_SCHEMA_VERSION_V1 && isString(v.id) && isString(v.revision) && isString(v.goal, 4096)
    && ["model", "local_playbook"].includes(v.provider as string) && strings(v.targetDeviceIds) && v.targetDeviceIds.length > 0 && uniqueStrings(v.targetDeviceIds)
    && isOwnerBindings(v.ownerBindings)
    && new Set(ownerKeys).size === ownerKeys.length
    && ownerBindings.every(binding => isDeviceContextOwnerBindingV1(binding) && binding.targetDeviceIds.every(targetDeviceId => targetDeviceIds.includes(targetDeviceId)))
    && Array.isArray(v.relationships) && v.relationships.every(isDeviceContextRelationshipV1)
    && Array.isArray(v.capabilitySnapshots) && v.capabilitySnapshots.every(isDeviceCapabilitySnapshotV1)
    && Array.isArray(v.facts) && v.facts.every(isDeviceContextFactV1) && strings(v.policyRefs) && strings(v.safetyRefs) && strings(v.evidenceRefs)
    && isDeviceContextBudgetV1(v.budget) && isTimestamp(v.builtAt) && isString(v.sourceDigest, 256);
}

export function isDeviceContextInputV1(v: unknown): v is DeviceContextInputV1 {
  if (!isRecord(v) || !only(v, ["id", "revision", "goal", "provider", "targetDeviceIds", "ownerBindings", "relationships", "capabilitySnapshots", "observations", "policyRefs", "safetyRefs", "evidenceRefs", "budget", "builtAt", "sourceDigest"])) return false;
  const budget = v.budget;
  return isString(v.id) && isString(v.revision) && isString(v.goal, 4096)
    && DEVICE_CONTEXT_PROVIDERS_V1.includes(v.provider as DeviceContextProviderV1)
    && strings(v.targetDeviceIds) && v.targetDeviceIds.length > 0 && uniqueStrings(v.targetDeviceIds)
    && isOwnerBindings(v.ownerBindings)
    && (v.relationships === undefined || (Array.isArray(v.relationships) && v.relationships.every(isDeviceContextRelationshipV1)))
    && Array.isArray(v.capabilitySnapshots) && v.capabilitySnapshots.every(isDeviceCapabilitySnapshotV1)
    && Array.isArray(v.observations) && v.observations.every(isDeviceObservationV1)
    && (v.policyRefs === undefined || strings(v.policyRefs)) && (v.safetyRefs === undefined || strings(v.safetyRefs))
    && (v.evidenceRefs === undefined || strings(v.evidenceRefs))
    && isRecord(budget) && only(budget, ["maxTokens", "maxBytes"])
    && Number.isSafeInteger(budget.maxTokens) && (budget.maxTokens as number) > 0
    && Number.isSafeInteger(budget.maxBytes) && (budget.maxBytes as number) > 0
    && isTimestamp(v.builtAt) && isString(v.sourceDigest, 256);
}

export function isDeviceGraphProposalNodeV1(v: unknown): v is DeviceGraphProposalNodeV1 {
  return isRecord(v) && only(v, ["id", "kind", "ownerKind", "ownerId", "targetDeviceId", "capabilityId", "dependencyNodeIds"])
    && isString(v.id) && DEVICE_GRAPH_NODE_KINDS_V1.includes(v.kind as DeviceTaskGraphNodeKindV1)
    && DEVICE_GRAPH_OWNER_KINDS_V1.includes(v.ownerKind as DeviceGraphOwnerKindV1) && isString(v.ownerId)
    && (v.targetDeviceId === undefined || isString(v.targetDeviceId)) && (v.capabilityId === undefined || isString(v.capabilityId))
    && strings(v.dependencyNodeIds) && uniqueStrings(v.dependencyNodeIds);
}

export function isDeviceGraphProposalV1(v: unknown): v is DeviceGraphProposalV1 {
  return isRecord(v) && only(v, ["schemaVersion", "proposalId", "contextPackId", "provider", "goal", "nodes", "edges", "planningInputDigest", "generatedAt", "observationIds"])
    && v.schemaVersion === DEVICE_CONTEXT_SCHEMA_VERSION_V1 && isString(v.proposalId) && isString(v.contextPackId)
    && ["model", "local_playbook"].includes(v.provider as string) && isString(v.goal, 4096)
    && Array.isArray(v.nodes) && v.nodes.length > 0 && v.nodes.every(isDeviceGraphProposalNodeV1)
    && Array.isArray(v.edges) && v.edges.every(isDeviceTaskGraphEdgeV1)
    && isString(v.planningInputDigest, 256) && isTimestamp(v.generatedAt) && strings(v.observationIds) && uniqueStrings(v.observationIds);
}

export function isDeviceContextModelBindingV1(v: unknown): v is DeviceContextModelBindingV1 {
  return isRecord(v) && only(v, ["providerId", "providerRevision", "modelId", "modelRevision", "conversationId", "modelTurnId", "resourceId"])
    && isString(v.providerId, 256) && isString(v.providerRevision, 256)
    && isString(v.modelId, 256) && isString(v.modelRevision, 256)
    && (v.conversationId === undefined || isString(v.conversationId, 256))
    && (v.modelTurnId === undefined || isString(v.modelTurnId, 256))
    && (v.resourceId === undefined || isString(v.resourceId, 256));
}

export function isDeviceContextHandoffV1(v: unknown): v is DeviceContextHandoffV1 {
  return isRecord(v) && only(v, ["fromPlanId", "fromProvider", "fromRevision", "toPlanId", "toProvider", "toRevision", "reason", "evidenceRefs", "handedOffAt"])
    && isString(v.fromPlanId) && DEVICE_CONTEXT_PROVIDERS_V1.includes(v.fromProvider as DeviceContextProviderV1)
    && isString(v.fromRevision, 256) && isString(v.toPlanId)
    && DEVICE_CONTEXT_PROVIDERS_V1.includes(v.toProvider as DeviceContextProviderV1)
    && isString(v.toRevision, 256)
    && DEVICE_CONTEXT_HANDOFF_REASONS_V1.includes(v.reason as DeviceContextHandoffReasonV1)
    && strings(v.evidenceRefs) && isTimestamp(v.handedOffAt);
}

export function isDeviceContextRecoveryV1(v: unknown): v is DeviceContextRecoveryV1 {
  return isRecord(v) && only(v, ["sourcePlanId", "state", "evidenceRefs", "recoveredAt"])
    && isString(v.sourcePlanId)
    && (v.state === "recovered" || v.state === "unknown")
    && strings(v.evidenceRefs) && isTimestamp(v.recoveredAt);
}

export function isDeviceContextPlanJournalV1(v: unknown): v is DeviceContextPlanJournalV1 {
  return isRecord(v) && only(v, ["schemaVersion", "planId", "contextPackId", "provider", "revision", "modelBinding", "state", "proposalId", "playbookId", "inputDigest", "evidenceRefs", "handoff", "recovery", "report", "createdAt", "updatedAt"])
    && v.schemaVersion === DEVICE_CONTEXT_SCHEMA_VERSION_V1
    && isString(v.planId) && isString(v.contextPackId)
    && DEVICE_CONTEXT_PROVIDERS_V1.includes(v.provider as DeviceContextProviderV1)
    && isString(v.revision) && DEVICE_CONTEXT_PLAN_STATES_V1.includes(v.state as DeviceContextPlanStateV1)
    && (v.modelBinding === undefined || isDeviceContextModelBindingV1(v.modelBinding))
    && (v.proposalId === undefined || isString(v.proposalId))
    && (v.playbookId === undefined || isString(v.playbookId))
    && isString(v.inputDigest, 256) && strings(v.evidenceRefs)
    && (v.handoff === undefined || isDeviceContextHandoffV1(v.handoff))
    && (v.recovery === undefined || isDeviceContextRecoveryV1(v.recovery))
    && (v.report === undefined || isDevicePlaybookReportV1(v.report))
    && isTimestamp(v.createdAt) && isTimestamp(v.updatedAt) && Date.parse(v.updatedAt) >= Date.parse(v.createdAt);
}

export function isDeviceContextRuntimeHandoffV1(v: unknown): v is DeviceContextRuntimeHandoffV1 {
  if (!isRecord(v) || !only(v, ["schemaVersion", "handoffId", "sourceRuntimeId", "targetRuntimeId", "createdAt", "expiresAt", "contextPack", "plan", "proposal", "payloadDigest"])) return false;
  if (v.schemaVersion !== DEVICE_CONTEXT_SCHEMA_VERSION_V1 || !isString(v.handoffId)
    || !isString(v.sourceRuntimeId) || !isString(v.targetRuntimeId) || v.sourceRuntimeId === v.targetRuntimeId
    || !isTimestamp(v.createdAt) || !isTimestamp(v.expiresAt) || Date.parse(v.expiresAt) < Date.parse(v.createdAt)
    || !isDeviceContextPackV1(v.contextPack) || !isDeviceContextPlanJournalV1(v.plan)
    || v.plan.state === "running" || !isDigest(v.payloadDigest)) return false;

  const contextPack = v.contextPack as DeviceContextPackV1;
  const plan = v.plan as DeviceContextPlanJournalV1;
  if (plan.contextPackId !== contextPack.id || plan.revision !== contextPack.revision || plan.provider !== contextPack.provider) return false;
  const targets = new Set(contextPack.targetDeviceIds);
  if (contextPack.facts.some(fact => !fact.untrusted || !targets.has(fact.subjectId)
    || (fact.redactionClass !== "public" && fact.value !== "[REDACTED]"))
    || contextPack.capabilitySnapshots.some(snapshot => !targets.has(snapshot.deviceId))) return false;
  if (v.proposal !== undefined) {
    if (!isDeviceGraphProposalV1(v.proposal)) return false;
    const proposal = v.proposal as DeviceGraphProposalV1;
    const facts = new Set(contextPack.facts.map(fact => fact.id));
    if (proposal.contextPackId !== contextPack.id || proposal.provider !== contextPack.provider || plan.proposalId !== proposal.proposalId
      || proposal.goal !== contextPack.goal || proposal.planningInputDigest !== plan.inputDigest
      || proposal.observationIds.some(id => !facts.has(id))) return false;
  } else if (plan.proposalId !== undefined) {
    return false;
  }
  return true;
}
