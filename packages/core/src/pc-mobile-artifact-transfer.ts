import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isPcMobileArtifactOfferV1,
  isPcMobileArtifactTransferV1,
  type PcMobileArtifactOfferV1,
  type PcMobileArtifactTransferV1,
  type PcMobileTaskBindingV1,
} from "@ling-stack/contracts";

export interface PcMobileArtifactTransferStoreV1 {
  read(transferId: string): PcMobileArtifactTransferV1 | undefined;
  readBytes(transferId: string): Uint8Array;
  write(record: PcMobileArtifactTransferV1, bytes: Uint8Array): void;
}

export class InMemoryPcMobileArtifactTransferStore implements PcMobileArtifactTransferStoreV1 {
  readonly #records = new Map<string, PcMobileArtifactTransferV1>();
  readonly #bytes = new Map<string, Uint8Array>();

  read(transferId: string): PcMobileArtifactTransferV1 | undefined { return this.#records.get(transferId); }
  readBytes(transferId: string): Uint8Array { return this.#bytes.get(transferId)?.slice() ?? new Uint8Array(); }
  write(record: PcMobileArtifactTransferV1, bytes: Uint8Array): void {
    this.#records.set(record.transferId, record);
    this.#bytes.set(record.transferId, bytes.slice());
  }
}

export interface SqlitePcMobileArtifactTransferStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

type ArtifactTransferRow = Record<string, SQLOutputValue>;

/**
 * Persists transfer metadata and staged bytes together so a process restart
 * cannot silently discard an accepted artifact prefix.
 */
export class SqlitePcMobileArtifactTransferStore implements PcMobileArtifactTransferStoreV1 {
  readonly database: DatabaseSync;

  constructor(options: SqlitePcMobileArtifactTransferStoreOptions = {}) {
    if (options.database) {
      this.database = options.database;
    } else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS pc_mobile_artifact_transfers (
        transfer_id TEXT PRIMARY KEY NOT NULL,
        record_json TEXT NOT NULL CHECK(json_valid(record_json)),
        artifact_bytes BLOB NOT NULL
      );
    `);
  }

  read(transferId: string): PcMobileArtifactTransferV1 | undefined {
    const row = this.database.prepare("SELECT record_json FROM pc_mobile_artifact_transfers WHERE transfer_id=?")
      .get(transferId) as ArtifactTransferRow | undefined;
    if (!row) return undefined;
    const record: unknown = JSON.parse(String(row.record_json));
    if (!isPcMobileArtifactTransferV1(record)) throw new Error("Stored PC-Mobile artifact transfer is invalid");
    return record;
  }

  readBytes(transferId: string): Uint8Array {
    const row = this.database.prepare("SELECT artifact_bytes FROM pc_mobile_artifact_transfers WHERE transfer_id=?")
      .get(transferId) as ArtifactTransferRow | undefined;
    if (!row) return new Uint8Array();
    if (!(row.artifact_bytes instanceof Uint8Array)) throw new Error("Stored PC-Mobile artifact bytes are invalid");
    return Uint8Array.from(row.artifact_bytes);
  }

  write(record: PcMobileArtifactTransferV1, bytes: Uint8Array): void {
    if (!isPcMobileArtifactTransferV1(record) || bytes.byteLength !== record.receivedBytes || bytes.byteLength > record.totalBytes) {
      throw new Error("PC-Mobile artifact transfer bytes do not match the record");
    }
    this.database.prepare(`
      INSERT INTO pc_mobile_artifact_transfers(transfer_id,record_json,artifact_bytes)
      VALUES(?,?,?)
      ON CONFLICT(transfer_id) DO UPDATE SET record_json=excluded.record_json, artifact_bytes=excluded.artifact_bytes
    `).run(record.transferId, JSON.stringify(record), Buffer.from(bytes));
  }

  close(): void { this.database.close(); }
}

export type PcMobileArtifactTransferErrorCode =
  | "invalid_offer"
  | "not_found"
  | "invalid_transition"
  | "binding_mismatch"
  | "offset_mismatch"
  | "size_mismatch"
  | "digest_mismatch"
  | "target_verification_mismatch";

export class PcMobileArtifactTransferError extends Error {
  constructor(readonly code: PcMobileArtifactTransferErrorCode, message: string) {
    super(message);
    this.name = "PcMobileArtifactTransferError";
  }
}

export interface PcMobileArtifactTargetVerificationV1 {
  readonly verified: true;
  readonly artifactId: string;
  readonly targetDeviceId: string;
  readonly targetConnectionRevision: string;
  readonly contentSha256: string;
  readonly verificationRef?: string;
}

export interface PcMobileArtifactTargetChannelV1 {
  verify(input: {
    readonly transfer: PcMobileArtifactTransferV1;
    readonly artifactBytes: Uint8Array;
  }): PcMobileArtifactTargetVerificationV1 | Promise<PcMobileArtifactTargetVerificationV1>;
}

export class PcMobileArtifactTransferManager {
  readonly store: PcMobileArtifactTransferStoreV1;
  readonly now: () => string;

  constructor(options: { readonly store?: PcMobileArtifactTransferStoreV1; readonly now?: () => string } = {}) {
    this.store = options.store ?? new InMemoryPcMobileArtifactTransferStore();
    this.now = options.now ?? (() => new Date().toISOString());
  }

  stage(offer: PcMobileArtifactOfferV1, task: PcMobileTaskBindingV1): PcMobileArtifactTransferV1 {
    if (!isPcMobileArtifactOfferV1(offer) || offer.sizeBytes === undefined || Date.parse(offer.expiresAt) <= Date.parse(this.now())) {
      throw new PcMobileArtifactTransferError("invalid_offer", "artifact offer is not a current bounded transfer offer");
    }
    const expectedWorkspace = task.projectAction?.workspaceId ?? task.workspaceBindingId ?? task.mobileOwnerId;
    if (offer.sourceWorkspaceId !== expectedWorkspace) {
      throw new PcMobileArtifactTransferError("binding_mismatch", "artifact offer workspace does not match the task");
    }
    const existing = this.store.read(offer.transferId);
    if (existing) {
      if (existing.artifactId !== offer.artifact.artifactId || existing.contentSha256 !== offer.artifact.contentSha256 || existing.totalBytes !== offer.sizeBytes
        || existing.targetDeviceId !== task.targetDeviceId || existing.targetConnectionRevision !== task.targetConnectionRevision) {
        throw new PcMobileArtifactTransferError("binding_mismatch", "artifact transfer id is bound to another task or artifact");
      }
      return existing;
    }
    const record: PcMobileArtifactTransferV1 = {
      transferId: offer.transferId,
      artifactId: offer.artifact.artifactId,
      contentSha256: offer.artifact.contentSha256,
      sourceWorkspaceId: offer.sourceWorkspaceId,
      targetDeviceId: task.targetDeviceId,
      targetConnectionRevision: task.targetConnectionRevision,
      totalBytes: offer.sizeBytes,
      receivedBytes: 0,
      state: "offered",
      updatedAt: this.now(),
    };
    this.write(record, new Uint8Array());
    return record;
  }

  accept(transferId: string): PcMobileArtifactTransferV1 {
    const current = this.require(transferId);
    if (current.state !== "offered") throw new PcMobileArtifactTransferError("invalid_transition", `artifact transfer cannot be accepted from ${current.state}`);
    return this.write({ ...current, state: "accepted", updatedAt: this.now() }, this.store.readBytes(transferId));
  }

  append(transferId: string, offset: number, bytesBase64: string): PcMobileArtifactTransferV1 {
    const current = this.require(transferId);
    if (current.state !== "accepted" && current.state !== "receiving") {
      throw new PcMobileArtifactTransferError("invalid_transition", `artifact transfer cannot receive data from ${current.state}`);
    }
    const chunk = decodeBase64(bytesBase64);
    if (offset !== current.receivedBytes) throw new PcMobileArtifactTransferError("offset_mismatch", "artifact chunk offset does not match the transfer cursor");
    if (current.receivedBytes + chunk.byteLength > current.totalBytes) throw new PcMobileArtifactTransferError("size_mismatch", "artifact chunk exceeds the declared size");
    const bytes = concat(this.store.readBytes(transferId), chunk);
    return this.write({ ...current, state: "receiving", receivedBytes: bytes.byteLength, updatedAt: this.now() }, bytes);
  }

  async complete(transferId: string, channel: PcMobileArtifactTargetChannelV1): Promise<PcMobileArtifactTransferV1> {
    const current = this.require(transferId);
    if (current.state !== "accepted" && current.state !== "receiving") {
      throw new PcMobileArtifactTransferError("invalid_transition", `artifact transfer cannot complete from ${current.state}`);
    }
    const bytes = this.store.readBytes(transferId);
    if (bytes.byteLength !== current.totalBytes || current.receivedBytes !== current.totalBytes) {
      throw new PcMobileArtifactTransferError("size_mismatch", "received artifact bytes do not match the declared size");
    }
    const contentSha256 = sha256Hex(bytes);
    if (contentSha256 !== current.contentSha256) {
      throw new PcMobileArtifactTransferError("digest_mismatch", "received artifact digest does not match the offered artifact pin");
    }
    const verification = await channel.verify({ transfer: current, artifactBytes: bytes });
    if (!verification.verified || verification.artifactId !== current.artifactId
      || verification.targetDeviceId !== current.targetDeviceId || verification.targetConnectionRevision !== current.targetConnectionRevision
      || verification.contentSha256 !== current.contentSha256) {
      throw new PcMobileArtifactTransferError("target_verification_mismatch", "artifact target verification does not match the transfer binding or digest");
    }
    return this.write({
      ...current,
      state: "verified",
      updatedAt: this.now(),
      ...(verification.verificationRef ? { verificationRef: verification.verificationRef } : {}),
    }, bytes);
  }

  read(transferId: string): PcMobileArtifactTransferV1 | undefined { return this.store.read(transferId); }
  readBytes(transferId: string): Uint8Array { return this.store.readBytes(transferId); }

  private require(transferId: string): PcMobileArtifactTransferV1 {
    const current = this.store.read(transferId);
    if (!current || !isPcMobileArtifactTransferV1(current)) throw new PcMobileArtifactTransferError("not_found", `artifact transfer is not found: ${transferId}`);
    return current;
  }

  private write(record: PcMobileArtifactTransferV1, bytes: Uint8Array): PcMobileArtifactTransferV1 {
    if (!isPcMobileArtifactTransferV1(record)) throw new PcMobileArtifactTransferError("invalid_offer", "artifact transfer record is invalid");
    this.store.write(record, bytes);
    return record;
  }
}

function decodeBase64(value: string): Uint8Array {
  if (value.length === 0 || value.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value)) {
    throw new PcMobileArtifactTransferError("size_mismatch", "artifact chunk base64 is invalid");
  }
  const bytes = Uint8Array.from(Buffer.from(value, "base64"));
  if (bytes.byteLength > 64 * 1024 || bytes.byteLength === 0) throw new PcMobileArtifactTransferError("size_mismatch", "artifact chunk exceeds the transfer limit");
  return bytes;
}

function concat(left: Uint8Array, right: Uint8Array): Uint8Array {
  const result = new Uint8Array(left.byteLength + right.byteLength);
  result.set(left, 0);
  result.set(right, left.byteLength);
  return result;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}
