import type { JsonValue } from "./device.js";
import { isDeviceTargetRecoveryTimerV1, type DeviceTargetRecoveryTimerV1 } from "./device-recovery-timer.js";

export const DEVICE_RECOVERY_PLAN_SCHEMA_VERSION_V1 = "1.0" as const;

export const DEVICE_RECOVERY_STRATEGIES_V1 = [
  "reconnect_and_verify",
  "rollback_and_verify",
  "operator_reconnect",
] as const;
export type DeviceRecoveryStrategyV1 = (typeof DEVICE_RECOVERY_STRATEGIES_V1)[number];

/**
 * Recovery work that remains authorized when a mutating device action has an
 * uncertain transport outcome. The plan is part of the action request so the
 * approval digest and an idempotent replay bind to the same recovery scope.
 */
export interface DeviceRecoveryPlanV1 {
  readonly schemaVersion: typeof DEVICE_RECOVERY_PLAN_SCHEMA_VERSION_V1;
  readonly strategy: DeviceRecoveryStrategyV1;
  readonly verificationCapabilityId: string;
  readonly baselineObservationIds: readonly string[];
  readonly maxAttempts: number;
  readonly deadlineAt: string;
  readonly recoveryCapabilityId?: string;
  readonly targetTimer?: DeviceTargetRecoveryTimerV1;
  readonly context?: JsonValue;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value;

const isTimestamp = (value: unknown): value is string => isText(value, 80) && Number.isFinite(Date.parse(value));

const isJsonValue = (value: unknown): value is JsonValue => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  return isRecord(value) && Object.values(value).every(isJsonValue);
};

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).every(key => keys.includes(key));

export function isDeviceRecoveryPlanV1(value: unknown): value is DeviceRecoveryPlanV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "strategy", "verificationCapabilityId", "baselineObservationIds",
    "maxAttempts", "deadlineAt", "recoveryCapabilityId", "context",
    "targetTimer",
  ])) return false;
  if (value.schemaVersion !== DEVICE_RECOVERY_PLAN_SCHEMA_VERSION_V1
    || !isText(value.verificationCapabilityId)
    || !Array.isArray(value.baselineObservationIds)
    || value.baselineObservationIds.length < 1
    || value.baselineObservationIds.length > 128
    || !value.baselineObservationIds.every(item => isText(item, 128))
    || !Number.isSafeInteger(value.maxAttempts)
    || (value.maxAttempts as number) < 1
    || (value.maxAttempts as number) > 5
    || !isTimestamp(value.deadlineAt)
    || (value.recoveryCapabilityId !== undefined && !isText(value.recoveryCapabilityId))
    || (value.targetTimer !== undefined && !isDeviceTargetRecoveryTimerV1(value.targetTimer))
    || (value.context !== undefined && !isJsonValue(value.context))) return false;
  if (!DEVICE_RECOVERY_STRATEGIES_V1.includes(value.strategy as DeviceRecoveryStrategyV1)) return false;
  if (value.strategy === "rollback_and_verify" && value.recoveryCapabilityId === undefined) return false;
  if (value.strategy !== "rollback_and_verify" && value.recoveryCapabilityId !== undefined) return false;
  if (value.targetTimer !== undefined
    && (value.strategy !== "rollback_and_verify" || value.recoveryCapabilityId !== value.targetTimer.rollbackCapabilityId)) return false;
  return true;
}
