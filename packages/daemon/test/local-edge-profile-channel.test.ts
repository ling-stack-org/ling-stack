import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import type { DeviceProfileV1, DeviceResourceDeliveryRecordV1, DeviceResourceManifestV1, DeviceRuntimeUpgradeRecordV1, DeviceLifecycleRecordV1 } from "@ling-stack/contracts";
import {
  DeviceResourcePublisherKeyManager, SqliteDeviceResourceDeliveryStore, SqliteDeviceResourcePublisherKeyStore,
  deviceResourceArtifactDigestV1, deviceResourceManifestSigningBytesV1,
} from "@ling-stack/core";

import { launchDeviceSupportDaemon } from "./fixtures/device-support-daemon.ts";
import { createLocalEdgeProfileChannel } from "../dist/features/device-support/local-edge-profile-channel.js";

test("local Edge profile binding rejects unknown, padded, and duplicate startup fields", () => {
  const create = (config: unknown) => createLocalEdgeProfileChannel(config, "/tmp/edge-profile.sqlite", undefined as never, undefined as never, undefined as never, undefined as never);
  const base = { runtimeId: "local-edge", ownerScope: "owner-1", publicKeyFingerprint: "edge-pin", runtimeEpoch: 1, allowedLicenseSpdxIds: ["Apache-2.0"] };
  assert.throws(() => create({ ...base, unexpected: true }), /Invalid local Edge profile binding/);
  assert.throws(() => create({ ...base, ownerScope: " owner-1" }), /needs an enrolled identity/);
  assert.throws(() => create({ ...base, allowedLicenseSpdxIds: ["Apache-2.0", "Apache-2.0"] }), /needs an enrolled identity/);
});

test("local Daemon CLI restores the last signed Edge profile and lifecycle revision after process loss", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-profiles-"));
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  const storage = join(root, "state", "device-support");
  const publisherStore = new SqliteDeviceResourcePublisherKeyStore({ databasePath: join(storage, "device-resource-publisher-keys.sqlite") });
  const publisher = new DeviceResourcePublisherKeyManager({ store: publisherStore });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  publisher.register({ publisherId: "profile-publisher", keyId: "profile-key", publicKey });
  const token = randomUUID();
  const pin = { runtimeId: "local-edge", ownerScope: "owner-1", publicKeyFingerprint: "edge-pin", runtimeEpoch: 1,
    allowedLicenseSpdxIds: ["Apache-2.0"] };
  let base = "";
  const start = () => launchDeviceSupportDaemon(root, workspace, token, { LING_STACK_LOCAL_EDGE_PROFILE: JSON.stringify(pin) });
  let child = start();
  t.after(async () => { await child.kill(); publisherStore.close(); await rm(root, { recursive: true, force: true }); });
  const request = (path: string, method: string, body?: unknown) => fetch(base + path, {
    method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  async function post(path: string, status: number, body?: unknown) {
    const result = await request(path, "POST", body);
    const json = await result.json();
    assert.equal(result.status, status, JSON.stringify(json));
    return json as { delivery: DeviceResourceDeliveryRecordV1; upgrade: DeviceRuntimeUpgradeRecordV1 };
  }
  const deliveries = "/resources/deliveries/";
  async function read(id: string) {
    const result = await request(deliveries + id + "/channel-profile", "GET");
    assert.equal(result.status, 200, await result.clone().text());
    return (await result.json() as { profile: DeviceProfileV1 }).profile;
  }
  const profile = (revision: string): DeviceProfileV1 => ({
    device: { id: pin.runtimeId, ownerScope: pin.ownerScope, kind: "hardware", lifecycleStatus: "enrolled",
      displayName: "Loopback Edge", profileRevision: revision },
    adapterId: "static-profile", adapterVersion: "1.0.0", transports: ["local_process"], connectionRefs: [],
    transportDeployments: [{ transport: "local_process", mode: "none", pairing: "none", removal: "disconnect_only" }],
    profileRevision: revision, source: "operator",
  });
  async function stage(revision: string, payload: unknown, license = "Apache-2.0") {
    const bytes = Buffer.from(JSON.stringify(payload));
    const digest = deviceResourceArtifactDigestV1(bytes);
    const draft: DeviceResourceManifestV1 = { resourceId: "edge.profile", revision, schemaVersion: "1.0", kind: "profile",
      version: "1.0.0", contractMajor: 1, publisherId: "profile-publisher", digest,
      signature: { algorithm: "ed25519", keyId: "profile-key", value: "unsigned" }, license: { spdxId: license },
      platforms: ["edge"], deviceKinds: ["hardware"], requiredPermissions: [], dependencies: [], createdAt: new Date().toISOString() };
    const manifest = { ...draft, signature: { ...draft.signature, value: "ed25519:" + sign(null,
      deviceResourceManifestSigningBytesV1(draft), privateKey).toString("base64") } };
    await post("/resources/artifacts/begin", 201, { transferId: revision, deliveryId: revision, artifactDigest: digest, totalBytes: bytes.length });
    await post(`/resources/artifacts/${revision}/chunk`, 200, { offset: 0, bytesBase64: bytes.toString("base64") });
    await post(`/resources/artifacts/${revision}/complete`, 200);
    await post(deliveries + "stage", 201, { deliveryId: revision, artifactTransferId: revision, manifest,
      artifactDigest: digest, compatibility: { platform: "edge", contractMajor: 1 },
      binding: { runtimeId: pin.runtimeId, runtimeKind: "edge", channel: "edge_runtime", platform: "edge" } });
    assert.equal((await post(deliveries + revision + "/verify", 200)).delivery.state, "verified");
    return bytes;
  }

  base = await child.endpoint();
  const now = new Date().toISOString();
  const grant = { grantId: "grant", runtimeId: pin.runtimeId, ownerScope: pin.ownerScope, issuedAt: now,
    expiresAt: new Date(Date.now() + 60_000).toISOString(), challengeNonce: "nonce", allowedTransports: ["local_process"] };
  await post("/edge-runtimes/enroll", 201, { identity: { runtimeId: pin.runtimeId, ownerScope: pin.ownerScope,
    publicKeyFingerprint: pin.publicKeyFingerprint, runtimeEpoch: pin.runtimeEpoch, kind: "hardware_bridge", contractMajor: 1, runtimeVersion: "1.0.0" },
    grant, proof: { runtimeId: pin.runtimeId, publicKeyFingerprint: pin.publicKeyFingerprint, challengeNonce: "nonce", verifiedAt: now } });

  await stage("r1", profile("r1"));
  const first = (await post(deliveries + "r1/activate", 200)).delivery;
  assert.equal(first.state, "active", first.failure?.message ?? "Expected verified initial profile");
  assert.deepEqual(await read("r1"), profile("r1"));
  await stage("broken", { ...profile("broken"), device: { ...profile("broken").device, ownerScope: "unrelated" } });
  assert.equal((await post(deliveries + "broken/channel-activate", 200)).delivery.state, "failed");
  await stage("license", profile("license"), "Unlicense");
  assert.match((await post(deliveries + "license/activate", 200)).delivery.failure!.message, /license_unsupported/);
  assert.deepEqual(await read("r1"), profile("r1"));

  const databasePath = join(storage, "device-resource-deliveries.sqlite");
  await stage("uncommitted", profile("uncommitted"));
  const fault = new SqliteDeviceResourceDeliveryStore({ databasePath });
  fault.database.exec(`CREATE TRIGGER interrupt_delivery_commit BEFORE UPDATE OF state ON device_resource_deliveries
    WHEN NEW.delivery_id='uncommitted' AND NEW.state='active' BEGIN SELECT RAISE(ABORT,'injected commit failure'); END;`);
  assert.equal((await post(deliveries + "uncommitted/activate", 200)).delivery.state, "failed");
  fault.database.exec("DROP TRIGGER interrupt_delivery_commit");
  fault.close();
  assert.deepEqual(await read("r1"), profile("r1"));
  const catalog = await (await request("/resources/edge.profile", "GET")).json() as { resource: { manifest: DeviceResourceManifestV1 } };
  assert.equal(catalog.resource.manifest.revision, "r1");

  const bytes = await stage("interrupted", profile("interrupted"));
  const journal = new SqliteDeviceResourceDeliveryStore({ databasePath });
  journal.write({ ...journal.read("interrupted")!, state: "activating" });
  journal.close();
  execFileSync(process.execPath, [fileURLToPath(new URL("../dist/features/device-support/local-edge-profile-worker.js", import.meta.url)),
    databasePath, "install", "interrupted", JSON.stringify(pin), "hardware_bridge"], { input: bytes });
  assert.deepEqual(await read("r1"), profile("r1"));
  await child.kill();
  child = start();
  base = await child.endpoint();
  const recovered = await (await request(deliveries + "interrupted", "GET")).json() as { delivery: DeviceResourceDeliveryRecordV1 };
  assert.equal(recovered.delivery.failure?.code, "interrupted");
  assert.deepEqual(await read("r1"), profile("r1"));

  const secondBytes = await stage("r2", profile("r2"));
  assert.equal((await post(deliveries + "r2/activate", 200)).delivery.state, "active");
  assert.deepEqual(await read("r2"), profile("r2"));
  const lifecycle = `/lifecycle/${pin.runtimeId}/upgrades?ownerScope=${pin.ownerScope}`;
  const lifecycleProfile = { profileId: "edge.profile", revision: "r1", adapterId: "static-profile", adapterVersion: "1.0.0" };
  await post("/lifecycle/enroll?ownerScope=" + pin.ownerScope, 201, {
    schemaVersion: "1.0", deviceId: pin.runtimeId, kind: "hardware", lifecycleState: "active", lifecycleRevision: "1",
    ownership: { ownerScope: pin.ownerScope, revision: "owner-1", changedAt: now, changedBy: "operator" }, accessGrants: [],
    credential: { credentialId: "credential", revision: "key-1", fingerprint: pin.publicKeyFingerprint, issuedAt: now },
    profile: lifecycleProfile, health: { state: "healthy", observedAt: now, quality: "good", runtimeVersion: "1.0.0",
      adapterVersion: "1.0.0", compatibilityKey: "edge:1" }, enrolledAt: now,
  });
  const linked = { ownerScope: pin.ownerScope, deviceId: pin.runtimeId, expectedLifecycleRevision: "1",
    targetProfile: { ...lifecycleProfile, revision: "r2" }, targetRuntimeVersion: "1.0.0", resourceDeliveryId: "r2",
    binding: { runtimeId: pin.runtimeId, runtimeKind: "edge", routeRevision: deviceResourceArtifactDigestV1(secondBytes) } };
  const upgradePath = (id: string, action = "") => `/lifecycle/${pin.runtimeId}/upgrades/${id}${action && "/" + action}?ownerScope=${pin.ownerScope}`;
  async function lifecycleRecord() {
    const response = await request(`/lifecycle/${pin.runtimeId}?ownerScope=${pin.ownerScope}`, "GET");
    assert.equal(response.status, 200);
    return (await response.json() as { device: DeviceLifecycleRecordV1 }).device;
  }
  const rejected = await post(lifecycle, 201, { ...linked, targetProfile: { ...linked.targetProfile, adapterId: "other" } });
  assert.equal((await post(upgradePath(rejected.upgrade.upgradeId, "execute"), 200)).upgrade.state, "failed");
  const wrongRoute = await post(lifecycle, 201, { ...linked, binding: { ...linked.binding, routeRevision: "unknown-route" } });
  assert.equal((await post(upgradePath(wrongRoute.upgrade.upgradeId, "execute"), 200)).upgrade.state, "failed");
  const edgeHealth = `/edge-runtimes/${pin.runtimeId}/health?ownerScope=${pin.ownerScope}`;
  const heartbeat = (status: "degraded" | "online") => post(edgeHealth, 200, {
    status, observedAt: new Date().toISOString(), journalHead: 0, activeLeaseCount: 0,
  });
  await heartbeat("degraded");
  const degraded = (await post(lifecycle, 201, linked)).upgrade;
  assert.equal((await post(upgradePath(degraded.upgradeId, "execute"), 200)).upgrade.failure?.code, "verification_failed");
  assert.equal((await lifecycleRecord()).profile.revision, "r1");
  await heartbeat("online");
  const planned = (await post(lifecycle, 201, linked)).upgrade;
  await post(lifecycle, 400, { ...linked, targetProfile: { ...linked.targetProfile, revision: "unrelated" } });
  assert.notEqual((await request(deliveries + "r1/channel-profile", "GET")).status, 200);
  const applied = (await post(upgradePath(planned.upgradeId, "execute"), 200)).upgrade;
  assert.equal(applied.state, "completed", applied.failure?.message ?? "Expected Edge profile adoption");
  assert.equal(applied.verification?.adapterVersion, profile("r2").adapterVersion);
  assert.equal(applied.verification?.runtimeVersion, "1.0.0");
  assert.equal((await lifecycleRecord()).profile.revision, "r2");
  await child.kill();
  child = start();
  base = await child.endpoint();
  assert.deepEqual((await (await request(upgradePath(planned.upgradeId), "GET")).json()).upgrade, applied);
  assert.deepEqual(await read("r2"), profile("r2"));
  await post(upgradePath(planned.upgradeId, "execute"), 409);
  const upgrades = new DatabaseSync(join(storage, "device-runtime-upgrades.sqlite"));
  try {
    upgrades.exec(`CREATE TRIGGER interrupt_rollback_receipt BEFORE UPDATE OF state ON device_runtime_upgrades
      WHEN NEW.state='rolled_back' BEGIN SELECT RAISE(ABORT,'injected receipt failure'); END;`);
    await post(upgradePath(planned.upgradeId, "rollback"), 400);
    assert.equal((await lifecycleRecord()).profile.revision, "r2");
    assert.deepEqual(await read("r1"), profile("r1"));
    assert.equal((await (await request(upgradePath(planned.upgradeId), "GET")).json()).upgrade.state, "rolling_back");
    upgrades.exec("DROP TRIGGER interrupt_rollback_receipt");
  } finally { upgrades.close(); }
  await child.kill();
  child = start();
  base = await child.endpoint();
  assert.equal((await (await request(upgradePath(planned.upgradeId), "GET")).json()).upgrade.state, "unknown");
  const restored = (await post(upgradePath(planned.upgradeId, "rollback"), 200)).upgrade;
  assert.equal(restored.state, "rolled_back", restored.failure?.message ?? "Expected Edge profile rollback");
  assert.deepEqual(await read("r1"), profile("r1"));
  assert.equal((await lifecycleRecord()).profile.revision, "r1");
  assert.equal((await lifecycleRecord()).profile.restoredFromRevision, "r2");
  assert.equal((await (await request(deliveries + "r2", "GET")).json()).delivery.state, "rolled_back");
  await post(upgradePath(planned.upgradeId, "rollback"), 409);
  await post(lifecycle, 400, { ...linked, expectedLifecycleRevision: (await lifecycleRecord()).lifecycleRevision });
  assert.equal((await request("/resources/edge.profile/disable", "POST")).status, 200);
  assert.notEqual((await request(deliveries + "r1/channel-profile", "GET")).status, 200);
  assert.equal((await request("/resources/edge.profile/activate", "POST")).status, 200);
  await post("/edge-runtimes/local-edge/revoke?ownerScope=owner-1", 200);
  assert.notEqual((await request(deliveries + "r1/channel-profile", "GET")).status, 200);
  t.diagnostic(JSON.stringify({ daemon: "default CLI", platform: process.platform, architecture: process.arch,
    runtimeId: pin.runtimeId, verifiedTarget: applied.targetProfile.revision, verifiedRuntime: applied.verification?.runtimeVersion,
    appliedLifecycleRevision: applied.appliedLifecycleRevision, finalState: restored.state,
    sourceReadback: restored.sourceProfile.revision, restoredFrom: (await lifecycleRecord()).profile.restoredFromRevision,
    injectedFinalReceiptFailure: true, interruptedRollback: "unknown", duplicateRollbackHttp: 409 }));
});
