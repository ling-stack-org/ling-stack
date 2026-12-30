import assert from "node:assert/strict";
import test from "node:test";

import {
  DeviceResourceArtifactTransferManager,
  DeviceResourceDeliveryManager,
  DeviceResourceRegistry,
  deviceResourceArtifactDigestV1,
} from "@ling-stack/core";
import {
  createInjectedPlatformResourceChannel,
  type InjectedPlatformResourceChannelRequestV1,
} from "../dist/index.js";

type RuntimeKind = "mobile" | "pc";
type Platform = "mobile" | "android" | "pc" | "macos";
type Channel = "mobile_app" | "pc_runtime";

function fixture(runtimeKind: RuntimeKind, platform: Platform, channel: Channel) {
  const artifact = new TextEncoder().encode(`${runtimeKind} platform resource`);
  const digest = deviceResourceArtifactDigestV1(artifact);
  const manifest = {
    schemaVersion: "1.0" as const,
    resourceId: `adapter.${runtimeKind}.platform`,
    revision: "rev-1",
    kind: "adapter" as const,
    version: "1.0.0",
    contractMajor: 1 as const,
    publisherId: "ling-test",
    digest,
    signature: { algorithm: "ed25519" as const, keyId: "test-key", value: "signature" },
    license: { spdxId: "Apache-2.0" },
    platforms: [platform],
    deviceKinds: [runtimeKind === "mobile" ? "android" as const : "pc" as const],
    requiredPermissions: [],
    dependencies: [],
    createdAt: "2026-11-29T12:00:00.000Z",
  };
  const compatibility = {
    platform,
    contractMajor: 1,
    deviceKind: runtimeKind === "mobile" ? "android" as const : "pc" as const,
  };
  const binding = {
    runtimeId: `${runtimeKind}-runtime-1`,
    runtimeKind,
    platform,
    channel,
  } as const;
  const transferManager = new DeviceResourceArtifactTransferManager({ now: () => "2026-11-29T12:00:00.000Z" });
  transferManager.begin({ transferId: `${runtimeKind}-transfer`, deliveryId: `${runtimeKind}-delivery`, artifactDigest: digest, totalBytes: artifact.byteLength });
  transferManager.append(`${runtimeKind}-transfer`, 0, artifact);
  transferManager.complete(`${runtimeKind}-transfer`);
  const manager = new DeviceResourceDeliveryManager({
    registry: new DeviceResourceRegistry({ verifySignature: () => true }),
    artifactTransferManager: transferManager,
    now: () => "2026-11-29T12:00:00.000Z",
  });
  const baseArtifact = new TextEncoder().encode(`${runtimeKind} platform base resource`);
  const baseManifest = {
    ...manifest,
    revision: "rev-0",
    version: "0.9.0",
    digest: deviceResourceArtifactDigestV1(baseArtifact),
  };
  manager.registry.install({ manifest: baseManifest, compatibility, artifactDigest: baseManifest.digest });
  manager.stage({
    deliveryId: `${runtimeKind}-delivery`, manifest, compatibility, artifactDigest: digest,
    artifactTransferId: `${runtimeKind}-transfer`, binding,
  });
  manager.verify(`${runtimeKind}-delivery`);
  return { artifact, digest, manager, binding, deliveryId: `${runtimeKind}-delivery` };
}

test("injected Mobile and PC channels bind the runtime and expose only redacted delivery metadata", async () => {
  for (const [runtimeKind, platform, channel] of [
    ["mobile", "android", "mobile_app"],
    ["pc", "macos", "pc_runtime"],
  ] as const) {
    const { artifact, digest, manager, binding, deliveryId } = fixture(runtimeKind, platform, channel);
    const requests: Array<Record<string, unknown>> = [];
    const channelRegistry = createInjectedPlatformResourceChannel({
      runtimeId: binding.runtimeId,
      runtimeKind,
      platform,
      channel,
      driver: {
        install(request: InjectedPlatformResourceChannelRequestV1) {
          requests.push({ ...request, artifactBytes: request.artifactBytes.slice() });
          assert.deepEqual(request.artifactBytes, artifact);
        },
        verify(request: InjectedPlatformResourceChannelRequestV1) {
          requests.push({ ...request, artifactBytes: request.artifactBytes.slice() });
        },
        rollback(request: InjectedPlatformResourceChannelRequestV1) {
          requests.push({ ...request, artifactBytes: request.artifactBytes.slice() });
        },
      },
    });
    const executor = channelRegistry.get(binding.runtimeId, runtimeKind);
    assert.ok(executor);
    const activated = await manager.activateThroughChannel(deliveryId, executor);
    assert.equal(activated.state, "active");
    assert.equal(requests.length, 2);
    assert.deepEqual(Object.keys(requests[0]!).sort(), [
      "artifactBytes", "artifactDigest", "channel", "deliveryId", "platform", "resourceId", "revision", "runtimeId", "runtimeKind",
    ].sort());
    assert.equal(requests[0]!.artifactDigest, digest);
    assert.equal(requests[0]!.runtimeId, binding.runtimeId);
    assert.equal(requests[0]!.runtimeKind, runtimeKind);
    assert.equal((requests[0] as { token?: unknown }).token, undefined);
    assert.equal((requests[0] as { endpoint?: unknown }).endpoint, undefined);
    assert.equal((await manager.rollbackThroughChannel(deliveryId, executor)).state, "rolled_back");
    assert.equal(channelRegistry.get("other-runtime", runtimeKind), undefined);
    assert.equal(channelRegistry.get(binding.runtimeId, runtimeKind === "mobile" ? "pc" : "mobile"), undefined);
  }
});

test("injected platform channel rejects binding or digest drift before invoking its driver", async () => {
  const { artifact, manager, binding, deliveryId } = fixture("mobile", "android", "mobile_app");
  let calls = 0;
  const registry = createInjectedPlatformResourceChannel({
    runtimeId: binding.runtimeId,
    runtimeKind: "mobile",
    platform: "android",
    channel: "mobile_app",
    driver: {
      install() { calls += 1; },
      verify() { calls += 1; },
      rollback() { calls += 1; },
    },
  });
  const executor = registry.get(binding.runtimeId, "mobile");
  assert.ok(executor);
  const delivery = manager.read(deliveryId)!;
  await assert.rejects(
    async () => executor.activate({ delivery: { ...delivery, binding: { ...delivery.binding, runtimeId: "wrong-runtime" } }, artifactBytes: artifact }),
    /binding does not match/,
  );
  await assert.rejects(
    async () => executor.activate({ delivery, artifactBytes: new TextEncoder().encode("tampered") }),
    /digest does not match/,
  );
  assert.equal(calls, 0);
});

test("activation failure invokes the injected abort hook and leaves a failed delivery", async () => {
  const { manager, binding, deliveryId } = fixture("pc", "macos", "pc_runtime");
  let aborted = 0;
  const registry = createInjectedPlatformResourceChannel({
    runtimeId: binding.runtimeId,
    runtimeKind: "pc",
    platform: "macos",
    channel: "pc_runtime",
    driver: {
      install() { throw new Error("native package rejected"); },
      verify() {},
      rollback() {},
      abort() { aborted += 1; },
    },
  });
  const executor = registry.get(binding.runtimeId, "pc");
  assert.ok(executor);
  const result = await manager.activateThroughChannel(deliveryId, executor);
  assert.equal(result.state, "failed");
  assert.match(result.failure?.message ?? "", /native package rejected/);
  assert.equal(aborted, 1);
});

test("injected platform channel validates runtime and channel pairing", () => {
  assert.throws(() => createInjectedPlatformResourceChannel({
    runtimeId: "mobile-runtime",
    runtimeKind: "mobile",
    platform: "android",
    channel: "pc_runtime",
    driver: { install() {}, verify() {}, rollback() {} },
  }), /does not match the runtime kind/);
  assert.throws(() => createInjectedPlatformResourceChannel({
    runtimeId: "pc-runtime",
    runtimeKind: "pc",
    platform: "android",
    channel: "pc_runtime",
    driver: { install() {}, verify() {}, rollback() {} },
  }), /does not match the runtime platform/);
});
