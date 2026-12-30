export const DEVICE_TARGET_RECOVERY_TIMER_SCHEMA_VERSION_V1 = "1.0" as const;

/**
 * Target-side recovery timer details approved together with a mutating action.
 * The timer is armed by the target adapter before the mutation is dispatched.
 */
export interface DeviceTargetRecoveryTimerV1 {
  readonly schemaVersion: typeof DEVICE_TARGET_RECOVERY_TIMER_SCHEMA_VERSION_V1;
  readonly timerCapabilityId: string;
  readonly rollbackCapabilityId: string;
  readonly baselineObservationDigest: string;
  /** Optional target-side expiry. When omitted, the recovery plan deadline is used. */
  readonly deadlineAt?: string;
}

export interface DeviceTargetRecoveryTimerLeaseV1 {
  readonly schemaVersion: typeof DEVICE_TARGET_RECOVERY_TIMER_SCHEMA_VERSION_V1;
  readonly timerId: string;
  readonly targetDeviceId: string;
  readonly actionId: string;
  readonly requestDigest: string;
  readonly connectionRevision: string;
  readonly timerCapabilityId: string;
  readonly rollbackCapabilityId: string;
  readonly deadlineAt: string;
  readonly baselineObservationDigest: string;
  readonly armedAt: string;
  readonly status: "armed" | "fired" | "reconciled";
  readonly evidenceRefs: readonly string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value;
const isTimestamp = (value: unknown): value is string => isText(value, 80) && Number.isFinite(Date.parse(value));
const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).every(key => keys.includes(key));
const isStringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && new Set(value).size === value.length && value.every(item => isText(item, 512));

export function isDeviceTargetRecoveryTimerV1(value: unknown): value is DeviceTargetRecoveryTimerV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "timerCapabilityId", "rollbackCapabilityId", "baselineObservationDigest", "deadlineAt",
  ])) return false;
  return value.schemaVersion === DEVICE_TARGET_RECOVERY_TIMER_SCHEMA_VERSION_V1
    && isText(value.timerCapabilityId, 256)
    && isText(value.rollbackCapabilityId, 256)
    && /^[a-f0-9]{64}$/.test(value.baselineObservationDigest as string)
    && (value.deadlineAt === undefined || isTimestamp(value.deadlineAt));
}

export function isDeviceTargetRecoveryTimerLeaseV1(value: unknown): value is DeviceTargetRecoveryTimerLeaseV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "timerId", "targetDeviceId", "actionId", "requestDigest", "connectionRevision",
    "timerCapabilityId", "rollbackCapabilityId", "deadlineAt", "baselineObservationDigest", "armedAt",
    "status", "evidenceRefs",
  ])) return false;
  const deadlineAt = isTimestamp(value.deadlineAt) ? Date.parse(value.deadlineAt) : NaN;
  const armedAt = isTimestamp(value.armedAt) ? Date.parse(value.armedAt) : NaN;
  return value.schemaVersion === DEVICE_TARGET_RECOVERY_TIMER_SCHEMA_VERSION_V1
    && isText(value.timerId, 256)
    && isText(value.targetDeviceId)
    && isText(value.actionId)
    && /^[a-f0-9]{64}$/.test(value.requestDigest as string)
    && isText(value.connectionRevision, 128)
    && isText(value.timerCapabilityId, 256)
    && isText(value.rollbackCapabilityId, 256)
    && Number.isFinite(deadlineAt)
    && /^[a-f0-9]{64}$/.test(value.baselineObservationDigest as string)
    && Number.isFinite(armedAt)
    && armedAt < deadlineAt
    && ["armed", "fired", "reconciled"].includes(value.status as string)
    && isStringArray(value.evidenceRefs)
    && value.evidenceRefs.length > 0;
}
