import assert from "node:assert/strict";
import test from "node:test";
import {
  assertLingServerPeerEpoch,
  assertLingServerPeerNotRevoked,
  validateLingServerEnrollmentGrantV1,
  validateLingServerIdentityV1,
  validateReceiptSharingConfiguration,
  validateLingServerPeerEnrollmentV1,
  validateLingServerPeerRevocationV1,
  validateLingServerResumeReceiptV1,
  validateLingServerResumeRequestV1,
  validateLingServerRouteLeaseV1,
} from "../dist/index.js";
import { fixture } from "./canonical-signing-fixture.ts";

const now = "2026-07-19T10:00:00.000Z";
const nowMs = Date.parse(now);
const nonce = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const signature = fixture.authProof.signatureBase64Url;
const fingerprint = fixture.gatewayIdentity.fingerprint;
const jwk = fixture.gatewayIdentity.publicKeyJwk;
const digest = fixture.command.hashBase64Url;

const identity = {
  version: 1,
  serverId: "server-1",
  origin: "https://ling-server.example.com",
  algorithm: "ES256",
  publicKeyJwk: jwk,
  publicKeyFingerprint: fingerprint,
  identityEpoch: 2,
} as const;

test("Ling Server connectivity validates identity, enrollment and peer epochs", () => {
  assert.deepEqual(validateLingServerIdentityV1(identity), identity);
  const grant = {
    version: 1,
    grantId: "grant-1",
    serverId: "server-1",
    installationId: "pc-installation-1",
    issuedAt: now,
    expiresAt: "2026-07-19T10:05:00.000Z",
    grantNonce: nonce,
    serverSignature: signature,
  } as const;
  assert.deepEqual(validateLingServerEnrollmentGrantV1(grant, { nowMs }), grant);
  const enrollment = {
    version: 1,
    serverId: "server-1",
    peerId: "peer-1",
    peerKind: "pc",
    installationId: "pc-installation-1",
    peerEpoch: 3,
    publicKeyJwk: jwk,
    publicKeyFingerprint: fingerprint,
    enrolledAt: now,
    serverIdentityEpoch: 2,
    serverSignature: signature,
  } as const;
  assert.deepEqual(validateLingServerPeerEnrollmentV1(enrollment), enrollment);
  const mobileEnrollment = { ...enrollment, peerId: "mobile-1", peerKind: "mobile" } as const;
  const config = { server: identity, pcEnrollment: enrollment, mobileEnrollment };
  assert.deepEqual(validateReceiptSharingConfiguration(config), config);
  for (const invalid of [
    { ...config, secret: "unknown" },
    { ...config, mobileEnrollment: enrollment },
    { ...config, mobileEnrollment: { ...mobileEnrollment, serverIdentityEpoch: 1 } },
    { ...config, pcEnrollment: { ...enrollment, serverId: "another-server" } },
    { ...config, server: { ...identity, publicKeyJwk: { ...jwk, d: "private" } } },
  ]) assert.throws(() => validateReceiptSharingConfiguration(invalid));
  assertLingServerPeerEpoch(3, 3);
  assert.throws(() => assertLingServerPeerEpoch(3, 2), /stale/);
  assert.throws(() => validateLingServerIdentityV1({ ...identity, unknown: true }), /unknown field/);
});

test("route leases require bounded expiry and relay credentials only for relay routes", () => {
  const direct = {
    version: 1,
    routeId: "route-1",
    serverId: "server-1",
    peerId: "peer-1",
    peerEpoch: 3,
    kind: "lan_direct",
    issuedAt: now,
    expiresAt: "2026-07-19T10:05:00.000Z",
    routeMetadataDigest: digest,
    serverSignature: signature,
  } as const;
  assert.deepEqual(validateLingServerRouteLeaseV1(direct, { nowMs }), direct);
  assert.throws(() => validateLingServerRouteLeaseV1({ ...direct, relayCredential: "unexpected" }, { nowMs }), /Direct routes/);
  assert.throws(() => validateLingServerRouteLeaseV1({ ...direct, kind: "relay" }, { nowMs }), /include/);
  const relay = { ...direct, kind: "relay", relayCredential: "short-lived-credential" } as const;
  assert.deepEqual(validateLingServerRouteLeaseV1(relay, { nowMs }), relay);
  assert.throws(() => validateLingServerRouteLeaseV1({ ...relay, expiresAt: "2026-07-19T10:10:01.000Z" }, { nowMs }), /Expiry window/);
});

test("revocation and cursor resume contracts reject revoked peers and malformed cursors", () => {
  const revocation = {
    version: 1,
    serverId: "server-1",
    peerId: "peer-1",
    revokedAt: "2026-07-19T09:59:00.000Z",
    revocationEpoch: 4,
    reason: "operator_requested",
    serverSignature: signature,
  } as const;
  assert.deepEqual(validateLingServerPeerRevocationV1(revocation), revocation);
  assert.throws(() => assertLingServerPeerNotRevoked(revocation, { nowMs }), /revoked/);
  assertLingServerPeerNotRevoked(undefined, { nowMs });
  const request = {
    version: 1,
    serverId: "server-1",
    peerId: "peer-1",
    peerEpoch: 3,
    cursors: [{ streamId: "stream-1", snapshotId: "snapshot-1", lastAckServerSeq: 4, hasMaterializedSnapshot: true }],
    requestedAt: now,
    requestNonce: nonce,
    peerSignature: signature,
  } as const;
  assert.deepEqual(validateLingServerResumeRequestV1(request), request);
  const receipt = {
    version: 1,
    serverId: "server-1",
    peerId: "peer-1",
    peerEpoch: 3,
    accepted: true,
    cursors: request.cursors,
    generatedAt: now,
    serverSignature: signature,
  } as const;
  assert.deepEqual(validateLingServerResumeReceiptV1(receipt), receipt);
  assert.throws(() => validateLingServerResumeRequestV1({ ...request, cursors: [{ ...request.cursors[0], hasMaterializedSnapshot: false }] }), /required protocol literal/);
});
