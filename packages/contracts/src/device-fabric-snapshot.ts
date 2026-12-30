import {
  isDeviceFabricComponentV1,
  isDeviceFabricRelationshipV1,
  type DeviceFabricComponentV1,
  type DeviceFabricRelationshipV1,
} from "./device-fabric-relations.js";
import {
  DEVICE_FABRIC_SCHEMA_VERSION_V1,
  isDeviceGraphConnectionAliasV1,
  isDeviceGraphIdentityV1,
  isDeviceTwinViewV1,
  type DeviceGraphConnectionAliasV1,
  type DeviceGraphIdentityV1,
  type DeviceTwinViewV1,
} from "./device-fabric.js";

export interface DeviceFabricRuntimeSnapshotV1 {
  readonly schemaVersion: typeof DEVICE_FABRIC_SCHEMA_VERSION_V1;
  readonly sourceRuntimeId: string;
  readonly ownerScope: string;
  readonly sourceRevision: string;
  readonly generatedAt: string;
  readonly digest: string;
  readonly identities: readonly DeviceGraphIdentityV1[];
  readonly connections: readonly DeviceGraphConnectionAliasV1[];
  readonly twins: readonly DeviceTwinViewV1[];
  readonly components: readonly DeviceFabricComponentV1[];
  readonly relationships: readonly DeviceFabricRelationshipV1[];
}

/**
 * Returns the canonical, order-independent JSON representation covered by a
 * runtime snapshot digest. Snapshot collections are sets of records, so their
 * order is normalized before object keys are sorted recursively.
 */
export function canonicalDeviceFabricRuntimeSnapshotV1(
  snapshot: Omit<DeviceFabricRuntimeSnapshotV1, "digest">,
): string {
  return canonicalJson({
    ...snapshot,
    identities: sortSnapshotRecords(snapshot.identities),
    connections: sortSnapshotRecords(snapshot.connections),
    twins: sortSnapshotRecords(snapshot.twins),
    components: sortSnapshotRecords(snapshot.components),
    relationships: sortSnapshotRecords(snapshot.relationships),
  });
}

function sortSnapshotRecords<T>(records: readonly T[]): readonly T[] {
  return [...records].sort((left, right) => canonicalJson(left).localeCompare(canonicalJson(right)));
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).filter(key => record[key] !== undefined).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
}

const isText = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value;

const isTimestamp = (value: unknown): value is string =>
  isText(value, 80) && Number.isFinite(Date.parse(value));

const isDigest = (value: unknown): value is string => /^sha256:[a-f0-9]{64}$/u.test(String(value));

const only = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).every(key => keys.includes(key));

export function isDeviceFabricRuntimeSnapshotV1(value: unknown): value is DeviceFabricRuntimeSnapshotV1 {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  if (!only(row, ["schemaVersion", "sourceRuntimeId", "ownerScope", "sourceRevision", "generatedAt", "digest",
    "identities", "connections", "twins", "components", "relationships"])) return false;
  return row.schemaVersion === DEVICE_FABRIC_SCHEMA_VERSION_V1
    && isText(row.sourceRuntimeId, 256)
    && isText(row.ownerScope)
    && isText(row.sourceRevision, 256)
    && isTimestamp(row.generatedAt)
    && isDigest(row.digest)
    && Array.isArray(row.identities) && row.identities.length <= 4096 && row.identities.every(isDeviceGraphIdentityV1)
    && Array.isArray(row.connections) && row.connections.length <= 8192 && row.connections.every(isDeviceGraphConnectionAliasV1)
    && Array.isArray(row.twins) && row.twins.length <= 16_384 && row.twins.every(isDeviceTwinViewV1)
    && Array.isArray(row.components) && row.components.length <= 16_384 && row.components.every(isDeviceFabricComponentV1)
    && Array.isArray(row.relationships) && row.relationships.length <= 16_384 && row.relationships.every(isDeviceFabricRelationshipV1);
}
