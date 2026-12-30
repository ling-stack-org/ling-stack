import { DEVICE_TRANSPORTS_V1, type DeviceTransportV1 } from "./device.js";
import type { RemoteP256PublicJwkV1 } from "./remote-access.js";

export const EDGE_RUNTIME_SCHEMA_VERSION_V1 = "1.0" as const;

export const EDGE_RUNTIME_KINDS_V1 = [
  "linux_edge",
  "hardware_bridge",
  "vehicle_gateway",
  "home_controller",
] as const;
export type EdgeRuntimeKindV1 = (typeof EDGE_RUNTIME_KINDS_V1)[number];

export const EDGE_RUNTIME_STATUSES_V1 = [
  "enrollment_pending",
  "enrolled",
  "online",
  "degraded",
  "offline",
  "revoked",
  "retired",
] as const;
export type EdgeRuntimeStatusV1 = (typeof EDGE_RUNTIME_STATUSES_V1)[number];

export interface EdgeRuntimeIdentityV1 {
  readonly runtimeId: string;
  readonly ownerScope: string;
  readonly kind: EdgeRuntimeKindV1;
  readonly publicKeyFingerprint: string;
  readonly contractMajor: 1;
  readonly runtimeVersion: string;
  readonly runtimeEpoch: number;
}

export interface EdgeRuntimeEnrollmentGrantV1 {
  readonly grantId: string;
  readonly runtimeId: string;
  readonly ownerScope: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly challengeNonce: string;
  readonly allowedTransports: readonly DeviceTransportV1[];
}

export interface EdgeRuntimeKeyProofV1 {
  readonly runtimeId: string;
  readonly publicKeyFingerprint: string;
  readonly challengeNonce: string;
  readonly verifiedAt: string;
  /**
   * Optional in the original V1 enrollment shape. New runtimes should include
   * the public key and signature so the proof can be checked without trusting
   * a field-only assertion. Keeping the pair optional preserves old local
   * enrollment fixtures while allowing callers to require the cryptographic
   * form at their deployment boundary.
   */
  readonly publicKeyJwk?: RemoteP256PublicJwkV1;
  readonly signature?: string;
}

export type EdgeRuntimeCryptographicKeyProofV1 = EdgeRuntimeKeyProofV1 & {
  readonly publicKeyJwk: RemoteP256PublicJwkV1;
  readonly signature: string;
};

export const EDGE_RUNTIME_KEY_PROOF_SIGNING_DOMAIN_V1 = "ling-edge-runtime-key-proof-v1" as const;

/**
 * Stable bytes for the P-256 public-key fingerprint. The fixed key order is
 * the RFC 8785 sorted order used by Remote Protocol's public-JWK fingerprint.
 */
export function edgeRuntimePublicJwkBytesV1(jwk: RemoteP256PublicJwkV1): Uint8Array {
  const payload = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
  return new TextEncoder().encode(payload);
}

/**
 * Domain-separated bytes signed by an Edge runtime during enrollment.
 * `signature` is intentionally excluded and the public JWK is serialized in a
 * fixed key order so independent runtimes produce the same transcript.
 */
export function edgeRuntimeKeyProofSigningBytesV1(
  value: Omit<EdgeRuntimeKeyProofV1, "signature">,
): Uint8Array {
  const payload = JSON.stringify({
    runtimeId: value.runtimeId,
    publicKeyFingerprint: value.publicKeyFingerprint,
    challengeNonce: value.challengeNonce,
    verifiedAt: value.verifiedAt,
    ...(value.publicKeyJwk === undefined ? {} : {
      publicKeyJwk: {
        crv: value.publicKeyJwk.crv,
        kty: value.publicKeyJwk.kty,
        x: value.publicKeyJwk.x,
        y: value.publicKeyJwk.y,
      },
    }),
  });
  const domain = new TextEncoder().encode(EDGE_RUNTIME_KEY_PROOF_SIGNING_DOMAIN_V1);
  const body = new TextEncoder().encode(payload);
  const output = new Uint8Array(domain.length + 1 + body.length);
  output.set(domain, 0);
  output[domain.length] = 0;
  output.set(body, domain.length + 1);
  return output;
}

export interface EdgeBridgeBindingV1 {
  readonly bindingId: string;
  readonly runtimeId: string;
  readonly deviceId: string;
  readonly transport: DeviceTransportV1;
  readonly channelRef: string;
  readonly protocolProfileId: string;
  readonly connectionRevision: string;
  readonly active: boolean;
}

export interface EdgeRuntimeHealthV1 {
  readonly status: EdgeRuntimeStatusV1;
  readonly observedAt: string;
  readonly journalHead: number;
  readonly activeLeaseCount: number;
  readonly lastErrorCode?: "connection_failed" | "device_offline" | "service_unavailable" | "target_changed";
}

export interface EdgeRuntimeRecordV1 {
  readonly schemaVersion: typeof EDGE_RUNTIME_SCHEMA_VERSION_V1;
  readonly identity: EdgeRuntimeIdentityV1;
  readonly health: EdgeRuntimeHealthV1;
  /** Records without a saved transport grant need enrollment before dispatching a bridge operation. */
  readonly allowedTransports?: readonly DeviceTransportV1[];
  readonly bindings: readonly EdgeBridgeBindingV1[];
  readonly enrolledAt?: string;
  readonly revokedAt?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

const isTimestamp = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));

const isInteger = (value: unknown, minimum = 1): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;

const isChoice = <T extends string>(value: unknown, choices: readonly T[]): value is T =>
  typeof value === "string" && choices.includes(value as T);

const isBase64Url = (value: unknown, length: number): value is string =>
  typeof value === "string" && value.length === length && /^[A-Za-z0-9_-]+$/.test(value);

const isP256PublicJwk = (value: unknown): value is RemoteP256PublicJwkV1 =>
  isRecord(value)
  && hasOnlyKeys(value, ["kty", "crv", "x", "y"])
  && value.kty === "EC"
  && value.crv === "P-256"
  && isBase64Url(value.x, 43)
  && isBase64Url(value.y, 43);

const isEs256Signature = (value: unknown): value is string => isBase64Url(value, 86);

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every(key => allowed.has(key));
};

const isTransport = (value: unknown): value is DeviceTransportV1 =>
  isChoice(value, DEVICE_TRANSPORTS_V1);

export function isEdgeRuntimeIdentityV1(value: unknown): value is EdgeRuntimeIdentityV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, ["runtimeId", "ownerScope", "kind", "publicKeyFingerprint", "contractMajor", "runtimeVersion", "runtimeEpoch"])) return false;
  return isString(value.runtimeId)
    && isString(value.ownerScope)
    && isChoice(value.kind, EDGE_RUNTIME_KINDS_V1)
    && isString(value.publicKeyFingerprint, 128)
    && value.contractMajor === 1
    && isString(value.runtimeVersion, 64)
    && isInteger(value.runtimeEpoch);
}

export function isEdgeRuntimeEnrollmentGrantV1(value: unknown): value is EdgeRuntimeEnrollmentGrantV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, ["grantId", "runtimeId", "ownerScope", "issuedAt", "expiresAt", "challengeNonce", "allowedTransports"])) return false;
  return isString(value.grantId)
    && isString(value.runtimeId)
    && isString(value.ownerScope)
    && isTimestamp(value.issuedAt)
    && isTimestamp(value.expiresAt)
    && isString(value.challengeNonce, 256)
    && Array.isArray(value.allowedTransports)
    && value.allowedTransports.length > 0
    && value.allowedTransports.every(isTransport);
}

export function isEdgeRuntimeKeyProofV1(value: unknown): value is EdgeRuntimeKeyProofV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["runtimeId", "publicKeyFingerprint", "challengeNonce", "verifiedAt", "publicKeyJwk", "signature"])
    && isString(value.runtimeId)
    && isString(value.publicKeyFingerprint, 128)
    && isString(value.challengeNonce, 256)
    && isTimestamp(value.verifiedAt)
    && (value.publicKeyJwk === undefined || isP256PublicJwk(value.publicKeyJwk))
    && (value.signature === undefined || isEs256Signature(value.signature))
    && ((value.publicKeyJwk === undefined) === (value.signature === undefined));
}

export function isEdgeRuntimeCryptographicKeyProofV1(value: unknown): value is EdgeRuntimeCryptographicKeyProofV1 {
  return isEdgeRuntimeKeyProofV1(value)
    && value.publicKeyJwk !== undefined
    && value.signature !== undefined;
}

export function isEdgeBridgeBindingV1(value: unknown): value is EdgeBridgeBindingV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["bindingId", "runtimeId", "deviceId", "transport", "channelRef", "protocolProfileId", "connectionRevision", "active"])
    && isString(value.bindingId)
    && isString(value.runtimeId)
    && isString(value.deviceId)
    && isTransport(value.transport)
    && isString(value.channelRef)
    && isString(value.protocolProfileId)
    && isString(value.connectionRevision, 128)
    && typeof value.active === "boolean";
}

export function isEdgeRuntimeHealthV1(value: unknown): value is EdgeRuntimeHealthV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["status", "observedAt", "journalHead", "activeLeaseCount", "lastErrorCode"])
    && isChoice(value.status, EDGE_RUNTIME_STATUSES_V1)
    && isTimestamp(value.observedAt)
    && isInteger(value.journalHead, 0)
    && isInteger(value.activeLeaseCount, 0)
    && (value.lastErrorCode === undefined || isChoice(value.lastErrorCode, ["connection_failed", "device_offline", "service_unavailable", "target_changed"] as const));
}

export function isEdgeRuntimeRecordV1(value: unknown): value is EdgeRuntimeRecordV1 {
  if (!isRecord(value)
    || !hasOnlyKeys(value, ["schemaVersion", "identity", "health", "allowedTransports", "bindings", "enrolledAt", "revokedAt"])
    || value.schemaVersion !== EDGE_RUNTIME_SCHEMA_VERSION_V1
    || !isEdgeRuntimeIdentityV1(value.identity)
    || !isEdgeRuntimeHealthV1(value.health)
    || !Array.isArray(value.bindings) || value.bindings.length > 256
    || !value.bindings.every(isEdgeBridgeBindingV1)
    || (value.enrolledAt !== undefined && !isTimestamp(value.enrolledAt))
    || (value.revokedAt !== undefined && !isTimestamp(value.revokedAt))) return false;
  const { identity, bindings, allowedTransports } = value;
  if (allowedTransports !== undefined && (!Array.isArray(allowedTransports) || !allowedTransports.length
    || !allowedTransports.every(isTransport) || new Set(allowedTransports).size !== allowedTransports.length)) return false;
  return new Set(bindings.map(binding => binding.bindingId)).size === bindings.length
    && bindings.every(binding => binding.runtimeId === identity.runtimeId
      && (!binding.active || allowedTransports === undefined || allowedTransports.includes(binding.transport)));
}
