import type { CapabilitySideEffectV1, JsonValue } from "./device.js";

export const DEVICE_SAFETY_SCHEMA_VERSION_V1 = "1.0" as const;

export const DEVICE_PHYSICAL_PRECONDITION_KINDS_V1 = [
  "parked",
  "ignition_off",
  "external_power",
  "maintenance_mode",
  "user_present",
  "network_isolated",
  "device_online",
  "bridge_attached",
  "custom",
] as const;
export type DevicePhysicalPreconditionKindV1 = (typeof DEVICE_PHYSICAL_PRECONDITION_KINDS_V1)[number];

export const DEVICE_SAFETY_EVIDENCE_SOURCES_V1 = ["operator", "device_readback", "certified_controller", "policy", "model_observation"] as const;
export type DeviceSafetyEvidenceSourceV1 = (typeof DEVICE_SAFETY_EVIDENCE_SOURCES_V1)[number];

export const DEVICE_SAFETY_EXECUTION_ROUTE_KINDS_V1 = ["certified_controller", "vendor_maintenance"] as const;
export type DeviceSafetyExecutionRouteKindV1 = (typeof DEVICE_SAFETY_EXECUTION_ROUTE_KINDS_V1)[number];

export const DEVICE_SAFETY_ATTEMPT_STATES_V1 = [
  "admitted",
  "executing",
  "cancellation_requested",
  "cancelled",
  "unknown",
  "recovery_required",
  "recovered",
  "failed",
  "verified",
  "revoked",
] as const;
export type DeviceSafetyAttemptStateV1 = (typeof DEVICE_SAFETY_ATTEMPT_STATES_V1)[number];

export const DEVICE_SECRET_USE_STATES_V1 = ["requested", "granted", "denied", "consumed", "failed"] as const;
export type DeviceSecretUseStateV1 = (typeof DEVICE_SECRET_USE_STATES_V1)[number];

export interface DevicePhysicalPreconditionV1 {
  readonly kind: DevicePhysicalPreconditionKindV1;
  readonly key?: string;
  readonly expected: JsonValue;
}

export interface DevicePhysicalEvidenceV1 {
  readonly precondition: DevicePhysicalPreconditionV1;
  readonly targetDeviceId: string;
  readonly observed: JsonValue;
  readonly source: DeviceSafetyEvidenceSourceV1;
  readonly evidenceRef: string;
  readonly observedAt: string;
  readonly freshnessUntil: string;
}

export interface DeviceSafetyAuthorityV1 {
  readonly authorityId: string;
  readonly targetDeviceId: string;
  readonly actionId: string;
  readonly approvalRevision: string;
  readonly grantedBy: "user" | "policy" | "certified_controller";
  readonly expiresAt: string;
}

/** Redacted handoff binding for safety-critical execution. It carries no secret material. */
export interface DeviceSafetyExecutionRouteV1 {
  readonly routeKind: DeviceSafetyExecutionRouteKindV1;
  readonly routeId: string;
  readonly routeRef: string;
  readonly targetDeviceId: string;
  readonly actionId: string;
  readonly approvalRevision: string;
  readonly readbackCapabilityId: string;
  readonly evidenceRefs: readonly string[];
  readonly expiresAt: string;
}

export interface DeviceSecretReferenceV1 {
  readonly ref: string;
  readonly targetDeviceId: string;
  readonly purpose: string;
  readonly revision: string;
  readonly expiresAt: string;
}

export interface DeviceSecretUseAuditV1 {
  readonly auditId: string;
  readonly actionId: string;
  readonly targetDeviceId: string;
  readonly secretRef: string;
  readonly state: DeviceSecretUseStateV1;
  readonly requestedAt: string;
  readonly completedAt?: string;
  readonly valueExposed: false;
  readonly failureCode?: "missing" | "denied" | "expired" | "target_mismatch" | "broker_unavailable";
}

export interface DeviceSafetyActionRequestV1 {
  readonly schemaVersion: typeof DEVICE_SAFETY_SCHEMA_VERSION_V1;
  readonly actionId: string;
  readonly taskId: string;
  readonly targetDeviceId: string;
  readonly capabilityId: string;
  readonly sideEffect: CapabilitySideEffectV1;
  readonly authority: DeviceSafetyAuthorityV1;
  readonly prerequisites: readonly DevicePhysicalPreconditionV1[];
  readonly secretRefs: readonly DeviceSecretReferenceV1[];
  readonly requestedAt: string;
  readonly recoveryCapabilityId?: string;
  readonly executionRoute?: DeviceSafetyExecutionRouteV1;
}

export interface DeviceSafetyAttemptV1 {
  readonly schemaVersion: typeof DEVICE_SAFETY_SCHEMA_VERSION_V1;
  readonly action: DeviceSafetyActionRequestV1;
  readonly state: DeviceSafetyAttemptStateV1;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly evidenceRefs: readonly string[];
  readonly secretAuditRefs: readonly string[];
  readonly evidenceFreshnessUntil?: string;
  readonly cancellationRequestedAt?: string;
  readonly outcomeRef?: string;
  readonly recoveryRef?: string;
}

export interface DeviceSafetyEvaluationV1 {
  readonly admissible: boolean;
  readonly reasons: readonly string[];
  readonly evidenceRefs: readonly string[];
  readonly evidenceFreshnessUntil?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isString = (value: unknown, max = 512): value is string => typeof value === "string" && value.length > 0 && value.length <= max;
const isOptionalString = (value: unknown, max = 512): boolean => value === undefined || isString(value, max);
const isTimestamp = (value: unknown): value is string => isString(value, 80) && Number.isFinite(Date.parse(value));
const isChoice = <T extends string>(value: unknown, choices: readonly T[]): value is T => typeof value === "string" && choices.includes(value as T);
const isJsonValue = (value: unknown): value is JsonValue => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (!isRecord(value)) return false;
  return Object.values(value).every(isJsonValue);
};
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(value).every(key => keys.includes(key));
const isStringArray = (value: unknown, max = 256): value is readonly string[] => Array.isArray(value) && value.length <= max && value.every(item => isString(item));

export function isDevicePhysicalPreconditionV1(value: unknown): value is DevicePhysicalPreconditionV1 {
  return isRecord(value) && hasOnly(value, ["kind", "key", "expected"])
    && isChoice(value.kind, DEVICE_PHYSICAL_PRECONDITION_KINDS_V1)
    && isOptionalString(value.key, 128) && isJsonValue(value.expected);
}

export function isDevicePhysicalEvidenceV1(value: unknown): value is DevicePhysicalEvidenceV1 {
  return isRecord(value) && hasOnly(value, ["precondition", "targetDeviceId", "observed", "source", "evidenceRef", "observedAt", "freshnessUntil"])
    && isDevicePhysicalPreconditionV1(value.precondition) && isString(value.targetDeviceId) && isJsonValue(value.observed)
    && isChoice(value.source, DEVICE_SAFETY_EVIDENCE_SOURCES_V1) && isString(value.evidenceRef)
    && isTimestamp(value.observedAt) && isTimestamp(value.freshnessUntil) && Date.parse(value.freshnessUntil) >= Date.parse(value.observedAt);
}

export function isDeviceSafetyAuthorityV1(value: unknown): value is DeviceSafetyAuthorityV1 {
  return isRecord(value) && hasOnly(value, ["authorityId", "targetDeviceId", "actionId", "approvalRevision", "grantedBy", "expiresAt"])
    && isString(value.authorityId) && isString(value.targetDeviceId) && isString(value.actionId) && isString(value.approvalRevision)
    && isChoice(value.grantedBy, ["user", "policy", "certified_controller"] as const) && isTimestamp(value.expiresAt);
}

export function isDeviceSafetyExecutionRouteV1(value: unknown): value is DeviceSafetyExecutionRouteV1 {
  return isRecord(value) && hasOnly(value, ["routeKind", "routeId", "routeRef", "targetDeviceId", "actionId", "approvalRevision", "readbackCapabilityId", "evidenceRefs", "expiresAt"])
    && isChoice(value.routeKind, DEVICE_SAFETY_EXECUTION_ROUTE_KINDS_V1)
    && isString(value.routeId) && isString(value.routeRef, 512)
    && isString(value.targetDeviceId) && isString(value.actionId) && isString(value.approvalRevision)
    && isString(value.readbackCapabilityId, 256) && isStringArray(value.evidenceRefs, 128) && value.evidenceRefs.length > 0
    && isTimestamp(value.expiresAt);
}

export function isDeviceSecretReferenceV1(value: unknown): value is DeviceSecretReferenceV1 {
  return isRecord(value) && hasOnly(value, ["ref", "targetDeviceId", "purpose", "revision", "expiresAt"])
    && isString(value.ref, 512) && /^(?:env|keychain|broker):[^\s]+$/u.test(value.ref)
    && isString(value.targetDeviceId) && isString(value.purpose, 256) && isString(value.revision, 128) && isTimestamp(value.expiresAt);
}

export function isDeviceSecretUseAuditV1(value: unknown): value is DeviceSecretUseAuditV1 {
  return isRecord(value) && hasOnly(value, ["auditId", "actionId", "targetDeviceId", "secretRef", "state", "requestedAt", "completedAt", "valueExposed", "failureCode"])
    && isString(value.auditId) && isString(value.actionId) && isString(value.targetDeviceId) && isString(value.secretRef)
    && isChoice(value.state, DEVICE_SECRET_USE_STATES_V1) && isTimestamp(value.requestedAt)
    && (value.completedAt === undefined || isTimestamp(value.completedAt)) && value.valueExposed === false
    && (value.failureCode === undefined || isChoice(value.failureCode, ["missing", "denied", "expired", "target_mismatch", "broker_unavailable"] as const));
}

export function isDeviceSafetyActionRequestV1(value: unknown): value is DeviceSafetyActionRequestV1 {
  return isRecord(value) && hasOnly(value, ["schemaVersion", "actionId", "taskId", "targetDeviceId", "capabilityId", "sideEffect", "authority", "prerequisites", "secretRefs", "requestedAt", "recoveryCapabilityId", "executionRoute"])
    && value.schemaVersion === DEVICE_SAFETY_SCHEMA_VERSION_V1 && isString(value.actionId) && isString(value.taskId)
    && isString(value.targetDeviceId) && isString(value.capabilityId) && isChoice(value.sideEffect, ["read_only", "reversible", "mutating", "irreversible", "critical"] as const)
    && isDeviceSafetyAuthorityV1(value.authority) && value.authority.targetDeviceId === value.targetDeviceId && value.authority.actionId === value.actionId
    && Array.isArray(value.prerequisites) && value.prerequisites.length <= 128 && value.prerequisites.every(isDevicePhysicalPreconditionV1)
    && Array.isArray(value.secretRefs) && value.secretRefs.length <= 64 && value.secretRefs.every(item => isDeviceSecretReferenceV1(item) && item.targetDeviceId === value.targetDeviceId)
    && isTimestamp(value.requestedAt) && isOptionalString(value.recoveryCapabilityId)
    && (value.executionRoute === undefined || (isDeviceSafetyExecutionRouteV1(value.executionRoute)
      && value.executionRoute.targetDeviceId === value.targetDeviceId
      && value.executionRoute.actionId === value.actionId
      && value.executionRoute.approvalRevision === value.authority.approvalRevision));
}

export function isDeviceSafetyAttemptV1(value: unknown): value is DeviceSafetyAttemptV1 {
  return isRecord(value) && hasOnly(value, ["schemaVersion", "action", "state", "createdAt", "updatedAt", "evidenceRefs", "secretAuditRefs", "evidenceFreshnessUntil", "cancellationRequestedAt", "outcomeRef", "recoveryRef"])
    && value.schemaVersion === DEVICE_SAFETY_SCHEMA_VERSION_V1 && isDeviceSafetyActionRequestV1(value.action)
    && isChoice(value.state, DEVICE_SAFETY_ATTEMPT_STATES_V1) && isTimestamp(value.createdAt) && isTimestamp(value.updatedAt)
    && isStringArray(value.evidenceRefs) && isStringArray(value.secretAuditRefs)
    && (value.evidenceFreshnessUntil === undefined || isTimestamp(value.evidenceFreshnessUntil))
    && (value.cancellationRequestedAt === undefined || isTimestamp(value.cancellationRequestedAt))
    && isOptionalString(value.outcomeRef) && isOptionalString(value.recoveryRef);
}

/** Model observations are accepted as context but never satisfy a safety gate. */
export function evaluateDeviceSafetyV1(
  action: DeviceSafetyActionRequestV1,
  evidence: readonly DevicePhysicalEvidenceV1[],
  now: string,
): DeviceSafetyEvaluationV1 {
  const reasons: string[] = [];
  const evidenceRefs: string[] = [];
  let freshUntil = Infinity;
  if (!isDeviceSafetyActionRequestV1(action)) reasons.push("invalid_action");
  if (!isTimestamp(now)) reasons.push("invalid_now");
  if (isDeviceSafetyActionRequestV1(action)) {
    if (Date.parse(action.authority.expiresAt) <= Date.parse(now)) reasons.push("authority_expired");
    if (action.authority.grantedBy !== "user" && action.authority.grantedBy !== "policy" && action.authority.grantedBy !== "certified_controller") reasons.push("authority_invalid");
    if (action.sideEffect === "critical") {
      const route = action.executionRoute;
      if (!route) reasons.push("execution_route_missing");
      else {
        if (Date.parse(route.expiresAt) <= Date.parse(now)) reasons.push("execution_route_expired");
        if (route.routeKind === "certified_controller" && action.authority.grantedBy !== "certified_controller") {
          reasons.push("execution_route_authority_mismatch");
        }
        evidenceRefs.push(...route.evidenceRefs);
      }
    }
    for (const prerequisite of action.prerequisites) {
      const observations = evidence.filter(item => isDevicePhysicalEvidenceV1(item) && item.targetDeviceId === action.targetDeviceId
        && item.precondition.kind === prerequisite.kind && item.precondition.key === prerequisite.key
        && item.source !== "model_observation" && Date.parse(item.observedAt) <= Date.parse(now));
      const latestAt = Math.max(...observations.map(item => Date.parse(item.observedAt)));
      const latest = observations.filter(item => Date.parse(item.observedAt) === latestAt);
      const expected = JSON.stringify(prerequisite.expected);
      if (latest.length === 0 || latest.some(item => JSON.stringify(item.observed) !== expected
        || JSON.stringify(item.precondition.expected) !== expected || Date.parse(item.freshnessUntil) <= Date.parse(now))) {
        reasons.push(`precondition_missing:${prerequisite.kind}${prerequisite.key ? `:${prerequisite.key}` : ""}`);
      } else {
        evidenceRefs.push(...latest.map(item => item.evidenceRef));
        freshUntil = Math.min(freshUntil, ...latest.map(item => Date.parse(item.freshnessUntil)));
      }
    }
    for (const secret of action.secretRefs) {
      if (Date.parse(secret.expiresAt) <= Date.parse(now)) reasons.push(`secret_expired:${secret.ref}`);
    }
  }
  return { admissible: reasons.length === 0, reasons, evidenceRefs: [...new Set(evidenceRefs)],
    ...(reasons.length === 0 && Number.isFinite(freshUntil) && { evidenceFreshnessUntil: new Date(freshUntil).toISOString() }) };
}
