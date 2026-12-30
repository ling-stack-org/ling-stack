import type { JsonValue } from "./device.js";
import type { DeviceEventEnvelopeV1, DeviceEventKindV1, DeviceEventOwnerKindV1 } from "./device-events.js";

export const DEVICE_EVENT_TRANSPORT_SCHEMA_VERSION_V1 = "1.0" as const;

export interface DeviceEventTransportBindingBaseV1 {
  readonly schemaVersion: typeof DEVICE_EVENT_TRANSPORT_SCHEMA_VERSION_V1;
  readonly bindingId: string;
  readonly streamId: string;
  readonly targetDeviceId: string;
  readonly ownerKind: DeviceEventOwnerKindV1;
  readonly ownerId: string;
  readonly generation: number;
  readonly subjectKind: DeviceEventEnvelopeV1["subjectKind"];
  readonly subjectId: string;
  readonly kind: DeviceEventKindV1;
  readonly freshnessTtlMs: number;
  readonly provenance: readonly string[];
  readonly redactionClass: DeviceEventEnvelopeV1["redactionClass"];
}

export interface MqttDeviceEventBindingV1 extends DeviceEventTransportBindingBaseV1 {
  readonly transport: "mqtt";
  readonly topic: string;
}

export interface CoapDeviceEventBindingV1 extends DeviceEventTransportBindingBaseV1 {
  readonly transport: "coap";
  readonly resourcePath: string;
}

export type DeviceEventTransportBindingV1 = MqttDeviceEventBindingV1 | CoapDeviceEventBindingV1;

export interface MqttDeviceEventMessageV1 {
  readonly transport: "mqtt";
  readonly topic: string;
  readonly payload: JsonValue;
  readonly observedAt: string;
  readonly receivedAt: string;
  readonly retained: boolean;
}

export interface CoapDeviceEventMessageV1 {
  readonly transport: "coap";
  readonly resourcePath: string;
  readonly payload: JsonValue;
  readonly observedAt: string;
  readonly receivedAt: string;
  readonly observeSequence: number;
}

export type DeviceEventTransportMessageV1 = MqttDeviceEventMessageV1 | CoapDeviceEventMessageV1;

export type DeviceEventTransportMapResultV1 =
  | { readonly status: "mapped"; readonly event: DeviceEventEnvelopeV1 }
  | { readonly status: "stale"; readonly reason: "older_observation" | "observe_sequence" | "expired" }
  | { readonly status: "ignored"; readonly reason: "topic_mismatch" | "resource_mismatch" }
  | { readonly status: "invalid"; readonly reason: "binding" | "message" | "event" };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isString = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value;

const isTimestamp = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));

const isJsonValue = (value: unknown): value is JsonValue => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  return isRecord(value) && Object.values(value).every(isJsonValue);
};

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every(key => allowed.has(key));
};

export function isDeviceEventTransportBindingV1(value: unknown): value is DeviceEventTransportBindingV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "bindingId", "streamId", "targetDeviceId", "ownerKind", "ownerId", "generation",
    "subjectKind", "subjectId", "kind", "freshnessTtlMs", "provenance", "redactionClass", "transport",
    "topic", "resourcePath",
  ])) return false;
  const common = value.schemaVersion === DEVICE_EVENT_TRANSPORT_SCHEMA_VERSION_V1
    && isString(value.bindingId, 128)
    && isString(value.streamId, 128)
    && isString(value.targetDeviceId, 128)
    && ["daemon", "mobile", "edge"].includes(value.ownerKind as string)
    && isString(value.ownerId, 128)
    && Number.isSafeInteger(value.generation) && (value.generation as number) >= 1
    && ["device", "task", "attempt", "resource", "runtime"].includes(value.subjectKind as string)
    && isString(value.subjectId, 128)
    && ["task_transition", "approval", "device_state", "health", "capability", "action_receipt", "verification", "evidence", "resource", "telemetry", "revocation"].includes(value.kind as string)
    && Number.isSafeInteger(value.freshnessTtlMs) && (value.freshnessTtlMs as number) > 0 && (value.freshnessTtlMs as number) <= 31_536_000_000
    && Array.isArray(value.provenance) && value.provenance.length <= 64 && value.provenance.every(item => isString(item, 256))
    && ["public", "sensitive", "secret_adjacent"].includes(value.redactionClass as string);
  if (!common) return false;
  if (value.transport === "mqtt") return isString(value.topic, 1024) && value.resourcePath === undefined;
  return value.transport === "coap" && isCoapResourcePath(value.resourcePath) && value.topic === undefined;
}

export function isDeviceEventTransportMessageV1(value: unknown): value is DeviceEventTransportMessageV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "transport", "topic", "resourcePath", "payload", "observedAt", "receivedAt", "retained", "observeSequence",
  ])) return false;
  const common = isJsonValue(value.payload) && isTimestamp(value.observedAt) && isTimestamp(value.receivedAt)
    && Date.parse(value.observedAt) <= Date.parse(value.receivedAt);
  if (!common) return false;
  if (value.transport === "mqtt") return isString(value.topic, 1024) && typeof value.retained === "boolean" && value.resourcePath === undefined && value.observeSequence === undefined;
  return value.transport === "coap" && isCoapResourcePath(value.resourcePath) && Number.isSafeInteger(value.observeSequence)
    && (value.observeSequence as number) >= 0 && (value.observeSequence as number) <= 0xffffff
    && value.topic === undefined && value.retained === undefined;
}

function isCoapResourcePath(value: unknown): value is string {
  return isString(value, 1024) && value.startsWith("/") && !/[\u0000-\u001f\u007f]/u.test(value);
}
