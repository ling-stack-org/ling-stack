import {
  DEVICE_KINDS_V1,
  DEVICE_OBSERVATION_QUALITIES_V1,
  DEVICE_TRANSPORTS_V1,
} from "./device.js";
import { isDeviceTaskGraphTargetBindingV1, type DeviceTaskGraphTargetBindingV1 } from "./device-task-graph-runtime.js";
import type {
  DeviceKindV1,
  DeviceObservationQualityV1,
  DeviceTransportV1,
  JsonValue,
} from "./device.js";

export const DEVICE_FABRIC_SCHEMA_VERSION_V1 = "1.0" as const;

export const DEVICE_FABRIC_CONNECTION_ALIAS_STATUSES_V1 = [
  "available",
  "stale",
  "offline",
  "revoked",
] as const;
export type DeviceFabricConnectionAliasStatusV1 =
  (typeof DEVICE_FABRIC_CONNECTION_ALIAS_STATUSES_V1)[number];

export const DEVICE_TWIN_VIEWS_V1 = [
  "reported",
  "desired",
  "pending",
  "verified",
] as const;
export type DeviceTwinViewKindV1 = (typeof DEVICE_TWIN_VIEWS_V1)[number];

export const DEVICE_GRAPH_NODE_KINDS_V1 = [
  "observation",
  "device_action",
  "verification",
  "project_work",
  "wait",
  "recovery",
] as const;
export type DeviceTaskGraphNodeKindV1 = (typeof DEVICE_GRAPH_NODE_KINDS_V1)[number];

export const DEVICE_GRAPH_OWNER_KINDS_V1 = ["daemon", "mobile", "edge"] as const;
export type DeviceGraphOwnerKindV1 = (typeof DEVICE_GRAPH_OWNER_KINDS_V1)[number];
export type DeviceTaskGraphOwnerKindV1 = DeviceGraphOwnerKindV1;

export const DEVICE_GRAPH_NODE_STATUSES_V1 = [
  "planned",
  "ready",
  "running",
  "verified",
  "partial",
  "failed",
  "unknown",
  "cancelled",
] as const;
export type DeviceTaskGraphNodeStatusV1 = (typeof DEVICE_GRAPH_NODE_STATUSES_V1)[number];

export const DEVICE_GRAPH_EDGE_PREDICATES_V1 = [
  "succeeded",
  "verified",
  "completed",
  "always",
  "reconciled",
] as const;
export type DeviceTaskGraphEdgePredicateV1 = (typeof DEVICE_GRAPH_EDGE_PREDICATES_V1)[number];

export const DEVICE_TASK_GRAPH_STATUSES_V1 = [
  "planned",
  "running",
  "succeeded",
  "partial",
  "failed",
  "unknown",
  "cancelled",
] as const;
export type DeviceTaskGraphStatusV1 = (typeof DEVICE_TASK_GRAPH_STATUSES_V1)[number];

export interface DeviceGraphIdentityV1 {
  readonly schemaVersion: typeof DEVICE_FABRIC_SCHEMA_VERSION_V1;
  readonly id: string;
  readonly kind: DeviceKindV1;
  readonly ownerScope: string;
  readonly displayName: string;
  readonly vendor?: string;
  readonly model?: string;
  readonly firmwareVersion?: string;
  readonly locationId?: string;
  readonly lifecycleRevision: string;
  readonly identityRevision: string;
}

export interface DeviceGraphConnectionAliasV1 {
  readonly schemaVersion: typeof DEVICE_FABRIC_SCHEMA_VERSION_V1;
  readonly id: string;
  readonly deviceId: string;
  readonly adapterId: string;
  readonly transport: DeviceTransportV1;
  readonly endpointRef: string;
  readonly executionHostId: string;
  readonly authorizationScope: string;
  readonly connectionRevision: string;
  readonly status: DeviceFabricConnectionAliasStatusV1;
  readonly observedAt: string;
}

export interface DeviceTwinViewV1 {
  readonly schemaVersion: typeof DEVICE_FABRIC_SCHEMA_VERSION_V1;
  readonly property: string;
  readonly view: DeviceTwinViewKindV1;
  readonly value: JsonValue;
  readonly sourceId: string;
  readonly observedAt: string;
  readonly receivedAt: string;
  readonly freshnessUntil: string;
  readonly quality: DeviceObservationQualityV1;
  readonly revision: string;
  readonly attemptId?: string;
  readonly provenance: readonly string[];
}

export interface DeviceTaskGraphNodeV1 {
  readonly schemaVersion: typeof DEVICE_FABRIC_SCHEMA_VERSION_V1;
  readonly id: string;
  readonly revision: string;
  readonly kind: DeviceTaskGraphNodeKindV1;
  readonly ownerKind: DeviceGraphOwnerKindV1;
  readonly ownerId: string;
  readonly targetDeviceId?: string;
  readonly targetBinding?: DeviceTaskGraphTargetBindingV1;
  readonly capabilityId?: string;
  readonly dependencyNodeIds: readonly string[];
  readonly status: DeviceTaskGraphNodeStatusV1;
  readonly approvalId?: string;
  readonly attemptId?: string;
  readonly resultRefs: readonly string[];
}

export interface DeviceTaskGraphEdgeV1 {
  readonly schemaVersion: typeof DEVICE_FABRIC_SCHEMA_VERSION_V1;
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly predicate: DeviceTaskGraphEdgePredicateV1;
}

export interface DeviceTaskGraphV1 {
  readonly schemaVersion: typeof DEVICE_FABRIC_SCHEMA_VERSION_V1;
  readonly id: string;
  readonly revision: string;
  readonly requestingPrincipal: string;
  readonly coordinatingHostKind: DeviceGraphOwnerKindV1;
  readonly coordinatingHostId: string;
  readonly goal: string;
  readonly nodeIds: readonly string[];
  readonly edges: readonly DeviceTaskGraphEdgeV1[];
  readonly status: DeviceTaskGraphStatusV1;
  readonly updatedAt: string;
}

export interface DeviceTaskGraphResultV1 {
  readonly schemaVersion: typeof DEVICE_FABRIC_SCHEMA_VERSION_V1;
  readonly graphId: string;
  readonly revision: string;
  readonly status: Exclude<DeviceTaskGraphStatusV1, "planned" | "running">;
  readonly verifiedNodeIds: readonly string[];
  readonly completedNodeIds: readonly string[];
  readonly failedNodeIds: readonly string[];
  readonly unknownNodeIds: readonly string[];
  readonly evidenceRefs: readonly string[];
  readonly reason?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isBoundedString = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

const isOptionalBoundedString = (value: unknown, max = 512): boolean =>
  value === undefined || isBoundedString(value, max);

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

const isEnum = <T extends string>(value: unknown, choices: readonly T[]): value is T =>
  typeof value === "string" && choices.includes(value as T);

const isJsonValue = (value: unknown): value is JsonValue => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (!isRecord(value)) return false;
  return Object.values(value).every(isJsonValue);
};

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every((key) => allowed.has(key));
};

const isStringArray = (value: unknown, minimumLength = 0): value is readonly string[] =>
  Array.isArray(value)
  && value.length >= minimumLength
  && value.every((item) => isBoundedString(item));

const hasUniqueStrings = (values: readonly string[]): boolean =>
  new Set(values).size === values.length;

const isFreshnessWindow = (observedAt: string, freshnessUntil: string): boolean =>
  Date.parse(freshnessUntil) >= Date.parse(observedAt);

const isSubset = (subset: readonly string[], superset: ReadonlySet<string>): boolean =>
  subset.every((id) => superset.has(id));

const isDisjoint = (left: readonly string[], right: ReadonlySet<string>): boolean =>
  left.every((id) => !right.has(id));

export function isDeviceGraphIdentityV1(value: unknown): value is DeviceGraphIdentityV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "id", "kind", "ownerScope", "displayName", "vendor", "model",
    "firmwareVersion", "locationId", "lifecycleRevision", "identityRevision",
  ])) return false;
  return value.schemaVersion === DEVICE_FABRIC_SCHEMA_VERSION_V1
    && isBoundedString(value.id)
    && isEnum(value.kind, DEVICE_KINDS_V1)
    && isBoundedString(value.ownerScope)
    && isBoundedString(value.displayName)
    && isOptionalBoundedString(value.vendor)
    && isOptionalBoundedString(value.model)
    && isOptionalBoundedString(value.firmwareVersion)
    && isOptionalBoundedString(value.locationId)
    && isBoundedString(value.lifecycleRevision)
    && isBoundedString(value.identityRevision);
}

export function isDeviceGraphConnectionAliasV1(value: unknown): value is DeviceGraphConnectionAliasV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "id", "deviceId", "adapterId", "transport", "endpointRef",
    "executionHostId", "authorizationScope", "connectionRevision", "status", "observedAt",
  ])) return false;
  return value.schemaVersion === DEVICE_FABRIC_SCHEMA_VERSION_V1
    && isBoundedString(value.id)
    && isBoundedString(value.deviceId)
    && isBoundedString(value.adapterId)
    && isEnum(value.transport, DEVICE_TRANSPORTS_V1)
    && isBoundedString(value.endpointRef, 1024)
    && isBoundedString(value.executionHostId)
    && isBoundedString(value.authorizationScope)
    && isBoundedString(value.connectionRevision)
    && isEnum(value.status, DEVICE_FABRIC_CONNECTION_ALIAS_STATUSES_V1)
    && isIsoTimestamp(value.observedAt);
}

export function isDeviceTwinViewV1(value: unknown): value is DeviceTwinViewV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "property", "view", "value", "sourceId", "observedAt", "receivedAt",
    "freshnessUntil", "quality", "revision", "attemptId", "provenance",
  ])) return false;
  return value.schemaVersion === DEVICE_FABRIC_SCHEMA_VERSION_V1
    && isBoundedString(value.property)
    && isEnum(value.view, DEVICE_TWIN_VIEWS_V1)
    && isJsonValue(value.value)
    && isBoundedString(value.sourceId)
    && isIsoTimestamp(value.observedAt)
    && isIsoTimestamp(value.receivedAt)
    && isIsoTimestamp(value.freshnessUntil)
    && Date.parse(value.receivedAt) >= Date.parse(value.observedAt)
    && isFreshnessWindow(value.observedAt, value.freshnessUntil)
    && isEnum(value.quality, DEVICE_OBSERVATION_QUALITIES_V1)
    && isBoundedString(value.revision)
    && isOptionalBoundedString(value.attemptId)
    && isStringArray(value.provenance, 1)
    && hasUniqueStrings(value.provenance);
}

export function isDeviceTaskGraphNodeV1(value: unknown): value is DeviceTaskGraphNodeV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "id", "revision", "kind", "ownerKind", "ownerId", "targetDeviceId",
    "targetBinding", "capabilityId", "dependencyNodeIds", "status", "approvalId", "attemptId", "resultRefs",
  ])) return false;
  if (!isStringArray(value.dependencyNodeIds) || !isStringArray(value.resultRefs)) return false;
  return value.schemaVersion === DEVICE_FABRIC_SCHEMA_VERSION_V1
    && isBoundedString(value.id)
    && isBoundedString(value.revision)
    && isEnum(value.kind, DEVICE_GRAPH_NODE_KINDS_V1)
    && isEnum(value.ownerKind, DEVICE_GRAPH_OWNER_KINDS_V1)
    && isBoundedString(value.ownerId)
    && isOptionalBoundedString(value.targetDeviceId)
    && (value.targetBinding === undefined || (isDeviceTaskGraphTargetBindingV1(value.targetBinding)
      && value.targetBinding.deviceId === value.targetDeviceId && isBoundedString(value.capabilityId)))
    && isOptionalBoundedString(value.capabilityId)
    && hasUniqueStrings(value.dependencyNodeIds)
    && isEnum(value.status, DEVICE_GRAPH_NODE_STATUSES_V1)
    && isOptionalBoundedString(value.approvalId)
    && isOptionalBoundedString(value.attemptId)
    && hasUniqueStrings(value.resultRefs);
}

export function isDeviceTaskGraphEdgeV1(value: unknown): value is DeviceTaskGraphEdgeV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "fromNodeId", "toNodeId", "predicate",
  ])) return false;
  return value.schemaVersion === DEVICE_FABRIC_SCHEMA_VERSION_V1
    && isBoundedString(value.fromNodeId)
    && isBoundedString(value.toNodeId)
    && value.fromNodeId !== value.toNodeId
    && isEnum(value.predicate, DEVICE_GRAPH_EDGE_PREDICATES_V1);
}

export function isDeviceTaskGraphV1(value: unknown): value is DeviceTaskGraphV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "id", "revision", "requestingPrincipal", "coordinatingHostKind",
    "coordinatingHostId", "goal", "nodeIds", "edges", "status", "updatedAt",
  ])) return false;
  if (!isStringArray(value.nodeIds, 1) || !hasUniqueStrings(value.nodeIds)) return false;
  if (!Array.isArray(value.edges) || !value.edges.every(isDeviceTaskGraphEdgeV1)) return false;
  const nodeIds = new Set(value.nodeIds);
  const edgeKeys = new Set<string>();
  const successors = new Map<string, string[]>();
  for (const edge of value.edges) {
    if (!nodeIds.has(edge.fromNodeId) || !nodeIds.has(edge.toNodeId)) return false;
    const edgeKey = `${edge.fromNodeId}\u0000${edge.toNodeId}\u0000${edge.predicate}`;
    if (edgeKeys.has(edgeKey)) return false;
    edgeKeys.add(edgeKey);
    const outgoing = successors.get(edge.fromNodeId) ?? [];
    outgoing.push(edge.toNodeId);
    successors.set(edge.fromNodeId, outgoing);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const hasCycle = (nodeId: string): boolean => {
    if (visiting.has(nodeId)) return true;
    if (visited.has(nodeId)) return false;
    visiting.add(nodeId);
    for (const successor of successors.get(nodeId) ?? []) {
      if (hasCycle(successor)) return true;
    }
    visiting.delete(nodeId);
    visited.add(nodeId);
    return false;
  };
  if (value.nodeIds.some(hasCycle)) return false;
  return value.schemaVersion === DEVICE_FABRIC_SCHEMA_VERSION_V1
    && isBoundedString(value.id)
    && isBoundedString(value.revision)
    && isBoundedString(value.requestingPrincipal)
    && isEnum(value.coordinatingHostKind, DEVICE_GRAPH_OWNER_KINDS_V1)
    && isBoundedString(value.coordinatingHostId)
    && isBoundedString(value.goal, 4096)
    && isEnum(value.status, DEVICE_TASK_GRAPH_STATUSES_V1)
    && isIsoTimestamp(value.updatedAt);
}

export function isDeviceTaskGraphResultV1(
  value: unknown,
  graph?: DeviceTaskGraphV1 | readonly string[],
): value is DeviceTaskGraphResultV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "graphId", "revision", "status", "verifiedNodeIds", "completedNodeIds",
    "failedNodeIds", "unknownNodeIds", "evidenceRefs", "reason",
  ])) return false;
  if (
    !isStringArray(value.verifiedNodeIds)
    || !isStringArray(value.completedNodeIds)
    || !isStringArray(value.failedNodeIds)
    || !isStringArray(value.unknownNodeIds)
    || !isStringArray(value.evidenceRefs)
  ) return false;
  if (
    !hasUniqueStrings(value.verifiedNodeIds)
    || !hasUniqueStrings(value.completedNodeIds)
    || !hasUniqueStrings(value.failedNodeIds)
    || !hasUniqueStrings(value.unknownNodeIds)
    || !hasUniqueStrings(value.evidenceRefs)
  ) return false;

  const completed = new Set(value.completedNodeIds);
  const failed = new Set(value.failedNodeIds);
  const unknown = new Set(value.unknownNodeIds);
  if (!isSubset(value.verifiedNodeIds, completed)) return false;
  if (!isDisjoint(value.failedNodeIds, completed)
    || !isDisjoint(value.unknownNodeIds, completed)
    || !isDisjoint(value.failedNodeIds, unknown)) return false;

  if (graph !== undefined) {
    let graphNodeIds: Set<string>;
    if ("nodeIds" in graph) {
      if (value.graphId !== graph.id) return false;
      graphNodeIds = new Set<string>(graph.nodeIds);
    } else {
      graphNodeIds = new Set<string>(graph);
    }
    if (!isSubset(value.verifiedNodeIds, graphNodeIds)
      || !isSubset(value.completedNodeIds, graphNodeIds)
      || !isSubset(value.failedNodeIds, graphNodeIds)
      || !isSubset(value.unknownNodeIds, graphNodeIds)) return false;
    if (value.status === "succeeded"
      && value.completedNodeIds.length !== graphNodeIds.size) return false;
  }

  return value.schemaVersion === DEVICE_FABRIC_SCHEMA_VERSION_V1
    && isBoundedString(value.graphId)
    && isBoundedString(value.revision)
    && isEnum(value.status, ["succeeded", "partial", "failed", "unknown", "cancelled"] as const)
    && isOptionalBoundedString(value.reason, 4096)
    && (value.status !== "unknown" || value.unknownNodeIds.length > 0)
    && (value.status !== "partial" || (value.failedNodeIds.length > 0 || value.unknownNodeIds.length > 0))
    && (value.status !== "failed" || value.failedNodeIds.length > 0)
    && (value.status !== "succeeded" || (value.failedNodeIds.length === 0 && value.unknownNodeIds.length === 0));
}
