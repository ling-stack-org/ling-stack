import { randomUUID } from "node:crypto";

import {
  isDeviceResourceArtifactTransferRecordV1,
  type DeviceResourceArtifactTransferRecordV1,
  type DeviceResourceArtifactTransferFailureCodeV1,
} from "@ling-stack/contracts";

import { deviceResourceArtifactDigestV1 } from "./device-resource-security.js";

export const DEVICE_RESOURCE_ARTIFACT_TRANSFER_MAX_BYTES_V1 = 128 * 1024 * 1024;
export const DEVICE_RESOURCE_ARTIFACT_TRANSFER_MAX_CHUNK_BYTES_V1 = 1024 * 1024;

export interface DeviceResourceArtifactTransferStore {
  read(transferId: string): DeviceResourceArtifactTransferRecordV1 | undefined;
  list(): readonly DeviceResourceArtifactTransferRecordV1[];
  readBytes(transferId: string): Uint8Array;
  write(record: DeviceResourceArtifactTransferRecordV1, bytes: Uint8Array): void;
}

export class InMemoryDeviceResourceArtifactTransferStore implements DeviceResourceArtifactTransferStore {
  readonly #records = new Map<string, DeviceResourceArtifactTransferRecordV1>();
  readonly #bytes = new Map<string, Uint8Array>();

  read(transferId: string): DeviceResourceArtifactTransferRecordV1 | undefined {
    return this.#records.get(transferId);
  }

  list(): readonly DeviceResourceArtifactTransferRecordV1[] {
    return [...this.#records.values()].sort((left, right) => left.updatedAt.localeCompare(right.updatedAt));
  }

  readBytes(transferId: string): Uint8Array {
    return this.#bytes.get(transferId)?.slice() ?? new Uint8Array();
  }

  write(record: DeviceResourceArtifactTransferRecordV1, bytes: Uint8Array): void {
    this.#records.set(record.transferId, record);
    this.#bytes.set(record.transferId, bytes.slice());
  }
}

export type DeviceResourceArtifactTransferErrorCode =
  | "already_exists"
  | "not_found"
  | "invalid_transition"
  | "invalid_chunk"
  | "too_large";

export class DeviceResourceArtifactTransferError extends Error {
  constructor(readonly code: DeviceResourceArtifactTransferErrorCode, message: string) {
    super(message);
    this.name = "DeviceResourceArtifactTransferError";
  }
}

export interface DeviceResourceArtifactTransferBeginInput {
  readonly transferId?: string;
  readonly deliveryId: string;
  readonly artifactDigest: string;
  readonly totalBytes: number;
}

export class DeviceResourceArtifactTransferManager {
  readonly store: DeviceResourceArtifactTransferStore;
  readonly now: () => string;

  constructor(options: { readonly store?: DeviceResourceArtifactTransferStore; readonly now?: () => string } = {}) {
    this.store = options.store ?? new InMemoryDeviceResourceArtifactTransferStore();
    this.now = options.now ?? (() => new Date().toISOString());
  }

  begin(input: DeviceResourceArtifactTransferBeginInput): DeviceResourceArtifactTransferRecordV1 {
    if (!/^sha256:[0-9a-f]{64}$/.test(input.artifactDigest)) {
      throw new DeviceResourceArtifactTransferError("invalid_chunk", "artifact digest is invalid");
    }
    if (!Number.isSafeInteger(input.totalBytes) || input.totalBytes < 0) {
      throw new DeviceResourceArtifactTransferError("invalid_chunk", "artifact totalBytes must be a non-negative safe integer");
    }
    if (input.totalBytes > DEVICE_RESOURCE_ARTIFACT_TRANSFER_MAX_BYTES_V1) {
      throw new DeviceResourceArtifactTransferError("too_large", "artifact exceeds the transfer size limit");
    }
    const transferId = input.transferId ?? randomUUID();
    if (this.store.read(transferId)) {
      throw new DeviceResourceArtifactTransferError("already_exists", `artifact transfer already exists: ${transferId}`);
    }
    const now = this.now();
    const record: DeviceResourceArtifactTransferRecordV1 = {
      schemaVersion: "1.0",
      transferId,
      deliveryId: input.deliveryId,
      artifactDigest: input.artifactDigest,
      totalBytes: input.totalBytes,
      receivedBytes: 0,
      state: "receiving",
      createdAt: now,
      updatedAt: now,
    };
    this.write(record, new Uint8Array());
    return record;
  }

  append(transferId: string, offset: number, chunk: Uint8Array): DeviceResourceArtifactTransferRecordV1 {
    const current = this.require(transferId);
    if (current.state !== "receiving") {
      throw new DeviceResourceArtifactTransferError("invalid_transition", `artifact transfer cannot receive data from ${current.state}`);
    }
    if (!Number.isSafeInteger(offset) || offset !== current.receivedBytes) {
      throw new DeviceResourceArtifactTransferError("invalid_chunk", "artifact chunk offset does not match the next expected offset");
    }
    if (chunk.byteLength > DEVICE_RESOURCE_ARTIFACT_TRANSFER_MAX_CHUNK_BYTES_V1) {
      throw new DeviceResourceArtifactTransferError("too_large", "artifact chunk exceeds the transfer chunk limit");
    }
    if (current.receivedBytes + chunk.byteLength > current.totalBytes) {
      throw new DeviceResourceArtifactTransferError("invalid_chunk", "artifact chunk exceeds the declared total size");
    }
    const bytes = concat(this.store.readBytes(transferId), chunk);
    const next: DeviceResourceArtifactTransferRecordV1 = {
      ...current,
      receivedBytes: bytes.byteLength,
      updatedAt: this.now(),
    };
    this.write(next, bytes);
    return next;
  }

  complete(transferId: string): DeviceResourceArtifactTransferRecordV1 {
    const current = this.require(transferId);
    if (current.state !== "receiving") {
      throw new DeviceResourceArtifactTransferError("invalid_transition", `artifact transfer cannot complete from ${current.state}`);
    }
    const bytes = this.store.readBytes(transferId);
    if (bytes.byteLength !== current.totalBytes) {
      return this.fail(current, "size_mismatch", "received bytes do not match the declared artifact size");
    }
    if (deviceResourceArtifactDigestV1(bytes) !== current.artifactDigest) {
      return this.fail(current, "digest_mismatch", "received artifact digest does not match the manifest digest");
    }
    const complete: DeviceResourceArtifactTransferRecordV1 = {
      ...current,
      state: "complete",
      updatedAt: this.now(),
      failure: undefined,
    };
    this.write(complete, bytes);
    return complete;
  }

  abort(transferId: string, message = "artifact transfer was aborted"): DeviceResourceArtifactTransferRecordV1 {
    const current = this.require(transferId);
    if (current.state !== "receiving") return current;
    return this.fail(current, "aborted", message);
  }

  read(transferId: string): DeviceResourceArtifactTransferRecordV1 | undefined {
    return this.store.read(transferId);
  }

  list(): readonly DeviceResourceArtifactTransferRecordV1[] {
    return this.store.list();
  }

  readCompleteBytes(transferId: string): Uint8Array {
    const record = this.require(transferId);
    if (record.state !== "complete") {
      throw new DeviceResourceArtifactTransferError("invalid_transition", "artifact is not complete");
    }
    return this.store.readBytes(transferId);
  }

  private fail(record: DeviceResourceArtifactTransferRecordV1, code: DeviceResourceArtifactTransferFailureCodeV1, message: string): DeviceResourceArtifactTransferRecordV1 {
    const at = this.now();
    const failed: DeviceResourceArtifactTransferRecordV1 = {
      ...record,
      state: "failed",
      updatedAt: at,
      failure: { code, message, at },
    };
    this.write(failed, this.store.readBytes(record.transferId));
    return failed;
  }

  private write(record: DeviceResourceArtifactTransferRecordV1, bytes: Uint8Array): void {
    if (!isDeviceResourceArtifactTransferRecordV1(record)) {
      throw new DeviceResourceArtifactTransferError("invalid_chunk", "artifact transfer record is invalid");
    }
    this.store.write(record, bytes);
  }

  private require(transferId: string): DeviceResourceArtifactTransferRecordV1 {
    const record = this.store.read(transferId);
    if (!record) throw new DeviceResourceArtifactTransferError("not_found", `artifact transfer is not found: ${transferId}`);
    return record;
  }
}

function concat(left: Uint8Array, right: Uint8Array): Uint8Array {
  const result = new Uint8Array(left.byteLength + right.byteLength);
  result.set(left, 0);
  result.set(right, left.byteLength);
  return result;
}
