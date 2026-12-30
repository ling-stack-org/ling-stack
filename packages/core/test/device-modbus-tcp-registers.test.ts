import assert from "node:assert/strict";
import test from "node:test";

import {
  decodeReadRegistersResponse,
  decodeWriteMultipleRegistersResponse,
  decodeWriteSingleRegisterResponse,
  encodeReadHoldingRegistersRequest,
  encodeReadInputRegistersRequest,
  encodeWriteMultipleRegistersRequest,
  encodeWriteSingleRegisterRequest,
  ModbusTcpCodecError,
  parseModbusTcpFrame,
} from "../dist/index.js";

function frame(bytes: number[]) {
  const parsed = parseModbusTcpFrame(Uint8Array.from(bytes));
  assert.equal(parsed.status, "frame");
  if (parsed.status !== "frame") throw new Error("expected complete Modbus frame");
  return parsed.frame;
}

test("typed register operations encode read and write requests", () => {
  const readHolding = encodeReadHoldingRegistersRequest({ transactionId: 1, unitId: 7, address: 10, quantity: 2 });
  assert.deepEqual([...readHolding], [0, 1, 0, 0, 0, 6, 7, 3, 0, 10, 0, 2]);
  const readInput = encodeReadInputRegistersRequest({ transactionId: 2, unitId: 7, address: 20, quantity: 1 });
  assert.deepEqual([...readInput], [0, 2, 0, 0, 0, 6, 7, 4, 0, 20, 0, 1]);
  const single = encodeWriteSingleRegisterRequest({ transactionId: 3, unitId: 7, address: 4, value: 0x1234 });
  assert.deepEqual([...single], [0, 3, 0, 0, 0, 6, 7, 6, 0, 4, 0x12, 0x34]);
  const multiple = encodeWriteMultipleRegistersRequest({ transactionId: 4, unitId: 7, address: 8, values: [0x1234, 0xabcd] });
  assert.deepEqual([...multiple], [0, 4, 0, 0, 0, 11, 7, 16, 0, 8, 0, 2, 4, 0x12, 0x34, 0xab, 0xcd]);
});

test("typed register responses validate byte counts and write echoes", () => {
  const read = decodeReadRegistersResponse(frame([0, 1, 0, 0, 0, 7, 7, 3, 4, 0x12, 0x34, 0xab, 0xcd]), 3, 2);
  assert.deepEqual(read, { functionCode: 3, values: [0x1234, 0xabcd] });
  decodeWriteSingleRegisterResponse(frame([0, 3, 0, 0, 0, 6, 7, 6, 0, 4, 0x12, 0x34]), { address: 4, value: 0x1234 });
  decodeWriteMultipleRegistersResponse(frame([0, 4, 0, 0, 0, 6, 7, 16, 0, 8, 0, 2]), { address: 8, values: [0x1234, 0xabcd] });
  assert.throws(() => decodeReadRegistersResponse(frame([0, 1, 0, 0, 0, 5, 7, 3, 2, 0x12, 0]), 3, 2), (error: unknown) => error instanceof ModbusTcpCodecError && error.code === "invalid_byte_count");
  assert.throws(() => decodeWriteSingleRegisterResponse(frame([0, 3, 0, 0, 0, 6, 7, 6, 0, 4, 0x12, 0x35]), { address: 4, value: 0x1234 }), (error: unknown) => error instanceof ModbusTcpCodecError && error.code === "invalid_response");
});

test("typed register operations reject invalid ranges and exception responses", () => {
  assert.throws(() => encodeReadHoldingRegistersRequest({ transactionId: 1, unitId: 1, address: 65_536, quantity: 1 }), (error: unknown) => error instanceof ModbusTcpCodecError && error.code === "invalid_address");
  assert.throws(() => encodeReadHoldingRegistersRequest({ transactionId: 1, unitId: 1, address: 0, quantity: 126 }), (error: unknown) => error instanceof ModbusTcpCodecError && error.code === "invalid_quantity");
  assert.throws(() => encodeWriteMultipleRegistersRequest({ transactionId: 1, unitId: 1, address: 0, values: [] }), (error: unknown) => error instanceof ModbusTcpCodecError && error.code === "invalid_quantity");
  assert.throws(() => decodeReadRegistersResponse(frame([0, 1, 0, 0, 0, 3, 7, 0x83, 2]), 3, 1), (error: unknown) => error instanceof ModbusTcpCodecError && error.code === "invalid_response");
});
