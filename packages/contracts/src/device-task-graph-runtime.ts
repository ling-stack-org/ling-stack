import type { DeviceGraphOwnerKindV1 } from "./device-fabric.js";

export const DEVICE_TASK_GRAPH_RUNTIME_SCHEMA_VERSION_V1 = "1.0" as const;

/** Target revisions selected for a node under the graph principal's authorization. */
export interface DeviceTaskGraphTargetBindingV1 {
  readonly deviceId: string;
  readonly ownerScope: string;
  readonly identityRevision: string;
  readonly topologyRevision?: number;
  readonly lifecycleRevision: string;
  readonly componentId?: string;
  readonly componentRevision?: string;
  readonly connectionId: string;
  readonly connectionRevision: string;
  readonly capabilitySnapshotId: string;
  readonly capabilityDigest?: string;
  readonly profileRevision: string;
  readonly authorizationRevision: string;
}

export const DEVICE_TASK_GRAPH_RUNTIME_ROUTE_STATUSES_V1 = [
  "active",
  "offline",
  "revoked",
] as const;
export type DeviceTaskGraphRuntimeRouteStatusV1 =
  (typeof DEVICE_TASK_GRAPH_RUNTIME_ROUTE_STATUSES_V1)[number];

/**
 * A route revision fences a graph node to the runtime connection that was
 * selected when dispatch started. Replacing or revoking a route must advance
 * this value before another mutating request is accepted.
 */
export interface DeviceTaskGraphRuntimeRouteV1 {
  readonly schemaVersion: typeof DEVICE_TASK_GRAPH_RUNTIME_SCHEMA_VERSION_V1;
  readonly ownerKind: DeviceGraphOwnerKindV1;
  readonly ownerId: string;
  readonly routeRevision: string;
  readonly status: DeviceTaskGraphRuntimeRouteStatusV1;
  readonly updatedAt: string;
}

export const DEVICE_TASK_GRAPH_DISPATCH_RECEIPT_STATUSES_V1 = [
  "pending",
  "verified",
  "partial",
  "failed",
  "unknown",
  "cancelled",
] as const;
export type DeviceTaskGraphDispatchReceiptStatusV1 =
  (typeof DEVICE_TASK_GRAPH_DISPATCH_RECEIPT_STATUSES_V1)[number];

/**
 * Durable, redacted evidence for one graph action. The fingerprint binds the
 * action id to its request payload; a retry with a different payload is a
 * conflict instead of a second device mutation.
 */
export interface DeviceTaskGraphDispatchReceiptV1 {
  readonly schemaVersion: typeof DEVICE_TASK_GRAPH_RUNTIME_SCHEMA_VERSION_V1;
  readonly actionId: string;
  readonly graphId: string;
  readonly nodeId: string;
  readonly ownerKind: DeviceGraphOwnerKindV1;
  readonly ownerId: string;
  readonly idempotencyKey: string;
  readonly fingerprint: string;
  readonly routeRevision: string;
  readonly status: DeviceTaskGraphDispatchReceiptStatusV1;
  readonly resultRefs: readonly string[];
  readonly issuedAt: string;
  readonly completedAt?: string;
  readonly attemptId?: string;
  readonly leaseId?: string;
}

/**
 * A transport-neutral receipt envelope exchanged between graph owners. The
 * receipt remains the source of truth for graph/action identity while the
 * envelope binds peer scope, sender sequence, nonce, and receipt revision.
 */
export interface DeviceTaskGraphReceiptReplicationEnvelopeV1 {
  readonly schemaVersion: typeof DEVICE_TASK_GRAPH_RUNTIME_SCHEMA_VERSION_V1;
  readonly replicationId: string;
  readonly sourceOwnerKind: DeviceGraphOwnerKindV1;
  readonly sourceOwnerId: string;
  readonly targetOwnerKind: DeviceGraphOwnerKindV1;
  readonly targetOwnerId: string;
  readonly sequence: number;
  readonly nonce: string;
  readonly revision: number;
  readonly issuedAt: string;
  readonly receipt: DeviceTaskGraphDispatchReceiptV1;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

const isTimestamp = (value: unknown): value is string =>
  isString(value, 80) && Number.isFinite(Date.parse(value));

const isChoice = <T extends string>(value: unknown, choices: readonly T[]): value is T =>
  typeof value === "string" && choices.includes(value as T);

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every(key => allowed.has(key));
};

const isStringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(item => isString(item));

export function isDeviceTaskGraphTargetBindingV1(value: unknown): value is DeviceTaskGraphTargetBindingV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "deviceId", "ownerScope", "identityRevision", "topologyRevision", "lifecycleRevision", "componentId", "componentRevision",
    "connectionId", "connectionRevision", "capabilitySnapshotId", "capabilityDigest", "profileRevision", "authorizationRevision",
  ])) return false;
  const identifier = (field: unknown): field is string => isString(field) && field.trim() === field;
  return identifier(value.deviceId) && identifier(value.ownerScope)
    && (value.topologyRevision === undefined || (Number.isSafeInteger(value.topologyRevision) && Number(value.topologyRevision) >= 0))
    && identifier(value.identityRevision) && identifier(value.lifecycleRevision)
    && (value.componentId === undefined && value.componentRevision === undefined
      || identifier(value.componentId) && identifier(value.componentRevision))
    && identifier(value.connectionId) && identifier(value.connectionRevision)
    && identifier(value.capabilitySnapshotId)
    && (value.capabilityDigest === undefined || (typeof value.capabilityDigest === "string" && /^[a-f0-9]{64}$/u.test(value.capabilityDigest)))
    && identifier(value.profileRevision) && identifier(value.authorizationRevision);
}

export function isDeviceTaskGraphRuntimeRouteV1(value: unknown): value is DeviceTaskGraphRuntimeRouteV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "ownerKind", "ownerId", "routeRevision", "status", "updatedAt",
  ])) return false;
  return value.schemaVersion === DEVICE_TASK_GRAPH_RUNTIME_SCHEMA_VERSION_V1
    && isChoice(value.ownerKind, ["daemon", "mobile", "edge"] as const)
    && isString(value.ownerId)
    && isString(value.routeRevision, 128)
    && isChoice(value.status, DEVICE_TASK_GRAPH_RUNTIME_ROUTE_STATUSES_V1)
    && isTimestamp(value.updatedAt);
}

export function isDeviceTaskGraphDispatchReceiptV1(value: unknown): value is DeviceTaskGraphDispatchReceiptV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "actionId", "graphId", "nodeId", "ownerKind", "ownerId",
    "idempotencyKey", "fingerprint", "routeRevision", "status", "resultRefs", "issuedAt",
    "completedAt", "attemptId", "leaseId",
  ])) return false;
  if (!isStringArray(value.resultRefs) || new Set(value.resultRefs).size !== value.resultRefs.length) return false;
  if (value.status === "pending" && value.completedAt !== undefined) return false;
  if (value.status !== "pending" && !isTimestamp(value.completedAt)) return false;
  return value.schemaVersion === DEVICE_TASK_GRAPH_RUNTIME_SCHEMA_VERSION_V1
    && isString(value.actionId, 256)
    && isString(value.graphId)
    && isString(value.nodeId)
    && isChoice(value.ownerKind, ["daemon", "mobile", "edge"] as const)
    && isString(value.ownerId)
    && isString(value.idempotencyKey, 256)
    && isString(value.fingerprint, 128)
    && isString(value.routeRevision, 128)
    && isChoice(value.status, DEVICE_TASK_GRAPH_DISPATCH_RECEIPT_STATUSES_V1)
    && isTimestamp(value.issuedAt)
    && (value.attemptId === undefined || isString(value.attemptId, 256))
    && (value.leaseId === undefined || isString(value.leaseId, 256));
}

export function isDeviceTaskGraphReceiptReplicationEnvelopeV1(value: unknown): value is DeviceTaskGraphReceiptReplicationEnvelopeV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "replicationId", "sourceOwnerKind", "sourceOwnerId", "targetOwnerKind", "targetOwnerId",
    "sequence", "nonce", "revision", "issuedAt", "receipt",
  ])) return false;
  if (!isDeviceTaskGraphDispatchReceiptV1(value.receipt)) return false;
  return value.schemaVersion === DEVICE_TASK_GRAPH_RUNTIME_SCHEMA_VERSION_V1
    && isString(value.replicationId, 256)
    && isChoice(value.sourceOwnerKind, ["daemon", "mobile", "edge"] as const)
    && isString(value.sourceOwnerId)
    && isChoice(value.targetOwnerKind, ["daemon", "mobile", "edge"] as const)
    && isString(value.targetOwnerId)
    && (value.sourceOwnerKind !== value.targetOwnerKind || value.sourceOwnerId !== value.targetOwnerId)
    && Number.isSafeInteger(value.sequence) && (value.sequence as number) >= 1
    && isString(value.nonce, 256)
    && Number.isSafeInteger(value.revision) && (value.revision as number) >= 1
    && isTimestamp(value.issuedAt)
    && value.receipt.ownerKind === value.sourceOwnerKind
    && value.receipt.ownerId === value.sourceOwnerId;
}
