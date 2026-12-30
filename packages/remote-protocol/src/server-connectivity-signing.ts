import type {
  LingServerEnrollmentGrantV1,
  LingServerEnrollmentProofV1,
  LingServerPeerEnrollmentV1,
  LingServerPeerRevocationV1,
  LingServerResumeReceiptV1,
  LingServerResumeRequestV1,
  LingServerRouteLeaseV1,
  RemoteP256PublicJwkV1,
} from "@ling-stack/contracts";

import { decodeBase64Url, domainSeparatedCanonicalBytes } from "./canonical.js";

/** Signing domains are separate so a valid transcript cannot be replayed as another object kind. */
export const LING_SERVER_SIGNING_DOMAINS_V1 = {
  enrollmentGrant: "ling-server-enrollment-grant-v1",
  enrollmentProof: "ling-server-enrollment-proof-v1",
  peerEnrollment: "ling-server-peer-enrollment-v1",
  routeLease: "ling-server-route-lease-v1",
  peerRevocation: "ling-server-peer-revocation-v1",
  resumeRequest: "ling-server-resume-request-v1",
  resumeReceipt: "ling-server-resume-receipt-v1",
} as const;

export function lingServerEnrollmentGrantSigningBytes(
  value: Omit<LingServerEnrollmentGrantV1, "serverSignature">,
): Uint8Array {
  return domainSeparatedCanonicalBytes(LING_SERVER_SIGNING_DOMAINS_V1.enrollmentGrant, value);
}

export function lingServerEnrollmentProofSigningBytes(
  value: Omit<LingServerEnrollmentProofV1, "peerSignature">,
): Uint8Array {
  return domainSeparatedCanonicalBytes(LING_SERVER_SIGNING_DOMAINS_V1.enrollmentProof, value);
}

export function lingServerPeerEnrollmentSigningBytes(
  value: Omit<LingServerPeerEnrollmentV1, "serverSignature">,
): Uint8Array {
  return domainSeparatedCanonicalBytes(LING_SERVER_SIGNING_DOMAINS_V1.peerEnrollment, value);
}

export function lingServerRouteLeaseSigningBytes(
  value: Omit<LingServerRouteLeaseV1, "serverSignature">,
): Uint8Array {
  return domainSeparatedCanonicalBytes(LING_SERVER_SIGNING_DOMAINS_V1.routeLease, value);
}

export function lingServerPeerRevocationSigningBytes(
  value: Omit<LingServerPeerRevocationV1, "serverSignature">,
): Uint8Array {
  return domainSeparatedCanonicalBytes(LING_SERVER_SIGNING_DOMAINS_V1.peerRevocation, value);
}

export function lingServerResumeRequestSigningBytes(
  value: Omit<LingServerResumeRequestV1, "peerSignature">,
): Uint8Array {
  return domainSeparatedCanonicalBytes(LING_SERVER_SIGNING_DOMAINS_V1.resumeRequest, value);
}

export function lingServerResumeReceiptSigningBytes(
  value: Omit<LingServerResumeReceiptV1, "serverSignature">,
): Uint8Array {
  return domainSeparatedCanonicalBytes(LING_SERVER_SIGNING_DOMAINS_V1.resumeReceipt, value);
}

/**
 * Verify a V1 ES256 signature with the platform Web Crypto implementation.
 * Web Crypto uses the fixed-width IEEE-P1363 representation used on the wire.
 */
export async function verifyLingServerEs256(
  publicKeyJwk: RemoteP256PublicJwkV1,
  bytes: Uint8Array,
  encodedSignature: string,
): Promise<boolean> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return false;
    const signature = decodeBase64Url(encodedSignature);
    if (signature.length !== 64) return false;
    const key = await subtle.importKey(
      "jwk",
      publicKeyJwk,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    return await subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      asArrayBuffer(signature),
      asArrayBuffer(bytes),
    );
  } catch {
    return false;
  }
}

function asArrayBuffer(value: Uint8Array): ArrayBuffer {
  return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer;
}
