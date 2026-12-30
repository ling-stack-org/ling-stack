import assert from "node:assert/strict";
import test from "node:test";

import { isDeviceRuntimeUpgradeRecordV1 } from "../dist/device-runtime-upgrade.js";

const record = {
  schemaVersion: "1.0" as const,
  upgradeId: "upgrade-contract-1",
  ownerScope: "user:contract",
  deviceId: "device-contract-1",
  expectedLifecycleRevision: "4",
  sourceProfile: { profileId: "profile-1", revision: "profile-1", adapterId: "linux.ssh", adapterVersion: "1.0" },
  sourceHealth: { state: "healthy" as const, observedAt: "2026-11-30T12:00:00.000Z", quality: "good" as const, runtimeVersion: "1.0", adapterVersion: "1.0", compatibilityKey: "linux:1" },
  targetProfile: { profileId: "profile-2", revision: "profile-2", adapterId: "linux.ssh", adapterVersion: "2.0" },
  targetRuntimeVersion: "2.0",
  binding: { runtimeId: "edge-1", runtimeKind: "edge" as const, routeRevision: "route-1" },
  state: "planned" as const,
  attempt: 1,
  createdAt: "2026-11-30T12:00:00.000Z",
  updatedAt: "2026-11-30T12:00:00.000Z",
  evidenceRefs: [],
};

test("runtime upgrade record validates target binding and rejects secret or unknown fields", () => {
  assert.equal(isDeviceRuntimeUpgradeRecordV1(record), true);
  assert.equal(isDeviceRuntimeUpgradeRecordV1({ ...record, secret: "private" }), false);
  assert.equal(isDeviceRuntimeUpgradeRecordV1({ ...record, binding: { ...record.binding, routeRevision: "" } }), false);
});
