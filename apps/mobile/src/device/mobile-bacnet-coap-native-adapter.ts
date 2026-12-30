import {
  decodeBacnetIpFrame,
  decodeCoapFrame,
  encodeBacnetIpReadProperty,
  encodeCoapRequest,
  matchBacnetIpReadProperty,
  matchCoapResponse,
  type DeviceActionRequestV1,
  type DeviceActionResultV1,
  type DeviceVerificationResultV1,
} from "@ling-stack/contracts";
import { assertMobileUdpRead } from "./mobile-bacnet-coap-bridge.ts";
import type {
  MobileBacnetCoapAdapter,
  MobileBacnetCoapConnectionV1,
} from "./mobile-bacnet-coap-bridge";

export interface MobileUdpSocketApi {
  open(host: string, port: number, timeoutMs: number): Promise<string>;
  /** Opens a UDP socket bound to the phone's USB Ethernet interface. */
  openWired?(host: string, port: number, timeoutMs: number): Promise<string>;
  request(handle: string, payloadBase64: string, timeoutMs: number): Promise<string>;
  close(handle: string): Promise<void>;
}

export class MobileBacnetCoapNativeAdapterError extends Error {
  readonly code: "connection_failed" | "device_offline" | "timeout" | "protocol_error";

  constructor(code: MobileBacnetCoapNativeAdapterError["code"], message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.name = "MobileBacnetCoapNativeAdapterError";
  }
}

type UdpReadResult = { responseBytes: Uint8Array } & ({ value: string } | { rejection: string });

/** Native UDP socket adapter using the shared BACnet/IP and CoAP codecs. */
export class NativeMobileBacnetCoapAdapter implements MobileBacnetCoapAdapter {
  readonly #api: MobileUdpSocketApi;
  readonly #timeoutMs: number;
  readonly #now: () => string;
  #handle?: string;

  constructor(options: { readonly api: MobileUdpSocketApi; readonly timeoutMs?: number; readonly now?: () => string }) {
    this.#api = options.api;
    this.#timeoutMs = options.timeoutMs ?? 10_000;
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  async connect(input: MobileBacnetCoapConnectionV1): Promise<{ readonly connectionRevision: string; readonly profileRevision: string }> {
    if (this.#handle) await this.disconnect(input);
    try {
      this.#handle = await openSocket(this.#api, input.transport, input.host, input.port, this.#timeoutMs);
      return { connectionRevision: input.connectionRevision, profileRevision: input.profile.profileRevision };
    } catch (error) {
      this.#handle = undefined;
      throw new MobileBacnetCoapNativeAdapterError("connection_failed", errorMessage(error), { cause: error });
    }
  }

  async execute(input: { readonly connection: MobileBacnetCoapConnectionV1; readonly action: DeviceActionRequestV1 }): Promise<DeviceActionResultV1> {
    const startedAt = this.#now();
    const exchange = await this.exchange(input.connection, input.action, false);
    const result = {
      actionId: input.action.actionId, startedAt, finishedAt: this.#now(),
      observationIds: [observationId(input.action.actionId, exchange.responseBytes)],
    };
    return "rejection" in exchange
      ? { ...result, status: "rejected", redactedDetails: exchange.rejection }
      : { ...result, status: "completed" };
  }

  async verify(input: { readonly connection: MobileBacnetCoapConnectionV1; readonly action: DeviceActionRequestV1; readonly receipt: DeviceActionResultV1 }): Promise<DeviceVerificationResultV1> {
    const actionId = input.action.actionId;
    if (input.receipt.status !== "completed" || input.receipt.actionId !== actionId) {
      return { actionId, status: "not_evaluable", rule: null, observationIds: [], checkedAt: this.#now(), reason: "UDP verification requires a matching completed receipt" };
    }
    try {
      const exchange = await this.exchange(input.connection, input.action, true);
      const observationIds = [observationId(actionId, exchange.responseBytes)];
      if ("rejection" in exchange) {
        return { actionId, status: "failed", rule: null, observationIds, checkedAt: this.#now(), reason: exchange.rejection };
      }
      return {
        actionId, status: "verified", observationIds, checkedAt: this.#now(),
        rule: { protocol: input.connection.protocol, profileRevision: input.connection.profile.profileRevision, value: exchange.value },
      };
    } catch (error) {
      if (!(error instanceof MobileBacnetCoapNativeAdapterError)) throw error;
      return { actionId, status: "not_evaluable", rule: null, observationIds: [], checkedAt: this.#now(), reason: error.code };
    }
  }

  async disconnect(_input: MobileBacnetCoapConnectionV1): Promise<void> {
    const handle = this.#handle;
    this.#handle = undefined;
    if (!handle) return;
    try { await this.#api.close(handle); }
    catch (error) { throw new MobileBacnetCoapNativeAdapterError("connection_failed", errorMessage(error), { cause: error }); }
  }

  private async exchange(connection: MobileBacnetCoapConnectionV1, action: DeviceActionRequestV1, readback: boolean): Promise<UdpReadResult> {
    const handle = this.#handle;
    if (!handle) throw new MobileBacnetCoapNativeAdapterError("device_offline", "mobile UDP connection is not open");
    assertMobileUdpRead(connection, action);
    const request = encodeRequest(connection, action, readback);
    let encoded: string;
    try { encoded = await this.#api.request(handle, encodeBase64(request), this.#timeoutMs); }
    catch (error) {
      const detail = errorMessage(error);
      throw new MobileBacnetCoapNativeAdapterError(
        isWiredTransportFailure(detail) ? "connection_failed" : "timeout",
        isWiredTransportFailure(detail) ? detail : "UDP 读取未收到有效响应。", { cause: error },
      );
    }
    const responseBytes = decodeBase64(encoded);
    if (connection.protocol === "bacnet_ip") {
      const match = matchBacnetIpReadProperty(decodeBacnetIpFrame(request, "tx"), decodeBacnetIpFrame(responseBytes, "rx"), false);
      if (match.status === "device_error") return { responseBytes, rejection: `BACnet/IP 错误 ${match.errorClass}/${match.errorCode}` };
      if (match.status !== "read_property" || !match.valueHex) throw new MobileBacnetCoapNativeAdapterError("protocol_error", "BACnet/IP 属性响应不匹配。");
      return { responseBytes, value: bacnetValue(match.valueHex) };
    }
    const reply = decodeCoapFrame(responseBytes, "rx");
    const match = matchCoapResponse(decodeCoapFrame(request, "tx"), reply, false);
    if (match.status === "error_response" && match.code !== undefined) {
      return { responseBytes, rejection: `CoAP 错误 ${match.code >> 5}.${String(match.code & 31).padStart(2, "0")}` };
    }
    if (match.status !== "response" || match.code !== 69 || reply.fields.type !== "ack" || !match.payloadBase64) {
      throw new MobileBacnetCoapNativeAdapterError("protocol_error", "未收到匹配的 CoAP 2.05 内容响应。");
    }
    const bytes = decodeBase64(match.payloadBase64);
    if (bytes.length > 256) throw new MobileBacnetCoapNativeAdapterError("protocol_error", "CoAP 读数超过 256 字节。");
    const text = (reply.fields.contentFormat === undefined || reply.fields.contentFormat === 0)
      && bytes.every(byte => byte >= 32 && byte <= 126);
    return { responseBytes, value: text ? String.fromCharCode(...bytes) : "Base64 · " + match.payloadBase64 };
  }
}

// Use a different transaction identity for the second observation. A duplicate of the first
// reply must never establish that the resource was successfully read back.
function encodeRequest(connection: MobileBacnetCoapConnectionV1, action: DeviceActionRequestV1, readback: boolean): Uint8Array {
  const profile = connection.profile;
  if ("invokeId" in profile) {
    return encodeBacnetIpReadProperty({ ...profile, invokeId: readback ? (profile.invokeId + 1) % 256 : profile.invokeId });
  }
  const input = action.normalizedInput as { messageId?: number; tokenBase64?: string };
  const firstId = input.messageId ?? 1;
  const token = input.tokenBase64 !== undefined ? decodeBase64(input.tokenBase64) : Uint8Array.of(firstId & 0xff);
  if (!token.length || token.length > 8) throw new MobileBacnetCoapNativeAdapterError("protocol_error", "CoAP token length is invalid");
  if (readback) token[0] = token[0]! ^ 1;
  return encodeCoapRequest({ messageId: readback ? (firstId + 1) % 65536 : firstId, token, method: "get", path: profile.path, query: profile.query });
}

/** Single primitive property values only. Composite values need a device-specific profile. */
function bacnetValue(hex: string): string {
  const tag = Number.parseInt(hex.slice(0, 2), 16);
  const size = tag & 7;
  const kind = tag >> 4;
  if (tag === 0x10 || tag === 0x11) return String(tag === 0x11);
  if (!(tag & 8) && size >= 1 && size <= 4 && hex.length === (size + 1) * 2) {
    const value = Number.parseInt(hex.slice(2), 16);
    if (kind === 2 || kind === 9) return String(value);
    if (kind === 3) return String(value >= 2 ** (size * 8 - 1) ? value - 2 ** (size * 8) : value);
    if (tag === 0x44) {
      const data = new DataView(new ArrayBuffer(4));
      data.setUint32(0, value);
      const real = data.getFloat32(0);
      if (Number.isFinite(real)) return String(real);
    }
  }
  throw new MobileBacnetCoapNativeAdapterError("protocol_error", "BACnet/IP 属性值格式不支持或内容不完整。");
}

function observationId(actionId: string, bytes: Uint8Array): string {
  let hash = 2_166_136_261;
  for (const byte of new TextEncoder().encode(`${actionId}:${encodeBase64(bytes)}`)) hash = Math.imul(hash ^ byte, 16_777_619) >>> 0;
  return `mobile-udp-observation:${hash.toString(16).padStart(8, "0")}`;
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function encodeBase64(bytes: Uint8Array): string {
  let output = "";
  for (let offset = 0; offset < bytes.length; offset += 3) {
    const a = bytes[offset]!; const b = bytes[offset + 1]; const c = bytes[offset + 2];
    output += BASE64[a >> 2]; output += BASE64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    output += b === undefined ? "=" : BASE64[((b & 15) << 2) | ((c ?? 0) >> 6)]; output += c === undefined ? "=" : BASE64[c & 63];
  }
  return output;
}

function decodeBase64(value: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length % 4 !== 0) throw new MobileBacnetCoapNativeAdapterError("protocol_error", "native UDP response is not canonical Base64");
  const bytes: number[] = [];
  for (let offset = 0; offset < value.length; offset += 4) {
    const a = BASE64.indexOf(value[offset]!); const b = BASE64.indexOf(value[offset + 1]!); const c = value[offset + 2] === "=" ? 0 : BASE64.indexOf(value[offset + 2]!); const d = value[offset + 3] === "=" ? 0 : BASE64.indexOf(value[offset + 3]!);
    if (a < 0 || b < 0 || c < 0 || d < 0) throw new MobileBacnetCoapNativeAdapterError("protocol_error", "native UDP response has invalid Base64");
    bytes.push((a << 2) | (b >> 4)); if (value[offset + 2] !== "=") bytes.push(((b & 15) << 4) | (c >> 2)); if (value[offset + 3] !== "=") bytes.push(((c & 3) << 6) | d);
  }
  const decoded = Uint8Array.from(bytes);
  if (encodeBase64(decoded) !== value) throw new MobileBacnetCoapNativeAdapterError("protocol_error", "native UDP response is not canonical Base64");
  return decoded;
}

function errorMessage(error: unknown): string { return error instanceof Error ? error.message : String(error); }

async function openSocket(
  api: MobileUdpSocketApi,
  transport: MobileBacnetCoapConnectionV1["transport"],
  host: string,
  port: number,
  timeoutMs: number,
): Promise<string> {
  if (transport === "lan") return api.open(host, port, timeoutMs);
  if (transport !== "usb_ethernet") throw new Error("A LAN or USB Ethernet route is required for UDP");
  if (!api.openWired) throw new Error("USB Ethernet native UDP transport is unavailable");
  return api.openWired(host, port, timeoutMs);
}

function isWiredTransportFailure(message: string): boolean {
  return message.includes("wired_network_lost") || message.includes("wired_interface_");
}
