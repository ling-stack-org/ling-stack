import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";

import {
  edgeRuntimePublicJwkBytesV1,
  edgeRuntimeKeyProofSigningBytesV1,
  type EdgeRuntimeKeyProofV1,
  type RemoteP256PublicJwkV1,
} from "@ling-stack/contracts";
import {
  edgeRuntimePublicKeyFingerprintV1,
  EdgeRuntimeManager,
  verifyEdgeRuntimeKeyProofV1,
} from "../dist/index.js";

function createProof(): EdgeRuntimeKeyProofV1 {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const publicKeyJwk = publicKey.export({ format: "jwk" }) as unknown as RemoteP256PublicJwkV1;
  const unsigned = {
    runtimeId: "edge-crypto-1",
    publicKeyFingerprint: edgeRuntimePublicKeyFingerprintV1(publicKeyJwk),
    challengeNonce: "nonce-crypto-1",
    verifiedAt: "2026-12-24T12:00:00.000Z",
    publicKeyJwk,
  } satisfies Omit<EdgeRuntimeKeyProofV1, "signature">;
  return {
    ...unsigned,
    signature: sign("sha256", Buffer.from(edgeRuntimeKeyProofSigningBytesV1(unsigned)), {
      key: privateKey,
      dsaEncoding: "ieee-p1363",
    }).toString("base64url"),
  };
}

test("edge runtime key proof verifies its fingerprint and domain-separated signature", () => {
  const proof = createProof();
  assert.equal(verifyEdgeRuntimeKeyProofV1(proof), true);
  assert.equal(verifyEdgeRuntimeKeyProofV1({ ...proof, challengeNonce: "other" }), false);
  assert.equal(verifyEdgeRuntimeKeyProofV1({ ...proof, publicKeyFingerprint: "wrong" }), false);
  const tamperedSignature = `${proof.signature![0] === "A" ? "B" : "A"}${proof.signature!.slice(1)}`;
  assert.equal(verifyEdgeRuntimeKeyProofV1({ ...proof, signature: tamperedSignature }), false);
});

test("edge public-key fingerprint bytes use the same sorted JWK transcript as remote protocol", () => {
  const jwk: RemoteP256PublicJwkV1 = {
    kty: "EC", crv: "P-256",
    x: "A".repeat(43), y: "B".repeat(43),
  };
  assert.equal(
    new TextDecoder().decode(edgeRuntimePublicJwkBytesV1(jwk)),
    '{"crv":"P-256","kty":"EC","x":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","y":"BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB"}',
  );
});

test("field-only V1 proof remains readable for legacy local enrollments", () => {
  assert.equal(verifyEdgeRuntimeKeyProofV1({
    runtimeId: "edge-legacy",
    publicKeyFingerprint: "legacy-fingerprint",
    challengeNonce: "legacy-nonce",
    verifiedAt: "2026-12-24T12:00:00.000Z",
  }), true);
});

test("runtime manager rejects a cryptographically invalid enrollment proof", () => {
  const proof = createProof();
  const manager = new EdgeRuntimeManager({ now: () => "2026-12-24T12:00:01.000Z" });
  const identity = {
    runtimeId: proof.runtimeId,
    ownerScope: "workspace-crypto",
    kind: "linux_edge" as const,
    publicKeyFingerprint: proof.publicKeyFingerprint,
    contractMajor: 1 as const,
    runtimeVersion: "0.1.0",
    runtimeEpoch: 1,
  };
  const grant = {
    grantId: "grant-crypto",
    runtimeId: proof.runtimeId,
    ownerScope: identity.ownerScope,
    issuedAt: "2026-12-24T11:59:00.000Z",
    expiresAt: "2026-12-24T12:01:00.000Z",
    challengeNonce: proof.challengeNonce,
    allowedTransports: ["rs485" as const],
  };
  manager.enroll(identity, grant, proof);
  assert.throws(() => manager.enroll(identity, grant, { ...proof, challengeNonce: "different" }), { code: "permission_denied" });
  const tamperedSignature = `${proof.signature![0] === "A" ? "B" : "A"}${proof.signature!.slice(1)}`;
  assert.throws(() => manager.enroll(identity, grant, { ...proof, signature: tamperedSignature }), { code: "permission_denied" });
});

test("runtime manager can require cryptographic proofs at a deployment boundary", () => {
  const manager = new EdgeRuntimeManager({
    now: () => "2026-12-24T12:00:01.000Z",
    requireCryptographicProof: true,
  });
  const legacy = {
    runtimeId: "edge-strict",
    ownerScope: "workspace-strict",
    kind: "linux_edge" as const,
    publicKeyFingerprint: "legacy-fingerprint",
    contractMajor: 1 as const,
    runtimeVersion: "0.1.0",
    runtimeEpoch: 1,
  };
  const grant = {
    grantId: "grant-strict",
    runtimeId: legacy.runtimeId,
    ownerScope: legacy.ownerScope,
    issuedAt: "2026-12-24T11:59:00.000Z",
    expiresAt: "2026-12-24T12:01:00.000Z",
    challengeNonce: "nonce-strict",
    allowedTransports: ["rs485" as const],
  };
  assert.throws(() => manager.enroll(legacy, grant, {
    runtimeId: legacy.runtimeId,
    publicKeyFingerprint: legacy.publicKeyFingerprint,
    challengeNonce: grant.challengeNonce,
    verifiedAt: "2026-12-24T12:00:00.000Z",
  }), { code: "permission_denied" });
});
