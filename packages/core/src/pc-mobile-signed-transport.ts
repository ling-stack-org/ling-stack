import {
  canonicalPcMobileSignedTransportV1,
  isPcMobileSignedTransportEnvelopeV1,
  pcMobileSignedTransportSigningTextV1,
  samePcMobileTaskBindingV1,
  type PcMobileCollaborationMessageV1,
  type PcMobileCollaborationV1,
  type PcMobileSignedTransportEnvelopeV1,
  type PcMobileSignedTransportPeerKindV1,
  type PcMobileSignedTransportUnsignedV1,
} from "@ling-stack/contracts";

export interface PcMobileSignedTransportSignerV1 {
  sign(unsigned: PcMobileSignedTransportUnsignedV1): string;
}

export interface PcMobileSignedTransportVerifierV1 {
  verify(unsigned: PcMobileSignedTransportUnsignedV1, signature: string): boolean;
}

export interface PcMobileSignedTransportStoreV1 {
  readNonce(collaborationId: string, senderId: string, nonce: string): PcMobileSignedTransportEnvelopeV1 | undefined;
  readLastSequence(collaborationId: string, senderId: string): number;
  append(envelope: PcMobileSignedTransportEnvelopeV1, digest: string): void;
}

/** Durable delivery state used by the PC-Mobile runtime before a peer acknowledges a send. */
export interface PcMobileSignedTransportOutboxStoreV1 {
  readLastOutgoingSequence(collaborationId: string, senderId: string): number;
  enqueueOutgoing(envelope: PcMobileSignedTransportEnvelopeV1): void;
  listPendingOutgoing(collaborationId: string, senderId: string): readonly PcMobileSignedTransportEnvelopeV1[];
  listPendingOutgoingCollaborations(senderId: string): readonly string[];
  markOutgoingDelivered(transportId: string): void;
}

export class InMemoryPcMobileSignedTransportStore implements PcMobileSignedTransportStoreV1, PcMobileSignedTransportOutboxStoreV1 {
  readonly #envelopes = new Map<string, { readonly envelope: PcMobileSignedTransportEnvelopeV1; readonly digest: string }>();
  readonly #lastSequences = new Map<string, number>();
  readonly #lastOutgoingSequences = new Map<string, number>();
  readonly #outbox = new Map<string, PcMobileSignedTransportEnvelopeV1>();

  readNonce(collaborationId: string, senderId: string, nonce: string): PcMobileSignedTransportEnvelopeV1 | undefined {
    return this.#envelopes.get(nonceKey(collaborationId, senderId, nonce))?.envelope;
  }

  readLastSequence(collaborationId: string, senderId: string): number {
    return this.#lastSequences.get(sequenceKey(collaborationId, senderId)) ?? 0;
  }

  append(envelope: PcMobileSignedTransportEnvelopeV1, digest: string): void {
    const key = nonceKey(envelope.collaborationId, envelope.senderId, envelope.nonce);
    const existing = this.#envelopes.get(key);
    if (existing) {
      if (existing.digest !== digest) throw new PcMobileSignedTransportError("replay_conflict", "transport nonce is bound to another envelope");
      return;
    }
    const sequenceKeyValue = sequenceKey(envelope.collaborationId, envelope.senderId);
    const last = this.#lastSequences.get(sequenceKeyValue) ?? 0;
    if (envelope.sequence <= last) throw new PcMobileSignedTransportError("sequence_conflict", "transport sequence is stale");
    this.#envelopes.set(key, { envelope, digest });
    this.#lastSequences.set(sequenceKeyValue, envelope.sequence);
  }

  readLastOutgoingSequence(collaborationId: string, senderId: string): number {
    return this.#lastOutgoingSequences.get(sequenceKey(collaborationId, senderId)) ?? 0;
  }

  enqueueOutgoing(envelope: PcMobileSignedTransportEnvelopeV1): void {
    const existing = [...this.#outbox.values()].find(item => item.transportId === envelope.transportId);
    if (existing) {
      if (canonicalPcMobileSignedTransportV1(existing) !== canonicalPcMobileSignedTransportV1(envelope)) throw new PcMobileSignedTransportError("replay_conflict", "transport id is bound to another envelope");
      return;
    }
    const last = this.readLastOutgoingSequence(envelope.collaborationId, envelope.senderId);
    if (envelope.sequence <= last) throw new PcMobileSignedTransportError("sequence_conflict", "outgoing transport sequence is stale");
    this.#outbox.set(envelope.transportId, envelope);
    this.#lastOutgoingSequences.set(sequenceKey(envelope.collaborationId, envelope.senderId), envelope.sequence);
  }

  listPendingOutgoing(collaborationId: string, senderId: string): readonly PcMobileSignedTransportEnvelopeV1[] {
    return [...this.#outbox.values()]
      .filter(envelope => envelope.collaborationId === collaborationId && envelope.senderId === senderId)
      .sort((left, right) => left.sequence - right.sequence);
  }

  listPendingOutgoingCollaborations(senderId: string): readonly string[] {
    return [...new Set([...this.#outbox.values()].filter(envelope => envelope.senderId === senderId).map(envelope => envelope.collaborationId))];
  }

  markOutgoingDelivered(transportId: string): void {
    this.#outbox.delete(transportId);
  }
}

export type PcMobileSignedTransportErrorCodeV1 =
  | "invalid_envelope"
  | "collaboration_mismatch"
  | "sender_mismatch"
  | "recipient_mismatch"
  | "role_mismatch"
  | "epoch_mismatch"
  | "target_changed"
  | "signature_invalid"
  | "replay_conflict"
  | "sequence_conflict";

export class PcMobileSignedTransportError extends Error {
  constructor(readonly code: PcMobileSignedTransportErrorCodeV1, message: string) {
    super(message);
    this.name = "PcMobileSignedTransportError";
  }
}

export interface PcMobileSignedTransportManagerOptionsV1 {
  readonly verifier: PcMobileSignedTransportVerifierV1;
  readonly resolvePeerEpoch: (peerId: string) => number | undefined;
  readonly store?: PcMobileSignedTransportStoreV1;
}

/**
 * Canonical bytes for a PC-Mobile signed transport envelope.  The signature is
 * deliberately excluded and a domain prefix prevents cross-protocol reuse.
 */
export function pcMobileSignedTransportSigningBytesV1(unsigned: PcMobileSignedTransportUnsignedV1): Uint8Array {
  return new TextEncoder().encode(pcMobileSignedTransportSigningTextV1(unsigned));
}

export class PcMobileSignedTransportManager {
  readonly #verifier: PcMobileSignedTransportVerifierV1;
  readonly #resolvePeerEpoch: (peerId: string) => number | undefined;
  readonly store: PcMobileSignedTransportStoreV1;

  constructor(options: PcMobileSignedTransportManagerOptionsV1) {
    this.#verifier = options.verifier;
    this.#resolvePeerEpoch = options.resolvePeerEpoch;
    this.store = options.store ?? new InMemoryPcMobileSignedTransportStore();
  }

  createEnvelope(input: {
    readonly transportId: string;
    readonly collaborationId: string;
    readonly senderId: string;
    readonly senderKind: PcMobileSignedTransportPeerKindV1;
    readonly senderEpoch: number;
    readonly recipientId: string;
    readonly recipientKind: PcMobileSignedTransportPeerKindV1;
    readonly recipientEpoch: number;
    readonly sequence: number;
    readonly nonce: string;
    readonly task: PcMobileCollaborationMessageV1["task"];
    readonly message: PcMobileCollaborationMessageV1;
    readonly signer: PcMobileSignedTransportSignerV1;
  }): PcMobileSignedTransportEnvelopeV1 {
    if (!samePcMobileTaskBindingV1(input.task, input.message.task)) {
      throw new PcMobileSignedTransportError("target_changed", "message differs from the selected collaboration task");
    }
    const unsigned: PcMobileSignedTransportUnsignedV1 = {
      schemaVersion: "1.0",
      transportId: input.transportId,
      collaborationId: input.collaborationId,
      senderId: input.senderId,
      senderKind: input.senderKind,
      senderEpoch: input.senderEpoch,
      recipientId: input.recipientId,
      recipientKind: input.recipientKind,
      recipientEpoch: input.recipientEpoch,
      sequence: input.sequence,
      nonce: input.nonce,
      targetDeviceId: input.task.targetDeviceId,
      targetConnectionRevision: input.task.targetConnectionRevision,
      createdAt: input.message.createdAt,
      message: input.message,
    };
    const signature = input.signer.sign(unsigned);
    const envelope = { ...unsigned, signature };
    if (!isPcMobileSignedTransportEnvelopeV1(envelope)) throw new PcMobileSignedTransportError("invalid_envelope", "signed transport envelope is invalid");
    return envelope;
  }

  /** Verifies and records an envelope before the collaboration manager applies its message. */
  accept(envelope: PcMobileSignedTransportEnvelopeV1, collaboration: PcMobileCollaborationV1): PcMobileCollaborationMessageV1 {
    if (!isPcMobileSignedTransportEnvelopeV1(envelope)) throw new PcMobileSignedTransportError("invalid_envelope", "signed transport envelope is invalid");
    if (envelope.collaborationId !== collaboration.collaborationId || envelope.message.collaborationId !== collaboration.collaborationId) {
      throw new PcMobileSignedTransportError("collaboration_mismatch", "transport collaboration does not match the bound collaboration");
    }
    const sender = participant(collaboration, envelope.senderId);
    if (!sender) throw new PcMobileSignedTransportError("sender_mismatch", "sender is not a collaboration participant");
    const recipient = participant(collaboration, envelope.recipientId);
    if (!recipient) throw new PcMobileSignedTransportError("recipient_mismatch", "recipient is not a collaboration participant");
    if (sender.id === recipient.id || sender.kind === recipient.kind
      || sender.kind !== envelope.senderKind || recipient.kind !== envelope.recipientKind) {
      throw new PcMobileSignedTransportError("role_mismatch", "transport peer roles do not match the collaboration");
    }
    if (envelope.message.senderId !== envelope.senderId || envelope.message.sequence !== envelope.sequence) {
      throw new PcMobileSignedTransportError("invalid_envelope", "message identity does not match the transport envelope");
    }
    if (envelope.targetDeviceId !== collaboration.task.targetDeviceId
      || envelope.targetConnectionRevision !== collaboration.task.targetConnectionRevision
      || !samePcMobileTaskBindingV1(envelope.message.task, collaboration.task)) {
      throw new PcMobileSignedTransportError("target_changed", "transport target does not match the collaboration binding");
    }
    if (this.#resolvePeerEpoch(envelope.senderId) !== envelope.senderEpoch
      || this.#resolvePeerEpoch(envelope.recipientId) !== envelope.recipientEpoch) {
      throw new PcMobileSignedTransportError("epoch_mismatch", "transport peer epoch is stale");
    }
    const unsigned = withoutSignature(envelope);
    if (!this.#verifier.verify(unsigned, envelope.signature)) {
      throw new PcMobileSignedTransportError("signature_invalid", "transport signature is invalid");
    }
    const existing = this.store.readNonce(envelope.collaborationId, envelope.senderId, envelope.nonce);
    const digest = encodeDigest(pcMobileSignedTransportSigningBytesV1(unsigned));
    if (existing) {
      const existingDigest = encodeDigest(pcMobileSignedTransportSigningBytesV1(withoutSignature(existing)));
      if (existingDigest !== digest) throw new PcMobileSignedTransportError("replay_conflict", "transport nonce is bound to another envelope");
      return existing.message;
    }
    try {
      this.store.append(envelope, digest);
    } catch (error) {
      if (error instanceof PcMobileSignedTransportError) throw error;
      throw new PcMobileSignedTransportError("sequence_conflict", error instanceof Error ? error.message : String(error));
    }
    return envelope.message;
  }
}

function participant(collaboration: PcMobileCollaborationV1, id: string): { readonly id: string; readonly kind: PcMobileSignedTransportPeerKindV1 } | undefined {
  if (id === collaboration.pcId) return { id, kind: "pc" };
  if (id === collaboration.mobileId) return { id, kind: "mobile" };
  return undefined;
}

function withoutSignature(envelope: PcMobileSignedTransportEnvelopeV1): PcMobileSignedTransportUnsignedV1 {
  const { signature: _signature, ...unsigned } = envelope;
  return unsigned;
}

function nonceKey(collaborationId: string, senderId: string, nonce: string): string {
  return `${collaborationId}\u0000${senderId}\u0000${nonce}`;
}

function sequenceKey(collaborationId: string, senderId: string): string {
  return `${collaborationId}\u0000${senderId}`;
}

function encodeDigest(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}
