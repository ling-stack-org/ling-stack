import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID, sign, type KeyObject } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { strToU8, unzipSync, zipSync } from "fflate";

import { EDGE_RUNTIME_NATIVE_TOOLCHAIN } from "../scripts/build-edge-runtime-native-release.mjs";
import { createLocalEdgeNativePackageChannel } from "../dist/features/device-support/local-edge-native-package-channel.js";
import { DeviceResourcePublisherKeyManager, SqliteDeviceResourcePublisherKeyStore,
  DeviceResourceArtifactTransferManager, DeviceResourceDeliveryManager, DeviceResourceRegistry,
  DeviceRuntimeUpgradeManager, DeviceLifecycleManager, SqliteEdgeRuntimeStore,
  deviceResourceArtifactDigestV1, deviceResourceManifestSigningBytesV1, verifyDeviceResourceManifestSignatureV1 } from "@ling-stack/core";
import type { DeviceResourceDeliveryRecordV1 } from "@ling-stack/contracts";
import { launchDeviceSupportDaemon } from "./fixtures/device-support-daemon.ts";

const binding = {
  runtimeId: "edge-native-test",
  runtimeKind: "edge" as const,
  platform: "macos" as const,
  channel: "edge_runtime" as const,
};

const dependency = "node/node_modules/adapter/node_modules/codec/index.js";

function packageBytes(
  version: string,
  signer?: { readonly privateKey: KeyObject; readonly keyId: string },
  probe?: { launcher: Uint8Array; modules: Record<string, Uint8Array>; packageVersion: string },
): Uint8Array {
  const files: Record<string, Uint8Array> = {
    "native/launcher": probe?.launcher ?? strToU8(`launcher-${version}`),
    "node/package.json": strToU8(JSON.stringify({ name: "@ling-stack/daemon", type: "module", version: probe?.packageVersion ?? version })),
    "node/dist/cli.js": strToU8(probe ? 'import { runEdgeRuntimeCli } from "./edge-runtime-cli.js"; await runEdgeRuntimeCli();' : `cli-${version}`),
    [dependency]: strToU8(`codec-${version}`),
    "node/node_modules/adapter/empty": new Uint8Array(),
    ...(probe?.modules ?? { "node/dist/edge-runtime-cli.js": strToU8(`edge-cli-${version}`) }),
  };
  const manifest: Record<string, unknown> = {
    schema: "ling.edge-runtime.native-release.v1",
    artifact: "ling-edge-runtime",
    version,
    target: probe && process.platform === "linux"
      ? { os: "linux", arch: process.arch, triple: process.arch === "x64" ? "x86_64-unknown-linux-gnu" : "aarch64-unknown-linux-gnu" }
      : { os: "darwin", arch: process.arch, triple: process.arch === "x64" ? "x86_64-apple-darwin" : "aarch64-apple-darwin" },
    runtime: {
      kind: "node",
      nativeBinary: true,
      launcher: "native/launcher",
      entrypoint: "node/dist/cli.js",
      module: "node/dist/edge-runtime-cli.js",
    },
    files: Object.keys(files).sort().map(path => ({
      path, size: files[path].byteLength, sha256: createSha256(files[path]),
    })),
    acceptance: { nativePackaging: true, distributionSignature: signer ? "ed25519" : "not_verified" },
  };
  if (signer) {
    manifest.signature = {
      algorithm: "ed25519",
      keyId: signer.keyId,
      value: `ed25519:${sign(null, signingBytes(manifest), signer.privateKey).toString("base64")}`,
    };
  }
  return zipSync({
    "manifest.json": strToU8(JSON.stringify(manifest)),
    ...files,
  }, { level: 0 });
}

async function probeLauncher(root: string): Promise<Uint8Array> {
  if (process.env.LING_EDGE_TEST_RUST_LAUNCHER !== "1") {
    return strToU8('#!/bin/sh\nexec "$2" "$4" edge-runtime run --native-package --config "$6"\n');
  }
  const manifest = fileURLToPath(new URL("../../../native/edge-runtime-launcher/Cargo.toml", import.meta.url));
  execFileSync("rustup", ["run", EDGE_RUNTIME_NATIVE_TOOLCHAIN, "cargo", "build", "--offline", "--locked", "--release",
    "--manifest-path", manifest, "--target-dir", join(root, "build")], { timeout: 60_000 });
  return readFile(join(root, "build", "release", "ling-edge-runtime-launcher"));
}

function delivery(version: string, bytes: Uint8Array) {
  const artifactDigest = deviceResourceArtifactDigestV1(bytes);
  return {
    schemaVersion: "1.0" as const,
    deliveryId: `delivery-${version}`,
    resourceId: "ling.edge.runtime",
    revision: version,
    artifactDigest,
    manifest: {
      schemaVersion: "1.0" as const,
      resourceId: "ling.edge.runtime",
      revision: version,
      kind: "edge_package" as const,
      version: `1.0.${version.slice(-1)}`,
      contractMajor: 1 as const,
      publisherId: "ling-test",
      digest: artifactDigest,
      signature: { algorithm: "ed25519" as const, keyId: "test-key", value: "ed25519:test" },
      license: { spdxId: "Apache-2.0" },
      platforms: ["macos" as const],
      deviceKinds: ["linux" as const],
      requiredPermissions: [],
      dependencies: [],
      createdAt: "2026-12-27T00:00:00.000Z",
    },
    compatibility: { platform: "macos" as const, contractMajor: 1, deviceKind: "linux" as const },
    binding,
    state: "verified" as const,
    attempt: 1,
    createdAt: "2026-12-27T00:00:00.000Z",
    updatedAt: "2026-12-27T00:00:00.000Z",
  };
}

test("local Edge native package channel atomically installs, verifies, and rolls back", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-native-channel-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const channel = createLocalEdgeNativePackageChannel({ runtimeId: binding.runtimeId, runtimeKind: binding.runtimeKind, platform: binding.platform, rootDirectory: root });
  const executor = channel.get(binding.runtimeId, "edge");
  assert.ok(executor);

  const firstBytes = packageBytes("1");
  const first = delivery("rev-1", firstBytes);
  await executor.activate({ delivery: first, artifactBytes: firstBytes });
  assert.deepEqual(await executor.verify({ delivery: first, artifactBytes: firstBytes }), {
    verified: true, runtimeId: binding.runtimeId, runtimeKind: "edge", resourceId: first.resourceId,
    revision: "rev-1", artifactDigest: first.artifactDigest,
  });

  const secondBytes = packageBytes("2");
  const second = delivery("rev-2", secondBytes);
  await executor.activate({ delivery: second, artifactBytes: secondBytes });
  await executor.rollback({ delivery: second, artifactBytes: secondBytes });
  assert.deepEqual(await executor.verify({ delivery: first, artifactBytes: firstBytes }), {
    verified: true, runtimeId: binding.runtimeId, runtimeKind: "edge", resourceId: first.resourceId,
    revision: "rev-1", artifactDigest: first.artifactDigest,
  });
  assert.equal((await readFile(join(root, binding.runtimeId, first.resourceId, "active.json"), "utf8")).includes('"revision":"rev-1"'), true);
  const manifestPath = join(root, binding.runtimeId, first.resourceId, first.revision, "manifest.json");
  await writeFile(manifestPath, unzipSync(secondBytes)["manifest.json"]!);
  await assert.rejects(async () => executor.verify({ delivery: first, artifactBytes: firstBytes }), /manifest differs/);
});

test("native Edge channel composes lifecycle upgrade, health readback, and rollback", {
  skip: process.platform !== "darwin" && process.platform !== "linux" && "requires the Unix Edge launcher",
}, async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-native-lifecycle-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const runtimeId = "edge-native-lifecycle-test";
  const ownerScope = "owner:native";
  const platform = process.platform === "linux" ? "linux" : "macos";
  const now = "2026-01-01T00:00:00.000Z";
  const configPath = join(root, "edge.json");
  const databasePath = join(root, "edge.sqlite");
  const config = JSON.stringify({
    schemaVersion: "1.0", databasePath,
    identity: { runtimeId, ownerScope, kind: "linux_edge", publicKeyFingerprint: "native-fingerprint",
      contractMajor: 1, runtimeVersion: "0.0.0", runtimeEpoch: 1 },
    grant: { grantId: "grant", runtimeId, ownerScope, issuedAt: now, expiresAt: "2099-01-01T00:00:00.000Z",
      challengeNonce: "nonce", allowedTransports: ["local_process"] },
    proof: { runtimeId, publicKeyFingerprint: "native-fingerprint", challengeNonce: "nonce", verifiedAt: now },
    bindings: [{ bindingId: "binding", runtimeId, deviceId: "bridge-device", transport: "local_process",
      channelRef: "local", protocolProfileId: "native", connectionRevision: "r1", active: false }],
    child: { command: process.execPath, args: ["-e", "process.stdin.resume()"] },
  });
  await writeFile(configPath, config);
  // Exercise the built Edge CLI against workspace dependencies without deploying another copy per revision.
  await symlink(fileURLToPath(new URL("../node_modules", import.meta.url)), join(root, "node_modules"), "dir");
  const launcher = await probeLauncher(root);
  const modules: Record<string, Uint8Array> = {};
  for (const path of ["edge-runtime-cli.js", "features/device-support/device-event-peer-sender.js", "features/device-support/edge-restart-report.js", "features/device-support/private-device-file.js"]) {
    modules["node/dist/" + path] = await readFile(new URL("../dist/" + path, import.meta.url));
  }
  function installedVersion() {
    const store = new SqliteEdgeRuntimeStore({ databasePath });
    try { return store.read(runtimeId)?.identity.runtimeVersion; }
    finally { store.close(); }
  }

  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const keyId = "test-key";
  const registry = new DeviceResourceRegistry({
    verifySignature: manifest => verifyDeviceResourceManifestSignatureV1(manifest, id => id === keyId ? publicKey : undefined),
  });
  const transfers = new DeviceResourceArtifactTransferManager({ now: () => now });
  const deliveries = new DeviceResourceDeliveryManager({ registry, artifactTransferManager: transfers, now: () => now });
  const stage = (revision: string, version: string, packageVersion = version) => {
    const bytes = packageBytes(version, { privateKey, keyId }, { launcher, modules, packageVersion });
    const { deliveryId, artifactDigest, manifest, compatibility } = delivery(revision, bytes);
    const transferId = `transfer-${revision}`;
    transfers.begin({ transferId, deliveryId, artifactDigest, totalBytes: bytes.byteLength });
    for (let offset = 0; offset < bytes.byteLength; offset += 65536) {
      transfers.append(transferId, offset, bytes.subarray(offset, offset + 65536));
    }
    transfers.complete(transferId);
    const resource = { ...manifest, version, platforms: [platform] } as const;
    const signature = { ...resource.signature, value: "ed25519:" + sign(null,
      deviceResourceManifestSigningBytesV1(resource), privateKey).toString("base64") };
    deliveries.stage({ deliveryId, artifactTransferId: transferId, artifactDigest,
      binding: { ...binding, runtimeId, platform }, compatibility: { ...compatibility, platform },
      manifest: { ...resource, signature } });
    return deliveries.verify(deliveryId);
  };
  const lifecycle = new DeviceLifecycleManager({ now: () => now });
  const channel = createLocalEdgeNativePackageChannel({ runtimeId, runtimeKind: "edge", platform, rootDirectory: root,
    publisherKeyId: keyId, publisherPublicKey: publicKey.export({ type: "spki", format: "pem" }).toString(),
    configPath, nodeCommand: process.execPath }, deliveries, lifecycle);
  const executor = channel.get(runtimeId, "edge", "edge_package");
  assert.ok(executor);
  const source = stage("r1", "1.0.0");
  const sourceActivation = await deliveries.activateThroughChannel(source.deliveryId, executor);
  assert.equal(sourceActivation.state, "active", sourceActivation.failure?.message ?? "source activation");
  assert.equal(installedVersion(), "1.0.0");
  const target = stage("r2", "2.0.0");
  const targetActivation = await deliveries.activateThroughChannel(target.deliveryId, executor);
  assert.equal(targetActivation.state, "active", targetActivation.failure?.message ?? "target activation");
  assert.equal(installedVersion(), "2.0.0");
  const targetDependency = join(root, runtimeId, target.resourceId, target.revision, dependency);
  await writeFile(targetDependency, "codec-2.0.1");
  await assert.rejects(deliveries.verifyActiveThroughChannel(target.deliveryId, executor), /file digest mismatch/);
  await writeFile(targetDependency, "codec-2.0.0");
  lifecycle.enroll({ schemaVersion: "1.0", deviceId: runtimeId, kind: "hardware", lifecycleState: "active", lifecycleRevision: "1",
    ownership: { ownerScope, revision: "owner-1", changedAt: now, changedBy: ownerScope }, accessGrants: [],
    credential: { credentialId: "credential", revision: "credential-1", fingerprint: "native-fingerprint", issuedAt: now },
    profile: { profileId: target.resourceId, revision: source.revision, adapterId: "ling-edge-runtime", adapterVersion: source.manifest.version },
    health: { state: "healthy", observedAt: now, quality: "good", runtimeVersion: source.manifest.version, adapterVersion: source.manifest.version, compatibilityKey: "native" }, enrolledAt: now });
  const manager = new DeviceRuntimeUpgradeManager({ lifecycle, now: () => now,
    resourceDelivery: { read: id => deliveries.readActive(id) }, createUpgradeId: () => "native-lifecycle-upgrade" });
  const planned = manager.plan({ ownerScope, deviceId: runtimeId, expectedLifecycleRevision: "1",
    targetProfile: { profileId: target.resourceId, revision: target.revision, adapterId: "ling-edge-runtime", adapterVersion: target.manifest.version },
    targetRuntimeVersion: target.manifest.version, resourceDeliveryId: target.deliveryId,
    binding: { runtimeId, runtimeKind: "edge", routeRevision: target.artifactDigest } });
  const upgrade = channel.upgrades?.get(runtimeId, "edge", "edge_package");
  assert.ok(upgrade);
  const completed = await manager.execute(planned.upgradeId, upgrade);
  assert.equal(completed.state, "completed", completed.failure?.message ?? "lifecycle upgrade");
  assert.equal(completed.verification?.runtimeVersion, "2.0.0");
  assert.equal(lifecycle.get(runtimeId).profile.revision, "r2");
  const rollback = await manager.rollback(planned.upgradeId, upgrade);
  assert.equal(rollback.state, "rolled_back", rollback.failure?.message ?? "lifecycle rollback");
  assert.equal(lifecycle.get(runtimeId).health.runtimeVersion, "1.0.0");
  assert.equal(deliveries.readActive(source.deliveryId)?.artifactDigest, source.artifactDigest);
  assert.equal(deliveries.readActive(target.deliveryId), undefined);
  assert.equal(lifecycle.get(runtimeId).profile.revision, "r1");
  assert.equal(installedVersion(), "1.0.0");
  assert.equal(await readFile(configPath, "utf8"), config);
  const drift = stage("r3", "3.0.0", "2.0.0");
  const failed = await deliveries.activateThroughChannel(drift.deliveryId, executor);
  assert.equal(failed.state, "failed");
  assert.match(failed.failure!.message, /version differs/);
  assert.equal(deliveries.readActive(source.deliveryId)?.revision, "r1");
  assert.equal(installedVersion(), "1.0.0");
  await deliveries.verifyActiveThroughChannel(source.deliveryId, executor);
  assert.equal(installedVersion(), "1.0.0");
});

test("native Edge activation and rollback check every dependency before switching the active pointer", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-native-dependencies-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const channel = createLocalEdgeNativePackageChannel({
    runtimeId: binding.runtimeId, runtimeKind: binding.runtimeKind, platform: binding.platform, rootDirectory: root,
    publisherPublicKey: publicKey.export({ type: "spki", format: "pem" }).toString(), publisherKeyId: "publisher-key",
  });
  const executor = channel.get(binding.runtimeId, "edge", "edge_package")!;
  const bytes = packageBytes("1", { privateKey, keyId: "publisher-key" });
  const first = { delivery: delivery("rev-1", bytes), artifactBytes: bytes };
  await executor.activate(first);
  const directory = join(root, binding.runtimeId, first.delivery.resourceId);
  const pointer = join(directory, "active.json");
  const original = await readFile(pointer);
  const secondBytes = packageBytes("2", { privateKey, keyId: "publisher-key" });
  const extra = "node/node_modules/adapter/preload.js";
  for (const action of ["extra", "missing", "drift"]) {
    const archive = unzipSync(secondBytes);
    if (action === "extra") archive[extra] = strToU8("extra");
    else if (action === "missing") delete archive[dependency];
    else archive[dependency] = strToU8("codec-3");
    const artifactBytes = zipSync(archive);
    await assert.rejects(async () => executor.activate({ delivery: delivery("rev-2", artifactBytes), artifactBytes }),
      /file set mismatch|file digest mismatch/);
    assert.deepEqual(await readFile(pointer), original);
  }
  const second = { delivery: delivery("rev-2", secondBytes), artifactBytes: secondBytes };
  await executor.activate(second);
  const active = await readFile(pointer);
  const previous = join(directory, first.delivery.revision);
  const nested = join(previous, dependency);
  const rejectRollback = async (expected: RegExp) => {
    await assert.rejects(async () => executor.rollback(second), expected);
    assert.deepEqual(await readFile(pointer), active);
  };
  await writeFile(join(previous, extra), "extra");
  await rejectRollback(/unexpected installed/);
  await assert.rejects(async () => executor.abortActivation!(second), /unexpected installed/);
  assert.deepEqual(await readFile(pointer), active);
  await rm(join(previous, extra));
  await writeFile(join(previous, "manifest.json"), unzipSync(secondBytes)["manifest.json"]);
  await rejectRollback(/manifest differs from its active pointer/);
  await writeFile(join(previous, "manifest.json"), unzipSync(bytes)["manifest.json"]);
  await writeFile(nested, "codec-3");
  await rejectRollback(/file digest mismatch/);
  await rm(nested);
  await rejectRollback(/file set mismatch/);
  await symlink(join(directory, second.delivery.revision, dependency), nested);
  await rejectRollback(/invalid installed/);
  await rm(nested);
  await writeFile(nested, "codec-1");
  await executor.rollback(second);
  assert.equal((await executor.verify(first)).verified, true);
});

test("failed Edge deliveries preserve the active package and rollback target", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-native-abort-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const channel = createLocalEdgeNativePackageChannel({
    runtimeId: binding.runtimeId, runtimeKind: binding.runtimeKind, platform: binding.platform, rootDirectory: root,
  });
  assert.equal(channel.get(binding.runtimeId, "edge", "profile"), undefined);
  const executor = channel.get(binding.runtimeId, "edge", "edge_package")!;
  const input = (revision: string, version: string) => {
    const artifactBytes = packageBytes(version);
    return { delivery: delivery(revision, artifactBytes), artifactBytes };
  };
  const first = input("rev-1", "1");
  const second = input("rev-2", "2");
  await executor.activate(first);
  await executor.activate(second);
  const directory = join(root, binding.runtimeId, second.delivery.resourceId);
  const active = await readFile(join(directory, "active.json"));
  for (const attempt of [second, input("rev-2", "other"), input("rev-1", "other")]) {
    const repeat = { ...attempt, delivery: { ...attempt.delivery, deliveryId: randomUUID() } };
    await assert.rejects(async () => executor.activate(repeat), /already active or reserved for rollback/);
    await executor.abortActivation!(repeat);
    assert.deepEqual(await readFile(join(directory, "active.json")), active);
    assert.equal((await executor.verify(second)).verified, true);
  }
  const third = input("rev-3", "3");
  await executor.activate(third);
  await executor.abortActivation!(third);
  assert.deepEqual(await readFile(join(directory, "active.json")), active);
  assert.deepEqual((await readdir(directory)).sort(), ["active.json", "rev-1", "rev-2"]);
  await executor.rollback(second);
  assert.equal((await executor.verify(first)).verified, true);
});

test("Daemon selects the native channel when one Edge also has a profile channel", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-native-daemon-"));
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  const store = new SqliteDeviceResourcePublisherKeyStore({
    databasePath: join(root, "state", "device-support", "device-resource-publisher-keys.sqlite"),
  });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  new DeviceResourcePublisherKeyManager({ store }).register({ publisherId: "ling-test", keyId: "test-key", publicKey });
  const token = randomUUID();
  const rootDirectory = join(root, "packages");
  const daemon = launchDeviceSupportDaemon(root, workspace, token, {
    LING_STACK_LOCAL_EDGE_PROFILE: JSON.stringify({ runtimeId: binding.runtimeId, ownerScope: "owner-1",
      publicKeyFingerprint: "edge-pin", runtimeEpoch: 1, allowedLicenseSpdxIds: ["Apache-2.0"] }),
    LING_STACK_EDGE_NATIVE_PACKAGE_CONFIG: JSON.stringify({ runtimeId: binding.runtimeId, runtimeKind: "edge",
      platform: binding.platform, rootDirectory }),
  });
  t.after(async () => { await daemon.kill(); store.close(); await rm(root, { recursive: true, force: true }); });
  const base = await daemon.endpoint();
  async function post(path: string, body?: unknown) {
    const response = await fetch(base + "/resources/" + path, {
      method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await response.json() as { delivery: DeviceResourceDeliveryRecordV1 };
    assert.ok(response.ok, JSON.stringify(json));
    return json.delivery;
  }
  for (const revision of ["1", "2"]) {
    const bytes = packageBytes(revision);
    const { manifest, deliveryId, compatibility, artifactDigest } = delivery(revision, bytes);
    const signature = { ...manifest.signature, value: "ed25519:" + sign(null,
      deviceResourceManifestSigningBytesV1(manifest), privateKey).toString("base64") };
    await post("artifacts/begin", { transferId: deliveryId, deliveryId, artifactDigest, totalBytes: bytes.byteLength });
    await post(`artifacts/${deliveryId}/chunk`, { offset: 0, bytesBase64: Buffer.from(bytes).toString("base64") });
    await post(`artifacts/${deliveryId}/complete`);
    await post("deliveries/stage", { deliveryId, artifactTransferId: deliveryId, compatibility, binding,
      artifactDigest, manifest: { ...manifest, signature } });
    assert.equal((await post(`deliveries/${deliveryId}/verify`)).state, "verified");
    const action = revision === "1" ? "channel-activate" : "activate";
    const result = await post(`deliveries/${deliveryId}/${action}`);
    assert.equal(result.state, "active", result.failure?.message ?? "Expected native package activation");
    const directory = join(rootDirectory, binding.runtimeId, manifest.resourceId);
    assert.equal(await readFile(join(directory, revision, "native", "launcher"), "utf8"), `launcher-${revision}`);
  }
  assert.equal((await post("deliveries/delivery-2/rollback")).state, "rolled_back");
  const pointer = JSON.parse(await readFile(join(rootDirectory, binding.runtimeId, "ling.edge.runtime", "active.json"), "utf8"));
  assert.equal(pointer.deliveryId, "delivery-1");
});

test("local Edge native package channel rejects target arch and triple drift", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-native-channel-target-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const channel = createLocalEdgeNativePackageChannel({ runtimeId: binding.runtimeId, runtimeKind: binding.runtimeKind, platform: binding.platform, rootDirectory: root });
  const executor = channel.get(binding.runtimeId, "edge");
  assert.ok(executor);
  const original = unzipSync(packageBytes("target"));
  const manifest = JSON.parse(new TextDecoder().decode(original["manifest.json"]));
  manifest.target = { ...manifest.target, arch: "unsupported", triple: "unsupported-target" };
  const bytes = zipSync({ ...original, "manifest.json": strToU8(JSON.stringify(manifest)) }, { level: 0 });
  const request = { delivery: delivery("target", bytes), artifactBytes: bytes };
  await assert.rejects(async () => { await executor.activate(request); }, /target does not match/);
});

test("local Edge native package channel rejects digest drift, binding drift, and archive traversal", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-native-channel-invalid-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const channel = createLocalEdgeNativePackageChannel({ runtimeId: binding.runtimeId, runtimeKind: binding.runtimeKind, platform: binding.platform, rootDirectory: root });
  const executor = channel.get(binding.runtimeId, "edge");
  assert.ok(executor);
  const bytes = packageBytes("1");
  const request = { delivery: delivery("rev-1", bytes), artifactBytes: bytes };
  await assert.rejects(async () => { await executor.activate({ ...request, artifactBytes: bytes.slice(0, -1) }); }, /artifact digest/);
  await assert.rejects(async () => {
    await executor.activate({ ...request, delivery: { ...request.delivery, binding: { ...binding, runtimeId: "other" } } });
  }, /binding/);

  const traversal = zipSync({ ...unzipSync(packageBytes("bad")), "../escape": strToU8("bad") }, { level: 0 });
  const bad = { ...delivery("rev-bad", traversal), artifactDigest: deviceResourceArtifactDigestV1(traversal) };
  await assert.rejects(async () => { await executor.activate({ delivery: bad, artifactBytes: traversal }); }, /archive path/);
});

test("local Edge native package channel verifies a configured Ed25519 publisher key", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-native-channel-signature-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const channel = createLocalEdgeNativePackageChannel({
    runtimeId: binding.runtimeId,
    runtimeKind: binding.runtimeKind,
    platform: binding.platform,
    rootDirectory: root,
    publisherPublicKey: publicKeyPem,
    publisherKeyId: "publisher-key",
  });
  const executor = channel.get(binding.runtimeId, "edge");
  assert.ok(executor);
  const bytes = packageBytes("signed", { privateKey, keyId: "publisher-key" });
  const request = { delivery: delivery("signed", bytes), artifactBytes: bytes };
  await executor.activate(request);
  assert.equal((await executor.verify(request)).verified, true);

  const tampered = unzipSync(bytes);
  const manifest = JSON.parse(new TextDecoder().decode(tampered["manifest.json"]));
  const signatureBytes = Buffer.from(manifest.signature.value.slice("ed25519:".length), "base64");
  signatureBytes[0] ^= 0xff;
  manifest.signature.value = `ed25519:${signatureBytes.toString("base64")}`;
  const tamperedBytes = zipSync({ ...tampered, "manifest.json": strToU8(JSON.stringify(manifest)) }, { level: 0 });
  const tamperedRequest = { delivery: delivery("tampered", tamperedBytes), artifactBytes: tamperedBytes };
  await assert.rejects(async () => executor.activate(tamperedRequest), /signature could not be verified/);
});

function signingBytes(manifest: Record<string, unknown>): Buffer {
  const { signature: _signature, ...unsigned } = manifest;
  return Buffer.from(stableStringify(unsigned), "utf8");
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function createSha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}
