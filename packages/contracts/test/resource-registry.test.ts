import assert from "node:assert/strict";
import test from "node:test";

import {
  checkDeviceResourceCompatibilityV1,
  isDeviceResourceManifestV1,
  isDeviceResourcePublisherKeyV1,
  isDeviceResourceRecordV1,
} from "../dist/resource-registry.js";
import {
  isDeviceResourceDeliveryBindingV1,
  isDeviceResourceDeliveryRecordV1,
} from "../dist/device-resource-delivery.js";

const manifest = {
  schemaVersion: "1.0" as const,
  resourceId: "adapter.linux.ssh",
  revision: "rev-2",
  kind: "adapter" as const,
  version: "1.2.0",
  contractMajor: 1 as const,
  publisherId: "ling-community",
  digest: "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  signature: { algorithm: "ed25519" as const, keyId: "key-1", value: "signed-manifest" },
  license: { spdxId: "Apache-2.0" },
  platforms: ["edge" as const, "linux" as const],
  deviceKinds: ["linux" as const],
  requiredPermissions: ["device:network:read"],
  dependencies: [],
  entrypoint: "dist/adapter.js",
  createdAt: "2026-11-29T12:00:00.000Z",
} as const;

test("resource manifests validate compatibility, digest, and strict fields", () => {
  assert.equal(isDeviceResourceManifestV1(manifest), true);
  assert.equal(isDeviceResourceManifestV1({ ...manifest, digest: "sha256:bad" }), false);
  assert.equal(isDeviceResourceManifestV1({ ...manifest, unexpected: true }), false);
  assert.deepEqual(checkDeviceResourceCompatibilityV1(manifest, {
    platform: "edge", contractMajor: 1, deviceKind: "linux", permissionScopes: ["device:network:read"],
  }), { compatible: true, reasons: [] });
  assert.deepEqual(checkDeviceResourceCompatibilityV1(manifest, {
    platform: "mobile", contractMajor: 2, deviceKind: "vehicle", permissionScopes: [],
  }), { compatible: false, reasons: ["contract_major_mismatch", "platform_unsupported", "device_kind_unsupported", "permission_missing"] });
});

test("resource compatibility enforces firmware and license policy when supplied", () => {
  const firmwareManifest = { ...manifest, firmwareRanges: ["^2.1.0"] as const };
  assert.deepEqual(checkDeviceResourceCompatibilityV1(firmwareManifest, {
    platform: "edge", contractMajor: 1, deviceKind: "linux", firmwareVersion: "2.0.9",
    permissionScopes: ["device:network:read"], allowedLicenseSpdxIds: ["Apache-2.0"],
  }).reasons, ["firmware_unsupported"]);
  assert.deepEqual(checkDeviceResourceCompatibilityV1(firmwareManifest, {
    platform: "edge", contractMajor: 1, deviceKind: "linux", firmwareVersion: "2.1.4",
    permissionScopes: ["device:network:read"], allowedLicenseSpdxIds: ["MIT"],
  }).reasons, ["license_unsupported"]);
  assert.deepEqual(checkDeviceResourceCompatibilityV1(firmwareManifest, {
    platform: "edge", contractMajor: 1, deviceKind: "linux", permissionScopes: ["device:network:read"], allowedLicenseSpdxIds: ["Apache-2.0"],
  }).reasons, ["firmware_version_missing"]);
});

test("publisher key metadata accepts public SPKI records and rejects private-key shaped data", () => {
  const record = {
    schemaVersion: "1.0" as const,
    publisherId: "ling-community",
    keyId: "key-1",
    algorithm: "ed25519" as const,
    publicKey: "spki:" + "A".repeat(88),
    state: "active" as const,
    createdAt: "2026-11-29T12:00:00.000Z",
    updatedAt: "2026-11-29T12:00:00.000Z",
  };
  assert.equal(isDeviceResourcePublisherKeyV1(record), true);
  assert.equal(isDeviceResourcePublisherKeyV1({ ...record, privateKey: "secret" }), false);
  assert.equal(isDeviceResourcePublisherKeyV1({ ...record, state: "revoked", revokedAt: "not-a-date" }), false);
});

test("resource records require a valid manifest and health view", () => {
  const record = {
    schemaVersion: "1.0" as const,
    manifest,
    state: "active" as const,
    installedAt: "2026-11-29T12:00:00.000Z",
    updatedAt: "2026-11-29T12:00:01.000Z",
    health: { status: "healthy" as const, checkedAt: "2026-11-29T12:00:01.000Z" },
  };
  assert.equal(isDeviceResourceRecordV1(record), true);
  assert.equal(isDeviceResourceRecordV1({ ...record, health: { status: "healthy", checkedAt: "not-a-date" } }), false);
});

test("resource delivery records bind runtime, platform, channel, and failure state", () => {
  const binding = {
    runtimeId: "edge-1",
    runtimeKind: "edge" as const,
    platform: "edge" as const,
    channel: "edge_runtime" as const,
  };
  assert.equal(isDeviceResourceDeliveryBindingV1(binding), true);
  const record = {
    schemaVersion: "1.0" as const,
    deliveryId: "delivery-1",
    resourceId: manifest.resourceId,
    revision: manifest.revision,
    artifactDigest: manifest.digest,
    manifest,
    compatibility: { platform: "edge" as const, contractMajor: 1, deviceKind: "linux" as const },
    binding,
    state: "failed" as const,
    attempt: 2,
    createdAt: "2026-11-29T12:00:00.000Z",
    updatedAt: "2026-11-29T12:00:02.000Z",
    failure: { code: "interrupted" as const, message: "process stopped", at: "2026-11-29T12:00:02.000Z" },
  };
  assert.equal(isDeviceResourceDeliveryRecordV1(record), true);
  assert.equal(isDeviceResourceDeliveryBindingV1({ ...binding, channel: "mobile_app" }), true);
  assert.equal(isDeviceResourceDeliveryRecordV1({ ...record, artifactDigest: "sha256:bad" }), false);
});
