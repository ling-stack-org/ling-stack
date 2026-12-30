import type { JsonValue } from "./device.js";

export const DEVICE_EVENT_SCHEMA_VERSION_V1 = "1.0" as const;

export const DEVICE_EVENT_KINDS_V1 = [
  "task_transition",
  "approval",
  "device_state",
  "health",
  "capability",
  "action_receipt",
  "verification",
  "evidence",
  "resource",
  "telemetry",
  "protocol_capture",
  "revocation",
] as const;
export type DeviceEventKindV1 = (typeof DEVICE_EVENT_KINDS_V1)[number];

export const DEVICE_EVENT_OWNER_KINDS_V1 = ["daemon", "mobile", "edge"] as const;
export type DeviceEventOwnerKindV1 = (typeof DEVICE_EVENT_OWNER_KINDS_V1)[number];

export interface DeviceEventEnvelopeV1 {
  readonly schemaVersion: typeof DEVICE_EVENT_SCHEMA_VERSION_V1;
  readonly eventId: string;
  readonly streamId: string;
  readonly ownerKind: DeviceEventOwnerKindV1;
  readonly ownerId: string;
  readonly generation: number;
  readonly sequence: number;
  readonly subjectKind: "device" | "task" | "attempt" | "resource" | "runtime";
  readonly subjectId: string;
  readonly kind: DeviceEventKindV1;
  readonly occurredAt: string;
  readonly receivedAt: string;
  readonly freshnessUntil?: string;
  readonly provenance: readonly string[];
  readonly redactionClass: "public" | "sensitive" | "secret_adjacent";
  readonly attemptId?: string;
  readonly payload: JsonValue;
}

export interface DeviceEventSnapshotV1 {
  readonly schemaVersion: typeof DEVICE_EVENT_SCHEMA_VERSION_V1;
  readonly snapshotId: string;
  readonly streamId: string;
  readonly generation: number;
  readonly lastSequence: number;
  readonly generatedAt: string;
  readonly state: JsonValue;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

const isTimestamp = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));

const isInteger = (value: unknown, minimum = 0): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;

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

export function isDeviceEventEnvelopeV1(value: unknown): value is DeviceEventEnvelopeV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "eventId", "streamId", "ownerKind", "ownerId", "generation", "sequence",
    "subjectKind", "subjectId", "kind", "occurredAt", "receivedAt", "freshnessUntil", "provenance",
    "redactionClass", "attemptId", "payload",
  ])) return false;
  return value.schemaVersion === DEVICE_EVENT_SCHEMA_VERSION_V1
    && isString(value.eventId, 128)
    && isString(value.streamId, 128)
    && isChoice(value.ownerKind, DEVICE_EVENT_OWNER_KINDS_V1)
    && isString(value.ownerId)
    && isInteger(value.generation, 1)
    && isInteger(value.sequence, 1)
    && isChoice(value.subjectKind, ["device", "task", "attempt", "resource", "runtime"] as const)
    && isString(value.subjectId)
    && isChoice(value.kind, DEVICE_EVENT_KINDS_V1)
    && isTimestamp(value.occurredAt)
    && isTimestamp(value.receivedAt)
    && (value.freshnessUntil === undefined || isTimestamp(value.freshnessUntil))
    && Array.isArray(value.provenance)
    && value.provenance.length <= 64
    && value.provenance.every(item => isString(item, 256))
    && isChoice(value.redactionClass, ["public", "sensitive", "secret_adjacent"] as const)
    && (value.attemptId === undefined || isString(value.attemptId, 128))
    && isJsonValue(value.payload);
}

export function isDeviceEventSnapshotV1(value: unknown): value is DeviceEventSnapshotV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["schemaVersion", "snapshotId", "streamId", "generation", "lastSequence", "generatedAt", "state"])
    && value.schemaVersion === DEVICE_EVENT_SCHEMA_VERSION_V1
    && isString(value.snapshotId, 128)
    && isString(value.streamId, 128)
    && isInteger(value.generation, 1)
    && isInteger(value.lastSequence, 0)
    && isTimestamp(value.generatedAt)
    && isJsonValue(value.state);
}
