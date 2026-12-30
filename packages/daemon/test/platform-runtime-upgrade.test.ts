import assert from "node:assert/strict";
import test from "node:test";

import type { DeviceLifecycleHealthRecordV1, DeviceRuntimeUpgradePlanInputV1 } from "@ling-stack/contracts";
import {
  DeviceLifecycleManager,
  DeviceResourceArtifactTransferManager,
  DeviceResourceDeliveryManager,
  DeviceResourceRegistry,
  DeviceRuntimeUpgradeManager,
  deviceResourceArtifactDigestV1,
} from "@ling-stack/core";

import { createInjectedPlatformResourceChannel } from "../dist/index.js";
import { createPlatformRuntimeUpgradeTarget } from "../dist/index.js";

const now = "2026-12-28T12:00:00.000Z";
const runtimeId = "pc-runtime-1";
const ownerScope = "user:platform";
const binding = { runtimeId, runtimeKind: "pc" as const, routeRevision: "route-r1" };

function health(runtimeVersion: string, adapterVersion: string): DeviceLifecycleHealthRecordV1 {
  return {
    state: "healthy",
    observedAt: now,
    quality: "good",
    runtimeVersion,
    adapterVersion,
    compatibilityKey: `pc:${runtimeVersion}:${adapterVersion}`,
  };
}

function createFixture() {
  const sourceBytes = new TextEncoder().encode("signed pc adapter r1");
  const targetBytes = new TextEncoder().encode("signed pc adapter r2");
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  const transfers = new DeviceResourceArtifactTransferManager({ now: () => now });
  const deliveries = new DeviceResourceDeliveryManager({ registry, artifactTransferManager: transfers, now: () => now });
  let rollbackCalls = 0;
  const channelRegistry = createInjectedPlatformResourceChannel({
    runtimeId,
    runtimeKind: "pc",
    platform: "macos",
    channel: "pc_runtime",
    driver: { install() {}, verify() {}, rollback() { rollbackCalls += 1; } },
  });
  const channel = channelRegistry.get(runtimeId, "pc");
  assert.ok(channel);

  const stage = (revision: string, bytes: Uint8Array) => {
    const digest = deviceResourceArtifactDigestV1(bytes);
    const deliveryId = `delivery-${revision}`;
    transfers.begin({ transferId: `transfer-${revision}`, deliveryId, artifactDigest: digest, totalBytes: bytes.byteLength });
    transfers.append(`transfer-${revision}`, 0, bytes);
    transfers.complete(`transfer-${revision}`);
    deliveries.stage({
      deliveryId,
      manifest: {
        schemaVersion: "1.0",
        resourceId: "adapter.pc",
        revision,
        kind: "adapter",
        version: revision === "r1" ? "1.0.0" : "2.0.0",
        contractMajor: 1,
        publisherId: "test-publisher",
        digest,
        signature: { algorithm: "ed25519", keyId: "test-key", value: "signature" },
        license: { spdxId: "Apache-2.0" },
        platforms: ["macos"],
        deviceKinds: ["pc"],
        requiredPermissions: [],
        dependencies: [],
        createdAt: now,
      },
      compatibility: { platform: "macos", contractMajor: 1, deviceKind: "pc" },
      artifactDigest: digest,
      artifactTransferId: `transfer-${revision}`,
      binding: { runtimeId, runtimeKind: "pc", platform: "macos", channel: "pc_runtime" },
    });
    deliveries.verify(deliveryId);
    return { deliveryId, digest };
  };

  const source = stage("r1", sourceBytes);
  const target = stage("r2", targetBytes);
  return { deliveries, channel, source, target, registry, rollbackCalls: () => rollbackCalls };
}

function lifecycle() {
  const manager = new DeviceLifecycleManager({ now: () => now });
  manager.enroll({
    schemaVersion: "1.0",
    deviceId: runtimeId,
    kind: "pc",
    lifecycleState: "active",
    lifecycleRevision: "1",
    ownership: { ownerScope, revision: "owner-1", changedAt: now, changedBy: ownerScope },
    accessGrants: [],
    credential: { credentialId: "credential-1", revision: "credential-1", fingerprint: "fingerprint-1", issuedAt: now },
    profile: { profileId: "adapter.pc", revision: "r1", adapterId: "pc.adapter", adapterVersion: "1.0" },
    health: health("1.0", "1.0"),
    enrolledAt: now,
  });
  return manager;
}

test("platform runtime target binds channel readback and commits a native package upgrade", async () => {
  const fixture = createFixture();
  const source = fixture.deliveries.activateThroughChannel(fixture.source.deliveryId, fixture.channel);
  await source;
  await fixture.deliveries.activateThroughChannel(fixture.target.deliveryId, fixture.channel);

  const lifecycleManager = lifecycle();
  const upgradeManager = new DeviceRuntimeUpgradeManager({
    lifecycle: lifecycleManager,
    now: () => now,
    resourceDelivery: { read: id => fixture.deliveries.readActive(id) },
    createUpgradeId: () => "upgrade-native-1",
  });
  const input: DeviceRuntimeUpgradePlanInputV1 = {
    ownerScope,
    deviceId: runtimeId,
    expectedLifecycleRevision: "1",
    targetProfile: { profileId: "adapter.pc", revision: "r2", adapterId: "pc.adapter", adapterVersion: "2.0" },
    targetRuntimeVersion: "2.0",
    resourceDeliveryId: fixture.target.deliveryId,
    binding: { ...binding, routeRevision: fixture.target.digest },
  };
  const planned = upgradeManager.plan(input);
  const target = createPlatformRuntimeUpgradeTarget({
    deliveries: fixture.deliveries,
    broker: {
      runtimeId,
      runtimeKind: "pc",
      platform: "macos",
      channel: "pc_runtime",
      executor: fixture.channel,
      readHealth: ({ phase }) => health(phase === "target" ? "2.0" : "1.0", phase === "target" ? "2.0" : "1.0"),
    },
  });

  const completed = await upgradeManager.execute(planned.upgradeId, target);
  assert.equal(completed.state, "completed");
  assert.equal(lifecycleManager.get(runtimeId).profile.revision, "r2");
  const rolledBack = await upgradeManager.rollback(planned.upgradeId, target);
  assert.equal(rolledBack.state, "rolled_back");
  assert.equal(lifecycleManager.get(runtimeId).profile.revision, "r1");
});

test("platform runtime target rejects a route or package binding drift before lifecycle mutation", async () => {
  const fixture = createFixture();
  await fixture.deliveries.activateThroughChannel(fixture.source.deliveryId, fixture.channel);
  await fixture.deliveries.activateThroughChannel(fixture.target.deliveryId, fixture.channel);
  const lifecycleManager = lifecycle();
  const upgradeManager = new DeviceRuntimeUpgradeManager({
    lifecycle: lifecycleManager,
    now: () => now,
    resourceDelivery: { read: id => fixture.deliveries.readActive(id) },
    createUpgradeId: () => "upgrade-native-drift",
  });
  const planned = upgradeManager.plan({
    ownerScope,
    deviceId: runtimeId,
    expectedLifecycleRevision: "1",
    targetProfile: { profileId: "adapter.pc", revision: "r2", adapterId: "pc.adapter", adapterVersion: "2.0" },
    targetRuntimeVersion: "2.0",
    resourceDeliveryId: fixture.target.deliveryId,
    binding: { ...binding, routeRevision: fixture.target.digest },
  });
  const target = createPlatformRuntimeUpgradeTarget({
    deliveries: fixture.deliveries,
    broker: {
      runtimeId,
      runtimeKind: "pc",
      platform: "macos",
      channel: "pc_runtime",
      executor: fixture.channel,
      readHealth: () => health("2.0", "2.0"),
    },
  });
  const drifted = { ...planned, binding: { ...planned.binding, routeRevision: "wrong-route" } };
  upgradeManager.store.write(drifted);
  const failed = await upgradeManager.execute(planned.upgradeId, target);
  assert.equal(failed.state, "failed");
  assert.match(failed.failure?.message ?? "", /does not match/);
  assert.equal(lifecycleManager.get(runtimeId).profile.revision, "r1");
});

async function interruptedRollback() {
  const fixture = createFixture();
  await fixture.deliveries.activateThroughChannel(fixture.source.deliveryId, fixture.channel);
  await fixture.deliveries.activateThroughChannel(fixture.target.deliveryId, fixture.channel);
  const lifecycleManager = lifecycle();
  const upgradeManager = new DeviceRuntimeUpgradeManager({
    lifecycle: lifecycleManager,
    now: () => now,
    resourceDelivery: { read: id => fixture.deliveries.readActive(id) },
    createUpgradeId: () => "upgrade-native-readback-retry",
  });
  const planned = upgradeManager.plan({
    ownerScope,
    deviceId: runtimeId,
    expectedLifecycleRevision: "1",
    targetProfile: { profileId: "adapter.pc", revision: "r2", adapterId: "pc.adapter", adapterVersion: "2.0" },
    targetRuntimeVersion: "2.0",
    resourceDeliveryId: fixture.target.deliveryId,
    binding: { ...binding, routeRevision: fixture.target.digest },
  });
  let loseSourceReadback = true;
  const target = createPlatformRuntimeUpgradeTarget({
    deliveries: fixture.deliveries,
    broker: {
      runtimeId,
      runtimeKind: "pc",
      platform: "macos",
      channel: "pc_runtime",
      executor: fixture.channel,
      readHealth: ({ phase }) => {
        if (phase === "source" && loseSourceReadback) {
          loseSourceReadback = false;
          throw new Error("source health response lost");
        }
        return health(phase === "target" ? "2.0" : "1.0", phase === "target" ? "2.0" : "1.0");
      },
    },
  });

  const completed = await upgradeManager.execute(planned.upgradeId, target);
  assert.equal(completed.state, "completed");
  const firstRollback = await upgradeManager.rollback(planned.upgradeId, target);
  assert.equal(firstRollback.state, "unknown");
  assert.match(firstRollback.failure?.message ?? "", /final readback failed/);
  assert.equal(fixture.rollbackCalls(), 1);
  assert.equal(lifecycleManager.get(runtimeId).profile.revision, "r2");
  assert.equal(fixture.deliveries.readActive(fixture.target.deliveryId), undefined);
  assert.equal(fixture.deliveries.readActive(fixture.source.deliveryId)?.revision, "r1");

  return { fixture, lifecycleManager, upgradeManager, planned, target };
}

test("platform runtime rollback marks lost source health as unknown and recovers on explicit read-only retry", async () => {
  const { fixture, lifecycleManager, upgradeManager, planned, target } = await interruptedRollback();
  const recovered = await upgradeManager.rollback(planned.upgradeId, target);
  assert.equal(recovered.state, "rolled_back");
  assert.equal(fixture.rollbackCalls(), 1, "explicit recovery must not issue a second package rollback");
  assert.equal(lifecycleManager.get(runtimeId).profile.revision, "r1");
  assert.equal(lifecycleManager.get(runtimeId).health.runtimeVersion, "1.0");
});

test("platform runtime rollback retry keeps binding fences after the package is already rolled back", async () => {
  const { fixture, lifecycleManager, upgradeManager, planned, target } = await interruptedRollback();
  const drifted = { ...upgradeManager.get(planned.upgradeId), binding: { ...planned.binding, routeRevision: "wrong-route" } };
  upgradeManager.store.write(drifted);
  const rejected = await upgradeManager.rollback(planned.upgradeId, target);
  assert.equal(rejected.state, "failed");
  assert.match(rejected.failure?.message ?? "", /does not match/);
  assert.equal(fixture.rollbackCalls(), 1, "binding rejection must not replay package rollback");
  assert.equal(lifecycleManager.get(runtimeId).profile.revision, "r2");
});

test("platform runtime rollback cannot recover a disabled source from its old delivery record", async () => {
  const { fixture, lifecycleManager, upgradeManager, planned, target } = await interruptedRollback();
  fixture.registry.disable("adapter.pc");
  const result = await upgradeManager.rollback(planned.upgradeId, target);
  assert.equal(result.state, "unknown");
  assert.equal(fixture.rollbackCalls(), 1);
  assert.equal(lifecycleManager.get(runtimeId).profile.revision, "r2");
});
