import {
  isPcMobileArtifactAcceptV1,
  isPcMobileArtifactChunkV1,
  isPcMobileArtifactCompleteV1,
  isPcMobileArtifactOfferV1,
  isPcMobileArtifactTransferV1,
  isPcMobileTaskBindingV1,
  samePcMobileTaskBindingV1,
  type PcMobileArtifactAcceptV1,
  type PcMobileArtifactChunkV1,
  type PcMobileArtifactCompleteV1,
  type PcMobileArtifactOfferV1,
  type PcMobileArtifactTransferV1,
  type PcMobileTaskBindingV1,
} from "@ling-stack/contracts";
import { canonicalizeJson, sha256 } from "@ling-stack/remote-protocol";
import AsyncStorage from "@react-native-async-storage/async-storage";

const MOBILE_ARTIFACT_STAGING_PREFIX = "ling.mobile.artifact-staging.v1.";
const MAX_CHUNK_BYTES = 64 * 1024;
const transferLocks = new WeakMap<object, Map<string, Promise<void>>>();

export interface MobileArtifactStagingBindingV1 {
  readonly collaborationId: string;
  readonly task: PcMobileTaskBindingV1;
}

export interface MobileArtifactTargetVerifierV1 {
  verify(input: {
    readonly transfer: PcMobileArtifactTransferV1;
    readonly artifactBytes: Uint8Array;
  }): MobileArtifactTargetVerificationV1 | Promise<MobileArtifactTargetVerificationV1>;
}

export interface MobileArtifactTargetVerificationV1 {
  readonly verified: true;
  readonly artifactId: string;
  readonly targetDeviceId: string;
  readonly targetConnectionRevision: string;
  readonly contentSha256: string;
  readonly verificationRef?: string;
}

export type MobileArtifactStagingErrorCodeV1 =
  | "invalid_offer"
  | "invalid_payload"
  | "not_found"
  | "binding_mismatch"
  | "invalid_transition"
  | "offset_mismatch"
  | "size_mismatch"
  | "digest_mismatch"
  | "target_verification_mismatch";

export class MobileArtifactStagingError extends Error {
  readonly code: MobileArtifactStagingErrorCodeV1;

  constructor(code: MobileArtifactStagingErrorCodeV1, message: string) {
    super(message);
    this.code = code;
    this.name = "MobileArtifactStagingError";
  }
}

export interface MobileArtifactStagedRowV1 {
  readonly schemaVersion: "1.0";
  readonly collaborationId: string;
  readonly taskId: string;
  /** Older rows without a reviewed task and offer remain readable but cannot resume. */
  readonly task?: PcMobileTaskBindingV1;
  readonly offer?: PcMobileArtifactOfferV1;
  readonly transfer: PcMobileArtifactTransferV1;
  readonly bytesBase64: string;
}

export interface MobileArtifactStagingStorageV1 {
  read(transferId: string): Promise<MobileArtifactStagedRowV1 | undefined>;
  write(row: MobileArtifactStagedRowV1): Promise<void>;
  remove?(transferId: string): Promise<void>;
}

export interface MobileArtifactStorageBackendV1 {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem?(key: string): Promise<void>;
}

/** AsyncStorage-backed durable metadata and byte staging for the Mobile receiver. */
export class AsyncStorageMobileArtifactStagingStorage implements MobileArtifactStagingStorageV1 {
  readonly #storage: MobileArtifactStorageBackendV1;

  constructor(storage: MobileArtifactStorageBackendV1 = AsyncStorage) {
    this.#storage = storage;
  }

  async read(transferId: string): Promise<MobileArtifactStagedRowV1 | undefined> {
    const raw = await this.#storage.getItem(artifactStagingKey(transferId));
    if (raw === null) return undefined;
    const value: unknown = JSON.parse(raw);
    if (!isStagedRow(value) || value.transfer.transferId !== transferId) throw new MobileArtifactStagingError("invalid_payload", "stored Mobile artifact staging row is invalid");
    return value;
  }

  async write(row: MobileArtifactStagedRowV1): Promise<void> {
    if (!isStagedRow(row)) throw new MobileArtifactStagingError("invalid_payload", "Mobile artifact staging row is invalid");
    await this.#storage.setItem(artifactStagingKey(row.transfer.transferId), JSON.stringify(row));
  }

  async remove(transferId: string): Promise<void> {
    await this.#storage.removeItem?.(artifactStagingKey(transferId));
  }
}

export class InMemoryMobileArtifactStagingStorage implements MobileArtifactStagingStorageV1 {
  readonly #rows = new Map<string, MobileArtifactStagedRowV1>();

  async read(transferId: string): Promise<MobileArtifactStagedRowV1 | undefined> {
    const row = this.#rows.get(transferId);
    return row === undefined ? undefined : cloneRow(row);
  }

  async write(row: MobileArtifactStagedRowV1): Promise<void> {
    this.#rows.set(row.transfer.transferId, cloneRow(row));
  }

  async remove(transferId: string): Promise<void> {
    this.#rows.delete(transferId);
  }
}

/**
 * Mobile-side receiver for the independent PC artifact byte path. Every row
 * carries the collaboration and task binding, so a retry cannot move a
 * transfer to another workspace or connection revision.
 */
export class MobileArtifactStagingManagerV1 {
  readonly #storage: MobileArtifactStagingStorageV1;
  readonly #now: () => string;

  constructor(options: { readonly storage?: MobileArtifactStagingStorageV1; readonly now?: () => string } = {}) {
    this.#storage = options.storage ?? new AsyncStorageMobileArtifactStagingStorage();
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  stage(input: PcMobileArtifactOfferV1, selection: MobileArtifactStagingBindingV1): Promise<PcMobileArtifactTransferV1> {
    return withTransferLock(this.#storage, input.transferId, () => this.#stage(input, selection));
  }

  async #stage(input: PcMobileArtifactOfferV1, selection: MobileArtifactStagingBindingV1): Promise<PcMobileArtifactTransferV1> {
    if (!isPcMobileArtifactOfferV1(input) || input.sizeBytes === undefined || Date.parse(input.expiresAt) <= Date.parse(this.#now())) {
      throw new MobileArtifactStagingError("invalid_offer", "artifact offer is not a current bounded transfer offer");
    }
    if (!selection.collaborationId || !isPcMobileTaskBindingV1(selection.task)
      || input.sourceWorkspaceId !== (selection.task.workspaceBindingId ?? selection.task.mobileOwnerId)) {
      throw new MobileArtifactStagingError("binding_mismatch", "artifact offer workspace does not match the Mobile task");
    }
    // Detach the reviewed identities before yielding to storage.
    const binding: MobileArtifactStagingBindingV1 = JSON.parse(JSON.stringify({ collaborationId: selection.collaborationId, task: selection.task }));
    const offer: PcMobileArtifactOfferV1 & { sizeBytes: number } = JSON.parse(JSON.stringify(input));
    const existing = await this.#storage.read(offer.transferId);
    if (existing !== undefined) {
      assertStagedBinding(existing, binding);
      if (canonicalizeJson(existing.offer) !== canonicalizeJson(offer)) {
        throw new MobileArtifactStagingError("binding_mismatch", "artifact transfer id is bound to another offer");
      }
      return existing.transfer;
    }
    const transfer: PcMobileArtifactTransferV1 = {
      transferId: offer.transferId,
      artifactId: offer.artifact.artifactId,
      contentSha256: offer.artifact.contentSha256,
      sourceWorkspaceId: offer.sourceWorkspaceId,
      targetDeviceId: binding.task.targetDeviceId,
      targetConnectionRevision: binding.task.targetConnectionRevision,
      totalBytes: offer.sizeBytes,
      receivedBytes: 0,
      state: "offered",
      updatedAt: this.#now(),
    };
    await this.#storage.write({ schemaVersion: "1.0", ...binding, taskId: binding.task.taskId, offer, transfer, bytesBase64: "" });
    return transfer;
  }

  accept(payload: PcMobileArtifactAcceptV1, binding: MobileArtifactStagingBindingV1): Promise<PcMobileArtifactTransferV1> {
    return withTransferLock(this.#storage, payload.transferId, () => this.#accept(payload, binding));
  }

  async #accept(payload: PcMobileArtifactAcceptV1, binding: MobileArtifactStagingBindingV1): Promise<PcMobileArtifactTransferV1> {
    if (!isPcMobileArtifactAcceptV1(payload)) throw new MobileArtifactStagingError("invalid_payload", "artifact accept payload is invalid");
    const row = await this.#require(payload.transferId);
    assertPayloadBinding(row, payload, binding);
    if (row.transfer.state !== "offered") {
      throw new MobileArtifactStagingError("invalid_transition", `artifact transfer cannot be accepted from ${row.transfer.state}`);
    }
    const transfer = { ...row.transfer, state: "accepted" as const, updatedAt: this.#now() };
    await this.#writeRow(row, transfer, decodeBase64(row.bytesBase64));
    return transfer;
  }

  append(payload: PcMobileArtifactChunkV1, binding: MobileArtifactStagingBindingV1): Promise<PcMobileArtifactTransferV1> {
    return withTransferLock(this.#storage, payload.transferId, () => this.#append(payload, binding));
  }

  async #append(payload: PcMobileArtifactChunkV1, binding: MobileArtifactStagingBindingV1): Promise<PcMobileArtifactTransferV1> {
    if (!isPcMobileArtifactChunkV1(payload)) throw new MobileArtifactStagingError("invalid_payload", "artifact chunk payload is invalid");
    const row = await this.#require(payload.transferId);
    assertPayloadBinding(row, payload, binding);
    if (row.transfer.state !== "accepted" && row.transfer.state !== "receiving") {
      throw new MobileArtifactStagingError("invalid_transition", `artifact transfer cannot receive data from ${row.transfer.state}`);
    }
    const chunk = decodeBase64(payload.bytesBase64);
    if (chunk.byteLength > MAX_CHUNK_BYTES) throw new MobileArtifactStagingError("size_mismatch", "artifact chunk exceeds the 64 KiB limit");
    if (payload.offset !== row.transfer.receivedBytes) {
      // A signed transport replay can deliver the exact same chunk after the
      // receiver committed it. Treat that byte-identical replay as a no-op,
      // while rejecting a conflicting prefix or an offset jump.
      const existing = decodeBase64(row.bytesBase64);
      if (payload.offset >= 0 && payload.offset + chunk.byteLength <= existing.byteLength
        && equalBytes(existing.subarray(payload.offset, payload.offset + chunk.byteLength), chunk)) return row.transfer;
      throw new MobileArtifactStagingError("offset_mismatch", "artifact chunk offset does not match the transfer cursor");
    }
    if (row.transfer.receivedBytes + chunk.byteLength > row.transfer.totalBytes) throw new MobileArtifactStagingError("size_mismatch", "artifact chunk exceeds the declared size");
    const bytes = concat(decodeBase64(row.bytesBase64), chunk);
    const transfer = { ...row.transfer, state: "receiving" as const, receivedBytes: bytes.byteLength, updatedAt: this.#now() };
    await this.#writeRow(row, transfer, bytes);
    return transfer;
  }

  complete(payload: PcMobileArtifactCompleteV1, binding: MobileArtifactStagingBindingV1, verifier: MobileArtifactTargetVerifierV1): Promise<{ readonly transfer: PcMobileArtifactTransferV1; readonly complete: PcMobileArtifactCompleteV1; readonly bytes: Uint8Array }> {
    return withTransferLock(this.#storage, payload.transferId, () => this.#complete(payload, binding, verifier));
  }

  async #complete(payload: PcMobileArtifactCompleteV1, binding: MobileArtifactStagingBindingV1, verifier: MobileArtifactTargetVerifierV1): Promise<{ readonly transfer: PcMobileArtifactTransferV1; readonly complete: PcMobileArtifactCompleteV1; readonly bytes: Uint8Array }> {
    if (!isPcMobileArtifactCompleteV1(payload)) throw new MobileArtifactStagingError("invalid_payload", "artifact completion payload is invalid");
    const row = await this.#require(payload.transferId);
    assertPayloadBinding(row, payload, binding);
    if (row.transfer.state !== "accepted" && row.transfer.state !== "receiving") {
      throw new MobileArtifactStagingError("invalid_transition", `artifact transfer cannot complete from ${row.transfer.state}`);
    }
    const bytes = decodeBase64(row.bytesBase64);
    if (bytes.byteLength !== row.transfer.totalBytes || row.transfer.receivedBytes !== row.transfer.totalBytes || payload.sizeBytes !== row.transfer.totalBytes) {
      throw new MobileArtifactStagingError("size_mismatch", "received artifact bytes do not match the declared size");
    }
    const contentSha256 = digestHex(bytes);
    if (contentSha256 !== row.transfer.contentSha256 || payload.contentSha256 !== contentSha256) {
      throw new MobileArtifactStagingError("digest_mismatch", "received artifact digest does not match the offered artifact pin");
    }
    const verification = await verifier.verify({ transfer: row.transfer, artifactBytes: bytes });
    assertPayloadBinding(row, payload, binding);
    if (!verification.verified || verification.artifactId !== row.transfer.artifactId
      || verification.targetDeviceId !== row.transfer.targetDeviceId || verification.targetConnectionRevision !== row.transfer.targetConnectionRevision
      || verification.contentSha256 !== row.transfer.contentSha256) {
      throw new MobileArtifactStagingError("target_verification_mismatch", "artifact target verification does not match the transfer binding or digest");
    }
    const transfer = {
      ...row.transfer,
      state: "verified" as const,
      updatedAt: this.#now(),
      ...(verification.verificationRef === undefined ? {} : { verificationRef: verification.verificationRef }),
    };
    await this.#writeRow(row, transfer, bytes);
    const complete: PcMobileArtifactCompleteV1 = {
      transferId: transfer.transferId,
      artifactId: transfer.artifactId,
      sourceWorkspaceId: transfer.sourceWorkspaceId,
      targetDeviceId: transfer.targetDeviceId,
      targetConnectionRevision: transfer.targetConnectionRevision,
      sizeBytes: transfer.totalBytes,
      contentSha256: transfer.contentSha256,
      verification: "verified",
      verifiedAt: transfer.updatedAt,
      ...(verification.verificationRef === undefined ? {} : { verificationRef: verification.verificationRef }),
    };
    return { transfer, complete, bytes };
  }

  async read(transferId: string): Promise<PcMobileArtifactTransferV1 | undefined> {
    return (await this.#storage.read(transferId))?.transfer;
  }

  async readBytes(transferId: string): Promise<Uint8Array> {
    const row = await this.#storage.read(transferId);
    return row === undefined ? new Uint8Array() : decodeBase64(row.bytesBase64);
  }

  async #require(transferId: string): Promise<MobileArtifactStagedRowV1> {
    const row = await this.#storage.read(transferId);
    if (row === undefined || row.transfer?.transferId !== transferId) throw new MobileArtifactStagingError("not_found", `artifact transfer is not found: ${transferId}`);
    return row;
  }

  async #writeRow(row: MobileArtifactStagedRowV1, transfer: PcMobileArtifactTransferV1, bytes: Uint8Array): Promise<void> {
    await this.#storage.write({ ...row, transfer, bytesBase64: encodeBase64(bytes) });
  }
}

function assertStagedBinding(row: MobileArtifactStagedRowV1, binding: MobileArtifactStagingBindingV1): void {
  if (!isStagedRow(row) || !row.task || !row.offer || row.collaborationId !== binding.collaborationId
    || !isPcMobileTaskBindingV1(binding.task) || !samePcMobileTaskBindingV1(row.task, binding.task)) {
    throw new MobileArtifactStagingError("binding_mismatch", "artifact transfer id is bound to another collaboration or task");
  }
}

function assertPayloadBinding(row: MobileArtifactStagedRowV1, payload: PcMobileArtifactAcceptV1 | PcMobileArtifactChunkV1 | PcMobileArtifactCompleteV1, binding: MobileArtifactStagingBindingV1): void {
  assertStagedBinding(row, binding);
  if (payload.transferId !== row.transfer.transferId || payload.artifactId !== row.transfer.artifactId
    || payload.sourceWorkspaceId !== row.transfer.sourceWorkspaceId || payload.targetDeviceId !== row.transfer.targetDeviceId
    || payload.targetConnectionRevision !== row.transfer.targetConnectionRevision) {
    throw new MobileArtifactStagingError("binding_mismatch", "artifact payload does not match the collaboration target");
  }
}

function isStagedRow(value: unknown): value is MobileArtifactStagedRowV1 {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  const { task, offer, transfer } = row;
  if (row.schemaVersion !== "1.0" || typeof row.collaborationId !== "string" || typeof row.taskId !== "string"
    || typeof row.bytesBase64 !== "string" || !isPcMobileArtifactTransferV1(transfer)) return false;
  if (task === undefined && offer === undefined) return true;
  return isPcMobileTaskBindingV1(task) && isPcMobileArtifactOfferV1(offer)
    && row.taskId === task.taskId && transfer.targetDeviceId === task.targetDeviceId
    && transfer.targetConnectionRevision === task.targetConnectionRevision
    && transfer.sourceWorkspaceId === (task.workspaceBindingId ?? task.mobileOwnerId)
    && transfer.sourceWorkspaceId === offer.sourceWorkspaceId && transfer.transferId === offer.transferId
    && transfer.artifactId === offer.artifact.artifactId && transfer.contentSha256 === offer.artifact.contentSha256
    && transfer.totalBytes === offer.sizeBytes;
}

function artifactStagingKey(transferId: string): string { return `${MOBILE_ARTIFACT_STAGING_PREFIX}${encodeURIComponent(transferId)}`; }

function decodeBase64(value: string): Uint8Array {
  if (value.length === 0) return new Uint8Array();
  if (value.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value)) {
    throw new MobileArtifactStagingError("invalid_payload", "artifact bytes are not canonical base64");
  }
  const output = new Uint8Array((value.length / 4) * 3 - (value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0));
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let cursor = 0;
  for (let index = 0; index < value.length; index += 4) {
    const a = alphabet.indexOf(value[index]);
    const b = alphabet.indexOf(value[index + 1]);
    const c = value[index + 2] === "=" ? 0 : alphabet.indexOf(value[index + 2]);
    const d = value[index + 3] === "=" ? 0 : alphabet.indexOf(value[index + 3]);
    output[cursor++] = (a << 2) | (b >> 4);
    if (cursor < output.length) output[cursor++] = ((b & 15) << 4) | (c >> 2);
    if (cursor < output.length) output[cursor++] = ((c & 3) << 6) | d;
  }
  return output;
}

function encodeBase64(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index];
    const b = index + 1 < bytes.length ? bytes[index + 1] : 0;
    const c = index + 2 < bytes.length ? bytes[index + 2] : 0;
    output += alphabet[a >> 2];
    output += alphabet[((a & 3) << 4) | (b >> 4)];
    output += index + 1 < bytes.length ? alphabet[((b & 15) << 2) | (c >> 6)] : "=";
    output += index + 2 < bytes.length ? alphabet[c & 63] : "=";
  }
  return output;
}

function concat(left: Uint8Array, right: Uint8Array): Uint8Array {
  const result = new Uint8Array(left.byteLength + right.byteLength);
  result.set(left);
  result.set(right, left.byteLength);
  return result;
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) if (left[index] !== right[index]) return false;
  return true;
}

function digestHex(bytes: Uint8Array): string {
  return Array.from(sha256(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

function cloneRow(row: MobileArtifactStagedRowV1): MobileArtifactStagedRowV1 {
  return JSON.parse(JSON.stringify(row)) as MobileArtifactStagedRowV1;
}

async function withTransferLock<T>(
  storage: MobileArtifactStagingStorageV1,
  transferId: string,
  operation: () => Promise<T>,
): Promise<T> {
  let locks = transferLocks.get(storage);
  if (!locks) {
    locks = new Map();
    transferLocks.set(storage, locks);
  }
  const prior = locks.get(transferId) ?? Promise.resolve();
  let result!: Promise<T>;
  result = prior.then(operation);
  const tail = result.then(() => undefined, () => undefined);
  locks.set(transferId, tail);
  try {
    return await result;
  } finally {
    if (locks.get(transferId) === tail) locks.delete(transferId);
  }
}
