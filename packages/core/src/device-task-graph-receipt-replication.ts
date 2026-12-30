import { createHash, randomUUID } from "node:crypto";

import {
  isDeviceTaskGraphDispatchReceiptV1,
  isDeviceTaskGraphReceiptReplicationEnvelopeV1,
  type DeviceGraphOwnerKindV1,
  type DeviceTaskGraphDispatchReceiptV1,
  type DeviceTaskGraphReceiptReplicationEnvelopeV1,
} from "@ling-stack/contracts";

export interface DeviceTaskGraphReceiptReplicationScopeV1 {
  readonly sourceOwnerKind: DeviceGraphOwnerKindV1;
  readonly sourceOwnerId: string;
  readonly targetOwnerKind: DeviceGraphOwnerKindV1;
  readonly targetOwnerId: string;
}

export type DeviceTaskGraphReceiptReplicationErrorCodeV1 =
  | "invalid_envelope"
  | "invalid_target"
  | "replay_conflict"
  | "sequence_conflict"
  | "sequence_gap"
  | "idempotency_conflict"
  | "revision_conflict"
  | "stale_route"
  | "store_conflict";

export class DeviceTaskGraphReceiptReplicationError extends Error {
  constructor(readonly code: DeviceTaskGraphReceiptReplicationErrorCodeV1, message: string) {
    super(message);
    this.name = "DeviceTaskGraphReceiptReplicationError";
  }
}

export type DeviceTaskGraphReceiptReplicationAppendResultV1 =
  | { readonly status: "appended"; readonly envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1 }
  | { readonly status: "duplicate"; readonly envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1 };

export interface DeviceTaskGraphReceiptReplicationStoreV1 {
  readNonce(scope: DeviceTaskGraphReceiptReplicationScopeV1, nonce: string): DeviceTaskGraphReceiptReplicationEnvelopeV1 | undefined;
  readLastSequence(scope: DeviceTaskGraphReceiptReplicationScopeV1): number;
  readAction(scope: DeviceTaskGraphReceiptReplicationScopeV1, actionId: string): DeviceTaskGraphReceiptReplicationEnvelopeV1 | undefined;
  append(
    envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1,
    digest: string,
  ): DeviceTaskGraphReceiptReplicationAppendResultV1;
  close?(): void;
}

/** In-memory peer-scoped receipt journal used by focused runtime fixtures. */
export class InMemoryDeviceTaskGraphReceiptReplicationStore implements DeviceTaskGraphReceiptReplicationStoreV1 {
  readonly #byNonce = new Map<string, { readonly envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1; readonly digest: string }>();
  readonly #byReplicationId = new Map<string, { readonly envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1; readonly digest: string }>();
  readonly #byAction = new Map<string, DeviceTaskGraphReceiptReplicationEnvelopeV1>();
  readonly #lastSequences = new Map<string, number>();

  readNonce(scope: DeviceTaskGraphReceiptReplicationScopeV1, nonce: string): DeviceTaskGraphReceiptReplicationEnvelopeV1 | undefined {
    const value = this.#byNonce.get(nonceKey(scope, nonce));
    return value ? cloneEnvelope(value.envelope) : undefined;
  }

  readLastSequence(scope: DeviceTaskGraphReceiptReplicationScopeV1): number {
    return this.#lastSequences.get(scopeKey(scope)) ?? 0;
  }

  readAction(scope: DeviceTaskGraphReceiptReplicationScopeV1, actionId: string): DeviceTaskGraphReceiptReplicationEnvelopeV1 | undefined {
    const value = this.#byAction.get(actionKey(scope, actionId));
    return value ? cloneEnvelope(value) : undefined;
  }

  append(
    envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1,
    digest: string,
  ): DeviceTaskGraphReceiptReplicationAppendResultV1 {
    validateEnvelope(envelope);
    if (digest.length === 0) throw new DeviceTaskGraphReceiptReplicationError("invalid_envelope", "receipt replication digest is required");
    const scope = scopeFor(envelope);
    const replication = this.#byReplicationId.get(envelope.replicationId);
    if (replication) {
      if (replication.digest !== digest) throw new DeviceTaskGraphReceiptReplicationError("replay_conflict", "replication id is bound to another envelope");
      return { status: "duplicate", envelope: cloneEnvelope(replication.envelope) };
    }
    const nonce = this.#byNonce.get(nonceKey(scope, envelope.nonce));
    if (nonce) {
      if (nonce.digest !== digest) throw new DeviceTaskGraphReceiptReplicationError("replay_conflict", "replication nonce is bound to another envelope");
      return { status: "duplicate", envelope: cloneEnvelope(nonce.envelope) };
    }
    assertNextSequence(this.readLastSequence(scope), envelope.sequence);
    const existing = this.#byAction.get(actionKey(scope, envelope.receipt.actionId));
    if (existing) {
      if (existing.receipt.idempotencyKey !== envelope.receipt.idempotencyKey
        || existing.receipt.fingerprint !== envelope.receipt.fingerprint) {
        throw new DeviceTaskGraphReceiptReplicationError("idempotency_conflict", "action receipt is bound to another request");
      }
      if (envelope.revision <= existing.revision) {
        throw new DeviceTaskGraphReceiptReplicationError("revision_conflict", "receipt revision is stale");
      }
    }
    const stored = cloneEnvelope(envelope);
    this.#byNonce.set(nonceKey(scope, envelope.nonce), { envelope: stored, digest });
    this.#byReplicationId.set(envelope.replicationId, { envelope: stored, digest });
    this.#byAction.set(actionKey(scope, envelope.receipt.actionId), stored);
    this.#lastSequences.set(scopeKey(scope), envelope.sequence);
    return { status: "appended", envelope: cloneEnvelope(stored) };
  }
}

export interface DeviceTaskGraphReceiptReplicationRuntimeOptionsV1 {
  readonly store?: DeviceTaskGraphReceiptReplicationStoreV1;
  readonly now?: () => string;
  readonly nonce?: () => string;
}

/**
 * Creates and accepts peer receipt envelopes without selecting a network
 * transport. The target route revision is checked before an incoming receipt
 * can enter the durable journal.
 */
export class DeviceTaskGraphReceiptReplicationRuntime {
  readonly store: DeviceTaskGraphReceiptReplicationStoreV1;
  readonly now: () => string;
  readonly #nonce: () => string;

  constructor(options: DeviceTaskGraphReceiptReplicationRuntimeOptionsV1 = {}) {
    this.store = options.store ?? new InMemoryDeviceTaskGraphReceiptReplicationStore();
    this.now = options.now ?? (() => new Date().toISOString());
    this.#nonce = options.nonce ?? (() => randomUUID());
  }

  publish(input: {
    readonly targetOwnerKind: DeviceGraphOwnerKindV1;
    readonly targetOwnerId: string;
    readonly receipt: DeviceTaskGraphDispatchReceiptV1;
    readonly replicationId?: string;
    readonly nonce?: string;
  }): DeviceTaskGraphReceiptReplicationEnvelopeV1 {
    if (!isDeviceTaskGraphDispatchReceiptV1(input.receipt)) {
      throw new DeviceTaskGraphReceiptReplicationError("invalid_envelope", "dispatch receipt is invalid");
    }
    const scope: DeviceTaskGraphReceiptReplicationScopeV1 = {
      sourceOwnerKind: input.receipt.ownerKind,
      sourceOwnerId: input.receipt.ownerId,
      targetOwnerKind: input.targetOwnerKind,
      targetOwnerId: input.targetOwnerId,
    };
    assertScope(scope);
    const existing = this.store.readAction(scope, input.receipt.actionId);
    if (existing && canonicalJson(existing.receipt) === canonicalJson(input.receipt)) return cloneEnvelope(existing);
    const revision = existing ? existing.revision + 1 : 1;
    const envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1 = {
      schemaVersion: "1.0",
      replicationId: input.replicationId ?? `receipt_${digestFor([scope, input.receipt.actionId, revision])}`,
      ...scope,
      sequence: this.store.readLastSequence(scope) + 1,
      nonce: input.nonce ?? this.#nonce(),
      revision,
      issuedAt: this.now(),
      receipt: cloneReceipt(input.receipt),
    };
    validateEnvelope(envelope);
    return this.store.append(envelope, deviceGraphReceiptDigest(envelope)).envelope;
  }

  accept(
    envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1,
    input: {
      readonly targetOwnerKind: DeviceGraphOwnerKindV1;
      readonly targetOwnerId: string;
      readonly routeRevision: string;
    },
  ): DeviceTaskGraphReceiptReplicationAppendResultV1 {
    validateEnvelope(envelope);
    if (envelope.targetOwnerKind !== input.targetOwnerKind || envelope.targetOwnerId !== input.targetOwnerId) {
      throw new DeviceTaskGraphReceiptReplicationError("invalid_target", "receipt target does not match the receiving owner");
    }
    if (envelope.receipt.routeRevision !== input.routeRevision) {
      throw new DeviceTaskGraphReceiptReplicationError("stale_route", "receipt route revision is stale");
    }
    return this.store.append(envelope, deviceGraphReceiptDigest(envelope));
  }
}

export function deviceGraphReceiptDigest(envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1): string {
  return digestFor(envelope);
}

function validateEnvelope(value: unknown): asserts value is DeviceTaskGraphReceiptReplicationEnvelopeV1 {
  if (!isDeviceTaskGraphReceiptReplicationEnvelopeV1(value)) {
    throw new DeviceTaskGraphReceiptReplicationError("invalid_envelope", "receipt replication envelope is invalid");
  }
}

function scopeFor(envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1): DeviceTaskGraphReceiptReplicationScopeV1 {
  return {
    sourceOwnerKind: envelope.sourceOwnerKind,
    sourceOwnerId: envelope.sourceOwnerId,
    targetOwnerKind: envelope.targetOwnerKind,
    targetOwnerId: envelope.targetOwnerId,
  };
}

function assertScope(scope: DeviceTaskGraphReceiptReplicationScopeV1): void {
  if (!scope.sourceOwnerId || !scope.targetOwnerId
    || (scope.sourceOwnerKind === scope.targetOwnerKind && scope.sourceOwnerId === scope.targetOwnerId)) {
    throw new DeviceTaskGraphReceiptReplicationError("invalid_target", "receipt source and target owners are invalid");
  }
}

function assertNextSequence(last: number, next: number): void {
  if (next <= last) throw new DeviceTaskGraphReceiptReplicationError("sequence_conflict", "receipt replication sequence is stale");
  if (next !== last + 1) throw new DeviceTaskGraphReceiptReplicationError("sequence_gap", "receipt replication sequence has a gap");
}

function scopeKey(scope: DeviceTaskGraphReceiptReplicationScopeV1): string {
  return JSON.stringify([scope.sourceOwnerKind, scope.sourceOwnerId, scope.targetOwnerKind, scope.targetOwnerId]);
}

function nonceKey(scope: DeviceTaskGraphReceiptReplicationScopeV1, nonce: string): string {
  return `${scopeKey(scope)}\u0000${nonce}`;
}

function actionKey(scope: DeviceTaskGraphReceiptReplicationScopeV1, actionId: string): string {
  return `${scopeKey(scope)}\u0000${actionId}`;
}

function cloneReceipt(receipt: DeviceTaskGraphDispatchReceiptV1): DeviceTaskGraphDispatchReceiptV1 {
  return { ...receipt, resultRefs: [...receipt.resultRefs] };
}

function cloneEnvelope(envelope: DeviceTaskGraphReceiptReplicationEnvelopeV1): DeviceTaskGraphReceiptReplicationEnvelopeV1 {
  return { ...envelope, receipt: cloneReceipt(envelope.receipt) };
}

function digestFor(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
}
