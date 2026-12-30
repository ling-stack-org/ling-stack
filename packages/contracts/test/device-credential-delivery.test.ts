import assert from "node:assert/strict";
import test from "node:test";

import { isDeviceCredentialDeliveryLeaseV1 } from "../dist/device-credential-delivery.js";

const lease = {
  schemaVersion: "1.0" as const,
  leaseId: "lease-contract-1",
  ownerScope: "user:contract",
  targetDeviceId: "device-contract-1",
  credentialId: "credential-1",
  credentialRevision: "credential-1",
  credentialFingerprint: "fingerprint-1",
  recipientOwnerKind: "edge" as const,
  recipientOwnerId: "edge-1",
  routeRevision: "route-1",
  actionId: "action-1",
  secretReference: {
    ref: "broker:device-contract-1/ssh",
    targetDeviceId: "device-contract-1",
    purpose: "ssh",
    revision: "secret-1",
    expiresAt: "2026-11-30T12:10:00.000Z",
  },
  state: "pending" as const,
  issuedAt: "2026-11-30T12:00:00.000Z",
  expiresAt: "2026-11-30T12:05:00.000Z",
  updatedAt: "2026-11-30T12:00:00.000Z",
  journalRevision: 1,
  evidenceRefs: [],
};

test("credential delivery lease validates metadata and rejects secret material", () => {
  assert.equal(isDeviceCredentialDeliveryLeaseV1(lease), true);
  assert.equal(isDeviceCredentialDeliveryLeaseV1({ ...lease, value: "secret" }), false);
  assert.equal(isDeviceCredentialDeliveryLeaseV1({ ...lease, secretReference: { ...lease.secretReference, targetDeviceId: "other" } }), false);
});
