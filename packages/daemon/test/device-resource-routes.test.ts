import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";

import {
  DeviceResourceArtifactTransferManager,
  DeviceResourcePublisherKeyManager,
  DeviceResourceRegistry,
  SqliteDeviceResourceDeliveryStore,
  encodeDeviceResourcePublicKeyV1,
  deviceResourceArtifactDigestV1,
} from "@ling-stack/core";
import { createDaemonServer } from "../dist/index.js";

const manifest = {
  schemaVersion: "1.0" as const,
  resourceId: "adapter.edge.test",
  revision: "rev-1",
  kind: "adapter" as const,
  version: "1.0.0",
  contractMajor: 1 as const,
  publisherId: "ling-test",
  digest: "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  signature: { algorithm: "ed25519" as const, keyId: "test-key", value: "ed25519:test" },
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

test("daemon resource routes expose durable publisher-key registration and revocation", async t => {
  const { publicKey } = generateKeyPairSync("ed25519");
  const publisherKeys = new DeviceResourcePublisherKeyManager();
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, { deviceResourcePublisherKeyManager: publisherKeys });
  t.after(async () => await daemon.stop());
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const encoded = encodeDeviceResourcePublicKeyV1(publicKey);
  const register = await fetch(`${base}/device-support/resources/publisher-keys`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ publisherId: "ling-test", keyId: "key-1", publicKey: encoded }),
  });
  assert.equal(register.status, 201);
  const registered = await register.json() as { key: { state: string; publicKey: string } };
  assert.equal(registered.key.state, "active");
  assert.equal(registered.key.publicKey, encoded);
  const listed = await fetch(`${base}/device-support/resources/publisher-keys`);
  assert.equal(listed.status, 200);
  assert.equal((await listed.json() as { keys: readonly unknown[] }).keys.length, 1);
  const revoke = await fetch(`${base}/device-support/resources/publisher-keys/ling-test/key-1/revoke`, { method: "POST" });
  assert.equal(revoke.status, 200);
  assert.equal((await revoke.json() as { key: { state: string } }).key.state, "revoked");
  const duplicate = await fetch(`${base}/device-support/resources/publisher-keys`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ publisherId: "ling-test", keyId: "key-1", publicKey: encoded }),
  });
  assert.equal(duplicate.status, 409);
});

test("daemon resource routes persist installation, activation, and rollback", async t => {
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  const deliveryStore = new SqliteDeviceResourceDeliveryStore({ databasePath: ":memory:" });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, {
    deviceResourceRegistry: registry,
    deviceResourceDeliveryStore: deliveryStore,
  });
  t.after(async () => await daemon.stop());
  t.after(() => deliveryStore.close());
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const install = await fetch(`${base}/device-support/resources/install`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ manifest, compatibility, artifactDigest: manifest.digest }),
  });
  assert.equal(install.status, 201);
  const activate = await fetch(`${base}/device-support/resources/${manifest.resourceId}/activate`, { method: "POST" });
  assert.equal(activate.status, 200);
  const health = await fetch(`${base}/device-support/resources/${manifest.resourceId}/health`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status: "healthy", checkedAt: "2026-11-29T12:00:01.000Z", message: "adapter loaded" }),
  });
  assert.equal(health.status, 200);
  const nextManifest = { ...manifest, revision: "rev-2", version: "1.1.0" };
  const nextInstall = await fetch(`${base}/device-support/resources/install`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ manifest: nextManifest, compatibility, artifactDigest: nextManifest.digest }),
  });
  assert.equal(nextInstall.status, 201);
  const rollback = await fetch(`${base}/device-support/resources/${manifest.resourceId}/rollback`, { method: "POST" });
  assert.equal(rollback.status, 200);
  const current = await fetch(`${base}/device-support/resources/${manifest.resourceId}`);
  assert.equal(current.status, 200);
  const body = await current.json() as { resource: { manifest: { revision: string }; state: string } };
  assert.equal(body.resource.manifest.revision, "rev-1");
  assert.equal(body.resource.state, "active");
});

test("daemon default resource registry fails closed when no publisher key is enrolled", async t => {
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0 });
  t.after(async () => await daemon.stop());
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const response = await fetch(`http://127.0.0.1:${address.port}/device-support/resources/install`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ manifest, compatibility, artifactDigest: manifest.digest }),
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json() as { error: string }).error, "signature_invalid");
});

test("daemon resource delivery routes stage, verify, activate, and recover durable state", async t => {
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  const deliveryStore = new SqliteDeviceResourceDeliveryStore({ databasePath: ":memory:" });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, {
    deviceResourceRegistry: registry,
    deviceResourceDeliveryStore: deliveryStore,
  });
  t.after(async () => await daemon.stop());
  t.after(() => deliveryStore.close());
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const stage = await fetch(`${base}/device-support/resources/deliveries/stage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ manifest, compatibility, artifactDigest: manifest.digest, binding }),
  });
  assert.equal(stage.status, 201);
  const staged = await stage.json() as { delivery: { deliveryId: string; state: string } };
  assert.equal(staged.delivery.state, "staged");
  const verify = await fetch(`${base}/device-support/resources/deliveries/${staged.delivery.deliveryId}/verify`, { method: "POST" });
  assert.equal(verify.status, 200);
  const activate = await fetch(`${base}/device-support/resources/deliveries/${staged.delivery.deliveryId}/activate`, { method: "POST" });
  assert.equal(activate.status, 200);
  const list = await fetch(`${base}/device-support/resources/deliveries`);
  assert.equal(list.status, 200);
  const body = await list.json() as { deliveries: readonly { state: string }[] };
  assert.deepEqual(body.deliveries.map(delivery => delivery.state), ["active"]);
});

test("daemon rejects canonical PC activation when no native channel executor is registered", async t => {
  const artifact = new TextEncoder().encode("pc route artifact");
  const pcManifest = {
    ...manifest,
    resourceId: "adapter.pc.route",
    revision: "pc-rev-1",
    digest: deviceResourceArtifactDigestV1(artifact),
    platforms: ["macos" as const],
    deviceKinds: ["pc" as const],
    requiredPermissions: [],
  };
  const pcCompatibility = { platform: "macos" as const, contractMajor: 1, deviceKind: "pc" as const };
  const pcBinding = { runtimeId: "pc-route", runtimeKind: "pc" as const, platform: "macos" as const, channel: "pc_runtime" as const };
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  const deliveryStore = new SqliteDeviceResourceDeliveryStore({ databasePath: ":memory:" });
  const transferManager = new DeviceResourceArtifactTransferManager();
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, {
    deviceResourceRegistry: registry,
    deviceResourceDeliveryStore: deliveryStore,
    deviceResourceArtifactTransferManager: transferManager,
  });
  t.after(async () => await daemon.stop());
  t.after(() => deliveryStore.close());
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  await fetch(`${base}/device-support/resources/artifacts/begin`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ transferId: "pc-route-transfer", deliveryId: "pc-route-delivery", artifactDigest: pcManifest.digest, totalBytes: artifact.byteLength }),
  });
  await fetch(`${base}/device-support/resources/artifacts/pc-route-transfer/chunk`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ offset: 0, bytesBase64: Buffer.from(artifact).toString("base64") }),
  });
  await fetch(`${base}/device-support/resources/artifacts/pc-route-transfer/complete`, { method: "POST" });
  const stage = await fetch(`${base}/device-support/resources/deliveries/stage`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ deliveryId: "pc-route-delivery", manifest: pcManifest, compatibility: pcCompatibility,
      artifactDigest: pcManifest.digest, artifactTransferId: "pc-route-transfer", binding: pcBinding }),
  });
  assert.equal(stage.status, 201);
  assert.equal((await fetch(`${base}/device-support/resources/deliveries/pc-route-delivery/verify`, { method: "POST" })).status, 200);
  const activate = await fetch(`${base}/device-support/resources/deliveries/pc-route-delivery/activate`, { method: "POST" });
  assert.equal(activate.status, 503);
  assert.equal((await activate.json() as { error: string }).error, "resource_channel_unavailable");
  const delivery = await (await fetch(`${base}/device-support/resources/deliveries/pc-route-delivery`)).json() as { delivery: { state: string } };
  assert.equal(delivery.delivery.state, "verified");
});

test("daemon resource routes accept resumable artifact transfer before delivery verification", async t => {
  const artifact = new TextEncoder().encode("edge adapter artifact");
  const transferManifest = { ...manifest, resourceId: "adapter.edge.transfer", digest: deviceResourceArtifactDigestV1(artifact) };
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  const deliveryStore = new SqliteDeviceResourceDeliveryStore({ databasePath: ":memory:" });
  const transferManager = new DeviceResourceArtifactTransferManager();
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, {
    deviceResourceRegistry: registry,
    deviceResourceDeliveryStore: deliveryStore,
    deviceResourceArtifactTransferManager: transferManager,
  });
  t.after(async () => await daemon.stop());
  t.after(() => deliveryStore.close());
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const begin = await fetch(`${base}/device-support/resources/artifacts/begin`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ transferId: "transfer-route-1", deliveryId: "delivery-route-1", artifactDigest: transferManifest.digest, totalBytes: artifact.byteLength }),
  });
  assert.equal(begin.status, 201);
  const chunk = await fetch(`${base}/device-support/resources/artifacts/transfer-route-1/chunk`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ offset: 0, bytesBase64: Buffer.from(artifact).toString("base64") }),
  });
  assert.equal(chunk.status, 200);
  const complete = await fetch(`${base}/device-support/resources/artifacts/transfer-route-1/complete`, { method: "POST" });
  assert.equal(complete.status, 200);
  const stage = await fetch(`${base}/device-support/resources/deliveries/stage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      deliveryId: "delivery-route-1",
      manifest: transferManifest,
      compatibility,
      artifactDigest: transferManifest.digest,
      artifactTransferId: "transfer-route-1",
      binding,
    }),
  });
  assert.equal(stage.status, 201);
  const verify = await fetch(`${base}/device-support/resources/deliveries/delivery-route-1/verify`, { method: "POST" });
  assert.equal(verify.status, 200);
});

test("daemon resource routes hand off verified artifacts to the bound native channel", async t => {
  const artifact = new TextEncoder().encode("native edge channel artifact");
  const channelManifest = { ...manifest, revision: "rev-channel", version: "2.0.0", digest: deviceResourceArtifactDigestV1(artifact) };
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  registry.install({ manifest, compatibility, artifactDigest: manifest.digest });
  const deliveryStore = new SqliteDeviceResourceDeliveryStore({ databasePath: ":memory:" });
  const transferManager = new DeviceResourceArtifactTransferManager();
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0 }, {
    deviceResourceRegistry: registry,
    deviceResourceDeliveryStore: deliveryStore,
    deviceResourceArtifactTransferManager: transferManager,
    deviceResourceChannelExecutors: {
      get(runtimeId, runtimeKind) {
        if (runtimeId !== binding.runtimeId || runtimeKind !== binding.runtimeKind) return undefined;
        return {
          activate: ({ artifactBytes }) => assert.deepEqual(artifactBytes, artifact),
          verify: ({ delivery }) => ({ verified: true, runtimeId: delivery.binding.runtimeId, runtimeKind: delivery.binding.runtimeKind, resourceId: delivery.resourceId, revision: delivery.revision, artifactDigest: delivery.artifactDigest }),
          rollback: () => undefined,
        };
      },
    },
  });
  t.after(async () => await daemon.stop());
  t.after(() => deliveryStore.close());
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  await fetch(`${base}/device-support/resources/artifacts/begin`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ transferId: "channel-transfer", deliveryId: "channel-delivery", artifactDigest: channelManifest.digest, totalBytes: artifact.byteLength }),
  });
  await fetch(`${base}/device-support/resources/artifacts/channel-transfer/chunk`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ offset: 0, bytesBase64: Buffer.from(artifact).toString("base64") }),
  });
  await fetch(`${base}/device-support/resources/artifacts/channel-transfer/complete`, { method: "POST" });
  const stage = await fetch(`${base}/device-support/resources/deliveries/stage`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ deliveryId: "channel-delivery", manifest: channelManifest, compatibility, artifactDigest: channelManifest.digest, artifactTransferId: "channel-transfer", binding }),
  });
  assert.equal(stage.status, 201);
  assert.equal((await fetch(`${base}/device-support/resources/deliveries/channel-delivery/verify`, { method: "POST" })).status, 200);
  const activate = await fetch(`${base}/device-support/resources/deliveries/channel-delivery/channel-activate`, { method: "POST" });
  assert.equal(activate.status, 200);
  assert.equal((await activate.json() as { delivery: { state: string } }).delivery.state, "active");
});
