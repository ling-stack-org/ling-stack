import {
  isLingServerRelayChannelV1, isPcMobileCollaborationV1, isPcMobileReceiptV1, isPcMobileSignedTransportEnvelopeV1,
  type LingServerRelayChannelV1, type LingServerRelayFrameV1, type PcMobileSignedTransportEnvelopeV1,
} from "@ling-stack/contracts";
import { canonicalJsonBytes, decodeUtf8Strict, encodeBase64Url } from "./canonical.js";
import { type LingServerControlClientV1 } from "./ling-server-control-client.js";
import { openLingServerRelayPayloadV1, sealLingServerRelayPayloadV1, type LingServerRelayCipherContextV1 } from "./ling-server-relay-confidentiality.js";
import { deriveReceiptKeyV1, webPcMobileReceiptCryptoV1, type PcMobileReceiptCryptoV1 } from "./pc-mobile-receipt-crypto.js";
import { sha256 } from "./sha256.js";

/** Obtained on the endpoints from their authenticated pairing and explicit collaboration authorization. */
export interface PcMobileOwnerReceiptRelayGrantV1 {
  readonly collaborationId: string;
  readonly serverId: string;
  readonly pcId: string;
  readonly pcEpoch: number;
  readonly mobileId: string;
  readonly mobileEpoch: number;
  readonly key: Uint8Array;
}

interface Options {
  readonly client: LingServerControlClientV1;
  readonly relay: LingServerRelayChannelV1;
  readonly getGrant: () => PcMobileOwnerReceiptRelayGrantV1 | undefined;
  readonly timeoutMs?: number;
  readonly crypto?: PcMobileReceiptCryptoV1;
  readonly afterServerSequence?: number;
  readonly releaseKey?: () => void;
  readonly revocationSignals?: readonly AbortSignal[];
  readonly onFailure?: (error: Error) => void;
}

interface Pending {
  readonly challenge: string;
  readonly digest: string;
  resolve(): void;
  reject(error: Error): void;
}

type Receive = (envelope: PcMobileSignedTransportEnvelopeV1) => unknown;

/** Carries signed Mobile owner receipts and the PC's encrypted application acknowledgments on one relay. */
export class PcMobileOwnerReceiptRelay {
  readonly #options: Options;
  readonly #crypto: PcMobileReceiptCryptoV1;
  readonly #remoteId: string;
  readonly #timeout: number;
  #grantBinding?: { collaborationId: string; keyDigest: string };
  #sequence: number;
  #cursor = 0;
  #removeListener?: () => void;
  #receive?: Receive;
  #pending?: Pending;
  #failure?: Error;
  #sync?: Promise<void>;
  #dirty = false;
  readonly #revoked = () => this.stop(new Error("Owner receipt authorization was revoked"));

  constructor(options: Options) {
    const { client, relay } = options;
    if (!isLingServerRelayChannelV1(relay) || relay.state !== "open" || client.serverId !== relay.serverId) {
      throw new Error("Owner receipt relay is not an open channel on the authenticated server");
    }
    const initiator = client.peerId === relay.initiatorPeerId && client.peerEpoch === relay.initiatorPeerEpoch;
    if (!initiator && (client.peerId !== relay.responderPeerId || client.peerEpoch !== relay.responderPeerEpoch)) {
      throw new Error("Authenticated peer is not a current receipt relay participant");
    }
    this.#options = options;
    this.#crypto = options.crypto ?? webPcMobileReceiptCryptoV1();
    this.#cursor = options.afterServerSequence ?? 0;
    this.#remoteId = initiator ? relay.responderPeerId : relay.initiatorPeerId;
    this.#sequence = initiator ? relay.lastInitiatorSequence : relay.lastResponderSequence;
    this.#timeout = options.timeoutMs ?? 15_000;
    if (!Number.isSafeInteger(this.#timeout) || this.#timeout < 1 || this.#timeout > 120_000) throw new Error("Invalid owner receipt acknowledgment timeout");
    this.grant();
    for (const signal of options.revocationSignals ?? []) {
      if (signal.aborted) { this.#revoked(); throw this.#failure; }
      signal.addEventListener("abort", this.#revoked);
    }
  }

  close(): void {
    this.stop(new Error("Owner receipt relay detached"), false);
  }

  onEnvelope(receive: Receive): () => void {
    this.assertActive();
    if (this.#receive) throw new Error("Owner receipt relay already has a receiver");
    this.#receive = receive;
    const relayId = this.#options.relay.relayId;
    this.#removeListener = this.#options.client.onRelayEvent(event => {
      if (event.type === "relay_frame" && event.frame.relayId === relayId) this.wake();
      if (event.type === "relay_closed" && event.channel.relayId === relayId) this.stop(new Error("Owner receipt relay closed"));
    }, error => this.stop(error));
    this.wake();
    return () => this.close();
  }

  async send(envelope: PcMobileSignedTransportEnvelopeV1): Promise<void> {
    this.assertActive();
    if (!this.#receive) throw new Error("Owner receipt relay is detached");
    const grant = this.grant();
    if (this.#options.client.peerId !== grant.mobileId || !matchesOwner(envelope, grant)) throw new Error("Invalid outbound Mobile owner receipt");
    await this.sync();
    this.assertActive();
    const challenge = encodeBase64Url(await this.#crypto.randomBytes(32));
    this.assertActive();
    if (this.#pending) throw new Error("An owner receipt is awaiting acknowledgment");
    const digest = envelopeDigest(envelope);
    const applied = new Promise<void>((resolve, reject) => { this.#pending = { challenge, digest, resolve, reject }; });
    const timer = setTimeout(() => this.stop(new Error("PC application acknowledgment timed out")), this.#timeout);
    try {
      await Promise.all([this.publish({ version: 1, type: "owner_receipt", challenge, envelope }), applied]);
    } catch (error) {
      this.stop(error instanceof Error ? error : new Error("Owner receipt exchange failed", { cause: error }));
      throw error;
    } finally {
      clearTimeout(timer);
      this.#pending = undefined;
    }
  }

  private grant(): PcMobileOwnerReceiptRelayGrantV1 {
    const grant = this.#options.getGrant();
    const relay = this.#options.relay;
    if (!grant || !grant.collaborationId || grant.pcId === grant.mobileId || grant.serverId !== relay.serverId
      || !(grant.key instanceof Uint8Array) || grant.key.length !== 32) throw new Error("Paired owner receipt key is unavailable");
    const pcInitiates = relay.initiatorPeerId === grant.pcId && relay.initiatorPeerEpoch === grant.pcEpoch
      && relay.responderPeerId === grant.mobileId && relay.responderPeerEpoch === grant.mobileEpoch;
    const mobileInitiates = relay.initiatorPeerId === grant.mobileId && relay.initiatorPeerEpoch === grant.mobileEpoch
      && relay.responderPeerId === grant.pcId && relay.responderPeerEpoch === grant.pcEpoch;
    if (!pcInitiates && !mobileInitiates) throw new Error("Owner receipt grant does not match the relay peers");
    const keyDigest = encodeBase64Url(sha256(grant.key));
    this.#grantBinding ??= { collaborationId: grant.collaborationId, keyDigest };
    if (grant.collaborationId !== this.#grantBinding.collaborationId || keyDigest !== this.#grantBinding.keyDigest) {
      throw new Error("Pairing or collaboration authorization changed for this route");
    }
    return grant;
  }

  private wake(): void {
    void this.sync().catch(error => this.stop(error instanceof Error ? error : new Error("Owner receipt read failed", { cause: error })));
  }

  private sync(): Promise<void> {
    this.#dirty = true;
    this.#sync ??= this.drain().finally(() => { this.#sync = undefined; });
    return this.#sync;
  }

  private async drain(): Promise<void> {
    while (this.#dirty) {
      this.assertActive();
      this.#dirty = false;
      const page = await this.#options.client.pollRelay(this.#options.relay.relayId, this.#cursor);
      this.assertActive();
      for (const frame of page.frames) {
        if (frame.fromPeerId === this.#options.client.peerId) {
          this.#sequence = Math.max(this.#sequence, frame.senderSequence);
        } else {
          await this.apply(frame);
        }
        this.#cursor = frame.serverSequence;
      }
      if (page.hasMore) this.#dirty = true;
    }
  }

  private async apply(frame: LingServerRelayFrameV1): Promise<void> {
    const { client, relay } = this.#options;
    const remoteEpoch = this.#remoteId === relay.initiatorPeerId ? relay.initiatorPeerEpoch : relay.responderPeerEpoch;
    if (frame.fromPeerId !== this.#remoteId || frame.fromPeerEpoch !== remoteEpoch || frame.toPeerId !== client.peerId
      || frame.routeId !== relay.routeId || frame.serverId !== relay.serverId || frame.relayId !== relay.relayId) throw new Error("Unexpected owner receipt relay frame");
    const grant = this.grant();
    const plaintext = await openLingServerRelayPayloadV1({ aead: this.#crypto, key: this.trafficKey(grant, frame.fromPeerId), payloadBase64Url: frame.payloadBase64Url, context: cipherContext(frame) });
    const message: unknown = JSON.parse(decodeUtf8Strict(plaintext));
    if (!message || typeof message !== "object" || !("version" in message) || message.version !== 1 || !("type" in message)
      || !("challenge" in message) || typeof message.challenge !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(message.challenge)) {
      throw new Error("Invalid encrypted receipt frame");
    }
    this.assertActive();
    const current = this.grant();
    if (current.collaborationId !== grant.collaborationId) throw new Error("Owner receipt grant changed");
    if (client.peerId === current.mobileId && message.type === "applied" && "digest" in message) {
      const pending = this.#pending;
      if (pending && message.challenge === pending.challenge && message.digest === pending.digest) pending.resolve();
      return;
    }
    if (client.peerId !== current.pcId || message.type !== "owner_receipt" || !("envelope" in message) || !matchesOwner(message.envelope, current)) {
      throw new Error("Encrypted message is not a receipt from the paired Mobile owner");
    }
    const envelope = message.envelope;
    const record = await this.#receive?.(envelope);
    if (!isPcMobileCollaborationV1(record) || record.collaborationId !== envelope.collaborationId || record.mobileId !== current.mobileId
      || record.pcId !== current.pcId || record.task.taskId !== envelope.message.task.taskId
      || !isPcMobileReceiptV1(envelope.message.payload) || record.lastMobileRevision < envelope.message.payload.mobileJournalRevision
      || (record.lastMobileSequence ?? 0) < envelope.sequence) throw new Error("PC did not confirm application of the signed receipt");
    this.assertActive();
    await this.publish({ version: 1, type: "applied", challenge: message.challenge, digest: envelopeDigest(envelope) });
  }

  private async publish(message: unknown): Promise<void> {
    this.assertActive();
    const { client, relay } = this.#options;
    const senderSequence = this.#sequence + 1;
    const nonce = encodeBase64Url(await this.#crypto.randomBytes(32));
    const context = { serverId: relay.serverId, routeId: relay.routeId, relayId: relay.relayId, fromPeerId: client.peerId,
      toPeerId: this.#remoteId, senderSequence, nonce };
    const payloadBase64Url = await sealLingServerRelayPayloadV1({ aead: this.#crypto, key: this.trafficKey(this.grant(), client.peerId), context, plaintext: canonicalJsonBytes(message) });
    this.assertActive();
    this.grant();
    await client.sendRelay({ relayId: relay.relayId, toPeerId: this.#remoteId, senderSequence, nonce, payloadBase64Url });
    this.#sequence = Math.max(this.#sequence, senderSequence);
  }

  private trafficKey(grant: PcMobileOwnerReceiptRelayGrantV1, sender: string): Uint8Array {
    const { serverId, relayId, routeId } = this.#options.relay;
    return deriveReceiptKeyV1(grant.key, canonicalJsonBytes({ serverId, relayId, routeId, collaborationId: grant.collaborationId }),
      sender === grant.mobileId ? "mobile-to-pc" : "pc-to-mobile");
  }

  private assertActive(): void {
    if (this.#failure) throw this.#failure;
  }

  private stop(error: Error, report = true): void {
    if (this.#failure) return;
    this.#failure = error;
    this.#options.releaseKey?.();
    for (const signal of this.#options.revocationSignals ?? []) signal.removeEventListener("abort", this.#revoked);
    this.#removeListener?.();
    this.#receive = undefined;
    this.#pending?.reject(error);
    if (report) this.#options.onFailure?.(error);
  }
}

function matchesOwner(value: unknown, grant: PcMobileOwnerReceiptRelayGrantV1): value is PcMobileSignedTransportEnvelopeV1 {
  return isPcMobileSignedTransportEnvelopeV1(value) && value.collaborationId === grant.collaborationId
    && value.senderKind === "mobile" && value.senderId === grant.mobileId && value.senderEpoch === grant.mobileEpoch
    && value.recipientKind === "pc" && value.recipientId === grant.pcId && value.recipientEpoch === grant.pcEpoch
    && value.message.kind === "receipt" && value.message.task.mobileOwnerId === grant.mobileId;
}

function cipherContext(frame: LingServerRelayFrameV1): LingServerRelayCipherContextV1 {
  const { serverId, routeId, relayId, fromPeerId, toPeerId, senderSequence, nonce } = frame;
  return { serverId, routeId, relayId, fromPeerId, toPeerId, senderSequence, nonce };
}

function envelopeDigest(envelope: PcMobileSignedTransportEnvelopeV1): string {
  return encodeBase64Url(sha256(canonicalJsonBytes(envelope)));
}
