import type { DeviceGraphOwnerKindV1 } from "./device-fabric.js";
import { DEVICE_GRAPH_OWNER_KINDS_V1 } from "./device-fabric.js";
import type { DeviceSecretReferenceV1 } from "./device-safety.js";
import { isDeviceSecretReferenceV1 } from "./device-safety.js";

export const DEVICE_CREDENTIAL_DELIVERY_SCHEMA_VERSION_V1 = "1.0" as const;
export const DEVICE_CREDENTIAL_DELIVERY_STATES_V1 = [
  "pending",
  "delivered",
  "acknowledged",
  "failed",
  "unknown",
  "revoked",
] as const;
export type DeviceCredentialDeliveryStateV1 = (typeof DEVICE_CREDENTIAL_DELIVERY_STATES_V1)[number];
export const DEVICE_CREDENTIAL_DELIVERY_FAILURES_V1 = [
  "missing",
  "denied",
  "expired",
  "target_mismatch",
  "revision_mismatch",
  "broker_unavailable",
  "route_stale",
  "credential_changed",
] as const;
export type DeviceCredentialDeliveryFailureV1 = (typeof DEVICE_CREDENTIAL_DELIVERY_FAILURES_V1)[number];

/** Metadata-only lease for delivering a credential to one authorized runtime. */
export interface DeviceCredentialDeliveryLeaseV1 {
  readonly schemaVersion: typeof DEVICE_CREDENTIAL_DELIVERY_SCHEMA_VERSION_V1;
  readonly leaseId: string;
  readonly ownerScope: string;
  readonly targetDeviceId: string;
  readonly credentialId: string;
  readonly credentialRevision: string;
  readonly credentialFingerprint: string;
  readonly recipientOwnerKind: DeviceGraphOwnerKindV1;
  readonly recipientOwnerId: string;
  readonly routeRevision: string;
  readonly actionId: string;
  readonly secretReference: DeviceSecretReferenceV1;
  readonly state: DeviceCredentialDeliveryStateV1;
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly updatedAt: string;
  readonly journalRevision: number;
  readonly evidenceRefs: readonly string[];
  readonly failureCode?: DeviceCredentialDeliveryFailureV1;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown, max = 512): value is string => typeof value === "string" && value.length > 0 && value.length <= max;
const isTimestamp = (value: unknown): value is string => isText(value, 80) && Number.isFinite(Date.parse(value));
const isInteger = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(value).every(key => keys.includes(key));
const isChoice = <T extends string>(value: unknown, choices: readonly T[]): value is T => typeof value === "string" && choices.includes(value as T);

export function isDeviceCredentialDeliveryLeaseV1(value: unknown): value is DeviceCredentialDeliveryLeaseV1 {
  if (!isRecord(value) || !hasOnly(value, [
    "schemaVersion", "leaseId", "ownerScope", "targetDeviceId", "credentialId", "credentialRevision",
    "credentialFingerprint", "recipientOwnerKind", "recipientOwnerId", "routeRevision", "actionId",
    "secretReference", "state", "issuedAt", "expiresAt", "updatedAt", "journalRevision", "evidenceRefs", "failureCode",
  ])) return false;
  return value.schemaVersion === DEVICE_CREDENTIAL_DELIVERY_SCHEMA_VERSION_V1
    && isText(value.leaseId, 256)
    && isText(value.ownerScope)
    && isText(value.targetDeviceId)
    && isText(value.credentialId)
    && isText(value.credentialRevision, 128)
    && isText(value.credentialFingerprint, 256)
    && isChoice(value.recipientOwnerKind, DEVICE_GRAPH_OWNER_KINDS_V1)
    && isText(value.recipientOwnerId)
    && isText(value.routeRevision, 128)
    && isText(value.actionId, 256)
    && isDeviceSecretReferenceV1(value.secretReference)
    && value.secretReference.targetDeviceId === value.targetDeviceId
    && isChoice(value.state, DEVICE_CREDENTIAL_DELIVERY_STATES_V1)
    && isTimestamp(value.issuedAt)
    && isTimestamp(value.expiresAt)
    && Date.parse(value.expiresAt) > Date.parse(value.issuedAt)
    && isTimestamp(value.updatedAt)
    && isInteger(value.journalRevision)
    && Array.isArray(value.evidenceRefs)
    && value.evidenceRefs.length <= 256
    && value.evidenceRefs.every(item => isText(item, 512))
    && new Set(value.evidenceRefs).size === value.evidenceRefs.length
    && (value.failureCode === undefined || isChoice(value.failureCode, DEVICE_CREDENTIAL_DELIVERY_FAILURES_V1));
}
