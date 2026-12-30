import type { JsonValue } from "./device.js";
import { sha256 } from "./sha256.js";

export const EDGE_RUNTIME_CAPTURE_SCHEMA_VERSION_V1 = "1.0" as const;
export const EDGE_RUNTIME_CAPTURE_MAX_FRAMES_V1 = 10_000 as const;
export const EDGE_RUNTIME_CAPTURE_MAX_BYTES_V1 = 2_097_152 as const;

/**
 * A capture request is deliberately protocol-neutral. The selected Edge
 * binding owns the actual transport and may expose a vendor/profile name here,
 * but the request never carries a channel endpoint or credential.
 */
export interface EdgeRuntimeCaptureRequestV1 {
  readonly schemaVersion: typeof EDGE_RUNTIME_CAPTURE_SCHEMA_VERSION_V1;
  readonly captureId: string;
  readonly protocol: string;
  readonly maxFrames?: number;
  readonly maxBytes?: number;
}

export interface EdgeRuntimeCaptureFrameV1 {
  readonly sequence: number;
  readonly direction: "tx" | "rx";
  readonly capturedAt: string;
  readonly bytesBase64: string;
  /** Lowercase hexadecimal SHA-256 of the decoded frame bytes. */
  readonly digest: string;
}

export interface EdgeRuntimeCapturePayloadV1 {
  readonly captureId: string;
  readonly protocol: string;
  readonly createdAt: string;
  readonly frames: readonly EdgeRuntimeCaptureFrameV1[];
  readonly loss?: EdgeRuntimeCaptureLossV1;
}

export interface EdgeRuntimeCaptureLossV1 {
  readonly reason: "adapter_overrun" | "connection_interrupted" | "capture_limit";
  readonly droppedFrames?: number;
}

/** Durable capture receipt returned by the Edge bridge and stored by the host. */
export interface EdgeRuntimeCaptureV1 {
  readonly schemaVersion: typeof EDGE_RUNTIME_CAPTURE_SCHEMA_VERSION_V1;
  readonly captureId: string;
  readonly operationId: string;
  readonly runtimeId: string;
  readonly runtimeEpoch: number;
  readonly leaseId: string;
  readonly bindingId: string;
  readonly deviceId: string;
  readonly connectionRevision: string;
  readonly protocol: string;
  readonly source: "edge";
  readonly createdAt: string;
  readonly frames: readonly EdgeRuntimeCaptureFrameV1[];
  readonly loss?: EdgeRuntimeCaptureLossV1;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isString = (value: unknown, max = 512): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;
const isTimestamp = (value: unknown): value is string =>
  isString(value, 80) && Number.isFinite(Date.parse(value));
const isInteger = (value: unknown, minimum: number, maximum: number): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every(key => allowed.has(key));
};

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function matchesFrameDigest(value: unknown, digest: string, maxBytes: number): boolean {
  if (typeof value !== "string" || value.length === 0 || value.length % 4 !== 0
    || value.length > Math.ceil(maxBytes / 3) * 4
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value)) return false;
  const byteLength = base64ByteLength(value);
  if (byteLength > maxBytes) return false;
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (let index = 0; index < value.length; index += 4) {
    const a = BASE64_ALPHABET.indexOf(value[index]!);
    const b = BASE64_ALPHABET.indexOf(value[index + 1]!);
    const hasSecondPadding = value[index + 2] === "=";
    const hasThirdPadding = value[index + 3] === "=";
    const c = hasSecondPadding ? 0 : BASE64_ALPHABET.indexOf(value[index + 2]!);
    const d = hasThirdPadding ? 0 : BASE64_ALPHABET.indexOf(value[index + 3]!);
    if (a < 0 || b < 0 || c < 0 || d < 0) return false;
    bytes[offset++] = (a << 2) | (b >> 4);
    if (!hasSecondPadding) bytes[offset++] = ((b & 15) << 4) | (c >> 2);
    if (!hasThirdPadding) bytes[offset++] = ((c & 3) << 6) | d;
    // RFC 4648 requires zero pad bits even when the decoded bytes would match.
    if ((hasSecondPadding && (b & 15) !== 0) || (hasThirdPadding && (c & 3) !== 0)) return false;
  }
  return Array.from(sha256(bytes), byte => byte.toString(16).padStart(2, "0")).join("") === digest;
}

export function isEdgeRuntimeCaptureRequestV1(value: unknown): value is EdgeRuntimeCaptureRequestV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, ["schemaVersion", "captureId", "protocol", "maxFrames", "maxBytes"])) return false;
  return value.schemaVersion === EDGE_RUNTIME_CAPTURE_SCHEMA_VERSION_V1
    && isString(value.captureId, 128)
    && isString(value.protocol, 128)
    && (value.maxFrames === undefined || isInteger(value.maxFrames, 1, EDGE_RUNTIME_CAPTURE_MAX_FRAMES_V1))
    && (value.maxBytes === undefined || isInteger(value.maxBytes, 1, EDGE_RUNTIME_CAPTURE_MAX_BYTES_V1));
}

export function isEdgeRuntimeCaptureFrameV1(value: unknown): value is EdgeRuntimeCaptureFrameV1 {
  return isValidFrame(value, EDGE_RUNTIME_CAPTURE_MAX_BYTES_V1);
}

function isValidFrame(value: unknown, remainingBytes: number): value is EdgeRuntimeCaptureFrameV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["sequence", "direction", "capturedAt", "bytesBase64", "digest"])
    && isInteger(value.sequence, 0, EDGE_RUNTIME_CAPTURE_MAX_FRAMES_V1 - 1)
    && (value.direction === "tx" || value.direction === "rx")
    && isTimestamp(value.capturedAt)
    && typeof value.digest === "string" && value.digest.length === 64
    && matchesFrameDigest(value.bytesBase64, value.digest, remainingBytes);
}

function isValidFrames(frames: unknown, limits?: EdgeRuntimeCaptureRequestV1): frames is EdgeRuntimeCaptureFrameV1[] {
  if (!Array.isArray(frames) || frames.length > (limits?.maxFrames ?? EDGE_RUNTIME_CAPTURE_MAX_FRAMES_V1)) return false;
  let remainingBytes = limits?.maxBytes ?? EDGE_RUNTIME_CAPTURE_MAX_BYTES_V1;
  for (const [index, frame] of frames.entries()) {
    if (!isValidFrame(frame, remainingBytes) || frame.sequence !== index) return false;
    remainingBytes -= base64ByteLength(frame.bytesBase64);
  }
  return true;
}

export function isEdgeRuntimeCaptureV1(value: unknown): value is EdgeRuntimeCaptureV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    "schemaVersion", "captureId", "operationId", "runtimeId", "runtimeEpoch", "leaseId", "bindingId",
    "deviceId", "connectionRevision", "protocol", "source", "createdAt", "frames", "loss",
  ])) return false;
  return value.schemaVersion === EDGE_RUNTIME_CAPTURE_SCHEMA_VERSION_V1 && value.source === "edge"
    && isCaptureBinding(value) && isString(value.captureId, 128) && isString(value.protocol, 128)
    && isTimestamp(value.createdAt) && isValidLoss(value.loss) && isValidFrames(value.frames);
}

function isCaptureBinding(value: Record<string, unknown>): boolean {
  return isString(value.operationId, 128) && isString(value.runtimeId)
    && isInteger(value.runtimeEpoch, 1, Number.MAX_SAFE_INTEGER) && isString(value.leaseId, 256)
    && isString(value.bindingId) && isString(value.deviceId) && isString(value.connectionRevision, 128);
}

export function isEdgeRuntimeCapturePayloadV1(value: unknown): value is EdgeRuntimeCapturePayloadV1 {
  return isCapturePayload(value);
}

function isCapturePayload(value: unknown, request?: EdgeRuntimeCaptureRequestV1): value is EdgeRuntimeCapturePayloadV1 {
  if (!isRecord(value) || !hasOnlyKeys(value, ["captureId", "protocol", "createdAt", "frames", "loss"])) return false;
  return isString(value.captureId, 128) && isString(value.protocol, 128) && isTimestamp(value.createdAt)
    && (!request || (value.captureId === request.captureId && value.protocol === request.protocol))
    && isValidLoss(value.loss) && isValidFrames(value.frames, request);
}

export function createEdgeRuntimeCaptureV1(
  request: {
    readonly operationId: string;
    readonly runtimeId: string;
    readonly runtimeEpoch: number;
    readonly leaseId: string;
    readonly bindingId: string;
    readonly deviceId: string;
    readonly connectionRevision: string;
    readonly payload?: JsonValue;
  },
  payload: unknown,
): EdgeRuntimeCaptureV1 | undefined {
  if (!isCaptureBinding(request) || !isEdgeRuntimeCaptureRequestV1(request.payload)
    || !isCapturePayload(payload, request.payload)) return undefined;
  return {
    schemaVersion: EDGE_RUNTIME_CAPTURE_SCHEMA_VERSION_V1,
    captureId: payload.captureId,
    operationId: request.operationId,
    runtimeId: request.runtimeId,
    runtimeEpoch: request.runtimeEpoch,
    leaseId: request.leaseId,
    bindingId: request.bindingId,
    deviceId: request.deviceId,
    connectionRevision: request.connectionRevision,
    protocol: payload.protocol,
    source: "edge",
    createdAt: payload.createdAt,
    frames: payload.frames,
    ...(payload.loss === undefined ? {} : { loss: payload.loss }),
  };
}

export function isEdgeRuntimeCaptureBoundToRequestV1(
  capture: unknown,
  request: { readonly operationId: string; readonly runtimeId: string; readonly runtimeEpoch: number; readonly leaseId: string; readonly bindingId: string; readonly deviceId: string; readonly connectionRevision: string; readonly payload?: JsonValue },
): capture is EdgeRuntimeCaptureV1 {
  if (!isEdgeRuntimeCaptureV1(capture) || !isEdgeRuntimeCaptureRequestV1(request.payload)) return false;
  return capture.operationId === request.operationId
    && capture.runtimeId === request.runtimeId
    && capture.runtimeEpoch === request.runtimeEpoch
    && capture.leaseId === request.leaseId
    && capture.bindingId === request.bindingId
    && capture.deviceId === request.deviceId
    && capture.connectionRevision === request.connectionRevision
    && capture.captureId === request.payload.captureId
    && capture.protocol === request.payload.protocol
    && capture.frames.length <= (request.payload.maxFrames ?? EDGE_RUNTIME_CAPTURE_MAX_FRAMES_V1)
    && (request.payload.maxBytes === undefined || capture.frames.reduce((sum, frame) => sum + base64ByteLength(frame.bytesBase64), 0) <= request.payload.maxBytes);
}

function isValidLoss(value: unknown): value is EdgeRuntimeCaptureLossV1 | undefined {
  if (value === undefined) return true;
  if (!isRecord(value) || !hasOnlyKeys(value, ["reason", "droppedFrames"])) return false;
  return (value.reason === "adapter_overrun" || value.reason === "connection_interrupted" || value.reason === "capture_limit")
    && (value.droppedFrames === undefined || isInteger(value.droppedFrames, 1, EDGE_RUNTIME_CAPTURE_MAX_FRAMES_V1));
}

function base64ByteLength(value: string): number {
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor(value.length * 3 / 4) - padding);
}
