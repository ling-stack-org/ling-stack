import type {
  DeviceResourceCompatibilityContextV1,
  DeviceResourceManifestV1,
  DeviceResourcePlatformV1,
} from "./resource-registry.js";
import {
  isDeviceResourceCompatibilityContextV1,
  isDeviceResourceManifestV1,
} from "./resource-registry.js";

export const DEVICE_RESOURCE_DELIVERY_SCHEMA_VERSION_V1 = "1.0" as const;

export const DEVICE_RESOURCE_DELIVERY_STATES_V1 = [
  "staged",
  "verified",
  "activating",
  "active",
  "failed",
  "rolled_back",
] as const;
export type DeviceResourceDeliveryStateV1 = (typeof DEVICE_RESOURCE_DELIVERY_STATES_V1)[number];

export const DEVICE_RESOURCE_DELIVERY_CHANNELS_V1 = [
  "daemon",
  "mobile_app",
  "pc_runtime",
  "edge_runtime",
  "target_maintenance",
] as const;
export type DeviceResourceDeliveryChannelV1 = (typeof DEVICE_RESOURCE_DELIVERY_CHANNELS_V1)[number];

export const DEVICE_RESOURCE_DELIVERY_RUNTIME_KINDS_V1 = [
  "pc",
  "mobile",
  "edge",
  "target",
] as const;
export type DeviceResourceDeliveryRuntimeKindV1 = (typeof DEVICE_RESOURCE_DELIVERY_RUNTIME_KINDS_V1)[number];

export const DEVICE_RESOURCE_DELIVERY_FAILURE_CODES_V1 = [
  "activation_failed",
  "binding_mismatch",
  "compatibility_failed",
  "dependency_missing",
  "digest_mismatch",
  "interrupted",
  "signature_invalid",
  "artifact_unavailable",
] as const;
export type DeviceResourceDeliveryFailureCodeV1 = (typeof DEVICE_RESOURCE_DELIVERY_FAILURE_CODES_V1)[number];

export interface DeviceResourceDeliveryBindingV1 {
  readonly runtimeId: string;
  readonly runtimeKind: DeviceResourceDeliveryRuntimeKindV1;
  readonly platform: DeviceResourcePlatformV1;
  readonly channel: DeviceResourceDeliveryChannelV1;
  readonly targetId?: string;
}

export interface DeviceResourceDeliveryFailureV1 {
  readonly code: DeviceResourceDeliveryFailureCodeV1;
  readonly message: string;
  readonly at: string;
}

export interface DeviceResourceDeliveryRecordV1 {
  readonly schemaVersion: typeof DEVICE_RESOURCE_DELIVERY_SCHEMA_VERSION_V1;
  readonly deliveryId: string;
  readonly resourceId: string;
  readonly revision: string;
  readonly artifactDigest: string;
  readonly artifactTransferId?: string;
  readonly manifest: DeviceResourceManifestV1;
  readonly compatibility: DeviceResourceCompatibilityContextV1;
  readonly binding: DeviceResourceDeliveryBindingV1;
  readonly state: DeviceResourceDeliveryStateV1;
  readonly attempt: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly failure?: DeviceResourceDeliveryFailureV1;
}

export const DEVICE_RESOURCE_ARTIFACT_TRANSFER_SCHEMA_VERSION_V1 = "1.0" as const;
export const DEVICE_RESOURCE_ARTIFACT_TRANSFER_STATES_V1 = ["receiving", "complete", "failed"] as const;
export type DeviceResourceArtifactTransferStateV1 = (typeof DEVICE_RESOURCE_ARTIFACT_TRANSFER_STATES_V1)[number];
export const DEVICE_RESOURCE_ARTIFACT_TRANSFER_FAILURE_CODES_V1 = ["aborted", "digest_mismatch", "size_mismatch"] as const;
export type DeviceResourceArtifactTransferFailureCodeV1 = (typeof DEVICE_RESOURCE_ARTIFACT_TRANSFER_FAILURE_CODES_V1)[number];

export interface DeviceResourceArtifactTransferFailureV1 {
  readonly code: DeviceResourceArtifactTransferFailureCodeV1;
  readonly message: string;
  readonly at: string;
}

export interface DeviceResourceArtifactTransferRecordV1 {
  readonly schemaVersion: typeof DEVICE_RESOURCE_ARTIFACT_TRANSFER_SCHEMA_VERSION_V1;
  readonly transferId: string;
  readonly deliveryId: string;
  readonly artifactDigest: string;
  readonly totalBytes: number;
  readonly receivedBytes: number;
  readonly state: DeviceResourceArtifactTransferStateV1;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly failure?: DeviceResourceArtifactTransferFailureV1;
}

const RUNTIME_KINDS = new Set(DEVICE_RESOURCE_DELIVERY_RUNTIME_KINDS_V1);
const CHANNELS = new Set(DEVICE_RESOURCE_DELIVERY_CHANNELS_V1);
const STATES = new Set(DEVICE_RESOURCE_DELIVERY_STATES_V1);
const FAILURE_CODES = new Set(DEVICE_RESOURCE_DELIVERY_FAILURE_CODES_V1);
const PLATFORMS = new Set<DeviceResourcePlatformV1>([
  "any", "pc", "mobile", "edge", "target", "ios", "android", "macos", "windows", "linux",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

const isTimestamp = (value: unknown): value is string =>
  isString(value, 64) && Number.isFinite(Date.parse(value));

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every(key => allowed.has(key));
};

export function isDeviceResourceDeliveryBindingV1(value: unknown): value is DeviceResourceDeliveryBindingV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, ["runtimeId", "runtimeKind", "platform", "channel", "targetId"])) return false;
  return isString(value.runtimeId, 256)
    && typeof value.runtimeKind === "string" && RUNTIME_KINDS.has(value.runtimeKind as DeviceResourceDeliveryRuntimeKindV1)
    && typeof value.platform === "string" && PLATFORMS.has(value.platform as DeviceResourcePlatformV1)
    && typeof value.channel === "string" && CHANNELS.has(value.channel as DeviceResourceDeliveryChannelV1)
    && (value.targetId === undefined || isString(value.targetId, 256));
}

export function isDeviceResourceDeliveryFailureV1(value: unknown): value is DeviceResourceDeliveryFailureV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, ["code", "message", "at"])) return false;
  return typeof value.code === "string"
    && FAILURE_CODES.has(value.code as DeviceResourceDeliveryFailureCodeV1)
    && isString(value.message, 1024)
    && isTimestamp(value.at);
}

export function isDeviceResourceDeliveryRecordV1(value: unknown): value is DeviceResourceDeliveryRecordV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "deliveryId", "resourceId", "revision", "artifactDigest", "artifactTransferId", "manifest", "compatibility",
    "binding", "state", "attempt", "createdAt", "updatedAt", "failure",
  ])) return false;
  return value.schemaVersion === DEVICE_RESOURCE_DELIVERY_SCHEMA_VERSION_V1
    && isString(value.deliveryId, 256)
    && isString(value.resourceId, 256)
    && isString(value.revision, 128)
    && typeof value.artifactDigest === "string"
    && /^sha256:[0-9a-f]{64}$/.test(value.artifactDigest)
    && (value.artifactTransferId === undefined || isString(value.artifactTransferId, 256))
    && isDeviceResourceManifestV1(value.manifest)
    && value.manifest.resourceId === value.resourceId
    && value.manifest.revision === value.revision
    && isDeviceResourceCompatibilityContextV1(value.compatibility)
    && isDeviceResourceDeliveryBindingV1(value.binding)
    && typeof value.state === "string" && STATES.has(value.state as DeviceResourceDeliveryStateV1)
    && typeof value.attempt === "number" && Number.isSafeInteger(value.attempt) && value.attempt >= 1
    && isTimestamp(value.createdAt)
    && isTimestamp(value.updatedAt)
    && (value.failure === undefined || isDeviceResourceDeliveryFailureV1(value.failure));
}

export function isDeviceResourceArtifactTransferFailureV1(value: unknown): value is DeviceResourceArtifactTransferFailureV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, ["code", "message", "at"])) return false;
  return typeof value.code === "string"
    && DEVICE_RESOURCE_ARTIFACT_TRANSFER_FAILURE_CODES_V1.includes(value.code as DeviceResourceArtifactTransferFailureCodeV1)
    && isString(value.message, 1024)
    && isTimestamp(value.at);
}

export function isDeviceResourceArtifactTransferRecordV1(value: unknown): value is DeviceResourceArtifactTransferRecordV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "transferId", "deliveryId", "artifactDigest", "totalBytes", "receivedBytes", "state",
    "createdAt", "updatedAt", "failure",
  ])) return false;
  return value.schemaVersion === DEVICE_RESOURCE_ARTIFACT_TRANSFER_SCHEMA_VERSION_V1
    && isString(value.transferId, 256)
    && isString(value.deliveryId, 256)
    && typeof value.artifactDigest === "string"
    && /^sha256:[0-9a-f]{64}$/.test(value.artifactDigest)
    && typeof value.totalBytes === "number" && Number.isSafeInteger(value.totalBytes) && value.totalBytes >= 0
    && typeof value.receivedBytes === "number" && Number.isSafeInteger(value.receivedBytes)
    && value.receivedBytes >= 0 && value.receivedBytes <= value.totalBytes
    && DEVICE_RESOURCE_ARTIFACT_TRANSFER_STATES_V1.includes(value.state as DeviceResourceArtifactTransferStateV1)
    && isTimestamp(value.createdAt)
    && isTimestamp(value.updatedAt)
    && (value.failure === undefined || isDeviceResourceArtifactTransferFailureV1(value.failure));
}
