import { randomUUID } from "node:crypto";

import {
  LING_SERVER_CONNECTIVITY_LIMITS,
  LING_SERVER_PEER_KINDS,
  LING_SERVER_REVOCATION_REASONS,
  LING_SERVER_ROUTE_KINDS,
  type LingServerEnrollmentGrantV1,
  type LingServerIdentityV1,
  type LingServerPeerEnrollmentV1,
  type LingServerPeerKindV1,
  type LingServerPeerRevocationV1,
  type LingServerResumeCursorV1,
  type LingServerResumeReceiptV1,
  type LingServerResumeRequestV1,
  type LingServerRouteKindV1,
  type LingServerRouteLeaseV1,
  type RemoteP256PublicJwkV1,
} from "@ling-stack/contracts";

export type LingServerConnectivitySignatureKindV1 =
  | "peer_enrollment"
  | "route_lease"
  | "peer_revocation"
  | "resume_receipt";

/**
 * The server owns the signing key.  The manager deliberately receives a
 * signer instead of a private key so key storage stays with the server's
 * keychain or HSM boundary.
 */
export interface LingServerConnectivitySignerV1 {
  sign(kind: LingServerConnectivitySignatureKindV1, unsigned: Readonly<Record<string, unknown>>): string;
}

export interface LingServerPeerEnrollmentInputV1 {
  readonly grant: LingServerEnrollmentGrantV1;
  readonly peerId?: string;
  readonly peerKind: LingServerPeerKindV1;
  readonly publicKeyJwk: RemoteP256PublicJwkV1;
  readonly publicKeyFingerprint: string;
}

export interface LingServerRouteLeaseInputV1 {
  readonly peerId: string;
  readonly kind: LingServerRouteKindV1;
  readonly routeMetadataDigest: string;
  readonly ttlMs: number;
}

export interface LingServerRelayCredentialIssuerV1 {
  issue(input: {
    readonly peerId: string;
    readonly peerEpoch: number;
    readonly routeId: string;
    readonly expiresAt: string;
  }): string;
}

export type LingServerConnectivityErrorCodeV1 =
  | "invalid_request"
  | "grant_expired"
  | "grant_replayed"
  | "peer_already_enrolled"
  | "peer_missing"
  | "peer_revoked"
  | "epoch_mismatch"
  | "route_expired"
  | "relay_unavailable"
  | "resume_replayed"
  | "resume_conflict"
  | "limit_exceeded";

export class LingServerConnectivityError extends Error {
  constructor(readonly code: LingServerConnectivityErrorCodeV1, message: string) {
    super(message);
    this.name = "LingServerConnectivityError";
  }
}

interface PeerStateV1 {
  readonly enrollment: LingServerPeerEnrollmentV1;
  readonly status: "active" | "revoked";
}

export interface LingServerResumeReplayV1 {
  readonly requestDigest: string;
  readonly receipt: LingServerResumeReceiptV1;
}

export interface LingServerConnectivityStoreV1 {
  commitEnrollment?(grantId: string, enrollment: LingServerPeerEnrollmentV1): void;
  hasUsedGrant(grantId: string): boolean;
  markGrantUsed(grantId: string): void;
  readPeer(peerId: string): { readonly enrollment: LingServerPeerEnrollmentV1; readonly status: "active" | "revoked" } | undefined;
  listPeers(): readonly LingServerPeerEnrollmentV1[];
  writePeer(peer: { readonly enrollment: LingServerPeerEnrollmentV1; readonly status: "active" | "revoked" }): void;
  readRevocation(peerId: string): LingServerPeerRevocationV1 | undefined;
  writeRevocation(revocation: LingServerPeerRevocationV1): void;
  readRoute(routeId: string): LingServerRouteLeaseV1 | undefined;
  writeRoute(route: LingServerRouteLeaseV1): void;
  readResumeReplay(replayKey: string): LingServerResumeReplayV1 | undefined;
  writeResumeReplay(replayKey: string, replay: LingServerResumeReplayV1): void;
}

export class InMemoryLingServerConnectivityStore implements LingServerConnectivityStoreV1 {
  readonly #usedGrants = new Set<string>();
  readonly #peers = new Map<string, PeerStateV1>();
  readonly #revocations = new Map<string, LingServerPeerRevocationV1>();
  readonly #routes = new Map<string, LingServerRouteLeaseV1>();
  readonly #resumeReplays = new Map<string, LingServerResumeReplayV1>();

  hasUsedGrant(grantId: string): boolean { return this.#usedGrants.has(grantId); }
  markGrantUsed(grantId: string): void { this.#usedGrants.add(grantId); }
  readPeer(peerId: string): PeerStateV1 | undefined { return this.#peers.get(peerId); }
  listPeers(): readonly LingServerPeerEnrollmentV1[] { return [...this.#peers.values()].map(item => item.enrollment); }
  writePeer(peer: PeerStateV1): void { this.#peers.set(peer.enrollment.peerId, peer); }
  readRevocation(peerId: string): LingServerPeerRevocationV1 | undefined { return this.#revocations.get(peerId); }
  writeRevocation(revocation: LingServerPeerRevocationV1): void { this.#revocations.set(revocation.peerId, revocation); }
  readRoute(routeId: string): LingServerRouteLeaseV1 | undefined { return this.#routes.get(routeId); }
  writeRoute(route: LingServerRouteLeaseV1): void { this.#routes.set(route.routeId, route); }
  readResumeReplay(replayKey: string): LingServerResumeReplayV1 | undefined { return this.#resumeReplays.get(replayKey); }
  writeResumeReplay(replayKey: string, replay: LingServerResumeReplayV1): void { this.#resumeReplays.set(replayKey, replay); }
}

export interface LingServerConnectivityManagerOptionsV1 {
  readonly identity: LingServerIdentityV1;
  readonly signer: LingServerConnectivitySignerV1;
  readonly relayCredentialIssuer?: LingServerRelayCredentialIssuerV1;
  readonly store?: LingServerConnectivityStoreV1;
  readonly now?: () => string;
}

export type LingServerPeerRevocationListenerV1 = (revocation: LingServerPeerRevocationV1) => void;

/**
 * Server-side enrollment, route-lease and resume state machine.
 *
 * This is the control-plane boundary used by HTTP/WSS/WebRTC adapters.  It
 * keeps peer epochs and replay receipts in one place; the store may be in-memory
 * for fixtures or durable for a self-hosted server without changing the wire contracts.
 */
export class LingServerConnectivityManager {
  readonly #identity: LingServerIdentityV1;
  readonly #signer: LingServerConnectivitySignerV1;
  readonly #relayCredentialIssuer?: LingServerRelayCredentialIssuerV1;
  readonly #now: () => string;
  readonly #revocationListeners = new Set<LingServerPeerRevocationListenerV1>();
  readonly store: LingServerConnectivityStoreV1;

  constructor(options: LingServerConnectivityManagerOptionsV1) {
    this.#identity = options.identity;
    this.#signer = options.signer;
    this.#relayCredentialIssuer = options.relayCredentialIssuer;
    this.store = options.store ?? new InMemoryLingServerConnectivityStore();
    this.#now = options.now ?? (() => new Date().toISOString());
    assertNonEmpty(this.#identity.serverId, "server identity serverId");
    assertNonEmpty(this.#identity.origin, "server identity origin");
    if (this.#identity.identityEpoch < 1 || !Number.isSafeInteger(this.#identity.identityEpoch)) {
      throw new LingServerConnectivityError("invalid_request", "server identity epoch is invalid");
    }
  }

  get identity(): LingServerIdentityV1 {
    return this.#identity;
  }

  onPeerRevoked(listener: LingServerPeerRevocationListenerV1): () => void {
    this.#revocationListeners.add(listener);
    return () => this.#revocationListeners.delete(listener);
  }

  getPeer(peerId: string): LingServerPeerEnrollmentV1 | undefined {
    return this.store.readPeer(peerId)?.enrollment;
  }

  getRevocation(peerId: string): LingServerPeerRevocationV1 | undefined {
    const revocation = this.store.readRevocation(peerId);
    const peer = this.store.readPeer(peerId);
    if (!revocation || !peer || revocation.revocationEpoch > peer.enrollment.peerEpoch) return revocation;
    return undefined;
  }

  getRoute(routeId: string): LingServerRouteLeaseV1 | undefined {
    return this.store.readRoute(routeId);
  }

  requireActiveRoute(routeId: string): LingServerRouteLeaseV1 {
    const route = this.store.readRoute(routeId);
    if (!route) throw new LingServerConnectivityError("invalid_request", "route lease is missing");
    const peer = this.requireActivePeer(route.peerId);
    if (peer.enrollment.peerEpoch !== route.peerEpoch) {
      throw new LingServerConnectivityError("epoch_mismatch", "route lease uses a stale peer epoch");
    }
    if (parseTimestamp(route.expiresAt, "route expiry") <= parseTimestamp(this.#now(), "server clock")) {
      throw new LingServerConnectivityError("route_expired", "route lease has expired");
    }
    return route;
  }

  listPeers(): readonly LingServerPeerEnrollmentV1[] {
    return this.store.listPeers();
  }

  enrollPeer(input: LingServerPeerEnrollmentInputV1): LingServerPeerEnrollmentV1 {
    const grant = input.grant;
    if (grant.version !== 1 || grant.serverId !== this.#identity.serverId) {
      throw new LingServerConnectivityError("invalid_request", "enrollment grant is for another server");
    }
    assertNonEmpty(grant.grantId, "enrollment grant id");
    assertNonEmpty(grant.installationId, "enrollment installation id");
    const issuedAtMs = parseTimestamp(grant.issuedAt, "grant issuedAt");
    const expiresAtMs = parseTimestamp(grant.expiresAt, "grant expiresAt");
    const nowMs = parseTimestamp(this.#now(), "server clock");
    if (expiresAtMs <= issuedAtMs || expiresAtMs <= nowMs) {
      throw new LingServerConnectivityError("grant_expired", "enrollment grant has expired");
    }
    if (expiresAtMs - issuedAtMs > LING_SERVER_CONNECTIVITY_LIMITS.maxEnrollmentLifetimeMs) {
      throw new LingServerConnectivityError("invalid_request", "enrollment grant lifetime exceeds the server limit");
    }
    if (this.store.hasUsedGrant(grant.grantId)) {
      throw new LingServerConnectivityError("grant_replayed", "enrollment grant has already been consumed");
    }
    if (!LING_SERVER_PEER_KINDS.includes(input.peerKind)) {
      throw new LingServerConnectivityError("invalid_request", "peer kind is unsupported");
    }
    assertNonEmpty(input.publicKeyFingerprint, "peer public-key fingerprint");
    const peerId = input.peerId ?? `peer_${randomUUID()}`;
    assertNonEmpty(peerId, "peer id");
    const previous = this.store.readPeer(peerId);
    if (previous?.status === "active") {
      throw new LingServerConnectivityError("peer_already_enrolled", "peer is already active");
    }
    const peerEpoch = (previous?.enrollment.peerEpoch ?? 0) + 1;
    const unsigned: Omit<LingServerPeerEnrollmentV1, "serverSignature"> = {
      version: 1,
      serverId: this.#identity.serverId,
      peerId,
      peerKind: input.peerKind,
      installationId: grant.installationId,
      peerEpoch,
      publicKeyJwk: input.publicKeyJwk,
      publicKeyFingerprint: input.publicKeyFingerprint,
      enrolledAt: this.#now(),
      serverIdentityEpoch: this.#identity.identityEpoch,
    };
    const enrollment: LingServerPeerEnrollmentV1 = {
      ...unsigned,
      serverSignature: this.sign("peer_enrollment", unsigned),
    };
    if (this.store.commitEnrollment) {
      this.store.commitEnrollment(grant.grantId, enrollment);
    } else {
      this.store.markGrantUsed(grant.grantId);
      this.store.writePeer({ enrollment, status: "active" });
    }
    return enrollment;
  }

  issueRouteLease(input: LingServerRouteLeaseInputV1): LingServerRouteLeaseV1 {
    if (!LING_SERVER_ROUTE_KINDS.includes(input.kind)) {
      throw new LingServerConnectivityError("invalid_request", "route kind is unsupported");
    }
    const peer = this.requireActivePeer(input.peerId);
    if (!Number.isSafeInteger(input.ttlMs) || input.ttlMs <= 0 || input.ttlMs > LING_SERVER_CONNECTIVITY_LIMITS.maxRouteLeaseLifetimeMs) {
      throw new LingServerConnectivityError("limit_exceeded", "route lease lifetime exceeds the server limit");
    }
    assertNonEmpty(input.routeMetadataDigest, "route metadata digest");
    if (byteLength(input.routeMetadataDigest) > LING_SERVER_CONNECTIVITY_LIMITS.maxRouteMetadataBytes) {
      throw new LingServerConnectivityError("limit_exceeded", "route metadata digest exceeds the server limit");
    }
    const issuedAt = this.#now();
    const expiresAt = new Date(parseTimestamp(issuedAt, "server clock") + input.ttlMs).toISOString();
    const routeId = `route_${randomUUID()}`;
    const unsigned: Omit<LingServerRouteLeaseV1, "serverSignature"> = {
      version: 1,
      serverId: this.#identity.serverId,
      routeId,
      peerId: peer.enrollment.peerId,
      peerEpoch: peer.enrollment.peerEpoch,
      kind: input.kind,
      issuedAt,
      expiresAt,
      routeMetadataDigest: input.routeMetadataDigest,
      ...(input.kind === "relay" ? {
        relayCredential: this.issueRelayCredential(peer.enrollment.peerId, peer.enrollment.peerEpoch, routeId, expiresAt),
      } : {}),
    };
    const lease: LingServerRouteLeaseV1 = {
      ...unsigned,
      serverSignature: this.sign("route_lease", unsigned),
    };
    this.store.writeRoute(lease);
    return lease;
  }

  revokePeer(peerId: string, reason: LingServerPeerRevocationV1["reason"]): LingServerPeerRevocationV1 {
    if (!LING_SERVER_REVOCATION_REASONS.includes(reason)) {
      throw new LingServerConnectivityError("invalid_request", "revocation reason is unsupported");
    }
    const current = this.store.readPeer(peerId);
    if (!current) throw new LingServerConnectivityError("peer_missing", "peer is not enrolled");
    const previous = this.store.readRevocation(peerId);
    if (previous && previous.revocationEpoch > current.enrollment.peerEpoch) {
      if (previous.reason !== reason) throw new LingServerConnectivityError("resume_conflict", "peer has already been revoked for another reason");
      return previous;
    }
    const unsigned: Omit<LingServerPeerRevocationV1, "serverSignature"> = {
      version: 1,
      serverId: this.#identity.serverId,
      peerId,
      revokedAt: this.#now(),
      revocationEpoch: current.enrollment.peerEpoch + 1,
      reason,
    };
    const revocation: LingServerPeerRevocationV1 = {
      ...unsigned,
      serverSignature: this.sign("peer_revocation", unsigned),
    };
    this.store.writeRevocation(revocation);
    this.store.writePeer({ ...current, status: "revoked" });
    for (const listener of this.#revocationListeners) listener(revocation);
    return revocation;
  }

  resume(request: LingServerResumeRequestV1): LingServerResumeReceiptV1 {
    if (request.version !== 1 || request.serverId !== this.#identity.serverId) {
      throw new LingServerConnectivityError("invalid_request", "resume request is for another server");
    }
    const peer = this.requireActivePeer(request.peerId);
    if (request.peerEpoch !== peer.enrollment.peerEpoch) {
      throw new LingServerConnectivityError("epoch_mismatch", "resume request uses a stale peer epoch");
    }
    assertNonEmpty(request.requestNonce, "resume request nonce");
    if (request.cursors.length > LING_SERVER_CONNECTIVITY_LIMITS.maxResumeCursors) {
      throw new LingServerConnectivityError("limit_exceeded", "resume cursor count exceeds the server limit");
    }
    const streamIds = new Set<string>();
    for (const cursor of request.cursors) {
      assertNonEmpty(cursor.streamId, "resume stream id");
      assertNonEmpty(cursor.snapshotId, "resume snapshot id");
      if (!Number.isSafeInteger(cursor.lastAckServerSeq) || cursor.lastAckServerSeq < 0 || cursor.hasMaterializedSnapshot !== true) {
        throw new LingServerConnectivityError("invalid_request", "resume cursor is invalid");
      }
      if (streamIds.has(cursor.streamId)) throw new LingServerConnectivityError("invalid_request", "resume stream ids must be unique");
      streamIds.add(cursor.streamId);
    }
    const requestDigest = stableStringify(request);
    const replayKey = `${request.peerId}:${request.requestNonce}`;
    const previous = this.store.readResumeReplay(replayKey);
    if (previous) {
      if (previous.requestDigest !== requestDigest) throw new LingServerConnectivityError("resume_conflict", "resume nonce is bound to another request");
      return previous.receipt;
    }
    const unsigned: Omit<LingServerResumeReceiptV1, "serverSignature"> = {
      version: 1,
      serverId: this.#identity.serverId,
      peerId: peer.enrollment.peerId,
      peerEpoch: peer.enrollment.peerEpoch,
      accepted: true,
      ...(request.receiptBinding === "request_nonce" ? { requestNonce: request.requestNonce } : {}),
      cursors: request.cursors,
      generatedAt: this.#now(),
    };
    const receipt: LingServerResumeReceiptV1 = {
      ...unsigned,
      serverSignature: this.sign("resume_receipt", unsigned),
    };
    this.store.writeResumeReplay(replayKey, { requestDigest, receipt });
    return receipt;
  }

  private requireActivePeer(peerId: string): PeerStateV1 {
    const peer = this.store.readPeer(peerId);
    if (!peer) throw new LingServerConnectivityError("peer_missing", "peer is not enrolled");
    const revocation = this.store.readRevocation(peerId);
    if (peer.status !== "active" || (revocation !== undefined && revocation.revocationEpoch > peer.enrollment.peerEpoch)) {
      throw new LingServerConnectivityError("peer_revoked", "peer has been revoked");
    }
    return peer;
  }

  private issueRelayCredential(peerId: string, peerEpoch: number, routeId: string, expiresAt: string): string {
    if (!this.#relayCredentialIssuer) throw new LingServerConnectivityError("relay_unavailable", "relay credential issuer is not configured");
    const credential = this.#relayCredentialIssuer.issue({ peerId, peerEpoch, routeId, expiresAt });
    assertNonEmpty(credential, "relay credential");
    if (byteLength(credential) > LING_SERVER_CONNECTIVITY_LIMITS.maxRelayCredentialBytes) {
      throw new LingServerConnectivityError("limit_exceeded", "relay credential exceeds the server limit");
    }
    return credential;
  }

  private sign(kind: LingServerConnectivitySignatureKindV1, unsigned: Readonly<Record<string, unknown>>): string {
    const signature = this.#signer.sign(kind, unsigned);
    assertNonEmpty(signature, `${kind} signature`);
    return signature;
  }
}

function assertNonEmpty(value: string, label: string): void {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new LingServerConnectivityError("invalid_request", `${label} is required`);
  }
}

function parseTimestamp(value: string, label: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new LingServerConnectivityError("invalid_request", `${label} is invalid`);
  return parsed;
}

function byteLength(value: string): number {
  return Buffer.byteLength(value, "utf8");
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
