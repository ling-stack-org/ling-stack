import { randomUUID } from "node:crypto";

import {
  type EdgeBridgeBindingV1,
  type EdgeRuntimeEnrollmentGrantV1,
  type EdgeRuntimeHealthV1,
  type EdgeRuntimeIdentityV1,
  type EdgeRuntimeKeyProofV1,
  type EdgeRuntimeOperationKindV1,
  type EdgeRuntimeOperationRequestV1,
  type EdgeRuntimeOperationResultV1,
  type EdgeRuntimeRecordV1,
  type EdgeRuntimeCaptureV1,
  isEdgeRuntimeCaptureV1,
  isEdgeBridgeBindingV1,
  isEdgeRuntimeEnrollmentGrantV1,
  isEdgeRuntimeCryptographicKeyProofV1,
  isEdgeRuntimeKeyProofV1,
  isEdgeRuntimeRecordV1,
} from "@ling-stack/contracts";

import type { EdgeRuntimeEventStreamV1 } from "./edge-runtime-event-journal.js";
import { verifyEdgeRuntimeKeyProofV1 } from "./edge-runtime-proof.js";

export interface EdgeRuntimeStore {
  read(runtimeId: string): EdgeRuntimeRecordV1 | undefined;
  write(record: EdgeRuntimeRecordV1): void;
  openEventStream?(runtimeId: string): EdgeRuntimeEventStreamV1 & { readonly streamId: string };
  /** Optional enumeration used by daemon projections and restart recovery. */
  list?(ownerScope?: string): readonly EdgeRuntimeRecordV1[];
  saveCapture(capture: EdgeRuntimeCaptureV1): EdgeRuntimeCaptureV1;
  getCapture(captureId: string): EdgeRuntimeCaptureV1 | undefined;
  listCaptures(runtimeId?: string): readonly EdgeRuntimeCaptureV1[];
  /** Durable idempotency fence for bridge operations. Implementations that do
   * not provide it retain process-local replay protection only. */
  readOperationIntent?(runtimeId: string, idempotencyKey: string): EdgeRuntimeOperationIntentV1 | undefined;
  readOperationIntentByOperationId?(runtimeId: string, operationId: string): EdgeRuntimeOperationIntentV1 | undefined;
  writeOperationIntent?(intent: EdgeRuntimeOperationIntentV1): void;
  updateOperationIntent?(intent: EdgeRuntimeOperationIntentV1): void;
}

export interface EdgeRuntimeOperationIntentV1 {
  readonly runtimeId: string;
  readonly runtimeEpoch: number;
  readonly operationId: string;
  readonly idempotencyKey: string;
  readonly bindingId: string;
  readonly deviceId: string;
  readonly connectionRevision: string;
  readonly kind: EdgeRuntimeOperationKindV1;
  /** SHA-256 of the complete dispatch identity and payload. */
  readonly fingerprint: string;
  readonly leaseId: string;
  readonly issuedAt: string;
  readonly status: "in_flight" | "completed" | "rejected" | "uncertain" | "cancelled";
  readonly result?: EdgeRuntimeOperationResultV1;
}

export class InMemoryEdgeRuntimeStore implements EdgeRuntimeStore {
  readonly #records = new Map<string, EdgeRuntimeRecordV1>();
  readonly #captures = new Map<string, EdgeRuntimeCaptureV1>();
  readonly #operationIntents = new Map<string, EdgeRuntimeOperationIntentV1>();

  read(runtimeId: string): EdgeRuntimeRecordV1 | undefined {
    const record = this.#records.get(runtimeId);
    return record && cloneRecord(record);
  }

  write(record: EdgeRuntimeRecordV1): void {
    this.#records.set(record.identity.runtimeId, cloneRecord(record));
  }

  list(ownerScope?: string): readonly EdgeRuntimeRecordV1[] {
    return [...this.#records.values()]
      .filter(record => ownerScope === undefined || record.identity.ownerScope === ownerScope)
      .map(cloneRecord);
  }

  saveCapture(capture: EdgeRuntimeCaptureV1): EdgeRuntimeCaptureV1 {
    if (!isEdgeRuntimeCaptureV1(capture)) throw new EdgeRuntimeError("invalid_request", "edge capture is invalid");
    const existing = this.#captures.get(capture.captureId);
    if (existing && JSON.stringify(existing) !== JSON.stringify(capture)) throw new EdgeRuntimeError("target_changed", "edge capture id is already bound to another receipt");
    this.#captures.set(capture.captureId, structuredClone(capture));
    return structuredClone(capture);
  }

  getCapture(captureId: string): EdgeRuntimeCaptureV1 | undefined {
    const capture = this.#captures.get(captureId);
    return capture === undefined ? undefined : structuredClone(capture);
  }

  listCaptures(runtimeId?: string): readonly EdgeRuntimeCaptureV1[] {
    return [...this.#captures.values()]
      .filter(capture => runtimeId === undefined || capture.runtimeId === runtimeId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.captureId.localeCompare(right.captureId))
      .map(capture => structuredClone(capture));
  }

  readOperationIntent(runtimeId: string, idempotencyKey: string): EdgeRuntimeOperationIntentV1 | undefined {
    const intent = this.#operationIntents.get(`${runtimeId}:${idempotencyKey}`);
    return intent && structuredClone(intent);
  }

  readOperationIntentByOperationId(runtimeId: string, operationId: string): EdgeRuntimeOperationIntentV1 | undefined {
    for (const intent of this.#operationIntents.values()) {
      if (intent.runtimeId === runtimeId && intent.operationId === operationId) return structuredClone(intent);
    }
    return undefined;
  }

  writeOperationIntent(intent: EdgeRuntimeOperationIntentV1): void {
    const key = `${intent.runtimeId}:${intent.idempotencyKey}`;
    if (this.#operationIntents.has(key)) throw new EdgeRuntimeError("target_changed", `edge operation intent already exists: ${intent.idempotencyKey}`);
    if ([...this.#operationIntents.values()].some(existing => existing.runtimeId === intent.runtimeId && existing.operationId === intent.operationId)) {
      throw new EdgeRuntimeError("target_changed", `edge operation id already exists: ${intent.operationId}`);
    }
    this.#operationIntents.set(key, structuredClone(intent));
  }

  updateOperationIntent(intent: EdgeRuntimeOperationIntentV1): void {
    const key = `${intent.runtimeId}:${intent.idempotencyKey}`;
    if (!this.#operationIntents.has(key)) throw new EdgeRuntimeError("service_unavailable", `edge operation intent is missing: ${intent.idempotencyKey}`);
    this.#operationIntents.set(key, structuredClone(intent));
  }
}

export class EdgeRuntimeError extends Error {
  constructor(readonly code: "invalid_request" | "permission_denied" | "target_changed" | "service_unavailable", message: string) {
    super(message);
    this.name = "EdgeRuntimeError";
  }
}

export interface EdgeRuntimeManagerOptions {
  readonly store?: EdgeRuntimeStore;
  readonly now?: () => string;
  /** Require JWK-bound ES256 enrollment proofs at this deployment boundary. */
  readonly requireCryptographicProof?: boolean;
}

export interface EdgeRuntimeDispatchLeaseV1 {
  readonly leaseId: string;
  readonly runtimeId: string;
  readonly bindingId: string;
  readonly connectionRevision: string;
  readonly runtimeEpoch: number;
  readonly issuedAt: string;
}

export class EdgeRuntimeManager {
  readonly store: EdgeRuntimeStore;
  readonly now: () => string;
  readonly requireCryptographicProof: boolean;
  /** A cached probe belongs to one uninterrupted activation of this bridge. */
  readonly #latestProbes = new Map<string, Map<string, string>>();
  readonly #leases = new Map<string, EdgeRuntimeDispatchLeaseV1 & {
    readonly identity: EdgeRuntimeIdentityV1;
    readonly binding: EdgeBridgeBindingV1;
  }>();

  constructor(options: EdgeRuntimeManagerOptions = {}) {
    this.store = options.store ?? new InMemoryEdgeRuntimeStore();
    this.now = options.now ?? (() => new Date().toISOString());
    this.requireCryptographicProof = options.requireCryptographicProof ?? false;
  }

  get(runtimeId: string): EdgeRuntimeRecordV1 | undefined {
    const record = this.store.read(runtimeId);
    return record ? cloneRecord(record) : undefined;
  }

  list(ownerScope?: string): readonly EdgeRuntimeRecordV1[] {
    const records = this.store.list?.(ownerScope)
      ?? (ownerScope === undefined ? [] : this.store.read(ownerScope) ? [this.store.read(ownerScope)!] : []);
    return records.map(cloneRecord);
  }

  enroll(identity: EdgeRuntimeIdentityV1, grant: EdgeRuntimeEnrollmentGrantV1, proof: EdgeRuntimeKeyProofV1): EdgeRuntimeRecordV1 {
    const now = this.now();
    if (!isEdgeRuntimeRecordV1({
      schemaVersion: "1.0",
      identity,
      health: { status: "enrollment_pending", observedAt: now, journalHead: 0, activeLeaseCount: 0 },
      bindings: [],
    }) || !isEdgeRuntimeEnrollmentGrantV1(grant) || !isEdgeRuntimeKeyProofV1(proof)) {
      throw new EdgeRuntimeError("invalid_request", "edge enrollment input is invalid");
    }
    if (grant.runtimeId !== identity.runtimeId || grant.ownerScope !== identity.ownerScope
      || proof.runtimeId !== identity.runtimeId || proof.publicKeyFingerprint !== identity.publicKeyFingerprint
      || proof.challengeNonce !== grant.challengeNonce) {
      throw new EdgeRuntimeError("permission_denied", "edge enrollment proof does not match the grant");
    }
    if (!verifyEdgeRuntimeKeyProofV1(proof)) {
      throw new EdgeRuntimeError("permission_denied", "edge enrollment key proof signature is invalid");
    }
    if (this.requireCryptographicProof && !isEdgeRuntimeCryptographicKeyProofV1(proof)) {
      throw new EdgeRuntimeError("permission_denied", "edge enrollment requires a cryptographic key proof");
    }
    if (Date.parse(grant.issuedAt) > Date.parse(proof.verifiedAt) || Date.parse(proof.verifiedAt) > Date.parse(now)
      || Date.parse(grant.expiresAt) <= Date.parse(now)) {
      throw new EdgeRuntimeError("permission_denied", "edge enrollment requires a current grant and proof");
    }
    const existing = this.store.read(identity.runtimeId);
    if (existing && (!sameIdentity(existing.identity, identity) || existing.revokedAt
      || ["revoked", "retired"].includes(existing.health.status))) {
      throw new EdgeRuntimeError("target_changed", "edge enrollment cannot replace an identity or restore a revoked runtime");
    }
    const allowedTransports = [...new Set(grant.allowedTransports)];
    const previous = existing?.allowedTransports;
    if (previous && allowedTransports.some(transport => !previous.includes(transport))) {
      throw new EdgeRuntimeError("permission_denied", "edge enrollment cannot extend the current transport grant");
    }
    if (existing?.bindings.some(binding => binding.active && !allowedTransports.includes(binding.transport))) {
      throw new EdgeRuntimeError("permission_denied", "disable active bindings outside the transport grant before enrollment");
    }
    const record: EdgeRuntimeRecordV1 = {
      schemaVersion: "1.0",
      identity,
      allowedTransports,
      health: existing ? { ...existing.health, status: existing.health.status === "enrollment_pending" ? "enrolled" : existing.health.status }
        : { status: "enrolled", observedAt: now, journalHead: 0, activeLeaseCount: 0 },
      bindings: existing?.bindings ?? [],
      enrolledAt: existing?.enrolledAt ?? now,
    };
    this.store.write(record);
    return record;
  }

  updateHealth(runtimeId: string, health: EdgeRuntimeHealthV1): EdgeRuntimeRecordV1 {
    const record = this.require(runtimeId);
    if (!isEdgeRuntimeRecordV1(record) || !isEdgeRuntimeRecordV1({ ...record, health })) {
      throw new EdgeRuntimeError("invalid_request", "edge runtime health is invalid");
    }
    if (["revoked", "retired"].includes(record.health.status)) {
      throw new EdgeRuntimeError("permission_denied", "revoked edge runtime cannot update health");
    }
    if (health.journalHead < record.health.journalHead) {
      throw new EdgeRuntimeError("target_changed", "edge runtime journal head cannot move backwards");
    }
    if (Date.parse(health.observedAt) < Date.parse(record.health.observedAt)) {
      throw new EdgeRuntimeError("target_changed", "edge runtime health observation is older than the stored state");
    }
    if (health.activeLeaseCount < this.activeLeases(runtimeId).length) {
      throw new EdgeRuntimeError("target_changed", "edge heartbeat omits active dispatch leases");
    }
    const next = { ...record, health } satisfies EdgeRuntimeRecordV1;
    this.store.write(next);
    if (!["enrolled", "online", "degraded"].includes(health.status)) this.#latestProbes.delete(runtimeId);
    return next;
  }

  bind(runtimeId: string, binding: EdgeBridgeBindingV1): EdgeRuntimeRecordV1 {
    const record = this.require(runtimeId);
    if (!isEdgeBridgeBindingV1(binding) || binding.runtimeId !== runtimeId) {
      throw new EdgeRuntimeError("invalid_request", "edge bridge binding is invalid");
    }
    if (record.revokedAt || ["revoked", "retired"].includes(record.health.status)) {
      throw new EdgeRuntimeError("permission_denied", "revoked edge runtime cannot bind a target");
    }
    const existing = record.bindings.find(item => item.bindingId === binding.bindingId);
    if (existing && !sameBinding(existing, binding)) {
      throw new EdgeRuntimeError("target_changed", "edge bridge binding must retain its target, revision, transport, channel and profile");
    }
    if ((!existing || binding.active) && !record.allowedTransports?.includes(binding.transport)) {
      throw new EdgeRuntimeError("permission_denied", "edge bridge transport requires an enrollment grant");
    }
    if (!existing && record.bindings.length >= 256) {
      throw new EdgeRuntimeError("invalid_request", "edge runtime binding limit reached");
    }
    const bindings = [...record.bindings.filter(item => item.bindingId !== binding.bindingId), binding];
    const expired = binding.active ? [] : this.activeLeases(runtimeId).filter(lease => lease.bindingId === binding.bindingId);
    const next = { ...record, bindings, health: {
      ...record.health, activeLeaseCount: record.health.activeLeaseCount - expired.length,
    } } satisfies EdgeRuntimeRecordV1;
    this.store.write(next);
    if (!binding.active) this.#latestProbes.get(runtimeId)?.delete(binding.bindingId);
    for (const lease of expired) this.#leases.delete(lease.leaseId);
    return next;
  }

  revoke(runtimeId: string): EdgeRuntimeRecordV1 {
    const record = this.require(runtimeId);
    const now = this.now();
    const next: EdgeRuntimeRecordV1 = {
      ...record,
      health: { ...record.health, status: "revoked", observedAt: now, activeLeaseCount: 0 },
      bindings: record.bindings.map(binding => ({ ...binding, active: false })),
      revokedAt: now,
    };
    this.store.write(next);
    this.#latestProbes.delete(runtimeId);
    for (const lease of this.activeLeases(runtimeId)) this.#leases.delete(lease.leaseId);
    return next;
  }

  /**
   * Clear leases that belonged to a process which was not able to report a
   * terminal receipt. The action owner must reconcile any in-flight attempt
   * before creating another mutating dispatch.
   */
  recoverAfterRestart(): readonly EdgeRuntimeRecordV1[] {
    const recovered: EdgeRuntimeRecordV1[] = [];
    for (const record of this.list()) {
      const next = this.recoverRuntimeAfterRestart(record.identity.runtimeId);
      if (next) recovered.push(next);
    }
    this.#leases.clear();
    this.#latestProbes.clear();
    return recovered;
  }

  /**
   * Reconcile leases left by one edge process before a replacement process
   * starts. A missing terminal receipt stays unresolved and is never replayed
   * by this method.
   */
  recoverRuntimeAfterRestart(runtimeId: string): EdgeRuntimeRecordV1 | undefined {
    this.#latestProbes.delete(runtimeId);
    const record = this.store.read(runtimeId);
    if (!record || record.health.activeLeaseCount <= 0) {
      for (const [leaseId, lease] of this.#leases) {
        if (lease.runtimeId === runtimeId) this.#leases.delete(leaseId);
      }
      return undefined;
    }
    const next: EdgeRuntimeRecordV1 = {
      ...record,
      health: {
        ...record.health,
        status: ["revoked", "retired"].includes(record.health.status) ? record.health.status : "degraded",
        activeLeaseCount: 0,
        lastErrorCode: "service_unavailable",
        observedAt: this.now(),
      },
    };
    this.store.write(next);
    for (const [leaseId, lease] of this.#leases) {
      if (lease.runtimeId === runtimeId) this.#leases.delete(leaseId);
    }
    return cloneRecord(next);
  }

  assertDispatchable(runtimeId: string, bindingId?: string, connectionRevision?: string): EdgeRuntimeRecordV1 {
    const record = this.require(runtimeId);
    if (record.revokedAt || !["enrolled", "online", "degraded"].includes(record.health.status)) {
      throw new EdgeRuntimeError("permission_denied", "edge runtime is not dispatchable");
    }
    if (bindingId !== undefined) {
      const binding = record.bindings.find(item => item.bindingId === bindingId && item.active);
      if (!binding) throw new EdgeRuntimeError("service_unavailable", "edge bridge binding is not active");
      if (!record.allowedTransports?.includes(binding.transport)) {
        throw new EdgeRuntimeError("permission_denied", "edge dispatch requires an enrolled transport");
      }
      if (connectionRevision !== undefined && binding.connectionRevision !== connectionRevision) {
        throw new EdgeRuntimeError("target_changed", "edge bridge connection revision changed");
      }
    }
    return record;
  }

  beginDispatch(runtimeId: string, bindingId: string, connectionRevision: string, kind?: EdgeRuntimeOperationKindV1): EdgeRuntimeDispatchLeaseV1 {
    const record = this.assertDispatchable(runtimeId, bindingId, connectionRevision);
    const lease: EdgeRuntimeDispatchLeaseV1 = {
      leaseId: `${runtimeId}:${record.identity.runtimeEpoch}:${randomUUID()}`,
      runtimeId,
      bindingId,
      connectionRevision,
      runtimeEpoch: record.identity.runtimeEpoch,
      issuedAt: this.now(),
    };
    this.store.write({
      ...record,
      health: { ...record.health, activeLeaseCount: record.health.activeLeaseCount + 1, observedAt: lease.issuedAt },
    });
    this.#leases.set(lease.leaseId, { ...lease, identity: record.identity, binding: record.bindings.find(item => item.bindingId === bindingId)! });
    if (kind === "discover") {
      const probes = this.#latestProbes.get(runtimeId) ?? new Map<string, string>();
      probes.set(bindingId, lease.leaseId);
      this.#latestProbes.set(runtimeId, probes);
    }
    if (kind === "disconnect") this.#latestProbes.get(runtimeId)?.delete(bindingId);
    return lease;
  }

  isLatestDiscovery(lease: EdgeRuntimeDispatchLeaseV1): boolean {
    return this.#latestProbes.get(lease.runtimeId)?.get(lease.bindingId) === lease.leaseId;
  }

  endDispatch(leaseId: string, expectedRuntimeId?: string): EdgeRuntimeRecordV1 {
    const lease = this.#leases.get(leaseId);
    if (!lease || (expectedRuntimeId !== undefined && lease.runtimeId !== expectedRuntimeId)) {
      throw new EdgeRuntimeError("target_changed", "edge dispatch lease is not active for this runtime");
    }
    const record = this.require(lease.runtimeId);
    const binding = record.bindings.find(item => item.bindingId === lease.bindingId);
    if (!sameIdentity(record.identity, lease.identity) || record.revokedAt || ["revoked", "retired"].includes(record.health.status)
      || !binding?.active || !sameBinding(binding, lease.binding) || !record.allowedTransports?.includes(binding.transport)
      || record.health.activeLeaseCount < 1) {
      throw new EdgeRuntimeError("target_changed", "edge dispatch identity or bridge changed before completion");
    }
    const activeLeaseCount = record.health.activeLeaseCount - 1;
    const next = { ...record, health: { ...record.health, activeLeaseCount, observedAt: this.now() } } satisfies EdgeRuntimeRecordV1;
    this.store.write(next);
    this.#leases.delete(leaseId);
    return next;
  }

  private activeLeases(runtimeId: string) {
    return [...this.#leases.values()].filter(lease => lease.runtimeId === runtimeId);
  }

  private require(runtimeId: string): EdgeRuntimeRecordV1 {
    const record = this.store.read(runtimeId);
    if (!record) throw new EdgeRuntimeError("service_unavailable", "edge runtime is not enrolled");
    return record;
  }
}

function sameIdentity(a: EdgeRuntimeIdentityV1, b: EdgeRuntimeIdentityV1): boolean {
  return a.runtimeId === b.runtimeId && a.runtimeEpoch === b.runtimeEpoch && a.ownerScope === b.ownerScope
    && a.kind === b.kind && a.publicKeyFingerprint === b.publicKeyFingerprint;
}

function sameBinding(a: EdgeBridgeBindingV1, b: EdgeBridgeBindingV1): boolean {
  return a.runtimeId === b.runtimeId && a.bindingId === b.bindingId && a.deviceId === b.deviceId
    && a.connectionRevision === b.connectionRevision && a.transport === b.transport
    && a.channelRef === b.channelRef && a.protocolProfileId === b.protocolProfileId;
}

function cloneRecord(record: EdgeRuntimeRecordV1): EdgeRuntimeRecordV1 {
  return {
    ...record,
    identity: { ...record.identity },
    health: { ...record.health },
    ...(record.allowedTransports && { allowedTransports: [...record.allowedTransports] }),
    bindings: record.bindings.map(binding => ({ ...binding })),
  };
}
