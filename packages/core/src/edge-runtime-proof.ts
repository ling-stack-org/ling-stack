import { createHash, createPublicKey, verify as verifySignature } from "node:crypto";

import {
  edgeRuntimeKeyProofSigningBytesV1,
  edgeRuntimePublicJwkBytesV1,
  isEdgeRuntimeCryptographicKeyProofV1,
  type EdgeRuntimeKeyProofV1,
  type RemoteP256PublicJwkV1,
} from "@ling-stack/contracts";

/** Return the SHA-256 fingerprint used by an Edge runtime identity. */
export function edgeRuntimePublicKeyFingerprintV1(jwk: RemoteP256PublicJwkV1): string {
  return createHash("sha256")
    .update(Buffer.from(edgeRuntimePublicJwkBytesV1(jwk)))
    .digest("base64url");
}

/**
 * Verify the cryptographic form of an Edge enrollment proof.
 *
 * V1 initially carried a field-only proof. Such proofs remain readable for
 * existing local records, so the absence of both crypto fields returns true.
 * When a key and signature are present, both are checked and any malformed or
 * mismatched value fails closed.
 */
export function verifyEdgeRuntimeKeyProofV1(proof: EdgeRuntimeKeyProofV1): boolean {
  if (!isEdgeRuntimeCryptographicKeyProofV1(proof)) {
    return proof.publicKeyJwk === undefined && proof.signature === undefined;
  }
  try {
    if (edgeRuntimePublicKeyFingerprintV1(proof.publicKeyJwk) !== proof.publicKeyFingerprint) return false;
    const signature = Buffer.from(proof.signature, "base64url");
    if (signature.length !== 64) return false;
    const key = createPublicKey({ key: proof.publicKeyJwk, format: "jwk" });
    return verifySignature(
      "sha256",
      Buffer.from(edgeRuntimeKeyProofSigningBytesV1(proof)),
      { key, dsaEncoding: "ieee-p1363" },
      signature,
    );
  } catch {
    return false;
  }
}
