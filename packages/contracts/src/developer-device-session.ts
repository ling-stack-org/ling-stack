import { DEVICE_TRANSPORTS_V1, type DeviceKindV1, type DeviceTaskStatusV1, type DeviceTransportV1, type JsonValue } from "./device.js";

export const DEVELOPER_DEVICE_SESSION_SCHEMA_VERSION_V1 = "1.0" as const;

export const DEVELOPER_SESSION_MODES_V1 = ["standard", "developer"] as const;
export type DeveloperSessionModeV1 = (typeof DEVELOPER_SESSION_MODES_V1)[number];

export const DEVELOPER_SESSION_STATES_V1 = [
  "created", "authorized", "running", "suspended", "reconnecting", "completed", "failed", "revoked",
] as const;
export type DeveloperSessionStateV1 = (typeof DEVELOPER_SESSION_STATES_V1)[number];

export const DEVELOPER_JOB_KINDS_V1 = ["build", "install", "launch", "test", "logs", "debug", "vendor_maintenance"] as const;
export type DeveloperJobKindV1 = (typeof DEVELOPER_JOB_KINDS_V1)[number];
export const DEVELOPER_JOB_STATES_V1 = ["queued", "running", "succeeded", "failed", "unknown", "cancelled"] as const;
export type DeveloperJobStateV1 = (typeof DEVELOPER_JOB_STATES_V1)[number];
export const DEVELOPER_JOB_ERROR_CODES_V1 = ["authorization_expired", "target_changed", "tool_unavailable", "artifact_mismatch", "connection_lost", "unknown_outcome"] as const;
export type DeveloperJobErrorCodeV1 = (typeof DEVELOPER_JOB_ERROR_CODES_V1)[number];

export interface DeveloperTargetPinV1 {
  readonly deviceId: string;
  readonly kind: DeviceKindV1;
  readonly connectionRevision: string;
  readonly profileRevision: string;
  readonly authorizationRevision: string;
  readonly transports: readonly DeviceTransportV1[];
}

/**
 * Opaque lease issued by a supervised native executor. The session manager
 * validates its binding and expiry, while the trusted supervisor callback
 * validates the process nonce and proof. A lease is required for recovery.
 */
export interface DeveloperDeviceExecutorLeaseV1 {
  readonly schemaVersion: "1.0";
  readonly leaseId: string;
  readonly sessionId: string;
  readonly jobId: string;
  readonly executorId: string;
  readonly processNonce: string;
  readonly targetDeviceId: string;
  readonly connectionRevision: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
}

export interface DeveloperArtifactPinV1 {
  readonly artifactId: string;
  readonly contentSha256: string;
  readonly packageIdentity?: string;
  readonly signingIdentity?: string;
  readonly createdAt: string;
}

export interface DeveloperToolBindingV1 {
  readonly toolId: string;
  readonly toolVersion: string;
  readonly kind: "ssh" | "adb" | "vendor" | "compiler" | "test_runner" | "debugger";
  readonly executableRef: string;
  readonly targetDeviceId?: string;
  readonly status: "available" | "unavailable" | "expired";
}

export interface DeveloperJobRecordV1 {
  readonly jobId: string;
  readonly kind: DeveloperJobKindV1;
  readonly state: DeveloperJobStateV1;
  readonly sessionId: string;
  readonly targetDeviceId?: string;
  readonly artifact?: DeveloperArtifactPinV1;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly reconnectRevision: number;
  readonly outputRefs: readonly string[];
  readonly errorCode?: DeveloperJobErrorCodeV1;
}

export interface DeveloperDeviceSessionV1 {
  readonly schemaVersion: typeof DEVELOPER_DEVICE_SESSION_SCHEMA_VERSION_V1;
  readonly sessionId: string;
  readonly ownerId: string;
  readonly workspaceId: string;
  readonly mode: DeveloperSessionModeV1;
  readonly state: DeveloperSessionStateV1;
  readonly target: DeveloperTargetPinV1;
  readonly effectiveCapabilities: readonly string[];
  readonly tools: readonly DeveloperToolBindingV1[];
  readonly jobs: readonly DeveloperJobRecordV1[];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lastReconciledAt?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown, max = 512): value is string => typeof value === "string" && value.length > 0 && value.length <= max;
const isTimestamp = (value: unknown): value is string => isText(value, 80) && Number.isFinite(Date.parse(value));
const isInteger = (value: unknown, min = 0): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= min;
const isChoice = <T extends string>(value: unknown, choices: readonly T[]): value is T => typeof value === "string" && choices.includes(value as T);
const isStringArray = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(item => isText(item));
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).every(key => keys.includes(key));
const isJsonValue = (value: unknown): value is JsonValue => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (!isRecord(value)) return false;
  return Object.values(value).every(isJsonValue);
};

export function isDeveloperTargetPinV1(value: unknown): value is DeveloperTargetPinV1 {
  return isRecord(value) && hasOnly(value, ["deviceId", "kind", "connectionRevision", "profileRevision", "authorizationRevision", "transports"])
    && isText(value.deviceId) && isChoice(value.kind, ["pc", "linux", "android", "vehicle", "head_unit", "hardware", "home_assistant", "router", "printer", "other"] as const)
    && isText(value.connectionRevision) && isText(value.profileRevision) && isText(value.authorizationRevision)
    && Array.isArray(value.transports) && value.transports.length > 0 && value.transports.every(item => isChoice(item, DEVICE_TRANSPORTS_V1));
}

export function isDeveloperDeviceExecutorLeaseV1(value: unknown): value is DeveloperDeviceExecutorLeaseV1 {
  return isRecord(value) && hasOnly(value, ["schemaVersion", "leaseId", "sessionId", "jobId", "executorId", "processNonce", "targetDeviceId", "connectionRevision", "issuedAt", "expiresAt"])
    && value.schemaVersion === "1.0"
    && isText(value.leaseId) && isText(value.sessionId) && isText(value.jobId)
    && isText(value.executorId) && isText(value.processNonce) && isText(value.targetDeviceId)
    && isText(value.connectionRevision) && isTimestamp(value.issuedAt) && isTimestamp(value.expiresAt)
    && Date.parse(value.issuedAt) < Date.parse(value.expiresAt);
}

export function isDeveloperArtifactPinV1(value: unknown): value is DeveloperArtifactPinV1 {
  return isRecord(value) && hasOnly(value, ["artifactId", "contentSha256", "packageIdentity", "signingIdentity", "createdAt"])
    && isText(value.artifactId) && /^[a-f0-9]{64}$/u.test(String(value.contentSha256))
    && (value.packageIdentity === undefined || isText(value.packageIdentity))
    && (value.signingIdentity === undefined || isText(value.signingIdentity)) && isTimestamp(value.createdAt);
}

export function isDeveloperToolBindingV1(value: unknown): value is DeveloperToolBindingV1 {
  return isRecord(value) && hasOnly(value, ["toolId", "toolVersion", "kind", "executableRef", "targetDeviceId", "status"])
    && isText(value.toolId) && isText(value.toolVersion, 64)
    && isChoice(value.kind, ["ssh", "adb", "vendor", "compiler", "test_runner", "debugger"] as const)
    && isText(value.executableRef) && (value.targetDeviceId === undefined || isText(value.targetDeviceId))
    && isChoice(value.status, ["available", "unavailable", "expired"] as const);
}

export function isDeveloperJobRecordV1(value: unknown): value is DeveloperJobRecordV1 {
  return isRecord(value) && hasOnly(value, ["jobId", "kind", "state", "sessionId", "targetDeviceId", "artifact", "startedAt", "finishedAt", "reconnectRevision", "outputRefs", "errorCode"])
    && isText(value.jobId) && isChoice(value.kind, DEVELOPER_JOB_KINDS_V1) && isChoice(value.state, DEVELOPER_JOB_STATES_V1)
    && isText(value.sessionId) && (value.targetDeviceId === undefined || isText(value.targetDeviceId))
    && (value.artifact === undefined || isDeveloperArtifactPinV1(value.artifact))
    && (value.startedAt === undefined || isTimestamp(value.startedAt)) && (value.finishedAt === undefined || isTimestamp(value.finishedAt))
    && isInteger(value.reconnectRevision) && isStringArray(value.outputRefs)
    && (value.errorCode === undefined || isChoice(value.errorCode, DEVELOPER_JOB_ERROR_CODES_V1));
}

export function isDeveloperDeviceSessionV1(value: unknown): value is DeveloperDeviceSessionV1 {
  return isRecord(value) && hasOnly(value, ["schemaVersion", "sessionId", "ownerId", "workspaceId", "mode", "state", "target", "effectiveCapabilities", "tools", "jobs", "createdAt", "updatedAt", "lastReconciledAt"])
    && value.schemaVersion === DEVELOPER_DEVICE_SESSION_SCHEMA_VERSION_V1 && isText(value.sessionId) && isText(value.ownerId) && isText(value.workspaceId)
    && isChoice(value.mode, DEVELOPER_SESSION_MODES_V1) && isChoice(value.state, DEVELOPER_SESSION_STATES_V1)
    && isDeveloperTargetPinV1(value.target) && isStringArray(value.effectiveCapabilities)
    && Array.isArray(value.tools) && value.tools.every(isDeveloperToolBindingV1)
    && Array.isArray(value.jobs) && value.jobs.every(isDeveloperJobRecordV1)
    && isTimestamp(value.createdAt) && isTimestamp(value.updatedAt) && (value.lastReconciledAt === undefined || isTimestamp(value.lastReconciledAt));
}

export interface DeveloperJobOutputV1 { readonly jobId: string; readonly outputRef: string; readonly contentType: string; readonly digest: string; readonly redacted: boolean; readonly observedAt: string; readonly payload?: JsonValue; }

export function isDeveloperJobOutputV1(value: unknown): value is DeveloperJobOutputV1 {
  return isRecord(value) && hasOnly(value, ["jobId", "outputRef", "contentType", "digest", "redacted", "observedAt", "payload"])
    && isText(value.jobId) && isText(value.outputRef) && isText(value.contentType, 128)
    && /^[a-f0-9]{64}$/u.test(String(value.digest)) && typeof value.redacted === "boolean"
    && isTimestamp(value.observedAt) && (value.payload === undefined || isJsonValue(value.payload));
}
