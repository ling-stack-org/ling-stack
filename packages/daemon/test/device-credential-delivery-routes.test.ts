import assert from "node:assert/strict";
import test from "node:test";

import {
  DeviceCredentialDeliveryManager,
  DeviceLifecycleManager,
  InMemoryDeviceSecretBroker,
} from "@ling-stack/core";
import { createDaemonServer } from "../dist/index.js";

const record = {
  schemaVersion: "1.0" as const,
  deviceId: "credential-route-device",
  kind: "linux" as const,
  lifecycleState: "active" as const,
  lifecycleRevision: "1",
  ownership: { ownerScope: "user:route", revision: "owner-1", changedAt: "2026-11-30T12:00:00.000Z", changedBy: "user-route" },
  accessGrants: [],
  credential: { credentialId: "credential-route-1", revision: "credential-route-1", fingerprint: "fingerprint-route-1", issuedAt: "2026-11-30T12:00:00.000Z" },
  profile: { profileId: "profile-route-1", revision: "profile-route-1", adapterId: "linux.ssh", adapterVersion: "1.0" },
  health: { state: "healthy" as const, observedAt: "2026-11-30T12:00:00.000Z", quality: "good" as const, runtimeVersion: "1.0", adapterVersion: "1.0", compatibilityKey: "linux:1" },
  enrolledAt: "2026-11-30T12:00:00.000Z",
};

const secretReference = {
  ref: "broker:credential-route-device/ssh",
  targetDeviceId: record.deviceId,
  purpose: "ssh connection",
  revision: "secret-route-1",
  expiresAt: "2026-11-30T12:10:00.000Z",
} as const;

test("daemon credential delivery routes are owner-scoped and never return secret material", async t => {
  const lifecycle = new DeviceLifecycleManager({ now: () => "2026-11-30T12:01:00.000Z" });
  lifecycle.enroll(record);
  const broker = new InMemoryDeviceSecretBroker();
  broker.register(secretReference, "route-secret-material");
  const delivery = new DeviceCredentialDeliveryManager({ lifecycle, secretBroker: broker, now: () => "2026-11-30T12:01:00.000Z", createLeaseId: () => "route-lease-1" });
  const nativeBinding = {
    actionId: "action-route-1",
    recipientOwnerKind: "edge" as const,
    recipientOwnerId: "edge-route-1",
    routeRevision: "edge-route-1",
  };
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, {
    deviceLifecycleManager: lifecycle,
    deviceCredentialDeliveryManager: delivery,
    deviceCredentialDeliveryRuntime: {
      getAuthenticated(leaseId, credential) {
        return leaseId === "route-lease-1" && credential === "native-route-token" ? nativeBinding : undefined;
      },
      acceptsCredential(authorization) {
        return authorization === "Bearer native-route-token";
      },
    },
  });
  t.after(async () => { await daemon.stop(); });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const ownerScope = "user%3Aroute";
  const prefix = `${base}/device-support/lifecycle/${record.deviceId}/credential-delivery`;
  const input = {
    targetDeviceId: record.deviceId,
    credentialId: record.credential.credentialId,
    credentialRevision: record.credential.revision,
    credentialFingerprint: record.credential.fingerprint,
    recipientOwnerKind: "edge",
    recipientOwnerId: "edge-route-1",
    routeRevision: "edge-route-1",
    actionId: "action-route-1",
    secretReference,
    expiresAt: "2026-11-30T12:05:00.000Z",
  };
  const issue = await fetch(`${prefix}?ownerScope=${ownerScope}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
  });
  assert.equal(issue.status, 201);
  const issued = await issue.json() as { lease: { leaseId: string } };
  const list = await fetch(`${prefix}?ownerScope=${ownerScope}`);
  assert.equal(list.status, 200);
  const listed = await list.json() as { leases: Array<{ leaseId: string; targetDeviceId: string }> };
  assert.deepEqual(listed.leases.map(lease => lease.leaseId), [issued.lease.leaseId]);
  assert.equal(listed.leases[0]?.targetDeviceId, record.deviceId);
  assert.equal(JSON.stringify(listed).includes("route-secret-material"), false);
  const read = await fetch(`${prefix}/${issued.lease.leaseId}?ownerScope=${ownerScope}`);
  assert.equal(read.status, 200);
  const readBody = await read.text();
  assert.equal(readBody.includes("route-secret-material"), false);

  const resolved = await fetch(`${prefix}/${issued.lease.leaseId}/resolve`, {
    method: "POST",
    headers: { authorization: "Bearer native-route-token" },
  });
  assert.equal(resolved.status, 200);
  const resolvedBody = await resolved.json() as { lease: { state: string }; resolution: { value: string } };
  assert.equal(resolvedBody.lease.state, "delivered");
  assert.equal(resolvedBody.resolution.value, "route-secret-material");
  const acknowledge = await fetch(`${prefix}/${issued.lease.leaseId}/acknowledge?ownerScope=${ownerScope}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      actionId: input.actionId,
      recipientOwnerKind: "edge",
      recipientOwnerId: input.recipientOwnerId,
      routeRevision: input.routeRevision,
      evidenceRef: "evidence:route-ack",
    }),
  });
  assert.equal(acknowledge.status, 200);

  const foreign = await fetch(`${prefix}/${issued.lease.leaseId}?ownerScope=user%3Aother`);
  assert.equal(foreign.status, 403);
});
