import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";

import {
  deviceResourceArtifactDigestV1,
  deviceResourceManifestSigningBytesV1,
  verifyDeviceResourceManifestSignatureV1,
} from "../dist/device-resource-security.js";

const baseManifest = {
  schemaVersion: "1.0" as const,
  resourceId: "adapter.modbus",
  revision: "2026-11-29.1",
  kind: "adapter" as const,
  version: "1.2.3",
  contractMajor: 1 as const,
  publisherId: "ling-community",
  digest: "sha256:" + "a".repeat(64),
  signature: { algorithm: "ed25519" as const, keyId: "publisher-key", value: "pending" },
  license: { spdxId: "Apache-2.0" },
  platforms: ["any"] as const,
  deviceKinds: ["hardware"] as const,
  requiredPermissions: ["network.local"],
  dependencies: [],
  createdAt: "2026-11-29T12:00:00.000Z",
};

test("resource manifest signatures verify the canonical unsigned manifest", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const unsigned = { ...baseManifest, signature: { ...baseManifest.signature, value: "pending" } };
  const signature = sign(null, deviceResourceManifestSigningBytesV1(unsigned), privateKey).toString("base64");
  const manifest = { ...unsigned, signature: { ...unsigned.signature, value: `ed25519:${signature}` } };
  assert.equal(verifyDeviceResourceManifestSignatureV1(manifest, (keyId) => keyId === "publisher-key" ? publicKey : undefined), true);
  assert.equal(verifyDeviceResourceManifestSignatureV1({ ...manifest, publisherId: "different-publisher" }, () => publicKey), false);
  assert.equal(verifyDeviceResourceManifestSignatureV1({ ...manifest, signature: { ...manifest.signature, keyId: "unknown" } }, () => undefined), false);
  assert.equal(verifyDeviceResourceManifestSignatureV1({ ...manifest, signature: { ...manifest.signature, value: "not-ed25519" } }, () => publicKey), false);
});

test("resource artifact digest uses the manifest sha256 format", () => {
  assert.equal(deviceResourceArtifactDigestV1(new TextEncoder().encode("ling-resource")), "sha256:8f9ab703c014641a9b4455cf0e44978b3ba6bd478d396930f7688dd220dfbe0b");
});
