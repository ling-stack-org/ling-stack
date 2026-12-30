import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import type {
  PcMobileArtifactAcceptV1,
  PcMobileArtifactChunkV1,
  PcMobileArtifactCompleteV1,
  PcMobileArtifactOfferV1,
  PcMobileCollaborationMessageV1,
  PcMobileCollaborationV1,
  PcMobileSignedTransportEnvelopeV1,
} from "@ling-stack/contracts";
import {
  MobileArtifactTransportCoordinatorV1,
  type MobileArtifactCollaborationV1,
  type MobileArtifactSignedRuntimeV1,
} from "../src/device/mobile-artifact-transport.ts";
import { InMemoryMobileArtifactStagingStorage } from "../src/device/mobile-artifact-staging.ts";

const now = "2026-12-28T10:00:00.000Z";
const task = {
  taskId: "transport-task-1", mobileOwnerId: "mobile-1", workspaceBindingId: "workspace-1",
  targetDeviceId: "target-1", targetConnectionRevision: "connection-1", mobileJournalRevision: 1,
} as const;
const bytes = new TextEncoder().encode("artifact transport bytes");
const digest = createHash("sha256").update(bytes).digest("hex");
const artifact = { artifactId: "artifact-transport-1", contentSha256: digest, packageIdentity: "com.example.transport", createdAt: now } as const;
const offer: PcMobileArtifactOfferV1 = { artifact, sourceWorkspaceId: "workspace-1", transferId: "transfer-1", expiresAt: "2026-12-28T11:00:00.000Z", sizeBytes: bytes.byteLength };

class FakeCollaboration implements MobileArtifactCollaborationV1 {
  record: PcMobileCollaborationV1 = {
    schemaVersion: "1.0", collaborationId: "collaboration-1", state: "accepted", task,
    pcId: "pc-1", mobileId: "mobile-1", lastMobileRevision: 1, lastPcSequence: 0, lastMobileSequence: 0, updatedAt: now,
  };

  get(collaborationId: string): PcMobileCollaborationV1 {
    assert.equal(collaborationId, this.record.collaborationId);
    return this.record;
  }

  applyMessage(message: PcMobileCollaborationMessageV1, at: string): PcMobileCollaborationV1 {
    const payload = message.payload as Record<string, unknown> | undefined;
    if (message.kind === "artifact_offer") {
      this.record = { ...this.record, state: "running", pendingArtifact: payload as unknown as PcMobileArtifactOfferV1, artifactTransfer: {
        transferId: offer.transferId, artifactId: artifact.artifactId, contentSha256: digest, sourceWorkspaceId: "workspace-1",
        targetDeviceId: task.targetDeviceId, targetConnectionRevision: task.targetConnectionRevision, totalBytes: bytes.byteLength,
        receivedBytes: 0, state: "offered", updatedAt: at,
      }, lastPcSequence: message.senderId === this.record.pcId ? message.sequence : this.record.lastPcSequence,
      lastMobileSequence: message.senderId === this.record.mobileId ? message.sequence : this.record.lastMobileSequence };
    } else if (message.kind === "artifact_accept") {
      this.record = { ...this.record, artifactTransfer: { ...this.record.artifactTransfer!, state: "accepted", updatedAt: at }, lastMobileSequence: message.sequence };
    } else if (message.kind === "artifact_chunk") {
      const chunk = payload as unknown as PcMobileArtifactChunkV1;
      this.record = { ...this.record, artifactTransfer: { ...this.record.artifactTransfer!, state: "receiving", receivedBytes: this.record.artifactTransfer!.receivedBytes + Buffer.from(chunk.bytesBase64, "base64").byteLength, updatedAt: at }, lastPcSequence: message.sequence };
    } else if (message.kind === "artifact_complete") {
      this.record = { ...this.record, artifactTransfer: { ...this.record.artifactTransfer!, state: "receiving", updatedAt: at }, lastMobileSequence: message.sequence };
    }
    return this.record;
  }

  recordArtifactVerification(collaborationId: string, verification: { readonly transferId: string; readonly verified: true; readonly artifactId: string; readonly targetDeviceId: string; readonly targetConnectionRevision: string; readonly contentSha256: string; readonly verificationRef?: string }, at: string): PcMobileCollaborationV1 {
    assert.equal(collaborationId, this.record.collaborationId);
    assert.equal(verification.transferId, this.record.artifactTransfer?.transferId);
    this.record = { ...this.record, artifactTransfer: { ...this.record.artifactTransfer!, state: "verified", updatedAt: at, ...(verification.verificationRef ? { verificationRef: verification.verificationRef } : {}) } };
    return this.record;
  }
}

class FakeRuntime implements MobileArtifactSignedRuntimeV1 {
  readonly sent: PcMobileSignedTransportEnvelopeV1[] = [];
  sequence = 0;
  readonly collaboration: FakeCollaboration;
  constructor(collaboration: FakeCollaboration) { this.collaboration = collaboration; }
  receive(envelope: PcMobileSignedTransportEnvelopeV1): PcMobileCollaborationV1 {
    return this.collaboration.applyMessage(envelope.message, now);
  }
  async sendMessage(input: Omit<PcMobileCollaborationMessageV1, "senderId" | "sequence" | "createdAt"> & { readonly createdAt?: string }): Promise<PcMobileSignedTransportEnvelopeV1> {
    const message = { ...input, senderId: "mobile-1", sequence: ++this.sequence, createdAt: input.createdAt ?? now } as PcMobileCollaborationMessageV1;
    const envelope = { schemaVersion: "1.0", transportId: `transport-${this.sequence}`, collaborationId: input.collaborationId,
      senderId: "mobile-1", senderKind: "mobile", senderEpoch: 2, recipientId: "pc-1", recipientKind: "pc", recipientEpoch: 3,
      sequence: this.sequence, nonce: `nonce-${this.sequence}`, targetDeviceId: task.targetDeviceId,
      targetConnectionRevision: task.targetConnectionRevision, createdAt: message.createdAt, message, signature: "fixture" } as PcMobileSignedTransportEnvelopeV1;
    this.sent.push(envelope);
    return envelope;
  }
}

function envelope(message: PcMobileCollaborationMessageV1): PcMobileSignedTransportEnvelopeV1 {
  return { schemaVersion: "1.0", transportId: `in-${message.messageId}`, collaborationId: message.collaborationId,
    senderId: "pc-1", senderKind: "pc", senderEpoch: 3, recipientId: "mobile-1", recipientKind: "mobile", recipientEpoch: 2,
    sequence: message.sequence, nonce: `in-nonce-${message.sequence}`, targetDeviceId: task.targetDeviceId,
    targetConnectionRevision: task.targetConnectionRevision, createdAt: message.createdAt, message, signature: "fixture" };
}

test("Mobile artifact coordinator wires signed offer/chunk receive and verified accept/complete", async () => {
  const collaboration = new FakeCollaboration();
  const runtime = new FakeRuntime(collaboration);
  const coordinator = new MobileArtifactTransportCoordinatorV1({ runtime, collaboration, stagingStorage: new InMemoryMobileArtifactStagingStorage(), now: () => now, createMessageId: kind => `${kind}-fixture` });
  const offered = await coordinator.receiveEnvelope(envelope({ schemaVersion: "1.0", messageId: "offer-1", kind: "artifact_offer", collaborationId: "collaboration-1", senderId: "pc-1", sequence: 1, task, payload: offer, createdAt: now }));
  assert.equal(offered.transfer.state, "offered");
  const accepted: PcMobileArtifactAcceptV1 = { transferId: offer.transferId, artifactId: artifact.artifactId, sourceWorkspaceId: "workspace-1", targetDeviceId: task.targetDeviceId, targetConnectionRevision: task.targetConnectionRevision, acceptedAt: now };
  await coordinator.acceptArtifact("collaboration-1", accepted);
  const chunk: PcMobileArtifactChunkV1 = { transferId: offer.transferId, artifactId: artifact.artifactId, sourceWorkspaceId: "workspace-1", targetDeviceId: task.targetDeviceId, targetConnectionRevision: task.targetConnectionRevision, offset: 0, bytesBase64: Buffer.from(bytes).toString("base64") };
  await coordinator.receiveEnvelope(envelope({ schemaVersion: "1.0", messageId: "chunk-1", kind: "artifact_chunk", collaborationId: "collaboration-1", senderId: "pc-1", sequence: 2, task, payload: chunk, createdAt: now }));
  const complete: PcMobileArtifactCompleteV1 = { transferId: offer.transferId, artifactId: artifact.artifactId, sourceWorkspaceId: "workspace-1", targetDeviceId: task.targetDeviceId, targetConnectionRevision: task.targetConnectionRevision, sizeBytes: bytes.byteLength, contentSha256: digest, verification: "verified", verifiedAt: now };
  const result = await coordinator.completeArtifact("collaboration-1", complete, { verify: ({ transfer, artifactBytes }) => ({ verified: true, artifactId: transfer.artifactId, targetDeviceId: transfer.targetDeviceId, targetConnectionRevision: transfer.targetConnectionRevision, contentSha256: createHash("sha256").update(artifactBytes).digest("hex"), verificationRef: "target-readback-1" }) });
  assert.equal(result.transfer.state, "verified");
  assert.equal(result.collaboration.artifactTransfer?.state, "verified");
  assert.deepEqual(runtime.sent.map(item => item.message.kind), ["artifact_accept", "artifact_complete"]);
});

test("Mobile artifact coordinator rejects a receipt or proposal on the artifact receiver", async () => {
  const collaboration = new FakeCollaboration();
  const runtime = new FakeRuntime(collaboration);
  const coordinator = new MobileArtifactTransportCoordinatorV1({ runtime, collaboration, stagingStorage: new InMemoryMobileArtifactStagingStorage(), now: () => now });
  const message = { schemaVersion: "1.0", messageId: "proposal-1", kind: "proposal", collaborationId: "collaboration-1", senderId: "pc-1", sequence: 1, task, createdAt: now } as PcMobileCollaborationMessageV1;
  await assert.rejects(() => coordinator.receiveEnvelope(envelope(message)), /accepts PC offers and chunks only/u);
});

test("PC offers and chunks cannot change the reviewed project action or phone authorization before projection", async () => {
  const collaboration = new FakeCollaboration();
  const runtime = new FakeRuntime(collaboration);
  const coordinator = new MobileArtifactTransportCoordinatorV1({ runtime, collaboration, stagingStorage: new InMemoryMobileArtifactStagingStorage(), now: () => now });
  const projectAction = { actionId: "build-1", kind: "build", workspaceId: task.workspaceBindingId } as const;
  const reviewed = { ...task, projectAction, mobileAuthorizationRevision: "authorization:1" };
  collaboration.record = { ...collaboration.record, task: reviewed };
  const message = {
    schemaVersion: "1.0", messageId: "offer-1", kind: "artifact_offer", collaborationId: "collaboration-1",
    senderId: "pc-1", sequence: 1, task: reviewed, payload: offer, createdAt: now,
  } as const;
  const changes = [
    { ...reviewed, mobileJournalRevision: 2 },
    { ...reviewed, projectAction: { ...projectAction, actionId: "build-2" } },
    { ...reviewed, mobileAuthorizationRevision: "authorization:3" },
    task,
  ];
  for (const changed of changes) {
    await assert.rejects(coordinator.receiveEnvelope(envelope({ ...message, task: changed })), { code: "binding_mismatch" });
  }
  assert.equal(collaboration.record.lastPcSequence, 0);
  assert.equal(await coordinator.staging.read(offer.transferId), undefined);
  await coordinator.receiveEnvelope(envelope(message));
  const pins = { transferId: offer.transferId, artifactId: artifact.artifactId, sourceWorkspaceId: task.workspaceBindingId,
    targetDeviceId: task.targetDeviceId, targetConnectionRevision: task.targetConnectionRevision };
  await coordinator.acceptArtifact(message.collaborationId, { ...pins, acceptedAt: now });
  assert.deepEqual(runtime.sent[0]?.message.task, reviewed);
  const chunk = { ...message, messageId: "chunk-1", kind: "artifact_chunk", sequence: 2,
    payload: { ...pins, offset: 0, bytesBase64: Buffer.from(bytes).toString("base64") } } as const;
  for (const changed of changes) {
    await assert.rejects(coordinator.receiveEnvelope(envelope({ ...chunk, task: changed })), { code: "binding_mismatch" });
  }
  assert.equal(collaboration.record.lastPcSequence, 1);
  assert.equal((await coordinator.staging.read(offer.transferId))?.receivedBytes, 0);
  await coordinator.receiveEnvelope(envelope(chunk));
  assert.deepEqual(await coordinator.staging.readBytes(offer.transferId), bytes);

  await assert.rejects(coordinator.completeArtifact(message.collaborationId, {
    ...pins, sizeBytes: bytes.length, contentSha256: digest, verification: "verified", verifiedAt: now,
  }, { verify: () => {
    collaboration.record = { ...collaboration.record, task: { ...reviewed, mobileAuthorizationRevision: "authorization:3" } };
    return { verified: true, ...pins, contentSha256: digest };
  } }), { code: "binding_mismatch" });
  assert.deepEqual(runtime.sent.map(item => item.message.kind), ["artifact_accept"]);
  assert.equal((await coordinator.staging.read(offer.transferId))?.state, "receiving");
});
