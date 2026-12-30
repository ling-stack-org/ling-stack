import assert from "node:assert/strict";
import test from "node:test";

import {
  DeviceResourceArtifactTransferManager,
  DeviceResourceDeliveryManager,
  DeviceResourceRegistry,
  deviceResourceArtifactDigestV1,
} from "@ling-stack/core";
import type { DeviceResourceManifestV1, RemoteResourceSelectionV1 } from "@ling-stack/contracts";
import { decodeRemoteResourceChunkV1, verifyRemoteResourceBytesV1 } from "@ling-stack/remote-protocol";
import { RemoteResourceDeliveryCoordinator } from "../dist/features/remote-access/resource-delivery.js";

const now = "2026-12-28T10:00:00.000Z";
const bytes = new TextEncoder().encode("mobile resource profile bytes");
const digest = deviceResourceArtifactDigestV1(bytes);
const binding = {
  runtimeId: "mobile-device-1", runtimeKind: "mobile" as const, platform: "android" as const, channel: "mobile_app" as const,
};
const compatibility = { platform: "android" as const, contractMajor: 1, deviceKind: "other" as const };
const manifest: DeviceResourceManifestV1 = {
  schemaVersion: "1.0", resourceId: "device.mobile.profile", revision: "rev-1", kind: "profile", version: "1.0.0",
  contractMajor: 1, publisherId: "test-publisher", digest,
  signature: { algorithm: "ed25519", keyId: "test-key", value: "signature" },
  license: { spdxId: "Apache-2.0" }, platforms: ["android"], deviceKinds: ["other"], requiredPermissions: [], dependencies: [], createdAt: now,
};

function createFixture() {
  let signatureAllowed = true;
  const transfers = new DeviceResourceArtifactTransferManager({ now: () => now });
  transfers.begin({ transferId: "transfer-1", deliveryId: "delivery-1", artifactDigest: digest, totalBytes: bytes.byteLength });
  transfers.append("transfer-1", 0, bytes);
  transfers.complete("transfer-1");
  const registry = new DeviceResourceRegistry({ verifySignature: () => signatureAllowed });
  const deliveries = new DeviceResourceDeliveryManager({ registry, artifactTransferManager: transfers, now: () => now });
  deliveries.stage({ deliveryId: "delivery-1", manifest, compatibility, artifactDigest: digest, artifactTransferId: "transfer-1", binding });
  deliveries.verify("delivery-1");
  const coordinator = new RemoteResourceDeliveryCoordinator({ deliveries, transfers, now: () => now });
  const scope = { sessionId: "session-1", deviceId: binding.runtimeId, deviceEpoch: 1, workspaceBindingId: "workspace-1" };
  const selection: RemoteResourceSelectionV1 = {
    action: "activate", workspaceBindingId: scope.workspaceBindingId, deliveryId: "delivery-1", resourceId: manifest.resourceId,
    revision: manifest.revision, artifactDigest: digest, binding,
  };
  return { transfers, deliveries, registry, coordinator, scope, selection, revokePublisher: () => { signatureAllowed = false; } };
}

test("Remote resource delivery streams a bound artifact and commits only after Mobile readback", async () => {
  const fixture = createFixture();
  const preparation = fixture.coordinator.prepare(fixture.selection, fixture.scope);
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < preparation.binding.totalBytes; offset += 64 * 1024) {
    const chunk = fixture.coordinator.readChunk(preparation.binding, offset, fixture.scope);
    chunks.push(decodeRemoteResourceChunkV1(chunk, preparation.binding, offset));
  }
  const received = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) { received.set(chunk, offset); offset += chunk.byteLength; }
  verifyRemoteResourceBytesV1(preparation.binding, received);
  const result = await fixture.coordinator.complete({ binding: preparation.binding, verified: true }, fixture.scope);
  assert.deepEqual(result, { operationId: preparation.binding.operationId, deliveryId: "delivery-1", state: "active" });
  assert.equal(fixture.deliveries.read("delivery-1")?.state, "active");
});

test("Remote resource delivery rejects a foreign session and runtime drift", () => {
  const fixture = createFixture();
  const preparation = fixture.coordinator.prepare(fixture.selection, fixture.scope);
  assert.throws(() => fixture.coordinator.readChunk(preparation.binding, 0, { ...fixture.scope, sessionId: "other" }), /unavailable for this session/u);
  assert.throws(() => fixture.coordinator.prepare({ ...fixture.selection, binding: { ...binding, runtimeId: "other-device" } }, fixture.scope), /runtime does not match/u);
});

test("Remote resource delivery re-checks current publisher trust before opening a read window", () => {
  const fixture = createFixture();
  fixture.revokePublisher();
  assert.throws(
    () => fixture.coordinator.prepare(fixture.selection, fixture.scope),
    /trust or compatibility changed: resource signature could not be verified/u,
  );
});

test("A negative Mobile readback receipt fails activation without publishing an active revision", async () => {
  const fixture = createFixture();
  const preparation = fixture.coordinator.prepare(fixture.selection, fixture.scope);
  const result = await fixture.coordinator.complete({ binding: preparation.binding, verified: false }, fixture.scope);
  assert.equal(result.state, "failed");
  assert.equal(fixture.deliveries.read("delivery-1")?.state, "failed");
  assert.notEqual(fixture.registry.read(manifest.resourceId)?.state, "active");
});
