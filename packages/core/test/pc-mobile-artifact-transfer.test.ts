import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  InMemoryPcMobileArtifactTransferStore,
  PcMobileArtifactTransferError,
  PcMobileArtifactTransferManager,
  PcMobileCollaborationError,
  PcMobileCollaborationManager,
  SqlitePcMobileArtifactTransferStore,
} from "../dist/index.js";
import type { PcMobileCollaborationMessageV1, PcMobileTaskBindingV1 } from "@ling-stack/contracts";

const now = "2026-12-28T10:00:00.000Z";
const task: PcMobileTaskBindingV1 = {
  taskId: "artifact-task-1", mobileOwnerId: "mobile-1", workspaceBindingId: "workspace-1",
  targetDeviceId: "phone-target-1", targetConnectionRevision: "connection-1", mobileJournalRevision: 1,
};
const bytes = new TextEncoder().encode("approved artifact bytes");
const digest = createHash("sha256").update(bytes).digest("hex");
const artifact = { artifactId: "artifact-1", contentSha256: digest, packageIdentity: "com.example.fixture", createdAt: now } as const;

function message(kind: PcMobileCollaborationMessageV1["kind"], senderId: string, sequence: number, payload: PcMobileCollaborationMessageV1["payload"]): PcMobileCollaborationMessageV1 {
  return { schemaVersion: "1.0", messageId: `${kind}-${sequence}`, kind, collaborationId: "collaboration-1", senderId, sequence, task, payload, createdAt: now } as PcMobileCollaborationMessageV1;
}

function fixture() {
  const collaboration = new PcMobileCollaborationManager();
  collaboration.create("collaboration-1", "pc-1", "mobile-1", task, now);
  const offer = collaboration.offerArtifact("collaboration-1", artifact, "transfer-1", "2026-12-28T11:00:00.000Z", now, bytes.byteLength);
  const transfer = new PcMobileArtifactTransferManager({ store: new InMemoryPcMobileArtifactTransferStore(), now: () => now });
  transfer.stage(offer, task);
  return { collaboration, offer, transfer };
}

test("bounded artifact transfer stages chunks, verifies the digest, and commits target readback", async () => {
  const f = fixture();
  f.collaboration.applyMessage(message("artifact_accept", "mobile-1", 1, {
    transferId: f.offer.transferId, artifactId: artifact.artifactId, sourceWorkspaceId: task.workspaceBindingId!, targetDeviceId: task.targetDeviceId,
    targetConnectionRevision: task.targetConnectionRevision, acceptedAt: now,
  }), now);
  f.transfer.accept(f.offer.transferId);
  const encoded = Buffer.from(bytes).toString("base64");
  f.collaboration.applyMessage(message("artifact_chunk", "pc-1", 1, {
    transferId: f.offer.transferId, artifactId: artifact.artifactId, sourceWorkspaceId: task.workspaceBindingId!, targetDeviceId: task.targetDeviceId,
    targetConnectionRevision: task.targetConnectionRevision, offset: 0, bytesBase64: encoded,
  }), now);
  f.transfer.append(f.offer.transferId, 0, encoded);
  const verified = await f.transfer.complete(f.offer.transferId, {
    verify: ({ transfer, artifactBytes }) => ({ verified: true, artifactId: transfer.artifactId, targetDeviceId: transfer.targetDeviceId,
      targetConnectionRevision: transfer.targetConnectionRevision, contentSha256: createHash("sha256").update(artifactBytes).digest("hex"), verificationRef: "target-readback-1" }),
  });
  assert.equal(verified.state, "verified");
  f.collaboration.applyMessage(message("artifact_complete", "mobile-1", 2, {
    transferId: f.offer.transferId, artifactId: artifact.artifactId, sourceWorkspaceId: task.workspaceBindingId!, targetDeviceId: task.targetDeviceId,
    targetConnectionRevision: task.targetConnectionRevision, sizeBytes: bytes.byteLength, contentSha256: digest, verification: "verified", verifiedAt: now,
    verificationRef: "target-readback-1",
  }), now);
  assert.equal(f.collaboration.get("collaboration-1").artifactTransfer?.state, "receiving", "signed completion claim cannot promote bytes to verified");
  assert.equal(f.collaboration.recordArtifactVerification("collaboration-1", {
    transferId: f.offer.transferId, verified: true, artifactId: artifact.artifactId, targetDeviceId: task.targetDeviceId,
    targetConnectionRevision: task.targetConnectionRevision, contentSha256: digest, verificationRef: "target-readback-1",
  }, now).artifactTransfer?.state, "verified");
  assert.deepEqual(f.transfer.readBytes(f.offer.transferId), bytes);
});

test("artifact transfer rejects target drift, offset drift, and digest mismatch", async () => {
  const f = fixture();
  assert.throws(() => f.collaboration.applyMessage(message("artifact_accept", "mobile-1", 1, {
    transferId: f.offer.transferId, artifactId: artifact.artifactId, sourceWorkspaceId: task.workspaceBindingId!, targetDeviceId: "other-target",
    targetConnectionRevision: task.targetConnectionRevision, acceptedAt: now,
  }), now), (error: unknown) => error instanceof PcMobileCollaborationError && error.code === "wrong_owner");
  f.transfer.accept(f.offer.transferId);
  assert.throws(() => f.transfer.append(f.offer.transferId, 1, Buffer.from(bytes).toString("base64")), (error: unknown) => error instanceof PcMobileArtifactTransferError && error.code === "offset_mismatch");
  const wrongBytes = Uint8Array.from(bytes, value => value ^ 1);
  f.transfer.append(f.offer.transferId, 0, Buffer.from(wrongBytes).toString("base64"));
  await assert.rejects(f.transfer.complete(f.offer.transferId, {
    verify: ({ transfer, artifactBytes }) => ({ verified: true, artifactId: transfer.artifactId, targetDeviceId: transfer.targetDeviceId,
      targetConnectionRevision: transfer.targetConnectionRevision, contentSha256: createHash("sha256").update(artifactBytes).digest("hex") }),
  }), (error: unknown) => error instanceof PcMobileArtifactTransferError && error.code === "digest_mismatch");
});

test("SQLite artifact transfer store reopens staged bytes and metadata", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-pc-mobile-artifact-"));
  const databasePath = join(directory, "artifact.sqlite");
  try {
    const firstStore = new SqlitePcMobileArtifactTransferStore({ databasePath });
    const first = fixture();
    const durableTransfer = new PcMobileArtifactTransferManager({ store: firstStore, now: () => now });
    durableTransfer.stage(first.offer, task);
    durableTransfer.accept(first.offer.transferId);
    const prefix = bytes.subarray(0, 8);
    durableTransfer.append(first.offer.transferId, 0, Buffer.from(prefix).toString("base64"));
    firstStore.close();

    const reopenedStore = new SqlitePcMobileArtifactTransferStore({ databasePath });
    const reopened = new PcMobileArtifactTransferManager({ store: reopenedStore, now: () => now });
    assert.equal(reopened.read(first.offer.transferId)?.receivedBytes, prefix.byteLength);
    assert.deepEqual(reopened.readBytes(first.offer.transferId), prefix);
    reopenedStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("artifact messages use sender-specific sequences and deduplicate exact replays", () => {
  const f = fixture();
  const accept = message("artifact_accept", "mobile-1", 1, {
    transferId: f.offer.transferId, artifactId: artifact.artifactId, sourceWorkspaceId: task.workspaceBindingId!, targetDeviceId: task.targetDeviceId,
    targetConnectionRevision: task.targetConnectionRevision, acceptedAt: now,
  });
  f.collaboration.applyMessage(accept, now);
  assert.equal(f.collaboration.get("collaboration-1").lastMobileSequence, 1);
  assert.equal(f.collaboration.applyMessage(accept, now).artifactTransfer?.state, "accepted");
  assert.throws(() => f.collaboration.applyMessage({ ...accept, messageId: "accept-conflict", payload: { ...accept.payload as object, targetConnectionRevision: "other" } } as PcMobileCollaborationMessageV1, now), /target|another message|stale/u);
});
