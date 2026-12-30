import type { DeviceKindV1, JsonValue } from "./device.js";

export const DEVICE_RESOURCE_SCHEMA_VERSION_V1 = "1.0" as const;

export const DEVICE_RESOURCE_KINDS_V1 = [
  "adapter",
  "transport",
  "codec",
  "profile",
  "vocabulary",
  "playbook",
  "simulator",
  "capture",
  "documentation",
  "firmware_metadata",
  "edge_package",
] as const;
export type DeviceResourceKindV1 = (typeof DEVICE_RESOURCE_KINDS_V1)[number];

export const DEVICE_RESOURCE_PLATFORMS_V1 = [
  "any",
  "pc",
  "mobile",
  "edge",
  "target",
  "ios",
  "android",
  "macos",
  "windows",
  "linux",
] as const;
export type DeviceResourcePlatformV1 = (typeof DEVICE_RESOURCE_PLATFORMS_V1)[number];

export const DEVICE_RESOURCE_STATES_V1 = [
  "installed",
  "active",
  "disabled",
  "failed",
  "rolled_back",
] as const;
export type DeviceResourceStateV1 = (typeof DEVICE_RESOURCE_STATES_V1)[number];

export const DEVICE_RESOURCE_HEALTH_STATUSES_V1 = ["unknown", "healthy", "degraded", "failed"] as const;
export type DeviceResourceHealthStatusV1 = (typeof DEVICE_RESOURCE_HEALTH_STATUSES_V1)[number];

export interface DeviceResourceSignatureV1 {
  readonly algorithm: "ed25519";
  readonly keyId: string;
  readonly value: string;
}

/**
 * Public publisher key metadata. Private key material is intentionally not a
 * part of the device resource contract and must remain in an installation
 * signing system or platform key store.
 */
export const DEVICE_RESOURCE_PUBLISHER_KEY_SCHEMA_VERSION_V1 = "1.0" as const;
export const DEVICE_RESOURCE_PUBLISHER_KEY_STATES_V1 = ["active", "revoked"] as const;
export type DeviceResourcePublisherKeyStateV1 = (typeof DEVICE_RESOURCE_PUBLISHER_KEY_STATES_V1)[number];

export interface DeviceResourcePublisherKeyV1 {
  readonly schemaVersion: typeof DEVICE_RESOURCE_PUBLISHER_KEY_SCHEMA_VERSION_V1;
  readonly publisherId: string;
  readonly keyId: string;
  readonly algorithm: "ed25519";
  /** Base64 encoded SubjectPublicKeyInfo DER, prefixed with `spki:`. */
  readonly publicKey: string;
  readonly state: DeviceResourcePublisherKeyStateV1;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly revokedAt?: string;
}

export interface DeviceResourceLicenseV1 {
  readonly spdxId: string;
  readonly sourceUrl?: string;
}

export interface DeviceResourceDependencyV1 {
  readonly resourceId: string;
  readonly versionRange: string;
  readonly optional?: boolean;
}

export interface DeviceResourceManifestV1 {
  readonly schemaVersion: typeof DEVICE_RESOURCE_SCHEMA_VERSION_V1;
  readonly resourceId: string;
  readonly revision: string;
  readonly kind: DeviceResourceKindV1;
  readonly version: string;
  readonly contractMajor: 1;
  readonly publisherId: string;
  readonly digest: string;
  readonly signature: DeviceResourceSignatureV1;
  readonly license: DeviceResourceLicenseV1;
  readonly platforms: readonly DeviceResourcePlatformV1[];
  readonly deviceKinds: readonly DeviceKindV1[];
  readonly firmwareRanges?: readonly string[];
  readonly requiredPermissions: readonly string[];
  readonly dependencies: readonly DeviceResourceDependencyV1[];
  readonly entrypoint?: string;
  readonly createdAt: string;
  readonly metadata?: JsonValue;
}

export interface DeviceResourceHealthV1 {
  readonly status: DeviceResourceHealthStatusV1;
  readonly checkedAt: string;
  readonly message?: string;
}

export interface DeviceResourceRecordV1 {
  readonly schemaVersion: typeof DEVICE_RESOURCE_SCHEMA_VERSION_V1;
  readonly manifest: DeviceResourceManifestV1;
  readonly state: DeviceResourceStateV1;
  readonly installedAt: string;
  readonly updatedAt: string;
  readonly health: DeviceResourceHealthV1;
  readonly previousRevision?: string;
}

export interface DeviceResourceCompatibilityContextV1 {
  readonly platform: DeviceResourcePlatformV1;
  readonly contractMajor: number;
  readonly deviceKind?: DeviceKindV1;
  readonly firmwareVersion?: string;
  readonly permissionScopes?: readonly string[];
  /** Optional policy allowlist. When present, an unlisted SPDX id is rejected. */
  readonly allowedLicenseSpdxIds?: readonly string[];
}

export interface DeviceResourceCompatibilityResultV1 {
  readonly compatible: boolean;
  readonly reasons: readonly string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

const isOptionalString = (value: unknown, max = 512): boolean =>
  value === undefined || isString(value, max);

const isTimestamp = (value: unknown): value is string =>
  isString(value, 64) && Number.isFinite(Date.parse(value));

const isChoice = <T extends string>(value: unknown, choices: readonly T[]): value is T =>
  typeof value === "string" && choices.includes(value as T);

const isJsonValue = (value: unknown): value is JsonValue => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (!isRecord(value)) return false;
  return Object.values(value).every(isJsonValue);
};

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every(key => allowed.has(key));
};

const isStringArray = (value: unknown, max = 256): value is readonly string[] =>
  Array.isArray(value) && value.length <= max && value.every(item => isString(item));

const isDigest = (value: unknown): value is string =>
  typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);

const isSemver = (value: unknown): value is string =>
  typeof value === "string" && /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(value);

export function isDeviceResourceSignatureV1(value: unknown): value is DeviceResourceSignatureV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["algorithm", "keyId", "value"])
    && value.algorithm === "ed25519"
    && isString(value.keyId, 128)
    && isString(value.value, 4096);
}

export function isDeviceResourcePublisherKeyV1(value: unknown): value is DeviceResourcePublisherKeyV1 {
  return isRecord(value)
    && hasOnlyKeys(value, [
      "schemaVersion", "publisherId", "keyId", "algorithm", "publicKey", "state", "createdAt", "updatedAt", "revokedAt",
    ])
    && value.schemaVersion === DEVICE_RESOURCE_PUBLISHER_KEY_SCHEMA_VERSION_V1
    && isString(value.publisherId, 256)
    && isString(value.keyId, 128)
    && value.algorithm === "ed25519"
    && typeof value.publicKey === "string"
    && /^spki:[A-Za-z0-9+/]+={0,2}$/.test(value.publicKey)
    && isChoice(value.state, DEVICE_RESOURCE_PUBLISHER_KEY_STATES_V1)
    && isTimestamp(value.createdAt)
    && isTimestamp(value.updatedAt)
    && (value.revokedAt === undefined || isTimestamp(value.revokedAt));
}

export function isDeviceResourceLicenseV1(value: unknown): value is DeviceResourceLicenseV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["spdxId", "sourceUrl"])
    && isString(value.spdxId, 128)
    && isOptionalString(value.sourceUrl, 2048);
}

export function isDeviceResourceDependencyV1(value: unknown): value is DeviceResourceDependencyV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["resourceId", "versionRange", "optional"])
    && isString(value.resourceId, 256)
    && isString(value.versionRange, 128)
    && (value.optional === undefined || typeof value.optional === "boolean");
}

export function isDeviceResourceManifestV1(value: unknown): value is DeviceResourceManifestV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "resourceId", "revision", "kind", "version", "contractMajor", "publisherId",
    "digest", "signature", "license", "platforms", "deviceKinds", "firmwareRanges", "requiredPermissions",
    "dependencies", "entrypoint", "createdAt", "metadata",
  ])) return false;
  return value.schemaVersion === DEVICE_RESOURCE_SCHEMA_VERSION_V1
    && isString(value.resourceId, 256)
    && isString(value.revision, 128)
    && isChoice(value.kind, DEVICE_RESOURCE_KINDS_V1)
    && isSemver(value.version)
    && value.contractMajor === 1
    && isString(value.publisherId, 256)
    && isDigest(value.digest)
    && isDeviceResourceSignatureV1(value.signature)
    && isDeviceResourceLicenseV1(value.license)
    && Array.isArray(value.platforms)
    && value.platforms.length > 0
    && value.platforms.length <= DEVICE_RESOURCE_PLATFORMS_V1.length
    && value.platforms.every(item => isChoice(item, DEVICE_RESOURCE_PLATFORMS_V1))
    && isStringArray(value.deviceKinds)
    && value.deviceKinds.every(item => isChoice(item, [
      "pc", "linux", "android", "vehicle", "head_unit", "hardware", "home_assistant", "router", "printer", "other",
    ] as const))
    && (value.firmwareRanges === undefined || isStringArray(value.firmwareRanges))
    && isStringArray(value.requiredPermissions)
    && Array.isArray(value.dependencies)
    && value.dependencies.length <= 128
    && value.dependencies.every(isDeviceResourceDependencyV1)
    && isOptionalString(value.entrypoint, 1024)
    && isTimestamp(value.createdAt)
    && (value.metadata === undefined || isJsonValue(value.metadata));
}

export function isDeviceResourceHealthV1(value: unknown): value is DeviceResourceHealthV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["status", "checkedAt", "message"])
    && isChoice(value.status, DEVICE_RESOURCE_HEALTH_STATUSES_V1)
    && isTimestamp(value.checkedAt)
    && isOptionalString(value.message, 1024);
}

export function isDeviceResourceRecordV1(value: unknown): value is DeviceResourceRecordV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["schemaVersion", "manifest", "state", "installedAt", "updatedAt", "health", "previousRevision"])
    && value.schemaVersion === DEVICE_RESOURCE_SCHEMA_VERSION_V1
    && isDeviceResourceManifestV1(value.manifest)
    && isChoice(value.state, DEVICE_RESOURCE_STATES_V1)
    && isTimestamp(value.installedAt)
    && isTimestamp(value.updatedAt)
    && isDeviceResourceHealthV1(value.health)
    && isOptionalString(value.previousRevision, 128);
}

export function isDeviceResourceCompatibilityContextV1(value: unknown): value is DeviceResourceCompatibilityContextV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["platform", "contractMajor", "deviceKind", "firmwareVersion", "permissionScopes", "allowedLicenseSpdxIds"])
    && isChoice(value.platform, DEVICE_RESOURCE_PLATFORMS_V1)
    && typeof value.contractMajor === "number"
    && Number.isSafeInteger(value.contractMajor)
    && value.contractMajor >= 1
    && (value.deviceKind === undefined || isChoice(value.deviceKind, [
      "pc", "linux", "android", "vehicle", "head_unit", "hardware", "home_assistant", "router", "printer", "other",
    ] as const))
    && isOptionalString(value.firmwareVersion, 128)
    && (value.permissionScopes === undefined || isStringArray(value.permissionScopes))
    && (value.allowedLicenseSpdxIds === undefined || isStringArray(value.allowedLicenseSpdxIds, 128));
}

export function checkDeviceResourceCompatibilityV1(
  manifest: DeviceResourceManifestV1,
  context: DeviceResourceCompatibilityContextV1,
): DeviceResourceCompatibilityResultV1 {
  const reasons: string[] = [];
  if (manifest.contractMajor !== context.contractMajor) reasons.push("contract_major_mismatch");
  if (!manifest.platforms.includes("any") && !manifest.platforms.includes(context.platform)) reasons.push("platform_unsupported");
  if (context.deviceKind && manifest.deviceKinds.length > 0 && !manifest.deviceKinds.includes(context.deviceKind)) {
    reasons.push("device_kind_unsupported");
  }
  if (manifest.firmwareRanges && manifest.firmwareRanges.length > 0) {
    if (!context.firmwareVersion) {
      reasons.push("firmware_version_missing");
    } else if (!manifest.firmwareRanges.some(range => matchesDeviceFirmwareRange(context.firmwareVersion!, range))) {
      reasons.push("firmware_unsupported");
    }
  }
  if (context.allowedLicenseSpdxIds && !context.allowedLicenseSpdxIds.includes(manifest.license.spdxId)) {
    reasons.push("license_unsupported");
  }
  if (manifest.requiredPermissions.length > 0) {
    const granted = new Set(context.permissionScopes ?? []);
    if (!manifest.requiredPermissions.every(permission => granted.has(permission))) reasons.push("permission_missing");
  }
  return { compatible: reasons.length === 0, reasons };
}

export function matchesDeviceFirmwareRange(version: string, range: string): boolean {
  const actual = versionParts(version);
  if (!actual) return false;
  if (range === "*" || range === "latest") return true;
  const exact = versionParts(range);
  if (exact && range === `${exact[0]}.${exact[1]}.${exact[2]}`) {
    return actual.every((part, index) => part === exact[index]);
  }
  const caret = /^\^(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(range);
  if (caret) {
    const major = Number(caret[1]);
    const minor = caret[2] === undefined ? 0 : Number(caret[2]);
    const patch = caret[3] === undefined ? 0 : Number(caret[3]);
    return actual[0] === major && (actual[1] > minor || (actual[1] === minor && actual[2] >= patch));
  }
  const minimum = /^>=(\d+)\.(\d+)\.(\d+)$/.exec(range);
  if (minimum) {
    const required: readonly [number, number, number] = [Number(minimum[1]), Number(minimum[2]), Number(minimum[3])];
    for (let index = 0; index < actual.length; index += 1) {
      if (actual[index]! > required[index]!) return true;
      if (actual[index]! < required[index]!) return false;
    }
    return true;
  }
  return false;
}

function versionParts(version: string): readonly [number, number, number] | undefined {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+][0-9A-Za-z.-]+)?$/.exec(version);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}
