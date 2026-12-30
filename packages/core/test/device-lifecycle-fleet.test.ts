import assert from "node:assert/strict";
import test from "node:test";

import { DeviceLifecycleFleetManager, DeviceLifecycleManager, projectDeviceLifecycleFleetV1,
  SqliteDeviceLifecycleFleetStore, SqliteDeviceLifecycleStore, type DeviceLifecycleStore } from "../dist/index.js";

const record = (deviceId: string, patch: Record<string, unknown> = {}) => ({
  schemaVersion: "1.0" as const,
  deviceId,
  kind: "linux" as const,
  lifecycleState: "active" as const,
  lifecycleRevision: "1",
  ownership: { ownerScope: "user:u1", revision: `owner-${deviceId}`, changedAt: "2026-11-30T12:00:00.000Z", changedBy: "u1" },
  accessGrants: [],
  credential: { credentialId: `credential-${deviceId}`, revision: "1", fingerprint: "fp", issuedAt: "2026-11-30T12:00:00.000Z" },
  profile: { profileId: `profile-${deviceId}`, revision: "1", adapterId: "linux.ssh", adapterVersion: "1.0" },
  health: { state: "healthy" as const, observedAt: "2026-11-30T12:00:00.000Z", quality: "good" as const, runtimeVersion: "1.0", adapterVersion: "1.0", compatibilityKey: "linux:1", ...patch },
  enrolledAt: "2026-11-30T12:00:00.000Z",
});

test("fleet projection aggregates owner-scoped lifecycle and dispatchability without exposing records", () => {
  const projection = projectDeviceLifecycleFleetV1("user:u1", [
    record("device-1"),
    record("device-2", { state: "offline", quality: "stale", firmwareVersion: "fw-2" }),
  ], "2026-11-30T12:01:00.000Z");
  assert.equal(projection.totalDevices, 2);
  assert.equal(projection.dispatchableDevices, 2);
  assert.deepEqual(projection.healthStates, [{ key: "healthy", count: 1 }, { key: "offline", count: 1 }]);
  assert.deepEqual(projection.firmwareVersions, [{ key: "fw-2", count: 1 }]);
  assert.equal("deviceId" in projection, false);
});

test("fleet manager reads the durable lifecycle store by owner scope", () => {
  const store = new SqliteDeviceLifecycleStore();
  try {
    store.enroll(record("device-1"));
    store.enroll({ ...record("device-2"), ownership: { ...record("device-2").ownership, ownerScope: "user:u2" } });
    const manager = new DeviceLifecycleFleetManager({ store, now: () => "2026-11-30T12:01:00.000Z" });
    assert.equal(manager.project("user:u1").totalDevices, 1);
    assert.equal(manager.project("user:u2").totalDevices, 1);
  } finally { store.close(); }
});

test("peer observations cannot enroll devices, move between owners or regress on a delayed response", t => {
  const source = new SqliteDeviceLifecycleStore();
  const receiver = new SqliteDeviceLifecycleStore();
  t.after(() => { source.close(); receiver.close(); });
  const owner = new DeviceLifecycleManager({ store: source });
  const publisher = new SqliteDeviceLifecycleFleetStore(owner);
  const observer = new SqliteDeviceLifecycleFleetStore(new DeviceLifecycleManager({ store: receiver }));
  const binding = { sourceRuntimeId: "pc-1", targetRuntimeId: "pc-2", ownerScope: "user:u1" };
  owner.enroll(record("device-1"));
  owner.enroll({ ...record("device-2"), ownership: { ...record("device-2").ownership, ownerScope: "user:u2" } });
  const first = publisher.publish(binding);
  assert.equal(first.fleet.totalDevices, 1);
  assert.equal(first.fleet.dispatchableDevices, 1);
  assert.doesNotMatch(JSON.stringify(first), /credential|device-1|device-2/);
  owner.retire("device-1");
  const second = publisher.publish(binding);
  assert.equal(second.revision, first.revision + 1);
  assert.equal(second.fleet.dispatchableDevices, 0);
  for (const change of [{ sourceRuntimeId: "pc-3" }, { targetRuntimeId: "pc-3" }, { ownerScope: "user:u2" }]) {
    const other = { ...binding, ...change };
    assert.throws(() => observer.observe(other, first), { code: "invalid_record" });
    assert.equal(observer.latest(other), undefined);
  }
  const accepted = observer.observe(binding, second);
  for (const stale of [first, second, { ...first, revision: second.revision }]) {
    assert.throws(() => observer.observe(binding, stale), { code: "invalid_transition" });
  }
  assert.deepEqual(observer.latest(binding), accepted);
  assert.deepEqual(receiver.list(), []);
  assert.equal(receiver.database.prepare("SELECT COUNT(*) AS n FROM device_fleet_observations").get()?.n, 1);
});

test("a failed projection rolls back the publication revision", t => {
  const store = new SqliteDeviceLifecycleStore();
  t.after(() => store.close());
  const manager = new DeviceLifecycleManager({ store });
  const publisher = new SqliteDeviceLifecycleFleetStore(manager);
  const binding = { sourceRuntimeId: "a", targetRuntimeId: "b", ownerScope: "user:u1" };
  const fail = t.mock.method(manager, "projectFleet", () => { throw new Error("read unavailable"); });
  assert.throws(() => publisher.publish(binding), /read unavailable/);
  fail.mock.restore();
  const published = publisher.publish(binding);
  assert.equal(published.revision, 1);
  assert.equal(published.fleet.totalDevices, 0);
});

test("fleet projection fails closed when a custom store cannot enumerate", () => {
  const store: DeviceLifecycleStore = {
    enroll: value => value,
    get: () => undefined,
    save: value => value,
  };
  const manager = new DeviceLifecycleFleetManager({ store, now: () => "2026-11-30T12:01:00.000Z" });
  assert.throws(() => manager.project("user:u1"), /requires lifecycle store enumeration/u);
});
