import { DEVICE_FABRIC_SCHEMA_VERSION_V1 } from "./device-fabric.js";

export const DEVICE_FABRIC_RELATIONS_SCHEMA_VERSION_V1 = DEVICE_FABRIC_SCHEMA_VERSION_V1;

export const DEVICE_FABRIC_COMPONENT_KINDS_V1 = ["sensor", "actuator", "controller", "bridge", "service"] as const;
export type DeviceFabricComponentKindV1 = (typeof DEVICE_FABRIC_COMPONENT_KINDS_V1)[number];

export const DEVICE_FABRIC_RELATIONSHIP_KINDS_V1 = [
  "contains", "connects_to", "located_at", "owned_by", "controls", "observes",
] as const;
export type DeviceFabricRelationshipKindV1 = (typeof DEVICE_FABRIC_RELATIONSHIP_KINDS_V1)[number];

const subjectKinds = ["device", "component", "connection"] as const;
export type DeviceFabricRelationshipSubjectKindV1 = (typeof subjectKinds)[number];

export interface DeviceFabricComponentV1 {
  readonly schemaVersion: typeof DEVICE_FABRIC_RELATIONS_SCHEMA_VERSION_V1;
  readonly id: string;
  readonly deviceId: string;
  readonly parentComponentId?: string;
  readonly kind: DeviceFabricComponentKindV1;
  readonly displayName: string;
  readonly ownerScope: string;
  readonly componentRevision: string;
  readonly capabilityRefs?: readonly string[];
}

export interface DeviceFabricRelationshipV1 {
  readonly schemaVersion: typeof DEVICE_FABRIC_RELATIONS_SCHEMA_VERSION_V1;
  readonly id: string;
  readonly ownerScope: string;
  readonly sourceKind: DeviceFabricRelationshipSubjectKindV1;
  readonly sourceId: string;
  readonly targetKind: DeviceFabricRelationshipSubjectKindV1;
  readonly targetId: string;
  readonly kind: DeviceFabricRelationshipKindV1;
  readonly connectionId?: string;
  readonly evidenceRef: string;
  readonly observedAt: string;
  readonly validUntil?: string;
  readonly relationshipRevision: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value;
const optionalText = (value: unknown): boolean => value === undefined || text(value);
const choice = <T extends string>(value: unknown, values: readonly T[]): value is T =>
  typeof value === "string" && values.includes(value as T);
const timestamp = (value: unknown): value is string => text(value, 80) && Number.isFinite(Date.parse(value));
const only = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).every(key => keys.includes(key));

function permitsEndpoints(
  kind: DeviceFabricRelationshipKindV1,
  source: DeviceFabricRelationshipSubjectKindV1,
  target: DeviceFabricRelationshipSubjectKindV1,
): boolean {
  switch (kind) {
    case "connects_to": return true;
    case "located_at":
    case "owned_by": return target === "device";
    case "contains": return source === "device" || (source === "component" && target === "component");
    case "controls":
    case "observes": return source !== "connection" && target !== "connection";
  }
}

export function isDeviceFabricComponentV1(value: unknown): value is DeviceFabricComponentV1 {
  if (!isRecord(value) || !only(value, [
    "schemaVersion", "id", "deviceId", "parentComponentId", "kind", "displayName", "ownerScope",
    "componentRevision", "capabilityRefs",
  ])) return false;
  const refs = value.capabilityRefs;
  return value.schemaVersion === DEVICE_FABRIC_RELATIONS_SCHEMA_VERSION_V1
    && text(value.id) && text(value.deviceId) && optionalText(value.parentComponentId)
    && value.parentComponentId !== value.id
    && choice(value.kind, DEVICE_FABRIC_COMPONENT_KINDS_V1) && text(value.displayName)
    && text(value.ownerScope) && text(value.componentRevision)
    && (refs === undefined || (Array.isArray(refs) && refs.every(ref => text(ref)) && new Set(refs).size === refs.length));
}

export function isDeviceFabricRelationshipV1(value: unknown): value is DeviceFabricRelationshipV1 {
  if (!isRecord(value) || !only(value, [
    "schemaVersion", "id", "ownerScope", "sourceKind", "sourceId", "targetKind", "targetId",
    "kind", "connectionId", "observedAt", "validUntil", "evidenceRef", "relationshipRevision",
  ])) return false;
  return value.schemaVersion === DEVICE_FABRIC_RELATIONS_SCHEMA_VERSION_V1
    && text(value.id) && text(value.ownerScope)
    && choice(value.sourceKind, subjectKinds) && text(value.sourceId)
    && choice(value.targetKind, subjectKinds) && text(value.targetId)
    && (value.sourceKind !== value.targetKind || value.sourceId !== value.targetId)
    && choice(value.kind, DEVICE_FABRIC_RELATIONSHIP_KINDS_V1)
    && permitsEndpoints(value.kind, value.sourceKind, value.targetKind)
    && optionalText(value.connectionId) && text(value.evidenceRef) && timestamp(value.observedAt)
    && (value.validUntil === undefined || (timestamp(value.validUntil) && Date.parse(value.validUntil) >= Date.parse(value.observedAt)))
    && text(value.relationshipRevision);
}
