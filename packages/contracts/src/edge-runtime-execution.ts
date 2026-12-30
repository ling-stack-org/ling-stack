import { isDeviceCapabilitySnapshotV1, type DeviceCapabilitySnapshotV1, type JsonValue } from "./device.js";
import { isEdgeBridgeBindingV1, type EdgeBridgeBindingV1 } from "./edge-runtime.js";

export const EDGE_RUNTIME_EXECUTION_SCHEMA_VERSION_V1 = "1.0" as const;

export const EDGE_RUNTIME_PROCESS_STATUSES_V1 = [
  "starting",
  "ready",
  "draining",
  "stopped",
  "crashed",
] as const;
export type EdgeRuntimeProcessStatusV1 = (typeof EDGE_RUNTIME_PROCESS_STATUSES_V1)[number];

export const EDGE_RUNTIME_OPERATION_KINDS_V1 = [
  "discover",
  "observe",
  "execute",
  "verify",
  "capture",
  "cancel",
  "disconnect",
] as const;
export type EdgeRuntimeOperationKindV1 = (typeof EDGE_RUNTIME_OPERATION_KINDS_V1)[number];

export const EDGE_RUNTIME_OPERATION_STATUSES_V1 = [
  "completed",
  "rejected",
  "uncertain",
  "cancelled",
] as const;
export type EdgeRuntimeOperationStatusV1 = (typeof EDGE_RUNTIME_OPERATION_STATUSES_V1)[number];

export interface EdgeRuntimeProcessIdentityV1 {
  readonly schemaVersion: typeof EDGE_RUNTIME_EXECUTION_SCHEMA_VERSION_V1;
  readonly runtimeId: string;
  readonly runtimeEpoch: number;
  readonly processInstanceId: string;
  readonly pid?: number;
  readonly startedAt: string;
  readonly heartbeatAt: string;
  readonly status: EdgeRuntimeProcessStatusV1;
  readonly journalHead: number;
}

export interface EdgeRuntimeOperationRequestV1 {
  readonly schemaVersion: typeof EDGE_RUNTIME_EXECUTION_SCHEMA_VERSION_V1;
  readonly operationId: string;
  readonly runtimeId: string;
  readonly runtimeEpoch: number;
  readonly leaseId: string;
  readonly bindingId: string;
  readonly deviceId: string;
  readonly connectionRevision: string;
  readonly kind: EdgeRuntimeOperationKindV1;
  readonly idempotencyKey: string;
  readonly issuedAt: string;
  readonly payload?: JsonValue;
}

export interface EdgeRuntimeOperationResultV1 {
  readonly schemaVersion: typeof EDGE_RUNTIME_EXECUTION_SCHEMA_VERSION_V1;
  readonly operationId: string;
  readonly runtimeId: string;
  readonly runtimeEpoch: number;
  readonly leaseId: string;
  readonly status: EdgeRuntimeOperationStatusV1;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly journalHead: number;
  readonly result?: JsonValue;
  readonly errorCode?: "connection_failed" | "device_offline" | "service_unavailable" | "target_changed";
  readonly redactedDetails?: string;
}

/** Local bridge response to a live target probe. The channel and raw schemas stay on the host. */
export interface EdgeTargetDiscoveryV1 {
  readonly schemaVersion: typeof EDGE_RUNTIME_EXECUTION_SCHEMA_VERSION_V1;
  readonly leaseId: string;
  readonly runtimeEpoch: number;
  readonly binding: EdgeBridgeBindingV1;
  readonly snapshot: DeviceCapabilitySnapshotV1;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

const isTimestamp = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));

const isInteger = (value: unknown, minimum = 0): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;

const isChoice = <T extends string>(value: unknown, choices: readonly T[]): value is T =>
  typeof value === "string" && choices.includes(value as T);

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every((key) => allowed.has(key));
};

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (!isRecord(value)) return false;
  return Object.values(value).every(isJsonValue);
}

export function isEdgeRuntimeProcessIdentityV1(value: unknown): value is EdgeRuntimeProcessIdentityV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "runtimeId", "runtimeEpoch", "processInstanceId", "pid",
    "startedAt", "heartbeatAt", "status", "journalHead",
  ])) return false;
  return value.schemaVersion === EDGE_RUNTIME_EXECUTION_SCHEMA_VERSION_V1
    && isString(value.runtimeId)
    && isInteger(value.runtimeEpoch, 1)
    && isString(value.processInstanceId, 128)
    && (value.pid === undefined || isInteger(value.pid, 1))
    && isTimestamp(value.startedAt)
    && isTimestamp(value.heartbeatAt)
    && isChoice(value.status, EDGE_RUNTIME_PROCESS_STATUSES_V1)
    && isInteger(value.journalHead);
}

export function isEdgeRuntimeOperationRequestV1(value: unknown): value is EdgeRuntimeOperationRequestV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "operationId", "runtimeId", "runtimeEpoch", "leaseId", "bindingId",
    "deviceId", "connectionRevision", "kind", "idempotencyKey", "issuedAt", "payload",
  ])) return false;
  return value.schemaVersion === EDGE_RUNTIME_EXECUTION_SCHEMA_VERSION_V1
    && isString(value.operationId, 128)
    && isString(value.runtimeId)
    && isInteger(value.runtimeEpoch, 1)
    && isString(value.leaseId, 256)
    && isString(value.bindingId)
    && isString(value.deviceId)
    && isString(value.connectionRevision, 128)
    && isChoice(value.kind, EDGE_RUNTIME_OPERATION_KINDS_V1)
    && isString(value.idempotencyKey, 256)
    && isTimestamp(value.issuedAt)
    && (value.payload === undefined || isJsonValue(value.payload));
}

export function isEdgeRuntimeOperationResultV1(value: unknown): value is EdgeRuntimeOperationResultV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "operationId", "runtimeId", "runtimeEpoch", "leaseId", "status",
    "startedAt", "finishedAt", "journalHead", "result", "errorCode", "redactedDetails",
  ])) return false;
  return value.schemaVersion === EDGE_RUNTIME_EXECUTION_SCHEMA_VERSION_V1
    && isString(value.operationId, 128)
    && isString(value.runtimeId)
    && isInteger(value.runtimeEpoch, 1)
    && isString(value.leaseId, 256)
    && isChoice(value.status, EDGE_RUNTIME_OPERATION_STATUSES_V1)
    && isTimestamp(value.startedAt)
    && isTimestamp(value.finishedAt)
    && isInteger(value.journalHead)
    && (value.result === undefined || isJsonValue(value.result))
    && (value.errorCode === undefined || isChoice(value.errorCode, [
      "connection_failed", "device_offline", "service_unavailable", "target_changed",
    ] as const))
    && (value.redactedDetails === undefined || isString(value.redactedDetails, 1024));
}

export function isEdgeTargetDiscoveryV1(value: unknown): value is EdgeTargetDiscoveryV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, ["schemaVersion", "leaseId", "runtimeEpoch", "binding", "snapshot"])
    || value.schemaVersion !== EDGE_RUNTIME_EXECUTION_SCHEMA_VERSION_V1
    || !isString(value.leaseId, 256) || !isInteger(value.runtimeEpoch, 1)
    || !isEdgeBridgeBindingV1(value.binding) || !value.binding.active
    || !isDeviceCapabilitySnapshotV1(value.snapshot)) return false;
  const { binding, snapshot } = value;
  const ids = snapshot.capabilities.map(capability => capability.id);
  return snapshot.deviceId === binding.deviceId
    && snapshot.connectionRevision === binding.connectionRevision
    && new Set(ids).size === ids.length
    && snapshot.capabilities.every(capability => capability.supportedTransports.includes(binding.transport));
}
