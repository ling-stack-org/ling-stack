import type { RemoteP256PublicJwkV1 } from "./remote-access.js";

export const LING_SERVER_CONNECTIVITY_PROTOCOL_VERSION = 1 as const;
export const LING_SERVER_SIGNING_ALGORITHM = "ES256" as const;

export const LING_SERVER_ROUTE_KINDS = [
  "lan_direct",
  "cross_network_direct",
  "relay",
  "turn_relay",
] as const;
export type LingServerRouteKindV1 = (typeof LING_SERVER_ROUTE_KINDS)[number];

export const LING_SERVER_PEER_KINDS = ["mobile", "pc"] as const;
export type LingServerPeerKindV1 = (typeof LING_SERVER_PEER_KINDS)[number];

export const LING_SERVER_REVOCATION_REASONS = [
  "operator_requested",
  "credential_compromised",
  "installation_removed",
  "policy_changed",
] as const;
export type LingServerRevocationReasonV1 = (typeof LING_SERVER_REVOCATION_REASONS)[number];

export const LING_SERVER_CONNECTIVITY_LIMITS = {
  maxServerOriginBytes: 2 * 1024,
  maxEnrollmentLifetimeMs: 10 * 60_000,
  maxRouteLeaseLifetimeMs: 10 * 60_000,
  maxRelayCredentialBytes: 4 * 1024,
  maxRouteMetadataBytes: 8 * 1024,
  maxResumeCursors: 32,
} as const;

export interface LingServerIdentityV1 {
  readonly version: typeof LING_SERVER_CONNECTIVITY_PROTOCOL_VERSION;
  readonly serverId: string;
  readonly origin: string;
  readonly algorithm: typeof LING_SERVER_SIGNING_ALGORITHM;
  readonly publicKeyJwk: RemoteP256PublicJwkV1;
  readonly publicKeyFingerprint: string;
  readonly identityEpoch: number;
}

export interface LingServerEnrollmentGrantV1 {
  readonly version: typeof LING_SERVER_CONNECTIVITY_PROTOCOL_VERSION;
  readonly grantId: string;
  readonly serverId: string;
  readonly installationId: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly grantNonce: string;
  readonly serverSignature: string;
}

/** Proof that an installation controls the key it presents for enrollment. */
export interface LingServerEnrollmentProofV1 {
  readonly version: typeof LING_SERVER_CONNECTIVITY_PROTOCOL_VERSION;
  readonly grantId: string;
  readonly serverId: string;
  readonly installationId: string;
  readonly peerId?: string;
  readonly peerKind: LingServerPeerKindV1;
  readonly publicKeyJwk: RemoteP256PublicJwkV1;
  readonly publicKeyFingerprint: string;
  readonly requestedAt: string;
  readonly requestNonce: string;
  readonly peerSignature: string;
}

export interface LingServerPeerEnrollmentV1 {
  readonly version: typeof LING_SERVER_CONNECTIVITY_PROTOCOL_VERSION;
  readonly serverId: string;
  readonly peerId: string;
  readonly peerKind: LingServerPeerKindV1;
  readonly installationId: string;
  readonly peerEpoch: number;
  readonly publicKeyJwk: RemoteP256PublicJwkV1;
  readonly publicKeyFingerprint: string;
  readonly enrolledAt: string;
  readonly serverIdentityEpoch: number;
  readonly serverSignature: string;
}

export interface LingServerRouteLeaseV1 {
  readonly version: typeof LING_SERVER_CONNECTIVITY_PROTOCOL_VERSION;
  readonly routeId: string;
  readonly serverId: string;
  readonly peerId: string;
  readonly peerEpoch: number;
  readonly kind: LingServerRouteKindV1;
  readonly issuedAt: string;
  readonly expiresAt: string;
  /** Stable digest of the selected ICE/transport parameters; raw candidates stay endpoint-local. */
  readonly routeMetadataDigest: string;
  /** Opaque credential for the WebSocket relay. TURN credentials are issued separately to each peer. */
  readonly relayCredential?: string;
  readonly serverSignature: string;
}

export interface LingServerPeerRevocationV1 {
  readonly version: typeof LING_SERVER_CONNECTIVITY_PROTOCOL_VERSION;
  readonly serverId: string;
  readonly peerId: string;
  readonly revokedAt: string;
  readonly revocationEpoch: number;
  readonly reason: LingServerRevocationReasonV1;
  readonly serverSignature: string;
}

export interface LingServerResumeCursorV1 {
  readonly streamId: string;
  readonly snapshotId: string;
  readonly lastAckServerSeq: number;
  readonly hasMaterializedSnapshot: true;
}

export interface LingServerResumeRequestV1 {
  readonly version: typeof LING_SERVER_CONNECTIVITY_PROTOCOL_VERSION;
  readonly serverId: string;
  readonly peerId: string;
  readonly peerEpoch: number;
  readonly cursors: readonly LingServerResumeCursorV1[];
  readonly requestedAt: string;
  readonly requestNonce: string;
  readonly receiptBinding?: "request_nonce";
  readonly peerSignature: string;
}

export interface LingServerResumeReceiptV1 {
  readonly version: typeof LING_SERVER_CONNECTIVITY_PROTOCOL_VERSION;
  readonly serverId: string;
  readonly peerId: string;
  readonly peerEpoch: number;
  readonly accepted: boolean;
  readonly requestNonce?: string;
  readonly cursors: readonly LingServerResumeCursorV1[];
  readonly generatedAt: string;
  readonly serverSignature: string;
}
