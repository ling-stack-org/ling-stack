import type { DeviceGraphOwnerKindV1 } from "./device-fabric.js";
import { isDeviceRecoveryPlanV1, type DeviceRecoveryPlanV1 } from "./device-recovery.js";

export const DEVICE_RECOVERY_RUNTIME_SCHEMA_VERSION_V1 = "1.0" as const;

export const DEVICE_RECOVERY_ATTEMPT_STATUSES_V1 = [
  "planned",
  "running",
  "verified",
  "failed",
  "unknown",
  "exhausted",
] as const;
export type DeviceRecoveryAttemptStatusV1 = (typeof DEVICE_RECOVERY_ATTEMPT_STATUSES_V1)[number];

export interface DeviceRecoveryExecutionRequestV1 {
  readonly schemaVersion: typeof DEVICE_RECOVERY_RUNTIME_SCHEMA_VERSION_V1;
  readonly recoveryId: string;
  readonly taskId: string;
  readonly originalAttemptId: string;
  readonly originalActionId: string;
  readonly targetDeviceId: string;
  readonly capabilitySnapshotId: string;
  readonly connectionRevision: string;
  readonly ownerKind: DeviceGraphOwnerKindV1;
  readonly ownerId: string;
  readonly routeRevision: string;
  readonly plan: DeviceRecoveryPlanV1;
  readonly requestedAt: string;
}

/**
 * The exact target and owner route an installed recovery executor is allowed
 * to serve. This is derived from the execution request and is checked again
 * immediately before a recovery attempt starts.
 */
export interface DeviceRecoveryExecutorBindingV1 {
  readonly targetDeviceId: string;
  readonly ownerKind: DeviceGraphOwnerKindV1;
  readonly ownerId: string;
  readonly routeRevision: string;
  readonly connectionRevision: string;
}

export interface DeviceRecoveryExecutionReceiptV1 {
  readonly schemaVersion: typeof DEVICE_RECOVERY_RUNTIME_SCHEMA_VERSION_V1;
  readonly recoveryId: string;
  readonly status: Exclude<DeviceRecoveryAttemptStatusV1, "planned" | "running">;
  readonly attemptNumber: number;
  readonly issuedAt: string;
  readonly completedAt: string;
  readonly evidenceRefs: readonly string[];
  readonly errorCode?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value;
const isTimestamp = (value: unknown): value is string => isText(value, 80) && Number.isFinite(Date.parse(value));
const isChoice = <T extends string>(value: unknown, choices: readonly T[]): value is T =>
  typeof value === "string" && choices.includes(value as T);
const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every(key => allowed.has(key));
};
const isStringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && new Set(value).size === value.length && value.every(item => isText(item, 512));

export function isDeviceRecoveryExecutionRequestV1(value: unknown): value is DeviceRecoveryExecutionRequestV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "recoveryId", "taskId", "originalAttemptId", "originalActionId", "targetDeviceId",
    "capabilitySnapshotId", "connectionRevision", "ownerKind", "ownerId", "routeRevision", "plan", "requestedAt",
  ])) return false;
  return value.schemaVersion === DEVICE_RECOVERY_RUNTIME_SCHEMA_VERSION_V1
    && isText(value.recoveryId, 256)
    && isText(value.taskId, 256)
    && isText(value.originalAttemptId, 256)
    && isText(value.originalActionId, 256)
    && isText(value.targetDeviceId)
    && isText(value.capabilitySnapshotId, 256)
    && isText(value.connectionRevision, 128)
    && isChoice(value.ownerKind, ["daemon", "mobile", "edge"] as const)
    && isText(value.ownerId)
    && isText(value.routeRevision, 128)
    && isDeviceRecoveryPlanV1(value.plan)
    && isTimestamp(value.requestedAt);
}

export function isDeviceRecoveryExecutorBindingV1(value: unknown): value is DeviceRecoveryExecutorBindingV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "targetDeviceId", "ownerKind", "ownerId", "routeRevision", "connectionRevision",
  ])) return false;
  return isText(value.targetDeviceId)
    && isChoice(value.ownerKind, ["daemon", "mobile", "edge"] as const)
    && isText(value.ownerId)
    && isText(value.routeRevision, 128)
    && isText(value.connectionRevision, 128);
}

export function isDeviceRecoveryExecutionReceiptV1(value: unknown): value is DeviceRecoveryExecutionReceiptV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "recoveryId", "status", "attemptNumber", "issuedAt", "completedAt", "evidenceRefs", "errorCode",
  ])) return false;
  return value.schemaVersion === DEVICE_RECOVERY_RUNTIME_SCHEMA_VERSION_V1
    && isText(value.recoveryId, 256)
    && isChoice(value.status, ["verified", "failed", "unknown", "exhausted"] as const)
    && Number.isSafeInteger(value.attemptNumber) && (value.attemptNumber as number) >= 1
    && isTimestamp(value.issuedAt)
    && isTimestamp(value.completedAt)
    && isStringArray(value.evidenceRefs)
    && (value.errorCode === undefined || isText(value.errorCode, 128));
}
