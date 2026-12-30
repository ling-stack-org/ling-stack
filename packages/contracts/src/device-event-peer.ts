import type { DeviceEventEnvelopeV1, DeviceEventKindV1, DeviceEventOwnerKindV1 } from "./device-events.js";
import type { JsonValue } from "./device.js";

export const DEVICE_EVENT_PEER_PROJECTION_SCHEMA_VERSION_V1 = "1.0" as const;

export interface DeviceEventPeerProjectionRequestV1 {
  readonly schemaVersion: typeof DEVICE_EVENT_PEER_PROJECTION_SCHEMA_VERSION_V1;
  readonly projectionId: string;
  readonly targetPeerId: string;
  readonly sourceOwnerKind: DeviceEventOwnerKindV1;
  readonly sourceOwnerId: string;
  readonly streamId: string;
  readonly generation: number;
  readonly afterSequence: number;
  readonly limit: number;
  readonly requestNonce: string;
  readonly requestedAt: string;
}

export interface DeviceEventPeerProjectionEventV1 {
  readonly schemaVersion: typeof DEVICE_EVENT_PEER_PROJECTION_SCHEMA_VERSION_V1;
  readonly eventId: string;
  readonly streamId: string;
  readonly sourceOwnerKind: DeviceEventOwnerKindV1;
  readonly sourceOwnerId: string;
  readonly generation: number;
  readonly sequence: number;
  readonly subjectKind: DeviceEventEnvelopeV1["subjectKind"];
  readonly subjectId: string;
  readonly kind: DeviceEventKindV1;
  readonly occurredAt: string;
  readonly receivedAt: string;
  readonly freshnessUntil?: string;
  readonly provenance: readonly string[];
  readonly redacted: boolean;
  readonly payload: JsonValue;
}

export interface DeviceEventPeerProjectionSnapshotV1 {
  readonly schemaVersion: typeof DEVICE_EVENT_PEER_PROJECTION_SCHEMA_VERSION_V1;
  readonly snapshotId: string;
  readonly streamId: string;
  readonly generation: number;
  readonly lastSequence: number;
  readonly generatedAt: string;
  readonly redacted: true;
}

export interface DeviceEventPeerProjectionPageV1 {
  readonly schemaVersion: typeof DEVICE_EVENT_PEER_PROJECTION_SCHEMA_VERSION_V1;
  readonly projectionId: string;
  readonly targetPeerId: string;
  readonly sourceOwnerKind: DeviceEventOwnerKindV1;
  readonly sourceOwnerId: string;
  readonly streamId: string;
  readonly generation: number;
  readonly afterSequence: number;
  readonly nextSequence: number;
  readonly hasMore: boolean;
  readonly events: readonly DeviceEventPeerProjectionEventV1[];
  readonly snapshot?: DeviceEventPeerProjectionSnapshotV1;
}

export interface DeviceEventPeerProjectionCursorV1 {
  readonly schemaVersion: typeof DEVICE_EVENT_PEER_PROJECTION_SCHEMA_VERSION_V1;
  readonly projectionId: string;
  readonly targetPeerId: string;
  readonly sourceOwnerKind: DeviceEventOwnerKindV1;
  readonly sourceOwnerId: string;
  readonly streamId: string;
  readonly generation: number;
  readonly lastSentSequence: number;
  readonly revision: number;
  readonly lastRequestNonce: string;
  readonly lastPage: DeviceEventPeerProjectionPageV1;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;
const isTimestamp = (value: unknown): value is string =>
  isText(value, 80) && Number.isFinite(Date.parse(value));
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
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).every(key => keys.includes(key));
const ownerKinds = ["daemon", "mobile", "edge"] as const;
const subjectKinds = ["device", "task", "attempt", "resource", "runtime"] as const;
const eventKinds = ["task_transition", "approval", "device_state", "health", "capability", "action_receipt", "verification", "evidence", "resource", "telemetry", "protocol_capture", "revocation"] as const;

export function isDeviceEventPeerProjectionRequestV1(value: unknown): value is DeviceEventPeerProjectionRequestV1 {
  return isRecord(value) && hasOnly(value, ["schemaVersion", "projectionId", "targetPeerId", "sourceOwnerKind", "sourceOwnerId", "streamId", "generation", "afterSequence", "limit", "requestNonce", "requestedAt"])
    && value.schemaVersion === DEVICE_EVENT_PEER_PROJECTION_SCHEMA_VERSION_V1
    && isText(value.projectionId) && isText(value.targetPeerId) && isChoice(value.sourceOwnerKind, ownerKinds)
    && isText(value.sourceOwnerId) && isText(value.streamId) && isInteger(value.generation, 1)
    && isInteger(value.afterSequence) && isInteger(value.limit, 1) && value.limit <= 512
    && isText(value.requestNonce, 256) && isTimestamp(value.requestedAt);
}

export function isDeviceEventPeerProjectionEventV1(value: unknown): value is DeviceEventPeerProjectionEventV1 {
  return isRecord(value) && hasOnly(value, ["schemaVersion", "eventId", "streamId", "sourceOwnerKind", "sourceOwnerId", "generation", "sequence", "subjectKind", "subjectId", "kind", "occurredAt", "receivedAt", "freshnessUntil", "provenance", "redacted", "payload"])
    && value.schemaVersion === DEVICE_EVENT_PEER_PROJECTION_SCHEMA_VERSION_V1
    && isText(value.eventId, 128) && isText(value.streamId, 128) && isChoice(value.sourceOwnerKind, ownerKinds)
    && isText(value.sourceOwnerId) && isInteger(value.generation, 1) && isInteger(value.sequence, 1)
    && isChoice(value.subjectKind, subjectKinds) && isText(value.subjectId) && isChoice(value.kind, eventKinds)
    && isTimestamp(value.occurredAt) && isTimestamp(value.receivedAt)
    && (value.freshnessUntil === undefined || isTimestamp(value.freshnessUntil))
    && Array.isArray(value.provenance) && value.provenance.length <= 64 && value.provenance.every(item => isText(item, 256))
    && (value.kind !== "protocol_capture" || (value.redacted === true && value.provenance.length === 1 && value.provenance[0] === "redacted"
      && isRecord(value.payload) && hasOnly(value.payload, ["redacted"]) && value.payload.redacted === true))
    && typeof value.redacted === "boolean" && isJsonValue(value.payload);
}

export function isDeviceEventPeerProjectionSnapshotV1(value: unknown): value is DeviceEventPeerProjectionSnapshotV1 {
  return isRecord(value) && hasOnly(value, ["schemaVersion", "snapshotId", "streamId", "generation", "lastSequence", "generatedAt", "redacted"])
    && value.schemaVersion === DEVICE_EVENT_PEER_PROJECTION_SCHEMA_VERSION_V1 && isText(value.snapshotId, 128)
    && isText(value.streamId, 128) && isInteger(value.generation, 1) && isInteger(value.lastSequence)
    && isTimestamp(value.generatedAt) && value.redacted === true;
}

export function isDeviceEventPeerProjectionPageV1(value: unknown): value is DeviceEventPeerProjectionPageV1 {
  return isRecord(value) && hasOnly(value, ["schemaVersion", "projectionId", "targetPeerId", "sourceOwnerKind", "sourceOwnerId", "streamId", "generation", "afterSequence", "nextSequence", "hasMore", "events", "snapshot"])
    && value.schemaVersion === DEVICE_EVENT_PEER_PROJECTION_SCHEMA_VERSION_V1 && isText(value.projectionId)
    && isText(value.targetPeerId) && isChoice(value.sourceOwnerKind, ownerKinds) && isText(value.sourceOwnerId)
    && isText(value.streamId) && isInteger(value.generation, 1) && isInteger(value.afterSequence)
    && isInteger(value.nextSequence) && value.nextSequence >= value.afterSequence && typeof value.hasMore === "boolean"
    && Array.isArray(value.events) && value.events.length <= 512 && value.events.every(isDeviceEventPeerProjectionEventV1)
    && (value.snapshot === undefined || isDeviceEventPeerProjectionSnapshotV1(value.snapshot));
}

export function isDeviceEventPeerProjectionCursorV1(value: unknown): value is DeviceEventPeerProjectionCursorV1 {
  return isRecord(value) && hasOnly(value, ["schemaVersion", "projectionId", "targetPeerId", "sourceOwnerKind", "sourceOwnerId", "streamId", "generation", "lastSentSequence", "revision", "lastRequestNonce", "lastPage"])
    && value.schemaVersion === DEVICE_EVENT_PEER_PROJECTION_SCHEMA_VERSION_V1 && isText(value.projectionId)
    && isText(value.targetPeerId) && isChoice(value.sourceOwnerKind, ownerKinds) && isText(value.sourceOwnerId)
    && isText(value.streamId) && isInteger(value.generation, 1)
    && isInteger(value.lastSentSequence) && isInteger(value.revision, 1) && isText(value.lastRequestNonce, 256)
    && isDeviceEventPeerProjectionPageV1(value.lastPage);
}
