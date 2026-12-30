import type { DeviceResourceDeliveryRecordV1 } from "@ling-stack/contracts";
import { sha256 } from "@ling-stack/remote-protocol";

import type { MobileArtifactStorageBackendV1 } from "./mobile-artifact-staging.ts";

const PREFIX = "ling.mobile.resource-channel.v1.";

export interface MobileResourceChannelConfigV1 {
  readonly runtimeId: string;
  readonly runtimeKind: "mobile";
  readonly platform: "mobile" | "ios" | "android";
  readonly targetId?: string;
  /** Pairing workspace scope used to isolate persisted resources. */
  readonly workspaceBindingId?: string;
}

export interface MobileResourceChannelVerificationV1 {
  readonly verified: true;
  readonly runtimeId: string;
  readonly runtimeKind: "mobile";
  readonly resourceId: string;
  readonly revision: string;
  readonly artifactDigest: string;
}

export interface MobileResourceChannelActivationInputV1 {
  readonly delivery: DeviceResourceDeliveryRecordV1;
  readonly artifactBytes: Uint8Array;
}

export interface MobileResourceChannelExecutorV1 {
  activate(input: MobileResourceChannelActivationInputV1): Promise<void>;
  verify(input: MobileResourceChannelActivationInputV1): Promise<MobileResourceChannelVerificationV1>;
  rollback(input: MobileResourceChannelActivationInputV1): Promise<void>;
  abortActivation(input: MobileResourceChannelActivationInputV1): Promise<void>;
}

interface PointerV1 {
  readonly schemaVersion: "1.0";
  readonly deliveryId: string;
  readonly runtimeId: string;
  readonly runtimeKind: "mobile";
  readonly platform: MobileResourceChannelConfigV1["platform"];
  readonly targetId?: string;
  readonly workspaceBindingId?: string;
  readonly resourceId: string;
  readonly revision: string;
  readonly artifactDigest: string;
  readonly previous?: PointerV1;
}

interface CandidateV1 {
  readonly deliveryId: string;
  readonly pointer: PointerV1;
  readonly bytesBase64: string;
}

export class MobileResourceChannelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MobileResourceChannelError";
  }
}

export class AsyncStorageMobileResourceChannelStorage {
  readonly #storage: MobileArtifactStorageBackendV1;

  constructor(storage: MobileArtifactStorageBackendV1) {
    this.#storage = storage;
  }

  read(key: string): Promise<string | null> { return this.#storage.getItem(key); }
  write(key: string, value: string): Promise<void> { return this.#storage.setItem(key, value); }
  remove(key: string): Promise<void> { return this.#storage.removeItem?.(key) ?? Promise.resolve(); }
}

/** AsyncStorage-backed Mobile package channel. It persists an active pointer and keeps one verified previous revision. */
export class MobileResourceChannelExecutor implements MobileResourceChannelExecutorV1 {
  readonly #binding: MobileResourceChannelConfigV1;
  readonly #storage: AsyncStorageMobileResourceChannelStorage;

  constructor(binding: MobileResourceChannelConfigV1, storage: AsyncStorageMobileResourceChannelStorage) {
    assertConfig(binding);
    this.#binding = binding;
    this.#storage = storage;
  }

  async activate(input: MobileResourceChannelActivationInputV1): Promise<void> {
    assertBinding(input.delivery, this.#binding);
    assertDigest(input);
    const current = await this.#readPointer(input.delivery.resourceId);
    if (current !== undefined && current.deliveryId === input.delivery.deliveryId
      && current.revision === input.delivery.revision
      && current.artifactDigest === input.delivery.artifactDigest
      && current.runtimeId === this.#binding.runtimeId
      && current.workspaceBindingId === this.#binding.workspaceBindingId) {
      const raw = await this.#storage.read(bytesKeyForPointer(current));
      if (raw !== null && digest(decodeBase64(raw)) === current.artifactDigest) return;
    }
    const pointer = pointerFor(input.delivery, this.#binding, current);
    const candidate: CandidateV1 = { deliveryId: input.delivery.deliveryId, pointer, bytesBase64: encodeBase64(input.artifactBytes) };
    await this.#storage.write(bytesKeyForBinding(this.#binding, pointer.resourceId, pointer.revision), candidate.bytesBase64);
    await this.#storage.write(candidateKey(this.#binding, input.delivery.resourceId), JSON.stringify(candidate));
    await this.#storage.write(activeKey(this.#binding, input.delivery.resourceId), JSON.stringify(pointer));
    const retainedRevisions = new Set([pointer.revision, ...(pointer.previous === undefined ? [] : [pointer.previous.revision])]);
    for (const oldPointer of pointerChain(current)) {
      if (!retainedRevisions.has(oldPointer.revision)) await this.#storage.remove(bytesKeyForPointer(oldPointer));
    }
  }

  async verify(input: MobileResourceChannelActivationInputV1): Promise<MobileResourceChannelVerificationV1> {
    assertBinding(input.delivery, this.#binding);
    assertDigest(input);
    const pointer = await this.#readPointer(input.delivery.resourceId);
    if (pointer === undefined || !pointerMatches(pointer, input.delivery, this.#binding)) {
      throw new MobileResourceChannelError("Mobile resource channel active pointer does not match the delivery");
    }
    const bytes = decodeBase64(await this.#readBytes(pointer));
    if (digest(bytes) !== pointer.artifactDigest) {
      throw new MobileResourceChannelError("Mobile resource channel artifact readback digest does not match the pointer");
    }
    await this.#storage.remove(candidateKey(this.#binding, input.delivery.resourceId));
    return { verified: true, runtimeId: pointer.runtimeId, runtimeKind: "mobile", resourceId: pointer.resourceId, revision: pointer.revision, artifactDigest: pointer.artifactDigest };
  }

  async rollback(input: MobileResourceChannelActivationInputV1): Promise<void> {
    assertBinding(input.delivery, this.#binding);
    const pointer = await this.#readPointer(input.delivery.resourceId);
    if (pointer === undefined || !pointerMatches(pointer, input.delivery, this.#binding) || pointer.previous === undefined) {
      throw new MobileResourceChannelError("Mobile resource channel has no matching previous package");
    }
    const bytes = decodeBase64(await this.#readBytes(pointer.previous));
    if (digest(bytes) !== pointer.previous.artifactDigest) {
      throw new MobileResourceChannelError("Mobile resource channel previous package digest does not match the pointer");
    }
    await this.#storage.write(activeKey(this.#binding, input.delivery.resourceId), JSON.stringify(pointer.previous));
    await this.#storage.remove(candidateKey(this.#binding, input.delivery.resourceId));
    if (pointer.previous.revision !== pointer.revision) {
      await this.#storage.remove(bytesKeyForPointer(pointer));
    }
  }

  async abortActivation(input: MobileResourceChannelActivationInputV1): Promise<void> {
    assertBinding(input.delivery, this.#binding);
    const rawCandidate = await this.#storage.read(candidateKey(this.#binding, input.delivery.resourceId));
    if (rawCandidate === null) return;
    const candidateValue: unknown = JSON.parse(rawCandidate);
    if (!isCandidate(candidateValue) || candidateValue.deliveryId !== input.delivery.deliveryId
      || !pointerMatches(candidateValue.pointer, input.delivery, this.#binding)) {
      return;
    }
    const pointer = await this.#readPointer(input.delivery.resourceId);
    if (pointer !== undefined && pointerMatches(pointer, input.delivery, this.#binding)) {
      if (pointer.previous === undefined) await this.#storage.remove(activeKey(this.#binding, input.delivery.resourceId));
      else await this.#storage.write(activeKey(this.#binding, input.delivery.resourceId), JSON.stringify(pointer.previous));
    }
    await this.#storage.remove(candidateKey(this.#binding, input.delivery.resourceId));
    const active = await this.#readPointer(input.delivery.resourceId);
    const retainedRevisions = new Set(active === undefined ? [] : [active.revision, ...(active.previous === undefined ? [] : [active.previous.revision])]);
    if (!retainedRevisions.has(candidateValue.pointer.revision)) {
      await this.#storage.remove(bytesKeyForPointer(candidateValue.pointer));
    }
  }

  async #readPointer(resourceId: string): Promise<PointerV1 | undefined> {
    const raw = await this.#storage.read(activeKey(this.#binding, resourceId));
    if (raw === null) return undefined;
    const value: unknown = JSON.parse(raw);
    if (!isPointer(value)) throw new MobileResourceChannelError("Mobile resource channel active pointer is invalid");
    return value;
  }

  async #readBytes(pointer: PointerV1): Promise<string> {
    const raw = await this.#storage.read(bytesKeyForPointer(pointer));
    if (raw === null) throw new MobileResourceChannelError("Mobile resource channel artifact bytes are missing");
    return raw;
  }
}

export function createMobileResourceChannelExecutor(
  binding: MobileResourceChannelConfigV1,
  storage: MobileArtifactStorageBackendV1,
): MobileResourceChannelExecutorV1 {
  return new MobileResourceChannelExecutor(binding, new AsyncStorageMobileResourceChannelStorage(storage));
}

function assertConfig(value: MobileResourceChannelConfigV1): void {
  if (!value.runtimeId || value.runtimeKind !== "mobile" || !["mobile", "ios", "android"].includes(value.platform)
    || (value.targetId !== undefined && !value.targetId)) throw new MobileResourceChannelError("Mobile resource channel binding is invalid");
}

function assertBinding(delivery: DeviceResourceDeliveryRecordV1, binding: MobileResourceChannelConfigV1): void {
  if (delivery.binding.runtimeId !== binding.runtimeId || delivery.binding.runtimeKind !== "mobile"
    || delivery.binding.platform !== binding.platform || delivery.binding.channel !== "mobile_app"
    || delivery.binding.targetId !== binding.targetId) throw new MobileResourceChannelError("Mobile resource delivery binding does not match the channel");
}

function assertDigest(input: MobileResourceChannelActivationInputV1): void {
  if (digest(input.artifactBytes) !== input.delivery.artifactDigest) throw new MobileResourceChannelError("Mobile resource channel artifact digest does not match the delivery");
}

function pointerFor(delivery: DeviceResourceDeliveryRecordV1, binding: MobileResourceChannelConfigV1, current: PointerV1 | undefined): PointerV1 {
  const previous = current === undefined
    ? undefined
    : current.revision === delivery.revision && current.artifactDigest === delivery.artifactDigest
      ? current.previous
      : stripPrevious(current);
  return {
    schemaVersion: "1.0", deliveryId: delivery.deliveryId, runtimeId: binding.runtimeId, runtimeKind: "mobile", platform: binding.platform,
    ...(binding.targetId === undefined ? {} : { targetId: binding.targetId }),
    ...(binding.workspaceBindingId === undefined ? {} : { workspaceBindingId: binding.workspaceBindingId }),
    resourceId: delivery.resourceId, revision: delivery.revision, artifactDigest: delivery.artifactDigest,
    ...(previous === undefined ? {} : { previous }),
  };
}

function stripPrevious(pointer: PointerV1): PointerV1 {
  const { previous: _previous, ...current } = pointer;
  return current;
}

function pointerChain(pointer: PointerV1 | undefined): PointerV1[] {
  const chain: PointerV1[] = [];
  let current = pointer;
  while (current !== undefined) {
    chain.push(current);
    current = current.previous;
  }
  return chain;
}

function pointerMatches(pointer: PointerV1, delivery: DeviceResourceDeliveryRecordV1, binding: MobileResourceChannelConfigV1): boolean {
  return pointer.schemaVersion === "1.0" && pointer.deliveryId === delivery.deliveryId && pointer.runtimeId === binding.runtimeId
    && pointer.runtimeKind === "mobile" && pointer.platform === binding.platform && pointer.targetId === binding.targetId
    && pointer.workspaceBindingId === binding.workspaceBindingId
    && pointer.resourceId === delivery.resourceId && pointer.revision === delivery.revision && pointer.artifactDigest === delivery.artifactDigest;
}

function isPointer(value: unknown): value is PointerV1 {
  if (!isRecord(value) || value.schemaVersion !== "1.0" || value.runtimeKind !== "mobile" || typeof value.deliveryId !== "string"
    || typeof value.runtimeId !== "string" || typeof value.platform !== "string" || typeof value.resourceId !== "string"
    || typeof value.revision !== "string" || typeof value.artifactDigest !== "string" || !/^sha256:[0-9a-f]{64}$/u.test(value.artifactDigest)
    || (value.targetId !== undefined && typeof value.targetId !== "string")
    || (value.workspaceBindingId !== undefined && typeof value.workspaceBindingId !== "string")) return false;
  return value.previous === undefined || isPointer(value.previous);
}

function isCandidate(value: unknown): value is CandidateV1 {
  return isRecord(value) && typeof value.deliveryId === "string" && typeof value.bytesBase64 === "string" && isPointer(value.pointer);
}

function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function activeKey(binding: MobileResourceChannelConfigV1, resourceId: string): string {
  return `${PREFIX}active.${scopeKey(binding)}.${encodeURIComponent(resourceId)}`;
}
function candidateKey(binding: MobileResourceChannelConfigV1, resourceId: string): string {
  return `${PREFIX}candidate.${scopeKey(binding)}.${encodeURIComponent(resourceId)}`;
}
function bytesKeyForBinding(binding: MobileResourceChannelConfigV1, resourceId: string, revision: string): string {
  return `${PREFIX}bytes.${scopeKey(binding)}.${encodeURIComponent(resourceId)}.${encodeURIComponent(revision)}`;
}
function bytesKeyForPointer(pointer: PointerV1): string {
  return `${PREFIX}bytes.${scopeKey(pointer)}.${encodeURIComponent(pointer.resourceId)}.${encodeURIComponent(pointer.revision)}`;
}
function scopeKey(value: Pick<MobileResourceChannelConfigV1, "runtimeId" | "runtimeKind" | "platform" | "targetId" | "workspaceBindingId">): string {
  return [value.runtimeKind, value.runtimeId, value.platform, value.targetId ?? "", value.workspaceBindingId ?? ""]
    .map(encodeURIComponent).join(".");
}

function digest(bytes: Uint8Array): string { return `sha256:${Array.from(sha256(bytes), byte => byte.toString(16).padStart(2, "0")).join("")}`; }
function encodeBase64(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index] ?? 0;
    const b = bytes[index + 1] ?? 0;
    const c = bytes[index + 2] ?? 0;
    output += alphabet[a >> 2];
    output += alphabet[((a & 3) << 4) | (b >> 4)];
    output += index + 1 < bytes.length ? alphabet[((b & 15) << 2) | (c >> 6)] : "=";
    output += index + 2 < bytes.length ? alphabet[c & 63] : "=";
  }
  return output;
}

function decodeBase64(value: string): Uint8Array {
  if (value.length === 0) return new Uint8Array();
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const output = new Uint8Array((value.length / 4) * 3 - (value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0));
  let cursor = 0;
  for (let index = 0; index < value.length; index += 4) {
    const a = alphabet.indexOf(value[index]!);
    const b = alphabet.indexOf(value[index + 1]!);
    const c = value[index + 2] === "=" ? 0 : alphabet.indexOf(value[index + 2]!);
    const d = value[index + 3] === "=" ? 0 : alphabet.indexOf(value[index + 3]!);
    output[cursor++] = (a << 2) | (b >> 4);
    if (cursor < output.length) output[cursor++] = ((b & 15) << 4) | (c >> 2);
    if (cursor < output.length) output[cursor++] = ((c & 3) << 6) | d;
  }
  return output;
}
