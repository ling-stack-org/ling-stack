import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  DeviceCredentialDeliveryError,
  DeviceCredentialDeliveryManager,
  DeviceLifecycleManager,
  InMemoryDeviceSecretBroker,
  SqliteDeviceCredentialDeliveryStore,
} from "../dist/index.js";

const baseRecord = {
  schemaVersion: "1.0" as const,
  deviceId: "credential-device-1",
  kind: "linux" as const,
  lifecycleState: "active" as const,
  lifecycleRevision: "1",
  ownership: { ownerScope: "user:credential", revision: "owner-1", changedAt: "2026-11-30T12:00:00.000Z", changedBy: "user-credential" },
  accessGrants: [],
  credential: { credentialId: "credential-1", revision: "credential-1", fingerprint: "fingerprint-1", issuedAt: "2026-11-30T12:00:00.000Z" },
  profile: { profileId: "profile-1", revision: "profile-1", adapterId: "linux.ssh", adapterVersion: "1.0" },
  health: { state: "healthy" as const, observedAt: "2026-11-30T12:00:00.000Z", quality: "good" as const, runtimeVersion: "1.0", adapterVersion: "1.0", compatibilityKey: "linux:1" },
  enrolledAt: "2026-11-30T12:00:00.000Z",
};

const secretReference = {
  ref: "broker:credential-device-1/ssh",
  targetDeviceId: "credential-device-1",
  purpose: "ssh connection",
  revision: "secret-1",
  expiresAt: "2026-11-30T12:10:00.000Z",
} as const;

function setup(store?: SqliteDeviceCredentialDeliveryStore) {
  const lifecycle = new DeviceLifecycleManager({ now: () => "2026-11-30T12:01:00.000Z" });
  lifecycle.enroll(baseRecord);
  const broker = new InMemoryDeviceSecretBroker();
  broker.register(secretReference, "private-material");
  const manager = new DeviceCredentialDeliveryManager({
    lifecycle,
    secretBroker: broker,
    store,
    now: () => "2026-11-30T12:01:00.000Z",
    createLeaseId: () => "lease-1",
  });
  return { lifecycle, broker, manager };
}

function issue(manager: DeviceCredentialDeliveryManager, overrides: Record<string, unknown> = {}) {
  return manager.issue({
    targetDeviceId: baseRecord.deviceId,
    credentialId: baseRecord.credential.credentialId,
    credentialRevision: baseRecord.credential.revision,
    credentialFingerprint: baseRecord.credential.fingerprint,
    recipientOwnerKind: "edge",
    recipientOwnerId: "edge-1",
    routeRevision: "edge-route-1",
    actionId: "action-credential-1",
    secretReference,
    expiresAt: "2026-11-30T12:05:00.000Z",
    ...overrides,
  });
}

const binding = { actionId: "action-credential-1", recipientOwnerKind: "edge" as const, recipientOwnerId: "edge-1", routeRevision: "edge-route-1" };

test("credential delivery resolves transient material and persists only metadata", () => {
  const { manager } = setup();
  const lease = issue(manager);
  const resolved = manager.resolve(lease.leaseId, binding);
  assert.equal(resolved.resolution.value, "private-material");
  assert.equal(resolved.lease.state, "delivered");
  const persisted = manager.get(lease.leaseId);
  assert.equal("value" in persisted, false);
  assert.equal(JSON.stringify(persisted).includes("private-material"), false);
  assert.equal(manager.acknowledge(lease.leaseId, binding, "evidence:credential-ack").state, "acknowledged");
});

test("route fencing, unknown recovery, and credential rotation prevent stale delivery", () => {
  const { manager, lifecycle } = setup();
  const lease = issue(manager);
  assert.throws(() => manager.resolve(lease.leaseId, { ...binding, routeRevision: "edge-route-2" }), (error: unknown) =>
    error instanceof DeviceCredentialDeliveryError && error.code === "binding_conflict");
  assert.equal(manager.markUnknown(lease.leaseId, binding, "evidence:link-loss").state, "unknown");
  const retried = manager.retryUnknown(lease.leaseId, { ...binding, routeRevision: "edge-route-2" }, "evidence:reconnected");
  assert.equal(retried.state, "pending");
  assert.equal(retried.routeRevision, "edge-route-2");

  lifecycle.rotateCredential(baseRecord.deviceId, {
    credentialId: "credential-2", revision: "credential-2", fingerprint: "fingerprint-2", issuedAt: "2026-11-30T12:02:00.000Z",
  });
  assert.throws(() => manager.resolve(lease.leaseId, { ...binding, routeRevision: "edge-route-2" }), (error: unknown) =>
    error instanceof DeviceCredentialDeliveryError && error.code === "credential_changed");
  assert.equal(manager.get(lease.leaseId).state, "revoked");
});

test("SQLite credential delivery journal reopens without secret material", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-credential-delivery-"));
  const databasePath = join(directory, "credential-delivery.sqlite");
  try {
    const store = new SqliteDeviceCredentialDeliveryStore({ databasePath });
    const first = setup(store);
    const lease = issue(first.manager);
    assert.equal(store.get(lease.leaseId)?.secretReference.ref, secretReference.ref);
    store.close();

    const reopenedStore = new SqliteDeviceCredentialDeliveryStore({ databasePath });
    const reopenedLifecycle = new DeviceLifecycleManager({ now: () => "2026-11-30T12:01:00.000Z" });
    reopenedLifecycle.enroll(baseRecord);
    const reopened = new DeviceCredentialDeliveryManager({
      lifecycle: reopenedLifecycle,
      secretBroker: first.broker,
      store: reopenedStore,
      now: () => "2026-11-30T12:01:00.000Z",
    });
    assert.equal(reopened.get(lease.leaseId).state, "pending");
    assert.equal(JSON.stringify(reopened.get(lease.leaseId)).includes("private-material"), false);
    reopenedStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("retirement, revoked credentials, owner transfer and secret expiry prevent stale delivery", () => {
  for (const change of ["retire", "revoke", "transfer"] as const) {
    const { manager, lifecycle, broker } = setup();
    assert.throws(() => issue(manager, { expiresAt: "2026-11-30T12:11:00.000Z" }), { code: "expired" });
    const lease = issue(manager);
    let resolved = 0;
    const read = broker.resolve.bind(broker);
    broker.resolve = input => { resolved++; return read(input); };
    if (change === "retire") lifecycle.retire(baseRecord.deviceId);
    if (change === "revoke") lifecycle.rotateCredential(baseRecord.deviceId, { ...baseRecord.credential, revokedAt: lease.issuedAt });
    if (change === "transfer") lifecycle.transferOwnership(baseRecord.deviceId, { ...baseRecord.ownership, ownerScope: "other-owner", revision: "2" });
    assert.throws(() => manager.resolve(lease.leaseId, binding), { code: "credential_changed" });
    assert.equal(manager.get(lease.leaseId).state, "revoked");
    assert.equal(resolved, 0);
  }
});

test("delivery validates the actual broker result before returning or acknowledging material", () => {
  const { manager, broker } = setup();
  const lease = issue(manager);
  const read = broker.resolve.bind(broker);
  broker.resolve = input => ({ ...read(input), revision: "unrelated-secret-revision" });
  assert.throws(() => manager.resolve(lease.leaseId, binding), { code: "secret_rejected" });
  assert.equal(manager.get(lease.leaseId).failureCode, "revision_mismatch");
});
