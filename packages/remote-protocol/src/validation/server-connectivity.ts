import {
  LING_SERVER_CONNECTIVITY_LIMITS,
  LING_SERVER_PEER_KINDS,
  LING_SERVER_REVOCATION_REASONS,
  LING_SERVER_ROUTE_KINDS,
  type LingServerEnrollmentGrantV1,
  type LingServerEnrollmentProofV1,
  type LingServerIdentityV1,
  type LingServerPeerEnrollmentV1,
  type LingServerPeerRevocationV1,
  type LingServerResumeCursorV1,
  type LingServerResumeReceiptV1,
  type LingServerResumeRequestV1,
  type LingServerRouteLeaseV1,
} from "@ling-stack/contracts";

import { decodeBase64Url, equalBytes } from "../canonical.js";
import { fingerprintPublicJwkSync } from "../envelopes.js";
import { RemoteProtocolError } from "../errors.js";
import {
  assertStrictKeys,
  expectArray,
  expectEnum,
  expectEs256Signature,
  expectHttpsOrigin,
  expectIdentifier,
  expectLiteral,
  expectNonce,
  expectRecord,
  expectRfc3339,
  expectSafeInteger,
  expectSha256,
  expectString,
  validateP256PublicJwk,
} from "./primitives.js";
import { assertExpiryWindow, validationNow, type RemoteValidationClockOptions } from "./time.js";

function assertPublicKeyFingerprint(
  jwk: LingServerIdentityV1["publicKeyJwk"],
  declared: string,
  path: string,
): void {
  const actual = fingerprintPublicJwkSync(jwk);
  if (!equalBytes(decodeBase64Url(actual), decodeBase64Url(declared))) {
    throw new RemoteProtocolError("invalid_field", "Public-key fingerprint does not match the JWK", path);
  }
}

function validateCursor(value: unknown, path: string): LingServerResumeCursorV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["streamId", "snapshotId", "lastAckServerSeq", "hasMaterializedSnapshot"], [], path);
  return {
    streamId: expectIdentifier(record.streamId, `${path}.streamId`),
    snapshotId: expectIdentifier(record.snapshotId, `${path}.snapshotId`),
    lastAckServerSeq: expectSafeInteger(record.lastAckServerSeq, `${path}.lastAckServerSeq`, { minimum: 0 }),
    hasMaterializedSnapshot: expectLiteral(record.hasMaterializedSnapshot, true, `${path}.hasMaterializedSnapshot`),
  };
}

function validateServerSignature(record: Record<string, unknown>, path: string): string {
  return expectEs256Signature(record.serverSignature, `${path}.serverSignature`);
}

export function validateLingServerIdentityV1(value: unknown): LingServerIdentityV1 {
  const path = "$serverIdentity";
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["version", "serverId", "origin", "algorithm", "publicKeyJwk", "publicKeyFingerprint", "identityEpoch"], [], path);
  const publicKeyJwk = validateP256PublicJwk(record.publicKeyJwk, `${path}.publicKeyJwk`);
  const publicKeyFingerprint = expectSha256(record.publicKeyFingerprint, `${path}.publicKeyFingerprint`);
  assertPublicKeyFingerprint(publicKeyJwk, publicKeyFingerprint, `${path}.publicKeyFingerprint`);
  return {
    version: expectLiteral(record.version, 1, `${path}.version`),
    serverId: expectIdentifier(record.serverId, `${path}.serverId`),
    origin: expectHttpsOrigin(record.origin, `${path}.origin`),
    algorithm: expectLiteral(record.algorithm, "ES256", `${path}.algorithm`),
    publicKeyJwk,
    publicKeyFingerprint,
    identityEpoch: expectSafeInteger(record.identityEpoch, `${path}.identityEpoch`, { minimum: 1 }),
  };
}

export function validateLingServerEnrollmentGrantV1(
  value: unknown,
  options: RemoteValidationClockOptions = {},
): LingServerEnrollmentGrantV1 {
  const path = "$enrollmentGrant";
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["version", "grantId", "serverId", "installationId", "issuedAt", "expiresAt", "grantNonce", "serverSignature"], [], path);
  const issuedAt = expectRfc3339(record.issuedAt, `${path}.issuedAt`);
  const expiresAt = expectRfc3339(record.expiresAt, `${path}.expiresAt`);
  assertExpiryWindow(issuedAt, expiresAt, LING_SERVER_CONNECTIVITY_LIMITS.maxEnrollmentLifetimeMs, options, path);
  return {
    version: expectLiteral(record.version, 1, `${path}.version`),
    grantId: expectIdentifier(record.grantId, `${path}.grantId`),
    serverId: expectIdentifier(record.serverId, `${path}.serverId`),
    installationId: expectIdentifier(record.installationId, `${path}.installationId`),
    issuedAt,
    expiresAt,
    grantNonce: expectNonce(record.grantNonce, `${path}.grantNonce`),
    serverSignature: validateServerSignature(record, path),
  };
}

export function validateLingServerEnrollmentProofV1(value: unknown): LingServerEnrollmentProofV1 {
  const path = "$enrollmentProof";
  const record = expectRecord(value, path);
  assertStrictKeys(record, [
    "version",
    "grantId",
    "serverId",
    "installationId",
    "peerKind",
    "publicKeyJwk",
    "publicKeyFingerprint",
    "requestedAt",
    "requestNonce",
    "peerSignature",
  ], ["peerId"], path);
  const publicKeyJwk = validateP256PublicJwk(record.publicKeyJwk, `${path}.publicKeyJwk`);
  const publicKeyFingerprint = expectSha256(record.publicKeyFingerprint, `${path}.publicKeyFingerprint`);
  assertPublicKeyFingerprint(publicKeyJwk, publicKeyFingerprint, `${path}.publicKeyFingerprint`);
  return {
    version: expectLiteral(record.version, 1, `${path}.version`),
    grantId: expectIdentifier(record.grantId, `${path}.grantId`),
    serverId: expectIdentifier(record.serverId, `${path}.serverId`),
    installationId: expectIdentifier(record.installationId, `${path}.installationId`),
    ...(record.peerId === undefined ? {} : { peerId: expectIdentifier(record.peerId, `${path}.peerId`) }),
    peerKind: expectEnum(record.peerKind, LING_SERVER_PEER_KINDS, `${path}.peerKind`),
    publicKeyJwk,
    publicKeyFingerprint,
    requestedAt: expectRfc3339(record.requestedAt, `${path}.requestedAt`),
    requestNonce: expectNonce(record.requestNonce, `${path}.requestNonce`),
    peerSignature: expectEs256Signature(record.peerSignature, `${path}.peerSignature`),
  };
}

/** Bind a validated proof to the exact server grant it claims to use. */
export function assertLingServerEnrollmentProofMatchesGrant(
  proof: LingServerEnrollmentProofV1,
  grant: LingServerEnrollmentGrantV1,
): void {
  if (
    proof.version !== grant.version
    || proof.grantId !== grant.grantId
    || proof.serverId !== grant.serverId
    || proof.installationId !== grant.installationId
  ) {
    throw new RemoteProtocolError("invalid_field", "Enrollment proof does not match the grant", "$enrollmentProof");
  }
  const requestedAt = Date.parse(proof.requestedAt);
  const issuedAt = Date.parse(grant.issuedAt);
  const expiresAt = Date.parse(grant.expiresAt);
  if (!Number.isFinite(requestedAt) || !Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || expiresAt < issuedAt
    || requestedAt < issuedAt || requestedAt > expiresAt) {
    throw new RemoteProtocolError("invalid_time", "Enrollment proof was created outside the grant window", "$enrollmentProof.requestedAt");
  }
}

export function validateLingServerPeerEnrollmentV1(value: unknown): LingServerPeerEnrollmentV1 {
  const path = "$peerEnrollment";
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["version", "serverId", "peerId", "peerKind", "installationId", "peerEpoch", "publicKeyJwk", "publicKeyFingerprint", "enrolledAt", "serverIdentityEpoch", "serverSignature"], [], path);
  const publicKeyJwk = validateP256PublicJwk(record.publicKeyJwk, `${path}.publicKeyJwk`);
  const publicKeyFingerprint = expectSha256(record.publicKeyFingerprint, `${path}.publicKeyFingerprint`);
  assertPublicKeyFingerprint(publicKeyJwk, publicKeyFingerprint, `${path}.publicKeyFingerprint`);
  return {
    version: expectLiteral(record.version, 1, `${path}.version`),
    serverId: expectIdentifier(record.serverId, `${path}.serverId`),
    peerId: expectIdentifier(record.peerId, `${path}.peerId`),
    peerKind: expectEnum(record.peerKind, LING_SERVER_PEER_KINDS, `${path}.peerKind`),
    installationId: expectIdentifier(record.installationId, `${path}.installationId`),
    peerEpoch: expectSafeInteger(record.peerEpoch, `${path}.peerEpoch`, { minimum: 1 }),
    publicKeyJwk,
    publicKeyFingerprint,
    enrolledAt: expectRfc3339(record.enrolledAt, `${path}.enrolledAt`),
    serverIdentityEpoch: expectSafeInteger(record.serverIdentityEpoch, `${path}.serverIdentityEpoch`, { minimum: 1 }),
    serverSignature: validateServerSignature(record, path),
  };
}

export function validateLingServerRouteLeaseV1(
  value: unknown,
  options: RemoteValidationClockOptions = {},
): LingServerRouteLeaseV1 {
  const path = "$routeLease";
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["version", "routeId", "serverId", "peerId", "peerEpoch", "kind", "issuedAt", "expiresAt", "routeMetadataDigest", "serverSignature"], ["relayCredential"], path);
  const issuedAt = expectRfc3339(record.issuedAt, `${path}.issuedAt`);
  const expiresAt = expectRfc3339(record.expiresAt, `${path}.expiresAt`);
  assertExpiryWindow(issuedAt, expiresAt, LING_SERVER_CONNECTIVITY_LIMITS.maxRouteLeaseLifetimeMs, options, path);
  const kind = expectEnum(record.kind, LING_SERVER_ROUTE_KINDS, `${path}.kind`);
  if (kind === "relay" && record.relayCredential === undefined) {
    throw new RemoteProtocolError("invalid_field", "Relay routes must include a short-lived credential", `${path}.relayCredential`);
  }
  if (kind !== "relay" && record.relayCredential !== undefined) {
    throw new RemoteProtocolError("invalid_field", "Direct routes and TURN routes cannot carry a WebSocket relay credential", `${path}.relayCredential`);
  }
  return {
    version: expectLiteral(record.version, 1, `${path}.version`),
    routeId: expectIdentifier(record.routeId, `${path}.routeId`),
    serverId: expectIdentifier(record.serverId, `${path}.serverId`),
    peerId: expectIdentifier(record.peerId, `${path}.peerId`),
    peerEpoch: expectSafeInteger(record.peerEpoch, `${path}.peerEpoch`, { minimum: 1 }),
    kind,
    issuedAt,
    expiresAt,
    routeMetadataDigest: expectSha256(record.routeMetadataDigest, `${path}.routeMetadataDigest`),
    ...(record.relayCredential === undefined ? {} : {
      relayCredential: expectString(record.relayCredential, `${path}.relayCredential`, {
        minBytes: 1,
        maxBytes: LING_SERVER_CONNECTIVITY_LIMITS.maxRelayCredentialBytes,
      }),
    }),
    serverSignature: validateServerSignature(record, path),
  };
}

export function validateLingServerPeerRevocationV1(value: unknown): LingServerPeerRevocationV1 {
  const path = "$peerRevocation";
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["version", "serverId", "peerId", "revokedAt", "revocationEpoch", "reason", "serverSignature"], [], path);
  return {
    version: expectLiteral(record.version, 1, `${path}.version`),
    serverId: expectIdentifier(record.serverId, `${path}.serverId`),
    peerId: expectIdentifier(record.peerId, `${path}.peerId`),
    revokedAt: expectRfc3339(record.revokedAt, `${path}.revokedAt`),
    revocationEpoch: expectSafeInteger(record.revocationEpoch, `${path}.revocationEpoch`, { minimum: 1 }),
    reason: expectEnum(record.reason, LING_SERVER_REVOCATION_REASONS, `${path}.reason`),
    serverSignature: validateServerSignature(record, path),
  };
}

export function validateLingServerResumeRequestV1(value: unknown): LingServerResumeRequestV1 {
  const path = "$resumeRequest";
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["version", "serverId", "peerId", "peerEpoch", "cursors", "requestedAt", "requestNonce", "peerSignature"], ["receiptBinding"], path);
  return {
    version: expectLiteral(record.version, 1, `${path}.version`),
    serverId: expectIdentifier(record.serverId, `${path}.serverId`),
    peerId: expectIdentifier(record.peerId, `${path}.peerId`),
    peerEpoch: expectSafeInteger(record.peerEpoch, `${path}.peerEpoch`, { minimum: 1 }),
    cursors: expectArray(record.cursors, `${path}.cursors`, validateCursor, { minItems: 0, maxItems: LING_SERVER_CONNECTIVITY_LIMITS.maxResumeCursors }),
    requestedAt: expectRfc3339(record.requestedAt, `${path}.requestedAt`),
    requestNonce: expectNonce(record.requestNonce, `${path}.requestNonce`),
    ...(record.receiptBinding === undefined ? {} : { receiptBinding: expectLiteral(record.receiptBinding, "request_nonce", `${path}.receiptBinding`) }),
    peerSignature: expectEs256Signature(record.peerSignature, `${path}.peerSignature`),
  };
}

export function validateLingServerResumeReceiptV1(value: unknown): LingServerResumeReceiptV1 {
  const path = "$resumeReceipt";
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["version", "serverId", "peerId", "peerEpoch", "accepted", "cursors", "generatedAt", "serverSignature"], ["requestNonce"], path);
  return {
    version: expectLiteral(record.version, 1, `${path}.version`),
    serverId: expectIdentifier(record.serverId, `${path}.serverId`),
    peerId: expectIdentifier(record.peerId, `${path}.peerId`),
    peerEpoch: expectSafeInteger(record.peerEpoch, `${path}.peerEpoch`, { minimum: 1 }),
    accepted: typeof record.accepted === "boolean" ? record.accepted : (() => { throw new RemoteProtocolError("invalid_field", "Expected a boolean", `${path}.accepted`); })(),
    cursors: expectArray(record.cursors, `${path}.cursors`, validateCursor, { minItems: 0, maxItems: LING_SERVER_CONNECTIVITY_LIMITS.maxResumeCursors }),
    ...(record.requestNonce === undefined ? {} : { requestNonce: expectNonce(record.requestNonce, `${path}.requestNonce`) }),
    generatedAt: expectRfc3339(record.generatedAt, `${path}.generatedAt`),
    serverSignature: validateServerSignature(record, path),
  };
}

export function assertLingServerPeerEpoch(currentEpoch: number, presentedEpoch: number, path = "$peerEpoch"): void {
  if (!Number.isSafeInteger(currentEpoch) || currentEpoch < 1 || !Number.isSafeInteger(presentedEpoch) || presentedEpoch < 1) {
    throw new RemoteProtocolError("invalid_field", "Peer epochs must be positive safe integers", path);
  }
  if (currentEpoch !== presentedEpoch) {
    throw new RemoteProtocolError("invalid_field", "Peer epoch is stale", path);
  }
}

export function assertLingServerPeerNotRevoked(revocation: LingServerPeerRevocationV1 | undefined, options: RemoteValidationClockOptions = {}): void {
  if (revocation === undefined) return;
  const now = validationNow(options);
  if (Date.parse(revocation.revokedAt) <= now + (options.maxClockSkewMs ?? 30_000)) {
    throw new RemoteProtocolError("invalid_field", "Peer has been revoked", "$peerId");
  }
}
