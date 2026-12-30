import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  DeviceLifecycleManager,
  DeviceRuntimeUpgradeError,
  DeviceRuntimeUpgradeManager,
  SqliteDeviceRuntimeUpgradeStore,
} from "../dist/index.js";

const baseRecord = {
  schemaVersion: "1.0" as const,
  deviceId: "upgrade-device-1",
  kind: "linux" as const,
  lifecycleState: "active" as const,
  lifecycleRevision: "4",
  ownership: { ownerScope: "user:upgrade", revision: "owner-1", changedAt: "2026-11-30T12:00:00.000Z", changedBy: "user-upgrade" },
  accessGrants: [],
  credential: { credentialId: "credential-1", revision: "credential-1", fingerprint: "fingerprint-1", issuedAt: "2026-11-30T12:00:00.000Z" },
  profile: { profileId: "profile-1", revision: "profile-1", adapterId: "linux.ssh", adapterVersion: "1.0" },
  health: { state: "healthy" as const, observedAt: "2026-11-30T12:00:00.000Z", quality: "good" as const, runtimeVersion: "1.0", adapterVersion: "1.0", compatibilityKey: "linux:1" },
  enrolledAt: "2026-11-30T12:00:00.000Z",
};

const targetProfile = { profileId: "profile-2", revision: "profile-2", adapterId: "linux.ssh", adapterVersion: "2.0" } as const;
const binding = { runtimeId: "edge-1", runtimeKind: "edge" as const, routeRevision: "route-1" };

function setup(store?: SqliteDeviceRuntimeUpgradeStore) {
  const lifecycle = new DeviceLifecycleManager({ now: () => "2026-11-30T12:01:00.000Z" });
  lifecycle.enroll(baseRecord);
  const manager = new DeviceRuntimeUpgradeManager({ lifecycle, store, now: () => "2026-11-30T12:01:00.000Z", createUpgradeId: () => "upgrade-1" });
  return { lifecycle, manager };
}

function plan(manager: DeviceRuntimeUpgradeManager) {
  return manager.plan({ ownerScope: "user:upgrade", deviceId: baseRecord.deviceId, expectedLifecycleRevision: baseRecord.lifecycleRevision, targetProfile, targetRuntimeVersion: "2.0", binding });
}

const executor = {
  apply: () => undefined,
  verify: () => ({ state: "healthy" as const, observedAt: "2026-11-30T12:01:00.000Z", quality: "good" as const, runtimeVersion: "2.0", adapterVersion: "2.0", compatibilityKey: "linux:2" }),
  rollback: () => undefined,
};

test("runtime upgrade executes, verifies, commits lifecycle atomically, and rolls back", () => {
  const { lifecycle, manager } = setup();
  const planned = plan(manager);
  const completed = manager.execute(planned.upgradeId, executor);
  assert.equal(completed.state, "completed");
  assert.equal(lifecycle.get(baseRecord.deviceId).profile.revision, targetProfile.revision);
  assert.equal(manager.rollback(planned.upgradeId, executor).state, "rolled_back");
  assert.equal(lifecycle.get(baseRecord.deviceId).profile.revision, baseRecord.profile.revision);
  assert.equal(lifecycle.get(baseRecord.deviceId).health.runtimeVersion, baseRecord.health.runtimeVersion);
});

test("unknown apply outcome is durable and requires explicit retry", () => {
  const { manager } = setup();
  const planned = plan(manager);
  const unknownExecutor = { ...executor, apply: () => { throw new DeviceRuntimeUpgradeError("apply_failed", "connection dropped after dispatch", "unknown"); } };
  assert.equal(manager.execute(planned.upgradeId, unknownExecutor).state, "unknown");
  assert.throws(() => manager.execute(planned.upgradeId, executor), /cannot transition from unknown/);
  assert.equal(manager.retry(planned.upgradeId).state, "planned");
});

test("verification mismatch fails without mutating the lifecycle profile", () => {
  const { lifecycle, manager } = setup();
  const planned = plan(manager);
  const mismatchedExecutor = {
    ...executor,
    verify: () => ({ state: "healthy" as const, observedAt: "2026-11-30T12:01:00.000Z", quality: "good" as const, runtimeVersion: "1.9", adapterVersion: "1.9", compatibilityKey: "linux:old" }),
  };
  const failed = manager.execute(planned.upgradeId, mismatchedExecutor);
  assert.equal(failed.state, "failed");
  assert.equal(failed.failure?.code, "verification_failed");
  assert.equal(lifecycle.get(baseRecord.deviceId).profile.revision, baseRecord.profile.revision);
});

test("SQLite upgrade journal marks interrupted operations unknown after reopen", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-runtime-upgrade-"));
  const databasePath = join(directory, "runtime-upgrades.sqlite");
  try {
    const firstStore = new SqliteDeviceRuntimeUpgradeStore({ databasePath });
    const first = setup(firstStore);
    const planned = plan(first.manager);
    first.manager.store.write({ ...planned, state: "executing", updatedAt: "2026-11-30T12:01:00.000Z" });
    firstStore.close();
    const reopenedStore = new SqliteDeviceRuntimeUpgradeStore({ databasePath });
    const reopened = setup(reopenedStore);
    const recovered = reopened.manager.get(planned.upgradeId);
    assert.equal(recovered.state, "unknown");
    assert.equal(recovered.failure?.code, "interrupted");
    reopenedStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});


test("planned upgrades recheck credential expiry and the active resource before target dispatch", () => {
  let now = "2026-11-30T12:01:00.000Z";
  const lifecycle = new DeviceLifecycleManager({ now: () => now });
  lifecycle.enroll({ ...baseRecord, credential: { ...baseRecord.credential, expiresAt: "2026-11-30T13:00:00.000Z" } });
  let active = true;
  const manager = new DeviceRuntimeUpgradeManager({ lifecycle, now: () => now, resourceDelivery: {
    read: () => active ? { state: "active", binding: { ...binding, targetId: baseRecord.deviceId }, manifest: { kind: "profile", resourceId: targetProfile.profileId,
      revision: targetProfile.revision } } : undefined,
  } });
  const planned = manager.plan({ ownerScope: baseRecord.ownership.ownerScope, deviceId: baseRecord.deviceId,
    expectedLifecycleRevision: baseRecord.lifecycleRevision, targetProfile, targetRuntimeVersion: "2.0", binding,
    resourceDeliveryId: "signed-profile" });
  let calls = 0;
  const observed = { ...executor, apply: () => { calls++; } };
  active = false;
  assert.throws(() => manager.execute(planned.upgradeId, observed), /not active/);
  active = true;
  now = "2026-11-30T13:01:00.000Z";
  assert.throws(() => manager.execute(planned.upgradeId, observed), /not dispatchable/);
  assert.equal(calls, 0);
  assert.equal(manager.get(planned.upgradeId).state, "planned");
});

test("rollback fences an unrelated current profile or retired device before issuing a target command", () => {
  const { lifecycle, manager } = setup();
  const planned = plan(manager);
  manager.execute(planned.upgradeId, executor);
  lifecycle.updateProfile(baseRecord.deviceId, { ...targetProfile, revision: "operator-change" });
  let calls = 0;
  const observed = { ...executor, rollback: () => { calls++; } };
  assert.throws(() => manager.rollback(planned.upgradeId, observed), /outside this runtime upgrade/);
  lifecycle.retire(baseRecord.deviceId);
  assert.throws(() => manager.rollback(planned.upgradeId, observed), /not dispatchable/);
  assert.equal(calls, 0);
  assert.equal(manager.get(planned.upgradeId).state, "completed");
});

test("lost rollback acknowledgement stays unknown and preserves the prior lifecycle record", () => {
  const { lifecycle, manager } = setup();
  const planned = plan(manager);
  manager.execute(planned.upgradeId, executor);
  const unknown = manager.rollback(planned.upgradeId, { ...executor, rollback: () => {
    throw new DeviceRuntimeUpgradeError("rollback_failed", "target acknowledgement was lost", "unknown");
  } });
  assert.equal(unknown.state, "unknown");
  assert.equal(lifecycle.get(baseRecord.deviceId).profile.revision, targetProfile.revision);
});

test("an explicitly unknown async attempt cannot race another upgrade on the same target", async () => {
  const { manager } = setup();
  const first = plan(manager);
  const next = manager.plan({ upgradeId: "later", ownerScope: first.ownerScope, deviceId: first.deviceId,
    expectedLifecycleRevision: first.expectedLifecycleRevision, targetProfile, targetRuntimeVersion: "2.0", binding });
  let release!: () => void;
  let verifies = 0;
  const run = manager.execute(first.upgradeId, { apply: () => new Promise<void>(done => { release = done; }),
    verify: async () => { verifies++; return executor.verify(); }, rollback: async () => {} });
  manager.markUnknown(first.upgradeId);
  assert.throws(() => manager.execute(next.upgradeId, executor), /another runtime transition/);
  release();
  assert.equal((await run).state, "unknown");
  assert.equal(verifies, 0);
  assert.equal(manager.execute(next.upgradeId, executor).state, "completed");
});
