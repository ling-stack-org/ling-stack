import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { DeviceResourceRegistry } from "../dist/resource-registry.js";
import { SqliteDeviceResourceRegistryStore } from "../dist/storage/sqlite/device-resource-store.js";

const manifest = {
  schemaVersion: "1.0" as const,
  resourceId: "adapter.linux.ssh",
  revision: "rev-1",
  kind: "adapter" as const,
  version: "1.0.0",
  contractMajor: 1 as const,
  publisherId: "ling-community",
  digest: "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  signature: { algorithm: "ed25519" as const, keyId: "key-1", value: "signature" },
  license: { spdxId: "Apache-2.0" },
  platforms: ["edge" as const],
  deviceKinds: ["linux" as const],
  requiredPermissions: ["device:network:read"],
  dependencies: [],
  entrypoint: "dist/adapter.js",
  createdAt: "2026-11-29T12:00:00.000Z",
};

const compatibility = { platform: "edge" as const, contractMajor: 1, deviceKind: "linux" as const, permissionScopes: ["device:network:read"] };

test("resource registry state and revision history survive database reopen", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-resource-store-"));
  const path = join(directory, "resources.sqlite");
  try {
    const firstStore = new SqliteDeviceResourceRegistryStore({ databasePath: path });
    const firstRegistry = new DeviceResourceRegistry({ store: firstStore, verifySignature: () => true });
    firstRegistry.install({ manifest, compatibility, artifactDigest: manifest.digest });
    firstRegistry.activate(manifest.resourceId);
    const nextManifest = { ...manifest, revision: "rev-2", version: "1.1.0" };
    firstRegistry.install({ manifest: nextManifest, compatibility, artifactDigest: nextManifest.digest });
    firstRegistry.disable(nextManifest.resourceId);
    firstStore.database.close();

    const reopened = new SqliteDeviceResourceRegistryStore({ databasePath: path });
    assert.equal(reopened.readCurrent(manifest.resourceId)?.state, "disabled");
    assert.equal(reopened.readCurrent(manifest.resourceId)?.manifest.revision, "rev-2");
    assert.equal(reopened.readRevision(manifest.resourceId, "rev-1")?.state, "active");
    const restored = new DeviceResourceRegistry({ store: reopened, verifySignature: () => true }).rollback(manifest.resourceId);
    assert.equal(restored.state, "active");
    assert.equal(restored.manifest.revision, "rev-1");
    reopened.database.close();

    const finalStore = new SqliteDeviceResourceRegistryStore({ databasePath: path });
    assert.equal(finalStore.list().length, 1);
    assert.equal(finalStore.readCurrent(manifest.resourceId)?.manifest.revision, "rev-1");
    finalStore.database.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
test("resource persistence rejects secret-shaped fields", () => {
  const store = new SqliteDeviceResourceRegistryStore();
  const record = {
    schemaVersion: "1.0" as const,
    manifest: { ...manifest, metadata: { token: "do-not-store" } },
    state: "installed" as const,
    installedAt: "2026-11-29T12:00:00.000Z",
    updatedAt: "2026-11-29T12:00:00.000Z",
    health: { status: "unknown" as const, checkedAt: "2026-11-29T12:00:00.000Z" },
  };
  assert.throws(() => store.writeCurrent(record), /refuses secret field/);
  store.database.close();
});
