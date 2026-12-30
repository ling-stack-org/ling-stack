import { DEVICE_KINDS_V1 } from "./device.js";
import type { DeviceKindV1, DeviceObservationQualityV1 } from "./device.js";

export const DEVICE_LIFECYCLE_SCHEMA_VERSION_V1 = "1.0" as const;
export const DEVICE_LIFECYCLE_STATES_V1 = ["enrolling", "active", "maintenance", "degraded", "retired"] as const;
export type DeviceLifecycleStateV1 = (typeof DEVICE_LIFECYCLE_STATES_V1)[number];
export const DEVICE_ACCESS_SCOPES_V1 = ["read", "developer", "operator", "owner"] as const;
export type DeviceAccessScopeV1 = (typeof DEVICE_ACCESS_SCOPES_V1)[number];
export const DEVICE_LIFECYCLE_HEALTH_V1 = ["healthy", "degraded", "offline", "incompatible"] as const;
export type DeviceLifecycleHealthV1 = (typeof DEVICE_LIFECYCLE_HEALTH_V1)[number];

export interface DeviceOwnershipRevisionV1 {
  readonly ownerScope: string;
  readonly revision: string;
  readonly changedAt: string;
  readonly changedBy: string;
}
export interface DeviceAccessGrantV1 {
  readonly principalId: string;
  readonly scope: DeviceAccessScopeV1;
  readonly readOnly: boolean;
  readonly revision: string;
  readonly expiresAt?: string;
}
export interface DeviceCredentialRevisionV1 {
  readonly credentialId: string;
  readonly revision: string;
  readonly fingerprint: string;
  readonly issuedAt: string;
  readonly expiresAt?: string;
  readonly revokedAt?: string;
}
export interface DeviceRuntimeProfileV1 {
  readonly profileId: string;
  readonly revision: string;
  readonly adapterId: string;
  readonly adapterVersion: string;
  readonly protocolProfileId?: string;
  readonly firmwareRange?: string;
  readonly restoredFromRevision?: string;
}
export interface DeviceLifecycleHealthRecordV1 {
  readonly state: DeviceLifecycleHealthV1;
  readonly observedAt: string;
  readonly quality: DeviceObservationQualityV1;
  readonly runtimeVersion: string;
  readonly adapterVersion: string;
  readonly firmwareVersion?: string;
  readonly compatibilityKey: string;
  readonly reason?: string;
}
export interface DeviceLifecycleRecordV1 {
  readonly schemaVersion: typeof DEVICE_LIFECYCLE_SCHEMA_VERSION_V1;
  readonly deviceId: string;
  readonly kind: DeviceKindV1;
  readonly lifecycleState: DeviceLifecycleStateV1;
  readonly lifecycleRevision: string;
  readonly ownership: DeviceOwnershipRevisionV1;
  readonly accessGrants: readonly DeviceAccessGrantV1[];
  readonly credential: DeviceCredentialRevisionV1;
  readonly profile: DeviceRuntimeProfileV1;
  readonly profileHistory?: readonly DeviceRuntimeProfileV1[];
  readonly health: DeviceLifecycleHealthRecordV1;
  readonly enrolledAt: string;
  readonly retiredAt?: string;
}

const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 512): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const ts = (v: unknown): v is string => str(v, 80) && Number.isFinite(Date.parse(v));
const choice = <T extends string>(v: unknown, xs: readonly T[]): v is T => typeof v === "string" && xs.includes(v as T);
const only = (v: Record<string, unknown>, keys: readonly string[]) => Object.keys(v).every(k => keys.includes(k));
const integer = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const quality = (v: unknown): v is DeviceObservationQualityV1 => choice(v, ["good", "degraded", "stale", "unknown"] as const);

export function isDeviceOwnershipRevisionV1(v: unknown): v is DeviceOwnershipRevisionV1 {
  return record(v) && only(v, ["ownerScope", "revision", "changedAt", "changedBy"]) && str(v.ownerScope) && str(v.revision) && ts(v.changedAt) && str(v.changedBy);
}
export function isDeviceAccessGrantV1(v: unknown): v is DeviceAccessGrantV1 {
  return record(v) && only(v, ["principalId", "scope", "readOnly", "revision", "expiresAt"]) && str(v.principalId) && choice(v.scope, DEVICE_ACCESS_SCOPES_V1) && typeof v.readOnly === "boolean" && (v.scope !== "read" || v.readOnly) && str(v.revision) && (v.expiresAt === undefined || ts(v.expiresAt));
}
export function isDeviceCredentialRevisionV1(v: unknown): v is DeviceCredentialRevisionV1 {
  return record(v) && only(v, ["credentialId", "revision", "fingerprint", "issuedAt", "expiresAt", "revokedAt"]) && str(v.credentialId) && str(v.revision) && str(v.fingerprint, 256) && ts(v.issuedAt) && (v.expiresAt === undefined || ts(v.expiresAt)) && (v.revokedAt === undefined || ts(v.revokedAt));
}
export function isDeviceRuntimeProfileV1(v: unknown): v is DeviceRuntimeProfileV1 {
  return record(v) && only(v, ["profileId", "revision", "adapterId", "adapterVersion", "protocolProfileId", "firmwareRange", "restoredFromRevision"]) && str(v.profileId) && str(v.revision) && str(v.adapterId) && str(v.adapterVersion) && (v.protocolProfileId === undefined || str(v.protocolProfileId)) && (v.firmwareRange === undefined || str(v.firmwareRange)) && (v.restoredFromRevision === undefined || str(v.restoredFromRevision));
}
export function isDeviceLifecycleHealthRecordV1(v: unknown): v is DeviceLifecycleHealthRecordV1 {
  return record(v) && only(v, ["state", "observedAt", "quality", "runtimeVersion", "adapterVersion", "firmwareVersion", "compatibilityKey", "reason"]) && choice(v.state, DEVICE_LIFECYCLE_HEALTH_V1) && ts(v.observedAt) && quality(v.quality) && str(v.runtimeVersion) && str(v.adapterVersion) && (v.firmwareVersion === undefined || str(v.firmwareVersion)) && str(v.compatibilityKey) && (v.reason === undefined || str(v.reason));
}
export function isDeviceLifecycleRecordV1(v: unknown): v is DeviceLifecycleRecordV1 {
  return record(v) && only(v, ["schemaVersion", "deviceId", "kind", "lifecycleState", "lifecycleRevision", "ownership", "accessGrants", "credential", "profile", "profileHistory", "health", "enrolledAt", "retiredAt"]) && v.schemaVersion === DEVICE_LIFECYCLE_SCHEMA_VERSION_V1 && str(v.deviceId) && choice(v.kind, DEVICE_KINDS_V1) && choice(v.lifecycleState, DEVICE_LIFECYCLE_STATES_V1) && str(v.lifecycleRevision) && isDeviceOwnershipRevisionV1(v.ownership) && Array.isArray(v.accessGrants) && v.accessGrants.every(isDeviceAccessGrantV1) && isDeviceCredentialRevisionV1(v.credential) && isDeviceRuntimeProfileV1(v.profile) && (v.profileHistory === undefined || (Array.isArray(v.profileHistory) && v.profileHistory.length <= 64 && v.profileHistory.every(isDeviceRuntimeProfileV1))) && isDeviceLifecycleHealthRecordV1(v.health) && ts(v.enrolledAt) && (v.retiredAt === undefined || ts(v.retiredAt));
}
export function isDeviceLifecycleDispatchableV1(v: DeviceLifecycleRecordV1, now: string): boolean {
  return isDeviceLifecycleRecordV1(v) && v.lifecycleState !== "retired" && v.retiredAt === undefined
    && v.credential.revokedAt === undefined && (v.credential.expiresAt === undefined || Date.parse(v.credential.expiresAt) > Date.parse(now));
}
export interface DeviceLifecycleCompatibilityProjectionV1 { readonly compatible: boolean; readonly reasons: readonly string[]; }
export function projectDeviceLifecycleCompatibilityV1(recordValue: DeviceLifecycleRecordV1, expected: { runtimeVersion: string; adapterId: string; adapterVersion: string; firmwareVersion?: string }): DeviceLifecycleCompatibilityProjectionV1 {
  const reasons: string[] = [];
  if (recordValue.profile.adapterId !== expected.adapterId) reasons.push("adapter_mismatch");
  if (recordValue.profile.adapterVersion !== expected.adapterVersion) reasons.push("adapter_version_mismatch");
  if (recordValue.health.runtimeVersion !== expected.runtimeVersion) reasons.push("runtime_mismatch");
  if (expected.firmwareVersion !== undefined && recordValue.health.firmwareVersion !== expected.firmwareVersion) reasons.push("firmware_mismatch");
  if (recordValue.health.state === "incompatible") reasons.push("health_incompatible");
  return { compatible: reasons.length === 0, reasons };
}
