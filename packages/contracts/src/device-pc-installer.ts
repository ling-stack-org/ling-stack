import type { JsonValue } from "./device.js";

export const PC_INSTALLER_SCHEMA_VERSION_V1 = "1.0" as const;

export const PC_INSTALLER_OPERATIONS_V1 = ["install", "update", "revoke", "uninstall"] as const;
export type PcInstallerOperationV1 = (typeof PC_INSTALLER_OPERATIONS_V1)[number];

export const PC_INSTALLER_STATES_V1 = [
  "planned", "approved", "executing", "verifying", "completed", "failed", "unknown", "revoked", "uninstalled",
] as const;
export type PcInstallerStateV1 = (typeof PC_INSTALLER_STATES_V1)[number];

export const PC_INSTALLER_READBACK_STATES_V1 = ["installed", "revoked", "absent"] as const;
export type PcInstallerReadbackStateV1 = (typeof PC_INSTALLER_READBACK_STATES_V1)[number];

export const PC_INSTALLER_PRIVILEGES_V1 = ["user", "elevated"] as const;
export type PcInstallerPrivilegeV1 = (typeof PC_INSTALLER_PRIVILEGES_V1)[number];

export interface PcInstallerPackageV1 {
  readonly packageId: string;
  readonly version: string;
  readonly contentSha256: string;
}

export interface PcInstallerScopeV1 {
  readonly scopeId: string;
  readonly root: string;
  readonly privilege: PcInstallerPrivilegeV1;
}

export interface PcInstallerBindingV1 {
  readonly stableHostId: string;
  readonly connectionRevision: string;
  readonly scopeId: string;
}

export interface PcInstallerApprovalV1 {
  readonly approvalId: string;
  readonly actionDigest: string;
  readonly approvedAt: string;
  readonly expiresAt: string;
}

export interface PcInstallerReadbackV1 {
  readonly state: PcInstallerReadbackStateV1;
  readonly package: PcInstallerPackageV1;
  readonly binding: PcInstallerBindingV1;
  readonly observedAt: string;
  readonly details?: JsonValue;
}

export interface PcInstallerPlanInputV1 {
  readonly installerId?: string;
  readonly ownerScope: string;
  readonly deviceId: string;
  readonly operation: PcInstallerOperationV1;
  readonly package: PcInstallerPackageV1;
  readonly binding: PcInstallerBindingV1;
  readonly scope: PcInstallerScopeV1;
}

export interface PcInstallerRecordV1 extends PcInstallerPlanInputV1 {
  readonly schemaVersion: typeof PC_INSTALLER_SCHEMA_VERSION_V1;
  readonly installerId: string;
  readonly actionDigest: string;
  readonly state: PcInstallerStateV1;
  readonly attempt: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly approval?: PcInstallerApprovalV1;
  readonly readback?: PcInstallerReadbackV1;
  readonly failure?: {
    readonly code: string;
    readonly message: string;
    readonly at: string;
  };
  readonly evidenceRefs: readonly string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown, max = 512): value is string => typeof value === "string" && value.length > 0 && value.length <= max;
const isTimestamp = (value: unknown): value is string => isText(value, 80) && Number.isFinite(Date.parse(value));
const isDigest = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const isChoice = <T extends string>(value: unknown, choices: readonly T[]): value is T => typeof value === "string" && choices.includes(value as T);
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(value).every(key => keys.includes(key));
const isInteger = (value: unknown, minimum = 0): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (!isRecord(value)) return false;
  return Object.values(value).every(isJsonValue);
}

export function isPcInstallerPackageV1(value: unknown): value is PcInstallerPackageV1 {
  return isRecord(value) && hasOnly(value, ["packageId", "version", "contentSha256"])
    && isText(value.packageId, 256) && isText(value.version, 128) && isDigest(value.contentSha256);
}

export function isPcInstallerScopeV1(value: unknown): value is PcInstallerScopeV1 {
  return isRecord(value) && hasOnly(value, ["scopeId", "root", "privilege"])
    && isText(value.scopeId, 128) && isText(value.root, 1024)
    && isChoice(value.privilege, PC_INSTALLER_PRIVILEGES_V1);
}

export function isPcInstallerBindingV1(value: unknown): value is PcInstallerBindingV1 {
  return isRecord(value) && hasOnly(value, ["stableHostId", "connectionRevision", "scopeId"])
    && isText(value.stableHostId, 256) && isText(value.connectionRevision, 128) && isText(value.scopeId, 128);
}

export function isPcInstallerApprovalV1(value: unknown): value is PcInstallerApprovalV1 {
  return isRecord(value) && hasOnly(value, ["approvalId", "actionDigest", "approvedAt", "expiresAt"])
    && isText(value.approvalId, 256) && isDigest(value.actionDigest)
    && isTimestamp(value.approvedAt) && isTimestamp(value.expiresAt);
}

export function isPcInstallerReadbackV1(value: unknown): value is PcInstallerReadbackV1 {
  return isRecord(value) && hasOnly(value, ["state", "package", "binding", "observedAt", "details"])
    && isChoice(value.state, PC_INSTALLER_READBACK_STATES_V1)
    && isPcInstallerPackageV1(value.package) && isPcInstallerBindingV1(value.binding)
    && isTimestamp(value.observedAt) && (value.details === undefined || isJsonValue(value.details));
}

export function isPcInstallerPlanInputV1(value: unknown): value is PcInstallerPlanInputV1 {
  return isRecord(value) && hasOnly(value, ["installerId", "ownerScope", "deviceId", "operation", "package", "binding", "scope"])
    && (value.installerId === undefined || isText(value.installerId, 256))
    && isText(value.ownerScope, 512) && isText(value.deviceId, 256)
    && isChoice(value.operation, PC_INSTALLER_OPERATIONS_V1)
    && isPcInstallerPackageV1(value.package) && isPcInstallerBindingV1(value.binding)
    && isPcInstallerScopeV1(value.scope) && value.scope.scopeId === value.binding.scopeId;
}

export function isPcInstallerRecordV1(value: unknown): value is PcInstallerRecordV1 {
  if (!isRecord(value) || !hasOnly(value, [
    "schemaVersion", "installerId", "ownerScope", "deviceId", "operation", "package", "binding", "scope",
    "actionDigest", "state", "attempt", "createdAt", "updatedAt", "approval", "readback", "failure", "evidenceRefs",
  ])) return false;
  const failure = value.failure;
  return value.schemaVersion === PC_INSTALLER_SCHEMA_VERSION_V1
    && isText(value.installerId, 256) && isText(value.ownerScope, 512) && isText(value.deviceId, 256)
    && isChoice(value.operation, PC_INSTALLER_OPERATIONS_V1)
    && isPcInstallerPackageV1(value.package) && isPcInstallerBindingV1(value.binding) && isPcInstallerScopeV1(value.scope)
    && value.scope.scopeId === value.binding.scopeId && isDigest(value.actionDigest)
    && isChoice(value.state, PC_INSTALLER_STATES_V1) && isInteger(value.attempt, 1)
    && isTimestamp(value.createdAt) && isTimestamp(value.updatedAt)
    && (value.approval === undefined || isPcInstallerApprovalV1(value.approval))
    && (value.readback === undefined || isPcInstallerReadbackV1(value.readback))
    && (failure === undefined || (isRecord(failure) && hasOnly(failure, ["code", "message", "at"])
      && isText(failure.code, 128) && isText(failure.message, 1024) && isTimestamp(failure.at)))
    && Array.isArray(value.evidenceRefs) && value.evidenceRefs.length <= 64
    && value.evidenceRefs.every(entry => isText(entry, 512));
}
