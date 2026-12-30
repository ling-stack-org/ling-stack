import {
  isLingServerRelayChannelV1,
  type LingServerRelayChannelV1,
  type LingServerRelayFrameV1,
  isPcMobileArtifactAcceptV1,
  isPcMobileArtifactChunkV1,
  isPcMobileArtifactCompleteV1,
  isPcMobileArtifactOfferV1,
  isPcMobileCollaborationMessageV1,
  isPcMobileSignedTransportEnvelopeV1,
  isPcMobileTaskBindingV1,
  samePcMobileTaskBindingV1,
  type PcMobileArtifactOfferV1,
  type PcMobileArtifactAcceptV1,
  type PcMobileArtifactChunkV1,
  type PcMobileArtifactCompleteV1,
  type PcMobileCollaborationMessageV1,
  type PcMobileSignedTransportEnvelopeV1,
  type PcMobileTaskBindingV1,
} from "@ling-stack/contracts";
import { canonicalJsonBytes, decodeUtf8Strict, encodeBase64Url } from "./canonical.js";
import { sha256 } from "./sha256.js";
import { type LingServerControlClientV1 } from "./ling-server-control-client.js";
import { openLingServerRelayPayloadV1, sealLingServerRelayPayloadV1, type LingServerRelayCipherContextV1 } from "./ling-server-relay-confidentiality.js";
import { deriveArtifactKeyV1, webPcMobileReceiptCryptoV1, type PcMobileReceiptCryptoV1 } from "./pc-mobile-receipt-crypto.js";

/** Application protocol carried by the artifact data channel. Receipt relays do not accept this protocol. */
export const PC_MOBILE_ARTIFACT_RELAY_PROTOCOL_V1 = "ling-pc-mobile-artifact-relay-v1" as const;
export const PC_MOBILE_ARTIFACT_RELAY_CHUNK_MAX_BYTES_V1 = 64 * 1024;

export interface PcMobileArtifactRelayBindingV1 {
  readonly reviewedTask?: PcMobileTaskBindingV1;
  readonly collaborationId: string;
  readonly taskId: string;
  readonly mobileOwnerId: string;
  /** Effective workspace binding. This is task.workspaceBindingId, or mobileOwnerId for legacy tasks. */
  readonly workspaceBindingId: string;
  readonly transferId: string;
  readonly artifactId: string;
  readonly targetDeviceId: string;
  readonly targetConnectionRevision: string;
  readonly totalBytes: number;
  readonly contentSha256: string;
}

/** Obtained from an authenticated pairing and an explicitly approved artifact transfer. */
export interface PcMobileArtifactRelayGrantV1 {
  readonly collaborationId: string;
  readonly serverId: string;
  readonly pcId: string;
  readonly pcEpoch: number;
  readonly mobileId: string;
  readonly mobileEpoch: number;
  readonly binding: PcMobileArtifactRelayBindingV1;
  readonly key: Uint8Array;
}

export interface PcMobileArtifactRelayMessageMetadataV1 {
  readonly messageId: string;
  readonly collaborationId: string;
  readonly senderId: string;
  readonly sequence: number;
  readonly task: PcMobileTaskBindingV1;
  readonly createdAt: string;
}

type ArtifactPayload = PcMobileArtifactOfferV1 | PcMobileArtifactAcceptV1 | PcMobileArtifactChunkV1 | PcMobileArtifactCompleteV1;

/** Build an artifact message after its metadata and binding have been selected by the caller. */
export function createPcMobileArtifactRelayMessageV1(
  metadata: PcMobileArtifactRelayMessageMetadataV1,
  kind: "artifact_offer" | "artifact_accept" | "artifact_chunk" | "artifact_complete",
  payload: ArtifactPayload,
  binding: PcMobileArtifactRelayBindingV1,
): PcMobileCollaborationMessageV1 {
  const message = {
    schemaVersion: "1.0" as const,
    ...metadata,
    kind,
    payload,
  } as PcMobileCollaborationMessageV1;
  return validatePcMobileArtifactRelayMessageV1(message, binding);
}

export function validatePcMobileArtifactRelayMessageV1(
  value: unknown,
  binding: PcMobileArtifactRelayBindingV1,
  options: { readonly senderId?: string; readonly sequence?: number } = {},
): PcMobileCollaborationMessageV1 {
  assertBinding(binding);
  if (!isPcMobileCollaborationMessageV1(value)) throw new Error("Invalid PC-Mobile artifact relay message");
  if (value.kind !== "artifact_offer" && value.kind !== "artifact_accept" && value.kind !== "artifact_chunk" && value.kind !== "artifact_complete") {
    throw new Error("PC-Mobile artifact relay accepts artifact messages only");
  }
  if (value.collaborationId !== binding.collaborationId || value.task.taskId !== binding.taskId
    || (binding.reviewedTask ? !samePcMobileTaskBindingV1(binding.reviewedTask, value.task)
      : value.task.mobileAuthorizationRevision !== undefined)
    || value.task.mobileOwnerId !== binding.mobileOwnerId || effectiveWorkspace(value.task) !== binding.workspaceBindingId
    || value.task.targetDeviceId !== binding.targetDeviceId || value.task.targetConnectionRevision !== binding.targetConnectionRevision) {
    throw new Error("PC-Mobile artifact relay task binding mismatch");
  }
  if (options.senderId !== undefined && value.senderId !== options.senderId) throw new Error("PC-Mobile artifact relay sender mismatch");
  if (options.sequence !== undefined && value.sequence !== options.sequence) throw new Error("PC-Mobile artifact relay sequence mismatch");
  const candidate = value.payload;
  if (!candidate || typeof candidate !== "object") throw new Error("PC-Mobile artifact relay payload is missing");
  let payload: ArtifactPayload;
  if (value.kind === "artifact_offer") {
    if (!isPcMobileArtifactOfferV1(candidate)) throw new Error("Invalid artifact offer payload");
    payload = candidate;
  } else if (value.kind === "artifact_accept") {
    if (!isPcMobileArtifactAcceptV1(candidate)) throw new Error("Invalid artifact accept payload");
    payload = candidate;
  } else if (value.kind === "artifact_chunk") {
    if (!isPcMobileArtifactChunkV1(candidate)) throw new Error("Invalid artifact chunk payload");
    payload = candidate;
  } else {
    if (!isPcMobileArtifactCompleteV1(candidate)) throw new Error("Invalid artifact complete payload");
    payload = candidate;
  }
  if (payload.transferId !== binding.transferId || payload.sourceWorkspaceId !== binding.workspaceBindingId) {
    throw new Error("PC-Mobile artifact relay payload binding mismatch");
  }
  if (value.kind === "artifact_offer") {
    const offer = payload as PcMobileArtifactOfferV1;
    if (offer.artifact.artifactId !== binding.artifactId || offer.artifact.contentSha256 !== binding.contentSha256
      || offer.sizeBytes !== binding.totalBytes) throw new Error("PC-Mobile artifact offer does not match the pinned artifact");
  } else if ((payload as PcMobileArtifactAcceptV1 | PcMobileArtifactChunkV1 | PcMobileArtifactCompleteV1).artifactId !== binding.artifactId
    || (payload as PcMobileArtifactAcceptV1 | PcMobileArtifactChunkV1 | PcMobileArtifactCompleteV1).targetDeviceId !== binding.targetDeviceId
    || (payload as PcMobileArtifactAcceptV1 | PcMobileArtifactChunkV1 | PcMobileArtifactCompleteV1).targetConnectionRevision !== binding.targetConnectionRevision) {
    throw new Error("PC-Mobile artifact relay payload binding mismatch");
  }
  if (value.kind === "artifact_chunk" && decodePcMobileArtifactChunkBytesV1(payload as PcMobileArtifactChunkV1).byteLength > PC_MOBILE_ARTIFACT_RELAY_CHUNK_MAX_BYTES_V1) {
    throw new Error("Artifact chunk exceeds the 64 KiB limit");
  }
  if (value.kind === "artifact_complete") {
    const complete = payload as PcMobileArtifactCompleteV1;
    if (complete.sizeBytes !== binding.totalBytes || complete.contentSha256 !== binding.contentSha256) {
      throw new Error("PC-Mobile artifact completion does not match the offered artifact");
    }
  }
  return value;
}

export function decodePcMobileArtifactChunkBytesV1(payload: PcMobileArtifactChunkV1): Uint8Array {
  if (!isPcMobileArtifactChunkV1(payload)) throw new Error("Invalid artifact chunk payload");
  return decodeBase64(payload.bytesBase64);
}

/** Verifies the complete message against the received bytes and the pinned artifact digest. */
export function verifyPcMobileArtifactCompleteV1(
  message: unknown,
  binding: PcMobileArtifactRelayBindingV1,
  artifactBytes: Uint8Array,
): PcMobileArtifactCompleteV1 {
  const validated = validatePcMobileArtifactRelayMessageV1(message, binding);
  if (validated.kind !== "artifact_complete" || !isPcMobileArtifactCompleteV1(validated.payload)) {
    throw new Error("Expected an artifact completion message");
  }
  if (!(artifactBytes instanceof Uint8Array) || artifactBytes.byteLength !== binding.totalBytes) {
    throw new Error("Received artifact size does not match the offered artifact");
  }
  const digest = sha256HexV1(artifactBytes);
  if (digest !== binding.contentSha256 || validated.payload.contentSha256 !== digest) {
    throw new Error("Received artifact digest does not match the offered artifact");
  }
  return validated.payload;
}

export function sha256HexV1(bytes: Uint8Array): string {
  if (!(bytes instanceof Uint8Array)) throw new Error("Artifact bytes must be a Uint8Array");
  return [...sha256(bytes)].map(value => value.toString(16).padStart(2, "0")).join("");
}

/** Stable binding bytes used by callers when signing or hashing an artifact agreement transcript. */
export function artifactRelayBindingBytesV1(binding: PcMobileArtifactRelayBindingV1): Uint8Array {
  assertBinding(binding);
  return canonicalJsonBytes({ protocol: PC_MOBILE_ARTIFACT_RELAY_PROTOCOL_V1, ...binding });
}

export function artifactRelayBindingDigestV1(binding: PcMobileArtifactRelayBindingV1): string {
  return encodeBase64Url(sha256(artifactRelayBindingBytesV1(binding)));
}

interface Options {
  readonly client: LingServerControlClientV1;
  readonly relay: LingServerRelayChannelV1;
  readonly getGrant: () => PcMobileArtifactRelayGrantV1 | undefined;
  readonly timeoutMs?: number;
  readonly crypto?: PcMobileReceiptCryptoV1;
  readonly afterServerSequence?: number;
  readonly releaseKey?: () => void;
  readonly revocationSignals?: readonly AbortSignal[];
  readonly onFailure?: (error: Error) => void;
}

type Receive = (envelope: PcMobileSignedTransportEnvelopeV1) => unknown | Promise<unknown>;

/** Encrypted, artifact-only relay. Receipt envelopes deliberately use a separate relay class and key domain. */
export class PcMobileArtifactRelay {
  readonly #options: Options;
  readonly #crypto: PcMobileReceiptCryptoV1;
  readonly #remoteId: string;
  readonly #timeout: number;
  #grantBinding?: { collaborationId: string; bindingDigest: string; keyDigest: string };
  #sequence: number;
  #remoteSequence: number;
  #cursor = 0;
  #removeListener?: () => void;
  #receive?: Receive;
  #failure?: Error;
  #sync?: Promise<void>;
  #sendTail: Promise<void> = Promise.resolve();
  #receiveTail: Promise<void> = Promise.resolve();
  #inDrain = false;
  #dirty = false;
  readonly #revoked = () => this.stop(new Error("Artifact relay authorization was revoked"));

  constructor(options: Options) {
    const { client, relay } = options;
    if (!isLingServerRelayChannelV1(relay) || relay.state !== "open" || client.serverId !== relay.serverId) {
      throw new Error("Artifact relay is not an open channel on the authenticated server");
    }
    const initiator = client.peerId === relay.initiatorPeerId && client.peerEpoch === relay.initiatorPeerEpoch;
    if (!initiator && (client.peerId !== relay.responderPeerId || client.peerEpoch !== relay.responderPeerEpoch)) {
      throw new Error("Authenticated peer is not a current artifact relay participant");
    }
    this.#options = options;
    this.#crypto = options.crypto ?? webPcMobileReceiptCryptoV1();
    this.#cursor = options.afterServerSequence ?? 0;
    this.#remoteId = initiator ? relay.responderPeerId : relay.initiatorPeerId;
    this.#sequence = initiator ? relay.lastInitiatorSequence : relay.lastResponderSequence;
    this.#remoteSequence = initiator ? relay.lastResponderSequence : relay.lastInitiatorSequence;
    this.#timeout = options.timeoutMs ?? 15_000;
    if (!Number.isSafeInteger(this.#timeout) || this.#timeout < 1 || this.#timeout > 120_000) throw new Error("Invalid artifact relay timeout");
    this.grant();
    for (const signal of options.revocationSignals ?? []) {
      if (signal.aborted) { this.#revoked(); throw this.#failure; }
      signal.addEventListener("abort", this.#revoked);
    }
  }

  close(): void { this.stop(new Error("Artifact relay detached"), false); }

  onEnvelope(receive: Receive): () => void {
    this.assertActive();
    if (this.#receive) throw new Error("Artifact relay already has a receiver");
    this.#receive = receive;
    const relayId = this.#options.relay.relayId;
    this.#removeListener = this.#options.client.onRelayEvent?.(event => {
      if (event.type === "relay_frame" && event.frame.relayId === relayId) this.wake();
      if (event.type === "relay_closed" && event.channel.relayId === relayId) this.stop(new Error("Artifact relay closed"));
    }, error => this.stop(error));
    this.wake();
    return () => this.close();
  }

  async send(envelope: PcMobileSignedTransportEnvelopeV1): Promise<void> {
    const queued = this.#sendTail.then(async () => {
      this.assertActive();
      const grant = this.grant();
      const message = validateArtifactEnvelope(envelope, grant, this.#options.client.peerId);
      this.assertDirection(message.message.kind, this.#options.client.peerId, grant);
      if (!this.#inDrain) await this.sync();
      this.assertActive();
      await this.publish(envelope);
    });
    this.#sendTail = queued.catch(() => undefined);
    return queued;
  }

  private grant(): PcMobileArtifactRelayGrantV1 {
    const grant = this.#options.getGrant();
    const relay = this.#options.relay;
    if (!grant || grant.collaborationId !== grant.binding.collaborationId || grant.serverId !== relay.serverId
      || grant.pcId === grant.mobileId || !Number.isSafeInteger(grant.pcEpoch) || grant.pcEpoch < 1
      || !Number.isSafeInteger(grant.mobileEpoch) || grant.mobileEpoch < 1
      || !(grant.key instanceof Uint8Array) || grant.key.length !== 32) throw new Error("Paired artifact relay key is unavailable");
    const pcInitiates = relay.initiatorPeerId === grant.pcId && relay.initiatorPeerEpoch === grant.pcEpoch
      && relay.responderPeerId === grant.mobileId && relay.responderPeerEpoch === grant.mobileEpoch;
    const mobileInitiates = relay.initiatorPeerId === grant.mobileId && relay.initiatorPeerEpoch === grant.mobileEpoch
      && relay.responderPeerId === grant.pcId && relay.responderPeerEpoch === grant.pcEpoch;
    if (!pcInitiates && !mobileInitiates) throw new Error("Artifact relay grant does not match the relay peers");
    const bindingDigest = artifactRelayBindingDigestV1(grant.binding);
    const keyDigest = encodeBase64Url(sha256(grant.key));
    this.#grantBinding ??= { collaborationId: grant.collaborationId, bindingDigest, keyDigest };
    if (grant.collaborationId !== this.#grantBinding.collaborationId || bindingDigest !== this.#grantBinding.bindingDigest || keyDigest !== this.#grantBinding.keyDigest) {
      throw new Error("Artifact pairing or transfer authorization changed for this route");
    }
    return grant;
  }

  private wake(): void { void this.sync().catch(error => this.stop(error instanceof Error ? error : new Error("Artifact relay read failed", { cause: error }))); }

  private sync(): Promise<void> {
    this.#dirty = true;
    this.#sync ??= this.drain().finally(() => { this.#sync = undefined; });
    return this.#sync;
  }

  private async drain(): Promise<void> {
    this.#inDrain = true;
    try {
      while (this.#dirty) {
        this.assertActive();
        this.#dirty = false;
        const page = await this.#options.client.pollRelay(this.#options.relay.relayId, this.#cursor);
        this.assertActive();
        for (const frame of page.frames) {
          if (frame.fromPeerId === this.#options.client.peerId) this.#sequence = Math.max(this.#sequence, frame.senderSequence);
          else {
            if (frame.senderSequence <= this.#remoteSequence) throw new Error("Artifact relay sender sequence replay");
            this.#remoteSequence = frame.senderSequence;
            await this.apply(frame);
          }
          this.#cursor = frame.serverSequence;
        }
        if (page.hasMore) this.#dirty = true;
      }
    } finally {
      this.#inDrain = false;
    }
  }

  private async apply(frame: LingServerRelayFrameV1): Promise<void> {
    const { client, relay } = this.#options;
    const grant = this.grant();
    const remoteEpoch = this.#remoteId === relay.initiatorPeerId ? relay.initiatorPeerEpoch : relay.responderPeerEpoch;
    if (frame.fromPeerId !== this.#remoteId || frame.fromPeerEpoch !== remoteEpoch || frame.toPeerId !== client.peerId
      || frame.routeId !== relay.routeId || frame.serverId !== relay.serverId || frame.relayId !== relay.relayId) throw new Error("Unexpected artifact relay frame");
    const plaintext = await openLingServerRelayPayloadV1({ aead: this.#crypto, key: this.trafficKey(grant, frame.fromPeerId), payloadBase64Url: frame.payloadBase64Url, context: cipherContext(frame) });
    let message: unknown;
    try { message = JSON.parse(decodeUtf8Strict(plaintext)); } catch (error) { throw new Error("Invalid encrypted artifact frame", { cause: error }); }
    const envelope = validateArtifactEnvelope(message, grant, frame.fromPeerId);
    this.assertDirection(envelope.message.kind, frame.fromPeerId, grant);
    this.assertActive();
    this.#receiveTail = this.#receiveTail.then(async () => { await this.#receive?.(envelope); }).catch(error => {
      this.stop(error instanceof Error ? error : new Error("Artifact relay receive failed", { cause: error }));
    });
  }

  private async publish(envelope: PcMobileSignedTransportEnvelopeV1): Promise<void> {
    const { client, relay } = this.#options;
    const senderSequence = this.#sequence + 1;
    const nonce = encodeBase64Url(await this.#crypto.randomBytes(32));
    const context = { serverId: relay.serverId, routeId: relay.routeId, relayId: relay.relayId, fromPeerId: client.peerId,
      toPeerId: this.#remoteId, senderSequence, nonce };
    const payloadBase64Url = await sealLingServerRelayPayloadV1({ aead: this.#crypto, key: this.trafficKey(this.grant(), client.peerId), context, plaintext: canonicalJsonBytes(envelope) });
    this.assertActive();
    this.grant();
    await client.sendRelay({ relayId: relay.relayId, toPeerId: this.#remoteId, senderSequence, nonce, payloadBase64Url });
    this.#sequence = senderSequence;
  }

  private trafficKey(grant: PcMobileArtifactRelayGrantV1, sender: string): Uint8Array {
    const { serverId, relayId, routeId } = this.#options.relay;
    return deriveArtifactKeyV1(grant.key, canonicalJsonBytes({ serverId, relayId, routeId, collaborationId: grant.collaborationId, binding: grant.binding }),
      sender === grant.mobileId ? "mobile-to-pc" : "pc-to-mobile");
  }

  private assertDirection(kind: PcMobileCollaborationMessageV1["kind"], senderId: string, grant: PcMobileArtifactRelayGrantV1): void {
    const pcKinds = kind === "artifact_offer" || kind === "artifact_chunk";
    const mobileKinds = kind === "artifact_accept" || kind === "artifact_complete";
    if ((!pcKinds && !mobileKinds) || (senderId === grant.pcId ? !pcKinds : senderId === grant.mobileId ? !mobileKinds : true)) {
      throw new Error("Artifact relay message direction is invalid");
    }
  }

  private assertActive(): void { if (this.#failure) throw this.#failure; }

  private stop(error: Error, report = true): void {
    if (this.#failure) return;
    this.#failure = error;
    this.#options.releaseKey?.();
    for (const signal of this.#options.revocationSignals ?? []) signal.removeEventListener("abort", this.#revoked);
    this.#removeListener?.();
    this.#receive = undefined;
    if (report) this.#options.onFailure?.(error);
  }
}

function cipherContext(frame: LingServerRelayFrameV1): LingServerRelayCipherContextV1 {
  const { serverId, routeId, relayId, fromPeerId, toPeerId, senderSequence, nonce } = frame;
  return { serverId, routeId, relayId, fromPeerId, toPeerId, senderSequence, nonce };
}

function validateArtifactEnvelope(
  value: unknown,
  grant: PcMobileArtifactRelayGrantV1,
  expectedSenderId: string,
): PcMobileSignedTransportEnvelopeV1 {
  if (!isPcMobileSignedTransportEnvelopeV1(value)) throw new Error("Artifact relay requires a signed transport envelope");
  const localKind = expectedSenderId === grant.pcId ? "pc" : expectedSenderId === grant.mobileId ? "mobile" : undefined;
  const remoteId = localKind === "pc" ? grant.mobileId : grant.pcId;
  const remoteKind = localKind === "pc" ? "mobile" : "pc";
  const localEpoch = localKind === "pc" ? grant.pcEpoch : localKind === "mobile" ? grant.mobileEpoch : undefined;
  const remoteEpoch = localKind === "pc" ? grant.mobileEpoch : grant.pcEpoch;
  if (!localKind || value.collaborationId !== grant.collaborationId || value.senderId !== expectedSenderId
    || value.senderKind !== localKind || value.senderEpoch !== localEpoch
    || value.recipientId !== remoteId || value.recipientKind !== remoteKind || value.recipientEpoch !== remoteEpoch
    || value.targetDeviceId !== grant.binding.targetDeviceId || value.targetConnectionRevision !== grant.binding.targetConnectionRevision) {
    throw new Error("Artifact relay signed envelope participant or target binding mismatch");
  }
  validatePcMobileArtifactRelayMessageV1(value.message, grant.binding, { senderId: expectedSenderId, sequence: value.sequence });
  return value;
}

function assertBinding(binding: PcMobileArtifactRelayBindingV1): void {
  if (!binding || typeof binding !== "object"
    || (binding.reviewedTask !== undefined && (!isPcMobileTaskBindingV1(binding.reviewedTask)
      || binding.reviewedTask.taskId !== binding.taskId || binding.reviewedTask.mobileOwnerId !== binding.mobileOwnerId
      || effectiveWorkspace(binding.reviewedTask) !== binding.workspaceBindingId
      || binding.reviewedTask.targetDeviceId !== binding.targetDeviceId
      || binding.reviewedTask.targetConnectionRevision !== binding.targetConnectionRevision))
    || !nonEmpty(binding.collaborationId) || !nonEmpty(binding.taskId) || !nonEmpty(binding.mobileOwnerId)
    || !nonEmpty(binding.workspaceBindingId) || !nonEmpty(binding.transferId) || !nonEmpty(binding.artifactId)
    || !nonEmpty(binding.targetDeviceId) || !nonEmpty(binding.targetConnectionRevision, 128)
    || !Number.isSafeInteger(binding.totalBytes) || binding.totalBytes < 0 || binding.totalBytes > 128 * 1024 * 1024
    || !/^[a-f0-9]{64}$/u.test(binding.contentSha256)) {
    throw new Error("Invalid PC-Mobile artifact relay binding");
  }
}

function nonEmpty(value: unknown, max = 512): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

function effectiveWorkspace(task: PcMobileTaskBindingV1): string {
  return task.projectAction?.workspaceId ?? task.workspaceBindingId ?? task.mobileOwnerId;
}

function decodeBase64(value: string): Uint8Array {
  if (value.length === 0 || value.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value)) {
    throw new Error("Artifact chunk base64 is invalid");
  }
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const bytes = new Uint8Array(value.length / 4 * 3 - padding);
  let offset = 0;
  for (let index = 0; index < value.length; index += 4) {
    const a = base64Value(value.charCodeAt(index));
    const b = base64Value(value.charCodeAt(index + 1));
    const c = value[index + 2] === "=" ? 0 : base64Value(value.charCodeAt(index + 2));
    const d = value[index + 3] === "=" ? 0 : base64Value(value.charCodeAt(index + 3));
    bytes[offset++] = (a << 2) | (b >> 4);
    if (offset < bytes.length) bytes[offset++] = ((b & 15) << 4) | (c >> 2);
    if (offset < bytes.length) bytes[offset++] = ((c & 3) << 6) | d;
  }
  if (bytes.byteLength === 0 || bytes.byteLength > PC_MOBILE_ARTIFACT_RELAY_CHUNK_MAX_BYTES_V1) {
    throw new Error("Artifact chunk exceeds the 64 KiB limit");
  }
  return bytes;
}

function base64Value(code: number): number {
  if (code >= 65 && code <= 90) return code - 65;
  if (code >= 97 && code <= 122) return code - 71;
  if (code >= 48 && code <= 57) return code + 4;
  if (code === 43) return 62;
  if (code === 47) return 63;
  throw new Error("Artifact chunk base64 is invalid");
}
