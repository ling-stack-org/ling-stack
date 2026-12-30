import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type {
  PcMobileArtifactAcceptV1,
  PcMobileArtifactChunkV1,
  PcMobileArtifactCompleteV1,
  PcMobileArtifactOfferV1,
  PcMobileTaskBindingV1,
} from "@ling-stack/contracts";
import {
  AsyncStorageMobileArtifactStagingStorage,
  InMemoryMobileArtifactStagingStorage,
  MobileArtifactStagingError,
  MobileArtifactStagingManagerV1,
  type MobileArtifactStagingStorageV1,
} from "../src/device/mobile-artifact-staging.ts";

const now = "2026-12-28T10:00:00.000Z";
const task: PcMobileTaskBindingV1 = {
  taskId: "artifact-task-1", mobileOwnerId: "mobile-1", workspaceBindingId: "workspace-1",
  targetDeviceId: "target-1", targetConnectionRevision: "connection-1", mobileJournalRevision: 1,
};
const bytes = new TextEncoder().encode("mobile durable artifact");
const digest = createHash("sha256").update(bytes).digest("hex");
const artifact = { artifactId: "a".repeat(64), contentSha256: digest, packageIdentity: "com.example.fixture", createdAt: now } as const;
const offer: PcMobileArtifactOfferV1 = {
  artifact, sourceWorkspaceId: "workspace-1", transferId: "transfer-1", expiresAt: "2026-12-28T11:00:00.000Z", sizeBytes: bytes.byteLength,
};
const binding = { collaborationId: "collaboration-1", task } as const;

const b64 = (value: Uint8Array) => Buffer.from(value).toString("base64");
const accept = (): PcMobileArtifactAcceptV1 => ({ transferId: offer.transferId, artifactId: artifact.artifactId, sourceWorkspaceId: "workspace-1", targetDeviceId: task.targetDeviceId, targetConnectionRevision: task.targetConnectionRevision, acceptedAt: now });
const chunk = (offset = 0, value = bytes): PcMobileArtifactChunkV1 => ({ transferId: offer.transferId, artifactId: artifact.artifactId, sourceWorkspaceId: "workspace-1", targetDeviceId: task.targetDeviceId, targetConnectionRevision: task.targetConnectionRevision, offset, bytesBase64: b64(value) });
const complete = (): PcMobileArtifactCompleteV1 => ({ transferId: offer.transferId, artifactId: artifact.artifactId, sourceWorkspaceId: "workspace-1", targetDeviceId: task.targetDeviceId, targetConnectionRevision: task.targetConnectionRevision, sizeBytes: bytes.byteLength, contentSha256: digest, verification: "verified", verifiedAt: now });

test("Mobile staging persists offer, accepts chunks, and verifies target readback", async () => {
  const manager = new MobileArtifactStagingManagerV1({ storage: new InMemoryMobileArtifactStagingStorage(), now: () => now });
  assert.equal((await manager.stage(offer, binding)).state, "offered");
  assert.equal((await manager.accept(accept(), binding)).state, "accepted");
  assert.equal((await manager.append(chunk(), binding)).receivedBytes, bytes.byteLength);
  const result = await manager.complete(complete(), binding, { verify: ({ transfer, artifactBytes }) => ({
    verified: true, artifactId: transfer.artifactId, targetDeviceId: transfer.targetDeviceId,
    targetConnectionRevision: transfer.targetConnectionRevision, contentSha256: createHash("sha256").update(artifactBytes).digest("hex"), verificationRef: "readback-1",
  }) });
  assert.equal(result.transfer.state, "verified");
  assert.equal(result.complete.verificationRef, "readback-1");
  assert.deepEqual(result.bytes, bytes);
});

test("Mobile staging restores durable metadata and bytes after a new manager", async () => {
  const storage = new InMemoryMobileArtifactStagingStorage();
  const first = new MobileArtifactStagingManagerV1({ storage, now: () => now });
  await first.stage(offer, binding);
  await first.accept(accept(), binding);
  const prefix = bytes.subarray(0, 8);
  await first.append(chunk(0, prefix), binding);
  const restarted = new MobileArtifactStagingManagerV1({ storage, now: () => now });
  assert.equal((await restarted.read(offer.transferId))?.receivedBytes, prefix.byteLength);
  assert.deepEqual(await restarted.readBytes(offer.transferId), prefix);
});

test("Mobile staging rejects workspace, target, and connection revision drift", async () => {
  const manager = new MobileArtifactStagingManagerV1({ storage: new InMemoryMobileArtifactStagingStorage(), now: () => now });
  await manager.stage(offer, binding);
  await assert.rejects(() => manager.accept({ ...accept(), targetDeviceId: "other-target" }, binding), (error: unknown) => error instanceof MobileArtifactStagingError && error.code === "binding_mismatch");
  await assert.rejects(() => manager.append({ ...chunk(), targetConnectionRevision: "old-connection" }, binding), (error: unknown) => error instanceof MobileArtifactStagingError && error.code === "binding_mismatch");
});

test("Mobile reopens only the reviewed project task, even if the payload changes with the caller's binding", async () => {
  const values = new Map<string, string>();
  const reopen = () => new MobileArtifactStagingManagerV1({
    now: () => now,
    storage: new AsyncStorageMobileArtifactStagingStorage({
      getItem: async key => values.get(key) ?? null,
      setItem: async (key, value) => { values.set(key, value); },
    }),
  });
  const projectAction = { actionId: "build-1", workspaceId: "workspace-1", kind: "build" } as const;
  const approved = { ...task, projectAction, mobileAuthorizationRevision: "authorization:2", mobileJournalRevision: 8 };
  const original = { ...binding, task: approved };
  const drift = [
    { ...approved, taskId: "other-task" },
    { ...approved, mobileOwnerId: "other-owner" },
    { ...approved, targetDeviceId: "other-target" },
    { ...approved, targetConnectionRevision: "other-connection" },
    { ...approved, mobileAuthorizationRevision: "authorization:10" },
    { ...approved, mobileJournalRevision: 9 },
    { ...approved, projectAction: { ...projectAction, actionId: "build-2" } },
    { ...approved, projectAction: { ...projectAction, kind: "test" } },
    { ...approved, projectAction: { ...projectAction, workspaceId: "other-workspace" }, workspaceBindingId: "other-workspace" },
    { ...approved, projectAction: undefined },
    { ...approved, projectAction: undefined, mobileAuthorizationRevision: undefined },
  ] satisfies PcMobileTaskBindingV1[];
  const changed = drift.map(candidate => ({
    selected: { ...binding, task: candidate },
    pins: { sourceWorkspaceId: candidate.workspaceBindingId!, targetDeviceId: candidate.targetDeviceId,
      targetConnectionRevision: candidate.targetConnectionRevision },
  }));
  const mismatch = { code: "binding_mismatch" };
  await reopen().stage(offer, original);
  const manager = reopen();
  assert.equal((await manager.stage(offer, { ...original, task: { ...approved, projectAction: {
    kind: "build", workspaceId: "workspace-1", actionId: "build-1",
  } } })).state, "offered");
  for (const { selected, pins } of changed) {
    await assert.rejects(manager.stage({ ...offer, sourceWorkspaceId: pins.sourceWorkspaceId }, selected), mismatch);
    await assert.rejects(manager.accept({ ...accept(), ...pins }, selected), mismatch);
  }
  await assert.rejects(manager.stage({ ...offer, artifact: { ...artifact, signingIdentity: "changed" } }, original), mismatch);
  await assert.rejects(manager.stage({ ...offer, artifact: { ...artifact, packageIdentity: "changed" } }, original), mismatch);
  await manager.accept(accept(), original);
  for (const { selected, pins } of changed) {
    await assert.rejects(manager.append({ ...chunk(), ...pins }, selected), mismatch);
  }
  assert.equal((await manager.readBytes(offer.transferId)).length, 0);
  await manager.append(chunk(), original);
  for (const { selected, pins } of changed) {
    await assert.rejects(reopen().complete({ ...complete(), ...pins }, selected, {
      verify: () => assert.fail("Changed task reached target readback"),
    }), mismatch);
  }
  assert.equal((await manager.read(offer.transferId))?.state, "receiving");
  assert.deepEqual(await manager.readBytes(offer.transferId), bytes);
});

test("historical staging rows without the original task stay readable but cannot resume under a new identity", async () => {
  const storage = new InMemoryMobileArtifactStagingStorage();
  const manager = new MobileArtifactStagingManagerV1({ storage, now: () => now });
  const transfer = await manager.stage(offer, binding);
  await storage.write({ schemaVersion: "1.0", collaborationId: binding.collaborationId, taskId: task.taskId, transfer, bytesBase64: "" });
  assert.deepEqual(await manager.read(offer.transferId), transfer);
  await assert.rejects(manager.stage(offer, binding), { code: "binding_mismatch" });
  await assert.rejects(manager.accept(accept(), binding), { code: "binding_mismatch" });
});

test("concurrent same-ID offers cannot replace the first reviewed task", async () => {
  const storage = new InMemoryMobileArtifactStagingStorage();
  const manager = new MobileArtifactStagingManagerV1({ storage, now: () => now });
  const first = { ...binding, task: { ...task, mobileAuthorizationRevision: "authorization:1" } };
  const second = { ...binding, task: { ...task, mobileAuthorizationRevision: "authorization:2" } };
  const results = await Promise.allSettled([manager.stage(offer, first), manager.stage(offer, second)]);
  assert.deepEqual(results.map(result => result.status), ["fulfilled", "rejected"]);
  assert.equal((await storage.read(offer.transferId))?.task?.mobileAuthorizationRevision, "authorization:1");
});

test("Mobile staging enforces the offset cursor and 64 KiB chunk bound", async () => {
  const manager = new MobileArtifactStagingManagerV1({ storage: new InMemoryMobileArtifactStagingStorage(), now: () => now });
  await manager.stage(offer, binding);
  await manager.accept(accept(), binding);
  await assert.rejects(() => manager.append(chunk(1), binding), (error: unknown) => error instanceof MobileArtifactStagingError && error.code === "offset_mismatch");
  const oversized = new Uint8Array(64 * 1024 + 1);
  const oversizedChunk = { ...chunk(0, oversized), bytesBase64: b64(oversized) };
  await assert.rejects(() => manager.append(oversizedChunk, binding), (error: unknown) => error instanceof MobileArtifactStagingError && error.code === "invalid_payload");
});

test("Mobile staging treats an exact committed chunk replay as idempotent", async () => {
  const manager = new MobileArtifactStagingManagerV1({ storage: new InMemoryMobileArtifactStagingStorage(), now: () => now });
  await manager.stage(offer, binding);
  await manager.accept(accept(), binding);
  const first = await manager.append(chunk(), binding);
  const replay = await manager.append(chunk(), binding);
  assert.equal(replay.receivedBytes, first.receivedBytes);
  assert.deepEqual(await manager.readBytes(offer.transferId), bytes);
  await assert.rejects(() => manager.append({ ...chunk(), bytesBase64: b64(Uint8Array.from(bytes, value => value ^ 1)) }, binding), (error: unknown) => error instanceof MobileArtifactStagingError && error.code === "offset_mismatch");
});

test("Mobile staging keeps an independently supplied storage backend", async () => {
  const values = new Map<string, string>();
  const backend = { getItem: async (key: string) => values.get(key) ?? null, setItem: async (key: string, value: string) => { values.set(key, value); } };
  const storage: MobileArtifactStagingStorageV1 = new AsyncStorageMobileArtifactStagingStorage(backend);
  const manager = new MobileArtifactStagingManagerV1({ storage, now: () => now });
  await manager.stage(offer, binding);
  assert.equal((await manager.read(offer.transferId))?.transferId, offer.transferId);
});
