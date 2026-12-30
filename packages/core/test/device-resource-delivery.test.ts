import assert from "node:assert/strict";
import test from "node:test";

import {
  DeviceResourceDeliveryError,
  DeviceResourceDeliveryManager,
  DeviceResourceRegistry,
  DeviceResourceArtifactTransferManager,
  InMemoryDeviceResourceDeliveryStore,
  SqliteDeviceResourceDeliveryStore,
  deviceResourceArtifactDigestV1,
} from "../dist/index.js";

const manifest = {
  schemaVersion: "1.0" as const,
  resourceId: "adapter.edge.test",
  revision: "rev-1",
  kind: "adapter" as const,
  version: "1.0.0",
  contractMajor: 1 as const,
  publisherId: "ling-test",
  digest: "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  signature: { algorithm: "ed25519" as const, keyId: "test-key", value: "signature" },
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

const binding = {
  runtimeId: "edge-1",
  runtimeKind: "edge" as const,
  platform: "edge" as const,
  channel: "edge_runtime" as const,
};

const stageInput = {
  deliveryId: "delivery-1",
  manifest,
  compatibility,
  artifactDigest: manifest.digest,
  binding,
};

test("resource delivery stages, verifies, activates, and persists across reopen", () => {
  const database = new SqliteDeviceResourceDeliveryStore();
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  const manager = new DeviceResourceDeliveryManager({ registry, store: database, now: () => "2026-11-29T12:00:00.000Z" });
  assert.equal(manager.stage(stageInput).state, "staged");
  assert.equal(manager.verify("delivery-1").state, "verified");
  assert.equal(manager.activate("delivery-1").state, "active");
  assert.equal(registry.read(manifest.resourceId)?.state, "active");
  const reopened = new DeviceResourceDeliveryManager({
    registry,
    store: database,
    now: () => "2026-11-29T12:00:01.000Z",
  });
  assert.equal(reopened.read("delivery-1")?.state, "active");
  database.close();
});

test("resource delivery preserves verification failure and rejects binding drift", () => {
  const registry = new DeviceResourceRegistry({ verifySignature: () => false });
  const manager = new DeviceResourceDeliveryManager({ registry, store: new InMemoryDeviceResourceDeliveryStore() });
  assert.throws(() => manager.stage({ ...stageInput, binding: { ...binding, channel: "mobile_app" } }), (error: unknown) =>
    error instanceof DeviceResourceDeliveryError && error.code === "binding_mismatch");
  assert.throws(() => manager.stage(stageInput), /signature could not be verified/);
});

test("resource delivery recovers an interrupted activation after restart", () => {
  const store = new InMemoryDeviceResourceDeliveryStore();
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  const first = new DeviceResourceDeliveryManager({ registry, store, now: () => "2026-11-29T12:00:00.000Z" });
  first.stage(stageInput);
  first.verify("delivery-1");
  store.write({ ...first.read("delivery-1")!, state: "activating", attempt: 2, updatedAt: "2026-11-29T12:00:01.000Z" });
  const recovered = new DeviceResourceDeliveryManager({ registry, store, now: () => "2026-11-29T12:00:02.000Z" });
  assert.equal(recovered.read("delivery-1")?.state, "failed");
  assert.equal(recovered.read("delivery-1")?.failure?.code, "interrupted");
});

test("resource delivery rollback restores the registry revision and retains the delivery record", () => {
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  const manager = new DeviceResourceDeliveryManager({ registry, now: () => "2026-11-29T12:00:00.000Z" });
  registry.install({ manifest, compatibility, artifactDigest: manifest.digest });
  const nextManifest = { ...manifest, revision: "rev-2", version: "1.1.0" };
  const nextInput = { ...stageInput, manifest: nextManifest, deliveryId: "delivery-2" };
  manager.stage(nextInput);
  manager.verify("delivery-2");
  manager.activate("delivery-2");
  assert.equal(manager.rollback("delivery-2").state, "rolled_back");
  assert.equal(manager.read("delivery-2")?.manifest.revision, "rev-2");
  assert.equal(registry.read(manifest.resourceId)?.manifest.revision, "rev-1");
});

test("resource delivery verifies a completed artifact transfer before activation", () => {
  const artifact = new TextEncoder().encode("adapter artifact");
  const transferManager = new DeviceResourceArtifactTransferManager({ now: () => "2026-11-29T12:00:00.000Z" });
  const transferManifest = { ...manifest, resourceId: "adapter.edge.transfer", digest: deviceResourceArtifactDigestV1(artifact) };
  transferManager.begin({ transferId: "transfer-1", deliveryId: "delivery-transfer", artifactDigest: transferManifest.digest, totalBytes: artifact.byteLength });
  transferManager.append("transfer-1", 0, artifact);
  assert.equal(transferManager.complete("transfer-1").state, "complete");

  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  const manager = new DeviceResourceDeliveryManager({ registry, artifactTransferManager: transferManager, now: () => "2026-11-29T12:00:00.000Z" });
  const input = {
    deliveryId: "delivery-transfer",
    manifest: transferManifest,
    compatibility,
    artifactDigest: transferManifest.digest,
    artifactTransferId: "transfer-1",
    binding,
  };
  manager.stage(input);
  assert.equal(manager.verify("delivery-transfer").state, "verified");
  assert.equal(manager.activate("delivery-transfer").state, "active");
});

test("native resource channel activation binds the artifact and target runtime before publishing active state", async () => {
  const artifact = new TextEncoder().encode("native channel artifact");
  const transferManager = new DeviceResourceArtifactTransferManager({ now: () => "2026-11-29T12:00:00.000Z" });
  const channelManifest = { ...manifest, revision: "rev-2", version: "2.0.0", digest: deviceResourceArtifactDigestV1(artifact) };
  transferManager.begin({ transferId: "transfer-channel", deliveryId: "delivery-channel", artifactDigest: channelManifest.digest, totalBytes: artifact.byteLength });
  transferManager.append("transfer-channel", 0, artifact);
  transferManager.complete("transfer-channel");
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  registry.install({ manifest, compatibility, artifactDigest: manifest.digest });
  const manager = new DeviceResourceDeliveryManager({ registry, artifactTransferManager: transferManager, now: () => "2026-11-29T12:00:00.000Z" });
  manager.stage({ ...stageInput, deliveryId: "delivery-channel", manifest: channelManifest, artifactDigest: channelManifest.digest, artifactTransferId: "transfer-channel" });
  manager.verify("delivery-channel");
  let received: Uint8Array<ArrayBufferLike> = new Uint8Array();
  const result = await manager.activateThroughChannel("delivery-channel", {
    activate: ({ delivery, artifactBytes }) => {
      assert.equal(delivery.binding.runtimeId, binding.runtimeId);
      received = artifactBytes;
    },
    verify: ({ delivery }) => ({
      verified: true,
      runtimeId: delivery.binding.runtimeId,
      runtimeKind: delivery.binding.runtimeKind,
      resourceId: delivery.resourceId,
      revision: delivery.revision,
      artifactDigest: delivery.artifactDigest,
    }),
    rollback: () => undefined,
  });
  assert.equal(result.state, "active");
  assert.deepEqual(received, artifact);
  await manager.rollbackThroughChannel("delivery-channel", {
    activate: () => undefined,
    verify: () => ({ verified: true, runtimeId: binding.runtimeId, runtimeKind: "edge", resourceId: channelManifest.resourceId, revision: channelManifest.revision, artifactDigest: channelManifest.digest }),
    rollback: () => undefined,
  });
  assert.equal(manager.read("delivery-channel")?.state, "rolled_back");
});
