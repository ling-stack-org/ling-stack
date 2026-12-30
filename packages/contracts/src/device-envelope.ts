import {
  DEVICE_CONTRACT_MAJOR_V1,
  isAdapterManifestV1,
  isDeviceActionRequestV1,
  isDeviceActionResultV1,
  isDeviceCapabilitySnapshotV1,
  isDeviceObservationV1,
  isDeviceProfileV1,
  isDeviceTaskV1,
  isDeviceVerificationResultV1,
  type AdapterManifestV1,
  type DeviceActionRequestV1,
  type DeviceActionResultV1,
  type DeviceCapabilitySnapshotV1,
  type DeviceObservationV1,
  type DeviceProfileV1,
  type DeviceTaskV1,
  type DeviceVerificationResultV1,
} from "./device.js";

/**
 * Transport metadata that is deliberately kept outside the domain record.
 * Domain records remain suitable for SQLite and local projections, while this
 * wrapper supplies the stable cross-runtime wire identity and compatibility
 * decision described by the D1 contract baseline.
 */
export interface DeviceContractHeaderV1 {
  readonly contract: "ling.device";
  readonly contractMajor: typeof DEVICE_CONTRACT_MAJOR_V1;
  readonly schemaVersion: `1.${number}`;
  readonly recordType: DeviceContractRecordTypeV1;
  readonly requestId: string;
  readonly createdAt: string;
  readonly redaction: DeviceContractRedactionV1;
}

export const DEVICE_CONTRACT_RECORD_TYPES_V1 = [
  "adapter_manifest",
  "device_profile",
  "capability_snapshot",
  "action_request",
  "action_result",
  "verification_result",
  "observation",
  "task",
] as const;
export type DeviceContractRecordTypeV1 = (typeof DEVICE_CONTRACT_RECORD_TYPES_V1)[number];

export const DEVICE_CONTRACT_REDACTIONS_V1 = ["public", "scoped", "secret_ref_only"] as const;
export type DeviceContractRedactionV1 = (typeof DEVICE_CONTRACT_REDACTIONS_V1)[number];

export interface DeviceContractPayloadMapV1 {
  readonly adapter_manifest: AdapterManifestV1;
  readonly device_profile: DeviceProfileV1;
  readonly capability_snapshot: DeviceCapabilitySnapshotV1;
  readonly action_request: DeviceActionRequestV1;
  readonly action_result: DeviceActionResultV1;
  readonly verification_result: DeviceVerificationResultV1;
  readonly observation: DeviceObservationV1;
  readonly task: DeviceTaskV1;
}

export type DeviceContractEnvelopeV1<K extends DeviceContractRecordTypeV1 = DeviceContractRecordTypeV1> =
  DeviceContractHeaderV1 & { readonly recordType: K; readonly payload: DeviceContractPayloadMapV1[K] };

export interface DeviceContractEnvelopeOptionsV1 {
  readonly requestId: string;
  readonly createdAt: string;
  readonly redaction: DeviceContractRedactionV1;
  readonly schemaVersion?: `1.${number}`;
}

export function createDeviceContractEnvelopeV1<K extends DeviceContractRecordTypeV1>(
  recordType: K,
  payload: DeviceContractPayloadMapV1[K],
  options: DeviceContractEnvelopeOptionsV1,
): DeviceContractEnvelopeV1<K> {
  if (!isPayloadForRecordType(recordType, payload)) throw new TypeError(`Invalid ${recordType} payload`);
  const envelope = {
    contract: "ling.device" as const,
    contractMajor: DEVICE_CONTRACT_MAJOR_V1,
    schemaVersion: options.schemaVersion ?? "1.0" as const,
    recordType,
    requestId: options.requestId,
    createdAt: options.createdAt,
    redaction: options.redaction,
    payload,
  } satisfies DeviceContractEnvelopeV1<K>;
  if (!isDeviceContractEnvelopeV1(envelope)) throw new TypeError("Invalid ling.device envelope");
  return envelope;
}

export function isDeviceContractEnvelopeV1(value: unknown): value is DeviceContractEnvelopeV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "contract", "contractMajor", "schemaVersion", "recordType", "requestId", "createdAt", "redaction", "payload",
  ])) return false;
  if (value.contract !== "ling.device" || value.contractMajor !== DEVICE_CONTRACT_MAJOR_V1
    || typeof value.schemaVersion !== "string" || !/^1\.[0-9]+$/u.test(value.schemaVersion)
    || !isRecord(value.payload) || !isUuid(value.requestId) || !isUtcTimestamp(value.createdAt)
    || !isEnum(value.recordType, DEVICE_CONTRACT_RECORD_TYPES_V1)
    || !isEnum(value.redaction, DEVICE_CONTRACT_REDACTIONS_V1)) return false;
  return isPayloadForRecordType(value.recordType, value.payload);
}

export const projectAdapterManifestV1 = (payload: AdapterManifestV1, options: DeviceContractEnvelopeOptionsV1) =>
  createDeviceContractEnvelopeV1("adapter_manifest", payload, options);
export const projectDeviceProfileV1 = (payload: DeviceProfileV1, options: DeviceContractEnvelopeOptionsV1) =>
  createDeviceContractEnvelopeV1("device_profile", payload, options);
export const projectDeviceCapabilitySnapshotV1 = (payload: DeviceCapabilitySnapshotV1, options: DeviceContractEnvelopeOptionsV1) =>
  createDeviceContractEnvelopeV1("capability_snapshot", payload, options);
export const projectDeviceActionRequestV1 = (payload: DeviceActionRequestV1, options: DeviceContractEnvelopeOptionsV1) =>
  createDeviceContractEnvelopeV1("action_request", payload, options);
export const projectDeviceActionResultV1 = (payload: DeviceActionResultV1, options: DeviceContractEnvelopeOptionsV1) =>
  createDeviceContractEnvelopeV1("action_result", payload, options);
export const projectDeviceVerificationResultV1 = (payload: DeviceVerificationResultV1, options: DeviceContractEnvelopeOptionsV1) =>
  createDeviceContractEnvelopeV1("verification_result", payload, options);
export const projectDeviceObservationV1 = (payload: DeviceObservationV1, options: DeviceContractEnvelopeOptionsV1) =>
  createDeviceContractEnvelopeV1("observation", payload, options);
export const projectDeviceTaskV1 = (payload: DeviceTaskV1, options: DeviceContractEnvelopeOptionsV1) =>
  createDeviceContractEnvelopeV1("task", payload, options);

function isPayloadForRecordType<K extends DeviceContractRecordTypeV1>(recordType: K, payload: unknown): payload is DeviceContractPayloadMapV1[K] {
  switch (recordType) {
    case "adapter_manifest": return isAdapterManifestV1(payload);
    case "device_profile": return isDeviceProfileV1(payload);
    case "capability_snapshot": return isDeviceCapabilitySnapshotV1(payload);
    case "action_request": return isDeviceActionRequestV1(payload);
    case "action_result": return isDeviceActionResultV1(payload);
    case "verification_result": return isDeviceVerificationResultV1(payload);
    case "observation": return isDeviceObservationV1(payload);
    case "task": return isDeviceTaskV1(payload);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = new Set(allowed);
  return Object.keys(value).every(key => keys.has(key));
}

function isEnum<T extends string>(value: unknown, choices: readonly T[]): value is T {
  return typeof value === "string" && choices.includes(value as T);
}

function isUuid(value: unknown): value is string {
  return typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value);
}

function isUtcTimestamp(value: unknown): value is string {
  return typeof value === "string" && value.endsWith("Z") && Number.isFinite(Date.parse(value));
}
