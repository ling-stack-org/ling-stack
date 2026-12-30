import { isPcMobileSignedTransportEnvelopeV1, samePcMobileTaskBindingV1 } from "@ling-stack/contracts";
import type {
  PcMobileArtifactAcceptV1,
  PcMobileArtifactChunkV1,
  PcMobileArtifactCompleteV1,
  PcMobileArtifactOfferV1,
  PcMobileCollaborationMessageV1,
  PcMobileCollaborationV1,
  PcMobileArtifactTransferV1,
  PcMobileSignedTransportEnvelopeV1,
} from "@ling-stack/contracts";
import { canonicalizeJson, validatePcMobileArtifactRelayMessageV1, type PcMobileArtifactRelayBindingV1 } from "@ling-stack/remote-protocol";

import {
  MobileArtifactStagingManagerV1,
  type MobileArtifactStagingBindingV1,
  type MobileArtifactStagingStorageV1,
  type MobileArtifactTargetVerifierV1,
} from "./mobile-artifact-staging.ts";

type ArtifactOutboundMessage = Omit<PcMobileCollaborationMessageV1, "senderId" | "sequence" | "createdAt"> & { readonly createdAt?: string };

/** The structural subset of the signed runtime used by the Mobile artifact path. */
export interface MobileArtifactSignedRuntimeV1 {
  receive(envelope: PcMobileSignedTransportEnvelopeV1): PcMobileCollaborationV1;
  sendMessage(input: ArtifactOutboundMessage): Promise<PcMobileSignedTransportEnvelopeV1>;
}

/** Collaboration methods required to project the verified target readback. */
export interface MobileArtifactCollaborationV1 {
  get(collaborationId: string): PcMobileCollaborationV1;
  applyMessage(message: PcMobileCollaborationMessageV1, now: string): PcMobileCollaborationV1;
  recordArtifactVerification(collaborationId: string, verification: {
    readonly transferId: string;
    readonly verified: true;
    readonly artifactId: string;
    readonly targetDeviceId: string;
    readonly targetConnectionRevision: string;
    readonly contentSha256: string;
    readonly verificationRef?: string;
  }, now: string): PcMobileCollaborationV1;
}

export type MobileArtifactTransportErrorCodeV1 = "invalid_direction" | "binding_mismatch";

export class MobileArtifactTransportError extends Error {
  readonly code: MobileArtifactTransportErrorCodeV1;

  constructor(code: MobileArtifactTransportErrorCodeV1, message: string) {
    super(message);
    this.code = code;
    this.name = "MobileArtifactTransportError";
  }
}

export interface MobileArtifactTransportOptionsV1 {
  readonly runtime: MobileArtifactSignedRuntimeV1;
  readonly collaboration: MobileArtifactCollaborationV1;
  readonly staging?: MobileArtifactStagingManagerV1;
  readonly stagingStorage?: MobileArtifactStagingStorageV1;
  readonly now?: () => string;
  readonly createMessageId?: (kind: "artifact_accept" | "artifact_complete", transferId: string) => string;
}

/**
 * Connects the signed PC-Mobile runtime to Mobile's durable artifact receiver.
 * The runtime authenticates and projects the inbound envelope first. Byte
 * staging is then persisted, and local accept/completion messages are projected
 * through the same collaboration manager before the target verification is
 * committed. This is a product-path adapter, not a WebRTC implementation.
 */
export class MobileArtifactTransportCoordinatorV1 {
  readonly #runtime: MobileArtifactSignedRuntimeV1;
  readonly #collaboration: MobileArtifactCollaborationV1;
  readonly #staging: MobileArtifactStagingManagerV1;
  readonly #now: () => string;
  readonly #createMessageId: (kind: "artifact_accept" | "artifact_complete", transferId: string) => string;

  constructor(options: MobileArtifactTransportOptionsV1) {
    this.#runtime = options.runtime;
    this.#collaboration = options.collaboration;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#staging = options.staging ?? new MobileArtifactStagingManagerV1({ storage: options.stagingStorage, now: this.#now });
    this.#createMessageId = options.createMessageId ?? ((kind, transferId) => `${kind}-${transferId}-${this.#now()}`);
  }

  /** Authenticates and stages a PC-originated offer or chunk. */
  async receiveEnvelope(envelope: PcMobileSignedTransportEnvelopeV1): Promise<{
    readonly collaboration: PcMobileCollaborationV1;
    readonly transfer: PcMobileArtifactTransferV1;
  }> {
    if (!isPcMobileSignedTransportEnvelopeV1(envelope)) {
      throw new MobileArtifactTransportError("binding_mismatch", "Artifact envelope is invalid");
    }
    const kind = envelope.message.kind;
    if (kind !== "artifact_offer" && kind !== "artifact_chunk") {
      throw new MobileArtifactTransportError("invalid_direction", "Mobile artifact receiver accepts PC offers and chunks only");
    }
    const before = this.#collaboration.get(envelope.collaborationId);
    if (envelope.collaborationId !== before.collaborationId
      || envelope.senderId !== before.pcId || envelope.senderKind !== "pc" || envelope.recipientId !== before.mobileId
      || before.task.mobileOwnerId !== before.mobileId || !samePcMobileTaskBindingV1(envelope.message.task, before.task)) {
      throw new MobileArtifactTransportError("binding_mismatch", "Artifact envelope does not match the reviewed collaboration");
    }
    if (kind === "artifact_chunk") {
      const transfer = before.artifactTransfer;
      if (!transfer) throw new MobileArtifactTransportError("binding_mismatch", "Artifact chunk has no staged collaboration transfer");
      validatePcMobileArtifactRelayMessageV1(envelope.message, artifactRelayBinding(before, transfer));
    }
    const collaboration = this.#runtime.receive(envelope);
    assertSameCollaboration(before, collaboration);
    const binding: MobileArtifactStagingBindingV1 = { collaborationId: collaboration.collaborationId, task: collaboration.task };
    const transfer = kind === "artifact_offer"
      ? await this.#staging.stage(envelope.message.payload as PcMobileArtifactOfferV1, binding)
      : await this.#staging.append(envelope.message.payload as PcMobileArtifactChunkV1, binding);
    assertSameCollaboration(collaboration, this.#collaboration.get(envelope.collaborationId));
    return { collaboration, transfer };
  }

  /** Accepts a staged offer and emits the signed Mobile artifact_accept message. */
  async acceptArtifact(collaborationId: string, payload: PcMobileArtifactAcceptV1): Promise<{
    readonly collaboration: PcMobileCollaborationV1;
    readonly envelope: PcMobileSignedTransportEnvelopeV1;
  }> {
    const record = this.#collaboration.get(collaborationId);
    const binding = { collaborationId, task: record.task } satisfies MobileArtifactStagingBindingV1;
    await this.#staging.accept(payload, binding);
    const envelope = await this.sendLocal(record, "artifact_accept", payload);
    const collaboration = this.#collaboration.applyMessage(envelope.message, this.#now());
    assertSameCollaboration(record, collaboration);
    return { collaboration, envelope };
  }

  /** Verifies staged bytes against the target and emits artifact_complete. */
  async completeArtifact(collaborationId: string, payload: PcMobileArtifactCompleteV1, verifier: MobileArtifactTargetVerifierV1): Promise<{
    readonly collaboration: PcMobileCollaborationV1;
    readonly envelope: PcMobileSignedTransportEnvelopeV1;
    readonly transfer: Awaited<ReturnType<MobileArtifactStagingManagerV1["complete"]>>["transfer"];
    readonly complete: PcMobileArtifactCompleteV1;
  }> {
    const record = this.#collaboration.get(collaborationId);
    const binding = { collaborationId, task: record.task } satisfies MobileArtifactStagingBindingV1;
    const result = await this.#staging.complete(payload, binding, { verify: async input => {
      assertSameCollaboration(record, this.#collaboration.get(collaborationId));
      const readback = await verifier.verify(input);
      assertSameCollaboration(record, this.#collaboration.get(collaborationId));
      return readback;
    } });
    const envelope = await this.sendLocal(record, "artifact_complete", result.complete);
    const receiving = this.#collaboration.applyMessage(envelope.message, this.#now());
    assertSameCollaboration(record, receiving);
    const collaboration = this.#collaboration.recordArtifactVerification(collaborationId, {
      transferId: result.transfer.transferId,
      verified: true,
      artifactId: result.transfer.artifactId,
      targetDeviceId: result.transfer.targetDeviceId,
      targetConnectionRevision: result.transfer.targetConnectionRevision,
      contentSha256: result.transfer.contentSha256,
      ...(result.transfer.verificationRef === undefined ? {} : { verificationRef: result.transfer.verificationRef }),
    }, this.#now());
    assertSameCollaboration(receiving, collaboration);
    return { collaboration, envelope, transfer: result.transfer, complete: result.complete };
  }

  get staging(): MobileArtifactStagingManagerV1 { return this.#staging; }

  private async sendLocal(record: PcMobileCollaborationV1, kind: "artifact_accept" | "artifact_complete", payload: PcMobileArtifactAcceptV1 | PcMobileArtifactCompleteV1): Promise<PcMobileSignedTransportEnvelopeV1> {
    assertSameCollaboration(record, this.#collaboration.get(record.collaborationId));
    const message: ArtifactOutboundMessage = {
      schemaVersion: "1.0",
      messageId: this.#createMessageId(kind, payload.transferId),
      kind,
      collaborationId: record.collaborationId,
      task: record.task,
      payload,
      createdAt: this.#now(),
    };
    const envelope = await this.#runtime.sendMessage(message);
    assertSameCollaboration(record, this.#collaboration.get(record.collaborationId));
    if (!isPcMobileSignedTransportEnvelopeV1(envelope) || envelope.collaborationId !== record.collaborationId
      || envelope.senderKind !== "mobile" || envelope.senderId !== record.mobileId || envelope.recipientId !== record.pcId
      || envelope.message.kind !== kind || envelope.message.messageId !== message.messageId
      || !samePcMobileTaskBindingV1(envelope.message.task, record.task) || canonicalizeJson(envelope.message.payload) !== canonicalizeJson(payload)) {
      throw new MobileArtifactTransportError("binding_mismatch", "Artifact response does not match the reviewed collaboration");
    }
    return envelope;
  }
}

function assertSameCollaboration(before: PcMobileCollaborationV1, current: PcMobileCollaborationV1): void {
  if (before.collaborationId !== current.collaborationId || before.pcId !== current.pcId || before.mobileId !== current.mobileId
    || !samePcMobileTaskBindingV1(before.task, current.task)) {
    throw new MobileArtifactTransportError("binding_mismatch", "Artifact collaboration changed during delivery");
  }
}

function artifactRelayBinding(record: PcMobileCollaborationV1, transfer: NonNullable<PcMobileCollaborationV1["artifactTransfer"]>): PcMobileArtifactRelayBindingV1 {
  return {
    reviewedTask: record.task,
    collaborationId: record.collaborationId,
    taskId: record.task.taskId,
    mobileOwnerId: record.task.mobileOwnerId,
    workspaceBindingId: record.task.workspaceBindingId ?? record.task.mobileOwnerId,
    transferId: transfer.transferId,
    artifactId: transfer.artifactId,
    targetDeviceId: transfer.targetDeviceId,
    targetConnectionRevision: transfer.targetConnectionRevision,
    totalBytes: transfer.totalBytes,
    contentSha256: transfer.contentSha256,
  };
}
