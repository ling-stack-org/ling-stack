import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { DeviceLifecycleManager } from "../dist/device-lifecycle.js";
import { SqliteDeviceLifecycleStore } from "../dist/storage/sqlite/device-lifecycle-store.js";

const record = {
  schemaVersion: "1.0" as const,
  deviceId: "durable-device",
  kind: "linux" as const,
  lifecycleState: "active" as const,
  lifecycleRevision: "1",
  ownership: { ownerScope: "user:u1", revision: "owner-1", changedAt: "2026-11-29T12:00:00Z", changedBy: "u1" },
  accessGrants: [],
  credential: { credentialId: "credential-1", revision: "credential-1", fingerprint: "fingerprint", issuedAt: "2026-11-29T12:00:00Z" },
  profile: { profileId: "profile-1", revision: "profile-1", adapterId: "linux.ssh", adapterVersion: "1.0" },
  health: { state: "healthy" as const, observedAt: "2026-11-29T12:00:00Z", quality: "good" as const, runtimeVersion: "1.0", adapterVersion: "1.0", compatibilityKey: "linux:1" },
  enrolledAt: "2026-11-29T12:00:00Z",
};

test("lifecycle manager reopens against the durable store and preserves CAS", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-lifecycle-manager-"));
  const databasePath = join(directory, "lifecycle.sqlite");
  try {
    const store = new SqliteDeviceLifecycleStore({ databasePath });
    const first = new DeviceLifecycleManager({ store, now: () => "2026-11-29T12:01:00Z" });
    first.enroll(record);
    const transferred = first.transferOwnership("durable-device", {
      ownerScope: "user:u2",
      revision: "owner-2",
      changedAt: "2026-11-29T12:01:00Z",
      changedBy: "u2",
    });
    assert.equal(transferred.lifecycleRevision, "2");
    store.close();

    const reopenedStore = new SqliteDeviceLifecycleStore({ databasePath });
    const reopened = new DeviceLifecycleManager({ store: reopenedStore, now: () => "2026-11-29T12:02:00Z" });
    assert.equal(reopened.get("durable-device").ownership.ownerScope, "user:u2");
    assert.equal(reopened.retire("durable-device").lifecycleState, "retired");
    assert.throws(() => reopenedStore.save({ ...record, lifecycleRevision: "3" }, "1"), /stale|revision/i);
    reopenedStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("health advances the lifecycle revision and cannot undo retirement across restart", t => {
  const directory = mkdtempSync(join(tmpdir(), "ling-lifecycle-health-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const databasePath = join(directory, "lifecycle.sqlite");
  const now = () => "2026-11-29T12:02:00Z";
  const first = new SqliteDeviceLifecycleStore({ databasePath });
  const { deviceId, lifecycleRevision } = record;
  const offline = { ...record.health, state: "offline" as const, observedAt: "2026-11-29T12:01:00Z" };
  let retired;
  try {
    const manager = new DeviceLifecycleManager({ store: first, now });
    manager.enroll(record);
    const updated = manager.updateHealth(deviceId, offline, lifecycleRevision);
    assert.equal(updated.lifecycleState, "degraded");
    assert.equal(updated.lifecycleRevision, "2");
    assert.throws(() => first.save(record, lifecycleRevision), { code: "revision_conflict" });
    assert.throws(() => manager.updateHealth(deviceId, record.health, lifecycleRevision), { code: "invalid_transition" });
    assert.throws(() => manager.commitRuntimeUpgrade(deviceId, lifecycleRevision, record.profile, record.health),
      { code: "invalid_transition" });
    retired = manager.retire(deviceId);
  } finally {
    first.close();
  }
  const reopened = new SqliteDeviceLifecycleStore({ databasePath });
  try {
    const replacement = new DeviceLifecycleManager({ store: reopened, now });
    for (const report of [offline, record.health]) {
      assert.throws(() => replacement.updateHealth(deviceId, report), { code: "retired" });
    }
    assert.deepEqual(replacement.get(deviceId), retired);
    assert.throws(() => replacement.assertDispatchable(deviceId), { code: "retired" });
    assert.equal(replacement.projectFleet(record.ownership.ownerScope).dispatchableDevices, 0);
  } finally {
    reopened.close();
  }
});

test("legacy retirement evidence remains visible and blocks lifecycle changes and dispatch", t => {
  const store = new SqliteDeviceLifecycleStore();
  t.after(() => store.close());
  const retiredAt = "2026-11-29T12:01:00Z";
  const now = () => "2026-11-29T12:02:00Z";
  const legacy = store.enroll({ ...record, lifecycleState: "degraded", retiredAt });
  const manager = new DeviceLifecycleManager({ store, now });
  assert.equal(manager.get(legacy.deviceId).lifecycleState, "retired");
  assert.equal(manager.retire(legacy.deviceId).retiredAt, retiredAt);
  assert.throws(() => manager.updateHealth(legacy.deviceId, record.health), { code: "retired" });
  assert.throws(() => manager.rotateCredential(legacy.deviceId, record.credential), { code: "retired" });
  assert.throws(() => manager.assertDispatchable(legacy.deviceId), { code: "retired" });
  assert.throws(() => store.assertDispatchable(legacy.deviceId, now()), { code: "not_dispatchable" });
  const fleet = manager.projectFleet(record.ownership.ownerScope);
  assert.equal(fleet.dispatchableDevices, 0);
  assert.deepEqual(fleet.lifecycleStates, [{ key: "retired", count: 1 }]);
});
