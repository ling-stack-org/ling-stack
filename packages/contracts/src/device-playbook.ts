import type {
  CapabilityApprovalClassV1,
  DeviceCapabilitySnapshotV1,
  DeviceErrorCodeV1,
  DeviceKindV1,
  DeviceObservationQualityV1,
  DeviceObservationV1,
  JsonValue,
} from "./device.js";

export const DEVICE_PLAYBOOK_SCHEMA_VERSION_V1 = "1.0" as const;

export const DEVICE_PLAYBOOK_RISK_CLASSES_V1 = ["read_only", "reversible", "mutating", "critical"] as const;
export type DevicePlaybookRiskClassV1 = (typeof DEVICE_PLAYBOOK_RISK_CLASSES_V1)[number];

export const DEVICE_PLAYBOOK_RUN_STATUSES_V1 = ["succeeded", "failed", "partial", "unknown"] as const;
export type DevicePlaybookRunStatusV1 = (typeof DEVICE_PLAYBOOK_RUN_STATUSES_V1)[number];

export interface DevicePlaybookEvidenceRequirementV1 {
  readonly id: string;
  readonly source: string;
  readonly required: boolean;
  readonly maxAgeMs: number;
  readonly minimumQuality: DeviceObservationQualityV1;
}

export interface DevicePlaybookDefinitionV1 {
  readonly schemaVersion: typeof DEVICE_PLAYBOOK_SCHEMA_VERSION_V1;
  readonly id: string;
  readonly version: string;
  readonly displayName: string;
  readonly description: string;
  readonly supportedDeviceKinds: readonly DeviceKindV1[];
  readonly supportedProfileIds: readonly string[];
  readonly requiredCapabilities: readonly string[];
  readonly riskClass: DevicePlaybookRiskClassV1;
  readonly approvalClass: CapabilityApprovalClassV1;
  readonly expectedEvidence: readonly DevicePlaybookEvidenceRequirementV1[];
  readonly localFallback: boolean;
}

export interface DevicePlaybookEvidenceResultV1 {
  readonly requirementId: string;
  readonly observationIds: readonly string[];
  readonly status: "accepted" | "missing" | "stale" | "insufficient_quality";
  readonly reason?: string;
}

export interface DevicePlaybookReportV1 {
  readonly schemaVersion: typeof DEVICE_PLAYBOOK_SCHEMA_VERSION_V1;
  readonly playbookId: string;
  readonly playbookVersion: string;
  readonly targetDeviceId: string;
  readonly source: "local" | "model";
  readonly status: DevicePlaybookRunStatusV1;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly facts: readonly string[];
  readonly hypotheses: readonly string[];
  readonly actions: readonly string[];
  readonly verification: readonly string[];
  readonly uncertainty: readonly string[];
  readonly evidence: readonly DevicePlaybookEvidenceResultV1[];
  readonly errorCode?: DeviceErrorCodeV1;
  readonly redactedDetails?: string;
}

export interface DevicePlaybookEvaluationInputV1 {
  readonly definition: DevicePlaybookDefinitionV1;
  readonly targetDeviceId: string;
  readonly targetDeviceKind: DeviceKindV1;
  readonly targetProfileId?: string;
  readonly capabilitySnapshot: DeviceCapabilitySnapshotV1;
  readonly observations: readonly DeviceObservationV1[];
  readonly now: string;
  readonly modelAvailable: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isBoundedString = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

const isEnum = <T extends string>(value: unknown, choices: readonly T[]): value is T =>
  typeof value === "string" && choices.includes(value as T);

const isStringArray = (value: unknown, maxItems = 256): value is readonly string[] =>
  Array.isArray(value) && value.length <= maxItems && value.every(item => isBoundedString(item));

const isPositiveInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

const isIsoTimestamp = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));

const isJsonValue = (value: unknown): value is JsonValue => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (!isRecord(value)) return false;
  return Object.values(value).every(isJsonValue);
};

export function isDevicePlaybookDefinitionV1(value: unknown): value is DevicePlaybookDefinitionV1 {
  if (!isRecord(value)) return false;
  const allowed = new Set([
    "schemaVersion", "id", "version", "displayName", "description", "supportedDeviceKinds",
    "supportedProfileIds", "requiredCapabilities", "riskClass", "approvalClass", "expectedEvidence",
    "localFallback",
  ]);
  if (Object.keys(value).some(key => !allowed.has(key))) return false;
  if (value.schemaVersion !== DEVICE_PLAYBOOK_SCHEMA_VERSION_V1
    || !isBoundedString(value.id)
    || !isBoundedString(value.version, 64)
    || !isBoundedString(value.displayName, 320)
    || !isBoundedString(value.description, 2_048)
    || !Array.isArray(value.supportedDeviceKinds)
    || value.supportedDeviceKinds.length === 0
    || !value.supportedDeviceKinds.every(item => isEnum(item, ["pc", "linux", "android", "vehicle", "head_unit", "hardware", "home_assistant", "router", "printer", "other"] as const))
    || !isStringArray(value.supportedProfileIds)
    || !isStringArray(value.requiredCapabilities)
    || !isEnum(value.riskClass, DEVICE_PLAYBOOK_RISK_CLASSES_V1)
    || !isEnum(value.approvalClass, ["allow", "ask", "deny_by_default", "critical"] as const)
    || !Array.isArray(value.expectedEvidence)
    || value.expectedEvidence.length > 128
    || typeof value.localFallback !== "boolean") return false;
  const evidenceIds = new Set<string>();
  const capabilityIds = new Set<string>();
  if (value.requiredCapabilities.some(capability => {
    if (capabilityIds.has(capability)) return true;
    capabilityIds.add(capability);
    return false;
  })) return false;
  return value.expectedEvidence.every(item => {
    if (!isRecord(item)) return false;
    const keys = new Set(["id", "source", "required", "maxAgeMs", "minimumQuality"]);
    if (!isBoundedString(item.id, 128)) return false;
    const uniqueId = !evidenceIds.has(item.id);
    if (uniqueId) evidenceIds.add(item.id);
    return !Object.keys(item).some(key => !keys.has(key))
      && uniqueId
      && isBoundedString(item.source, 256)
      && typeof item.required === "boolean"
      && isPositiveInteger(item.maxAgeMs)
      && isEnum(item.minimumQuality, ["good", "degraded", "stale", "unknown"] as const);
  });
}

export function isDevicePlaybookEvidenceResultV1(value: unknown): value is DevicePlaybookEvidenceResultV1 {
  if (!isRecord(value)) return false;
  const keys = new Set(["requirementId", "observationIds", "status", "reason"]);
  return !Object.keys(value).some(key => !keys.has(key))
    && isBoundedString(value.requirementId, 128)
    && isStringArray(value.observationIds)
    && isEnum(value.status, ["accepted", "missing", "stale", "insufficient_quality"] as const)
    && (value.reason === undefined || isBoundedString(value.reason, 512));
}

export function isDevicePlaybookReportV1(value: unknown): value is DevicePlaybookReportV1 {
  if (!isRecord(value)) return false;
  const keys = new Set([
    "schemaVersion", "playbookId", "playbookVersion", "targetDeviceId", "source", "status", "startedAt",
    "finishedAt", "facts", "hypotheses", "actions", "verification", "uncertainty", "evidence", "errorCode",
    "redactedDetails",
  ]);
  return !Object.keys(value).some(key => !keys.has(key))
    && value.schemaVersion === DEVICE_PLAYBOOK_SCHEMA_VERSION_V1
    && isBoundedString(value.playbookId)
    && isBoundedString(value.playbookVersion, 64)
    && isBoundedString(value.targetDeviceId)
    && isEnum(value.source, ["local", "model"] as const)
    && isEnum(value.status, DEVICE_PLAYBOOK_RUN_STATUSES_V1)
    && isIsoTimestamp(value.startedAt)
    && isIsoTimestamp(value.finishedAt)
    && isStringArray(value.facts)
    && isStringArray(value.hypotheses)
    && isStringArray(value.actions)
    && isStringArray(value.verification)
    && isStringArray(value.uncertainty)
    && Array.isArray(value.evidence)
    && value.evidence.length <= 128
    && value.evidence.every(isDevicePlaybookEvidenceResultV1)
    && (value.errorCode === undefined || isEnum(value.errorCode, [
      "unsupported_contract", "unsupported_capability", "missing_target", "invalid_request", "authentication_required",
      "permission_denied", "stale_snapshot", "device_offline", "service_unavailable", "timeout", "connection_failed",
      "target_busy", "target_changed", "unknown_outcome",
    ] as const))
    && (value.redactedDetails === undefined || isBoundedString(value.redactedDetails, 4_096));
}
