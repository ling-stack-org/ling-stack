import { createPublicKey, type KeyObject } from "node:crypto";

import {
  isDeviceResourcePublisherKeyV1,
  type DeviceResourceManifestV1,
  type DeviceResourcePublisherKeyV1,
} from "@ling-stack/contracts";

import { verifyDeviceResourceManifestSignatureV1 } from "./device-resource-security.js";

export interface DeviceResourcePublisherKeyStore {
  read(publisherId: string, keyId: string): DeviceResourcePublisherKeyV1 | undefined;
  list(): readonly DeviceResourcePublisherKeyV1[];
  write(record: DeviceResourcePublisherKeyV1): void;
}

export class InMemoryDeviceResourcePublisherKeyStore implements DeviceResourcePublisherKeyStore {
  readonly #records = new Map<string, DeviceResourcePublisherKeyV1>();

  read(publisherId: string, keyId: string): DeviceResourcePublisherKeyV1 | undefined {
    return this.#records.get(`${publisherId}\u0000${keyId}`);
  }

  list(): readonly DeviceResourcePublisherKeyV1[] {
    return [...this.#records.values()].sort((left, right) =>
      `${left.publisherId}\u0000${left.keyId}`.localeCompare(`${right.publisherId}\u0000${right.keyId}`));
  }

  write(record: DeviceResourcePublisherKeyV1): void {
    this.#records.set(`${record.publisherId}\u0000${record.keyId}`, record);
  }
}

export type DeviceResourcePublisherKeyErrorCode =
  | "invalid_key"
  | "invalid_record"
  | "already_exists"
  | "not_found"
  | "revoked";

export class DeviceResourcePublisherKeyError extends Error {
  constructor(readonly code: DeviceResourcePublisherKeyErrorCode, message: string) {
    super(message);
    this.name = "DeviceResourcePublisherKeyError";
  }
}

export interface DeviceResourcePublisherKeyManagerOptions {
  readonly store?: DeviceResourcePublisherKeyStore;
  readonly now?: () => string;
}

export interface RegisterDeviceResourcePublisherKeyInput {
  readonly publisherId: string;
  readonly keyId: string;
  readonly publicKey: KeyObject | string;
  readonly state?: "active";
  readonly createdAt?: string;
}

/**
 * Publisher key lifecycle for signed device resources. Only public SPKI
 * material is persisted; the corresponding private key never crosses this
 * boundary.
 */
export class DeviceResourcePublisherKeyManager {
  readonly store: DeviceResourcePublisherKeyStore;
  readonly now: () => string;

  constructor(options: DeviceResourcePublisherKeyManagerOptions = {}) {
    this.store = options.store ?? new InMemoryDeviceResourcePublisherKeyStore();
    this.now = options.now ?? (() => new Date().toISOString());
  }

  register(input: RegisterDeviceResourcePublisherKeyInput): DeviceResourcePublisherKeyV1 {
    const publicKey = typeof input.publicKey === "string"
      ? input.publicKey
      : encodeDeviceResourcePublicKeyV1(input.publicKey);
    const candidate: DeviceResourcePublisherKeyV1 = {
      schemaVersion: "1.0",
      publisherId: input.publisherId,
      keyId: input.keyId,
      algorithm: "ed25519",
      publicKey,
      state: "active",
      createdAt: input.createdAt ?? this.now(),
      updatedAt: this.now(),
    };
    this.assertRecord(candidate);
    try {
      decodeDeviceResourcePublicKeyV1(candidate.publicKey);
    } catch (error) {
      throw new DeviceResourcePublisherKeyError("invalid_key", error instanceof Error ? error.message : String(error));
    }
    const existing = this.store.read(candidate.publisherId, candidate.keyId);
    if (existing) {
      if (existing.publicKey !== candidate.publicKey) {
        throw new DeviceResourcePublisherKeyError("already_exists", "publisher key id is already bound to another public key");
      }
      if (existing.state === "revoked") {
        throw new DeviceResourcePublisherKeyError("revoked", "a revoked publisher key cannot be reactivated");
      }
      return existing;
    }
    this.store.write(candidate);
    return candidate;
  }

  revoke(publisherId: string, keyId: string): DeviceResourcePublisherKeyV1 {
    const current = this.store.read(publisherId, keyId);
    if (!current) throw new DeviceResourcePublisherKeyError("not_found", `publisher key is not found: ${publisherId}/${keyId}`);
    if (current.state === "revoked") return current;
    const revoked: DeviceResourcePublisherKeyV1 = {
      ...current,
      state: "revoked",
      updatedAt: this.now(),
      revokedAt: this.now(),
    };
    this.store.write(revoked);
    return revoked;
  }

  list(): readonly DeviceResourcePublisherKeyV1[] {
    return this.store.list();
  }

  read(publisherId: string, keyId: string): DeviceResourcePublisherKeyV1 | undefined {
    return this.store.read(publisherId, keyId);
  }

  /** Verify that the manifest publisher and key id resolve to an active key. */
  verifyManifest(manifest: DeviceResourceManifestV1): boolean {
    return verifyDeviceResourceManifestSignatureV1(manifest, (keyId) => {
      const record = this.store.read(manifest.publisherId, keyId);
      if (!record || record.state !== "active") return undefined;
      try {
        return decodeDeviceResourcePublicKeyV1(record.publicKey);
      } catch {
        return undefined;
      }
    });
  }

  private assertRecord(value: unknown): asserts value is DeviceResourcePublisherKeyV1 {
    if (!isDeviceResourcePublisherKeyV1(value)) {
      throw new DeviceResourcePublisherKeyError("invalid_record", "publisher key record is invalid");
    }
  }
}

export function encodeDeviceResourcePublicKeyV1(publicKey: KeyObject): string {
  if (publicKey.type !== "public" || publicKey.asymmetricKeyType !== "ed25519") {
    throw new DeviceResourcePublisherKeyError("invalid_key", "publisher key must be an Ed25519 public key");
  }
  const der = publicKey.export({ type: "spki", format: "der" });
  return `spki:${Buffer.from(der).toString("base64")}`;
}

export function decodeDeviceResourcePublicKeyV1(encoded: string): KeyObject {
  if (!/^spki:[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new Error("publisher public key must use the spki: base64 format");
  }
  const key = createPublicKey({
    key: Buffer.from(encoded.slice("spki:".length), "base64"),
    format: "der",
    type: "spki",
  });
  if (key.asymmetricKeyType !== "ed25519") throw new Error("publisher key must be Ed25519");
  return key;
}
