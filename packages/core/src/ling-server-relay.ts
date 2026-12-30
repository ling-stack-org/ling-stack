import { randomUUID } from "node:crypto";

import {
  LING_SERVER_RELAY_LIMITS_V1,
  isLingServerRelayChannelV1,
  isLingServerRelayFramePageV1,
  isLingServerRelayFrameV1,
  type LingServerRelayChannelV1,
  type LingServerRelayFramePageV1,
  type LingServerRelayFrameV1,
} from "@ling-stack/contracts";

export interface LingServerRelayChannelInputV1 {
  readonly relayId?: string;
  readonly serverId: string;
  readonly routeId: string;
  readonly initiatorPeerId: string;
  readonly initiatorPeerEpoch: number;
  readonly responderPeerId: string;
  readonly responderPeerEpoch: number;
  readonly ttlMs: number;
}

export interface LingServerRelayFrameInputV1 {
  readonly relayId: string;
  readonly serverId: string;
  readonly routeId: string;
  readonly fromPeerId: string;
  readonly fromPeerEpoch: number;
  readonly toPeerId: string;
  readonly senderSequence: number;
  readonly nonce: string;
  readonly payloadBase64Url: string;
  readonly sentAt?: string;
}

export interface LingServerRelayAuthorizerV1 {
  /** Reject a stale, revoked, or otherwise inactive peer. */
  authorizePeer(peerId: string, peerEpoch: number): void;
  /** Reject a route that is expired, revoked, or owned by another peer. */
  authorizeRoute(routeId: string, peerId: string, peerEpoch: number): void;
}

export type LingServerRelayErrorCodeV1 =
  | "invalid_request"
  | "channel_exists"
  | "channel_missing"
  | "channel_expired"
  | "peer_mismatch"
  | "peer_epoch_mismatch"
  | "target_mismatch"
  | "route_mismatch"
  | "replay_conflict"
  | "sequence_conflict"
  | "limit_exceeded"
  | "store_conflict";

export class LingServerRelayError extends Error {
  constructor(readonly code: LingServerRelayErrorCodeV1, message: string) {
    super(message);
    this.name = "LingServerRelayError";
  }
}

export class LingServerRelayStoreError extends Error {
  constructor(readonly code: "conflict" | "invalid_record", message: string) {
    super(message);
    this.name = "LingServerRelayStoreError";
  }
}

export interface LingServerRelayStoreV1 {
  readChannel(relayId: string): LingServerRelayChannelV1 | undefined;
  listChannels(): readonly LingServerRelayChannelV1[];
  writeChannel(channel: LingServerRelayChannelV1): void;
  readFrameByNonce(relayId: string, fromPeerId: string, nonce: string): LingServerRelayFrameV1 | undefined;
  appendFrame(frame: LingServerRelayFrameV1, channel: LingServerRelayChannelV1): void;
  listFrames(relayId: string, afterServerSequence: number, limit: number): readonly LingServerRelayFrameV1[];
}

export class InMemoryLingServerRelayStore implements LingServerRelayStoreV1 {
  readonly #channels = new Map<string, LingServerRelayChannelV1>();
  readonly #frames = new Map<string, LingServerRelayFrameV1[]>();

  readChannel(relayId: string): LingServerRelayChannelV1 | undefined { return this.#channels.get(relayId); }
  listChannels(): readonly LingServerRelayChannelV1[] { return [...this.#channels.values()]; }

  writeChannel(channel: LingServerRelayChannelV1): void {
    assertChannel(channel);
    const current = this.#channels.get(channel.relayId);
    if (current && channel.revision !== current.revision + 1) throw new LingServerRelayStoreError("conflict", "relay channel revision changed");
    if (!current && channel.revision !== 1) throw new LingServerRelayStoreError("conflict", "new relay channel must start at revision one");
    this.#channels.set(channel.relayId, channel);
  }

  readFrameByNonce(relayId: string, fromPeerId: string, nonce: string): LingServerRelayFrameV1 | undefined {
    return this.#frames.get(relayId)?.find(frame => frame.fromPeerId === fromPeerId && frame.nonce === nonce);
  }

  appendFrame(frame: LingServerRelayFrameV1, channel: LingServerRelayChannelV1): void {
    assertFrame(frame);
    assertChannel(channel);
    const current = this.#channels.get(channel.relayId);
    if (!current || channel.revision !== current.revision + 1 || frame.serverSequence !== current.lastServerSequence + 1) {
      throw new LingServerRelayStoreError("conflict", "relay frame append is stale");
    }
    const frames = this.#frames.get(frame.relayId) ?? [];
    if (frames.some(item => item.serverSequence === frame.serverSequence)) throw new LingServerRelayStoreError("conflict", "relay server sequence already exists");
    if (frames.some(item => item.fromPeerId === frame.fromPeerId && item.nonce === frame.nonce)) throw new LingServerRelayStoreError("conflict", "relay nonce already exists");
    frames.push(frame);
    this.#frames.set(frame.relayId, frames);
    this.#channels.set(channel.relayId, channel);
  }

  listFrames(relayId: string, afterServerSequence: number, limit: number): readonly LingServerRelayFrameV1[] {
    return (this.#frames.get(relayId) ?? []).filter(frame => frame.serverSequence > afterServerSequence).slice(0, limit + 1);
  }
}

export interface LingServerRelayManagerOptionsV1 {
  readonly serverId: string;
  readonly store?: LingServerRelayStoreV1;
  readonly now?: () => string;
  readonly relayIdFactory?: () => string;
  readonly authorizer?: LingServerRelayAuthorizerV1;
}

/**
 * Authenticated opaque relay state. The manager stores frames for polling and
 * forwards the payload without decoding it; route and peer fencing is supplied
 * by the server connectivity owner.
 */
export class LingServerRelayManager {
  readonly #serverId: string;
  readonly #now: () => string;
  readonly #relayIdFactory: () => string;
  readonly #authorizer?: LingServerRelayAuthorizerV1;
  readonly store: LingServerRelayStoreV1;

  constructor(options: LingServerRelayManagerOptionsV1) {
    if (!nonEmpty(options.serverId)) throw new LingServerRelayError("invalid_request", "server id is required");
    this.#serverId = options.serverId;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#relayIdFactory = options.relayIdFactory ?? (() => `relay_${randomUUID()}`);
    this.#authorizer = options.authorizer;
    this.store = options.store ?? new InMemoryLingServerRelayStore();
  }

  getChannel(relayId: string): LingServerRelayChannelV1 | undefined {
    const channel = this.store.readChannel(relayId);
    return channel ? this.expireIfNeeded(channel) : undefined;
  }

  openChannel(input: LingServerRelayChannelInputV1): LingServerRelayChannelV1 {
    this.assertServer(input.serverId);
    this.assertPeerPair(input.initiatorPeerId, input.responderPeerId);
    this.assertEpoch(input.initiatorPeerEpoch, "initiator peer epoch");
    this.assertEpoch(input.responderPeerEpoch, "responder peer epoch");
    assertNonEmpty(input.routeId, "route id");
    if (!Number.isSafeInteger(input.ttlMs) || input.ttlMs <= 0 || input.ttlMs > LING_SERVER_RELAY_LIMITS_V1.maxChannelTtlMs) {
      throw new LingServerRelayError("limit_exceeded", "relay channel lifetime exceeds the server limit");
    }
    this.authorizePeer(input.initiatorPeerId, input.initiatorPeerEpoch);
    this.authorizePeer(input.responderPeerId, input.responderPeerEpoch);
    this.authorizeRoute(input.routeId, input.initiatorPeerId, input.initiatorPeerEpoch);
    const relayId = input.relayId ?? this.#relayIdFactory();
    assertNonEmpty(relayId, "relay id");
    if (this.store.readChannel(relayId)) throw new LingServerRelayError("channel_exists", "relay channel already exists");
    const createdAt = this.#now();
    const channel: LingServerRelayChannelV1 = {
      schemaVersion: "1.0",
      relayId,
      serverId: this.#serverId,
      routeId: input.routeId,
      initiatorPeerId: input.initiatorPeerId,
      initiatorPeerEpoch: input.initiatorPeerEpoch,
      responderPeerId: input.responderPeerId,
      responderPeerEpoch: input.responderPeerEpoch,
      state: "open",
      createdAt,
      expiresAt: new Date(parseTimestamp(createdAt, "server clock") + input.ttlMs).toISOString(),
      revision: 1,
      lastServerSequence: 0,
      lastInitiatorSequence: 0,
      lastResponderSequence: 0,
    };
    this.store.writeChannel(channel);
    return channel;
  }

  sendFrame(input: LingServerRelayFrameInputV1): LingServerRelayFrameV1 {
    this.assertServer(input.serverId);
    const channel = this.requireOpenChannel(input.relayId);
    if (input.routeId !== channel.routeId) throw new LingServerRelayError("route_mismatch", "relay frame route does not match the channel");
    const expectedTarget = this.assertParticipant(channel, input.fromPeerId, input.fromPeerEpoch);
    if (input.toPeerId !== expectedTarget) throw new LingServerRelayError("target_mismatch", "relay frame target is not the other peer");
    this.authorizePeer(input.fromPeerId, input.fromPeerEpoch);
    // The route lease is owned by the initiator. A responder may send over the
    // same authenticated channel, but cannot mint or replace the lease.
    this.authorizeRoute(channel.routeId, channel.initiatorPeerId, channel.initiatorPeerEpoch);
    assertNonEmpty(input.nonce, "relay frame nonce");
    if (!Number.isSafeInteger(input.senderSequence) || input.senderSequence <= 0) throw new LingServerRelayError("invalid_request", "relay sender sequence is invalid");
    if (!isBase64Url(input.payloadBase64Url)) throw new LingServerRelayError("invalid_request", "relay payload is not valid base64url");
    const existing = this.store.readFrameByNonce(input.relayId, input.fromPeerId, input.nonce);
    if (existing) {
      if (existing.toPeerId !== input.toPeerId || existing.payloadBase64Url !== input.payloadBase64Url || existing.senderSequence !== input.senderSequence) {
        throw new LingServerRelayError("replay_conflict", "relay frame nonce is bound to another payload");
      }
      return existing;
    }
    const expectedSenderSequence = input.fromPeerId === channel.initiatorPeerId
      ? channel.lastInitiatorSequence + 1
      : channel.lastResponderSequence + 1;
    if (input.senderSequence !== expectedSenderSequence) {
      throw new LingServerRelayError("sequence_conflict", `relay sender sequence must be ${expectedSenderSequence}`);
    }
    const sentAt = input.sentAt ?? this.#now();
    if (!Number.isFinite(Date.parse(sentAt))) throw new LingServerRelayError("invalid_request", "relay frame timestamp is invalid");
    const frame: LingServerRelayFrameV1 = {
      schemaVersion: "1.0",
      relayId: channel.relayId,
      serverId: this.#serverId,
      routeId: channel.routeId,
      fromPeerId: input.fromPeerId,
      fromPeerEpoch: input.fromPeerEpoch,
      toPeerId: input.toPeerId,
      senderSequence: input.senderSequence,
      serverSequence: channel.lastServerSequence + 1,
      nonce: input.nonce,
      sentAt,
      payloadBase64Url: input.payloadBase64Url,
    };
    if (!isLingServerRelayFrameV1(frame)) throw new LingServerRelayError("invalid_request", "relay frame exceeds contract limits");
    const updated: LingServerRelayChannelV1 = {
      ...channel,
      revision: channel.revision + 1,
      lastServerSequence: frame.serverSequence,
      ...(input.fromPeerId === channel.initiatorPeerId
        ? { lastInitiatorSequence: input.senderSequence }
        : { lastResponderSequence: input.senderSequence }),
    };
    try {
      this.store.appendFrame(frame, updated);
    } catch (error) {
      if (error instanceof LingServerRelayStoreError && error.code === "conflict") {
        throw new LingServerRelayError("store_conflict", error.message);
      }
      throw error;
    }
    return frame;
  }

  readFrames(relayId: string, afterServerSequence = 0, limit = 100): LingServerRelayFramePageV1 {
    const channel = this.requireOpenChannel(relayId);
    if (!Number.isSafeInteger(afterServerSequence) || afterServerSequence < 0
      || !Number.isSafeInteger(limit) || limit <= 0 || limit > LING_SERVER_RELAY_LIMITS_V1.maxFramesPerPage) {
      throw new LingServerRelayError("limit_exceeded", "relay frame page is invalid");
    }
    const rows = this.store.listFrames(channel.relayId, afterServerSequence, limit);
    const frames = rows.slice(0, limit);
    const page: LingServerRelayFramePageV1 = {
      relayId,
      frames,
      nextServerSequence: frames.length > 0 ? frames[frames.length - 1]!.serverSequence : afterServerSequence,
      hasMore: rows.length > limit,
    };
    if (!isLingServerRelayFramePageV1(page)) throw new LingServerRelayError("store_conflict", "relay frame page is invalid");
    return page;
  }

  closeChannel(relayId: string, peerId: string, peerEpoch: number): LingServerRelayChannelV1 {
    const channel = this.requireOpenChannel(relayId);
    this.assertParticipant(channel, peerId, peerEpoch);
    this.authorizePeer(peerId, peerEpoch);
    const closedAt = this.#now();
    const closed: LingServerRelayChannelV1 = { ...channel, state: "closed", revision: channel.revision + 1, closedAt };
    this.store.writeChannel(closed);
    return closed;
  }

  closeChannelsForPeer(peerId: string): readonly LingServerRelayChannelV1[] {
    assertNonEmpty(peerId, "peer id");
    const closed: LingServerRelayChannelV1[] = [];
    for (const channel of this.store.listChannels()) {
      if (channel.state !== "open" || channel.initiatorPeerId !== peerId && channel.responderPeerId !== peerId) continue;
      const current = this.expireIfNeeded(channel);
      if (current.state !== "open") continue;
      const next: LingServerRelayChannelV1 = { ...current, state: "closed", revision: current.revision + 1, closedAt: this.#now() };
      this.store.writeChannel(next);
      closed.push(next);
    }
    return closed;
  }

  expireChannels(): number {
    let changed = 0;
    for (const channel of this.store.listChannels()) {
      if (channel.state !== "open") continue;
      if (parseTimestamp(channel.expiresAt, "relay expiry") <= parseTimestamp(this.#now(), "server clock")) {
        this.expireIfNeeded(channel);
        changed += 1;
      }
    }
    return changed;
  }

  private requireOpenChannel(relayId: string): LingServerRelayChannelV1 {
    const channel = this.store.readChannel(relayId);
    if (!channel) throw new LingServerRelayError("channel_missing", "relay channel is missing");
    const current = this.expireIfNeeded(channel);
    if (current.state !== "open") throw new LingServerRelayError(current.state === "expired" ? "channel_expired" : "channel_missing", "relay channel is not open");
    return current;
  }

  private expireIfNeeded(channel: LingServerRelayChannelV1): LingServerRelayChannelV1 {
    if (channel.state !== "open") return channel;
    if (parseTimestamp(channel.expiresAt, "relay expiry") > parseTimestamp(this.#now(), "server clock")) return channel;
    const expired: LingServerRelayChannelV1 = { ...channel, state: "expired", revision: channel.revision + 1, closedAt: this.#now() };
    try {
      this.store.writeChannel(expired);
      return expired;
    } catch (error) {
      if (error instanceof LingServerRelayStoreError && error.code === "conflict") return this.store.readChannel(channel.relayId) ?? expired;
      throw error;
    }
  }

  private assertParticipant(channel: LingServerRelayChannelV1, peerId: string, peerEpoch: number): string {
    if (peerId === channel.initiatorPeerId) {
      if (peerEpoch !== channel.initiatorPeerEpoch) throw new LingServerRelayError("peer_epoch_mismatch", "initiator peer epoch is stale");
      return channel.responderPeerId;
    }
    if (peerId === channel.responderPeerId) {
      if (peerEpoch !== channel.responderPeerEpoch) throw new LingServerRelayError("peer_epoch_mismatch", "responder peer epoch is stale");
      return channel.initiatorPeerId;
    }
    throw new LingServerRelayError("peer_mismatch", "peer is not a member of the relay channel");
  }

  private assertPeerPair(initiatorPeerId: string, responderPeerId: string): void {
    assertNonEmpty(initiatorPeerId, "initiator peer id");
    assertNonEmpty(responderPeerId, "responder peer id");
    if (initiatorPeerId === responderPeerId) throw new LingServerRelayError("invalid_request", "relay peers must be distinct");
  }

  private assertEpoch(value: number, label: string): void {
    if (!Number.isSafeInteger(value) || value < 1) throw new LingServerRelayError("invalid_request", `${label} is invalid`);
  }

  private authorizePeer(peerId: string, peerEpoch: number): void {
    this.#authorizer?.authorizePeer(peerId, peerEpoch);
  }

  private authorizeRoute(routeId: string, peerId: string, peerEpoch: number): void {
    this.#authorizer?.authorizeRoute(routeId, peerId, peerEpoch);
  }

  private assertServer(serverId: string): void {
    if (serverId !== this.#serverId) throw new LingServerRelayError("peer_mismatch", "relay request belongs to another server");
  }
}

function assertChannel(value: unknown): asserts value is LingServerRelayChannelV1 {
  if (!isLingServerRelayChannelV1(value)) throw new LingServerRelayStoreError("invalid_record", "relay channel is invalid");
}

function assertFrame(value: unknown): asserts value is LingServerRelayFrameV1 {
  if (!isLingServerRelayFrameV1(value)) throw new LingServerRelayStoreError("invalid_record", "relay frame is invalid");
}

function assertNonEmpty(value: string, label: string): void {
  if (!nonEmpty(value)) throw new LingServerRelayError("invalid_request", `${label} is required`);
}

function nonEmpty(value: unknown): value is string { return typeof value === "string" && value.length > 0 && value.length <= 512; }

function parseTimestamp(value: string, label: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new LingServerRelayError("invalid_request", `${label} is invalid`);
  return parsed;
}

function isBase64Url(value: unknown): value is string {
  return typeof value === "string"
    && value.length <= LING_SERVER_RELAY_LIMITS_V1.maxFramePayloadEncodedBytes
    && value.length % 4 !== 1
    && /^[A-Za-z0-9_-]*$/.test(value);
}
