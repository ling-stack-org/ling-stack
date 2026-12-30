import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createSqliteRunStore, EdgeRuntimeManager, registerResolvedWorkspace } from "@ling-stack/core";
import { createDaemonServer } from "../dist/index.js";
import { createSqliteWorkspaceFixture } from "./test-support/sqlite-workspace-fixture.ts";

const identity = {
  runtimeId: "edge-route-1", ownerScope: "workspace-1", kind: "linux_edge" as const,
  publicKeyFingerprint: "fingerprint-1", contractMajor: 1 as const, runtimeVersion: "0.1.0", runtimeEpoch: 1,
};
const grant = {
  grantId: "grant-1", runtimeId: identity.runtimeId, ownerScope: identity.ownerScope,
  issuedAt: "2026-11-29T12:00:00.000Z", expiresAt: "2099-11-29T12:01:00.000Z", challengeNonce: "nonce-1", allowedTransports: ["rs485" as const],
};
const proof = { runtimeId: identity.runtimeId, publicKeyFingerprint: identity.publicKeyFingerprint, challengeNonce: "nonce-1", verifiedAt: grant.issuedAt };
const binding = {
  bindingId: "binding-1", runtimeId: identity.runtimeId, deviceId: "device-1", transport: "rs485" as const,
  channelRef: "usb://secret-endpoint", protocolProfileId: "modbus-profile-1", connectionRevision: "connection-1", active: true,
};

test("daemon exposes owner-scoped edge health and fences dispatch after revoke", async t => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "ling-edge-route-"));
  const cwd = await createSqliteWorkspaceFixture(join(root, "workspace"));
  await mkdir(cwd, { recursive: true });
  registerResolvedWorkspace(cwd);
  const store = createSqliteRunStore(cwd);
  const manager = new EdgeRuntimeManager({ now: () => "2026-11-29T12:00:02.000Z" });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: cwd }, { storeFactory: () => store, edgeRuntimeManager: manager });
  t.after(async () => { await daemon.stop(); store.close(); await rm(root, { recursive: true, force: true }); });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const enrolled = await fetch(`${base}/device-support/edge-runtimes/enroll`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ identity, grant, proof }),
  });
  assert.equal(enrolled.status, 201);
  const bound = await fetch(`${base}/device-support/edge-runtimes/${identity.runtimeId}/bindings?ownerScope=workspace-1`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(binding),
  });
  assert.equal(bound.status, 200);
  const listed = await fetch(`${base}/device-support/edge-runtimes?ownerScope=workspace-1`);
  assert.equal(listed.status, 200);
  const projection = await listed.json() as { runtimes: Array<{ bindings: Array<Record<string, unknown>> }> };
  assert.equal(projection.runtimes[0]?.bindings[0]?.channelRef, undefined);
  const capture = {
    schemaVersion: "1.0", captureId: "capture-route-1", operationId: "operation-route-1",
    runtimeId: identity.runtimeId, runtimeEpoch: 1, leaseId: "lease-route-1", bindingId: binding.bindingId,
    deviceId: binding.deviceId, connectionRevision: binding.connectionRevision, protocol: "modbus-tcp", source: "edge",
    createdAt: "2026-11-29T12:00:02.000Z", frames: [{ sequence: 0, direction: "tx", capturedAt: "2026-11-29T12:00:02.000Z", bytesBase64: "AQID", digest: "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81" }],
  };
  const captureResponse = await fetch(`${base}/device-support/edge-runtimes/${identity.runtimeId}/captures?ownerScope=workspace-1`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(capture),
  });
  assert.equal(captureResponse.status, 201);
  const captures = await fetch(`${base}/device-support/edge-runtimes/${identity.runtimeId}/captures?ownerScope=workspace-1`);
  assert.equal(captures.status, 200);
  assert.equal(((await captures.json()) as { captures: unknown[] }).captures.length, 1);
  const leaseResponse = await fetch(`${base}/device-support/edge-runtimes/${identity.runtimeId}/dispatch?ownerScope=workspace-1`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bindingId: binding.bindingId, connectionRevision: binding.connectionRevision }),
  });
  assert.equal(leaseResponse.status, 200);
  const lease = await leaseResponse.json() as { lease: { leaseId: string } };
  const otherId = "other-edge";
  manager.enroll({ ...identity, runtimeId: otherId }, { ...grant, runtimeId: otherId }, { ...proof, runtimeId: otherId });
  const mismatched = await fetch(`${base}/device-support/edge-runtimes/${otherId}/dispatch/${lease.lease.leaseId}/complete?ownerScope=workspace-1`, { method: "POST" });
  assert.equal(mismatched.status, 409);
  assert.equal(manager.get(identity.runtimeId)?.health.activeLeaseCount, 1);
  const revoked = await fetch(`${base}/device-support/edge-runtimes/${identity.runtimeId}/revoke?ownerScope=workspace-1`, { method: "POST" });
  assert.equal(revoked.status, 200);
  const blocked = await fetch(`${base}/device-support/edge-runtimes/${identity.runtimeId}/dispatch?ownerScope=workspace-1`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bindingId: binding.bindingId, connectionRevision: binding.connectionRevision }),
  });
  assert.equal(blocked.status, 403);
  const stale = await fetch(`${base}/device-support/edge-runtimes/${identity.runtimeId}/dispatch/${lease.lease.leaseId}/complete?ownerScope=workspace-1`, { method: "POST" });
  assert.equal(stale.status, 409);
});
