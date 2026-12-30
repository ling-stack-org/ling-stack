import { randomUUID } from "node:crypto";

import {
  isDeviceCredentialDeliveryLeaseV1,
  isDeviceSecretReferenceV1,
  isDeviceLifecycleDispatchableV1,
  type DeviceCredentialDeliveryFailureV1,
  type DeviceCredentialDeliveryLeaseV1,
  type DeviceGraphOwnerKindV1,
  type DeviceSecretReferenceV1,
} from "@ling-stack/contracts";

import { assertDeviceSecretResolution, DeviceSecretBrokerError, type DeviceSecretBrokerV1, type DeviceSecretResolutionV1 } from "./device-secret-broker.js";
import { DeviceLifecycleManager } from "./device-lifecycle.js";

export type DeviceCredentialDeliveryStoreErrorCodeV1 = "duplicate" | "not_found" | "revision_conflict" | "invalid_record";

export class DeviceCredentialDeliveryStoreError extends Error {
  constructor(readonly code: DeviceCredentialDeliveryStoreErrorCodeV1, message: string) {
    super(message);
    this.name = "DeviceCredentialDeliveryStoreError";
  }
}

export interface DeviceCredentialDeliveryStoreV1 {
  create(lease: DeviceCredentialDeliveryLeaseV1): DeviceCredentialDeliveryLeaseV1;
  get(leaseId: string): DeviceCredentialDeliveryLeaseV1 | undefined;
  list(ownerScope?: string): readonly DeviceCredentialDeliveryLeaseV1[];
  save(lease: DeviceCredentialDeliveryLeaseV1, expectedRevision: number): DeviceCredentialDeliveryLeaseV1;
}

export type DeviceCredentialDeliveryErrorCodeV1 =
  | "invalid_request"
  | "not_found"
  | "owner_scope_mismatch"
  | "binding_conflict"
  | "state_conflict"
  | "expired"
  | "credential_changed"
  | "secret_rejected"
  | "revision_conflict";

export class DeviceCredentialDeliveryError extends Error {
  constructor(readonly code: DeviceCredentialDeliveryErrorCodeV1, message: string, readonly cause?: unknown) {
    super(message);
    this.name = "DeviceCredentialDeliveryError";
  }
}

export interface DeviceCredentialDeliveryIssueInputV1 {
  readonly leaseId?: string;
  readonly targetDeviceId: string;
  readonly credentialId: string;
  readonly credentialRevision: string;
  readonly credentialFingerprint: string;
  readonly recipientOwnerKind: DeviceGraphOwnerKindV1;
  readonly recipientOwnerId: string;
  readonly routeRevision: string;
  readonly actionId: string;
  readonly secretReference: DeviceSecretReferenceV1;
  readonly expiresAt: string;
}

export interface DeviceCredentialDeliveryBindingV1 {
  readonly actionId: string;
  readonly recipientOwnerKind: DeviceGraphOwnerKindV1;
  readonly recipientOwnerId: string;
  readonly routeRevision: string;
}

export interface DeviceCredentialDeliveryResolutionV1 {
  readonly lease: DeviceCredentialDeliveryLeaseV1;
  /** Secret material is returned only to the caller and is never stored in the lease. */
  readonly resolution: DeviceSecretResolutionV1;
}

class InMemoryDeviceCredentialDeliveryStore implements DeviceCredentialDeliveryStoreV1 {
  readonly #leases = new Map<string, DeviceCredentialDeliveryLeaseV1>();

  create(lease: DeviceCredentialDeliveryLeaseV1): DeviceCredentialDeliveryLeaseV1 {
    assertLease(lease);
    if (this.#leases.has(lease.leaseId)) throw new DeviceCredentialDeliveryStoreError("duplicate", "credential delivery lease already exists");
    this.#leases.set(lease.leaseId, cloneLease(lease));
    return cloneLease(lease);
  }

  get(leaseId: string): DeviceCredentialDeliveryLeaseV1 | undefined {
    const lease = this.#leases.get(leaseId);
    return lease && cloneLease(lease);
  }

  list(ownerScope?: string): readonly DeviceCredentialDeliveryLeaseV1[] {
    return [...this.#leases.values()]
      .filter(lease => ownerScope === undefined || lease.ownerScope === ownerScope)
      .map(cloneLease);
  }

  save(lease: DeviceCredentialDeliveryLeaseV1, expectedRevision: number): DeviceCredentialDeliveryLeaseV1 {
    assertLease(lease);
    const current = this.#leases.get(lease.leaseId);
    if (!current) throw new DeviceCredentialDeliveryStoreError("not_found", "credential delivery lease is not known");
    if (current.journalRevision !== expectedRevision) throw new DeviceCredentialDeliveryStoreError("revision_conflict", "credential delivery lease revision is stale");
    this.#leases.set(lease.leaseId, cloneLease(lease));
    return cloneLease(lease);
  }
}

export interface DeviceCredentialDeliveryManagerOptionsV1 {
  readonly lifecycle: DeviceLifecycleManager;
  readonly secretBroker?: DeviceSecretBrokerV1;
  readonly store?: DeviceCredentialDeliveryStoreV1;
  readonly now?: () => string;
  readonly createLeaseId?: () => string;
}

/**
 * Issues target and route bound credential leases. The lifecycle record and
 * journal contain only credential metadata and a secret reference; the broker
 * material is returned to an authorized executor for the single resolution.
 */
export class DeviceCredentialDeliveryManager {
  readonly lifecycle: DeviceLifecycleManager;
  readonly secretBroker?: DeviceSecretBrokerV1;
  readonly store: DeviceCredentialDeliveryStoreV1;
  readonly now: () => string;
  readonly #createLeaseId: () => string;

  constructor(options: DeviceCredentialDeliveryManagerOptionsV1) {
    this.lifecycle = options.lifecycle;
    this.secretBroker = options.secretBroker;
    this.store = options.store ?? new InMemoryDeviceCredentialDeliveryStore();
    this.now = options.now ?? (() => new Date().toISOString());
    this.#createLeaseId = options.createLeaseId ?? (() => randomUUID());
  }

  issue(input: DeviceCredentialDeliveryIssueInputV1): DeviceCredentialDeliveryLeaseV1 {
    const current = this.lifecycle.assertDispatchable(input.targetDeviceId);
    if (!isDeviceSecretReferenceV1(input.secretReference)
      || input.secretReference.targetDeviceId !== input.targetDeviceId) {
      throw new DeviceCredentialDeliveryError("invalid_request", "secret reference is not bound to the target");
    }
    if (current.credential.credentialId !== input.credentialId
      || current.credential.revision !== input.credentialRevision
      || current.credential.fingerprint !== input.credentialFingerprint) {
      throw new DeviceCredentialDeliveryError("credential_changed", "credential metadata is stale");
    }
    const issuedAt = this.now();
    if (!isTimestamp(issuedAt) || !isTimestamp(input.expiresAt) || Date.parse(input.expiresAt) <= Date.parse(issuedAt)) {
      throw new DeviceCredentialDeliveryError("invalid_request", "credential delivery expiry is invalid");
    }
    if (Date.parse(input.expiresAt) > Date.parse(input.secretReference.expiresAt)
      || (current.credential.expiresAt !== undefined && Date.parse(input.expiresAt) > Date.parse(current.credential.expiresAt))) {
      throw new DeviceCredentialDeliveryError("expired", "credential delivery exceeds credential expiry");
    }
    const lease: DeviceCredentialDeliveryLeaseV1 = {
      schemaVersion: "1.0",
      leaseId: input.leaseId ?? this.#createLeaseId(),
      ownerScope: current.ownership.ownerScope,
      targetDeviceId: input.targetDeviceId,
      credentialId: input.credentialId,
      credentialRevision: input.credentialRevision,
      credentialFingerprint: input.credentialFingerprint,
      recipientOwnerKind: input.recipientOwnerKind,
      recipientOwnerId: input.recipientOwnerId,
      routeRevision: input.routeRevision,
      actionId: input.actionId,
      secretReference: { ...input.secretReference },
      state: "pending",
      issuedAt,
      expiresAt: input.expiresAt,
      updatedAt: issuedAt,
      journalRevision: 1,
      evidenceRefs: [],
    };
    return this.store.create(lease);
  }

  get(leaseId: string): DeviceCredentialDeliveryLeaseV1 {
    const lease = this.store.get(leaseId);
    if (!lease) throw new DeviceCredentialDeliveryError("not_found", `credential delivery lease is not known: ${leaseId}`);
    return lease;
  }

  list(ownerScope?: string): readonly DeviceCredentialDeliveryLeaseV1[] {
    return this.store.list(ownerScope);
  }

  resolve(leaseId: string, binding: DeviceCredentialDeliveryBindingV1): DeviceCredentialDeliveryResolutionV1 {
    const lease = this.get(leaseId);
    this.assertBinding(lease, binding);
    if (lease.state !== "pending") throw new DeviceCredentialDeliveryError("state_conflict", `credential delivery lease is ${lease.state}`);
    const now = this.now();
    this.assertUsable(lease, now);
    if (!this.secretBroker) {
      this.transition(lease, { state: "failed", failureCode: "broker_unavailable" });
      throw new DeviceCredentialDeliveryError("secret_rejected", "no target secret broker is configured");
    }
    let resolution: DeviceSecretResolutionV1;
    try {
      resolution = this.secretBroker.resolve({
        actionId: lease.actionId,
        targetDeviceId: lease.targetDeviceId,
        reference: lease.secretReference,
        now,
      });
      assertDeviceSecretResolution(lease.secretReference, resolution);
    } catch (error) {
      const failureCode = mapBrokerFailure(error);
      this.transition(lease, { state: "failed", failureCode });
      throw new DeviceCredentialDeliveryError("secret_rejected", "secret broker rejected credential delivery", error);
    }
    this.assertUsable(lease, this.now());
    const delivered = this.transition(lease, { state: "delivered", failureCode: undefined });
    return { lease: delivered, resolution };
  }

  acknowledge(leaseId: string, binding: DeviceCredentialDeliveryBindingV1, evidenceRef?: string): DeviceCredentialDeliveryLeaseV1 {
    const lease = this.get(leaseId);
    this.assertBinding(lease, binding);
    if (lease.state !== "delivered") throw new DeviceCredentialDeliveryError("state_conflict", `credential delivery lease is ${lease.state}`);
    return this.transition(lease, { state: "acknowledged", evidenceRef, failureCode: undefined });
  }

  markUnknown(leaseId: string, binding: DeviceCredentialDeliveryBindingV1, evidenceRef: string): DeviceCredentialDeliveryLeaseV1 {
    if (!isText(evidenceRef)) throw new DeviceCredentialDeliveryError("invalid_request", "unknown delivery requires evidence");
    const lease = this.get(leaseId);
    this.assertBinding(lease, binding);
    if (lease.state !== "pending" && lease.state !== "delivered") throw new DeviceCredentialDeliveryError("state_conflict", `credential delivery lease is ${lease.state}`);
    return this.transition(lease, { state: "unknown", evidenceRef, failureCode: undefined });
  }

  retryUnknown(leaseId: string, binding: DeviceCredentialDeliveryBindingV1, recoveryEvidenceRef: string): DeviceCredentialDeliveryLeaseV1 {
    if (!isText(recoveryEvidenceRef)) throw new DeviceCredentialDeliveryError("invalid_request", "credential retry requires recovery evidence");
    const lease = this.get(leaseId);
    this.assertBinding(lease, binding, true);
    if (lease.state !== "unknown") throw new DeviceCredentialDeliveryError("state_conflict", `credential delivery lease is ${lease.state}`);
    const failure = this.unusableReason(lease, this.now());
    if (failure) return this.transition(lease, { state: failure === "expired" ? "failed" : "revoked", failureCode: failure, evidenceRef: recoveryEvidenceRef });
    return this.transition(lease, {
      state: "pending",
      routeRevision: binding.routeRevision,
      evidenceRef: recoveryEvidenceRef,
      failureCode: undefined,
    });
  }

  revoke(leaseId: string, reason: "credential_changed" | "route_stale" = "route_stale"): DeviceCredentialDeliveryLeaseV1 {
    const lease = this.get(leaseId);
    if (lease.state === "acknowledged" || lease.state === "revoked") return lease;
    return this.transition(lease, { state: "revoked", failureCode: reason });
  }

  private unusableReason(lease: DeviceCredentialDeliveryLeaseV1, now: string): "credential_changed" | "expired" | undefined {
    const current = this.lifecycle.get(lease.targetDeviceId);
    if (!isTimestamp(now) || Date.parse(now) >= Math.min(Date.parse(lease.expiresAt), Date.parse(lease.secretReference.expiresAt))) return "expired";
    if (current.ownership.ownerScope !== lease.ownerScope || !sameCredential(current.credential, lease)
      || !isDeviceLifecycleDispatchableV1(current, now)) return "credential_changed";
    return undefined;
  }

  private assertUsable(lease: DeviceCredentialDeliveryLeaseV1, now: string): void {
    const failure = this.unusableReason(lease, now);
    if (!failure) return;
    this.transition(lease, { state: failure === "expired" ? "failed" : "revoked", failureCode: failure });
    throw new DeviceCredentialDeliveryError(failure, "credential delivery authorization is no longer valid");
  }

  private assertBinding(lease: DeviceCredentialDeliveryLeaseV1, binding: DeviceCredentialDeliveryBindingV1, allowRouteChange = false): void {
    if (lease.actionId !== binding.actionId
      || lease.recipientOwnerKind !== binding.recipientOwnerKind
      || lease.recipientOwnerId !== binding.recipientOwnerId
      || (!allowRouteChange && lease.routeRevision !== binding.routeRevision)
      || !isText(binding.routeRevision, 128)) {
      throw new DeviceCredentialDeliveryError("binding_conflict", "credential delivery binding is stale");
    }
  }

  private transition(
    lease: DeviceCredentialDeliveryLeaseV1,
    patch: {
      readonly state: DeviceCredentialDeliveryLeaseV1["state"];
      readonly routeRevision?: string;
      readonly evidenceRef?: string;
      readonly failureCode?: DeviceCredentialDeliveryFailureV1;
    },
  ): DeviceCredentialDeliveryLeaseV1 {
    const next: DeviceCredentialDeliveryLeaseV1 = {
      ...lease,
      state: patch.state,
      routeRevision: patch.routeRevision ?? lease.routeRevision,
      evidenceRefs: patch.evidenceRef && !lease.evidenceRefs.includes(patch.evidenceRef)
        ? [...lease.evidenceRefs, patch.evidenceRef]
        : [...lease.evidenceRefs],
      failureCode: patch.failureCode,
      updatedAt: this.now(),
      journalRevision: lease.journalRevision + 1,
    };
    return this.store.save(next, lease.journalRevision);
  }
}

function assertLease(value: DeviceCredentialDeliveryLeaseV1): void {
  if (!isDeviceCredentialDeliveryLeaseV1(value)) throw new DeviceCredentialDeliveryStoreError("invalid_record", "credential delivery lease is invalid");
}

function cloneLease(value: DeviceCredentialDeliveryLeaseV1): DeviceCredentialDeliveryLeaseV1 {
  return { ...value, secretReference: { ...value.secretReference }, evidenceRefs: [...value.evidenceRefs] };
}

function sameCredential(credential: { readonly credentialId: string; readonly revision: string; readonly fingerprint: string }, lease: DeviceCredentialDeliveryLeaseV1): boolean {
  return credential.credentialId === lease.credentialId
    && credential.revision === lease.credentialRevision
    && credential.fingerprint === lease.credentialFingerprint;
}

function mapBrokerFailure(error: unknown): DeviceCredentialDeliveryFailureV1 {
  if (!(error instanceof DeviceSecretBrokerError)) return "broker_unavailable";
  if (error.code === "not_found") return "missing";
  if (error.code === "expired") return "expired";
  if (error.code === "target_mismatch") return "target_mismatch";
  if (error.code === "revision_mismatch") return "revision_mismatch";
  return "broker_unavailable";
}

function isTimestamp(value: unknown): value is string {
  return isText(value, 80) && Number.isFinite(Date.parse(value));
}

function isText(value: unknown, max = 512): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}
