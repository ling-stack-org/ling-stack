import { createHash, webcrypto } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { LingServerConnectivityManager } from "@ling-stack/core";
import type { LingServerPeerEnrollmentV1, LingServerRouteLeaseV1, LingServerSignalingSessionV1 } from "@ling-stack/contracts";
import {
  lingServerPeerEnrollmentSigningBytes, turnWebRtcRouteMetadataDigestV1,
  validateReceiptSharingConfiguration, verifyLingServerEs256,
} from "@ling-stack/remote-protocol";
import { readPrivateDeviceFile } from "../device-support/private-device-file.js";

export class TurnCredentialError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

function endpoint(enrollment: LingServerPeerEnrollmentV1) {
  return [enrollment.peerId, enrollment.peerEpoch, enrollment.publicKeyFingerprint];
}

function pairKey(first: LingServerPeerEnrollmentV1, second: LingServerPeerEnrollmentV1) {
  return JSON.stringify(first.peerKind === "pc" ? [endpoint(first), endpoint(second)] : [endpoint(second), endpoint(first)]);
}

async function importTurnSigningKey(path: string) {
  const secret = readPrivateDeviceFile(path, 1024).trim();
  if (!/^[A-Za-z0-9_+/=-]{32,256}$/.test(secret)) throw new Error("Invalid TURN shared secret file.");
  // coturn REST requires HMAC-SHA1 over the expiry-prefixed username. Restrict
  // this key to signing that wire format and keep it non-extractable.
  const bytes = Buffer.from(secret, "utf8");
  try {
    return await webcrypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  } finally {
    bytes.fill(0);
  }
}

/** Issues coturn REST credentials to both members of an explicitly enrolled pair. */
export async function loadTurnCredentialIssuer(path: string, manager: LingServerConnectivityManager, db: DatabaseSync) {
  const raw = JSON.parse(readPrivateDeviceFile(path, 64 * 1024));
  if (!raw || typeof raw !== "object" || Array.isArray(raw) ||
    Object.keys(raw).some(k => !["urls", "secretFile", "pairFiles", "maxActiveRoutesPerPeer"].includes(k))
    || typeof raw.secretFile !== "string" || !Array.isArray(raw.pairFiles) || !raw.pairFiles.length || raw.pairFiles.length > 128
    || !raw.pairFiles.every((entry: unknown) => typeof entry === "string")
    || !Number.isSafeInteger(raw.maxActiveRoutesPerPeer) || raw.maxActiveRoutesPerPeer < 1 || raw.maxActiveRoutesPerPeer > 64) {
    throw new Error("Invalid TURN configuration or per-peer active route limit.");
  }
  const urls = raw.urls as string[];
  const metadata = turnWebRtcRouteMetadataDigestV1(urls);
  const signingKey = await importTurnSigningKey(raw.secretFile);
  const pairs = new Set<string>();
  for (const pairPath of raw.pairFiles as string[]) {
    const selection = validateReceiptSharingConfiguration(JSON.parse(readPrivateDeviceFile(pairPath, 32 * 1024)));
    if (selection.server.serverId !== manager.identity.serverId || selection.server.identityEpoch !== manager.identity.identityEpoch
      || selection.server.publicKeyFingerprint !== manager.identity.publicKeyFingerprint) throw new Error("TURN pair pins another server.");
    for (const { serverSignature, ...unsigned } of [selection.pcEnrollment, selection.mobileEnrollment]) {
      if (!await verifyLingServerEs256(manager.identity.publicKeyJwk, lingServerPeerEnrollmentSigningBytes(unsigned), serverSignature)) {
        throw new Error("TURN pair enrollment signature is invalid.");
      }
    }
    pairs.add(pairKey(selection.pcEnrollment, selection.mobileEnrollment));
  }
  db.exec(`CREATE TABLE IF NOT EXISTS ling_server_turn_grants (
    peer_id TEXT NOT NULL, session_id TEXT NOT NULL, expires_ms INTEGER NOT NULL,
    PRIMARY KEY (peer_id,session_id))`);
  return async (session: LingServerSignalingSessionV1, lease: LingServerRouteLeaseV1, peerId: string, now: number) => {
    const initiator = manager.getPeer(session.initiatorPeerId);
    const responder = manager.getPeer(session.responderPeerId);
    if (!initiator || !responder || initiator.peerKind === responder.peerKind || !pairs.has(pairKey(initiator, responder))
      || lease.routeId !== session.routeId || lease.kind !== "turn_relay" || lease.routeMetadataDigest !== metadata) {
      throw new TurnCredentialError(403, "turn_scope_denied", "TURN is unavailable for this peer pair and route.");
    }
    const peer = peerId === initiator.peerId ? initiator : responder;
    if (peer.peerId !== peerId) throw new TurnCredentialError(403, "turn_scope_denied", "Peer is outside the signaling session.");
    const expiresAtMs = Math.floor(Math.min(Date.parse(lease.expiresAt), Date.parse(session.expiresAt)) / 1000) * 1000;
    if (expiresAtMs <= now) throw new TurnCredentialError(409, "route_expired", "TURN authorization has expired.");
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("DELETE FROM ling_server_turn_grants WHERE expires_ms <= ?").run(now);
      if (!db.prepare("SELECT 1 FROM ling_server_turn_grants WHERE peer_id=? AND session_id=?").get(peerId, session.sessionId)) {
        const count = db.prepare("SELECT count(*) AS n FROM ling_server_turn_grants WHERE peer_id=?").get(peerId);
        if (Number(count?.n) >= raw.maxActiveRoutesPerPeer) throw new TurnCredentialError(429, "turn_quota", "Peer reached its concurrent TURN route limit.");
        db.prepare("INSERT INTO ling_server_turn_grants VALUES (?,?,?)").run(peerId, session.sessionId, expiresAtMs);
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    const scope = [manager.identity.serverId, manager.identity.identityEpoch, session.sessionId, lease.routeId, endpoint(initiator), endpoint(responder), peerId];
    const username = (expiresAtMs / 1000) + ":" + createHash("sha256").update(JSON.stringify(scope)).digest("base64url");
    const signature = await webcrypto.subtle.sign("HMAC", signingKey, Buffer.from(username, "utf8"));
    const credential = Buffer.from(signature).toString("base64");
    return { serverId: manager.identity.serverId, peerId, peerEpoch: peer.peerEpoch, sessionId: session.sessionId,
      routeId: lease.routeId, urls, username, credential, expiresAtMs };
  };
}
