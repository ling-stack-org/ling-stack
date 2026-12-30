import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import type {
  LingServerPeerEnrollmentV1,
  LingServerPeerRevocationV1,
  LingServerResumeReceiptV1,
  LingServerRouteLeaseV1,
} from "@ling-stack/contracts";
import {
  LingServerConnectivityError,
  type LingServerConnectivityStoreV1,
  type LingServerResumeReplayV1,
} from "../../ling-server-connectivity.js";

export interface SqliteLingServerConnectivityStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

export class SqliteLingServerConnectivityStoreError extends Error {
  constructor(readonly code: "invalid_record" | "invalid_storage", message: string) {
    super(message);
    this.name = "SqliteLingServerConnectivityStoreError";
  }
}

type Row = Record<string, SQLOutputValue>;
type PeerState = { readonly enrollment: LingServerPeerEnrollmentV1; readonly status: "active" | "revoked" };

/** Durable self-hosted control-plane state; private keys stay outside this store. */
export class SqliteLingServerConnectivityStore implements LingServerConnectivityStoreV1 {
  readonly database: DatabaseSync;

  constructor(options: SqliteLingServerConnectivityStoreOptions = {}) {
    if (options.database) {
      this.database = options.database;
    } else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS ling_server_used_grants (
        grant_id TEXT PRIMARY KEY NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ling_server_peers (
        peer_id TEXT PRIMARY KEY NOT NULL,
        status TEXT NOT NULL,
        peer_epoch INTEGER NOT NULL,
        enrollment_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ling_server_revocations (
        peer_id TEXT PRIMARY KEY NOT NULL,
        revocation_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ling_server_routes (
        route_id TEXT PRIMARY KEY NOT NULL,
        peer_id TEXT NOT NULL,
        peer_epoch INTEGER NOT NULL,
        expires_at TEXT NOT NULL,
        route_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ling_server_routes_peer ON ling_server_routes(peer_id, peer_epoch, expires_at);
      CREATE TABLE IF NOT EXISTS ling_server_resume_replays (
        replay_key TEXT PRIMARY KEY NOT NULL,
        request_digest TEXT NOT NULL,
        receipt_json TEXT NOT NULL
      );
    `);
  }

  commitEnrollment(grantId: string, enrollment: LingServerPeerEnrollmentV1): void {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      if (this.hasUsedGrant(grantId)) throw new LingServerConnectivityError("grant_replayed", "Enrollment grant already consumed");
      const previous = this.readPeer(enrollment.peerId);
      if (previous?.status === "active") throw new LingServerConnectivityError("peer_already_enrolled", "Peer is already enrolled");
      if (enrollment.peerEpoch !== (previous?.enrollment.peerEpoch ?? 0) + 1) throw new LingServerConnectivityError("epoch_mismatch", "Peer enrollment epoch changed");
      this.markGrantUsed(grantId);
      this.writePeer({ enrollment, status: "active" });
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  hasUsedGrant(grantId: string): boolean {
    return Boolean(this.database.prepare("SELECT 1 FROM ling_server_used_grants WHERE grant_id=?").get(grantId));
  }

  markGrantUsed(grantId: string): void {
    if (!nonEmpty(grantId)) throw new SqliteLingServerConnectivityStoreError("invalid_record", "grant id is required");
    this.database.prepare("INSERT OR IGNORE INTO ling_server_used_grants(grant_id) VALUES(?)").run(grantId);
  }

  readPeer(peerId: string): PeerState | undefined {
    const row = this.database.prepare("SELECT status,enrollment_json FROM ling_server_peers WHERE peer_id=?").get(peerId) as Row | undefined;
    if (!row) return undefined;
    const enrollment = parseEnrollment(row.enrollment_json);
    const status = row.status;
    if (status !== "active" && status !== "revoked") throw new SqliteLingServerConnectivityStoreError("invalid_storage", "stored peer status is invalid");
    return { enrollment, status };
  }

  listPeers(): readonly LingServerPeerEnrollmentV1[] {
    return (this.database.prepare("SELECT enrollment_json FROM ling_server_peers ORDER BY peer_id").all() as Row[])
      .map(row => parseEnrollment(row.enrollment_json));
  }

  writePeer(peer: PeerState): void {
    assertEnrollment(peer.enrollment);
    if (peer.status !== "active" && peer.status !== "revoked") throw new SqliteLingServerConnectivityStoreError("invalid_record", "peer status is invalid");
    this.database.prepare(`
      INSERT INTO ling_server_peers(peer_id,status,peer_epoch,enrollment_json)
      VALUES(?,?,?,?)
      ON CONFLICT(peer_id) DO UPDATE SET
        status=excluded.status,
        peer_epoch=excluded.peer_epoch,
        enrollment_json=excluded.enrollment_json
    `).run(peer.enrollment.peerId, peer.status, peer.enrollment.peerEpoch, JSON.stringify(peer.enrollment));
  }

  readRevocation(peerId: string): LingServerPeerRevocationV1 | undefined {
    const row = this.database.prepare("SELECT revocation_json FROM ling_server_revocations WHERE peer_id=?").get(peerId) as Row | undefined;
    return row ? parseRevocation(row.revocation_json) : undefined;
  }

  writeRevocation(revocation: LingServerPeerRevocationV1): void {
    assertRevocation(revocation);
    this.database.prepare("INSERT INTO ling_server_revocations(peer_id,revocation_json) VALUES(?,?) ON CONFLICT(peer_id) DO UPDATE SET revocation_json=excluded.revocation_json")
      .run(revocation.peerId, JSON.stringify(revocation));
  }

  readRoute(routeId: string): LingServerRouteLeaseV1 | undefined {
    const row = this.database.prepare("SELECT route_json FROM ling_server_routes WHERE route_id=?").get(routeId) as Row | undefined;
    return row ? parseRoute(row.route_json) : undefined;
  }

  writeRoute(route: LingServerRouteLeaseV1): void {
    assertRoute(route);
    this.database.prepare(`
      INSERT INTO ling_server_routes(route_id,peer_id,peer_epoch,expires_at,route_json)
      VALUES(?,?,?,?,?)
      ON CONFLICT(route_id) DO UPDATE SET
        peer_id=excluded.peer_id,
        peer_epoch=excluded.peer_epoch,
        expires_at=excluded.expires_at,
        route_json=excluded.route_json
    `).run(route.routeId, route.peerId, route.peerEpoch, route.expiresAt, JSON.stringify(route));
  }

  readResumeReplay(replayKey: string): LingServerResumeReplayV1 | undefined {
    const row = this.database.prepare("SELECT request_digest,receipt_json FROM ling_server_resume_replays WHERE replay_key=?").get(replayKey) as Row | undefined;
    if (!row) return undefined;
    const requestDigest = row.request_digest;
    if (typeof requestDigest !== "string" || !nonEmpty(requestDigest)) throw new SqliteLingServerConnectivityStoreError("invalid_storage", "stored resume digest is invalid");
    return { requestDigest, receipt: parseReceipt(row.receipt_json) };
  }

  writeResumeReplay(replayKey: string, replay: LingServerResumeReplayV1): void {
    if (!nonEmpty(replayKey) || !nonEmpty(replay.requestDigest)) throw new SqliteLingServerConnectivityStoreError("invalid_record", "resume replay identity is invalid");
    assertReceipt(replay.receipt);
    this.database.prepare(`
      INSERT INTO ling_server_resume_replays(replay_key,request_digest,receipt_json)
      VALUES(?,?,?)
      ON CONFLICT(replay_key) DO UPDATE SET
        request_digest=excluded.request_digest,
        receipt_json=excluded.receipt_json
    `).run(replayKey, replay.requestDigest, JSON.stringify(replay.receipt));
  }

  close(): void {
    this.database.close();
  }
}

function parseEnrollment(raw: SQLOutputValue): LingServerPeerEnrollmentV1 {
  const value = parseJson(raw, "peer enrollment");
  assertEnrollment(value as LingServerPeerEnrollmentV1);
  return value as LingServerPeerEnrollmentV1;
}

function parseRevocation(raw: SQLOutputValue): LingServerPeerRevocationV1 {
  const value = parseJson(raw, "peer revocation");
  assertRevocation(value as LingServerPeerRevocationV1);
  return value as LingServerPeerRevocationV1;
}

function parseRoute(raw: SQLOutputValue): LingServerRouteLeaseV1 {
  const value = parseJson(raw, "route lease");
  assertRoute(value as LingServerRouteLeaseV1);
  return value as LingServerRouteLeaseV1;
}

function parseReceipt(raw: SQLOutputValue): LingServerResumeReceiptV1 {
  const value = parseJson(raw, "resume receipt");
  assertReceipt(value as LingServerResumeReceiptV1);
  return value as LingServerResumeReceiptV1;
}

function parseJson(raw: SQLOutputValue, label: string): unknown {
  if (typeof raw !== "string") throw new SqliteLingServerConnectivityStoreError("invalid_storage", `stored ${label} is not JSON`);
  try {
    return JSON.parse(raw);
  } catch {
    throw new SqliteLingServerConnectivityStoreError("invalid_storage", `stored ${label} contains invalid JSON`);
  }
}

function assertEnrollment(value: LingServerPeerEnrollmentV1): void {
  if (!value || value.version !== 1 || !nonEmpty(value.serverId) || !nonEmpty(value.peerId) || !nonEmpty(value.installationId)
    || !nonEmpty(value.peerKind) || !Number.isSafeInteger(value.peerEpoch) || value.peerEpoch < 1 || !nonEmpty(value.publicKeyFingerprint)
    || !nonEmpty(value.enrolledAt) || !Number.isSafeInteger(value.serverIdentityEpoch) || value.serverIdentityEpoch < 1 || !nonEmpty(value.serverSignature)) {
    throw new SqliteLingServerConnectivityStoreError("invalid_record", "peer enrollment is invalid");
  }
}

function assertRevocation(value: LingServerPeerRevocationV1): void {
  if (!value || value.version !== 1 || !nonEmpty(value.serverId) || !nonEmpty(value.peerId) || !nonEmpty(value.revokedAt)
    || !Number.isSafeInteger(value.revocationEpoch) || value.revocationEpoch < 1 || !nonEmpty(value.reason) || !nonEmpty(value.serverSignature)) {
    throw new SqliteLingServerConnectivityStoreError("invalid_record", "peer revocation is invalid");
  }
}

function assertRoute(value: LingServerRouteLeaseV1): void {
  if (!value || value.version !== 1 || !nonEmpty(value.serverId) || !nonEmpty(value.routeId) || !nonEmpty(value.peerId)
    || !Number.isSafeInteger(value.peerEpoch) || value.peerEpoch < 1 || !nonEmpty(value.kind) || !nonEmpty(value.issuedAt)
    || !nonEmpty(value.expiresAt) || !nonEmpty(value.routeMetadataDigest) || !nonEmpty(value.serverSignature)) {
    throw new SqliteLingServerConnectivityStoreError("invalid_record", "route lease is invalid");
  }
}

function assertReceipt(value: LingServerResumeReceiptV1): void {
  if (!value || value.version !== 1 || !nonEmpty(value.serverId) || !nonEmpty(value.peerId) || !Number.isSafeInteger(value.peerEpoch)
    || value.peerEpoch < 1 || value.accepted !== true || !Array.isArray(value.cursors) || !nonEmpty(value.generatedAt) || !nonEmpty(value.serverSignature)) {
    throw new SqliteLingServerConnectivityStoreError("invalid_record", "resume receipt is invalid");
  }
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
