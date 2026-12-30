import assert from "node:assert/strict";
import test from "node:test";

import { resolveMobileDeviceCredentialDelivery } from "../src/remote/mobile-credential-delivery.ts";

const lease = {
  schemaVersion: "1.0" as const,
  leaseId: "lease-mobile-1",
  ownerScope: "user:mobile",
  targetDeviceId: "target-mobile-1",
  credentialId: "credential-1",
  credentialRevision: "credential-revision-1",
  credentialFingerprint: "fingerprint-1",
  recipientOwnerKind: "mobile" as const,
  recipientOwnerId: "mobile-runtime-1",
  routeRevision: "route-1",
  actionId: "action-1",
  secretReference: {
    ref: "broker:target-mobile-1/mqtt",
    targetDeviceId: "target-mobile-1",
    purpose: "mqtt connection",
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

const binding = {
  version: 1 as const,
  status: "active" as const,
  gatewayId: "gateway-1",
  gatewayOrigin: "https://ling-pc.example.test",
  gatewayIdentityPublicKeyJwk: { kty: "EC" as const, crv: "P-256" as const, x: "x", y: "y" },
  gatewayIdentityFingerprint: "gateway-fingerprint",
  deviceId: "mobile-peer-1",
  deviceKeyId: "device-key-1",
  deviceEpoch: 1,
  pairedAt: "2027-01-01T00:00:00.000Z",
};

test("Mobile credential composition resolves through the active Gateway binding", async () => {
  let request: Request | undefined;
  const result = await resolveMobileDeviceCredentialDelivery({
    binding,
    bearerCredential: "per-lease-bearer",
    targetDeviceId: lease.targetDeviceId,
    leaseId: lease.leaseId,
    deliveryBinding: {
      actionId: lease.actionId,
      recipientOwnerKind: lease.recipientOwnerKind,
      recipientOwnerId: lease.recipientOwnerId,
      routeRevision: lease.routeRevision,
    },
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
  assert.equal(result.resolution.value, "secret-material");
  assert.equal(request?.url, "https://ling-pc.example.test/device-support/lifecycle/target-mobile-1/credential-delivery/lease-mobile-1/resolve");
  assert.equal(request?.headers.get("authorization"), "Bearer per-lease-bearer");
});

test("Mobile credential composition rejects a revoked binding before network access", async () => {
  let calls = 0;
  await assert.rejects(() => resolveMobileDeviceCredentialDelivery({
    binding: { ...binding, status: "revoked" },
    bearerCredential: "per-lease-bearer",
    targetDeviceId: lease.targetDeviceId,
    leaseId: lease.leaseId,
    deliveryBinding: {
      actionId: lease.actionId,
      recipientOwnerKind: lease.recipientOwnerKind,
      recipientOwnerId: lease.recipientOwnerId,
      routeRevision: lease.routeRevision,
    },
    fetchImpl: async () => {
      calls += 1;
      return new Response(null, { status: 500 });
    },
  }), /mobile_credential_delivery_unavailable/u);
  assert.equal(calls, 0);
});
