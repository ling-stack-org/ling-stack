import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";

import type {
  LingServerEnrollmentGrantV1,
  LingServerResumeRequestV1,
  RemoteP256PublicJwkV1,
} from "@ling-stack/contracts";
import {
  LING_SERVER_SIGNING_DOMAINS_V1,
  fingerprintPublicJwkSync,
  assertLingServerEnrollmentProofMatchesGrant,
  lingServerEnrollmentGrantSigningBytes,
  lingServerEnrollmentProofSigningBytes,
  lingServerResumeRequestSigningBytes,
  validateLingServerEnrollmentProofV1,
  verifyLingServerEs256,
} from "../dist/index.js";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const publicKeyJwk = publicKey.export({ format: "jwk" }) as RemoteP256PublicJwkV1;

function signP1363(bytes: Uint8Array): string {
  return sign("sha256", bytes, { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
}

test("Ling Server signing domains are distinct and bind the complete grant", async () => {
  assert.deepEqual(Object.values(LING_SERVER_SIGNING_DOMAINS_V1), [
    "ling-server-enrollment-grant-v1",
    "ling-server-enrollment-proof-v1",
    "ling-server-peer-enrollment-v1",
    "ling-server-route-lease-v1",
    "ling-server-peer-revocation-v1",
    "ling-server-resume-request-v1",
    "ling-server-resume-receipt-v1",
  ]);
  const unsigned: Omit<LingServerEnrollmentGrantV1, "serverSignature"> = {
    version: 1,
    grantId: "grant-1",
    serverId: "server-1",
    installationId: "installation-1",
    issuedAt: "2026-11-29T15:00:00.000Z",
    expiresAt: "2026-11-29T15:05:00.000Z",
    grantNonce: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  };
  const signature = signP1363(lingServerEnrollmentGrantSigningBytes(unsigned));
  assert.equal(await verifyLingServerEs256(publicKeyJwk, lingServerEnrollmentGrantSigningBytes(unsigned), signature), true);
  assert.equal(await verifyLingServerEs256(
    publicKeyJwk,
    lingServerEnrollmentGrantSigningBytes({ ...unsigned, installationId: "installation-2" }),
    signature,
  ), false);
  assert.equal(await verifyLingServerEs256(
    publicKeyJwk,
    lingServerResumeRequestSigningBytes({
      version: 1,
      serverId: "server-1",
      peerId: "peer-1",
      peerEpoch: 1,
      cursors: [],
      requestedAt: unsigned.issuedAt,
      requestNonce: unsigned.grantNonce,
    }),
    signature,
  ), false);
});

test("enrollment proof validates its optional peer id and binds the presented key", async () => {
  const unsigned = {
    version: 1 as const,
    grantId: "grant-1",
    serverId: "server-1",
    installationId: "installation-1",
    peerId: "peer-1",
    peerKind: "pc" as const,
    publicKeyJwk,
    publicKeyFingerprint: fingerprintPublicJwkSync(publicKeyJwk),
    requestedAt: "2026-11-29T15:00:00.000Z",
    requestNonce: "AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI",
  };
  const peerSignature = signP1363(lingServerEnrollmentProofSigningBytes(unsigned));
  const proof = { ...unsigned, peerSignature };
  assert.deepEqual(validateLingServerEnrollmentProofV1(proof), proof);
  assert.equal(await verifyLingServerEs256(publicKeyJwk, lingServerEnrollmentProofSigningBytes(unsigned), peerSignature), true);
  const mutations = {
    grantId: "grant-2",
    serverId: "server-2",
    installationId: "installation-2",
    peerId: "peer-2",
    peerKind: "mobile" as const,
    publicKeyJwk: { ...publicKeyJwk, x: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" },
    publicKeyFingerprint: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    requestedAt: "2026-11-29T15:00:01.000Z",
    requestNonce: "AwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwM",
  };
  for (const [field, value] of Object.entries(mutations)) {
    assert.equal(
      await verifyLingServerEs256(publicKeyJwk, lingServerEnrollmentProofSigningBytes({ ...unsigned, [field]: value }), peerSignature),
      false,
      `${field} must be signature-bound`,
    );
  }
  assert.throws(() => validateLingServerEnrollmentProofV1({ ...proof, unknown: true }), /unknown field/u);
  assert.throws(() => validateLingServerEnrollmentProofV1({ ...proof, publicKeyFingerprint: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }), /fingerprint/u);
});

test("enrollment proof is bound to the exact grant and its validity window", () => {
  const grant = {
    version: 1 as const,
    grantId: "grant-1",
    serverId: "server-1",
    installationId: "installation-1",
    issuedAt: "2026-11-29T15:00:00.000Z",
    expiresAt: "2026-11-29T15:05:00.000Z",
    grantNonce: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    serverSignature: "A".repeat(86),
  };
  const proof = {
    version: 1 as const,
    grantId: grant.grantId,
    serverId: grant.serverId,
    installationId: grant.installationId,
    peerKind: "pc" as const,
    publicKeyJwk,
    publicKeyFingerprint: fingerprintPublicJwkSync(publicKeyJwk),
    requestedAt: "2026-11-29T15:01:00.000Z",
    requestNonce: "AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI",
    peerSignature: "A".repeat(86),
  };
  assert.doesNotThrow(() => assertLingServerEnrollmentProofMatchesGrant(proof, grant));
  assert.throws(() => assertLingServerEnrollmentProofMatchesGrant({ ...proof, grantId: "grant-2" }, grant), /does not match/u);
  assert.throws(() => assertLingServerEnrollmentProofMatchesGrant({ ...proof, requestedAt: "2026-11-29T15:06:00.000Z" }, grant), /outside/u);
});

test("resume signing bytes exclude only peerSignature and verify with the enrolled key", async () => {
  const requestWithoutSignature: Omit<LingServerResumeRequestV1, "peerSignature"> = {
    version: 1,
    serverId: "server-1",
    peerId: "peer-1",
    peerEpoch: 4,
    cursors: [{ streamId: "stream-1", snapshotId: "snapshot-1", lastAckServerSeq: 2, hasMaterializedSnapshot: true }],
    requestedAt: "2026-11-29T15:00:00.000Z",
    requestNonce: "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE",
  };
  const signature = signP1363(lingServerResumeRequestSigningBytes(requestWithoutSignature));
  assert.equal(await verifyLingServerEs256(publicKeyJwk, lingServerResumeRequestSigningBytes(requestWithoutSignature), signature), true);
  assert.equal(await verifyLingServerEs256(
    publicKeyJwk,
    lingServerResumeRequestSigningBytes({ ...requestWithoutSignature, peerEpoch: 5 }),
    signature,
  ), false);
  assert.equal(await verifyLingServerEs256(publicKeyJwk, new Uint8Array(), "not-a-signature"), false);
});
