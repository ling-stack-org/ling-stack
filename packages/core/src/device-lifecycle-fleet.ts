import {
  isDeviceLifecycleFleetProjectionV1,
  isDeviceLifecycleRecordV1,
  isDeviceLifecycleDispatchableV1,
  type DeviceLifecycleFleetBucketV1,
  type DeviceLifecycleFleetProjectionV1,
  type DeviceLifecycleRecordV1,
} from "@ling-stack/contracts";

import { DeviceLifecycleError, type DeviceLifecycleStore } from "./device-lifecycle.js";

export function projectDeviceLifecycleFleetV1(
  ownerScope: string,
  records: readonly DeviceLifecycleRecordV1[],
  now: string,
  generatedAt = now,
): DeviceLifecycleFleetProjectionV1 {
  if (ownerScope.length === 0 || ownerScope.length > 512 || !Number.isFinite(Date.parse(now)) || !Number.isFinite(Date.parse(generatedAt))) {
    throw new DeviceLifecycleError("invalid_record", "fleet projection input is invalid");
  }
  if (records.some(record => !isDeviceLifecycleRecordV1(record) || record.ownership.ownerScope !== ownerScope)) {
    throw new DeviceLifecycleError("invalid_record", "fleet projection contains a record outside the owner scope");
  }
  const projection: DeviceLifecycleFleetProjectionV1 = {
    schemaVersion: "1.0",
    ownerScope,
    generatedAt,
    totalDevices: records.length,
    dispatchableDevices: records.filter(record => isDeviceLifecycleDispatchableV1(record, now)).length,
    lifecycleStates: bucket(records.map(record => record.lifecycleState)),
    healthStates: bucket(records.map(record => record.health.state)),
    deviceKinds: bucket(records.map(record => record.kind)),
    compatibilityKeys: bucket(records.map(record => record.health.compatibilityKey)),
    runtimeVersions: bucket(records.map(record => record.health.runtimeVersion)),
    adapterVersions: bucket(records.map(record => record.health.adapterVersion)),
    firmwareVersions: bucket(records.flatMap(record => record.health.firmwareVersion ? [record.health.firmwareVersion] : [])),
  };
  if (!isDeviceLifecycleFleetProjectionV1(projection)) throw new DeviceLifecycleError("invalid_record", "fleet projection is invalid");
  return projection;
}

export class DeviceLifecycleFleetManager {
  readonly store: DeviceLifecycleStore;
  readonly now: () => string;

  constructor(options: { readonly store: DeviceLifecycleStore; readonly now?: () => string }) {
    this.store = options.store;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  project(ownerScope: string, generatedAt = this.now()): DeviceLifecycleFleetProjectionV1 {
    if (!this.store.list) throw new DeviceLifecycleError("invalid_record", "fleet projection requires lifecycle store enumeration");
    const records = this.store.list(ownerScope);
    return projectDeviceLifecycleFleetV1(ownerScope, records, this.now(), generatedAt);
  }
}

function bucket(values: readonly string[]): readonly DeviceLifecycleFleetBucketV1[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([key, count]) => ({ key, count }));
}
