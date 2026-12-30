import type {
  LingServerPeerKindV1,
  LingServerRouteKindV1,
  LingServerRouteLeaseV1,
  RemoteP256PublicJwkV1,
  LingServerRelayChannelV1,
  LingServerRelayFramePageV1,
  LingServerResumeCursorV1,
  LingServerResumeReceiptV1,
  LingServerIdentityV1,
  LingServerRelayFrameV1,
  LingServerSignalingFrameV1,
  LingServerSignalingFramePageV1,
  LingServerSignalingFramePayloadV1,
  LingServerSignalingPresenceV1,
  LingServerSignalingSessionV1,
} from "@ling-stack/contracts";
import {
  isLingServerRelayChannelV1,
  isLingServerRelayFrameV1,
  isLingServerSignalingFrameV1,
  isLingServerRelayFramePageV1,
  isLingServerSignalingFramePageV1,
  isLingServerSignalingPresenceV1,
  isLingServerSignalingSessionV1,
} from "@ling-stack/contracts";
import {
  lingServerResumeRequestSigningBytes,
  lingServerResumeReceiptSigningBytes,
  lingServerRouteLeaseSigningBytes,
  verifyLingServerEs256,
} from "./server-connectivity-signing.js";
import { canonicalizeJson, encodeBase64Url } from "./canonical.js";
import { turnWebRtcRouteMetadataDigestV1 } from "./ling-server-ice.js";
import { LingServerWebSocketChannel } from "./ling-server-websocket-channel.js";
import { validateLingServerIdentityV1, validateLingServerPeerRevocationV1, validateLingServerResumeReceiptV1, validateLingServerRouteLeaseV1 } from "./validation/server-connectivity.js";

export interface LingServerControlClientChannelV1 {
  send(message: unknown): Promise<void>;
  receive(): Promise<unknown>;
  close(): Promise<void>;
  onRelayEvent?(listener: (event: LingServerRelayEventV1) => void, disconnected?: (reason: Error) => void): () => void;
}

export interface LingServerPeerSignerV1 {
  sign(bytes: Uint8Array): Promise<string>;
}

export interface LingServerPeerCryptoV1 {
  randomBytes(length: number): Promise<Uint8Array> | Uint8Array;
  verify(publicKey: RemoteP256PublicJwkV1, bytes: Uint8Array, signature: string): Promise<boolean>;
}

export interface LingServerControlClientOptionsV1 {
  readonly channel: LingServerControlClientChannelV1;
  readonly peerCrypto?: LingServerPeerCryptoV1;
  readonly pinnedIdentity?: LingServerIdentityV1;
  readonly serverId: string;
  readonly peerId: string;
  readonly peerKind: LingServerPeerKindV1;
  readonly peerEpoch: number;
  readonly signer: LingServerPeerSignerV1;
  readonly now?: () => string;
}

export class LingServerControlClientError extends Error {
  readonly code: "invalid_response" | "server_error" | "closed";
  constructor(code: "invalid_response" | "server_error" | "closed", message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.name = "LingServerControlClientError";
  }
}

/**
 * Transport-neutral authenticated Ling Server client. WebSocket, native
 * WebRTC data channels, and relay fallbacks can all implement the channel
 * contract without duplicating signing and response validation.
 */
export class LingServerControlClientV1 {
  readonly #channel: LingServerControlClientChannelV1;
  readonly #serverId: string;
  readonly #peerId: string;
  readonly #peerEpoch: number;
  readonly #signer: LingServerPeerSignerV1;
  readonly #now: () => string;
  readonly #crypto: LingServerPeerCryptoV1;
  readonly #pinnedIdentity?: LingServerIdentityV1;
  #tail: Promise<void> = Promise.resolve();
  #closed = false;

  constructor(options: LingServerControlClientOptionsV1) {
    if (!options.serverId || !options.peerId || !Number.isSafeInteger(options.peerEpoch) || options.peerEpoch < 1) {
      throw new LingServerControlClientError("invalid_response", "Ling Server peer identity is invalid");
    }
    if (options.pinnedIdentity) {
      this.#pinnedIdentity = validateLingServerIdentityV1(options.pinnedIdentity);
      if (this.#pinnedIdentity.serverId !== options.serverId) {
        throw new LingServerControlClientError("invalid_response", "Pinned server ID differs from the control client");
      }
    }
    this.#channel = options.channel;
    this.#serverId = options.serverId;
    this.#peerId = options.peerId;
    this.#peerEpoch = options.peerEpoch;
    this.#signer = options.signer;
    this.#crypto = options.peerCrypto ?? {
      randomBytes: length => globalThis.crypto.getRandomValues(new Uint8Array(length)), verify: verifyLingServerEs256,
    };
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  get peerId(): string { return this.#peerId; }
  get peerEpoch(): number { return this.#peerEpoch; }
  get serverId(): string { return this.#serverId; }

  async resume(cursors: readonly LingServerResumeCursorV1[] = []): Promise<LingServerResumeReceiptV1> {
    let requestNonce: string;
    return this.exchange(async () => {
      const nonce = await this.#crypto.randomBytes(32);
      if (nonce.length !== 32) throw new Error("Invalid Ling Server resume nonce length");
      requestNonce = encodeBase64Url(nonce);
      const unsigned = {
        version: 1 as const, serverId: this.#serverId, peerId: this.#peerId, peerEpoch: this.#peerEpoch,
        cursors, requestedAt: this.#now(), requestNonce,
        ...(this.#pinnedIdentity ? { receiptBinding: "request_nonce" as const } : {}),
      };
      return { type: "resume", request: { ...unsigned, peerSignature: await this.#signer.sign(lingServerResumeRequestSigningBytes(unsigned)) } };
    }, "resume_receipt", async value => {
      const receipt = validateLingServerResumeReceiptV1(value.receipt);
      if ((this.#pinnedIdentity || receipt.requestNonce !== undefined) && receipt.requestNonce !== requestNonce) {
        throw new Error("Resume receipt is not bound to the current nonce");
      }
      if (receipt.serverId !== this.#serverId || receipt.peerId !== this.#peerId || receipt.peerEpoch !== this.#peerEpoch
        || canonicalizeJson(receipt.cursors) !== canonicalizeJson(cursors)) {
        throw new Error("Resume receipt does not match the requesting peer and cursors");
      }
      if (this.#pinnedIdentity) {
        const { serverSignature, ...unsigned } = receipt;
        if (!await this.#crypto.verify(this.#pinnedIdentity.publicKeyJwk, lingServerResumeReceiptSigningBytes(unsigned), serverSignature)) {
          throw new Error("Resume receipt signature did not match the pinned server");
        }
      }
      return receipt;
    });
  }

  async requestRouteLease(input: {
    readonly kind: LingServerRouteKindV1; readonly routeMetadataDigest: string; readonly ttlMs: number;
  }): Promise<LingServerRouteLeaseV1> {
    return this.exchange(() => ({ type: "route_lease", peerId: this.#peerId, ...input }), "route_lease", async value => {
      const lease = validateLingServerRouteLeaseV1(value.lease, { nowMs: Date.parse(this.#now()) });
      if (lease.serverId !== this.#serverId || lease.peerId !== this.#peerId || lease.peerEpoch !== this.#peerEpoch
        || lease.kind !== input.kind || lease.routeMetadataDigest !== input.routeMetadataDigest
        || Date.parse(lease.expiresAt) - Date.parse(lease.issuedAt) > input.ttlMs) {
        throw new Error("Route lease binding mismatch");
      }
      if (this.#pinnedIdentity) {
        const { serverSignature, ...unsigned } = lease;
        if (!await this.#crypto.verify(this.#pinnedIdentity.publicKeyJwk, lingServerRouteLeaseSigningBytes(unsigned), serverSignature)) {
          throw new Error("Route lease signature did not match the pinned server");
        }
      }
      return lease;
    });
  }

  async createSignalingSession(input: { readonly routeId: string; readonly responderPeerId: string; readonly ttlMs: number; readonly sessionId?: string }): Promise<LingServerSignalingSessionV1> {
    return this.exchange(() => ({ type: "signaling_create", ...input }), "signaling_session", value => {
      const session = validate(value.session, isLingServerSignalingSessionV1, "signaling session");
      if (session.serverId !== this.#serverId || session.initiatorPeerId !== this.#peerId || session.initiatorPeerEpoch !== this.#peerEpoch
        || session.routeId !== input.routeId || session.responderPeerId !== input.responderPeerId || (input.sessionId !== undefined && session.sessionId !== input.sessionId)) {
        throw new Error("Signaling session binding mismatch");
      }
      return session;
    });
  }

  async sendSignalingFrame(input: { readonly sessionId: string; readonly toPeerId: string; readonly nonce: string; readonly kind: LingServerSignalingFramePayloadV1["type"]; readonly payload: LingServerSignalingFramePayloadV1; readonly sentAt?: string }): Promise<LingServerSignalingFrameV1> {
    return this.exchange(() => ({ type: "signaling_frame", ...input }), "signaling_frame", value => {
      const frame = validate(value.frame, isLingServerSignalingFrameV1, "signaling frame");
      if (frame.serverId !== this.#serverId || frame.fromPeerId !== this.#peerId || frame.fromPeerEpoch !== this.#peerEpoch
        || frame.sessionId !== input.sessionId || frame.toPeerId !== input.toPeerId || frame.nonce !== input.nonce || frame.kind !== input.kind
        || canonicalizeJson(frame.payload) !== canonicalizeJson(input.payload)) {
        throw new Error("Signaling frame binding mismatch");
      }
      return frame;
    });
  }

  async pollSignaling(sessionId: string, afterSequence = 0, limit = 100): Promise<LingServerSignalingFramePageV1> {
    return this.exchange(() => ({ type: "signaling_poll", sessionId, afterSequence, limit }), "signaling_page", value => {
      const page = validate(value.page, isLingServerSignalingFramePageV1, "signaling page");
      validatePageCursor(page.frames.map(frame => frame.sequence), afterSequence, page.nextSequence, limit, page.hasMore);
      if (page.sessionId !== sessionId || page.frames.some(frame => frame.sessionId !== sessionId || frame.serverId !== this.#serverId
        || (frame.toPeerId !== this.#peerId && (frame.fromPeerId !== this.#peerId || frame.fromPeerEpoch !== this.#peerEpoch)))) {
        throw new Error("Signaling page binding mismatch");
      }
      return page;
    });
  }

  async listSignalingInvitations(initiatorPeerId: string, initiatorPeerEpoch: number) {
    const pin = this.#pinnedIdentity;
    if (!pin) throw new Error("A pinned Ling Server is required for route invitations.");
    return this.exchange(() => ({ type: "signaling_invitations", initiatorPeerId, initiatorPeerEpoch }), "signaling_invitations", async value => {
      if (!Array.isArray(value.invitations) || value.invitations.length > 16) throw new Error("Invalid route invitation page.");
      const invitations = [];
      for (const entry of value.invitations) {
        if (!isRecord(entry) || !isLingServerSignalingSessionV1(entry.session)) throw new Error("Invalid signaling invitation.");
        const session = entry.session;
        const lease = validateLingServerRouteLeaseV1(entry.lease, { nowMs: Date.parse(this.#now()) });
        if (session.serverId !== pin.serverId || lease.serverId !== pin.serverId || session.routeId !== lease.routeId
          || session.initiatorPeerId !== initiatorPeerId || session.initiatorPeerEpoch !== initiatorPeerEpoch
          || session.responderPeerId !== this.#peerId || session.responderPeerEpoch !== this.#peerEpoch
          || lease.peerId !== initiatorPeerId || lease.peerEpoch !== initiatorPeerEpoch || lease.kind === "relay"
          || !["awaiting_offer", "answer_pending"].includes(session.state)) throw new Error("Route invitation differs from the selected pair.");
        const { serverSignature, ...unsigned } = lease;
        if (!await this.#crypto.verify(pin.publicKeyJwk, lingServerRouteLeaseSigningBytes(unsigned), serverSignature)) {
          throw new Error("Invited route lease signature is invalid.");
        }
        const now = Date.parse(this.#now());
        if (Date.parse(lease.expiresAt) > now && Date.parse(session.expiresAt) > now) invitations.push({ session, lease });
      }
      return invitations;
    });
  }

  async requestTurnCredentials(sessionId: string, routeId: string) {
    return this.exchange(() => ({ type: "turn_credentials", sessionId, routeId }), "turn_credentials", value => {
      const grant = value.grant;
      if (!isRecord(grant) || grant.serverId !== this.#serverId || grant.sessionId !== sessionId || grant.routeId !== routeId
        || grant.peerId !== this.#peerId || grant.peerEpoch !== this.#peerEpoch || !Array.isArray(grant.urls)
        || typeof grant.username !== "string" || !/^[0-9]{1,12}:[A-Za-z0-9_-]{43}$/.test(grant.username)
        || typeof grant.credential !== "string" || !/^[A-Za-z0-9+/]{27}=$/.test(grant.credential)
        || typeof grant.expiresAtMs !== "number" || !Number.isSafeInteger(grant.expiresAtMs)
        || grant.expiresAtMs !== Number(grant.username.split(":")[0]) * 1000 || grant.expiresAtMs <= Date.parse(this.#now())) {
        throw new Error("TURN credentials differ from the authenticated route or peer.");
      }
      turnWebRtcRouteMetadataDigestV1(grant.urls);
      return { urls: grant.urls as string[], username: grant.username, credential: grant.credential, expiresAtMs: grant.expiresAtMs };
    });
  }

  async updatePresence(input: { readonly state: "online" | "draining" | "offline"; readonly ttlMs: number; readonly connectionCount: number; readonly observedAt?: string }): Promise<LingServerSignalingPresenceV1> {
    return this.exchange(() => ({ type: "presence", ...input }), "presence", value => {
      const presence = validate(value.presence, isLingServerSignalingPresenceV1, "presence");
      if (presence.serverId !== this.#serverId || presence.peerId !== this.#peerId || presence.peerEpoch !== this.#peerEpoch
        || presence.state !== input.state || presence.connectionCount !== input.connectionCount) {
        throw new Error("Presence binding mismatch");
      }
      return presence;
    });
  }

  async openRelay(input: { readonly routeId: string; readonly responderPeerId: string; readonly relayId?: string; readonly ttlMs?: number }): Promise<LingServerRelayChannelV1> {
    return this.exchange(() => ({ type: "relay_open", ...input, ttlMs: input.ttlMs ?? 60_000 }), "relay_channel", value => {
      const channel = validate(value.channel, isLingServerRelayChannelV1, "relay channel");
      if (channel.serverId !== this.#serverId || channel.initiatorPeerId !== this.#peerId || channel.initiatorPeerEpoch !== this.#peerEpoch
        || channel.routeId !== input.routeId || channel.responderPeerId !== input.responderPeerId || (input.relayId !== undefined && channel.relayId !== input.relayId)) {
        throw new Error("Relay channel binding mismatch");
      }
      return channel;
    });
  }

  async sendRelay(input: { readonly relayId: string; readonly toPeerId?: string; readonly nonce: string; readonly senderSequence: number; readonly payloadBase64Url: string; readonly sentAt?: string }): Promise<LingServerRelayFrameV1> {
    return this.exchange(() => ({ type: "relay_send", ...input }), "relay_sent", value => {
      const frame = validate(value.frame, isLingServerRelayFrameV1, "relay frame");
      if (frame.serverId !== this.#serverId || frame.fromPeerId !== this.#peerId || frame.fromPeerEpoch !== this.#peerEpoch
        || frame.relayId !== input.relayId || frame.senderSequence !== input.senderSequence || frame.nonce !== input.nonce
        || frame.payloadBase64Url !== input.payloadBase64Url || (input.toPeerId !== undefined && frame.toPeerId !== input.toPeerId)) {
        throw new Error("Relay frame binding mismatch");
      }
      return frame;
    });
  }

  async pollRelay(relayId: string, afterServerSequence = 0, limit = 100): Promise<LingServerRelayFramePageV1> {
    return this.exchange(() => ({ type: "relay_poll", relayId, afterServerSequence, limit }), "relay_page", value => {
      const page = validate(value.page, isLingServerRelayFramePageV1, "relay page");
      validatePageCursor(page.frames.map(frame => frame.serverSequence), afterServerSequence, page.nextServerSequence, limit, page.hasMore);
      if (page.relayId !== relayId || page.frames.some(frame => frame.relayId !== relayId || frame.serverId !== this.#serverId
        || (frame.toPeerId !== this.#peerId && (frame.fromPeerId !== this.#peerId || frame.fromPeerEpoch !== this.#peerEpoch)))) {
        throw new Error("Relay page binding mismatch");
      }
      return page;
    });
  }

  async closeRelay(relayId: string): Promise<LingServerRelayChannelV1> {
    return this.exchange(() => ({ type: "relay_close", relayId }), "relay_closed", value => {
      const channel = validate(value.channel, isLingServerRelayChannelV1, "relay channel");
      if (channel.serverId !== this.#serverId || channel.relayId !== relayId || channel.state !== "closed"
        || !((channel.initiatorPeerId === this.#peerId && channel.initiatorPeerEpoch === this.#peerEpoch)
          || (channel.responderPeerId === this.#peerId && channel.responderPeerEpoch === this.#peerEpoch))) {
        throw new Error("Closed relay binding mismatch");
      }
      return channel;
    });
  }

  onRelayEvent(listener: (event: LingServerRelayEventV1) => void, disconnected?: (reason: Error) => void): () => void {
    if (!this.#channel.onRelayEvent) throw new Error("Ling Server channel does not support relay events");
    return this.#channel.onRelayEvent(listener, disconnected);
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    await this.#channel.close();
  }

  private exchange<T>(message: () => unknown, expectedType: string, parse: (value: Record<string, unknown>) => T | Promise<T>): Promise<T> {
    const result = this.#tail.then(async () => {
      if (this.#closed) throw new LingServerControlClientError("closed", "Ling Server control client is closed");
      const frame = await message();
      if (this.#closed) throw new LingServerControlClientError("closed", "Ling Server control client is closed");
      let value: unknown;
      try {
        await this.#channel.send(frame);
        value = await this.#channel.receive();
      } catch (cause) {
        await this.close();
        throw new LingServerControlClientError("closed", "Ling Server control channel failed during exchange", { cause });
      }
      if (isRecord(value) && value.type === "error") {
        throw new LingServerControlClientError("server_error", typeof value.message === "string" ? value.message : "Ling Server rejected the control frame");
      }
      try {
        if (!isRecord(value) || value.type !== expectedType) throw new Error(`Expected control reply ${expectedType}`);
        return await parse(value);
      } catch (error) {
        await this.close();
        throw new LingServerControlClientError("invalid_response", `Ling Server response ${expectedType} is invalid`, { cause: error });
      }
    });
    this.#tail = result.then(() => undefined, () => undefined);
    return result;
  }
}

function validatePageCursor(sequences: readonly number[], after: number, next: number, limit: number, hasMore: boolean): void {
  let previous = after;
  for (const sequence of sequences) {
    if (sequence <= previous) throw new Error("Frame page sequence is out of order");
    previous = sequence;
  }
  if (next !== previous || sequences.length > limit || (hasMore && sequences.length === 0)) {
    throw new Error("Frame page cursor does not match the returned sequences");
  }
}

function validate<T>(value: unknown, guard: (value: unknown) => value is T, label: string): T {
  if (!guard(value)) throw new Error(`${label} is invalid`);
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export type LingServerRelayEventV1 =
  | { readonly type: "relay_invitation" | "relay_closed"; readonly channel: LingServerRelayChannelV1 }
  | { readonly type: "relay_frame"; readonly frame: LingServerRelayFrameV1 };

function relayEventForPeer(
  value: unknown, request: unknown, serverId: string, peerId: string, peerEpoch: number,
): LingServerRelayEventV1 | undefined {
  if (!isRecord(value)) return undefined;
  if (value.type === "relay_frame") {
    const frame = validate(value.frame, isLingServerRelayFrameV1, "relay frame");
    if (frame.serverId !== serverId || frame.toPeerId !== peerId) throw new Error("Forwarded relay frame binding mismatch");
    return { type: value.type, frame };
  }
  if (value.type !== "relay_invitation" && value.type !== "relay_closed") return undefined;
  const channel = validate(value.channel, isLingServerRelayChannelV1, "relay channel");
  const responder = channel.responderPeerId === peerId && channel.responderPeerEpoch === peerEpoch;
  const initiator = channel.initiatorPeerId === peerId && channel.initiatorPeerEpoch === peerEpoch;
  if (channel.serverId !== serverId || (value.type === "relay_invitation"
    ? !responder || channel.state !== "open" : (!responder && !initiator) || channel.state !== "closed")) {
    throw new Error("Forwarded relay channel binding mismatch");
  }
  if (value.type === "relay_closed" && isRecord(request) && request.type === "relay_close" && request.relayId === channel.relayId) return undefined;
  return { type: value.type, channel };
}

/** Opens a TLS WebSocket to the enrolled origin and verifies its signed resume receipt before use. */
export async function connectLingServerWebSocketV1(
  options: Omit<LingServerControlClientOptionsV1, "channel" | "serverId" | "pinnedIdentity"> & {
    readonly pinnedIdentity: LingServerIdentityV1;
    readonly createSocket?: (url: string) => WebSocket;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
    readonly onRelayEvent?: (event: LingServerRelayEventV1) => void;
    readonly cursors?: readonly LingServerResumeCursorV1[];
  },
): Promise<LingServerControlClientV1> {
  const identity = validateLingServerIdentityV1(options.pinnedIdentity);
  const url = new URL("/v1/control", identity.origin);
  url.protocol = "wss:";
  let authenticated = false;
  const earlyEvents: LingServerRelayEventV1[] = [];
  const channel = await LingServerWebSocketChannel.open(url.href, (value, request) => {
    if (isRecord(value) && value.type === "peer_revoked") {
      const notice = validateLingServerPeerRevocationV1(value.revocation);
      if (value.peerId !== options.peerId || notice.peerId !== options.peerId
        || notice.serverId !== identity.serverId || notice.revocationEpoch <= options.peerEpoch) {
        throw new Error("Peer revocation binding mismatch");
      }
      // This push terminates only the current transport. It cannot change the stored pairing.
      return new LingServerControlClientError("closed", "Ling Server sent a peer revocation notice");
    }
    const event = relayEventForPeer(value, request, identity.serverId, options.peerId, options.peerEpoch);
    if (!event) return false;
    if (authenticated) {
      channel.publishRelayEvent(event);
      options.onRelayEvent?.(event);
    } else {
      // A TLS record can carry both the resume reply and relay events while ES256 verification is pending.
      if (earlyEvents.length >= 8) throw new Error("Too many relay events before server authentication");
      earlyEvents.push(event);
    }
    return true;
  }, options.createSocket, options.timeoutMs, options.signal);
  try {
    const client = new LingServerControlClientV1({ ...options, channel, serverId: identity.serverId, pinnedIdentity: identity });
    const receipt = await client.resume(options.cursors);
    if (!receipt.accepted) throw new LingServerControlClientError("server_error", "Ling Server declined resume");
    channel.assertOpen();
    authenticated = true;
    for (const event of earlyEvents) options.onRelayEvent?.(event);
    earlyEvents.length = 0;
    return client;
  } catch (error) {
    await channel.close();
    throw error;
  }
}
