import type { JsonValue } from "./device.js";

export const DEVICE_MQTT_COMMAND_SCHEMA_VERSION_V1 = "1.0" as const;

/** Declarative mapping between one MQTT command and its reported device state. */
export interface MqttDeviceCommandBindingV1 {
  readonly schemaVersion: typeof DEVICE_MQTT_COMMAND_SCHEMA_VERSION_V1;
  readonly bindingId: string;
  readonly targetDeviceId: string;
  readonly capabilityId: string;
  readonly commandTopic: string;
  readonly stateTopic: string;
  readonly commandValuePath: string;
  readonly stateValuePath: string;
  readonly connectionRevision: string;
  readonly freshnessTtlMs: number;
}

export interface MqttDeviceCommandRequestV1 {
  readonly schemaVersion: typeof DEVICE_MQTT_COMMAND_SCHEMA_VERSION_V1;
  readonly commandId: string;
  readonly dispatchId: string;
  readonly bindingId: string;
  readonly targetDeviceId: string;
  readonly ownerKind: "daemon" | "mobile" | "edge";
  readonly ownerId: string;
  readonly connectionRevision: string;
  readonly payload: JsonValue;
  readonly requestedAt: string;
  readonly deadlineAt: string;
}

export interface MqttDeviceCommandPublishReceiptV1 {
  readonly status: "published";
  readonly publishedAt: string;
}

export interface MqttDeviceCommandObservationV1 {
  readonly eventId: string;
  readonly targetDeviceId: string;
  readonly topic: string;
  readonly observedAt: string;
  readonly receivedAt: string;
  readonly payload: JsonValue;
}

export interface MqttDeviceCommandVerificationV1 {
  readonly status: "verified" | "timeout" | "mismatch" | "stale" | "unknown";
  readonly observedAt?: string;
  readonly eventId?: string;
  readonly reason?: "observation_timeout" | "state_mismatch" | "observation_stale" | "transport_ambiguous";
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown, max = 256): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value
    && !/[\u0000-\u001f\u007f]/u.test(value);
const isTimestamp = (value: unknown): value is string => isText(value, 80) && Number.isFinite(Date.parse(value));
const isJsonValue = (value: unknown): value is JsonValue => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  return isRecord(value) && Object.values(value).every(isJsonValue);
};
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(value).every(key => keys.includes(key));
const isTopic = (value: unknown): value is string =>
  isText(value, 1024) && !/[#+]/u.test(value);
const isPath = (value: unknown): value is string =>
  isText(value, 256) && /^[A-Za-z_][A-Za-z0-9_.-]*(?:\.[A-Za-z_][A-Za-z0-9_.-]*)*$/u.test(value);

export function isMqttDeviceCommandBindingV1(value: unknown): value is MqttDeviceCommandBindingV1 {
  if (!isRecord(value) || !hasOnly(value, [
    "schemaVersion", "bindingId", "targetDeviceId", "capabilityId", "commandTopic", "stateTopic",
    "commandValuePath", "stateValuePath", "connectionRevision", "freshnessTtlMs",
  ])) return false;
  return value.schemaVersion === DEVICE_MQTT_COMMAND_SCHEMA_VERSION_V1
    && isText(value.bindingId) && isText(value.targetDeviceId) && isText(value.capabilityId)
    && isTopic(value.commandTopic) && isTopic(value.stateTopic)
    && isPath(value.commandValuePath) && isPath(value.stateValuePath)
    && isText(value.connectionRevision)
    && typeof value.freshnessTtlMs === "number" && Number.isSafeInteger(value.freshnessTtlMs)
    && value.freshnessTtlMs > 0 && value.freshnessTtlMs <= 86_400_000;
}

export function isMqttDeviceCommandRequestV1(value: unknown): value is MqttDeviceCommandRequestV1 {
  if (!isRecord(value) || !hasOnly(value, [
    "schemaVersion", "commandId", "dispatchId", "bindingId", "targetDeviceId", "ownerKind", "ownerId",
    "connectionRevision", "payload", "requestedAt", "deadlineAt",
  ])) return false;
  return value.schemaVersion === DEVICE_MQTT_COMMAND_SCHEMA_VERSION_V1
    && isText(value.commandId) && isText(value.dispatchId) && isText(value.bindingId)
    && isText(value.targetDeviceId) && ["daemon", "mobile", "edge"].includes(value.ownerKind as string)
    && isText(value.ownerId) && isText(value.connectionRevision) && isJsonValue(value.payload)
    && isTimestamp(value.requestedAt) && isTimestamp(value.deadlineAt)
    && Date.parse(value.requestedAt) <= Date.parse(value.deadlineAt);
}

export function isMqttDeviceCommandPublishReceiptV1(value: unknown): value is MqttDeviceCommandPublishReceiptV1 {
  return isRecord(value) && hasOnly(value, ["status", "publishedAt"])
    && value.status === "published" && isTimestamp(value.publishedAt);
}

export function isMqttDeviceCommandObservationV1(value: unknown): value is MqttDeviceCommandObservationV1 {
  return isRecord(value) && hasOnly(value, ["eventId", "targetDeviceId", "topic", "observedAt", "receivedAt", "payload"])
    && isText(value.eventId) && isText(value.targetDeviceId) && isTopic(value.topic)
    && isTimestamp(value.observedAt) && isTimestamp(value.receivedAt)
    && Date.parse(value.observedAt) <= Date.parse(value.receivedAt) && isJsonValue(value.payload);
}

export function isMqttDeviceCommandVerificationV1(value: unknown): value is MqttDeviceCommandVerificationV1 {
  if (!isRecord(value) || !hasOnly(value, ["status", "observedAt", "eventId", "reason"])) return false;
  if (!["verified", "timeout", "mismatch", "stale", "unknown"].includes(value.status as string)) return false;
  if (value.observedAt !== undefined && !isTimestamp(value.observedAt)) return false;
  if (value.eventId !== undefined && !isText(value.eventId)) return false;
  if (value.reason !== undefined && !["observation_timeout", "state_mismatch", "observation_stale", "transport_ambiguous"].includes(value.reason as string)) return false;
  if (value.status === "verified") return value.eventId !== undefined && value.observedAt !== undefined && value.reason === undefined;
  if (value.status === "timeout") return value.reason === "observation_timeout" && value.eventId === undefined && value.observedAt === undefined;
  if (value.status === "mismatch") return value.reason === "state_mismatch" && value.eventId !== undefined && value.observedAt !== undefined;
  if (value.status === "stale") return value.reason === "observation_stale" && value.eventId !== undefined && value.observedAt !== undefined;
  return value.status === "unknown" && value.reason === "transport_ambiguous" && value.eventId === undefined && value.observedAt === undefined;
}
