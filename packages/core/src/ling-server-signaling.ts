import { randomUUID } from "node:crypto";

import {
  LING_SERVER_SIGNALING_LIMITS_V1,
  isLingServerSignalingFrameV1,
  isLingServerSignalingFramePayloadV1,
  isLingServerSignalingPresenceV1,
  isLingServerSignalingSessionV1,
  type LingServerSignalingFramePageV1,
  type LingServerSignalingFramePayloadV1,
  type LingServerSignalingFrameV1,
  type LingServerSignalingPresenceV1,
  type LingServerSignalingSessionV1,
  type LingServerSignalingSessionStateV1,
} from "@ling-stack/contracts";

export interface LingServerSignalingSessionInputV1 {
  readonly sessionId?: string;
  readonly serverId: string;
  readonly routeId: string;
  readonly initiatorPeerId: string;
  readonly initiatorPeerEpoch: number;
  readonly responderPeerId: string;
  readonly responderPeerEpoch: number;
  readonly ttlMs: number;
}

export interface LingServerSignalingFrameInputV1 {
  readonly sessionId: string;
  readonly serverId: string;
  readonly fromPeerId: string;
  readonly fromPeerEpoch: number;
  readonly toPeerId: string;
  readonly nonce: string;
  readonly kind: LingServerSignalingFrameV1["kind"];
  readonly payload: LingServerSignalingFramePayloadV1;
  readonly sentAt?: string;
}

export interface LingServerSignalingPresenceInputV1 {
  readonly serverId: string;
  readonly peerId: string;
  readonly peerEpoch: number;
  readonly state: LingServerSignalingPresenceV1["state"];
  readonly ttlMs: number;
  readonly connectionCount: number;
  readonly observedAt?: string;
}

export type LingServerSignalingErrorCodeV1 =
  | "invalid_request"
  | "session_exists"
  | "session_missing"
  | "session_expired"
  | "peer_mismatch"
  | "peer_epoch_mismatch"
  | "target_mismatch"
  | "invalid_state"
  | "replay_conflict"
  | "sequence_conflict"
  | "presence_stale"
  | "limit_exceeded";

export class LingServerSignalingError extends Error {
  constructor(readonly code: LingServerSignalingErrorCodeV1, message: string) {
    super(message);
    this.name = "LingServerSignalingError";
  }
}

export class LingServerSignalingStoreError extends Error {
  constructor(readonly code: "conflict" | "invalid_record" | "invalid_storage", message: string) {
    super(message);
    this.name = "LingServerSignalingStoreError";
  }
}

export interface LingServerSignalingStoreV1 {
  readSession(sessionId: string): LingServerSignalingSessionV1 | undefined;
  listSessions(): readonly LingServerSignalingSessionV1[];
  listPendingInvitations?(from: string, fromEpoch: number, to: string, toEpoch: number, now: string, limit: number): readonly LingServerSignalingSessionV1[];
  writeSession(session: LingServerSignalingSessionV1): void;
  readFrameByNonce(sessionId: string, fromPeerId: string, nonce: string): LingServerSignalingFrameV1 | undefined;
  appendFrame(frame: LingServerSignalingFrameV1, session: LingServerSignalingSessionV1): void;
  listFrames(sessionId: string, afterSequence: number, limit: number): readonly LingServerSignalingFrameV1[];
  readPresence(peerId: string): LingServerSignalingPresenceV1 | undefined;
  writePresence(presence: LingServerSignalingPresenceV1): void;
}

export class InMemoryLingServerSignalingStore implements LingServerSignalingStoreV1 {
  readonly #sessions = new Map<string, LingServerSignalingSessionV1>();
  readonly #frames = new Map<string, LingServerSignalingFrameV1[]>();
  readonly #presence = new Map<string, LingServerSignalingPresenceV1>();

  readSession(sessionId: string): LingServerSignalingSessionV1 | undefined { return this.#sessions.get(sessionId); }
  listSessions(): readonly LingServerSignalingSessionV1[] { return [...this.#sessions.values()]; }

  writeSession(session: LingServerSignalingSessionV1): void {
    assertSession(session);
    const current = this.#sessions.get(session.sessionId);
    if (current && session.revision !== current.revision + 1) throw new LingServerSignalingStoreError("conflict", "signaling session revision changed");
    if (!current && session.revision !== 1) throw new LingServerSignalingStoreError("conflict", "new signaling session must start at revision one");
    this.#sessions.set(session.sessionId, session);
  }

  readFrameByNonce(sessionId: string, fromPeerId: string, nonce: string): LingServerSignalingFrameV1 | undefined {
    return this.#frames.get(sessionId)?.find(frame => frame.fromPeerId === fromPeerId && frame.nonce === nonce);
  }

  appendFrame(frame: LingServerSignalingFrameV1, session: LingServerSignalingSessionV1): void {
    assertFrame(frame);
    assertSession(session);
    const current = this.#sessions.get(session.sessionId);
    if (!current || session.revision !== current.revision + 1 || session.lastSequence !== current.lastSequence + 1) {
      throw new LingServerSignalingStoreError("conflict", "signaling frame append is stale");
    }
    const frames = this.#frames.get(frame.sessionId) ?? [];
    if (frames.some(item => item.sequence === frame.sequence)) throw new LingServerSignalingStoreError("conflict", "signaling frame sequence already exists");
    if (frames.some(item => item.fromPeerId === frame.fromPeerId && item.nonce === frame.nonce)) throw new LingServerSignalingStoreError("conflict", "signaling frame nonce already exists");
    frames.push(frame);
    this.#frames.set(frame.sessionId, frames);
    this.#sessions.set(session.sessionId, session);
  }

  listFrames(sessionId: string, afterSequence: number, limit: number): readonly LingServerSignalingFrameV1[] {
    return (this.#frames.get(sessionId) ?? []).filter(frame => frame.sequence > afterSequence).slice(0, limit + 1);
  }

  readPresence(peerId: string): LingServerSignalingPresenceV1 | undefined { return this.#presence.get(peerId); }

  writePresence(presence: LingServerSignalingPresenceV1): void {
    assertPresence(presence);
    const current = this.#presence.get(presence.peerId);
    if (current && presence.revision !== current.revision + 1) throw new LingServerSignalingStoreError("conflict", "signaling presence revision changed");
    if (!current && presence.revision !== 1) throw new LingServerSignalingStoreError("conflict", "new signaling presence must start at revision one");
    this.#presence.set(presence.peerId, presence);
  }
}

export interface LingServerSignalingManagerOptionsV1 {
  readonly serverId: string;
  readonly store?: LingServerSignalingStoreV1;
  readonly now?: () => string;
  readonly sessionIdFactory?: () => string;
}

/**
 * Durable control-plane state for SDP/ICE signaling. The manager owns peer
 * epoch, nonce and sequence fencing; native WebRTC and relay implementations
 * consume the resulting typed frames and never write the store directly.
 */
export class LingServerSignalingManager {
  readonly #serverId: string;
  readonly #now: () => string;
  readonly #sessionIdFactory: () => string;
  readonly store: LingServerSignalingStoreV1;

  constructor(options: LingServerSignalingManagerOptionsV1) {
    if (!nonEmpty(options.serverId)) throw new LingServerSignalingError("invalid_request", "server id is required");
    this.#serverId = options.serverId;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#sessionIdFactory = options.sessionIdFactory ?? (() => `signal_${randomUUID()}`);
    this.store = options.store ?? new InMemoryLingServerSignalingStore();
  }

  getSession(sessionId: string): LingServerSignalingSessionV1 | undefined {
    const session = this.store.readSession(sessionId);
    if (!session) return undefined;
    return this.expireSessionIfNeeded(session);
  }

  listPendingInvitations(from: string, fromEpoch: number, to: string, toEpoch: number) {
    const now = this.#now();
    if (this.store.listPendingInvitations) return this.store.listPendingInvitations(from, fromEpoch, to, toEpoch, now, 16);
    return this.store.listSessions().filter(session => session.initiatorPeerId === from && session.initiatorPeerEpoch === fromEpoch
      && session.responderPeerId === to && session.responderPeerEpoch === toEpoch && Date.parse(session.expiresAt) > Date.parse(now)
      && (session.state === "awaiting_offer" || session.state === "answer_pending")).slice(-16).reverse();
  }

  createSession(input: LingServerSignalingSessionInputV1): LingServerSignalingSessionV1 {
    this.assertServer(input.serverId);
    assertPeer(input.initiatorPeerId, "initiator peer id");
    assertPeer(input.responderPeerId, "responder peer id");
    if (input.initiatorPeerId === input.responderPeerId) throw new LingServerSignalingError("invalid_request", "signaling peers must be distinct");
    assertEpoch(input.initiatorPeerEpoch, "initiator peer epoch");
    assertEpoch(input.responderPeerEpoch, "responder peer epoch");
    assertNonEmpty(input.routeId, "route id");
    if (!Number.isSafeInteger(input.ttlMs) || input.ttlMs <= 0 || input.ttlMs > LING_SERVER_SIGNALING_LIMITS_V1.maxSessionTtlMs) {
      throw new LingServerSignalingError("limit_exceeded", "signaling session lifetime exceeds the server limit");
    }
    const sessionId = input.sessionId ?? this.#sessionIdFactory();
    assertNonEmpty(sessionId, "session id");
    if (this.store.readSession(sessionId)) throw new LingServerSignalingError("session_exists", "signaling session already exists");
    const createdAt = this.#now();
    const session: LingServerSignalingSessionV1 = {
      schemaVersion: "1.0",
      sessionId,
      serverId: this.#serverId,
      routeId: input.routeId,
      initiatorPeerId: input.initiatorPeerId,
      initiatorPeerEpoch: input.initiatorPeerEpoch,
      responderPeerId: input.responderPeerId,
      responderPeerEpoch: input.responderPeerEpoch,
      state: "awaiting_offer",
      createdAt,
      expiresAt: new Date(parseTimestamp(createdAt, "server clock") + input.ttlMs).toISOString(),
      revision: 1,
      lastSequence: 0,
      lastActivityAt: createdAt,
    };
    this.store.writeSession(session);
    return session;
  }

  publishFrame(input: LingServerSignalingFrameInputV1): LingServerSignalingFrameV1 {
    this.assertServer(input.serverId);
    const session = this.requireActiveSession(input.sessionId);
    if (input.serverId !== session.serverId) throw new LingServerSignalingError("peer_mismatch", "signaling frame belongs to another server");
    const expectedTarget = this.assertParticipant(session, input.fromPeerId, input.fromPeerEpoch);
    if (input.toPeerId !== expectedTarget) throw new LingServerSignalingError("target_mismatch", "signaling frame target is not the other peer");
    assertNonEmpty(input.nonce, "signaling frame nonce");
    if (!isLingServerSignalingFramePayloadV1(input.payload) || input.payload.type !== input.kind) {
      throw new LingServerSignalingError("invalid_request", "signaling frame payload does not match its kind");
    }
    const existing = this.store.readFrameByNonce(input.sessionId, input.fromPeerId, input.nonce);
    if (existing) {
      if (existing.kind !== input.kind || JSON.stringify(existing.payload) !== JSON.stringify(input.payload) || existing.toPeerId !== input.toPeerId) {
        throw new LingServerSignalingError("replay_conflict", "signaling frame nonce is bound to another payload");
      }
      return existing;
    }
    this.assertStateTransition(session, input.fromPeerId, input.kind);
    const sentAt = input.sentAt ?? this.#now();
    if (!Number.isFinite(Date.parse(sentAt))) throw new LingServerSignalingError("invalid_request", "signaling frame timestamp is invalid");
    const frame: LingServerSignalingFrameV1 = {
      schemaVersion: "1.0",
      sessionId: input.sessionId,
      serverId: this.#serverId,
      fromPeerId: input.fromPeerId,
      fromPeerEpoch: input.fromPeerEpoch,
      toPeerId: input.toPeerId,
      sequence: session.lastSequence + 1,
      nonce: input.nonce,
      sentAt,
      kind: input.kind,
      payload: input.payload,
    };
    if (!isLingServerSignalingFrameV1(frame)) throw new LingServerSignalingError("invalid_request", "signaling frame exceeds contract limits");
    const updated: LingServerSignalingSessionV1 = {
      ...session,
      state: nextState(session.state, input.kind),
      revision: session.revision + 1,
      lastSequence: frame.sequence,
      lastActivityAt: sentAt,
      ...(input.kind === "close" ? { closedAt: sentAt } : {}),
    };
    try {
      this.store.appendFrame(frame, updated);
    } catch (error) {
      if (error instanceof LingServerSignalingStoreError && error.code === "conflict") {
        throw new LingServerSignalingError("sequence_conflict", error.message);
      }
      throw error;
    }
    return frame;
  }

  readFrames(sessionId: string, afterSequence = 0, limit = 100): LingServerSignalingFramePageV1 {
    const session = this.requireActiveSession(sessionId);
    if (!Number.isSafeInteger(afterSequence) || afterSequence < 0 || !Number.isSafeInteger(limit) || limit <= 0 || limit > LING_SERVER_SIGNALING_LIMITS_V1.maxFramesPerPage) {
      throw new LingServerSignalingError("limit_exceeded", "signaling frame page is invalid");
    }
    const rows = this.store.listFrames(session.sessionId, afterSequence, limit);
    const frames = rows.slice(0, limit);
    return {
      sessionId,
      frames,
      nextSequence: frames.length > 0 ? frames[frames.length - 1]!.sequence : afterSequence,
      hasMore: rows.length > limit,
    };
  }

  updatePresence(input: LingServerSignalingPresenceInputV1): LingServerSignalingPresenceV1 {
    this.assertServer(input.serverId);
    assertPeer(input.peerId, "presence peer id");
    assertEpoch(input.peerEpoch, "presence peer epoch");
    if (!Number.isSafeInteger(input.ttlMs) || input.ttlMs <= 0 || input.ttlMs > LING_SERVER_SIGNALING_LIMITS_V1.maxPresenceTtlMs) {
      throw new LingServerSignalingError("limit_exceeded", "presence lifetime exceeds the server limit");
    }
    if (!Number.isSafeInteger(input.connectionCount) || input.connectionCount < 0) throw new LingServerSignalingError("invalid_request", "presence connection count is invalid");
    const observedAt = input.observedAt ?? this.#now();
    if (!Number.isFinite(Date.parse(observedAt))) throw new LingServerSignalingError("invalid_request", "presence timestamp is invalid");
    const previous = this.store.readPresence(input.peerId);
    if (previous) {
      if (input.peerEpoch < previous.peerEpoch) throw new LingServerSignalingError("peer_epoch_mismatch", "presence uses a stale peer epoch");
      if (input.peerEpoch === previous.peerEpoch && parseTimestamp(observedAt, "presence timestamp") < parseTimestamp(previous.observedAt, "previous presence timestamp")) {
        throw new LingServerSignalingError("presence_stale", "presence observation is older than the stored observation");
      }
    }
    const presence: LingServerSignalingPresenceV1 = {
      schemaVersion: "1.0",
      serverId: this.#serverId,
      peerId: input.peerId,
      peerEpoch: input.peerEpoch,
      state: input.state,
      observedAt,
      expiresAt: new Date(parseTimestamp(observedAt, "presence timestamp") + input.ttlMs).toISOString(),
      connectionCount: input.connectionCount,
      revision: (previous?.revision ?? 0) + 1,
    };
    this.store.writePresence(presence);
    return presence;
  }

  getPresence(peerId: string): LingServerSignalingPresenceV1 | undefined {
    const presence = this.store.readPresence(peerId);
    if (!presence) return undefined;
    if (presence.state === "offline" || parseTimestamp(presence.expiresAt, "presence expiry") > parseTimestamp(this.#now(), "server clock")) return presence;
    return this.updatePresence({
      serverId: presence.serverId,
      peerId: presence.peerId,
      peerEpoch: presence.peerEpoch,
      state: "offline",
      ttlMs: 1,
      connectionCount: 0,
    });
  }

  expireSessions(): number {
    let changed = 0;
    for (const session of this.store.listSessions()) {
      if (session.state === "closed" || session.state === "expired" || session.state === "failed") continue;
      if (parseTimestamp(session.expiresAt, "session expiry") <= parseTimestamp(this.#now(), "server clock")) {
        this.expireSessionIfNeeded(session);
        changed += 1;
      }
    }
    return changed;
  }

  closeSessionsForPeer(peerId: string): readonly LingServerSignalingSessionV1[] {
    assertPeer(peerId, "peer id");
    const closed: LingServerSignalingSessionV1[] = [];
    for (const session of this.store.listSessions()) {
      if (["closed", "expired", "failed"].includes(session.state)
        || session.initiatorPeerId !== peerId && session.responderPeerId !== peerId) continue;
      const next: LingServerSignalingSessionV1 = {
        ...session,
        state: "closed",
        revision: session.revision + 1,
        lastActivityAt: this.#now(),
        closedAt: this.#now(),
      };
      this.store.writeSession(next);
      closed.push(next);
    }
    return closed;
  }

  private requireActiveSession(sessionId: string): LingServerSignalingSessionV1 {
    const session = this.store.readSession(sessionId);
    if (!session) throw new LingServerSignalingError("session_missing", "signaling session is missing");
    const current = this.expireSessionIfNeeded(session);
    if (["closed", "expired", "failed"].includes(current.state)) {
      throw new LingServerSignalingError(current.state === "expired" ? "session_expired" : "invalid_state", "signaling session is not active");
    }
    return current;
  }

  private expireSessionIfNeeded(session: LingServerSignalingSessionV1): LingServerSignalingSessionV1 {
    if (["closed", "expired", "failed"].includes(session.state)) return session;
    if (parseTimestamp(session.expiresAt, "session expiry") > parseTimestamp(this.#now(), "server clock")) return session;
    const expired: LingServerSignalingSessionV1 = {
      ...session,
      state: "expired",
      revision: session.revision + 1,
      lastActivityAt: this.#now(),
      closedAt: this.#now(),
    };
    try {
      this.store.writeSession(expired);
      return expired;
    } catch (error) {
      if (error instanceof LingServerSignalingStoreError && error.code === "conflict") return this.store.readSession(session.sessionId) ?? expired;
      throw error;
    }
  }

  private assertParticipant(session: LingServerSignalingSessionV1, peerId: string, peerEpoch: number): string {
    if (peerId === session.initiatorPeerId) {
      if (peerEpoch !== session.initiatorPeerEpoch) throw new LingServerSignalingError("peer_epoch_mismatch", "initiator peer epoch is stale");
      return session.responderPeerId;
    }
    if (peerId === session.responderPeerId) {
      if (peerEpoch !== session.responderPeerEpoch) throw new LingServerSignalingError("peer_epoch_mismatch", "responder peer epoch is stale");
      return session.initiatorPeerId;
    }
    throw new LingServerSignalingError("peer_mismatch", "peer is not a member of the signaling session");
  }

  private assertStateTransition(session: LingServerSignalingSessionV1, peerId: string, kind: LingServerSignalingFrameV1["kind"]): void {
    if (kind === "offer" && (session.state !== "awaiting_offer" || peerId !== session.initiatorPeerId)) throw new LingServerSignalingError("invalid_state", "offer is not allowed in the current signaling state");
    if (kind === "answer" && (session.state !== "answer_pending" || peerId !== session.responderPeerId)) throw new LingServerSignalingError("invalid_state", "answer is not allowed in the current signaling state");
    if (kind !== "offer" && kind !== "answer" && ["awaiting_offer", "answer_pending", "connected"].includes(session.state) === false) throw new LingServerSignalingError("invalid_state", "signaling frame is not allowed in the current state");
  }

  private assertServer(serverId: string): void {
    if (serverId !== this.#serverId) throw new LingServerSignalingError("peer_mismatch", "signaling request belongs to another server");
  }
}

function nextState(state: LingServerSignalingSessionStateV1, kind: LingServerSignalingFrameV1["kind"]): LingServerSignalingSessionStateV1 {
  if (kind === "offer") return "answer_pending";
  if (kind === "answer") return "connected";
  if (kind === "close") return "closed";
  return state;
}

function assertSession(session: LingServerSignalingSessionV1): void {
  if (!isLingServerSignalingSessionV1(session)) throw new LingServerSignalingStoreError("invalid_record", "signaling session is invalid");
}

function assertFrame(frame: LingServerSignalingFrameV1): void {
  if (!isLingServerSignalingFrameV1(frame)) throw new LingServerSignalingStoreError("invalid_record", "signaling frame is invalid");
}

function assertPresence(presence: LingServerSignalingPresenceV1): void {
  if (!isLingServerSignalingPresenceV1(presence)) throw new LingServerSignalingStoreError("invalid_record", "signaling presence is invalid");
}

function assertNonEmpty(value: string, label: string): void {
  if (!nonEmpty(value)) throw new LingServerSignalingError("invalid_request", `${label} is required`);
}

function assertPeer(value: string, label: string): void { assertNonEmpty(value, label); }

function assertEpoch(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 1) throw new LingServerSignalingError("invalid_request", `${label} is invalid`);
}

function nonEmpty(value: unknown): value is string { return typeof value === "string" && value.length > 0 && value.length <= 512; }

function parseTimestamp(value: string, label: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new LingServerSignalingError("invalid_request", `${label} is invalid`);
  return parsed;
}
