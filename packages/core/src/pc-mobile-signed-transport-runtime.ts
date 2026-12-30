import { randomUUID } from "node:crypto";
import {
  isPcMobileCollaborationMessageV1,
  samePcMobileTaskBindingV1,
  type PcMobileCollaborationMessageV1,
  type PcMobileCollaborationV1,
  type PcMobileSignedTransportEnvelopeV1,
  type PcMobileSignedTransportPeerKindV1,
} from "@ling-stack/contracts";
import {
  PcMobileCollaborationError,
  PcMobileCollaborationManager,
} from "./pc-mobile-collaboration.js";
import {
  PcMobileSignedTransportError,
  PcMobileSignedTransportManager,
  type PcMobileSignedTransportOutboxStoreV1,
  type PcMobileSignedTransportSignerV1,
} from "./pc-mobile-signed-transport.js";

export interface PcMobileSignedTransportChannelV1 {
  send(envelope: PcMobileSignedTransportEnvelopeV1): Promise<void>;
  /**
   * Registers the inbound side of the same authenticated peer channel.
   *
   * Native WebRTC, relay, and test transports can inject received envelopes
   * here.  The runtime verifies the envelope before applying it to the
   * collaboration manager. It returns the committed projection for channels
   * that acknowledge application at the recipient. The disposer runs when a route is
   * replaced or disconnected, so a stale route cannot continue mutating the
   * local collaboration state.
   */
  onEnvelope?(onEnvelope: (envelope: PcMobileSignedTransportEnvelopeV1) => PcMobileCollaborationV1 | void): void | (() => void);
}

export interface PcMobileSignedTransportRuntimePeerV1 {
  readonly id: string;
  readonly kind: PcMobileSignedTransportPeerKindV1;
  readonly epoch: number;
  /** Current workspace binding for this peer, when the collaboration carries one. */
  readonly workspaceBindingId?: string;
}

export interface PcMobileSignedTransportRuntimeOptionsV1 {
  readonly peer: PcMobileSignedTransportRuntimePeerV1;
  readonly signer: PcMobileSignedTransportSignerV1;
  readonly collaboration: PcMobileCollaborationManager;
  readonly transport: PcMobileSignedTransportManager;
  readonly outbox?: PcMobileSignedTransportOutboxStoreV1;
  readonly resolvePeerEpoch: (peerId: string) => number | undefined;
  readonly now?: () => string;
  readonly createId?: (kind: "transport" | "message" | "nonce") => string;
}

export type PcMobileSignedTransportRuntimeErrorCodeV1 =
  | "invalid_message"
  | "collaboration_missing"
  | "recipient_missing"
  | "not_connected"
  | "not_recipient"
  | "workspace_mismatch"
  | "delivery_failed";

export class PcMobileSignedTransportRuntimeError extends Error {
  constructor(readonly code: PcMobileSignedTransportRuntimeErrorCodeV1, message: string, readonly cause?: unknown) {
    super(message);
    this.name = "PcMobileSignedTransportRuntimeError";
  }
}

export type PcMobileSignedTransportMessageInputV1 = Omit<PcMobileCollaborationMessageV1, "senderId" | "sequence" | "createdAt"> & {
  readonly createdAt?: string;
  readonly transportId?: string;
  readonly nonce?: string;
};

/**
 * Owns the delivery boundary for a PC-Mobile collaboration. Messages are signed
 * and durably queued before a channel is used, so a lost link can be reattached
 * without minting a second task attempt or a new sequence for the same envelope.
 */
export class PcMobileSignedTransportRuntime {
  readonly #peer: PcMobileSignedTransportRuntimePeerV1;
  readonly #signer: PcMobileSignedTransportSignerV1;
  readonly #collaboration: PcMobileCollaborationManager;
  readonly #transport: PcMobileSignedTransportManager;
  readonly #outbox: PcMobileSignedTransportOutboxStoreV1;
  readonly #resolvePeerEpoch: (peerId: string) => number | undefined;
  readonly #now: () => string;
  readonly #createId: (kind: "transport" | "message" | "nonce") => string;
  #channel?: PcMobileSignedTransportChannelV1;
  #removeInboundListener?: () => void;
  #channelRevision = 0;
  #tail: Promise<void> = Promise.resolve();

  constructor(options: PcMobileSignedTransportRuntimeOptionsV1) {
    if (!options.peer.id || options.peer.epoch < 1) throw new PcMobileSignedTransportRuntimeError("invalid_message", "runtime peer identity is invalid");
    this.#peer = options.peer;
    this.#signer = options.signer;
    this.#collaboration = options.collaboration;
    this.#transport = options.transport;
    this.#outbox = options.outbox ?? inferOutbox(options.transport);
    this.#resolvePeerEpoch = options.resolvePeerEpoch;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#createId = options.createId ?? ((kind) => `${kind}-${randomUUID()}`);
  }

  get peer(): PcMobileSignedTransportRuntimePeerV1 { return this.#peer; }

  get connected(): boolean { return this.#channel !== undefined; }

  connect(channel: PcMobileSignedTransportChannelV1): Promise<number> {
    this.#removeInboundListener?.();
    this.#removeInboundListener = undefined;
    const channelRevision = ++this.#channelRevision;
    this.#channel = channel;
    if (channel.onEnvelope) {
      const remove = channel.onEnvelope((envelope) => {
        if (this.#channel !== channel || this.#channelRevision !== channelRevision) return;
        return this.receive(envelope);
      });
      if (typeof remove === "function") this.#removeInboundListener = remove;
    }
    return this.#enqueue(async () => this.flushInternal());
  }

  disconnect(): void {
    this.#removeInboundListener?.();
    this.#removeInboundListener = undefined;
    this.#channelRevision += 1;
    this.#channel = undefined;
  }

  pending(collaborationId: string): number {
    return this.#outbox.listPendingOutgoing(collaborationId, this.#peer.id).length;
  }

  async sendMessage(input: PcMobileSignedTransportMessageInputV1): Promise<PcMobileSignedTransportEnvelopeV1> {
    return this.#enqueue(async () => {
      const record = this.getCollaboration(input.collaborationId);
      this.assertWorkspace(record);
      const recipient = this.recipient(record);
      if (!recipient) throw new PcMobileSignedTransportRuntimeError("recipient_missing", "runtime peer is not a participant in the collaboration");
      if (this.#resolvePeerEpoch(this.#peer.id) !== this.#peer.epoch) {
        throw new PcMobileSignedTransportError("epoch_mismatch", "runtime peer epoch is stale");
      }
      const sequence = this.#outbox.readLastOutgoingSequence(record.collaborationId, this.#peer.id) + 1;
      const createdAt = input.createdAt ?? this.#now();
      const { transportId, nonce, ...content } = input;
      const message: PcMobileCollaborationMessageV1 = {
        ...content,
        senderId: this.#peer.id,
        sequence,
        createdAt,
      };
      if (!isPcMobileCollaborationMessageV1(message)) {
        throw new PcMobileSignedTransportRuntimeError("invalid_message", "PC-Mobile collaboration message is invalid");
      }
      const recipientEpoch = this.#resolvePeerEpoch(recipient.id);
      if (recipientEpoch === undefined) throw new PcMobileSignedTransportRuntimeError("recipient_missing", "recipient peer epoch is unavailable");
      const envelope = this.#transport.createEnvelope({
        transportId: transportId ?? this.#createId("transport"),
        collaborationId: record.collaborationId,
        senderId: this.#peer.id,
        senderKind: this.#peer.kind,
        senderEpoch: this.#peer.epoch,
        recipientId: recipient.id,
        recipientKind: recipient.kind,
        recipientEpoch,
        sequence,
        nonce: nonce ?? this.#createId("nonce"),
        task: record.task,
        message,
        signer: this.#signer,
      });
      // Stage only validated messages. Commit the projection before a channel send can re-enter the peer.
      this.#collaboration.applyMessage(message, this.#now(), () => this.#outbox.enqueueOutgoing(envelope));
      if (this.#channel) await this.flushInternal(record.collaborationId);
      return envelope;
    });
  }

  async flush(collaborationId?: string): Promise<number> {
    return this.#enqueue(async () => this.flushInternal(collaborationId));
  }

  receive(envelope: PcMobileSignedTransportEnvelopeV1): PcMobileCollaborationV1 {
    if (envelope.recipientId !== this.#peer.id || envelope.recipientKind !== this.#peer.kind) {
      throw new PcMobileSignedTransportRuntimeError("not_recipient", "signed envelope is addressed to another peer");
    }
    if (envelope.recipientEpoch !== this.#peer.epoch) throw new PcMobileSignedTransportError("epoch_mismatch", "runtime peer epoch does not match the recipient");
    const record = this.getCollaboration(envelope.collaborationId);
    this.assertWorkspace(record);
    const message = this.#transport.accept(envelope, record);
    return this.#collaboration.applyMessage(message, this.#now());
  }

  private getCollaboration(collaborationId: string): PcMobileCollaborationV1 {
    try {
      return this.#collaboration.get(collaborationId);
    } catch (error) {
      if (error instanceof PcMobileCollaborationError && error.code === "missing") {
        throw new PcMobileSignedTransportRuntimeError("collaboration_missing", error.message, error);
      }
      throw error;
    }
  }

  private recipient(record: PcMobileCollaborationV1): { readonly id: string; readonly kind: PcMobileSignedTransportPeerKindV1 } | undefined {
    if (this.#peer.kind === "pc" && record.pcId === this.#peer.id) return { id: record.mobileId, kind: "mobile" };
    if (this.#peer.kind === "mobile" && record.mobileId === this.#peer.id) return { id: record.pcId, kind: "pc" };
    return undefined;
  }

  private matchesWorkspace(record: PcMobileCollaborationV1): boolean {
    const expectedWorkspace = record.task.projectAction?.workspaceId ?? record.task.workspaceBindingId;
    return expectedWorkspace === undefined || expectedWorkspace === this.#peer.workspaceBindingId;
  }

  private assertWorkspace(record: PcMobileCollaborationV1): void {
    if (!this.matchesWorkspace(record)) {
      throw new PcMobileSignedTransportRuntimeError("workspace_mismatch", "PC-Mobile collaboration workspace does not match the active peer workspace");
    }
  }

  private canDeliver(collaborationId: string, envelope: PcMobileSignedTransportEnvelopeV1): boolean {
    if (envelope.collaborationId !== collaborationId || envelope.senderId !== this.#peer.id
      || envelope.senderKind !== this.#peer.kind || envelope.senderEpoch !== this.#peer.epoch
      || this.#resolvePeerEpoch(envelope.senderId) !== envelope.senderEpoch
      || this.#resolvePeerEpoch(envelope.recipientId) !== envelope.recipientEpoch) return false;
    let record: PcMobileCollaborationV1;
    try {
      record = this.#collaboration.get(collaborationId);
    } catch (error) {
      if (error instanceof PcMobileCollaborationError && error.code === "missing") return false;
      throw error;
    }
    const recipient = this.recipient(record);
    return recipient?.id === envelope.recipientId && recipient.kind === envelope.recipientKind
      && this.matchesWorkspace(record) && samePcMobileTaskBindingV1(record.task, envelope.message.task);
  }

  private async flushInternal(collaborationId?: string): Promise<number> {
    const channel = this.#channel;
    if (!channel) throw new PcMobileSignedTransportRuntimeError("not_connected", "PC-Mobile transport is not connected");
    const routeRevision = this.#channelRevision;
    const ids = collaborationId ? [collaborationId] : this.collaborationIds();
    let delivered = 0;
    for (const id of ids) {
      for (const envelope of this.#outbox.listPendingOutgoing(id, this.#peer.id)) {
        if (routeRevision !== this.#channelRevision) return delivered;
        // A crash can leave a staged row without a committed projection. Retain it for
        // inspection and allow independently committed retries to proceed.
        if (!this.#collaboration.hasAppliedMessage(envelope.message)) continue;
        // Keep a stale envelope and its successors in order without blocking other collaborations.
        if (!this.canDeliver(id, envelope)) break;
        try {
          await channel.send(envelope);
        } catch (error) {
          throw new PcMobileSignedTransportRuntimeError("delivery_failed", "PC-Mobile envelope delivery failed", error);
        }
        if (routeRevision !== this.#channelRevision) return delivered;
        if (!this.canDeliver(id, envelope)) break;
        this.#outbox.markOutgoingDelivered(envelope.transportId);
        delivered += 1;
      }
    }
    return delivered;
  }

  private collaborationIds(): readonly string[] {
    const ids = new Set<string>();
    for (const id of this.knownCollaborationIds()) ids.add(id);
    return [...ids];
  }

  private knownCollaborationIds(): readonly string[] {
    // The manager intentionally exposes only a get() contract. A caller that
    // needs reconnect for several collaborations supplies explicit flush(id);
    // the local runtime can still flush all ids it has queued in its outbox.
    const store = this.#outbox;
    return store.listPendingOutgoingCollaborations(this.#peer.id);
  }

  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.#tail.then(operation, operation);
    this.#tail = next.then(() => undefined, () => undefined);
    return next;
  }
}

class InMemoryRuntimeOutbox implements PcMobileSignedTransportOutboxStoreV1 {
  readonly #entries = new Map<string, PcMobileSignedTransportEnvelopeV1>();
  readonly #lastSequences = new Map<string, number>();

  readLastOutgoingSequence(collaborationId: string, senderId: string): number {
    return this.#lastSequences.get(`${collaborationId}\u0000${senderId}`) ?? 0;
  }

  enqueueOutgoing(envelope: PcMobileSignedTransportEnvelopeV1): void {
    const existing = this.#entries.get(envelope.transportId);
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(envelope)) throw new PcMobileSignedTransportRuntimeError("invalid_message", "transport id is bound to another envelope");
      return;
    }
    if (envelope.sequence <= this.readLastOutgoingSequence(envelope.collaborationId, envelope.senderId)) throw new PcMobileSignedTransportRuntimeError("invalid_message", "outgoing sequence is stale");
    this.#entries.set(envelope.transportId, envelope);
    this.#lastSequences.set(`${envelope.collaborationId}\u0000${envelope.senderId}`, envelope.sequence);
  }

  listPendingOutgoing(collaborationId: string, senderId: string): readonly PcMobileSignedTransportEnvelopeV1[] {
    return [...this.#entries.values()].filter(item => item.collaborationId === collaborationId && item.senderId === senderId).sort((left, right) => left.sequence - right.sequence);
  }

  markOutgoingDelivered(transportId: string): void { this.#entries.delete(transportId); }

  listPendingOutgoingCollaborations(senderId: string): readonly string[] {
    return [...new Set([...this.#entries.values()].filter(item => item.senderId === senderId).map(item => item.collaborationId))];
  }
}

function inferOutbox(transport: PcMobileSignedTransportManager): PcMobileSignedTransportOutboxStoreV1 {
  const candidate = transport.store as unknown as Partial<PcMobileSignedTransportOutboxStoreV1>;
  if (typeof candidate.readLastOutgoingSequence === "function"
    && typeof candidate.enqueueOutgoing === "function"
    && typeof candidate.listPendingOutgoing === "function"
    && typeof candidate.listPendingOutgoingCollaborations === "function"
    && typeof candidate.markOutgoingDelivered === "function") return candidate as PcMobileSignedTransportOutboxStoreV1;
  return new InMemoryRuntimeOutbox();
}
