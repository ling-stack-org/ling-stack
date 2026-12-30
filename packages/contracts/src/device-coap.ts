import type { HardwareProtocolDecodedFrameV1, HardwareProtocolFrameV1 } from "./device-protocol.js";

export const COAP_REQUEST_CODEC = { codecId: "coap-resource-request", version: "1.0.0" } as const;

export type CoapMessageTypeV1 = "con" | "non" | "ack" | "rst";

export interface CoapRequestV1 {
  readonly messageId: number;
  readonly token: Uint8Array;
  readonly method: "get" | "post" | "put" | "delete";
  readonly path: string;
  readonly query?: string;
  /** Observe registration value. CoAP Observe uses 0 to register a resource. */
  readonly observe?: number;
  readonly payload?: Uint8Array;
  readonly confirmable?: boolean;
}

export interface CoapResponseMatchV1 {
  readonly status: "response" | "error_response" | "mismatched_response" | "incomplete_capture" | "invalid_frame";
  readonly messageId?: number;
  readonly code?: number;
  readonly payloadBase64?: string;
}

const methodCodes = { get: 1, post: 2, put: 3, delete: 4 } as const;

export function encodeCoapRequest(input: CoapRequestV1): Uint8Array {
  if (!Number.isInteger(input.messageId) || input.messageId < 0 || input.messageId > 65_535
    || input.token.length > 8 || input.token.length < 0 || !input.path.startsWith("/") || /[\u0000-\u001f\u007f]/u.test(input.path)
    || (input.query !== undefined && /[\u0000-\u001f\u007f]/u.test(input.query))) {
    throw new RangeError("CoAP request identity or URI is invalid");
  }
  const pathParts = input.path === "/" ? [] : input.path.slice(1).split("/");
  const options: Array<{ readonly number: number; readonly value: Uint8Array }> = [];
  if (input.observe !== undefined) {
    if (!Number.isSafeInteger(input.observe) || input.observe < 0 || input.observe > 0xffffff) {
      throw new RangeError("CoAP Observe value is invalid");
    }
    options.push({ number: 6, value: encodeUnsigned(input.observe) });
  }
  for (const segment of pathParts) {
    const bytes = new TextEncoder().encode(segment);
    options.push({ number: 11, value: bytes });
  }
  if (input.query !== undefined && input.query.length > 0) {
    for (const segment of input.query.split("&")) {
      const bytes = new TextEncoder().encode(segment);
      options.push({ number: 15, value: bytes });
    }
  }
  let previous = 0;
  const optionBytes = concat(options.map(option => {
    const encoded = encodeOption(option.number - previous, option.value);
    previous = option.number;
    return encoded;
  }));
  const payload = input.payload ?? new Uint8Array();
  const marker = payload.length > 0 ? Uint8Array.of(0xff) : new Uint8Array();
  const type = input.confirmable === false ? 1 : 0;
  const header = Uint8Array.of((1 << 6) | (type << 4) | input.token.length, methodCodes[input.method], input.messageId >> 8, input.messageId & 0xff);
  return concat([header, input.token, optionBytes, marker, payload]);
}

export function decodeCoapFrame(
  bytes: Uint8Array, direction: HardwareProtocolFrameV1["direction"],
): Omit<HardwareProtocolDecodedFrameV1, "sequence"> {
  if (bytes.length < 4) return invalid("invalid_length", { frameLength: bytes.length });
  const version = bytes[0]! >> 6;
  const type = typeName((bytes[0]! >> 4) & 0x03);
  const tokenLength = bytes[0]! & 0x0f;
  const code = bytes[1]!;
  const messageId = (bytes[2]! << 8) | bytes[3]!;
  if (version !== 1 || tokenLength > 8 || bytes.length < 4 + tokenLength) return invalid("invalid_header", { version, messageId, code });
  if (code === 0) {
    if (type === "non" || tokenLength !== 0 || bytes.length !== 4) return invalid("invalid_header", { version, messageId, code });
    return { messageType: "coap_control", fields: { version, type, code, messageId, tokenHex: "" }, checksumValid: true };
  }
  const messageType = direction === "tx"
    ? (type !== "ack" && code >= 1 && code <= 4 ? "coap_request" : undefined)
    : responseMessageType(code);
  if (type === "rst" || !messageType) return invalid("invalid_header", { version, messageId, code });
  const token = bytes.subarray(4, 4 + tokenLength);
  const options = decodeOptions(bytes, 4 + tokenLength);
  if (!options) return invalid("invalid_options", { version, messageId, code });
  const fields: Record<string, string | number | boolean> = {
    version, type, code, messageId, tokenHex: bytesToHex(token),
    ...(options.path ? { path: options.path } : {}), ...(options.query ? { query: options.query } : {}),
    ...(options.contentFormat === undefined ? {} : { contentFormat: options.contentFormat }),
    ...(options.observe === undefined ? {} : { observe: options.observe }),
    ...(options.payloadBase64 ? { payloadBase64: options.payloadBase64 } : {}),
  };
  return { messageType, fields, checksumValid: true };
}

export function matchCoapResponse(
  request: Omit<HardwareProtocolDecodedFrameV1, "sequence"> | undefined,
  reply: Omit<HardwareProtocolDecodedFrameV1, "sequence"> | undefined,
  incomplete: boolean,
): CoapResponseMatchV1 {
  if (incomplete || !request || !reply) return { status: "incomplete_capture" };
  if (!request.checksumValid || !reply.checksumValid) return { status: "invalid_frame" };
  if (request.messageType !== "coap_request" || reply.fields.messageId !== request.fields.messageId
    || (reply.fields.type === "ack" && request.fields.type !== "con")
    || reply.fields.tokenHex !== request.fields.tokenHex) return { status: "mismatched_response" };
  const code = typeof reply.fields.code === "number" ? reply.fields.code : undefined;
  if (code === undefined || responseMessageType(code) !== reply.messageType) return { status: "invalid_frame" };
  const payloadBase64 = typeof reply.fields.payloadBase64 === "string" ? reply.fields.payloadBase64 : undefined;
  return { status: reply.messageType === "coap_response" ? "response" : "error_response", messageId: reply.fields.messageId as number, code, payloadBase64 };
}

function decodeOptions(bytes: Uint8Array, offset: number): {
  path?: string; query?: string; contentFormat?: number; observe?: number; payloadBase64?: string;
} | undefined {
  let cursor = offset;
  let optionNumber = 0;
  const path: string[] = [];
  const query: string[] = [];
  let contentFormat: number | undefined;
  let observe: number | undefined;
  while (cursor < bytes.length && bytes[cursor] !== 0xff) {
    const header = bytes[cursor++]!;
    const delta = readExtended(header >> 4, bytes, cursor);
    if (!delta) return undefined;
    cursor = delta.nextOffset;
    const length = readExtended(header & 0x0f, bytes, cursor);
    if (!length || length.nextOffset + length.value > bytes.length) return undefined;
    cursor = length.nextOffset;
    const value = bytes.subarray(cursor, cursor + length.value);
    cursor += length.value;
    optionNumber += delta.value;
    if (optionNumber === 6) {
      if (observe !== undefined || value.length > 3) return undefined;
      observe = unsignedBytes(value);
    }
    else if (optionNumber === 11) {
      const decoded = decodeUtf8(value);
      if (decoded === undefined) return undefined;
      path.push(decoded);
    }
    else if (optionNumber === 12) {
      if (contentFormat !== undefined || value.length > 2) return undefined;
      contentFormat = unsignedBytes(value);
    }
    else if (optionNumber === 15) {
      const decoded = decodeUtf8(value);
      if (decoded === undefined) return undefined;
      query.push(decoded);
    }
  }
  let payloadBase64: string | undefined;
  if (cursor < bytes.length) {
    if (bytes[cursor] !== 0xff || cursor + 1 >= bytes.length) return undefined;
    payloadBase64 = bytesToBase64(bytes.subarray(cursor + 1));
  }
  return { ...(path.length ? { path: "/" + path.join("/") } : {}), ...(query.length ? { query: query.join("&") } : {}),
    ...(contentFormat === undefined ? {} : { contentFormat }), ...(observe === undefined ? {} : { observe }), ...(payloadBase64 ? { payloadBase64 } : {}) };
}

function encodeOption(delta: number, value: Uint8Array): Uint8Array {
  const d = encodeExtended(delta);
  const l = encodeExtended(value.length);
  return Uint8Array.of((d.nibble << 4) | l.nibble, ...d.extra, ...l.extra, ...value);
}

function encodeUnsigned(value: number): Uint8Array {
  if (value === 0) return new Uint8Array();
  const bytes: number[] = [];
  let remaining = value;
  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining = Math.floor(remaining / 256);
  }
  return Uint8Array.from(bytes);
}

function encodeExtended(value: number): { nibble: number; extra: Uint8Array } {
  if (value < 13) return { nibble: value, extra: new Uint8Array() };
  if (value < 269) return { nibble: 13, extra: Uint8Array.of(value - 13) };
  if (value <= 65_535) return { nibble: 14, extra: Uint8Array.of((value - 269) >> 8, (value - 269) & 0xff) };
  throw new RangeError("CoAP option is too large");
}

function readExtended(nibble: number, bytes: Uint8Array, offset: number): { value: number; nextOffset: number } | undefined {
  if (nibble < 13) return { value: nibble, nextOffset: offset };
  if (nibble === 13) return offset < bytes.length ? { value: bytes[offset]! + 13, nextOffset: offset + 1 } : undefined;
  if (nibble === 14) return offset + 2 <= bytes.length ? { value: ((bytes[offset]! << 8) | bytes[offset + 1]!) + 269, nextOffset: offset + 2 } : undefined;
  return undefined;
}

function responseMessageType(code: number): string | undefined {
  if (code >= 0x40 && code < 0x60) return "coap_response";
  if (code >= 0x80 && code < 0xc0) return "coap_error_response";
  return undefined;
}

function typeName(value: number): CoapMessageTypeV1 {
  return (["con", "non", "ack", "rst"] as const)[value] ?? "rst";
}

function unsignedBytes(bytes: Uint8Array): number {
  return bytes.reduce((result, value) => result * 256 + value, 0);
}

function decodeUtf8(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

function bytesToHex(bytes: Uint8Array): string { return [...bytes].map(value => value.toString(16).padStart(2, "0")).join(""); }
function bytesToBase64(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let result = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index]!;
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    result += alphabet[first >> 2];
    result += alphabet[((first & 0x03) << 4) | ((second ?? 0) >> 4)];
    result += second === undefined ? "=" : alphabet[((second & 0x0f) << 2) | ((third ?? 0) >> 6)];
    result += third === undefined ? "=" : alphabet[third & 0x3f];
  }
  return result;
}
function concat(parts: readonly Uint8Array[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) { result.set(part, offset); offset += part.length; }
  return result;
}
function invalid(messageType: string, fields: Readonly<Record<string, number>>): Omit<HardwareProtocolDecodedFrameV1, "sequence"> {
  return { messageType, fields, checksumValid: false };
}
