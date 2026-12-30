import {
  encodeModbusTcpRequest,
  ModbusTcpCodecError,
  type ModbusTcpFrameV1,
} from "./device-modbus-tcp-codec.js";

export type ModbusRegisterReadFunctionCodeV1 = 3 | 4;

export interface ModbusRegisterReadRequestV1 {
  readonly transactionId: number;
  readonly unitId: number;
  readonly address: number;
  readonly quantity: number;
}

export interface ModbusRegisterWriteSingleRequestV1 {
  readonly transactionId: number;
  readonly unitId: number;
  readonly address: number;
  readonly value: number;
}

export interface ModbusRegisterWriteMultipleRequestV1 {
  readonly transactionId: number;
  readonly unitId: number;
  readonly address: number;
  readonly values: readonly number[];
}

export interface ModbusRegisterReadResponseV1 {
  readonly functionCode: ModbusRegisterReadFunctionCodeV1;
  readonly values: readonly number[];
}

export function encodeReadHoldingRegistersRequest(input: ModbusRegisterReadRequestV1): Uint8Array {
  return encodeReadRegistersRequest(3, input);
}

export function encodeReadInputRegistersRequest(input: ModbusRegisterReadRequestV1): Uint8Array {
  return encodeReadRegistersRequest(4, input);
}

export function decodeReadRegistersResponse(
  frame: ModbusTcpFrameV1,
  expectedFunctionCode: ModbusRegisterReadFunctionCodeV1,
  expectedQuantity: number,
): ModbusRegisterReadResponseV1 {
  assertQuantity(expectedQuantity, 125);
  assertExpectedResponse(frame, expectedFunctionCode);
  const data = frame.pdu.data;
  if (data.length < 1 || data[0] !== expectedQuantity * 2 || data.length !== data[0]! + 1) {
    throw new ModbusTcpCodecError("invalid_byte_count", "Modbus register response byte count does not match the requested quantity");
  }
  const values: number[] = [];
  for (let offset = 1; offset < data.length; offset += 2) {
    values.push((data[offset]! << 8) | data[offset + 1]!);
  }
  return { functionCode: expectedFunctionCode, values };
}

export function encodeWriteSingleRegisterRequest(input: ModbusRegisterWriteSingleRequestV1): Uint8Array {
  return encodeModbusTcpRequest({
    transactionId: input.transactionId,
    unitId: input.unitId,
    functionCode: 6,
    data: concatWords([input.address, input.value]),
  });
}

export function decodeWriteSingleRegisterResponse(
  frame: ModbusTcpFrameV1,
  expected: Pick<ModbusRegisterWriteSingleRequestV1, "address" | "value">,
): void {
  assertExpectedResponse(frame, 6);
  const data = frame.pdu.data;
  if (data.length !== 4 || readWord(data, 0) !== expected.address || readWord(data, 2) !== expected.value) {
    throw new ModbusTcpCodecError("invalid_response", "Modbus single-register write response does not echo the request");
  }
}

export function encodeWriteMultipleRegistersRequest(input: ModbusRegisterWriteMultipleRequestV1): Uint8Array {
  assertAddress(input.address);
  assertValues(input.values, 123);
  const data = new Uint8Array(5 + input.values.length * 2);
  data.set(concatWords([input.address, input.values.length]), 0);
  data[4] = input.values.length * 2;
  data.set(concatWords(input.values), 5);
  return encodeModbusTcpRequest({
    transactionId: input.transactionId,
    unitId: input.unitId,
    functionCode: 16,
    data,
  });
}

export function decodeWriteMultipleRegistersResponse(
  frame: ModbusTcpFrameV1,
  expected: Pick<ModbusRegisterWriteMultipleRequestV1, "address" | "values">,
): void {
  assertExpectedResponse(frame, 16);
  const data = frame.pdu.data;
  if (data.length !== 4 || readWord(data, 0) !== expected.address || readWord(data, 2) !== expected.values.length) {
    throw new ModbusTcpCodecError("invalid_response", "Modbus multiple-register write response does not echo the request");
  }
}

function encodeReadRegistersRequest(
  functionCode: ModbusRegisterReadFunctionCodeV1,
  input: ModbusRegisterReadRequestV1,
): Uint8Array {
  assertAddress(input.address);
  assertQuantity(input.quantity, 125);
  return encodeModbusTcpRequest({
    transactionId: input.transactionId,
    unitId: input.unitId,
    functionCode,
    data: concatWords([input.address, input.quantity]),
  });
}

function assertExpectedResponse(frame: ModbusTcpFrameV1, functionCode: number): void {
  if (frame.pdu.exceptionCode !== undefined) {
    throw new ModbusTcpCodecError("invalid_response", `Modbus function ${functionCode} returned exception ${frame.pdu.exceptionCode}`);
  }
  if (frame.pdu.functionCode !== functionCode) {
    throw new ModbusTcpCodecError("function_mismatch", `Expected Modbus function ${functionCode}, received ${frame.pdu.functionCode}`);
  }
}

function assertAddress(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0 || value > 65_535) {
    throw new ModbusTcpCodecError("invalid_address", "Modbus register address must be an integer from 0 to 65535");
  }
}

function assertQuantity(value: number, maximum: number): void {
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new ModbusTcpCodecError("invalid_quantity", `Modbus register quantity must be an integer from 1 to ${maximum}`);
  }
}

function assertValues(values: readonly number[], maximum: number): void {
  assertQuantity(values.length, maximum);
  for (const value of values) {
    if (!Number.isSafeInteger(value) || value < 0 || value > 65_535) {
      throw new ModbusTcpCodecError("invalid_value", "Modbus register values must be integers from 0 to 65535");
    }
  }
}

function concatWords(values: readonly number[]): Uint8Array {
  const output = new Uint8Array(values.length * 2);
  values.forEach((value, index) => {
    if (!Number.isSafeInteger(value) || value < 0 || value > 65_535) {
      throw new ModbusTcpCodecError("invalid_value", "Modbus words must be integers from 0 to 65535");
    }
    output[index * 2] = value >>> 8;
    output[index * 2 + 1] = value & 0xff;
  });
  return output;
}

function readWord(data: Uint8Array, offset: number): number {
  return (data[offset]! << 8) | data[offset + 1]!;
}
