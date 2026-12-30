import assert from "node:assert/strict";
import test from "node:test";

import { RemoteDeviceCredentialDeliveryClient } from "../dist/index.js";

const lease = {
  schemaVersion: "1.0" as const,
  leaseId: "lease-native-1",
  ownerScope: "user:device",
  targetDeviceId: "device-native-1",
  credentialId: "credential-1",
  credentialRevision: "credential-revision-1",
  credentialFingerprint: "fingerprint-1",
  recipientOwnerKind: "edge" as const,
  recipientOwnerId: "edge-native-1",
  routeRevision: "route-1",
  actionId: "action-1",
  secretReference: {
    ref: "broker:device-native-1/ssh",
    targetDeviceId: "device-native-1",
    purpose: "ssh connection",
    revision: "secret-1",
    expiresAt: "2027-01-01T00:05:00.000Z",
  },
  state: "delivered" as const,
  issuedAt: "2027-01-01T00:00:00.000Z",
  expiresAt: "2027-01-01T00:05:00.000Z",
  updatedAt: "2027-01-01T00:00:01.000Z",
  journalRevision: 2,
  evidenceRefs: [],
};

test("native credential delivery client resolves one bound lease with a bearer", async () => {
  let request: Request | undefined;
  const client = new RemoteDeviceCredentialDeliveryClient({
    origin: "https://ling-pc.example.test",
    bearerCredential: "native-token",
    fetchImpl: async (input, init) => {
      request = new Request(input, init);
      return new Response(JSON.stringify({
        lease,
        resolution: {
          secretRef: lease.secretReference.ref,
          targetDeviceId: lease.targetDeviceId,
          revision: lease.secretReference.revision,
          value: "secret-material",
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  const result = await client.resolve({
    deviceId: lease.targetDeviceId,
    leaseId: lease.leaseId,
    binding: {
      actionId: lease.actionId,
      recipientOwnerKind: lease.recipientOwnerKind,
      recipientOwnerId: lease.recipientOwnerId,
      routeRevision: lease.routeRevision,
    },
  });
  assert.equal(result.resolution.value, "secret-material");
  assert.equal(request?.url, "https://ling-pc.example.test/device-support/lifecycle/device-native-1/credential-delivery/lease-native-1/resolve");
  assert.equal(request?.headers.get("authorization"), "Bearer native-token");
  assert.deepEqual(await request?.json(), {
    actionId: lease.actionId,
    recipientOwnerKind: lease.recipientOwnerKind,
    recipientOwnerId: lease.recipientOwnerId,
    routeRevision: lease.routeRevision,
  });
});

test("native credential delivery client rejects a malformed response", async () => {
  const client = new RemoteDeviceCredentialDeliveryClient({
    origin: "http://127.0.0.1:43123",
    bearerCredential: "native-token",
    fetchImpl: async () => new Response(JSON.stringify({ lease, resolution: { value: "secret-material" } }), { status: 200 }),
  });
  await assert.rejects(() => client.resolve({
    deviceId: lease.targetDeviceId,
    leaseId: lease.leaseId,
    binding: {
      actionId: lease.actionId,
      recipientOwnerKind: lease.recipientOwnerKind,
      recipientOwnerId: lease.recipientOwnerId,
      routeRevision: lease.routeRevision,
    },
  }), /response is invalid/u);
});

test("native credential delivery client rejects a resolution for another target or revision", async () => {
  const client = new RemoteDeviceCredentialDeliveryClient({
    origin: "http://127.0.0.1:43123",
    bearerCredential: "native-token",
    fetchImpl: async () => new Response(JSON.stringify({
      lease,
      resolution: {
        secretRef: lease.secretReference.ref,
        targetDeviceId: "another-device",
        revision: lease.secretReference.revision,
        value: "secret-material",
      },
    }), { status: 200 }),
  });
  await assert.rejects(() => client.resolve({
    deviceId: lease.targetDeviceId,
    leaseId: lease.leaseId,
    binding: {
      actionId: lease.actionId,
      recipientOwnerKind: lease.recipientOwnerKind,
      recipientOwnerId: lease.recipientOwnerId,
      routeRevision: lease.routeRevision,
    },
  }), /response is invalid/u);
});

test("native credential delivery client rejects a lease whose returned identity drifts from the request", async () => {
  const binding = {
    actionId: lease.actionId,
    recipientOwnerKind: lease.recipientOwnerKind,
    recipientOwnerId: lease.recipientOwnerId,
    routeRevision: lease.routeRevision,
  } as const;
  const fields = ["leaseId", "actionId", "recipientOwnerKind", "recipientOwnerId", "routeRevision"] as const;
  for (const field of fields) {
    const client = new RemoteDeviceCredentialDeliveryClient({
      origin: "http://127.0.0.1:43123",
      bearerCredential: "native-token",
      fetchImpl: async () => new Response(JSON.stringify({
        lease: { ...lease, [field]: field === "recipientOwnerKind" ? "mobile" : `different-${field}` },
        resolution: {
          secretRef: lease.secretReference.ref,
          targetDeviceId: lease.targetDeviceId,
          revision: lease.secretReference.revision,
          value: "secret-material",
        },
      }), { status: 200 }),
    });
    await assert.rejects(() => client.resolve({ deviceId: lease.targetDeviceId, leaseId: lease.leaseId, binding }), /response is invalid/u, field);
  }
});
