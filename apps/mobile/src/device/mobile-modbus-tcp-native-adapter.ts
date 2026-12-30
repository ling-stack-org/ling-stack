import {
  decodeReadRegistersResponse,
  decodeWriteMultipleRegistersResponse,
  decodeWriteSingleRegisterResponse,
  encodeReadHoldingRegistersRequest,
  encodeReadInputRegistersRequest,
  encodeWriteMultipleRegistersRequest,
  encodeWriteSingleRegisterRequest,
  encodeModbusTcpRequest,
  matchModbusTcpResponse,
  parseModbusTcpFrame,
  type ModbusTcpFrameV1,
  type ModbusTcpRequestIdentityV1,
  ModbusTcpCodecError,
  type DeviceActionResultV1,
  type DeviceActionRequestV1,
  type DeviceVerificationResultV1,
} from "@ling-stack/contracts";

import type {
  MobileModbusTcpAdapter,
  MobileModbusTcpConnectionResultV1,
  MobileModbusTcpConnectionV1,
  MobileModbusTcpExecuteInputV1,
  MobileModbusTcpVerifyInputV1,
} from "./mobile-modbus-tcp-bridge";

export interface MobileTcpSocketApi {
  open(host: string, port: number, timeoutMs: number): Promise<string>;
  /** Opens a socket bound to the phone's USB Ethernet interface. */
  openWired?(host: string, port: number, timeoutMs: number): Promise<string>;
  request(handle: string, payloadBase64: string, timeoutMs: number, framing?: "modbus_tcp" | "idle"): Promise<string>;
  close(handle: string): Promise<void>;
}

export class MobileModbusTcpNativeAdapterError extends Error {
  readonly code: "connection_failed" | "device_offline" | "timeout";

  constructor(code: "connection_failed" | "device_offline" | "timeout", message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.name = "MobileModbusTcpNativeAdapterError";
  }
}

/**
 * Mobile-side Modbus adapter backed by the platform TCP module.
 *
 * The native module owns the socket and OS networking permissions. This class
 * keeps protocol framing, response matching, and receipt semantics in the
 * shared TypeScript runtime so PC and Mobile use the same codec behavior.
 */
export class NativeMobileModbusTcpAdapter implements MobileModbusTcpAdapter {
  readonly #api: MobileTcpSocketApi;
  readonly #timeoutMs: number;
  readonly #now: () => string;
  #handle?: string;

  constructor(options: { readonly api: MobileTcpSocketApi; readonly timeoutMs?: number; readonly now?: () => string }) {
    this.#api = options.api;
    this.#timeoutMs = options.timeoutMs ?? 10_000;
    this.#now = options.now ?? (() => new Date().toISOString());
  }

  async connect(input: MobileModbusTcpConnectionV1): Promise<MobileModbusTcpConnectionResultV1> {
    if (this.#handle) await this.disconnect(input);
    try {
      this.#handle = await openSocket(this.#api, input.transport, input.host, input.port, this.#timeoutMs);
      return { connectionRevision: input.connectionRevision, profileRevision: input.profileRevision };
    } catch (error) {
      this.#handle = undefined;
      throw new MobileModbusTcpNativeAdapterError("connection_failed", errorMessage(error), { cause: error });
    }
  }

  async execute(input: MobileModbusTcpExecuteInputV1): Promise<DeviceActionResultV1> {
    const startedAt = this.#now();
    const operation = operationFor(input.action, input.unitId);
    try {
      const frame = await this.exchange(operation.request);
      if (operation.kind === "read_holding_registers" || operation.kind === "read_input_registers") {
        decodeReadRegistersResponse(frame, operation.kind === "read_holding_registers" ? 3 : 4, operation.quantity);
      } else if (operation.kind === "write_single_register") {
        decodeWriteSingleRegisterResponse(frame, operation);
      } else {
        decodeWriteMultipleRegistersResponse(frame, operation);
      }
      return {
        actionId: input.action.actionId,
        status: "completed",
        startedAt,
        finishedAt: this.#now(),
        observationIds: [observationId(frame)],
      };
    } catch (error) {
      if (error instanceof MobileModbusTcpNativeAdapterError) throw error;
      if (error instanceof ModbusTcpCodecError) {
        return {
          actionId: input.action.actionId,
          status: operation.kind.startsWith("write_") ? "uncertain" : "rejected",
          errorCode: operation.kind.startsWith("write_") ? "unknown_outcome" : "invalid_request",
          redactedDetails: error.message.slice(0, 512),
          startedAt,
          finishedAt: this.#now(),
          observationIds: [],
        };
      }
      throw error;
    }
  }

  async verify(input: MobileModbusTcpVerifyInputV1): Promise<DeviceVerificationResultV1> {
    const checkedAt = this.#now();
    try {
      const operation = operationFor(input.action, input.unitId);
      const transactionId = nextTransactionId(operation.transactionId);
      const { unitId, address } = operation;
      const expected = operation.kind === "write_single_register" ? [operation.value]
        : operation.kind === "write_multiple_registers" ? operation.values : undefined;
      const quantity = "quantity" in operation ? operation.quantity : expected!.length;
      const functionCode = operation.kind === "read_input_registers" ? 4 : 3;
      const encode = functionCode === 4 ? encodeReadInputRegistersRequest : encodeReadHoldingRegistersRequest;
      const frame = await this.exchange(requestIdentity(encode({ transactionId, unitId, address, quantity })));
      const { values } = decodeReadRegistersResponse(frame, functionCode, quantity);
      if (!expected && input.action.expectedVerification != null) {
        return { actionId: input.action.actionId, status: "not_evaluable", rule: input.action.expectedVerification,
          observationIds: [observationId(frame)], checkedAt, reason: "unsupported register read verification rule" };
      }
      const matches = !expected || expected.every((value, index) => value === values[index]);
      return {
        actionId: input.action.actionId,
        status: matches ? "verified" : "failed",
        rule: expected ? { address, values: [...expected] } : { address, unitId, functionCode, values: [...values] },
        observationIds: [observationId(frame)],
        checkedAt,
        ...(matches ? {} : { reason: "readback values do not match the requested write" }),
      };
    } catch (error) {
      if (error instanceof MobileModbusTcpNativeAdapterError) throw error;
      return {
        actionId: input.action.actionId,
        status: "not_evaluable",
        rule: input.action.expectedVerification ?? null,
        observationIds: [],
        checkedAt,
        reason: errorMessage(error).slice(0, 512),
      };
    }
  }

  async disconnect(input: MobileModbusTcpConnectionV1): Promise<void> {
    const handle = this.#handle;
    this.#handle = undefined;
    if (!handle) return;
    try {
      await this.#api.close(handle);
    } catch (error) {
      throw new MobileModbusTcpNativeAdapterError("connection_failed", errorMessage(error), { cause: error });
    }
  }

  private async exchange(request: ModbusTcpRequestIdentityV1 & { readonly data?: Uint8Array }): Promise<ModbusTcpFrameV1> {
    const handle = this.#handle;
    if (!handle) throw new MobileModbusTcpNativeAdapterError("device_offline", "mobile TCP connection is not open");
    const frame = encodeModbusTcpRequest(request);
    let encoded: string;
    try {
      encoded = await this.#api.request(handle, encodeBase64(frame), this.#timeoutMs, "modbus_tcp");
    } catch (error) {
      throw new MobileModbusTcpNativeAdapterError(
        isWiredTransportFailure(errorMessage(error)) ? "connection_failed" : "timeout",
        errorMessage(error), { cause: error },
      );
    }
    const bytes = decodeBase64(encoded);
    if (bytes.length > 260) throw new MobileModbusTcpNativeAdapterError("connection_failed", "Modbus TCP response exceeds the protocol frame limit");
    return decodeMatchingResponse(request, bytes);
  }
}

type Operation =
  | { readonly kind: "read_holding_registers"; readonly transactionId: number; readonly unitId: number; readonly address: number; readonly quantity: number; readonly request: ModbusTcpRequestIdentityV1 & { readonly data: Uint8Array } }
  | { readonly kind: "read_input_registers"; readonly transactionId: number; readonly unitId: number; readonly address: number; readonly quantity: number; readonly request: ModbusTcpRequestIdentityV1 & { readonly data: Uint8Array } }
  | { readonly kind: "write_single_register"; readonly transactionId: number; readonly unitId: number; readonly address: number; readonly value: number; readonly request: ModbusTcpRequestIdentityV1 & { readonly data: Uint8Array } }
  | { readonly kind: "write_multiple_registers"; readonly transactionId: number; readonly unitId: number; readonly address: number; readonly values: readonly number[]; readonly request: ModbusTcpRequestIdentityV1 & { readonly data: Uint8Array } };

function operationFor(action: DeviceActionRequestV1, defaultUnitId: number): Operation {
  const args = objectInput(action.normalizedInput);
  const transactionId = boundedInteger(args.transactionId, "transactionId", 0, 65_535);
  if (args.unitId !== undefined && args.unitId !== defaultUnitId) {
    throw new ModbusTcpCodecError("invalid_response", "Modbus action Unit Identifier differs from the selected profile");
  }
  const unitId = defaultUnitId;
  const address = boundedInteger(args.address, "address", 0, 65_535);
  if (action.capabilityId === "modbus.read_holding_registers" || action.capabilityId === "modbus.read_input_registers") {
    const quantity = boundedInteger(args.quantity, "quantity", 1, 125);
    const frame = action.capabilityId === "modbus.read_holding_registers"
      ? encodeReadHoldingRegistersRequest({ transactionId, unitId, address, quantity })
      : encodeReadInputRegistersRequest({ transactionId, unitId, address, quantity });
    return { kind: action.capabilityId === "modbus.read_holding_registers" ? "read_holding_registers" : "read_input_registers", transactionId, unitId, address, quantity, request: requestIdentity(frame) };
  }
  if (action.capabilityId === "modbus.write_single_register") {
    const value = boundedInteger(args.value, "value", 0, 65_535);
    return { kind: "write_single_register", transactionId, unitId, address, value, request: requestIdentity(encodeWriteSingleRegisterRequest({ transactionId, unitId, address, value })) };
  }
  if (action.capabilityId === "modbus.write_multiple_registers") {
    if (!Array.isArray(args.values) || args.values.length < 1 || args.values.length > 123) throw new ModbusTcpCodecError("invalid_quantity", "values must contain between 1 and 123 registers");
    const values = args.values.map((value, index) => boundedInteger(value, `values[${index}]`, 0, 65_535));
    return { kind: "write_multiple_registers", transactionId, unitId, address, values, request: requestIdentity(encodeWriteMultipleRegistersRequest({ transactionId, unitId, address, values })) };
  }
  throw new ModbusTcpCodecError("invalid_function", "unsupported Modbus TCP capability");
}

function decodeMatchingResponse(request: ModbusTcpRequestIdentityV1, bytes: Uint8Array): ModbusTcpFrameV1 {
  const parsed = parseModbusTcpFrame(bytes);
  if (parsed.status !== "frame") throw new ModbusTcpCodecError("incomplete_frame", "Modbus TCP response is incomplete");
  const match = matchModbusTcpResponse(request, parsed.frame);
  if (!match.matched) throw new ModbusTcpCodecError("invalid_response", `Modbus TCP response mismatch: ${match.reason ?? "unknown"}`);
  if (match.exception) throw new ModbusTcpCodecError("invalid_response", `Modbus exception ${parsed.frame.pdu.exceptionCode ?? "unknown"}`);
  return parsed.frame;
}

function requestIdentity(frame: Uint8Array): ModbusTcpRequestIdentityV1 & { readonly data: Uint8Array } {
  return { transactionId: (frame[0]! << 8) | frame[1]!, unitId: frame[6]!, functionCode: frame[7]!, data: frame.slice(8) };
}

function objectInput(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new ModbusTcpCodecError("invalid_response", "Modbus action input must be an object");
  return value as Record<string, unknown>;
}

function boundedInteger(value: unknown, field: string, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum || (value as number) > maximum) throw new ModbusTcpCodecError("invalid_response", `${field} is invalid`);
  return value as number;
}

function nextTransactionId(value: number): number { return value === 65_535 ? 0 : value + 1; }

function observationId(frame: ModbusTcpFrameV1): string {
  let hash = 2_166_136_261;
  const bytes = frame.pdu.data;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 16_777_619) >>> 0;
  return `mobile-modbus-observation:${frame.transactionId.toString(16)}:${hash.toString(16).padStart(8, "0")}`;
}

function errorMessage(error: unknown): string { return error instanceof Error ? error.message : String(error); }

async function openSocket(
  api: MobileTcpSocketApi,
  transport: MobileModbusTcpConnectionV1["transport"],
  host: string,
  port: number,
  timeoutMs: number,
): Promise<string> {
  if (transport === "lan") return api.open(host, port, timeoutMs);
  if (!api.openWired) throw new Error("USB Ethernet native TCP transport is unavailable");
  return api.openWired(host, port, timeoutMs);
}

function isWiredTransportFailure(message: string): boolean {
  return message.includes("wired_network_lost") || message.includes("wired_interface_");
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function encodeBase64(bytes: Uint8Array): string {
  let output = "";
  for (let offset = 0; offset < bytes.length; offset += 3) {
    const a = bytes[offset]!;
    const b = bytes[offset + 1];
    const c = bytes[offset + 2];
    output += BASE64[a >> 2];
    output += BASE64[((a & 3) << 4) | ((b ?? 0) >> 4)];
    output += b === undefined ? "=" : BASE64[((b & 15) << 2) | ((c ?? 0) >> 6)];
    output += c === undefined ? "=" : BASE64[c & 63];
  }
  return output;
}

function decodeBase64(value: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length % 4 !== 0) throw new MobileModbusTcpNativeAdapterError("connection_failed", "native TCP response is not canonical Base64");
  const output: number[] = [];
  for (let offset = 0; offset < value.length; offset += 4) {
    const a = BASE64.indexOf(value[offset]!);
    const b = BASE64.indexOf(value[offset + 1]!);
    const c = value[offset + 2] === "=" ? 0 : BASE64.indexOf(value[offset + 2]!);
    const d = value[offset + 3] === "=" ? 0 : BASE64.indexOf(value[offset + 3]!);
    if (a < 0 || b < 0 || c < 0 || d < 0) throw new MobileModbusTcpNativeAdapterError("connection_failed", "native TCP response contains invalid Base64");
    output.push((a << 2) | (b >> 4));
    if (value[offset + 2] !== "=") output.push(((b & 15) << 4) | (c >> 2));
    if (value[offset + 3] !== "=") output.push(((c & 3) << 6) | d);
  }
  return Uint8Array.from(output);
}
