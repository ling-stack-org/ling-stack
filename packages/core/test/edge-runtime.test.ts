import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { EdgeRuntimeError, EdgeRuntimeManager } from "../dist/edge-runtime.js";
import { EdgeRuntimeRemoteProjection } from "../dist/edge-runtime-projection.js";
import { SqliteEdgeRuntimeStore, SqliteEdgeRuntimeStoreError } from "../dist/storage/sqlite/edge-runtime-store.js";

const identity = {
  runtimeId: "edge-1", ownerScope: "workspace-1", kind: "linux_edge" as const,
  publicKeyFingerprint: "fingerprint-1", contractMajor: 1 as const, runtimeVersion: "0.1.0", runtimeEpoch: 1,
};

const binding = {
  bindingId: "binding-1", runtimeId: "edge-1", deviceId: "device-1", transport: "rs485" as const,
  channelRef: "usb://adapter-1/channel-0", protocolProfileId: "modbus-profile-1", connectionRevision: "connection-1", active: true,
};

function manager() {
  let tick = 0;
  const now = () => `2026-11-29T12:00:0${tick++}.000Z`;
  return new EdgeRuntimeManager({ now });
}

function grant(expiresAt = "2026-11-29T12:01:00.000Z") {
  return {
    grantId: "grant-1", runtimeId: "edge-1", ownerScope: "workspace-1",
    issuedAt: "2026-11-29T12:00:00.000Z", expiresAt, challengeNonce: "nonce-1", allowedTransports: ["rs485" as const],
  };
}

function proof() {
  return { runtimeId: "edge-1", publicKeyFingerprint: "fingerprint-1", challengeNonce: "nonce-1", verifiedAt: "2026-11-29T12:00:00.000Z" };
}

test("edge runtime enrollment and bridge binding preserve the local journal head", () => {
  const execution = manager();
  const enrolled = execution.enroll(identity, grant(), proof());
  assert.equal(enrolled.health.status, "enrolled");
  const bound = execution.bind("edge-1", {
    bindingId: "binding-1", runtimeId: "edge-1", deviceId: "device-1", transport: "rs485",
    channelRef: "usb://adapter-1/channel-0", protocolProfileId: "modbus-profile-1", connectionRevision: "connection-1", active: true,
  });
  assert.equal(bound.bindings[0]?.active, true);
  const healthy = execution.updateHealth("edge-1", {
    status: "online", observedAt: "2026-11-29T12:00:02.000Z", journalHead: 4, activeLeaseCount: 1,
  });
  assert.equal(healthy.health.journalHead, 4);
  assert.doesNotThrow(() => execution.assertDispatchable("edge-1"));
});

test("expired grants and revoked runtimes stop enrollment or dispatch", () => {
  const execution = manager();
  assert.throws(() => execution.enroll(identity, grant("2026-11-29T11:59:00.000Z"), proof()), (error: unknown) =>
    error instanceof EdgeRuntimeError && error.code === "permission_denied");
  execution.enroll(identity, grant(), proof());
  execution.revoke("edge-1");
  assert.throws(() => execution.assertDispatchable("edge-1"), (error: unknown) =>
    error instanceof EdgeRuntimeError && error.code === "permission_denied");
  assert.throws(() => execution.bind("edge-1", {
    bindingId: "binding-2", runtimeId: "edge-1", deviceId: "device-1", transport: "rs485",
    channelRef: "usb://adapter-1/channel-0", protocolProfileId: "modbus-profile-1", connectionRevision: "connection-1", active: true,
  }), (error: unknown) => error instanceof EdgeRuntimeError && error.code === "permission_denied");
});

test("dispatch fencing pins the active bridge revision and revocation expires the lease", () => {
  const execution = manager();
  execution.enroll(identity, grant(), proof());
  execution.bind("edge-1", {
    bindingId: "binding-1", runtimeId: "edge-1", deviceId: "device-1", transport: "rs485",
    channelRef: "usb://adapter-1/channel-0", protocolProfileId: "modbus-profile-1", connectionRevision: "connection-1", active: true,
  });
  const lease = execution.beginDispatch("edge-1", "binding-1", "connection-1");
  assert.equal(execution.get("edge-1")?.health.activeLeaseCount, 1);
  assert.throws(() => execution.beginDispatch("edge-1", "binding-1", "connection-old"), (error: unknown) =>
    error instanceof EdgeRuntimeError && error.code === "target_changed");
  execution.revoke("edge-1");
  assert.equal(execution.get("edge-1")?.health.activeLeaseCount, 0);
  assert.throws(() => execution.endDispatch(lease.leaseId), (error: unknown) =>
    error instanceof EdgeRuntimeError && error.code === "target_changed");
});

test("restart recovery clears persisted active leases without replaying an action", () => {
  const execution = manager();
  execution.enroll(identity, grant(), proof());
  execution.bind("edge-1", {
    bindingId: "binding-1", runtimeId: "edge-1", deviceId: "device-1", transport: "rs485",
    channelRef: "usb://adapter-1/channel-0", protocolProfileId: "modbus-profile-1", connectionRevision: "connection-1", active: true,
  });
  execution.beginDispatch("edge-1", "binding-1", "connection-1");
  const recovered = execution.recoverAfterRestart();
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0]?.health.status, "degraded");
  assert.equal(recovered[0]?.health.activeLeaseCount, 0);
  assert.equal(recovered[0]?.health.lastErrorCode, "service_unavailable");
});

test("remote projection exposes owner-scoped health and bridge metadata without channel endpoints", () => {
  const execution = manager();
  execution.enroll(identity, grant(), proof());
  execution.bind("edge-1", {
    bindingId: "binding-1", runtimeId: "edge-1", deviceId: "device-1", transport: "rs485",
    channelRef: "usb://secret-endpoint", protocolProfileId: "modbus-profile-1", connectionRevision: "connection-1", active: true,
  });
  const projection = new EdgeRuntimeRemoteProjection(execution).get("workspace-1", "edge-1");
  assert.equal(projection.bindings[0]?.protocolProfileId, "modbus-profile-1");
  assert.equal("channelRef" in (projection.bindings[0] ?? {}), false);
  assert.throws(() => new EdgeRuntimeRemoteProjection(execution).get("other-workspace", "edge-1"), (error: unknown) =>
    error instanceof Error && error.name === "EdgeRuntimeRemoteProjectionError");
});

test("renewal retains the active lease and health, and cannot replace the runtime or elevate its transport grant", () => {
  const execution = manager();
  const { enrolledAt } = execution.enroll(identity, grant(), proof());
  execution.bind(identity.runtimeId, binding);
  const lease = execution.beginDispatch(identity.runtimeId, binding.bindingId, binding.connectionRevision);
  const { health } = execution.updateHealth(identity.runtimeId, {
    status: "degraded", observedAt: "2026-11-29T12:00:02.000Z", journalHead: 4, activeLeaseCount: 1,
    lastErrorCode: "connection_failed",
  });
  const renewed = execution.enroll({ ...identity, runtimeVersion: "0.2.0" }, grant(), proof());
  assert.deepEqual(renewed.health, health);
  assert.equal(renewed.enrolledAt, enrolledAt);
  assert.equal(renewed.identity.runtimeVersion, "0.2.0");
  assert.deepEqual(renewed.bindings, [binding]);
  for (const input of [{ ownerScope: "other" }, { publicKeyFingerprint: "other" }, { kind: "home_controller" as const }, { runtimeEpoch: 2 }]) {
    const replacement = { ...identity, ...input };
    assert.throws(() => execution.enroll(replacement, { ...grant(), ownerScope: replacement.ownerScope },
      { ...proof(), publicKeyFingerprint: replacement.publicKeyFingerprint }), { code: "target_changed" });
  }
  assert.throws(() => execution.enroll(identity, { ...grant(), allowedTransports: ["rs485", "ble"] }, proof()), { code: "permission_denied" });
  assert.throws(() => execution.updateHealth(identity.runtimeId, { ...health, activeLeaseCount: 0 }), { code: "target_changed" });
  assert.throws(() => execution.endDispatch(lease.leaseId, "other"), { code: "target_changed" });
  assert.deepEqual(execution.get(identity.runtimeId), renewed);
  assert.equal(execution.endDispatch(lease.leaseId, identity.runtimeId).health.activeLeaseCount, 0);
});

test("an Edge binding can be disabled without redirecting it or releasing another bridge lease", () => {
  const execution = manager();
  execution.enroll(identity, { ...grant(), allowedTransports: ["rs485", "usb"] }, proof());
  execution.bind(identity.runtimeId, binding);
  execution.bind(identity.runtimeId, { ...binding, bindingId: "other", deviceId: "other-device" });
  const current = execution.beginDispatch(identity.runtimeId, binding.bindingId, binding.connectionRevision);
  const other = execution.beginDispatch(identity.runtimeId, "other", binding.connectionRevision);
  for (const changed of [{ channelRef: "other" }, { protocolProfileId: "other" }, { transport: "usb" as const },
    { deviceId: "other" }, { connectionRevision: "other" }]) {
    assert.throws(() => execution.bind(identity.runtimeId, { ...binding, ...changed }), { code: "target_changed" });
  }
  assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, 2);
  assert.equal(execution.bind(identity.runtimeId, { ...binding, active: false }).health.activeLeaseCount, 1);
  execution.bind(identity.runtimeId, binding);
  assert.throws(() => execution.endDispatch(current.leaseId), { code: "target_changed" });
  assert.equal(execution.endDispatch(other.leaseId).health.activeLeaseCount, 0);
});

test("a transport grant survives SQLite reopen and only permits narrowing after active bindings are disabled", t => {
  const root = mkdtempSync(join(tmpdir(), "edge-grant-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const databasePath = join(root, "edge.sqlite");
  const now = () => proof().verifiedAt;
  const first = new SqliteEdgeRuntimeStore({ databasePath });
  const runtime = new EdgeRuntimeManager({ store: first, now });
  runtime.enroll(identity, { ...grant(), allowedTransports: ["rs485", "usb"] }, proof());
  runtime.bind(identity.runtimeId, binding);
  first.close();
  const store = new SqliteEdgeRuntimeStore({ databasePath });
  try {
    const reopened = new EdgeRuntimeManager({ store, now });
    assert.deepEqual(reopened.get(identity.runtimeId)?.allowedTransports, ["rs485", "usb"]);
    assert.throws(() => reopened.bind(identity.runtimeId, { ...binding, bindingId: "ble", transport: "ble" }), { code: "permission_denied" });
    const narrow = { ...grant(), allowedTransports: ["usb" as const] };
    assert.throws(() => reopened.enroll(identity, narrow, proof()), { code: "permission_denied" });
    reopened.bind(identity.runtimeId, { ...binding, active: false });
    reopened.enroll(identity, narrow, proof());
    assert.throws(() => reopened.bind(identity.runtimeId, binding), { code: "permission_denied" });
    reopened.bind(identity.runtimeId, { ...binding, bindingId: "usb", transport: "usb" });
    assert.doesNotThrow(() => reopened.assertDispatchable(identity.runtimeId, "usb", binding.connectionRevision));
  } finally { store.close(); }
});

test("SQLite capture reads revalidate frame digests and indexed identity metadata", t => {
  const root = mkdtempSync(join(tmpdir(), "edge-capture-integrity-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = new SqliteEdgeRuntimeStore({ databasePath: join(root, "edge.sqlite") });
  t.after(() => store.close());
  const capture = {
    schemaVersion: "1.0" as const, captureId: "capture-integrity", operationId: "op-integrity",
    runtimeId: identity.runtimeId, runtimeEpoch: 1, leaseId: "lease-integrity", bindingId: binding.bindingId,
    deviceId: binding.deviceId, connectionRevision: binding.connectionRevision, protocol: "modbus-tcp",
    source: "edge" as const, createdAt: "2026-11-29T12:00:02.000Z",
    frames: [{ sequence: 0, direction: "tx" as const, capturedAt: "2026-11-29T12:00:02.000Z", bytesBase64: "AQID", digest: "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81" }],
  };
  store.saveCapture(capture);
  assert.deepEqual(store.getCapture(capture.captureId), capture);
  store.database.prepare("UPDATE edge_runtime_captures SET capture_json=? WHERE capture_id=?").run(JSON.stringify({ ...capture, frames: [{ ...capture.frames[0], digest: "a".repeat(64) }] }), capture.captureId);
  assert.throws(() => store.getCapture(capture.captureId), (error: unknown) => error instanceof SqliteEdgeRuntimeStoreError && error.code === "invalid_storage");
});

test("legacy enrollment remains inspectable but needs renewed permission to dispatch or add bridges", () => {
  const execution = manager();
  const { allowedTransports, ...legacy } = execution.enroll(identity, grant(), proof());
  assert.deepEqual(allowedTransports, ["rs485"]);
  execution.store.write({ ...legacy, bindings: [binding] });
  assert.deepEqual(execution.get(identity.runtimeId)?.bindings, [binding]);
  assert.throws(() => execution.beginDispatch(identity.runtimeId, binding.bindingId, binding.connectionRevision), { code: "permission_denied" });
  assert.throws(() => execution.bind(identity.runtimeId, { ...binding, bindingId: "other" }), { code: "permission_denied" });
  execution.enroll(identity, grant(), proof());
  const lease = execution.beginDispatch(identity.runtimeId, binding.bindingId, binding.connectionRevision);
  assert.equal(execution.endDispatch(lease.leaseId).health.activeLeaseCount, 0);
  execution.revoke(identity.runtimeId);
  assert.throws(() => execution.enroll(identity, grant(), proof()), { code: "target_changed" });
});

test("enrollment proof must fall within the grant window and returned records cannot mutate in-memory authority", () => {
  const execution = manager();
  for (const verifiedAt of ["2026-11-29T11:59:59.000Z", "2026-11-29T12:00:59.000Z"]) {
    assert.throws(() => execution.enroll(identity, grant(), { ...proof(), verifiedAt }), { code: "permission_denied" });
  }
  const input = { ...identity };
  const record = execution.enroll(input, grant(), proof());
  input.ownerScope = "other";
  Object.assign(record.allowedTransports!, { 0: "usb" });
  const bound = execution.bind(identity.runtimeId, { ...binding });
  Object.assign(bound.bindings[0]!, { channelRef: "other" });
  assert.deepEqual(execution.get(identity.runtimeId)?.identity, identity);
  assert.deepEqual(execution.get(identity.runtimeId)?.allowedTransports, ["rs485"]);
  assert.deepEqual(execution.get(identity.runtimeId)?.bindings, [binding]);
});
