import assert from "node:assert/strict";
import test from "node:test";

import {
  decodeModbusTcpStream,
  encodeModbusTcpRequest,
  matchModbusTcpResponse,
  ModbusTcpCodecError,
  parseModbusTcpFrame,
} from "../dist/device-modbus-tcp.js";

test("Modbus TCP codec handles split and combined MBAP frames", () => {
  const first = encodeModbusTcpRequest({ transactionId: 1, unitId: 7, functionCode: 3, data: new Uint8Array([0, 10, 0, 2]) });
  const second = encodeModbusTcpRequest({ transactionId: 2, unitId: 7, functionCode: 4, data: new Uint8Array([0, 20, 0, 1]) });
  const split = decodeModbusTcpStream(first.slice(0, 5));
  assert.equal(split.status, "incomplete");
  const combined = decodeModbusTcpStream(new Uint8Array([...first, ...second]));
  assert.equal(combined.status, "complete");
  assert.equal(combined.frames.length, 2);
  assert.equal(combined.frames[1]?.transactionId, 2);
});

test("Modbus TCP codec validates protocol, length, and exception responses", () => {
  const request = encodeModbusTcpRequest({ transactionId: 9, unitId: 1, functionCode: 6 });
  const invalidProtocol = request.slice();
  invalidProtocol[2] = 0;
  invalidProtocol[3] = 1;
  assert.throws(() => parseModbusTcpFrame(invalidProtocol), (error: unknown) =>
    error instanceof ModbusTcpCodecError && error.code === "invalid_protocol");
  const exception = new Uint8Array([0, 9, 0, 0, 0, 3, 1, 0x86, 2]);
  const parsed = parseModbusTcpFrame(exception);
  assert.equal(parsed.status, "frame");
  if (parsed.status === "frame") assert.equal(parsed.frame.pdu.exceptionCode, 2);
  const malformedException = new Uint8Array([0, 9, 0, 0, 0, 4, 1, 0x86, 2, 3]);
  assert.throws(() => parseModbusTcpFrame(malformedException), (error: unknown) =>
    error instanceof ModbusTcpCodecError && error.code === "invalid_exception");
});

test("Modbus TCP responses are matched to transaction, unit, and function", () => {
  const request = { transactionId: 3, unitId: 4, functionCode: 3 };
  const response = parseModbusTcpFrame(new Uint8Array([0, 3, 0, 0, 0, 5, 4, 3, 2, 0, 1]));
  assert.equal(response.status, "frame");
  if (response.status !== "frame") return;
  assert.deepEqual(matchModbusTcpResponse(request, response.frame), { matched: true, exception: false });
  assert.equal(matchModbusTcpResponse({ ...request, transactionId: 8 }, response.frame).reason, "transaction_mismatch");
  assert.equal(matchModbusTcpResponse({ ...request, unitId: 9 }, response.frame).reason, "unit_mismatch");
  assert.equal(matchModbusTcpResponse({ ...request, functionCode: 4 }, response.frame).reason, "function_mismatch");
});
