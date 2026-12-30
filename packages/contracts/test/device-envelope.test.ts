import assert from "node:assert/strict";
import test from "node:test";

import { DEVICE_CONTRACT_MAJOR_V1 } from "../dist/device.js";
import {
  createDeviceContractEnvelopeV1,
  isDeviceContractEnvelopeV1,
  projectAdapterManifestV1,
} from "../dist/device-envelope.js";

const manifest = {
  adapterId: "linux-ssh",
  adapterVersion: "1.0.0",
  contractMajor: DEVICE_CONTRACT_MAJOR_V1,
  supportedDeviceKinds: ["linux"],
  supportedTransports: ["ssh"],
  transportDeployments: [{ transport: "ssh", mode: "none", pairing: "credential_reference", removal: "revoke_credentials" }],
  requiredRuntime: "pc",
  authenticationMethods: ["ssh_key"],
  capabilities: [{
    id: "linux.inspect.network", schemaVersion: "1.0", semanticVerb: "inspect.network",
    inputSchema: { type: "object" }, outputSchema: { type: "object" }, sideEffect: "read_only", approvalClass: "allow",
    requiredPermissions: ["ssh"], prerequisites: [], timeoutMs: 1000, responseBytesLimit: 4096, idempotency: "request",
    supportedDeviceKinds: ["linux"], supportedTransports: ["ssh"],
  }],
  removalBehavior: "revoke_and_disconnect",
} as const;
const options = {
  requestId: "123e4567-e89b-12d3-a456-426614174000",
  createdAt: "2026-12-29T03:00:00.000Z",
  redaction: "scoped" as const,
};

test("D1 envelope projects a manifest and validates its header and payload", () => {
  const envelope = projectAdapterManifestV1(manifest, options);
  assert.equal(envelope.contract, "ling.device");
  assert.equal(envelope.recordType, "adapter_manifest");
  assert.equal(envelope.payload.adapterId, manifest.adapterId);
  assert.equal(isDeviceContractEnvelopeV1(envelope), true);
});

test("D1 envelope rejects unknown header fields, wrong major, and malformed request ids", () => {
  const envelope = createDeviceContractEnvelopeV1("adapter_manifest", manifest, options);
  assert.equal(isDeviceContractEnvelopeV1({ ...envelope, unexpected: true }), false);
  assert.equal(isDeviceContractEnvelopeV1({ ...envelope, contractMajor: 2 }), false);
  assert.equal(isDeviceContractEnvelopeV1({ ...envelope, requestId: "request-1" }), false);
  assert.equal(isDeviceContractEnvelopeV1({ ...envelope, createdAt: "2026-12-29T03:00:00+08:00" }), false);
});

test("D1 projection keeps credentials outside the envelope payload", () => {
  const envelope = projectAdapterManifestV1(manifest, options);
  assert.equal(JSON.stringify(envelope).includes("password"), false);
  assert.equal(JSON.stringify(envelope).includes("privateKey"), false);
});
