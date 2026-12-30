import assert from "node:assert/strict";
import test from "node:test";

import { isDeviceLifecycleFleetProjectionV1, isDeviceLifecycleFleetSnapshotV1 } from "../dist/device-lifecycle-fleet.js";

const projection = {
  schemaVersion: "1.0" as const,
  ownerScope: "user:u1",
  generatedAt: "2026-11-30T12:00:00.000Z",
  totalDevices: 2,
  dispatchableDevices: 1,
  lifecycleStates: [{ key: "active", count: 1 }, { key: "retired", count: 1 }],
  healthStates: [{ key: "healthy", count: 1 }, { key: "offline", count: 1 }],
  deviceKinds: [{ key: "linux", count: 2 }],
  compatibilityKeys: [{ key: "linux:1", count: 2 }],
  runtimeVersions: [{ key: "1.0", count: 2 }],
  adapterVersions: [{ key: "1.0", count: 2 }],
  firmwareVersions: [],
};

test("lifecycle fleet projection accepts bounded aggregate counts", () => {
  assert.equal(isDeviceLifecycleFleetProjectionV1(projection), true);
});

test("peer fleet snapshots require complete owner aggregates and cannot expose records", () => {
  const snapshot = { schemaVersion: "1.0", sourceRuntimeId: "source", targetRuntimeId: "target", revision: 1, fleet: projection };
  assert.ok(isDeviceLifecycleFleetSnapshotV1(snapshot));
  for (const change of [{ revision: 0 }, { revision: 1.5 }, { targetRuntimeId: "source" }, { deviceId: "hidden" }]) {
    assert.equal(isDeviceLifecycleFleetSnapshotV1({ ...snapshot, ...change }), false);
  }
  for (const change of [
    { lifecycleStates: [{ key: "unexpected", count: 2 }] }, { healthStates: [{ key: "healthy", count: 1 }] },
    { healthStates: [{ key: "unknown", count: 2 }] }, { runtimeVersions: [] }, { dispatchableDevices: 2 },
    { firmwareVersions: [{ key: "fw", count: 3 }] }, { firmwareVersions: [{ key: "fw", count: 0 }] },
    { credential: "hidden" }, { adapterVersions: [{ key: "a", count: 2, endpoint: "hidden" }] },
  ]) assert.equal(isDeviceLifecycleFleetSnapshotV1({ ...snapshot, fleet: { ...projection, ...change } }), false);
});

test("lifecycle fleet projection rejects unknown fields and impossible dispatch counts", () => {
  assert.equal(isDeviceLifecycleFleetProjectionV1({ ...projection, unexpected: true }), false);
  assert.equal(isDeviceLifecycleFleetProjectionV1({ ...projection, dispatchableDevices: 3 }), false);
  assert.equal(isDeviceLifecycleFleetProjectionV1({ ...projection, deviceKinds: [{ key: "unknown", count: 1 }] }), false);
});
