import { isDeepStrictEqual } from "node:util";
import type {
  DeveloperArtifactPinV1,
  PcMobileArtifactAcceptV1,
  PcMobileArtifactChunkV1,
  PcMobileArtifactCompleteV1,
  PcMobileArtifactOfferV1,
  PcMobileArtifactTransferV1,
  PcMobileCollaborationV1,
  PcMobileCollaborationMessageV1,
  PcMobileReceiptV1,
  PcMobileTaskBindingV1,
} from "@ling-stack/contracts";
import {
  isPcMobileArtifactAcceptV1,
  isPcMobileArtifactChunkV1,
  isPcMobileArtifactCompleteV1,
  isPcMobileArtifactOfferV1,
  isPcMobileCollaborationV1,
  isPcMobileCollaborationMessageV1,
  isPcMobileReceiptV1,
  samePcMobileTaskBindingV1,
} from "@ling-stack/contracts";
import type { SqlitePcMobileCollaborationStore, VersionedPcMobileCollaborationV1 } from "./storage/sqlite/pc-mobile-collaboration-store.js";

export class PcMobileCollaborationError extends Error {
  constructor(readonly code: "duplicate" | "missing" | "stale_revision" | "wrong_owner" | "invalid_message" | "artifact_conflict", message: string) { super(message); this.name = "PcMobileCollaborationError"; }
}

export interface PcMobileCollaborationPersistence {
  getVersioned(collaborationId: string): VersionedPcMobileCollaborationV1 | undefined;
  save(record: PcMobileCollaborationV1, expectedRevision?: number): VersionedPcMobileCollaborationV1;
  readAppliedMessage?(collaborationId: string, messageId: string): PcMobileCollaborationMessageV1 | undefined;
  saveAppliedMessage?(record: PcMobileCollaborationV1, message: PcMobileCollaborationMessageV1, expectedRevision?: number): VersionedPcMobileCollaborationV1;
  hasMessage(collaborationId: string, messageId: string): boolean;
  recordMessage(collaborationId: string, messageId: string, sequence: number, createdAt: string): boolean;
}

export interface PcMobileCollaborationManagerOptions {
  readonly persistence?: PcMobileCollaborationPersistence | SqlitePcMobileCollaborationStore;
}

export class PcMobileCollaborationManager {
  private readonly records = new Map<string, PcMobileCollaborationV1>();
  private readonly messages = new Map<string, PcMobileCollaborationMessageV1>();
  private readonly persistence?: PcMobileCollaborationPersistence;
  private readonly revisions = new Map<string, number>();

  constructor(options: PcMobileCollaborationManagerOptions = {}) {
    this.persistence = options.persistence;
  }

  create(collaborationId: string, pcId: string, mobileId: string, task: PcMobileTaskBindingV1, now: string): PcMobileCollaborationV1 {
    if (this.records.has(collaborationId)) throw new PcMobileCollaborationError("duplicate", `Collaboration already exists: ${collaborationId}`);
    const record: PcMobileCollaborationV1 = { schemaVersion: "1.0", collaborationId, state: "offered", task, pcId, mobileId, lastMobileRevision: task.mobileJournalRevision, lastPcSequence: 0, lastMobileSequence: 0, updatedAt: now };
    return this.save(record);
  }
  get(collaborationId: string): PcMobileCollaborationV1 {
    const persisted = this.persistence?.getVersioned(collaborationId);
    if (persisted) {
      this.revisions.set(collaborationId, persisted.revision);
      this.records.set(collaborationId, persisted.record);
      return persisted.record;
    }
    const current = this.records.get(collaborationId);
    if (current) return current;
    throw new PcMobileCollaborationError("missing", `Unknown collaboration: ${collaborationId}`);
  }
  accept(collaborationId: string, mobileJournalRevision: number, now: string): PcMobileCollaborationV1 { const record = this.get(collaborationId); this.assertRevision(record, mobileJournalRevision); return this.save({ ...record, state: "accepted", lastMobileRevision: mobileJournalRevision, updatedAt: now }); }
  offerArtifact(collaborationId: string, artifact: DeveloperArtifactPinV1, transferId: string, expiresAt: string, now: string, sizeBytes?: number): PcMobileArtifactOfferV1 {
    const record = this.get(collaborationId);
    // Legacy collaborations predate an explicit workspace binding. Preserve their
    // owner-scoped source identity while requiring newer records to carry the
    // exact workspace selected by the Mobile owner.
    const offer: PcMobileArtifactOfferV1 = {
      artifact,
      sourceWorkspaceId: record.task.projectAction?.workspaceId ?? record.task.workspaceBindingId ?? record.task.mobileOwnerId,
      transferId,
      expiresAt,
      ...(sizeBytes === undefined ? {} : { sizeBytes }),
    };
    if (!isPcMobileArtifactOfferV1(offer) || Date.parse(expiresAt) <= Date.parse(now)) throw new PcMobileCollaborationError("invalid_message", "Artifact offer is invalid or expired");
    const artifactTransfer = sizeBytes === undefined ? undefined : this.createArtifactTransfer(offer, record.task, now);
    this.save({ ...record, state: "running", pendingArtifact: offer, ...(artifactTransfer ? { artifactTransfer } : {}), updatedAt: now });
    return offer;
  }
  recordReceipt(collaborationId: string, receipt: PcMobileReceiptV1, now: string): PcMobileCollaborationV1 {
    return this.save(this.withReceipt(this.get(collaborationId), receipt, now));
  }

  private readAppliedMessage(message: PcMobileCollaborationMessageV1): PcMobileCollaborationMessageV1 | undefined {
    return this.messages.get(JSON.stringify([message.collaborationId, message.messageId]))
      ?? this.persistence?.readAppliedMessage?.(message.collaborationId, message.messageId);
  }

  /** A retried ID alone cannot authorize an earlier, uncommitted outbox entry. */
  hasAppliedMessage(message: PcMobileCollaborationMessageV1): boolean {
    return isDeepStrictEqual(this.readAppliedMessage(message), message);
  }

  /** Stage an outbound envelope only once a new message has passed the collaboration rules. */
  applyMessage(message: PcMobileCollaborationMessageV1, now: string, beforeCommit?: () => void): PcMobileCollaborationV1 {
    if (!isPcMobileCollaborationMessageV1(message)) throw new PcMobileCollaborationError("invalid_message", "Invalid PC-Mobile collaboration message");
    const record = this.get(message.collaborationId);
    if (!samePcMobileTaskBindingV1(message.task, record.task)) {
      throw new PcMobileCollaborationError("wrong_owner", "Message target does not match collaboration");
    }
    const previous = this.readAppliedMessage(message);
    if (previous) {
      if (!isDeepStrictEqual(previous, message)) throw new PcMobileCollaborationError("invalid_message", "Message ID is bound to another message");
      return record;
    }
    const senderIsMobile = message.senderId === record.mobileId;
    const lastSenderSequence = senderIsMobile ? (record.lastMobileSequence ?? 0) : record.lastPcSequence;
    if (message.sequence <= lastSenderSequence) {
      // Earlier SQLite rows have only an ID, sequence and timestamp. A receipt also has a materialized owner result.
      if (this.persistence?.hasMessage(message.collaborationId, message.messageId) && message.sequence === lastSenderSequence
        && (message.kind !== "receipt" || isDeepStrictEqual(record.lastReceipt, message.payload))) return record;
      throw new PcMobileCollaborationError("stale_revision", "Message sequence is stale");
    }
    const sequenced = senderIsMobile
      ? { ...record, lastMobileSequence: message.sequence, updatedAt: now }
      : { ...record, lastPcSequence: message.sequence, updatedAt: now };
    let next = sequenced;
    if (message.kind === "receipt" && isPcMobileReceiptV1(message.payload)) {
      next = this.withReceipt(sequenced, message.payload, now);
    } else if (message.kind === "artifact_offer" && isPcMobileArtifactOfferV1(message.payload)) {
      this.assertArtifactSender(record, message.senderId, "pc");
      const expectedWorkspace = record.task.projectAction?.workspaceId ?? record.task.workspaceBindingId ?? record.task.mobileOwnerId;
      if (message.payload.sourceWorkspaceId !== expectedWorkspace) {
        throw new PcMobileCollaborationError("wrong_owner", "Artifact offer workspace does not match collaboration");
      }
      if (Date.parse(message.payload.expiresAt) <= Date.parse(now)) {
        throw new PcMobileCollaborationError("invalid_message", "Artifact offer is expired");
      }
      next = { ...sequenced, state: "running", pendingArtifact: message.payload,
        ...(message.payload.sizeBytes === undefined ? { artifactTransfer: undefined } : { artifactTransfer: this.createArtifactTransfer(message.payload, record.task, now) }) };
    } else if (message.kind === "artifact_accept" && isPcMobileArtifactAcceptV1(message.payload)) {
      this.assertArtifactSender(record, message.senderId, "mobile");
      const transfer = this.requireArtifactTransfer(record, message.payload.transferId);
      this.assertArtifactBinding(record, message.payload);
      if (transfer.state !== "offered" || transfer.artifactId !== message.payload.artifactId) {
        throw new PcMobileCollaborationError("artifact_conflict", "Artifact transfer is not awaiting acceptance");
      }
      next = { ...sequenced, artifactTransfer: { ...transfer, state: "accepted", updatedAt: now } };
    } else if (message.kind === "artifact_chunk" && isPcMobileArtifactChunkV1(message.payload)) {
      this.assertArtifactSender(record, message.senderId, "pc");
      const transfer = this.requireArtifactTransfer(record, message.payload.transferId);
      this.assertArtifactBinding(record, message.payload);
      const chunkBytes = decodedBase64Bytes(message.payload.bytesBase64);
      if (transfer.state !== "accepted" && transfer.state !== "receiving") {
        throw new PcMobileCollaborationError("artifact_conflict", "Artifact transfer is not receiving chunks");
      }
      if (message.payload.offset !== transfer.receivedBytes || transfer.receivedBytes + chunkBytes > transfer.totalBytes) {
        throw new PcMobileCollaborationError("artifact_conflict", "Artifact chunk offset or size does not match the transfer");
      }
      next = { ...sequenced, artifactTransfer: { ...transfer, state: "receiving", receivedBytes: transfer.receivedBytes + chunkBytes, updatedAt: now } };
    } else if (message.kind === "artifact_complete" && isPcMobileArtifactCompleteV1(message.payload)) {
      this.assertArtifactSender(record, message.senderId, "mobile");
      const transfer = this.requireArtifactTransfer(record, message.payload.transferId);
      this.assertArtifactBinding(record, message.payload);
      if (transfer.state !== "receiving" || transfer.receivedBytes !== transfer.totalBytes
        || message.payload.sizeBytes !== transfer.totalBytes || message.payload.contentSha256 !== record.pendingArtifact?.artifact.contentSha256) {
        throw new PcMobileCollaborationError("artifact_conflict", "Artifact completion does not match the staged transfer");
      }
      // The signed completion message is only a claim. Bytes and target
      // readback are verified by PcMobileArtifactTransferManager before the
      // collaboration can be marked verified.
      next = sequenced;
    }
    beforeCommit?.();
    if (this.persistence?.saveAppliedMessage) {
      const persisted = this.persistence.saveAppliedMessage(next, message, this.revisions.get(record.collaborationId));
      this.revisions.set(record.collaborationId, persisted.revision);
      this.records.set(record.collaborationId, persisted.record);
    } else {
      this.save(next);
      this.persistence?.recordMessage(message.collaborationId, message.messageId, message.sequence, message.createdAt);
    }
    if (!this.persistence?.readAppliedMessage) this.messages.set(JSON.stringify([message.collaborationId, message.messageId]), message);
    return this.get(record.collaborationId);
  }

  private withReceipt(record: PcMobileCollaborationV1, receipt: PcMobileReceiptV1, now: string): PcMobileCollaborationV1 {
    if (receipt.taskId !== record.task.taskId) throw new PcMobileCollaborationError("wrong_owner", "Receipt task does not match collaboration");
    this.assertRevision(record, receipt.mobileJournalRevision);
    return {
      ...record, state: receipt.status === "unknown" ? "unknown" : receipt.status === "succeeded" || receipt.status === "failed" ? "completed" : "running",
      lastMobileRevision: receipt.mobileJournalRevision, lastReceipt: receipt, pendingArtifact: undefined, updatedAt: now,
    };
  }
  private createArtifactTransfer(offer: PcMobileArtifactOfferV1, task: PcMobileTaskBindingV1, now: string): PcMobileArtifactTransferV1 {
    if (offer.sizeBytes === undefined) throw new PcMobileCollaborationError("invalid_message", "Artifact offer size is required for byte transfer");
    return {
      transferId: offer.transferId, artifactId: offer.artifact.artifactId, contentSha256: offer.artifact.contentSha256, sourceWorkspaceId: offer.sourceWorkspaceId,
      targetDeviceId: task.targetDeviceId, targetConnectionRevision: task.targetConnectionRevision,
      totalBytes: offer.sizeBytes, receivedBytes: 0, state: "offered", updatedAt: now,
    };
  }
  private requireArtifactTransfer(record: PcMobileCollaborationV1, transferId: string): PcMobileArtifactTransferV1 {
    if (!record.artifactTransfer || record.artifactTransfer.transferId !== transferId) {
      throw new PcMobileCollaborationError("artifact_conflict", "Artifact transfer is not bound to the collaboration");
    }
    return record.artifactTransfer;
  }
  private assertArtifactBinding(record: PcMobileCollaborationV1, payload: PcMobileArtifactAcceptV1 | PcMobileArtifactChunkV1 | PcMobileArtifactCompleteV1): void {
    const expectedWorkspace = record.task.projectAction?.workspaceId ?? record.task.workspaceBindingId ?? record.task.mobileOwnerId;
    if (payload.sourceWorkspaceId !== expectedWorkspace || payload.targetDeviceId !== record.task.targetDeviceId
      || payload.targetConnectionRevision !== record.task.targetConnectionRevision
      || payload.artifactId !== record.pendingArtifact?.artifact.artifactId) {
      throw new PcMobileCollaborationError("wrong_owner", "Artifact transfer binding does not match the collaboration target");
    }
  }
  private assertArtifactSender(record: PcMobileCollaborationV1, senderId: string, kind: "pc" | "mobile"): void {
    const expected = kind === "pc" ? record.pcId : record.mobileId;
    if (senderId !== expected) throw new PcMobileCollaborationError("wrong_owner", `Artifact ${kind} message sender does not match collaboration`);
  }
  /** Commit byte-digest and target-channel evidence after a complete message is applied. */
  recordArtifactVerification(
    collaborationId: string,
    verification: {
      readonly transferId: string;
      readonly verified: true;
      readonly artifactId: string;
      readonly targetDeviceId: string;
      readonly targetConnectionRevision: string;
      readonly contentSha256: string;
      readonly verificationRef?: string;
    },
    now: string,
  ): PcMobileCollaborationV1 {
    const record = this.get(collaborationId);
    const transfer = this.requireArtifactTransfer(record, verification.transferId);
    if (transfer.state !== "receiving" || verification.verified !== true || verification.artifactId !== transfer.artifactId
      || verification.targetDeviceId !== transfer.targetDeviceId || verification.targetConnectionRevision !== transfer.targetConnectionRevision
      || transfer.receivedBytes !== transfer.totalBytes || verification.contentSha256 !== transfer.contentSha256) {
      throw new PcMobileCollaborationError("artifact_conflict", "Artifact verification does not match the staged transfer");
    }
    return this.save({ ...record, artifactTransfer: {
      ...transfer, state: "verified", updatedAt: now, ...(verification.verificationRef ? { verificationRef: verification.verificationRef } : {}),
    } });
  }
  private assertRevision(record: PcMobileCollaborationV1, revision: number): void { if (revision < record.lastMobileRevision) throw new PcMobileCollaborationError("stale_revision", `Mobile journal revision ${revision} is stale`); }
  private save(record: PcMobileCollaborationV1): PcMobileCollaborationV1 {
    if (!isPcMobileCollaborationV1(record)) throw new PcMobileCollaborationError("invalid_message", "Invalid collaboration state");
    const currentRevision = this.revisions.get(record.collaborationId);
    const persisted = this.persistence?.save(record, currentRevision);
    if (persisted) this.revisions.set(record.collaborationId, persisted.revision);
    this.records.set(record.collaborationId, record);
    return record;
  }
}

function decodedBase64Bytes(value: string): number {
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return value.length / 4 * 3 - padding;
}
