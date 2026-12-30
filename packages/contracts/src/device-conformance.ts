import type { JsonValue } from "./device.js";

export const DEVICE_CONFORMANCE_SCHEMA_VERSION_V1 = "1.0" as const;

export const DEVICE_CONFORMANCE_CASE_KINDS_V1 = [
  "simulation",
  "protocol_replay",
  "network_interruption",
  "process_restart",
  "resource_rollback",
  "physical_acceptance",
  "duplicate_dispatch",
] as const;
export type DeviceConformanceCaseKindV1 = (typeof DEVICE_CONFORMANCE_CASE_KINDS_V1)[number];
export const DEVICE_CONFORMANCE_CASE_STATES_V1 = ["planned", "running", "passed", "failed", "unknown", "skipped"] as const;
export type DeviceConformanceCaseStateV1 = (typeof DEVICE_CONFORMANCE_CASE_STATES_V1)[number];
export const DEVICE_CONFORMANCE_OUTCOMES_V1 = ["passed", "partial", "failed", "unknown"] as const;
export type DeviceConformanceOutcomeV1 = (typeof DEVICE_CONFORMANCE_OUTCOMES_V1)[number];
export const DEVICE_TRACE_EVENT_KINDS_V1 = [
  "model_plan",
  "graph_node",
  "runtime_call",
  "protocol_capture",
  "target_observation",
  "verification",
  "reconciliation",
] as const;
export type DeviceTraceEventKindV1 = (typeof DEVICE_TRACE_EVENT_KINDS_V1)[number];

export const DEVICE_CONFORMANCE_FAULT_PHASES_V1 = [
  "before_dispatch",
  "after_dispatch",
  "before_verification",
  "after_verification",
] as const;
export type DeviceConformanceFaultPhaseV1 = (typeof DEVICE_CONFORMANCE_FAULT_PHASES_V1)[number];

export const DEVICE_CONFORMANCE_FAULTS_V1 = [
  "connection_drop",
  "process_exit",
  "activation_failure",
] as const;
export type DeviceConformanceFaultV1 = (typeof DEVICE_CONFORMANCE_FAULTS_V1)[number];

/**
 * A deterministic, redacted fault instruction for simulator and interruption
 * conformance cases. The executor decides how to interrupt its native operation;
 * the plan fixes the trigger identity and phase so the run can be reproduced.
 */
export interface DeviceConformanceFaultPlanV1 {
  readonly schemaVersion: typeof DEVICE_CONFORMANCE_SCHEMA_VERSION_V1;
  readonly faultId: string;
  readonly phase: DeviceConformanceFaultPhaseV1;
  readonly fault: DeviceConformanceFaultV1;
  readonly reason?: string;
}

export interface DeviceTraceCorrelationV1 {
  readonly traceId: string;
  readonly conversationId?: string;
  readonly graphId?: string;
  readonly nodeId?: string;
  readonly attemptId?: string;
  readonly deviceId?: string;
  readonly runtimeId?: string;
  readonly connectionId?: string;
  readonly adapterId?: string;
  readonly resourceId?: string;
  readonly eventId?: string;
  readonly modelTurnId?: string;
}

/**
 * Durable, redacted cross-runtime trace link. Payloads and secret material stay
 * at the owning adapter; this record only carries references needed to replay or
 * audit the device support path.
 */
export interface DeviceTraceEventV1 {
  readonly schemaVersion: typeof DEVICE_CONFORMANCE_SCHEMA_VERSION_V1;
  readonly eventId: string;
  readonly trace: DeviceTraceCorrelationV1;
  readonly sequence: number;
  readonly kind: DeviceTraceEventKindV1;
  readonly occurredAt: string;
  readonly summary: string;
  readonly refs: readonly string[];
  readonly attributes: Readonly<Record<string, JsonValue>>;
  readonly redacted: true;
}

export interface DeviceProtocolReplayFrameV1 {
  readonly direction: "request" | "response" | "notification";
  readonly sequence: number;
  readonly payload: string;
  readonly payloadEncoding: "hex" | "base64" | "utf8";
  readonly digest: string;
}

export interface DeviceProtocolReplayRecordV1 {
  readonly schemaVersion: typeof DEVICE_CONFORMANCE_SCHEMA_VERSION_V1;
  readonly replayId: string;
  readonly protocol: string;
  readonly targetDeviceId: string;
  readonly capturedAt: string;
  readonly trace: DeviceTraceCorrelationV1;
  readonly frames: readonly DeviceProtocolReplayFrameV1[];
  readonly sourceRef: string;
  readonly redacted: true;
}

export interface DeviceConformanceAssertionV1 {
  readonly assertionId: string;
  readonly name: string;
  readonly passed: boolean;
  readonly expected?: JsonValue;
  readonly observed?: JsonValue;
  readonly evidenceRefs: readonly string[];
}

export interface DeviceConformanceCaseV1 {
  readonly schemaVersion: typeof DEVICE_CONFORMANCE_SCHEMA_VERSION_V1;
  readonly caseId: string;
  readonly kind: DeviceConformanceCaseKindV1;
  readonly state: DeviceConformanceCaseStateV1;
  readonly trace: DeviceTraceCorrelationV1;
  readonly targetDeviceId?: string;
  readonly protocol?: string;
  readonly replayId?: string;
  readonly dispatchId?: string;
  readonly operationDigest?: string;
  readonly faultPlan?: DeviceConformanceFaultPlanV1;
  readonly assertions: readonly DeviceConformanceAssertionV1[];
  readonly evidenceRefs: readonly string[];
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly failureReason?: string;
}

export interface DeviceConformanceReportV1 {
  readonly schemaVersion: typeof DEVICE_CONFORMANCE_SCHEMA_VERSION_V1;
  readonly reportId: string;
  readonly generatedAt: string;
  readonly trace: DeviceTraceCorrelationV1;
  readonly runtimeId: string;
  readonly targetDeviceId: string;
  readonly adapterId: string;
  readonly resourceRevision?: string;
  readonly firmwareVersion?: string;
  readonly transport: string;
  readonly model?: string;
  readonly network?: string;
  readonly cases: readonly DeviceConformanceCaseV1[];
  readonly outcome: DeviceConformanceOutcomeV1;
}

/**
 * A deterministic aggregation of the per-runtime reports for one device trace.
 * Each runtime keeps its own report and cases so a cross-runtime summary never
 * replaces the evidence owned by PC, Mobile, or Edge.
 */
export interface DeviceConformanceCrossRuntimeReportV1 {
  readonly schemaVersion: typeof DEVICE_CONFORMANCE_SCHEMA_VERSION_V1;
  readonly reportId: string;
  readonly generatedAt: string;
  readonly trace: DeviceTraceCorrelationV1;
  readonly targetDeviceId: string;
  readonly reports: readonly DeviceConformanceReportV1[];
  readonly outcome: DeviceConformanceOutcomeV1;
}

/**
 * Reproducible release boundary for one cross-runtime conformance run. The
 * per-runtime reports stay nested under `report`; trace events remain redacted
 * and independently ordered so a release artifact never becomes an authority
 * for device state.
 */
export interface DeviceConformanceReleaseReportV1 {
  readonly schemaVersion: typeof DEVICE_CONFORMANCE_SCHEMA_VERSION_V1;
  readonly releaseId: string;
  readonly generatedAt: string;
  readonly trace: DeviceTraceCorrelationV1;
  readonly targetDeviceId: string;
  readonly report: DeviceConformanceCrossRuntimeReportV1;
  readonly traceEvents: readonly DeviceTraceEventV1[];
  readonly outcome: DeviceConformanceOutcomeV1;
}

/** Signed redacted release evidence. Private key material is never serialized. */
export interface DeviceConformanceSignedReleaseArtifactV1 {
  readonly schemaVersion: typeof DEVICE_CONFORMANCE_SCHEMA_VERSION_V1;
  readonly signerKeyId: string;
  readonly signature: string;
  readonly release: DeviceConformanceReleaseReportV1;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isString = (value: unknown, max = 512): value is string => typeof value === "string" && value.length > 0 && value.length <= max;
const isOptionalString = (value: unknown, max = 512): boolean => value === undefined || isString(value, max);
const isTimestamp = (value: unknown): value is string => isString(value, 80) && Number.isFinite(Date.parse(value));
const isInteger = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const isChoice = <T extends string>(value: unknown, choices: readonly T[]): value is T => typeof value === "string" && choices.includes(value as T);
const isJsonValue = (value: unknown): value is JsonValue => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  return isRecord(value) && Object.values(value).every(isJsonValue);
};
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(value).every(key => keys.includes(key));
const isStringArray = (value: unknown, max = 256): value is readonly string[] => Array.isArray(value) && value.length <= max && value.every(item => isString(item));
const isDigest = (value: unknown): value is string => typeof value === "string" && /^(?:sha256:)?[0-9a-f]{64}$/u.test(value);
const isReplayFrames = (value: unknown): value is readonly DeviceProtocolReplayFrameV1[] => Array.isArray(value)
  && value.length <= 4096 && value.every(isDeviceProtocolReplayFrameV1)
  && value.every((frame, index, frames) => frame.sequence === index && (index === 0 || frame.sequence > frames[index - 1]!.sequence));

export function isDeviceTraceCorrelationV1(value: unknown): value is DeviceTraceCorrelationV1 {
  return isRecord(value) && hasOnly(value, ["traceId", "conversationId", "graphId", "nodeId", "attemptId", "deviceId", "runtimeId", "connectionId", "adapterId", "resourceId", "eventId", "modelTurnId"])
    && isString(value.traceId, 128)
    && ["conversationId", "graphId", "nodeId", "attemptId", "deviceId", "runtimeId", "connectionId", "adapterId", "resourceId", "eventId", "modelTurnId"].every(key => isOptionalString(value[key], 128));
}

export function isDeviceTraceEventV1(value: unknown): value is DeviceTraceEventV1 {
  return isRecord(value) && hasOnly(value, ["schemaVersion", "eventId", "trace", "sequence", "kind", "occurredAt", "summary", "refs", "attributes", "redacted"])
    && value.schemaVersion === DEVICE_CONFORMANCE_SCHEMA_VERSION_V1
    && isString(value.eventId, 128)
    && isDeviceTraceCorrelationV1(value.trace)
    && isInteger(value.sequence)
    && isChoice(value.kind, DEVICE_TRACE_EVENT_KINDS_V1)
    && isTimestamp(value.occurredAt)
    && isString(value.summary, 2048)
    && isStringArray(value.refs)
    && isRecord(value.attributes) && Object.values(value.attributes).every(isJsonValue)
    && value.redacted === true;
}

export function isDeviceProtocolReplayRecordV1(value: unknown): value is DeviceProtocolReplayRecordV1 {
  return isRecord(value) && hasOnly(value, ["schemaVersion", "replayId", "protocol", "targetDeviceId", "capturedAt", "trace", "frames", "sourceRef", "redacted"])
    && value.schemaVersion === DEVICE_CONFORMANCE_SCHEMA_VERSION_V1 && isString(value.replayId, 128) && isString(value.protocol, 128)
    && isString(value.targetDeviceId, 128) && isTimestamp(value.capturedAt) && isDeviceTraceCorrelationV1(value.trace)
    && isReplayFrames(value.frames)
    && isString(value.sourceRef, 512) && value.redacted === true;
}

export function isDeviceProtocolReplayFrameV1(value: unknown): value is DeviceProtocolReplayFrameV1 {
  return isRecord(value) && hasOnly(value, ["direction", "sequence", "payload", "payloadEncoding", "digest"])
    && isChoice(value.direction, ["request", "response", "notification"] as const) && isInteger(value.sequence)
    && isString(value.payload, 2_000_000) && isChoice(value.payloadEncoding, ["hex", "base64", "utf8"] as const) && isDigest(value.digest);
}

export function isDeviceConformanceAssertionV1(value: unknown): value is DeviceConformanceAssertionV1 {
  return isRecord(value) && hasOnly(value, ["assertionId", "name", "passed", "expected", "observed", "evidenceRefs"])
    && isString(value.assertionId, 128) && isString(value.name, 256) && typeof value.passed === "boolean"
    && (value.expected === undefined || isJsonValue(value.expected)) && (value.observed === undefined || isJsonValue(value.observed))
    && isStringArray(value.evidenceRefs);
}

export function isDeviceConformanceFaultPlanV1(value: unknown): value is DeviceConformanceFaultPlanV1 {
  return isRecord(value) && hasOnly(value, ["schemaVersion", "faultId", "phase", "fault", "reason"])
    && value.schemaVersion === DEVICE_CONFORMANCE_SCHEMA_VERSION_V1
    && isString(value.faultId, 128)
    && isChoice(value.phase, DEVICE_CONFORMANCE_FAULT_PHASES_V1)
    && isChoice(value.fault, DEVICE_CONFORMANCE_FAULTS_V1)
    && isOptionalString(value.reason, 512);
}

export function isDeviceConformanceCaseV1(value: unknown): value is DeviceConformanceCaseV1 {
  return isRecord(value) && hasOnly(value, ["schemaVersion", "caseId", "kind", "state", "trace", "targetDeviceId", "protocol", "replayId", "dispatchId", "operationDigest", "faultPlan", "assertions", "evidenceRefs", "startedAt", "finishedAt", "failureReason"])
    && value.schemaVersion === DEVICE_CONFORMANCE_SCHEMA_VERSION_V1 && isString(value.caseId, 128)
    && isChoice(value.kind, DEVICE_CONFORMANCE_CASE_KINDS_V1) && isChoice(value.state, DEVICE_CONFORMANCE_CASE_STATES_V1)
    && isDeviceTraceCorrelationV1(value.trace) && isOptionalString(value.targetDeviceId, 128) && isOptionalString(value.protocol, 128)
    && isOptionalString(value.replayId, 128) && isOptionalString(value.dispatchId, 128) && isOptionalString(value.operationDigest, 256)
    && (value.faultPlan === undefined || isFaultCaseKind(value.kind) && isDeviceConformanceFaultPlanV1(value.faultPlan))
    && Array.isArray(value.assertions) && value.assertions.length <= 512 && value.assertions.every(isDeviceConformanceAssertionV1)
    && isStringArray(value.evidenceRefs) && (value.startedAt === undefined || isTimestamp(value.startedAt))
    && (value.finishedAt === undefined || isTimestamp(value.finishedAt)) && isOptionalString(value.failureReason, 2048);
}

function isFaultCaseKind(value: unknown): boolean {
  return value === "network_interruption" || value === "process_restart" || value === "resource_rollback";
}

export function isDeviceConformanceReportV1(value: unknown): value is DeviceConformanceReportV1 {
  return isRecord(value) && hasOnly(value, ["schemaVersion", "reportId", "generatedAt", "trace", "runtimeId", "targetDeviceId", "adapterId", "resourceRevision", "firmwareVersion", "transport", "model", "network", "cases", "outcome"])
    && value.schemaVersion === DEVICE_CONFORMANCE_SCHEMA_VERSION_V1 && isString(value.reportId, 128) && isTimestamp(value.generatedAt)
    && isDeviceTraceCorrelationV1(value.trace) && isString(value.runtimeId, 128) && isString(value.targetDeviceId, 128)
    && ((value.trace as DeviceTraceCorrelationV1).deviceId === undefined || (value.trace as DeviceTraceCorrelationV1).deviceId === value.targetDeviceId)
    && isString(value.adapterId, 128) && isOptionalString(value.resourceRevision, 128) && isOptionalString(value.firmwareVersion, 128)
    && isString(value.transport, 128) && isOptionalString(value.model, 128) && isOptionalString(value.network, 128)
    && Array.isArray(value.cases) && value.cases.length <= 4096 && value.cases.every(isDeviceConformanceCaseV1)
    && value.cases.every(item => item.trace.traceId === (value.trace as DeviceTraceCorrelationV1).traceId
      && (item.trace.runtimeId === undefined || item.trace.runtimeId === value.runtimeId)
      && (item.targetDeviceId === undefined || item.targetDeviceId === value.targetDeviceId))
    && isChoice(value.outcome, DEVICE_CONFORMANCE_OUTCOMES_V1)
    && value.outcome === deriveDeviceConformanceOutcomeV1(value.cases as readonly DeviceConformanceCaseV1[]);
}

/** Derive the report outcome from terminal case state and assertion evidence. */
export function deriveDeviceConformanceOutcomeV1(cases: readonly DeviceConformanceCaseV1[]): DeviceConformanceOutcomeV1 {
  if (cases.length === 0 || cases.some(item => item.state === "unknown")) return "unknown";
  if (cases.some(item => item.state === "failed" || item.assertions.some(assertion => !assertion.passed))) return "failed";
  if (cases.every(item => item.state === "skipped")) return "partial";
  if (cases.some(item => item.state === "planned" || item.state === "running")) return "partial";
  return "passed";
}

export function isDeviceConformanceCrossRuntimeReportV1(value: unknown): value is DeviceConformanceCrossRuntimeReportV1 {
  if (!isRecord(value) || !hasOnly(value, ["schemaVersion", "reportId", "generatedAt", "trace", "targetDeviceId", "reports", "outcome"])) return false;
  if (value.schemaVersion !== DEVICE_CONFORMANCE_SCHEMA_VERSION_V1 || !isString(value.reportId, 128)
    || !isTimestamp(value.generatedAt) || !isDeviceTraceCorrelationV1(value.trace)
    || !isString(value.targetDeviceId, 128) || !Array.isArray(value.reports)
    || value.reports.length === 0 || value.reports.length > 256
    || !value.reports.every(isDeviceConformanceReportV1)
    || !isChoice(value.outcome, DEVICE_CONFORMANCE_OUTCOMES_V1)) return false;

  const reports = value.reports as readonly DeviceConformanceReportV1[];
  const trace = value.trace as DeviceTraceCorrelationV1;
  const targetDeviceId = value.targetDeviceId as string;
  const runtimeIds = new Set<string>();
  const reportIds = new Set<string>();
  if (!reports.every(report => {
    if (report.trace.traceId !== trace.traceId || report.targetDeviceId !== targetDeviceId
      || runtimeIds.has(report.runtimeId) || reportIds.has(report.reportId)) return false;
    runtimeIds.add(report.runtimeId);
    reportIds.add(report.reportId);
    return true;
  })) return false;
  const outcome = reports.some(report => report.outcome === "unknown") ? "unknown"
    : reports.some(report => report.outcome === "failed") ? "failed"
      : reports.some(report => report.outcome === "partial") ? "partial" : "passed";
  return value.outcome === outcome;
}

export function isDeviceConformanceReleaseReportV1(value: unknown): value is DeviceConformanceReleaseReportV1 {
  if (!isRecord(value) || !hasOnly(value, ["schemaVersion", "releaseId", "generatedAt", "trace", "targetDeviceId", "report", "traceEvents", "outcome"])) return false;
  if (value.schemaVersion !== DEVICE_CONFORMANCE_SCHEMA_VERSION_V1 || !isString(value.releaseId, 128)
    || !isTimestamp(value.generatedAt) || !isDeviceTraceCorrelationV1(value.trace)
    || !isString(value.targetDeviceId, 128) || !isDeviceConformanceCrossRuntimeReportV1(value.report)
    || !Array.isArray(value.traceEvents) || value.traceEvents.length > 4096
    || !value.traceEvents.every(isDeviceTraceEventV1) || !isChoice(value.outcome, DEVICE_CONFORMANCE_OUTCOMES_V1)) return false;

  const report = value.report as DeviceConformanceCrossRuntimeReportV1;
  const trace = value.trace as DeviceTraceCorrelationV1;
  const traceEvents = value.traceEvents as readonly DeviceTraceEventV1[];
  const runtimeIds = new Set(report.reports.map(item => item.runtimeId));
  if (report.trace.traceId !== trace.traceId || report.targetDeviceId !== value.targetDeviceId || value.outcome !== report.outcome) return false;
  if ((value.outcome === "passed" || value.outcome === "partial")
    && (report.reports.some(item => item.cases.length === 0)
      || traceEvents.length === 0
      || !traceEvents.some(event => event.kind === "verification"))) return false;
  return traceEvents.every((event, index) => event.trace.traceId === trace.traceId
    && (event.trace.deviceId === undefined || event.trace.deviceId === value.targetDeviceId)
    && (event.trace.runtimeId === undefined || event.trace.runtimeId === trace.runtimeId || runtimeIds.has(event.trace.runtimeId))
    && event.sequence === index && (index === 0 || event.sequence > traceEvents[index - 1]!.sequence));
}

export function isDeviceConformanceSignedReleaseArtifactV1(value: unknown): value is DeviceConformanceSignedReleaseArtifactV1 {
  return isRecord(value) && hasOnly(value, ["schemaVersion", "signerKeyId", "signature", "release"])
    && value.schemaVersion === DEVICE_CONFORMANCE_SCHEMA_VERSION_V1
    && isString(value.signerKeyId, 128)
    && typeof value.signature === "string" && /^ed25519:[A-Za-z0-9+/]{86}==$/u.test(value.signature)
    && isDeviceConformanceReleaseReportV1(value.release);
}
