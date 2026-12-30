import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import {
  PcMobileArtifactTransferManager,
  PcMobileArtifactTransportCoordinatorV1,
  PcMobileCollaborationManager,
} from "../dist/index.js";
import type {
  PcMobileCollaborationMessageV1,
  PcMobileSignedTransportEnvelopeV1,
  PcMobileTaskBindingV1,
} from "@ling-stack/contracts";

const now = "2026-12-28T10:00:00.000Z";
const task: PcMobileTaskBindingV1 = {
  taskId: "artifact-transport-task", mobileOwnerId: "mobile-1", workspaceBindingId: "workspace-1",
  targetDeviceId: "target-1", targetConnectionRevision: "connection-1", mobileJournalRevision: 1,
};
const bytes = new TextEncoder().encode("a source artifact that is sent in typed chunks");
const digest = createHash("sha256").update(bytes).digest("hex");
const artifact = { artifactId: "artifact-transport-1", contentSha256: digest, packageIdentity: "com.example.fixture", createdAt: now } as const;

function createRuntime(collaboration: PcMobileCollaborationManager) {
  let sequence = 0;
  const sent: PcMobileCollaborationMessageV1[] = [];
  return {
    sent,
    async sendMessage(input: Omit<PcMobileCollaborationMessageV1, "senderId" | "sequence" | "createdAt"> & { createdAt?: string }) {
      const message = { ...input, senderId: "pc-1", sequence: ++sequence, createdAt: input.createdAt ?? now } as PcMobileCollaborationMessageV1;
      sent.push(message);
      return envelope(message, "pc-1", "pc", "mobile-1", "mobile");
    },
    receive(input: PcMobileSignedTransportEnvelopeV1) {
      return collaboration.applyMessage(input.message, now);
    },
  };
}

function envelope(message: PcMobileCollaborationMessageV1, senderId: string, senderKind: "pc" | "mobile", recipientId: string, recipientKind: "pc" | "mobile"): PcMobileSignedTransportEnvelopeV1 {
  return {
    schemaVersion: "1.0", transportId: `transport-${message.messageId}`, collaborationId: message.collaborationId,
    senderId, senderKind, senderEpoch: 1, recipientId, recipientKind, recipientEpoch: 1,
    sequence: message.sequence, nonce: `nonce-${message.messageId}`, targetDeviceId: task.targetDeviceId,
    targetConnectionRevision: task.targetConnectionRevision, createdAt: message.createdAt, message, signature: "fixture-signature",
  };
}

test("PC artifact coordinator offers, chunks, and commits target-verified completion", async () => {
  const collaboration = new PcMobileCollaborationManager();
  collaboration.create("collaboration-artifact-transport", "pc-1", "mobile-1", task, now);
  const runtime = createRuntime(collaboration);
  const coordinator = new PcMobileArtifactTransportCoordinatorV1({
    runtime,
    collaboration,
    transfer: new PcMobileArtifactTransferManager({ now: () => now }),
    targetChannel: {
      verify: ({ transfer, artifactBytes }) => ({
        verified: true,
        artifactId: transfer.artifactId,
        targetDeviceId: transfer.targetDeviceId,
        targetConnectionRevision: transfer.targetConnectionRevision,
        contentSha256: createHash("sha256").update(artifactBytes).digest("hex"),
        verificationRef: "target-readback-transport-1",
      }),
    },
    now: () => now,
    createTransferId: () => "transfer-artifact-transport",
    chunkBytes: 8,
  });

  const offered = await coordinator.offerArtifact("collaboration-artifact-transport", artifact, bytes, "2026-12-28T11:00:00.000Z");
  assert.equal(offered.offer.sizeBytes, bytes.byteLength);
  assert.equal(runtime.sent[0]?.kind, "artifact_offer");

  const accept: PcMobileCollaborationMessageV1 = {
    schemaVersion: "1.0", messageId: "accept-artifact-transport", kind: "artifact_accept", collaborationId: offered.offer.transferId === "transfer-artifact-transport" ? "collaboration-artifact-transport" : "invalid",
    senderId: "mobile-1", sequence: 1, task, createdAt: now,
    payload: {
      transferId: offered.offer.transferId, artifactId: artifact.artifactId, sourceWorkspaceId: task.workspaceBindingId!,
      targetDeviceId: task.targetDeviceId, targetConnectionRevision: task.targetConnectionRevision, acceptedAt: now,
    },
  };
  const afterAccept = await coordinator.receiveEnvelope(envelope(accept, "mobile-1", "mobile", "pc-1", "pc"), bytes);
  assert.equal(afterAccept.transfer?.receivedBytes, bytes.byteLength);
  assert.equal(runtime.sent.filter(message => message.kind === "artifact_chunk").length, Math.ceil(bytes.byteLength / 8));

  const complete: PcMobileCollaborationMessageV1 = {
    schemaVersion: "1.0", messageId: "complete-artifact-transport", kind: "artifact_complete", collaborationId: "collaboration-artifact-transport",
    senderId: "mobile-1", sequence: 2, task, createdAt: now,
    payload: {
      transferId: offered.offer.transferId, artifactId: artifact.artifactId, sourceWorkspaceId: task.workspaceBindingId!,
      targetDeviceId: task.targetDeviceId, targetConnectionRevision: task.targetConnectionRevision, sizeBytes: bytes.byteLength,
      contentSha256: digest, verification: "verified", verifiedAt: now, verificationRef: "target-readback-transport-1",
    },
  };
  const completed = await coordinator.receiveEnvelope(envelope(complete, "mobile-1", "mobile", "pc-1", "pc"), bytes);
  assert.equal(completed.transfer?.state, "verified");
  assert.equal(completed.collaboration.artifactTransfer?.state, "verified");
  assert.equal(completed.collaboration.artifactTransfer?.verificationRef, "target-readback-transport-1");
});

test("PC artifact coordinator rejects bytes whose digest differs from the offer", async () => {
  const collaboration = new PcMobileCollaborationManager();
  collaboration.create("collaboration-artifact-digest", "pc-1", "mobile-1", task, now);
  const runtime = createRuntime(collaboration);
  const coordinator = new PcMobileArtifactTransportCoordinatorV1({
    runtime, collaboration, targetChannel: { verify: () => { throw new Error("not reached"); } }, now: () => now,
  });
  await assert.rejects(coordinator.offerArtifact("collaboration-artifact-digest", artifact, Uint8Array.from(bytes, value => value ^ 1), "2026-12-28T11:00:00.000Z"), /pinned digest/u);
});
