import assert from "node:assert/strict";
import test from "node:test";

import { DeviceResourceRegistry, DeviceResourceRegistryError } from "../dist/resource-registry.js";

const baseManifest = {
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
  createdAt: "2026-11-29T12:00:00.000Z",
};

const compatibility = {
  platform: "edge" as const,
  contractMajor: 1,
  deviceKind: "linux" as const,
  permissionScopes: ["device:network:read"],
};

test("resource registry requires signature and digest verification before activation", () => {
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  assert.throws(() => registry.install({ manifest: baseManifest, compatibility, artifactDigest: "sha256:wrong" }), (error: unknown) =>
    error instanceof DeviceResourceRegistryError && error.code === "digest_mismatch");
  const installed = registry.install({ manifest: baseManifest, compatibility, artifactDigest: baseManifest.digest });
  assert.equal(installed.state, "installed");
  assert.equal(registry.activate(baseManifest.resourceId).state, "active");
  assert.equal(registry.disable(baseManifest.resourceId).state, "disabled");
});

test("resource registry preserves a previous revision and rolls back", () => {
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  registry.install({ manifest: baseManifest, compatibility, artifactDigest: baseManifest.digest });
  const nextManifest = { ...baseManifest, revision: "rev-2", version: "1.1.0" };
  registry.install({ manifest: nextManifest, compatibility, artifactDigest: nextManifest.digest });
  assert.equal(registry.read(baseManifest.resourceId)?.manifest.revision, "rev-2");
  const restored = registry.rollback(baseManifest.resourceId);
  assert.equal(restored.manifest.revision, "rev-1");
  assert.equal(restored.state, "active");
  assert.equal(restored.previousRevision, "rev-2");
});

test("current and rollback revisions cannot be rebound to different bytes", () => {
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  const input = { compatibility, manifest: baseManifest, artifactDigest: baseManifest.digest };
  registry.installActive(input);
  const conflict = { ...baseManifest, digest: `sha256:${"a".repeat(64)}` };
  const other = { ...input, manifest: conflict, artifactDigest: conflict.digest };
  const mismatch = (error: unknown) => error instanceof DeviceResourceRegistryError && error.code === "digest_mismatch";
  assert.throws(() => registry.validateInstall(other), mismatch);
  assert.throws(() => registry.install(other), mismatch);
  registry.installActive({ ...input, manifest: { ...baseManifest, revision: "rev-2" } });
  assert.throws(() => registry.installActive(other), mismatch);
  assert.equal(registry.read(baseManifest.resourceId)?.manifest.revision, "rev-2");
  assert.deepEqual(registry.rollback(baseManifest.resourceId).manifest, baseManifest);
});

test("resource registry license policy is installation-owned and cannot be widened by request context", () => {
  const registry = new DeviceResourceRegistry({ verifySignature: () => true, allowedLicenseSpdxIds: ["Apache-2.0"] });
  const manifest = { ...baseManifest, license: { spdxId: "MIT" } };
  assert.throws(() => registry.install({
    manifest,
    compatibility: { ...compatibility, allowedLicenseSpdxIds: ["MIT"] },
    artifactDigest: manifest.digest,
  }), (error: unknown) => error instanceof DeviceResourceRegistryError && error.code === "incompatible");
});

test("resource dependency minimum compares major, minor and patch in order", () => {
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  const dependency = { ...baseManifest, resourceId: "runtime", revision: "old", version: "1.9.9" };
  const input = { compatibility, artifactDigest: baseManifest.digest };
  registry.install({ ...input, manifest: dependency });
  const manifest = { ...baseManifest, dependencies: [{ resourceId: "runtime", versionRange: ">=2.0.0" }] };
  assert.throws(() => registry.validateInstall({ ...input, manifest }), (error: unknown) =>
    error instanceof DeviceResourceRegistryError && error.code === "dependency_missing");
  registry.install({ ...input, manifest: { ...dependency, revision: "current", version: "2.0.0" } });
  registry.validateInstall({ ...input, manifest });
});
