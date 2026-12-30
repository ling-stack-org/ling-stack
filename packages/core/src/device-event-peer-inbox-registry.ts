import { createHash, timingSafeEqual } from "node:crypto";

import type { DeviceEventPeerProjectionPageV1 } from "@ling-stack/contracts";
import {
  SqliteDeviceEventPeerInboxStore,
  type DeviceEventPeerInboxAppendResultV1,
  type DeviceEventPeerInboxBindingV1,
} from "./storage/sqlite/device-event-peer-inbox-store.js";

export interface DeviceEventPeerIngressRuntimeV1 {
  readonly inboxId: string;
  readonly binding: DeviceEventPeerInboxBindingV1;
  readonly append: (page: DeviceEventPeerProjectionPageV1) => DeviceEventPeerInboxAppendResultV1;
}

interface EntryV1 extends DeviceEventPeerIngressRuntimeV1 {
  readonly credentialFingerprint: string;
  readonly expiresAt?: string;
}

export class DeviceEventPeerIngressRegistryError extends Error {
  constructor(readonly code: "invalid_registration" | "duplicate_inbox" | "credential_mismatch", message: string) {
    super(message);
    this.name = "DeviceEventPeerIngressRegistryError";
  }
}

/** Authenticated receiver-side registry for independent Edge event inboxes. */
export class AuthenticatedDeviceEventPeerIngressRegistry {
  readonly #entries = new Map<string, EntryV1>();
  readonly #now: () => string;

  constructor(options: { readonly now?: () => string } = {}) {
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  register(input: {
    readonly inboxId: string;
    readonly binding: DeviceEventPeerInboxBindingV1;
    readonly store: SqliteDeviceEventPeerInboxStore;
    readonly credential: string;
    readonly expiresAt?: string;
  }): EntryV1 {
    if (!isText(input.inboxId) || input.binding.inboxId !== input.inboxId
      || !isText(input.credential, 4096)
      || (input.expiresAt !== undefined && !isTimestamp(input.expiresAt))) {
      throw new DeviceEventPeerIngressRegistryError("invalid_registration", "event peer ingress registration is invalid");
    }
    if (this.#entries.has(input.inboxId)) throw new DeviceEventPeerIngressRegistryError("duplicate_inbox", "event peer ingress is already registered");
    const entry: EntryV1 = {
      inboxId: input.inboxId,
      binding: { ...input.binding },
      credentialFingerprint: fingerprint(input.credential),
      ...(input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt }),
      append: page => input.store.append(input.binding, page),
    };
    this.#entries.set(input.inboxId, entry);
    return cloneEntry(entry);
  }

  getAuthenticated(inboxId: string, credential: string): DeviceEventPeerIngressRuntimeV1 | undefined {
    const entry = this.currentEntry(inboxId);
    if (!entry || !isText(credential, 4096) || !safeEqual(entry.credentialFingerprint, fingerprint(credential))) return undefined;
    return cloneRuntime(entry);
  }

  acceptsCredential(authorization: unknown): boolean {
    if (typeof authorization !== "string" || !authorization.startsWith("Bearer ")) return false;
    const credential = authorization.slice("Bearer ".length).trim();
    return isText(credential, 4096) && [...this.#entries.keys()].some(id => this.getAuthenticated(id, credential) !== undefined);
  }

  credentialFingerprints(): readonly string[] {
    return [...this.#entries.values()].map(entry => entry.credentialFingerprint);
  }

  list(): readonly EntryV1[] {
    this.pruneExpired();
    return [...this.#entries.values()].map(cloneEntry);
  }

  private currentEntry(inboxId: string): EntryV1 | undefined {
    if (!isText(inboxId)) return undefined;
    const entry = this.#entries.get(inboxId);
    if (!entry) return undefined;
    if (entry.expiresAt !== undefined && Date.parse(entry.expiresAt) <= Date.parse(this.#now())) {
      this.#entries.delete(inboxId);
      return undefined;
    }
    return entry;
  }

  private pruneExpired(): void { for (const id of this.#entries.keys()) this.currentEntry(id); }
}

function cloneRuntime(entry: EntryV1): DeviceEventPeerIngressRuntimeV1 {
  return { inboxId: entry.inboxId, binding: { ...entry.binding }, append: entry.append };
}

function cloneEntry(entry: EntryV1): EntryV1 {
  return { ...cloneRuntime(entry), credentialFingerprint: entry.credentialFingerprint, ...(entry.expiresAt === undefined ? {} : { expiresAt: entry.expiresAt }) };
}

function fingerprint(value: string): string { return createHash("sha256").update(value, "utf8").digest("hex"); }
function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}
function isText(value: unknown, max = 512): value is string { return typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value; }
function isTimestamp(value: string): boolean { return Number.isFinite(Date.parse(value)); }
