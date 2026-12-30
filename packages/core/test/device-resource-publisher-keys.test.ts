import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  DeviceResourcePublisherKeyError,
  DeviceResourcePublisherKeyManager,
  SqliteDeviceResourcePublisherKeyStore,
  deviceResourceManifestSigningBytesV1,
  encodeDeviceResourcePublicKeyV1,
} from "../dist/index.js";

const manifestBase = {
  schemaVersion: "1.0" as const,
  resourceId: "adapter.modbus",
  revision: "rev-1",
  kind: "adapter" as const,
  version: "1.0.0",
  contractMajor: 1 as const,
  publisherId: "publisher-a",
  digest: "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  signature: { algorithm: "ed25519" as const, keyId: "key-1", value: "pending" },
  license: { spdxId: "Apache-2.0" },
  platforms: ["edge" as const],
  deviceKinds: ["linux" as const],
  requiredPermissions: [],
  dependencies: [],
  createdAt: "2026-11-30T12:00:00.000Z",
};

test("publisher key manager verifies manifests against the matching publisher and key", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const manager = new DeviceResourcePublisherKeyManager({ now: () => "2026-11-30T12:00:00.000Z" });
  manager.register({ publisherId: "publisher-a", keyId: "key-1", publicKey });
  const unsigned = { ...manifestBase, signature: { ...manifestBase.signature, value: "pending" } };
  const signature = sign(null, deviceResourceManifestSigningBytesV1(unsigned), privateKey).toString("base64");
  const manifest = { ...unsigned, signature: { ...unsigned.signature, value: `ed25519:${signature}` } };
  assert.equal(manager.verifyManifest(manifest), true);
  assert.equal(manager.verifyManifest({ ...manifest, publisherId: "publisher-b" }), false);
  assert.equal(manager.verifyManifest({ ...manifest, signature: { ...manifest.signature, keyId: "missing" } }), false);
});

test("publisher key revocation is durable and cannot be undone by re-registering the same id", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-resource-publisher-keys-"));
  const path = join(directory, "publisher-keys.sqlite");
  try {
    const { publicKey } = generateKeyPairSync("ed25519");
    const firstStore = new SqliteDeviceResourcePublisherKeyStore({ databasePath: path });
    const first = new DeviceResourcePublisherKeyManager({ store: firstStore, now: () => "2026-11-30T12:00:00.000Z" });
    first.register({ publisherId: "publisher-a", keyId: "key-1", publicKey });
    assert.equal(first.revoke("publisher-a", "key-1").state, "revoked");
    firstStore.database.close();

    const reopenedStore = new SqliteDeviceResourcePublisherKeyStore({ databasePath: path });
    const reopened = new DeviceResourcePublisherKeyManager({ store: reopenedStore, now: () => "2026-11-30T12:00:01.000Z" });
    assert.equal(reopened.read("publisher-a", "key-1")?.state, "revoked");
    assert.throws(() => reopened.register({ publisherId: "publisher-a", keyId: "key-1", publicKey }), (error: unknown) =>
      error instanceof DeviceResourcePublisherKeyError && error.code === "revoked");
    reopenedStore.database.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("publisher key records encode only Ed25519 public SPKI material", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const encoded = encodeDeviceResourcePublicKeyV1(publicKey);
  assert.match(encoded, /^spki:[A-Za-z0-9+/]+=*$/);
  assert.throws(() => encodeDeviceResourcePublicKeyV1(privateKey), /public key/);
});
