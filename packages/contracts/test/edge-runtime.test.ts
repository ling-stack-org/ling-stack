import assert from "node:assert/strict";
import test from "node:test";

import { isEdgeRuntimeCryptographicKeyProofV1, isEdgeRuntimeKeyProofV1, isEdgeRuntimeRecordV1 } from "../dist/index.js";

test("edge runtime record binds identity, health, and bridge channel", () => {
  const record = {
    schemaVersion: "1.0",
    identity: {
      runtimeId: "edge-1", ownerScope: "workspace-1", kind: "linux_edge",
      publicKeyFingerprint: "fingerprint-1", contractMajor: 1, runtimeVersion: "0.1.0", runtimeEpoch: 1,
    },
    health: { status: "online", observedAt: "2026-11-29T12:00:00.000Z", journalHead: 4, activeLeaseCount: 1 },
    bindings: [{
      bindingId: "binding-1", runtimeId: "edge-1", deviceId: "device-1", transport: "rs485",
      channelRef: "usb://adapter-1/channel-0", protocolProfileId: "modbus-profile-1", connectionRevision: "connection-1", active: true,
    }],
  };
  assert.equal(isEdgeRuntimeRecordV1(record), true);
  assert.equal(isEdgeRuntimeRecordV1({ ...record, allowedTransports: ["rs485"] }), true);
  for (const allowedTransports of [[], ["rs485", "rs485"], ["unregistered"], ["ble"], "rs485"]) {
    assert.equal(isEdgeRuntimeRecordV1({ ...record, allowedTransports }), false);
  }
  const binding = record.bindings[0]!;
  assert.equal(isEdgeRuntimeRecordV1({ ...record, allowedTransports: ["ble"], bindings: [{ ...binding, active: false }] }), true);
  assert.equal(isEdgeRuntimeRecordV1({ ...record, bindings: [binding, binding] }), false);
  assert.equal(isEdgeRuntimeRecordV1({ ...record, bindings: [{ ...binding, runtimeId: "other-edge" }] }), false);
  assert.equal(isEdgeRuntimeRecordV1({
    schemaVersion: "1.0",
    identity: {
      runtimeId: "edge-1", ownerScope: "workspace-1", kind: "linux_edge",
      publicKeyFingerprint: "fingerprint-1", contractMajor: 1, runtimeVersion: "0.1.0", runtimeEpoch: 1,
    },
    health: { status: "online", observedAt: "2026-11-29T12:00:00.000Z", journalHead: 4, activeLeaseCount: 1 },
    bindings: [], extra: true,
  }), false);

  const proof = {
    runtimeId: "edge-1",
    publicKeyFingerprint: "fingerprint-1",
    challengeNonce: "nonce-1",
    verifiedAt: "2026-11-29T12:00:00.000Z",
  };
  assert.equal(isEdgeRuntimeKeyProofV1(proof), true);
  assert.equal(isEdgeRuntimeCryptographicKeyProofV1(proof), false);
  assert.equal(isEdgeRuntimeKeyProofV1({ ...proof, publicKeyJwk: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) } }), false);
  const cryptographicProof = {
    ...proof,
    publicKeyJwk: { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "B".repeat(43) },
    signature: "A".repeat(86),
  };
  assert.equal(isEdgeRuntimeKeyProofV1(cryptographicProof), true);
  assert.equal(isEdgeRuntimeCryptographicKeyProofV1(cryptographicProof), true);
});
