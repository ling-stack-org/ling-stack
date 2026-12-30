import {
  MODBUS_TCP_MAX_ADU_BYTES_V1,
  MODBUS_TCP_MIN_ADU_BYTES_V1,
  MODBUS_TCP_PROTOCOL_ID_V1,
} from "./modbus-tcp.js";

export type ModbusTcpCodecErrorCode =
  | "incomplete_frame"
  | "invalid_length"
  | "invalid_protocol"
  | "invalid_function"
  | "invalid_exception"
  | "invalid_address"
  | "invalid_quantity"
  | "invalid_value"
  | "invalid_byte_count"
  | "invalid_response"
  | "function_mismatch";

export class ModbusTcpCodecError extends Error {
  constructor(readonly code: ModbusTcpCodecErrorCode, message: string) {
    super(message);
    this.name = "ModbusTcpCodecError";
  }
}

export interface ModbusTcpPduV1 {
  readonly functionCode: number;
  readonly data: Uint8Array;
  readonly exceptionCode?: number;
}

export interface ModbusTcpFrameV1 {
  readonly transactionId: number;
  readonly protocolId: typeof MODBUS_TCP_PROTOCOL_ID_V1;
  readonly length: number;
  readonly unitId: number;
  readonly pdu: ModbusTcpPduV1;
}

export interface ModbusTcpIncompleteResultV1 {
  readonly status: "incomplete";
  readonly expectedBytes: number;
}

export interface ModbusTcpFrameResultV1 {
  readonly status: "frame";
  readonly frame: ModbusTcpFrameV1;
  readonly consumedBytes: number;
}

export type ModbusTcpDecodeResultV1 = ModbusTcpIncompleteResultV1 | ModbusTcpFrameResultV1;

export interface ModbusTcpStreamDecodeResultV1 {
  readonly status: "complete" | "incomplete" | "error";
  readonly frames: readonly ModbusTcpFrameV1[];
  readonly remainder: Uint8Array;
  readonly error?: ModbusTcpCodecError;
}

export interface ModbusTcpResponseMatchV1 {
  readonly matched: boolean;
  readonly exception: boolean;
  readonly reason?: "transaction_mismatch" | "unit_mismatch" | "function_mismatch" | "exception";
}

export interface ModbusTcpRequestIdentityV1 {
  readonly transactionId: number;
  readonly unitId: number;
  readonly functionCode: number;
}

const asByte = (value: number, field: string): number => {
  if (!Number.isSafeInteger(value) || value < 0 || value > 255) {
    throw new ModbusTcpCodecError("invalid_function", `${field} must be an integer from 0 to 255`);
  }
  return value;
};

const asWord = (value: number, field: string): number => {
  if (!Number.isSafeInteger(value) || value < 0 || value > 65_535) {
    throw new ModbusTcpCodecError("invalid_length", `${field} must be an integer from 0 to 65535`);
  }
  return value;
};

const asPdu = (functionCode: number, data: Uint8Array): Uint8Array => {
  asByte(functionCode, "functionCode");
  if (functionCode === 0 || functionCode > 0x7f) {
    throw new ModbusTcpCodecError("invalid_function", "Requests and normal responses use function codes from 1 to 127");
  }
  if (data.length < 0 || data.length > 252) {
    throw new ModbusTcpCodecError("invalid_length", "Modbus TCP PDU data must be at most 252 bytes");
  }
  return data;
};

export function encodeModbusTcpRequest(input: ModbusTcpRequestIdentityV1 & { readonly data?: Uint8Array }): Uint8Array {
  const transactionId = asWord(input.transactionId, "transactionId");
  const unitId = asByte(input.unitId, "unitId");
  const data = input.data ?? new Uint8Array();
  const pdu = asPdu(input.functionCode, data);
  const length = 2 + pdu.length;
  const frame = new Uint8Array(6 + length);
  const view = new DataView(frame.buffer);
  view.setUint16(0, transactionId);
  view.setUint16(2, MODBUS_TCP_PROTOCOL_ID_V1);
  view.setUint16(4, length);
  frame[6] = unitId;
  frame[7] = input.functionCode;
  frame.set(pdu, 8);
  return frame;
}

export function parseModbusTcpFrame(input: Uint8Array): ModbusTcpDecodeResultV1 {
  if (input.length < 6) return { status: "incomplete", expectedBytes: 6 };
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const length = view.getUint16(4);
  if (length < 2 || length > MODBUS_TCP_MAX_ADU_BYTES_V1 - 6) {
    throw new ModbusTcpCodecError("invalid_length", `MBAP length ${length} is outside the Modbus TCP limit`);
  }
  const totalBytes = 6 + length;
  if (input.length < totalBytes) return { status: "incomplete", expectedBytes: totalBytes };
  if (view.getUint16(2) !== MODBUS_TCP_PROTOCOL_ID_V1) {
    throw new ModbusTcpCodecError("invalid_protocol", "MBAP protocol identifier must be zero");
  }
  const unitId = input[6]!;
  const functionCode = input[7]!;
  if (functionCode === 0) throw new ModbusTcpCodecError("invalid_function", "Function code zero is reserved");
  const pduData = input.slice(8, totalBytes);
  if ((functionCode & 0x80) !== 0 && pduData.length !== 1) {
    throw new ModbusTcpCodecError("invalid_exception", "A Modbus exception response must contain one exception code");
  }
  return {
    status: "frame",
    consumedBytes: totalBytes,
    frame: {
      transactionId: view.getUint16(0),
      protocolId: MODBUS_TCP_PROTOCOL_ID_V1,
      length,
      unitId,
      pdu: {
        functionCode,
        data: pduData,
        ...((functionCode & 0x80) !== 0 ? { exceptionCode: pduData[0] } : {}),
      },
    },
  };
}

export function decodeModbusTcpStream(input: Uint8Array): ModbusTcpStreamDecodeResultV1 {
  const frames: ModbusTcpFrameV1[] = [];
  let offset = 0;
  while (offset < input.length) {
    try {
      const parsed = parseModbusTcpFrame(input.slice(offset));
      if (parsed.status === "incomplete") {
        return { status: "incomplete", frames, remainder: input.slice(offset) };
      }
      frames.push(parsed.frame);
      offset += parsed.consumedBytes;
    } catch (error) {
      const codecError = error instanceof ModbusTcpCodecError
        ? error
        : new ModbusTcpCodecError("invalid_length", "Unable to decode Modbus TCP stream");
      return { status: "error", frames, remainder: input.slice(offset), error: codecError };
    }
  }
  return { status: "complete", frames, remainder: new Uint8Array() };
}

export function matchModbusTcpResponse(
  request: ModbusTcpRequestIdentityV1,
  response: ModbusTcpFrameV1,
): ModbusTcpResponseMatchV1 {
  if (request.transactionId !== response.transactionId) return { matched: false, exception: false, reason: "transaction_mismatch" };
  if (request.unitId !== response.unitId) return { matched: false, exception: false, reason: "unit_mismatch" };
  if (response.pdu.functionCode === (request.functionCode | 0x80)) {
    return { matched: true, exception: true, reason: "exception" };
  }
  if (response.pdu.functionCode !== request.functionCode) return { matched: false, exception: false, reason: "function_mismatch" };
  return { matched: true, exception: false };
}

export function assertModbusTcpFrameSize(input: Uint8Array): void {
  if (input.length < MODBUS_TCP_MIN_ADU_BYTES_V1 || input.length > MODBUS_TCP_MAX_ADU_BYTES_V1) {
    throw new ModbusTcpCodecError("invalid_length", "Modbus TCP ADU must be between 8 and 260 bytes");
  }
}
