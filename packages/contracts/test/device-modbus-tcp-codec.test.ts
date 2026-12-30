import assert from "node:assert/strict";
import test from "node:test";

import {
  decodeModbusTcpStream,
  encodeModbusTcpRequest,
  matchModbusTcpResponse,
  ModbusTcpCodecError,
  parseModbusTcpFrame,
} from "../dist/index.js";

test("shared Modbus TCP codec handles split and combined MBAP frames", () => {
  const first = encodeModbusTcpRequest({ transactionId: 1, unitId: 7, functionCode: 3, data: new Uint8Array([0, 10, 0, 2]) });
  const second = encodeModbusTcpRequest({ transactionId: 2, unitId: 7, functionCode: 4, data: new Uint8Array([0, 20, 0, 1]) });
  assert.equal(decodeModbusTcpStream(first.slice(0, 5)).status, "incomplete");
  const combined = decodeModbusTcpStream(new Uint8Array([...first, ...second]));
  assert.equal(combined.status, "complete");
  assert.deepEqual(combined.frames.map(frame => frame.transactionId), [1, 2]);
});

test("shared codec validates protocol and exception frame shape", () => {
  const request = encodeModbusTcpRequest({ transactionId: 9, unitId: 1, functionCode: 6 });
  const invalidProtocol = request.slice();
  invalidProtocol[2] = 0;
  invalidProtocol[3] = 1;
  assert.throws(() => parseModbusTcpFrame(invalidProtocol), (error: unknown) =>
    error instanceof ModbusTcpCodecError && error.code === "invalid_protocol");
  const exception = parseModbusTcpFrame(new Uint8Array([0, 9, 0, 0, 0, 3, 1, 0x86, 2]));
  assert.equal(exception.status, "frame");
  if (exception.status === "frame") assert.equal(exception.frame.pdu.exceptionCode, 2);
});

test("shared codec matches response identity without guessing success", () => {
  const response = parseModbusTcpFrame(new Uint8Array([0, 3, 0, 0, 0, 5, 4, 3, 2, 0, 1]));
  assert.equal(response.status, "frame");
  if (response.status !== "frame") return;
  assert.deepEqual(matchModbusTcpResponse({ transactionId: 3, unitId: 4, functionCode: 3 }, response.frame), { matched: true, exception: false });
  assert.equal(matchModbusTcpResponse({ transactionId: 8, unitId: 4, functionCode: 3 }, response.frame).reason, "transaction_mismatch");
});
