import { createHash, timingSafeEqual } from "node:crypto";

import type { DeviceEventOwnerKindV1 } from "@ling-stack/contracts";

import type { DeviceEventPeerDeliveryRuntime } from "./device-event-peer-queue.js";

export interface DeviceEventPeerDeliveryRuntimeRegistryEntryV1 {
  readonly deliveryId: string;
  readonly sourceOwnerKind: DeviceEventOwnerKindV1;
  readonly sourceOwnerId: string;
  readonly targetPeerId: string;
  readonly credentialFingerprint: string;
  readonly expiresAt?: string;
  readonly runtime: DeviceEventPeerDeliveryRuntime;
}

export interface AuthenticatedDeviceEventPeerDeliveryRuntimeRegistryOptionsV1 {
  readonly now?: () => string;
}

export class DeviceEventPeerDeliveryRuntimeRegistryError extends Error {
  constructor(readonly code: "invalid_registration" | "duplicate_delivery" | "credential_mismatch", message: string) {
    super(message);
    this.name = "DeviceEventPeerDeliveryRuntimeRegistryError";
  }
}

/**
 * Installation-local event delivery registry with an authenticated lookup
 * boundary. Registration is an explicit trusted composition step; HTTP callers
 * must use getAuthenticated rather than the internal get lookup.
 */
export class AuthenticatedDeviceEventPeerDeliveryRuntimeRegistry {
  readonly #entries = new Map<string, DeviceEventPeerDeliveryRuntimeRegistryEntryV1>();
  readonly #now: () => string;

  constructor(options: AuthenticatedDeviceEventPeerDeliveryRuntimeRegistryOptionsV1 = {}) {
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  register(input: {
    readonly deliveryId: string;
    readonly runtime: DeviceEventPeerDeliveryRuntime;
    readonly credential: string;
    readonly expiresAt?: string;
  }): DeviceEventPeerDeliveryRuntimeRegistryEntryV1 {
    const state = input.runtime.state;
    if (!isText(input.deliveryId) || state.deliveryId !== input.deliveryId
      || !isText(input.credential, 4096)
      || (input.expiresAt !== undefined && !isTimestamp(input.expiresAt))) {
      throw new DeviceEventPeerDeliveryRuntimeRegistryError("invalid_registration", "event delivery registration is invalid");
    }
    const current = this.#entries.get(input.deliveryId);
    if (current) throw new DeviceEventPeerDeliveryRuntimeRegistryError("duplicate_delivery", "event delivery is already registered");
    const entry: DeviceEventPeerDeliveryRuntimeRegistryEntryV1 = {
      deliveryId: input.deliveryId,
      sourceOwnerKind: state.sourceOwnerKind,
      sourceOwnerId: state.sourceOwnerId,
      targetPeerId: state.targetPeerId,
      credentialFingerprint: fingerprint(input.credential),
      ...(input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt }),
      runtime: input.runtime,
    };
    this.#entries.set(entry.deliveryId, entry);
    return cloneEntry(entry);
  }

  unregister(deliveryId: string): boolean {
    return this.#entries.delete(deliveryId);
  }

  /** Internal composition lookup; HTTP routes use getAuthenticated. */
  get(deliveryId: string): DeviceEventPeerDeliveryRuntime | undefined {
    const entry = this.currentEntry(deliveryId);
    return entry?.runtime;
  }

  getAuthenticated(deliveryId: string, credential: string): DeviceEventPeerDeliveryRuntime | undefined {
    const entry = this.currentEntry(deliveryId);
    if (!entry || !isText(credential, 4096)) return undefined;
    if (!safeEqual(entry.credentialFingerprint, fingerprint(credential))) return undefined;
    return entry.runtime;
  }

  /**
   * The Daemon's outer bearer gate calls this before handing a request to the
   * peer route. The delivery route still performs the delivery-id lookup, so a
   * credential that belongs to one delivery cannot authorize another one.
   */
  acceptsCredential(authorization: unknown): boolean {
    if (typeof authorization !== "string" || !authorization.startsWith("Bearer ")) return false;
    const credential = authorization.slice("Bearer ".length).trim();
    if (!isText(credential, 4096)) return false;
    return [...this.#entries.keys()].some(deliveryId => this.getAuthenticated(deliveryId, credential) !== undefined);
  }

  credentialFingerprints(): readonly string[] {
    return [...this.#entries.values()].map(entry => entry.credentialFingerprint);
  }

  list(): readonly DeviceEventPeerDeliveryRuntimeRegistryEntryV1[] {
    this.pruneExpired();
    return [...this.#entries.values()].map(cloneEntry);
  }

  private currentEntry(deliveryId: string): DeviceEventPeerDeliveryRuntimeRegistryEntryV1 | undefined {
    if (!isText(deliveryId)) return undefined;
    const entry = this.#entries.get(deliveryId);
    if (!entry) return undefined;
    if (entry.expiresAt !== undefined && Date.parse(entry.expiresAt) <= Date.parse(this.#now())) {
      this.#entries.delete(deliveryId);
      return undefined;
    }
    return entry;
  }

  private pruneExpired(): void {
    for (const deliveryId of this.#entries.keys()) this.currentEntry(deliveryId);
  }
}

function fingerprint(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function safeEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left, "utf8");
  const rightBytes = Buffer.from(right, "utf8");
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

function cloneEntry(entry: DeviceEventPeerDeliveryRuntimeRegistryEntryV1): DeviceEventPeerDeliveryRuntimeRegistryEntryV1 {
  return { ...entry };
}

function isText(value: unknown, max = 512): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value;
}

function isTimestamp(value: string): boolean {
  return Number.isFinite(Date.parse(value));
}
