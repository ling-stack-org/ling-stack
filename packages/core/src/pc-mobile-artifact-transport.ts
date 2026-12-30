import { createHash, randomUUID } from "node:crypto";

import {
  isPcMobileArtifactAcceptV1,
  isPcMobileArtifactCompleteV1,
  type DeveloperArtifactPinV1,
  type PcMobileArtifactAcceptV1,
  type PcMobileArtifactCompleteV1,
  type PcMobileArtifactOfferV1,
  type PcMobileCollaborationMessageV1,
  type PcMobileCollaborationV1,
  type PcMobileSignedTransportEnvelopeV1,
} from "@ling-stack/contracts";

import { PcMobileCollaborationManager } from "./pc-mobile-collaboration.js";
import {
  PcMobileArtifactTransferError,
  PcMobileArtifactTransferManager,
  type PcMobileArtifactTargetChannelV1,
} from "./pc-mobile-artifact-transfer.js";
import type { PcMobileSignedTransportMessageInputV1, PcMobileSignedTransportRuntime } from "./pc-mobile-signed-transport-runtime.js";

export type PcMobileArtifactTransportRuntimeV1 = Pick<PcMobileSignedTransportRuntime, "sendMessage" | "receive">;

export interface PcMobileArtifactTransportOptionsV1 {
  readonly runtime: PcMobileArtifactTransportRuntimeV1;
  readonly collaboration: PcMobileCollaborationManager;
  readonly transfer?: PcMobileArtifactTransferManager;
  readonly targetChannel: PcMobileArtifactTargetChannelV1;
  readonly now?: () => string;
  readonly createTransferId?: () => string;
  readonly createMessageId?: (kind: PcMobileCollaborationMessageV1["kind"], transferId: string) => string;
}

export type PcMobileArtifactTransportErrorCodeV1 =
  | "invalid_direction"
  | "binding_mismatch"
  | "digest_mismatch"
  | "transfer_unavailable";

export class PcMobileArtifactTransportError extends Error {
  constructor(readonly code: PcMobileArtifactTransportErrorCodeV1, message: string, readonly cause?: unknown) {
    super(message);
    this.name = "PcMobileArtifactTransportError";
  }
}

/**
 * PC-side source adapter for the signed artifact path. It keeps the byte
 * journal in the transfer manager, sends only typed collaboration messages,
 * and commits verification only after the target channel confirms the exact
 * digest and target binding.
 */
export class PcMobileArtifactTransportCoordinatorV1 {
  readonly #runtime: PcMobileArtifactTransportRuntimeV1;
  readonly #collaboration: PcMobileCollaborationManager;
  readonly #transfer: PcMobileArtifactTransferManager;
  readonly #targetChannel: PcMobileArtifactTargetChannelV1;
  readonly #now: () => string;
  readonly #createTransferId: () => string;
  readonly #createMessageId: (kind: PcMobileCollaborationMessageV1["kind"], transferId: string) => string;
  readonly #chunkBytes: number;

  constructor(options: PcMobileArtifactTransportOptionsV1 & { readonly chunkBytes?: number }) {
    if (!Number.isSafeInteger(options.chunkBytes ?? 64 * 1024) || (options.chunkBytes ?? 64 * 1024) < 1 || (options.chunkBytes ?? 64 * 1024) > 64 * 1024) {
      throw new PcMobileArtifactTransportError("transfer_unavailable", "Artifact chunk size must be between 1 and 64 KiB");
    }
    this.#runtime = options.runtime;
    this.#collaboration = options.collaboration;
    this.#transfer = options.transfer ?? new PcMobileArtifactTransferManager({ now: options.now });
    this.#targetChannel = options.targetChannel;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#createTransferId = options.createTransferId ?? (() => randomUUID());
    this.#createMessageId = options.createMessageId ?? ((kind, transferId) => `${kind}-${transferId}-${randomUUID()}`);
    this.#chunkBytes = options.chunkBytes ?? 64 * 1024;
  }

  /** Stages the PC bytes and publishes one signed artifact offer. */
  async offerArtifact(
    collaborationId: string,
    artifact: DeveloperArtifactPinV1,
    artifactBytes: Uint8Array,
    expiresAt: string,
  ): Promise<{ readonly collaboration: PcMobileCollaborationV1; readonly offer: PcMobileArtifactOfferV1; readonly envelope: PcMobileSignedTransportEnvelopeV1 }> {
    if (!(artifactBytes instanceof Uint8Array) || artifactBytes.byteLength === 0) {
      throw new PcMobileArtifactTransportError("transfer_unavailable", "Artifact bytes must be a non-empty Uint8Array");
    }
    const digest = sha256Hex(artifactBytes);
    if (digest !== artifact.contentSha256) throw new PcMobileArtifactTransportError("digest_mismatch", "Artifact bytes do not match the pinned digest");
    const record = this.#collaboration.get(collaborationId);
    const offer = this.#collaboration.offerArtifact(collaborationId, artifact, this.#createTransferId(), expiresAt, this.#now(), artifactBytes.byteLength);
    this.#transfer.stage(offer, record.task);
    const envelope = await this.#sendLocal(record, "artifact_offer", offer);
    return { collaboration: this.#collaboration.get(collaborationId), offer, envelope };
  }

  /** Authenticates a Mobile accept or completion and drives the next PC step. */
  async receiveEnvelope(envelope: PcMobileSignedTransportEnvelopeV1, artifactBytes: Uint8Array): Promise<{
    readonly collaboration: PcMobileCollaborationV1;
    readonly transfer: ReturnType<PcMobileArtifactTransferManager["read"]>;
  }> {
    if (envelope.message.kind !== "artifact_accept" && envelope.message.kind !== "artifact_complete") {
      throw new PcMobileArtifactTransportError("invalid_direction", "PC artifact coordinator accepts Mobile accept or completion messages only");
    }
    const record = this.#runtime.receive(envelope);
    if (envelope.senderId !== record.mobileId || envelope.senderKind !== "mobile" || envelope.recipientId !== record.pcId) {
      throw new PcMobileArtifactTransportError("binding_mismatch", "Artifact envelope sender or recipient does not match the collaboration");
    }
    if (envelope.message.kind === "artifact_accept") {
      const payload = envelope.message.payload;
      if (!isPcMobileArtifactAcceptV1(payload)) throw new PcMobileArtifactTransportError("binding_mismatch", "Artifact accept payload is invalid");
      await this.#sendChunks(record, payload, artifactBytes);
      return { collaboration: this.#collaboration.get(record.collaborationId), transfer: this.#transfer.read(payload.transferId) };
    }
    const payload = envelope.message.payload;
    if (!isPcMobileArtifactCompleteV1(payload)) throw new PcMobileArtifactTransportError("binding_mismatch", "Artifact completion payload is invalid");
    const transfer = this.#transfer.read(payload.transferId);
    if (!transfer) throw new PcMobileArtifactTransportError("transfer_unavailable", "Artifact transfer is not staged");
    const verified = await this.#transfer.complete(payload.transferId, this.#targetChannel);
    const collaboration = this.#collaboration.recordArtifactVerification(record.collaborationId, {
      transferId: verified.transferId,
      verified: true,
      artifactId: verified.artifactId,
      targetDeviceId: verified.targetDeviceId,
      targetConnectionRevision: verified.targetConnectionRevision,
      contentSha256: verified.contentSha256,
      ...(payload.verificationRef ?? verified.verificationRef) === undefined ? {} : { verificationRef: payload.verificationRef ?? verified.verificationRef },
    }, this.#now());
    return { collaboration, transfer: verified };
  }

  async #sendChunks(record: PcMobileCollaborationV1, accept: PcMobileArtifactAcceptV1, artifactBytes: Uint8Array): Promise<void> {
    const offer = record.pendingArtifact;
    if (!offer || offer.transferId !== accept.transferId || offer.sizeBytes !== artifactBytes.byteLength) {
      throw new PcMobileArtifactTransportError("binding_mismatch", "Artifact accept does not match the offered bytes");
    }
    if (sha256Hex(artifactBytes) !== offer.artifact.contentSha256) {
      throw new PcMobileArtifactTransportError("digest_mismatch", "Artifact bytes no longer match the offered digest");
    }
    const transfer = this.#transfer.read(accept.transferId);
    if (!transfer) throw new PcMobileArtifactTransportError("transfer_unavailable", "Artifact transfer is not staged");
    if (transfer.state === "offered") this.#transfer.accept(accept.transferId);
    let offset = this.#transfer.read(accept.transferId)?.receivedBytes ?? 0;
    while (offset < artifactBytes.byteLength) {
      const chunk = artifactBytes.subarray(offset, Math.min(offset + this.#chunkBytes, artifactBytes.byteLength));
      const payload = {
        transferId: accept.transferId,
        artifactId: accept.artifactId,
        sourceWorkspaceId: accept.sourceWorkspaceId,
        targetDeviceId: accept.targetDeviceId,
        targetConnectionRevision: accept.targetConnectionRevision,
        offset,
        bytesBase64: Buffer.from(chunk).toString("base64"),
      } as const;
      this.#transfer.append(accept.transferId, offset, payload.bytesBase64);
      const envelope = await this.#sendLocal(record, "artifact_chunk", payload);
      this.#collaboration.applyMessage(envelope.message, this.#now());
      offset += chunk.byteLength;
    }
  }

  async #sendLocal(record: PcMobileCollaborationV1, kind: "artifact_offer" | "artifact_chunk", payload: NonNullable<PcMobileCollaborationMessageV1["payload"]>): Promise<PcMobileSignedTransportEnvelopeV1> {
    const input = {
      schemaVersion: "1.0" as const,
      messageId: this.#createMessageId(kind, "transferId" in payload && typeof payload.transferId === "string" ? payload.transferId : record.collaborationId),
      kind,
      collaborationId: record.collaborationId,
      task: record.task,
      payload,
      createdAt: this.#now(),
    } as PcMobileSignedTransportMessageInputV1;
    const envelope = await this.#runtime.sendMessage(input);
    if (kind === "artifact_offer") this.#collaboration.applyMessage(envelope.message, this.#now());
    return envelope;
  }
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}
