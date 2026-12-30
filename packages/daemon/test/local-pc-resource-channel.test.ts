import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  DeviceResourceArtifactTransferManager,
  DeviceResourceDeliveryManager,
  DeviceResourcePublisherKeyManager,
  DeviceResourceRegistry,
  DeviceLifecycleManager,
  DeviceRuntimeUpgradeManager,
  SqliteDeviceResourcePublisherKeyStore,
  deviceResourceArtifactDigestV1,
  deviceResourceManifestSigningBytesV1,
} from "@ling-stack/core";
import type { DeviceResourceDeliveryRecordV1, DeviceResourceManifestV1 } from "@ling-stack/contracts";
import { launchDeviceSupportDaemon } from "./fixtures/device-support-daemon.ts";
import { createLocalPcResourceChannel } from "../dist/index.js";

test("local PC resource channel installs, verifies, and rolls back a filesystem package", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-local-pc-resource-channel-"));
  t.after(async () => rm(root, { recursive: true, force: true }));

  const compatibility = { platform: "macos" as const, contractMajor: 1, deviceKind: "pc" as const };
  const binding = { runtimeId: "desktop-runtime", runtimeKind: "pc" as const, platform: "macos" as const, channel: "pc_runtime" as const };
  const baseArtifact = new TextEncoder().encode("base package");
  const nextArtifact = new TextEncoder().encode("next package");
  const base = manifest("rev-0", "0.9.0", baseArtifact);
  const next = manifest("rev-1", "1.0.0", nextArtifact);
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  registry.install({ manifest: base, compatibility, artifactDigest: base.digest });
  const transfer = new DeviceResourceArtifactTransferManager({ now: () => "2026-12-27T00:00:00.000Z" });
  transfer.begin({ transferId: "transfer-base", deliveryId: "delivery-base", artifactDigest: base.digest, totalBytes: baseArtifact.byteLength });
  transfer.append("transfer-base", 0, baseArtifact);
  transfer.complete("transfer-base");
  const manager = new DeviceResourceDeliveryManager({ registry, artifactTransferManager: transfer, now: () => "2026-12-27T00:00:00.000Z" });
  const channels = createLocalPcResourceChannel({ runtimeId: binding.runtimeId, runtimeKind: "pc", platform: "macos", rootDirectory: root });
  const executor = channels.get(binding.runtimeId, "pc");
  assert.ok(executor);
  manager.stage({ deliveryId: "delivery-base", manifest: base, compatibility, artifactDigest: base.digest, artifactTransferId: "transfer-base", binding });
  manager.verify("delivery-base");
  assert.equal((await manager.activateThroughChannel("delivery-base", executor)).state, "active");
  transfer.begin({ transferId: "transfer-1", deliveryId: "delivery-1", artifactDigest: next.digest, totalBytes: nextArtifact.byteLength });
  transfer.append("transfer-1", 0, nextArtifact);
  transfer.complete("transfer-1");
  manager.stage({ deliveryId: "delivery-1", manifest: next, compatibility, artifactDigest: next.digest, artifactTransferId: "transfer-1", binding });
  manager.verify("delivery-1");
  assert.equal((await manager.activateThroughChannel("delivery-1", executor)).state, "active");
  const artifactPath = join(root, binding.runtimeId, encodeURIComponent(next.resourceId), encodeURIComponent(next.revision), "artifact.bin");
  assert.deepEqual(await readFile(artifactPath), Buffer.from(nextArtifact));

  for (const [revision, bytes] of [[next, nextArtifact], [base, baseArtifact]] as const) {
    const id = "repeat-" + revision.revision;
    transfer.begin({ transferId: id, deliveryId: id, artifactDigest: revision.digest, totalBytes: bytes.byteLength });
    transfer.append(id, 0, bytes);
    transfer.complete(id);
    manager.stage({ deliveryId: id, manifest: revision, compatibility, artifactDigest: revision.digest, artifactTransferId: id, binding });
    manager.verify(id);
    const rejected = await manager.activateThroughChannel(id, executor);
    assert.equal(rejected.state, "failed");
    assert.match(rejected.failure!.message, /already active or reserved for rollback/);
    assert.deepEqual(await readFile(artifactPath), Buffer.from(nextArtifact));
  }

  const verification = await manager.verifyActiveThroughChannel("delivery-1", executor);
  assert.deepEqual(verification, {
    verified: true,
    runtimeId: binding.runtimeId,
    runtimeKind: "pc",
    resourceId: next.resourceId,
    revision: next.revision,
    artifactDigest: next.digest,
  });
  assert.equal((await manager.rollbackThroughChannel("delivery-1", executor)).state, "rolled_back");
  assert.equal((await manager.verifyActiveThroughChannel("delivery-base", executor)).verified, true);
  const activePointer = JSON.parse(await readFile(join(root, binding.runtimeId, encodeURIComponent(next.resourceId), "active.json"), "utf8")) as {
    revision: string;
    artifactDigest: string;
    previous?: unknown;
  };
  assert.equal(activePointer.revision, base.revision);
  assert.equal(activePointer.artifactDigest, base.digest);
  assert.equal(activePointer.previous, undefined);
  await assert.rejects(async () => await executor.verify({ delivery: manager.read("delivery-1")!, artifactBytes: nextArtifact }), /active pointer does not match/);
});

test("local PC resource channel rejects target or digest drift before writing", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-local-pc-resource-channel-"));
  t.after(async () => rm(root, { recursive: true, force: true }));
  const artifact = new TextEncoder().encode("artifact");
  const manifestValue = manifest("rev-1", "1.0.0", artifact);
  const compatibility = { platform: "linux" as const, contractMajor: 1, deviceKind: "pc" as const };
  const binding = { runtimeId: "desktop-runtime", runtimeKind: "pc" as const, platform: "linux" as const, channel: "pc_runtime" as const, targetId: "host-1" };
  const manager = new DeviceResourceDeliveryManager({ registry: new DeviceResourceRegistry({ verifySignature: () => true }) });
  manager.stage({ deliveryId: "delivery-1", manifest: manifestValue, compatibility, artifactDigest: manifestValue.digest, binding });
  manager.verify("delivery-1");
  const executor = createLocalPcResourceChannel({ runtimeId: binding.runtimeId, runtimeKind: "pc", platform: "linux", rootDirectory: root, targetId: binding.targetId }).get(binding.runtimeId, "pc");
  assert.ok(executor);
  const delivery = manager.read("delivery-1")!;
  await assert.rejects(async () => await executor.activate({ delivery: { ...delivery, binding: { ...binding, targetId: "host-2" } }, artifactBytes: artifact }), /binding does not match/);
  await assert.rejects(async () => await executor.activate({ delivery, artifactBytes: new TextEncoder().encode("tampered") }), /artifact digest does not match/);
  await assert.rejects(() => access(join(root, binding.runtimeId)));
});

test("local PC package channel preserves Linux and Windows platform bindings", async t => {
  for (const platform of ["linux", "windows"] as const) {
    const root = await mkdtemp(join(tmpdir(), "ling-local-pc-platform-channel-"));
    t.after(async () => rm(root, { recursive: true, force: true }));
    const artifact = new TextEncoder().encode(platform + " package");
    const resource = manifest("rev-1", "1.0.0", artifact);
    const compatibility = { platform, contractMajor: 1 as const, deviceKind: "pc" as const };
    const binding = { runtimeId: platform + "-desktop-runtime", runtimeKind: "pc" as const, platform, channel: "pc_runtime" as const };
    const transfer = new DeviceResourceArtifactTransferManager({ now: () => "2026-12-27T00:00:00.000Z" });
    transfer.begin({ transferId: platform + "-transfer", deliveryId: platform + "-delivery", artifactDigest: resource.digest, totalBytes: artifact.byteLength });
    transfer.append(platform + "-transfer", 0, artifact);
    transfer.complete(platform + "-transfer");
    const manager = new DeviceResourceDeliveryManager({
      registry: new DeviceResourceRegistry({ verifySignature: () => true }),
      artifactTransferManager: transfer,
    });
    manager.stage({
      deliveryId: platform + "-delivery",
      manifest: resource,
      compatibility,
      artifactDigest: resource.digest,
      artifactTransferId: platform + "-transfer",
      binding,
    });
    manager.verify(platform + "-delivery");
    const executor = createLocalPcResourceChannel({
      runtimeId: binding.runtimeId,
      runtimeKind: "pc",
      platform,
      rootDirectory: root,
    }).get(binding.runtimeId, "pc");
    assert.ok(executor);
    const delivery = manager.read(platform + "-delivery")!;
    assert.equal((await manager.activateThroughChannel(delivery.deliveryId, executor)).state, "active");
    const verification = await manager.verifyActiveThroughChannel(delivery.deliveryId, executor);
    assert.equal(verification.verified, true);
    assert.equal(verification.runtimeId, binding.runtimeId);
    assert.equal(verification.runtimeKind, "pc");
    assert.equal(verification.revision, resource.revision);
    assert.deepEqual(
      new Uint8Array(await readFile(join(root, binding.runtimeId, encodeURIComponent(resource.resourceId), encodeURIComponent(resource.revision), "artifact.bin"))),
      artifact,
    );
  }
});

test("local PC resource channel composes the durable runtime upgrade target", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-local-pc-runtime-upgrade-"));
  t.after(async () => rm(root, { recursive: true, force: true }));
  const now = "2026-12-29T00:00:00.000Z";
  const compatibility = { platform: "macos" as const, contractMajor: 1, deviceKind: "pc" as const };
  const binding = { runtimeId: "desktop-runtime", runtimeKind: "pc" as const, platform: "macos" as const, channel: "pc_runtime" as const };
  const sourceBytes = new TextEncoder().encode("pc source runtime");
  const targetBytes = new TextEncoder().encode("pc target runtime");
  const sourceManifest = manifest("r1", "1.0.0", sourceBytes);
  const targetManifest = manifest("r2", "2.0.0", targetBytes);
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  const transfers = new DeviceResourceArtifactTransferManager({ now: () => now });
  const deliveries = new DeviceResourceDeliveryManager({ registry, artifactTransferManager: transfers, now: () => now });
  const stage = (id: string, transferId: string, resource: DeviceResourceManifestV1, bytes: Uint8Array) => {
    transfers.begin({ transferId, deliveryId: id, artifactDigest: resource.digest, totalBytes: bytes.byteLength });
    transfers.append(transferId, 0, bytes);
    transfers.complete(transferId);
    deliveries.stage({ deliveryId: id, manifest: resource, compatibility, artifactDigest: resource.digest, artifactTransferId: transferId, binding });
    deliveries.verify(id);
  };
  stage("pc-source", "pc-source-transfer", sourceManifest, sourceBytes);
  stage("pc-target", "pc-target-transfer", targetManifest, targetBytes);
  const lifecycle = new DeviceLifecycleManager({ now: () => now });
  lifecycle.enroll({
    schemaVersion: "1.0", deviceId: binding.runtimeId, kind: "pc", lifecycleState: "active", lifecycleRevision: "1",
    ownership: { ownerScope: "owner:pc", revision: "owner-1", changedAt: now, changedBy: "owner:pc" }, accessGrants: [],
    credential: { credentialId: "credential", revision: "credential-1", fingerprint: "fingerprint", issuedAt: now },
    profile: { profileId: sourceManifest.resourceId, revision: sourceManifest.revision, adapterId: "pc.adapter", adapterVersion: sourceManifest.version },
    health: { state: "healthy", observedAt: now, quality: "good", runtimeVersion: sourceManifest.version, adapterVersion: sourceManifest.version, compatibilityKey: "pc:macos" }, enrolledAt: now,
  });
  const channel = createLocalPcResourceChannel({ runtimeId: binding.runtimeId, runtimeKind: "pc", platform: "macos", rootDirectory: root,
    healthCommand: process.execPath, healthArguments: ["-e", healthyPcProbe()],
  }, deliveries, lifecycle);
  const executor = channel.get(binding.runtimeId, "pc", "adapter");
  assert.ok(executor);
  await deliveries.activateThroughChannel("pc-source", executor);
  await deliveries.activateThroughChannel("pc-target", executor);
  const upgrade = channel.upgrades?.get(binding.runtimeId, "pc", "adapter");
  assert.ok(upgrade);
  const manager = new DeviceRuntimeUpgradeManager({
    lifecycle,
    now: () => now,
    resourceDelivery: { read: id => deliveries.readActive(id) },
    createUpgradeId: () => "pc-runtime-upgrade",
  });
  const planned = manager.plan({
    ownerScope: "owner:pc", deviceId: binding.runtimeId, expectedLifecycleRevision: "1",
    targetProfile: { profileId: targetManifest.resourceId, revision: targetManifest.revision, adapterId: "pc.adapter", adapterVersion: targetManifest.version },
    targetRuntimeVersion: targetManifest.version, resourceDeliveryId: "pc-target",
    binding: { runtimeId: binding.runtimeId, runtimeKind: "pc", routeRevision: targetManifest.digest },
  });
  const completed = await manager.execute(planned.upgradeId, upgrade);
  assert.equal(completed.state, "completed", completed.failure?.message ?? "runtime upgrade did not complete");
  assert.equal(lifecycle.get(binding.runtimeId).profile.revision, "r2");
  const rolledBack = await manager.rollback(planned.upgradeId, upgrade);
  assert.equal(rolledBack.state, "rolled_back", rolledBack.failure?.message ?? "runtime rollback did not complete");
  assert.equal(lifecycle.get(binding.runtimeId).profile.revision, "r1");
});

test("local PC upgrade rejects an artifact changed as the final health process exits", async t => {
  const { manager, target, upgrade, lifecycle } = await createPcHealthFixture(t, healthyPcProbe(`
    const fs = require("node:fs");
    const marker = request.artifactPath + ".probed";
    if (fs.existsSync(marker)) fs.writeFileSync(request.artifactPath, "changed after apply");
    else fs.writeFileSync(marker, "applied");
  `));
  const result = await manager.execute(upgrade.upgradeId, target);
  assert.equal(result.state, "failed");
  assert.equal(result.failure?.code, "verification_failed");
  assert.match(result.failure!.message, /runtime artifact readback digest does not match/);
  assert.equal(lifecycle.get(upgrade.deviceId).profile.revision, upgrade.sourceProfile.revision);
});

test("local PC rollback stays unknown if the active pointer changes as the source health process exits", async t => {
  const { manager, target, upgrade, lifecycle } = await createPcHealthFixture(t, healthyPcProbe(`
    if (request.revision === "health-r1") {
      const fs = require("node:fs");
      const pointer = JSON.parse(fs.readFileSync("active.json", "utf8"));
      fs.writeFileSync("active.json", JSON.stringify({ ...pointer, deliveryId: "other-delivery" }));
    }
  `));
  assert.equal((await manager.execute(upgrade.upgradeId, target)).state, "completed");
  const result = await manager.rollback(upgrade.upgradeId, target);
  assert.equal(result.state, "unknown");
  assert.match(result.failure!.message, /active pointer does not match/);
  assert.equal(lifecycle.get(upgrade.deviceId).profile.revision, upgrade.targetProfile.revision);
});

test("local PC health process reports the exit code without disclosing stderr", async t => {
  const fixture = await createPcHealthFixture(t, "process.stderr.write('private-probe-token'); process.exitCode = 7;");
  await assert.rejects(
    async () => fixture.target.verify({ upgrade: fixture.upgrade }),
    { message: "local PC health process exited with 7" },
  );
});

test("local PC health process limits stderr even when its contents are discarded", async t => {
  const fixture = await createPcHealthFixture(t, "process.stderr.write('x'.repeat(16 * 1024 + 1));");
  await assert.rejects(
    async () => fixture.target.verify({ upgrade: fixture.upgrade }),
    /health process output exceeds the limit/,
  );
});

test("local PC health process is bounded by its timeout", async t => {
  const fixture = await createPcHealthFixture(t, "setTimeout(() => {}, 1000);", 100);
  await assert.rejects(
    async () => fixture.target.verify({ upgrade: fixture.upgrade }),
    /health process exited with SIGKILL/,
  );
});

test("local PC health process rejects unrelated stdout", async t => {
  const fixture = await createPcHealthFixture(t, [
    "let input = '';",
    "process.stdin.setEncoding('utf8');",
    "process.stdin.on('data', chunk => input += chunk);",
    "process.stdin.on('end', () => {",
    "const request = JSON.parse(input);",
    "process.stdout.write('unrelated output\\n');",
    "process.stdout.write(JSON.stringify({ runtimeId: request.runtimeId, health: { state: 'healthy', observedAt: new Date().toISOString(), quality: 'good', runtimeVersion: request.runtimeVersion, adapterVersion: request.runtimeVersion, compatibilityKey: 'pc:' + request.platform } }));",
    "});",
  ].join(""));
  await assert.rejects(
    async () => fixture.target.verify({ upgrade: fixture.upgrade }),
    /health process returned invalid JSON/,
  );
});

test("default Daemon composes the local PC resource channel from its startup config", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-daemon-local-pc-resource-channel-"));
  const workspace = join(root, "workspace");
  const storage = join(root, "state", "device-support");
  await mkdir(workspace, { recursive: true });
  const publisherStore = new SqliteDeviceResourcePublisherKeyStore({ databasePath: join(storage, "device-resource-publisher-keys.sqlite") });
  const publisher = new DeviceResourcePublisherKeyManager({ store: publisherStore });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  publisher.register({ publisherId: "pc-publisher", keyId: "pc-key", publicKey });
  const token = randomUUID();
  const channel = { runtimeId: "pc-runtime", runtimeKind: "pc" as const, platform: "macos" as const, rootDirectory: join(root, "packages") };
  let child = launchDeviceSupportDaemon(root, workspace, token, {
    LING_STACK_LOCAL_PC_RESOURCE_CHANNEL_CONFIG: JSON.stringify(channel),
  });
  t.after(async () => {
    await child.kill();
    publisherStore.close();
    await rm(root, { recursive: true, force: true });
  });
  const endpoint = await child.endpoint();
  const request = (path: string, method: string, body?: unknown) => fetch(endpoint + path, {
    method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const post = async (path: string, status: number, body?: unknown) => {
    const response = await request(path, "POST", body);
    const json = await response.json();
    assert.equal(response.status, status, JSON.stringify(json));
    return json as { delivery: DeviceResourceDeliveryRecordV1 };
  };
  const bytes = Buffer.from("default daemon local PC package");
  const digest = deviceResourceArtifactDigestV1(bytes);
  const draft: DeviceResourceManifestV1 = {
    schemaVersion: "1.0", resourceId: "adapter.pc.local", revision: "r1", kind: "adapter", version: "1.0.0",
    contractMajor: 1, publisherId: "pc-publisher", digest,
    signature: { algorithm: "ed25519", keyId: "pc-key", value: "unsigned" },
    license: { spdxId: "Apache-2.0" }, platforms: ["macos"], deviceKinds: ["pc"], requiredPermissions: [], dependencies: [],
    createdAt: new Date().toISOString(),
  };
  const manifest = { ...draft, signature: { ...draft.signature, value: "ed25519:" + sign(null, deviceResourceManifestSigningBytesV1(draft), privateKey).toString("base64") } };
  await post("/resources/artifacts/begin", 201, { transferId: "pc-transfer", deliveryId: "pc-delivery", artifactDigest: digest, totalBytes: bytes.length });
  await post("/resources/artifacts/pc-transfer/chunk", 200, { offset: 0, bytesBase64: bytes.toString("base64") });
  await post("/resources/artifacts/pc-transfer/complete", 200);
  const binding = { runtimeId: channel.runtimeId, runtimeKind: "pc" as const, channel: "pc_runtime" as const, platform: "macos" as const };
  await post("/resources/deliveries/stage", 201, { deliveryId: "pc-delivery", artifactTransferId: "pc-transfer", manifest,
    artifactDigest: digest, compatibility: { platform: "macos", contractMajor: 1, deviceKind: "pc" }, binding });
  assert.equal((await post("/resources/deliveries/pc-delivery/verify", 200)).delivery.state, "verified");
  // A pc_runtime adapter must use its native package channel even through the
  // canonical activate route. The route must not fall back to catalog-only
  // activation, which would report active without installing the artifact.
  assert.equal((await post("/resources/deliveries/pc-delivery/activate", 200)).delivery.state, "active");
  assert.deepEqual(await readFile(join(channel.rootDirectory, channel.runtimeId, encodeURIComponent(manifest.resourceId), encodeURIComponent(manifest.revision), "artifact.bin")), bytes);

  const nextBytes = Buffer.from("default daemon local PC package revision 2");
  const nextDigest = deviceResourceArtifactDigestV1(nextBytes);
  const nextDraft = { ...draft, revision: "r2", version: "1.1.0", digest: nextDigest };
  const nextManifest = { ...nextDraft, signature: { ...nextDraft.signature,
    value: "ed25519:" + sign(null, deviceResourceManifestSigningBytesV1(nextDraft), privateKey).toString("base64") } };
  await post("/resources/artifacts/begin", 201, { transferId: "pc-transfer-2", deliveryId: "pc-delivery-2", artifactDigest: nextDigest, totalBytes: nextBytes.length });
  await post("/resources/artifacts/pc-transfer-2/chunk", 200, { offset: 0, bytesBase64: nextBytes.toString("base64") });
  await post("/resources/artifacts/pc-transfer-2/complete", 200);
  await post("/resources/deliveries/stage", 201, { deliveryId: "pc-delivery-2", artifactTransferId: "pc-transfer-2", manifest: nextManifest,
    artifactDigest: nextDigest, compatibility: { platform: "macos", contractMajor: 1, deviceKind: "pc" }, binding });
  assert.equal((await post("/resources/deliveries/pc-delivery-2/verify", 200)).delivery.state, "verified");
  assert.equal((await post("/resources/deliveries/pc-delivery-2/activate", 200)).delivery.state, "active");
  assert.deepEqual(await readFile(join(channel.rootDirectory, channel.runtimeId, encodeURIComponent(manifest.resourceId), encodeURIComponent(nextManifest.revision), "artifact.bin")), nextBytes);
  assert.equal((await post("/resources/deliveries/pc-delivery-2/rollback", 200)).delivery.state, "rolled_back");
  const activePointer = JSON.parse(await readFile(join(channel.rootDirectory, channel.runtimeId, encodeURIComponent(manifest.resourceId), "active.json"), "utf8")) as {
    deliveryId: string;
    resourceId: string;
    revision: string;
    artifactDigest: string;
    previous?: unknown;
  };
  assert.equal(activePointer.deliveryId, "pc-delivery");
  assert.equal(activePointer.resourceId, manifest.resourceId);
  assert.equal(activePointer.revision, manifest.revision);
  assert.equal(activePointer.artifactDigest, manifest.digest);
  assert.equal(activePointer.previous, undefined);
  assert.deepEqual(await readFile(join(channel.rootDirectory, channel.runtimeId, encodeURIComponent(manifest.resourceId), encodeURIComponent(manifest.revision), "artifact.bin")), bytes);
});

function manifest(revision: string, version: string, artifact: Uint8Array) {
  return {
    schemaVersion: "1.0" as const,
    resourceId: "adapter.desktop.local",
    revision,
    kind: "adapter" as const,
    version,
    contractMajor: 1 as const,
    publisherId: "ling-test",
    digest: deviceResourceArtifactDigestV1(artifact),
    signature: { algorithm: "ed25519" as const, keyId: "test-key", value: "signature" },
    license: { spdxId: "Apache-2.0" },
    platforms: ["macos" as const, "linux" as const, "windows" as const],
    deviceKinds: ["pc" as const],
    requiredPermissions: [],
    dependencies: [],
    createdAt: "2026-12-27T00:00:00.000Z",
  };
}

function healthyPcProbe(onExit = "") {
  return `
    let input = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", chunk => input += chunk);
    process.stdin.on("end", () => {
      const request = JSON.parse(input);
      process.on("exit", () => { ${onExit} });
      process.stdout.write(JSON.stringify({
        runtimeId: request.runtimeId,
        health: {
          state: "healthy", observedAt: "2026-12-29T00:00:00.000Z", quality: "good",
          runtimeVersion: request.runtimeVersion, adapterVersion: request.runtimeVersion,
          compatibilityKey: "pc:" + request.platform
        }
      }));
    });
  `;
}

async function createPcHealthFixture(
  t: import("node:test").TestContext,
  healthScript: string,
  healthTimeoutMs?: number,
) {
  const root = await mkdtemp(join(tmpdir(), "ling-local-pc-health-process-"));
  t.after(async () => rm(root, { recursive: true, force: true }));
  const now = "2026-12-29T00:00:00.000Z";
  const compatibility = { platform: "macos" as const, contractMajor: 1, deviceKind: "pc" as const };
  const binding = { runtimeId: "health-pc-runtime", runtimeKind: "pc" as const, platform: "macos" as const, channel: "pc_runtime" as const };
  const sourceBytes = new TextEncoder().encode("health source runtime");
  const targetBytes = new TextEncoder().encode("health target runtime");
  const sourceManifest = manifest("health-r1", "1.0.0", sourceBytes);
  const targetManifest = manifest("health-r2", "2.0.0", targetBytes);
  const registry = new DeviceResourceRegistry({ verifySignature: () => true });
  const transfers = new DeviceResourceArtifactTransferManager({ now: () => now });
  const deliveries = new DeviceResourceDeliveryManager({ registry, artifactTransferManager: transfers, now: () => now });
  const stage = (id: string, transferId: string, resource: DeviceResourceManifestV1, bytes: Uint8Array) => {
    transfers.begin({ transferId, deliveryId: id, artifactDigest: resource.digest, totalBytes: bytes.byteLength });
    transfers.append(transferId, 0, bytes);
    transfers.complete(transferId);
    deliveries.stage({ deliveryId: id, manifest: resource, compatibility, artifactDigest: resource.digest, artifactTransferId: transferId, binding });
    deliveries.verify(id);
  };
  stage("health-source", "health-source-transfer", sourceManifest, sourceBytes);
  stage("health-target", "health-target-transfer", targetManifest, targetBytes);
  const lifecycle = new DeviceLifecycleManager({ now: () => now });
  lifecycle.enroll({
    schemaVersion: "1.0", deviceId: binding.runtimeId, kind: "pc", lifecycleState: "active", lifecycleRevision: "1",
    ownership: { ownerScope: "owner:health", revision: "owner-1", changedAt: now, changedBy: "owner:health" }, accessGrants: [],
    credential: { credentialId: "credential", revision: "credential-1", fingerprint: "fingerprint", issuedAt: now },
    profile: { profileId: sourceManifest.resourceId, revision: sourceManifest.revision, adapterId: "pc.adapter", adapterVersion: sourceManifest.version },
    health: { state: "healthy", observedAt: now, quality: "good", runtimeVersion: sourceManifest.version, adapterVersion: sourceManifest.version, compatibilityKey: "pc:macos" }, enrolledAt: now,
  });
  const channel = createLocalPcResourceChannel({
    runtimeId: binding.runtimeId,
    runtimeKind: "pc",
    platform: "macos",
    rootDirectory: root,
    healthCommand: process.execPath,
    healthArguments: ["-e", healthScript],
    ...(healthTimeoutMs === undefined ? {} : { healthTimeoutMs }),
  }, deliveries, lifecycle);
  const executor = channel.get(binding.runtimeId, "pc", "adapter");
  assert.ok(executor);
  await deliveries.activateThroughChannel("health-source", executor);
  await deliveries.activateThroughChannel("health-target", executor);
  const upgradeTarget = channel.upgrades?.get(binding.runtimeId, "pc", "adapter");
  assert.ok(upgradeTarget);
  const manager = new DeviceRuntimeUpgradeManager({
    lifecycle,
    now: () => now,
    resourceDelivery: { read: id => deliveries.readActive(id) },
    createUpgradeId: () => "health-process-upgrade",
  });
  const upgrade = manager.plan({
    ownerScope: "owner:health", deviceId: binding.runtimeId, expectedLifecycleRevision: "1",
    targetProfile: { profileId: targetManifest.resourceId, revision: targetManifest.revision, adapterId: "pc.adapter", adapterVersion: targetManifest.version },
    targetRuntimeVersion: targetManifest.version, resourceDeliveryId: "health-target",
    binding: { runtimeId: binding.runtimeId, runtimeKind: "pc", routeRevision: targetManifest.digest },
  });
  return { target: upgradeTarget, upgrade, manager, lifecycle };
}
