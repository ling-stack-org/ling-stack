import {
  isDeviceLifecycleHealthRecordV1,
  isDeviceRuntimeProfileV1,
  type DeviceLifecycleHealthRecordV1,
  type DeviceRuntimeProfileV1,
} from "./device-lifecycle.js";

export const DEVICE_RUNTIME_UPGRADE_SCHEMA_VERSION_V1 = "1.0" as const;

export const DEVICE_RUNTIME_UPGRADE_STATES_V1 = [
  "planned",
  "executing",
  "verifying",
  "completed",
  "failed",
  "unknown",
  "rolling_back",
  "rolled_back",
] as const;
export type DeviceRuntimeUpgradeStateV1 = (typeof DEVICE_RUNTIME_UPGRADE_STATES_V1)[number];

export const DEVICE_RUNTIME_UPGRADE_FAILURE_CODES_V1 = [
  "apply_failed",
  "verification_failed",
  "interrupted",
  "binding_mismatch",
  "lifecycle_conflict",
  "rollback_failed",
] as const;
export type DeviceRuntimeUpgradeFailureCodeV1 = (typeof DEVICE_RUNTIME_UPGRADE_FAILURE_CODES_V1)[number];

export const DEVICE_RUNTIME_UPGRADE_RUNTIME_KINDS_V1 = ["pc", "mobile", "edge", "target"] as const;
export type DeviceRuntimeUpgradeRuntimeKindV1 = (typeof DEVICE_RUNTIME_UPGRADE_RUNTIME_KINDS_V1)[number];

export interface DeviceRuntimeUpgradeBindingV1 {
  readonly runtimeId: string;
  readonly runtimeKind: DeviceRuntimeUpgradeRuntimeKindV1;
  readonly routeRevision: string;
}

export interface DeviceRuntimeUpgradeFailureV1 {
  readonly code: DeviceRuntimeUpgradeFailureCodeV1;
  readonly message: string;
  readonly at: string;
}

export interface DeviceRuntimeUpgradeRecordV1 {
  readonly schemaVersion: typeof DEVICE_RUNTIME_UPGRADE_SCHEMA_VERSION_V1;
  readonly upgradeId: string;
  readonly ownerScope: string;
  readonly deviceId: string;
  readonly expectedLifecycleRevision: string;
  readonly appliedLifecycleRevision?: string;
  readonly sourceProfile: DeviceRuntimeProfileV1;
  readonly sourceHealth: DeviceLifecycleHealthRecordV1;
  readonly targetProfile: DeviceRuntimeProfileV1;
  readonly targetRuntimeVersion: string;
  readonly resourceDeliveryId?: string;
  readonly binding: DeviceRuntimeUpgradeBindingV1;
  readonly state: DeviceRuntimeUpgradeStateV1;
  readonly attempt: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly verification?: DeviceLifecycleHealthRecordV1;
  readonly failure?: DeviceRuntimeUpgradeFailureV1;
  readonly evidenceRefs: readonly string[];
}

export interface DeviceRuntimeUpgradePlanInputV1 {
  readonly upgradeId?: string;
  readonly ownerScope: string;
  readonly deviceId: string;
  readonly expectedLifecycleRevision: string;
  readonly targetProfile: DeviceRuntimeProfileV1;
  readonly targetRuntimeVersion: string;
  readonly resourceDeliveryId?: string;
  readonly binding: DeviceRuntimeUpgradeBindingV1;
}

const STATES = new Set<DeviceRuntimeUpgradeStateV1>(DEVICE_RUNTIME_UPGRADE_STATES_V1);
const FAILURE_CODES = new Set<DeviceRuntimeUpgradeFailureCodeV1>(DEVICE_RUNTIME_UPGRADE_FAILURE_CODES_V1);
const RUNTIME_KINDS = new Set<DeviceRuntimeUpgradeRuntimeKindV1>(DEVICE_RUNTIME_UPGRADE_RUNTIME_KINDS_V1);

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const string = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;
const timestamp = (value: unknown): value is string =>
  string(value, 80) && Number.isFinite(Date.parse(value));
const only = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every(key => allowed.has(key));
};

export function isDeviceRuntimeUpgradeBindingV1(value: unknown): value is DeviceRuntimeUpgradeBindingV1 {
  return record(value)
    && only(value, ["runtimeId", "runtimeKind", "routeRevision"])
    && string(value.runtimeId, 256)
    && typeof value.runtimeKind === "string"
    && RUNTIME_KINDS.has(value.runtimeKind as DeviceRuntimeUpgradeRuntimeKindV1)
    && string(value.routeRevision, 256);
}

export function isDeviceRuntimeUpgradeFailureV1(value: unknown): value is DeviceRuntimeUpgradeFailureV1 {
  return record(value)
    && only(value, ["code", "message", "at"])
    && typeof value.code === "string"
    && FAILURE_CODES.has(value.code as DeviceRuntimeUpgradeFailureCodeV1)
    && string(value.message, 1024)
    && timestamp(value.at);
}

export function isDeviceRuntimeUpgradeRecordV1(value: unknown): value is DeviceRuntimeUpgradeRecordV1 {
  if (!record(value) || !only(value, [
    "schemaVersion", "upgradeId", "ownerScope", "deviceId", "expectedLifecycleRevision",
    "appliedLifecycleRevision", "sourceProfile", "sourceHealth", "targetProfile", "targetRuntimeVersion", "resourceDeliveryId", "binding", "state", "attempt",
    "createdAt", "updatedAt", "verification", "failure", "evidenceRefs",
  ])) return false;
  return value.schemaVersion === DEVICE_RUNTIME_UPGRADE_SCHEMA_VERSION_V1
    && string(value.upgradeId, 256)
    && string(value.ownerScope, 512)
    && string(value.deviceId, 256)
    && string(value.expectedLifecycleRevision, 128)
    && (value.appliedLifecycleRevision === undefined || string(value.appliedLifecycleRevision, 128))
    && isDeviceRuntimeProfileV1(value.sourceProfile)
    && isDeviceRuntimeProfileV1(value.targetProfile)
    && string(value.targetRuntimeVersion, 128)
    && (value.resourceDeliveryId === undefined || string(value.resourceDeliveryId, 256))
    && isDeviceRuntimeUpgradeBindingV1(value.binding)
    && typeof value.state === "string"
    && STATES.has(value.state as DeviceRuntimeUpgradeStateV1)
    && typeof value.attempt === "number"
    && Number.isSafeInteger(value.attempt)
    && value.attempt >= 1
    && timestamp(value.createdAt)
    && timestamp(value.updatedAt)
    && (value.verification === undefined || isDeviceLifecycleHealthRecordV1(value.verification))
    && (value.failure === undefined || isDeviceRuntimeUpgradeFailureV1(value.failure))
    && Array.isArray(value.evidenceRefs)
    && value.evidenceRefs.length <= 64
    && value.evidenceRefs.every(entry => string(entry, 512));
}

export function isDeviceRuntimeUpgradePlanInputV1(value: unknown): value is DeviceRuntimeUpgradePlanInputV1 {
  if (!record(value) || !only(value, [
    "upgradeId", "ownerScope", "deviceId", "expectedLifecycleRevision", "targetProfile",
    "targetRuntimeVersion", "resourceDeliveryId", "binding",
  ])) return false;
  return (value.upgradeId === undefined || string(value.upgradeId, 256))
    && string(value.ownerScope, 512)
    && string(value.deviceId, 256)
    && string(value.expectedLifecycleRevision, 128)
    && isDeviceRuntimeProfileV1(value.targetProfile)
    && string(value.targetRuntimeVersion, 128)
    && (value.resourceDeliveryId === undefined || string(value.resourceDeliveryId, 256))
    && isDeviceRuntimeUpgradeBindingV1(value.binding);
}
