import assert from "node:assert/strict";
import test from "node:test";

import {
  ModbusTcpCaptureJournal,
  ModbusTcpCaptureError,
  replayModbusTcpCapture,
} from "../dist/device-modbus-tcp-capture.js";
import {
  encodeModbusTcpRequest,
  parseModbusTcpFrame,
} from "../dist/device-modbus-tcp.js";

function frame(bytes: Uint8Array) {
  const parsed = parseModbusTcpFrame(bytes);
  assert.equal(parsed.status, "frame");
  if (parsed.status !== "frame") throw new Error("expected a complete Modbus frame");
  return parsed.frame;
}

test("Modbus TCP capture journal round-trips and replays matched exchanges", () => {
  const journal = new ModbusTcpCaptureJournal({
    captureId: "capture-1",
    endpoint: "192.0.2.10:502",
    connectionRevision: "connection-1",
    createdAt: "2026-11-29T00:00:00.000Z",
    now: () => "2026-11-29T00:00:01.000Z",
  });
  const requestBytes = encodeModbusTcpRequest({ transactionId: 11, unitId: 1, functionCode: 3, data: new Uint8Array([0, 0, 0, 2]) });
  const responseBytes = encodeModbusTcpRequest({ transactionId: 11, unitId: 1, functionCode: 3, data: new Uint8Array([4, 0, 1, 0, 2]) });
  journal.append({ direction: "request", bytes: requestBytes, frame: frame(requestBytes) });
  journal.append({ direction: "response", bytes: responseBytes, frame: frame(responseBytes) });

  const snapshot = journal.snapshot();
  assert.equal(snapshot.records[0]?.bytesHex, "000b00000006010300000002");
  const reopened = ModbusTcpCaptureJournal.fromSnapshot(JSON.parse(JSON.stringify(snapshot)));
  const replay = replayModbusTcpCapture(reopened.snapshot());
  assert.equal(replay.captureId, "capture-1");
  assert.equal(replay.pairs.length, 1);
  assert.equal(replay.pairs[0]?.exception, false);
  assert.equal(replay.unmatchedRequests.length, 0);
});

test("Modbus TCP replay retains an incomplete request without inventing success", () => {
  const journal = new ModbusTcpCaptureJournal({
    captureId: "capture-partial",
    endpoint: "192.0.2.11:502",
    connectionRevision: "connection-2",
    now: () => "2026-11-29T00:00:00.000Z",
  });
  const requestBytes = encodeModbusTcpRequest({ transactionId: 12, unitId: 2, functionCode: 6, data: new Uint8Array([0, 1, 0, 9]) });
  journal.append({ direction: "request", bytes: requestBytes, frame: frame(requestBytes) });
  const replay = replayModbusTcpCapture(journal.snapshot());
  assert.equal(replay.pairs.length, 0);
  assert.equal(replay.unmatchedRequests.length, 1);
  assert.equal(replay.unmatchedRequests[0]?.transactionId, 12);
});

test("Modbus TCP capture journal rejects altered bytes and unmatched responses", () => {
  const journal = new ModbusTcpCaptureJournal({
    captureId: "capture-invalid",
    endpoint: "192.0.2.12:502",
    connectionRevision: "connection-3",
  });
  const requestBytes = encodeModbusTcpRequest({ transactionId: 13, unitId: 3, functionCode: 3, data: new Uint8Array([0, 0, 0, 1]) });
  assert.throws(
    () => journal.append({ direction: "request", bytes: requestBytes, frame: { ...frame(requestBytes), transactionId: 99 } }),
    (error: unknown) => error instanceof ModbusTcpCaptureError && error.code === "metadata_mismatch",
  );
  const responseBytes = encodeModbusTcpRequest({ transactionId: 99, unitId: 3, functionCode: 3, data: new Uint8Array([2, 0, 1]) });
  journal.append({ direction: "response", bytes: responseBytes, frame: frame(responseBytes) });
  assert.throws(
    () => replayModbusTcpCapture(journal.snapshot()),
    (error: unknown) => error instanceof ModbusTcpCaptureError && error.code === "response_mismatch",
  );
});

test("Modbus TCP capture journal enforces a bounded record budget", () => {
  const journal = new ModbusTcpCaptureJournal({
    captureId: "capture-limit",
    endpoint: "192.0.2.13:502",
    connectionRevision: "connection-4",
    maxRecords: 1,
  });
  const requestBytes = encodeModbusTcpRequest({ transactionId: 14, unitId: 4, functionCode: 6, data: new Uint8Array([0, 1, 0, 1]) });
  journal.append({ direction: "request", bytes: requestBytes, frame: frame(requestBytes) });
  assert.throws(
    () => journal.append({ direction: "request", bytes: requestBytes, frame: frame(requestBytes) }),
    (error: unknown) => error instanceof ModbusTcpCaptureError && error.code === "capture_limit",
  );
});
