import { DEVICE_KINDS_V1 } from "./device.js";
import type { DeviceKindV1 } from "./device.js";
import { DEVICE_LIFECYCLE_HEALTH_V1, DEVICE_LIFECYCLE_STATES_V1 } from "./device-lifecycle.js";

export const DEVICE_LIFECYCLE_FLEET_SCHEMA_VERSION_V1 = "1.0" as const;

export interface DeviceLifecycleFleetBucketV1 {
  readonly key: string;
  readonly count: number;
}

export interface DeviceLifecycleFleetProjectionV1 {
  readonly schemaVersion: typeof DEVICE_LIFECYCLE_FLEET_SCHEMA_VERSION_V1;
  readonly ownerScope: string;
  readonly generatedAt: string;
  readonly totalDevices: number;
  readonly dispatchableDevices: number;
  readonly lifecycleStates: readonly DeviceLifecycleFleetBucketV1[];
  readonly healthStates: readonly DeviceLifecycleFleetBucketV1[];
  readonly deviceKinds: readonly DeviceLifecycleFleetBucketV1[];
  readonly compatibilityKeys: readonly DeviceLifecycleFleetBucketV1[];
  readonly runtimeVersions: readonly DeviceLifecycleFleetBucketV1[];
  readonly adapterVersions: readonly DeviceLifecycleFleetBucketV1[];
  readonly firmwareVersions: readonly DeviceLifecycleFleetBucketV1[];
}

/** A single runtime's aggregate. The revision belongs to the ordered runtime pair and owner. */
export interface DeviceLifecycleFleetSnapshotV1 {
  readonly schemaVersion: typeof DEVICE_LIFECYCLE_FLEET_SCHEMA_VERSION_V1;
  readonly sourceRuntimeId: string;
  readonly targetRuntimeId: string;
  readonly revision: number;
  readonly fleet: DeviceLifecycleFleetProjectionV1;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown, max = 512): value is string => typeof value === "string" && value.length > 0 && value.length <= max;
const isTimestamp = (value: unknown): value is string => isText(value, 80) && Number.isFinite(Date.parse(value));
const isInteger = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(value).every(key => keys.includes(key));
const isBucket = (value: unknown): value is DeviceLifecycleFleetBucketV1 => isRecord(value)
  && hasOnly(value, ["key", "count"])
  && isText(value.key, 512)
  && isInteger(value.count);
const isBucketList = (value: unknown): value is readonly DeviceLifecycleFleetBucketV1[] => Array.isArray(value)
  && value.length <= 512
  && value.every(isBucket)
  && new Set(value.map(item => item.key)).size === value.length;

export function isDeviceLifecycleFleetProjectionV1(value: unknown): value is DeviceLifecycleFleetProjectionV1 {
  return isRecord(value)
    && hasOnly(value, ["schemaVersion", "ownerScope", "generatedAt", "totalDevices", "dispatchableDevices", "lifecycleStates", "healthStates", "deviceKinds", "compatibilityKeys", "runtimeVersions", "adapterVersions", "firmwareVersions"])
    && value.schemaVersion === DEVICE_LIFECYCLE_FLEET_SCHEMA_VERSION_V1
    && isText(value.ownerScope)
    && isTimestamp(value.generatedAt)
    && isInteger(value.totalDevices)
    && isInteger(value.dispatchableDevices)
    && value.dispatchableDevices <= value.totalDevices
    && isBucketList(value.lifecycleStates)
    && isBucketList(value.healthStates)
    && isBucketList(value.deviceKinds)
    && value.deviceKinds.every(item => DEVICE_KINDS_V1.includes(item.key as DeviceKindV1))
    && isBucketList(value.compatibilityKeys)
    && isBucketList(value.runtimeVersions)
    && isBucketList(value.adapterVersions)
    && isBucketList(value.firmwareVersions);
}

export function isDeviceLifecycleFleetSnapshotV1(value: unknown): value is DeviceLifecycleFleetSnapshotV1 {
  if (!isRecord(value) || !hasOnly(value, ["schemaVersion", "sourceRuntimeId", "targetRuntimeId", "revision", "fleet"])
    || value.schemaVersion !== DEVICE_LIFECYCLE_FLEET_SCHEMA_VERSION_V1
    || !isText(value.sourceRuntimeId, 256) || !isText(value.targetRuntimeId, 256)
    || value.sourceRuntimeId === value.targetRuntimeId || !isInteger(value.revision) || value.revision === 0
    || !isDeviceLifecycleFleetProjectionV1(value.fleet)) return false;
  const fleet = value.fleet;
  const count = (items: readonly DeviceLifecycleFleetBucketV1[]) => items.reduce((sum, item) => sum + item.count, 0);
  const complete = [fleet.lifecycleStates, fleet.healthStates, fleet.deviceKinds, fleet.compatibilityKeys,
    fleet.runtimeVersions, fleet.adapterVersions];
  const retired = fleet.lifecycleStates.find(item => item.key === "retired")?.count ?? 0;
  return complete.every(items => count(items) === fleet.totalDevices)
    && count(fleet.firmwareVersions) <= fleet.totalDevices
    && [...complete, fleet.firmwareVersions].every(items => items.every(item => item.count > 0))
    && fleet.lifecycleStates.every(item => DEVICE_LIFECYCLE_STATES_V1.some(state => state === item.key))
    && fleet.healthStates.every(item => DEVICE_LIFECYCLE_HEALTH_V1.some(state => state === item.key))
    && fleet.dispatchableDevices <= fleet.totalDevices - retired;
}
