import { isDeepStrictEqual } from "node:util";
import {
  isDeviceTaskGraphReceiptReplicationEnvelopeV1,
  type DeviceGraphOwnerKindV1,
  type DeviceTaskGraphDispatchReceiptV1,
  type DeviceTaskGraphReceiptReplicationEnvelopeV1,
} from "@ling-stack/contracts";

import {
  DeviceTaskGraphReceiptReplicationError,
  DeviceTaskGraphReceiptReplicationRuntime,
  type DeviceTaskGraphReceiptReplicationAppendResultV1,
  type DeviceTaskGraphReceiptReplicationScopeV1,
} from "./device-task-graph-receipt-replication.js";

export interface DeviceTaskGraphReceiptReplicationChannelV1 {
  /** Acknowledge the exact journal entry after the authenticated receiver commits it. */
  send(envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1): Promise<DeviceTaskGraphReceiptReplicationAppendResultV1 | void>;
  onEnvelope?(listener: (envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1) => DeviceTaskGraphReceiptReplicationAppendResultV1): void | (() => void);
}

export interface DeviceTaskGraphReceiptReplicationDeliveryStoreV1 {
  readonly journal?: DeviceTaskGraphReceiptReplicationRuntime;
  enqueueReceipt?(scope: DeviceTaskGraphReceiptReplicationScopeV1, receipt: DeviceTaskGraphDispatchReceiptV1): DeviceTaskGraphReceiptReplicationEnvelopeV1;
  listPending(scope: DeviceTaskGraphReceiptReplicationScopeV1): readonly DeviceTaskGraphReceiptReplicationEnvelopeV1[];
  enqueue(scope: DeviceTaskGraphReceiptReplicationScopeV1, envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1): void;
  remove(scope: DeviceTaskGraphReceiptReplicationScopeV1, replicationId: string): void;
  close?(): void;
}

export type DeviceTaskGraphReceiptReplicationTransportErrorCodeV1 =
  | "invalid_scope"
  | "invalid_envelope"
  | "reconciliation_required"
  | "not_connected"
  | "delivery_failed"
  | "receive_failed";

export class DeviceTaskGraphReceiptReplicationTransportError extends Error {
  constructor(readonly code: DeviceTaskGraphReceiptReplicationTransportErrorCodeV1, message: string, readonly cause?: unknown) {
    super(message);
    this.name = "DeviceTaskGraphReceiptReplicationTransportError";
  }
}

/** Process-local durable-shape outbox used when a host supplies no delivery store. */
export class InMemoryDeviceTaskGraphReceiptReplicationDeliveryStore implements DeviceTaskGraphReceiptReplicationDeliveryStoreV1 {
  readonly #entries = new Map<string, DeviceTaskGraphReceiptReplicationEnvelopeV1>();

  listPending(scope: DeviceTaskGraphReceiptReplicationScopeV1): readonly DeviceTaskGraphReceiptReplicationEnvelopeV1[] {
    return [...this.#entries.values()]
      .filter(envelope => matchesScope(envelope, scope))
      .sort((left, right) => left.sequence - right.sequence)
      .map(cloneEnvelope);
  }

  enqueue(scope: DeviceTaskGraphReceiptReplicationScopeV1, envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1): void {
    assertEnvelopeScope(scope, envelope);
    const existing = this.#entries.get(envelope.replicationId);
    if (existing && JSON.stringify(existing) !== JSON.stringify(envelope)) {
      throw new DeviceTaskGraphReceiptReplicationTransportError("invalid_envelope", "replication id is bound to another pending envelope");
    }
    this.#entries.set(envelope.replicationId, cloneEnvelope(envelope));
  }

  remove(scope: DeviceTaskGraphReceiptReplicationScopeV1, replicationId: string): void {
    const existing = this.#entries.get(replicationId);
    if (existing && matchesScope(existing, scope)) this.#entries.delete(replicationId);
  }
}

export interface DeviceTaskGraphReceiptReplicationTransportRuntimeOptionsV1 {
  readonly sourceOwnerKind: DeviceGraphOwnerKindV1;
  readonly sourceOwnerId: string;
  readonly targetOwnerKind: DeviceGraphOwnerKindV1;
  readonly targetOwnerId: string;
  readonly targetRouteRevision: string | (() => string);
  readonly runtime?: DeviceTaskGraphReceiptReplicationRuntime;
  readonly deliveryStore?: DeviceTaskGraphReceiptReplicationDeliveryStoreV1;
}

/**
 * Connects the peer-scoped receipt journal to an injected network channel.
 * Publishing always enters the outbox before a send is attempted. A failed
 * channel therefore leaves the exact envelope available for reconnect replay;
 * the target runtime remains responsible for sequence, nonce, route and
 * idempotency validation.
 */
export class DeviceTaskGraphReceiptReplicationTransportRuntime {
  readonly scope: DeviceTaskGraphReceiptReplicationScopeV1;
  readonly replication: DeviceTaskGraphReceiptReplicationRuntime;
  readonly deliveryStore: DeviceTaskGraphReceiptReplicationDeliveryStoreV1;
  readonly #targetRouteRevision: () => string;
  #channel?: DeviceTaskGraphReceiptReplicationChannelV1;
  #removeInboundListener?: () => void;
  #channelRevision = 0;
  #tail: Promise<void> = Promise.resolve();

  constructor(options: DeviceTaskGraphReceiptReplicationTransportRuntimeOptionsV1) {
    this.scope = {
      sourceOwnerKind: options.sourceOwnerKind,
      sourceOwnerId: options.sourceOwnerId,
      targetOwnerKind: options.targetOwnerKind,
      targetOwnerId: options.targetOwnerId,
    };
    assertScope(this.scope);
    if (typeof options.targetRouteRevision === "string") {
      if (!options.targetRouteRevision) throw new DeviceTaskGraphReceiptReplicationTransportError("invalid_scope", "target route revision is required");
      this.#targetRouteRevision = () => options.targetRouteRevision as string;
    } else {
      this.#targetRouteRevision = options.targetRouteRevision;
    }
    this.deliveryStore = options.deliveryStore ?? new InMemoryDeviceTaskGraphReceiptReplicationDeliveryStore();
    this.replication = options.runtime ?? this.deliveryStore.journal ?? new DeviceTaskGraphReceiptReplicationRuntime();
  }

  get connected(): boolean { return this.#channel !== undefined; }

  pending(): readonly DeviceTaskGraphReceiptReplicationEnvelopeV1[] {
    return this.deliveryStore.listPending(this.scope);
  }

  connect(channel: DeviceTaskGraphReceiptReplicationChannelV1): Promise<number> {
    this.#removeInboundListener?.();
    this.#removeInboundListener = undefined;
    const revision = ++this.#channelRevision;
    this.#channel = channel;
    if (channel.onEnvelope) {
      const remove = channel.onEnvelope((envelope) => {
        this.#assertChannel(channel, revision);
        return this.receive(envelope);
      });
      if (typeof remove === "function") this.#removeInboundListener = remove;
    }
    return this.#enqueue(() => this.flushInternal(channel, revision));
  }

  disconnect(): void {
    this.#removeInboundListener?.();
    this.#removeInboundListener = undefined;
    this.#channelRevision += 1;
    this.#channel = undefined;
  }

  async publish(input: { readonly receipt: DeviceTaskGraphDispatchReceiptV1 }): Promise<DeviceTaskGraphReceiptReplicationEnvelopeV1> {
    return this.#enqueue(async () => {
      if (input.receipt.ownerKind !== this.scope.sourceOwnerKind || input.receipt.ownerId !== this.scope.sourceOwnerId) {
        throw new DeviceTaskGraphReceiptReplicationTransportError("invalid_scope", "receipt owner does not match the transport source");
      }
      const route = this.#targetRouteRevision();
      if (input.receipt.routeRevision !== route) {
        throw new DeviceTaskGraphReceiptReplicationTransportError("not_connected", "receipt route revision is stale");
      }
      if (this.pending().some(item => item.receipt.routeRevision !== route)) {
        throw new DeviceTaskGraphReceiptReplicationTransportError("reconciliation_required", "pending receipts belong to a previous route");
      }
      let envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1;
      if (this.deliveryStore.enqueueReceipt && this.replication === this.deliveryStore.journal) {
        envelope = this.deliveryStore.enqueueReceipt(this.scope, input.receipt);
      } else {
        envelope = this.replication.publish({
          targetOwnerKind: this.scope.targetOwnerKind,
          targetOwnerId: this.scope.targetOwnerId,
          receipt: input.receipt,
        });
        this.deliveryStore.enqueue(this.scope, envelope);
      }
      const channel = this.#channel;
      if (channel) await this.flushInternal(channel, this.#channelRevision);
      return envelope;
    });
  }

  receive(envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1): DeviceTaskGraphReceiptReplicationAppendResultV1 {
    if (!isDeviceTaskGraphReceiptReplicationEnvelopeV1(envelope)) {
      throw new DeviceTaskGraphReceiptReplicationTransportError("invalid_envelope", "receipt replication envelope is invalid");
    }
    assertEnvelopeScope(this.scope, envelope);
    try {
      return this.replication.accept(envelope, {
        targetOwnerKind: this.scope.targetOwnerKind,
        targetOwnerId: this.scope.targetOwnerId,
        routeRevision: this.#targetRouteRevision(),
      });
    } catch (error) {
      if (error instanceof DeviceTaskGraphReceiptReplicationError) {
        throw new DeviceTaskGraphReceiptReplicationTransportError("receive_failed", error.message, error);
      }
      throw error;
    }
  }

  flush(): Promise<number> {
    const channel = this.#channel;
    const revision = this.#channelRevision;
    if (!channel) return Promise.reject(new DeviceTaskGraphReceiptReplicationTransportError("not_connected", "receipt replication transport is not connected"));
    return this.#enqueue(() => this.flushInternal(channel, revision));
  }

  close(): void {
    this.disconnect();
    this.deliveryStore.close?.();
  }

  #enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.#tail.then(operation, operation);
    this.#tail = next.then(() => undefined, () => undefined);
    return next;
  }

  #assertChannel(channel: DeviceTaskGraphReceiptReplicationChannelV1, revision: number): void {
    if (this.#channel !== channel || this.#channelRevision !== revision) {
      throw new DeviceTaskGraphReceiptReplicationTransportError("not_connected", "receipt replication transport route changed");
    }
  }

  private async flushInternal(channel: DeviceTaskGraphReceiptReplicationChannelV1, revision: number): Promise<number> {
    this.#assertChannel(channel, revision);
    let sent = 0;
    for (const envelope of this.deliveryStore.listPending(this.scope)) {
      this.#assertChannel(channel, revision);
      assertEnvelopeScope(this.scope, envelope);
      if (envelope.receipt.routeRevision !== this.#targetRouteRevision()) {
        throw new DeviceTaskGraphReceiptReplicationTransportError("not_connected", "receipt route revision is stale");
      }
      let result: DeviceTaskGraphReceiptReplicationAppendResultV1 | void;
      try {
        result = await channel.send(cloneEnvelope(envelope));
      } catch (error) {
        throw new DeviceTaskGraphReceiptReplicationTransportError("delivery_failed", "receipt replication delivery failed", error);
      }
      this.#assertChannel(channel, revision);
      if (!result || (result.status !== "appended" && result.status !== "duplicate")
        || !isDeepStrictEqual(result.envelope, envelope) || this.#targetRouteRevision() !== envelope.receipt.routeRevision) {
        throw new DeviceTaskGraphReceiptReplicationTransportError("delivery_failed", "missing or stale receipt acknowledgement");
      }
      this.deliveryStore.remove(this.scope, envelope.replicationId);
      sent += 1;
    }
    return sent;
  }
}

function assertScope(scope: DeviceTaskGraphReceiptReplicationScopeV1): void {
  if (!scope.sourceOwnerId || !scope.targetOwnerId
    || (scope.sourceOwnerKind === scope.targetOwnerKind && scope.sourceOwnerId === scope.targetOwnerId)) {
    throw new DeviceTaskGraphReceiptReplicationTransportError("invalid_scope", "receipt replication source and target owners are invalid");
  }
}

function assertEnvelopeScope(scope: DeviceTaskGraphReceiptReplicationScopeV1, envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1): void {
  if (!matchesScope(envelope, scope)) {
    throw new DeviceTaskGraphReceiptReplicationTransportError("invalid_scope", "receipt envelope does not match the delivery scope");
  }
}

function matchesScope(envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1, scope: DeviceTaskGraphReceiptReplicationScopeV1): boolean {
  return envelope.sourceOwnerKind === scope.sourceOwnerKind
    && envelope.sourceOwnerId === scope.sourceOwnerId
    && envelope.targetOwnerKind === scope.targetOwnerKind
    && envelope.targetOwnerId === scope.targetOwnerId;
}

function cloneEnvelope(envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1): DeviceTaskGraphReceiptReplicationEnvelopeV1 {
  return { ...envelope, receipt: { ...envelope.receipt, resultRefs: [...envelope.receipt.resultRefs] } };
}
