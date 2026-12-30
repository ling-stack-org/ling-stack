import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";

import {
  ModbusTcpCaptureJournal,
  SqliteModbusTcpCaptureStore,
  encodeModbusTcpRequest,
  parseModbusTcpFrame,
} from "../dist/index.js";

test("SQLite Modbus TCP capture store reopens endpoint-bound snapshots", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "ling-modbus-capture-store-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "captures.sqlite");
  const journal = new ModbusTcpCaptureJournal({ captureId: "capture-1", endpoint: "192.0.2.10:502", connectionRevision: "connection-1", now: () => "2026-11-30T00:00:00.000Z" });
  const bytes = encodeModbusTcpRequest({ transactionId: 1, unitId: 7, functionCode: 3, data: new Uint8Array([0, 0, 0, 1]) });
  const parsed = parseModbusTcpFrame(bytes);
  assert.equal(parsed.status, "frame");
  journal.append({ direction: "request", bytes, frame: parsed.frame, capturedAt: "2026-11-30T00:00:01.000Z" });
  const snapshot = journal.snapshot();

  const first = new SqliteModbusTcpCaptureStore({ databasePath: path });
  try {
    assert.deepEqual(first.save(snapshot), snapshot);
    assert.throws(() => first.save(snapshot), { code: "capture_id_conflict" });
  } finally {
    first.close();
  }

  const reopened = new SqliteModbusTcpCaptureStore({ databasePath: path });
  try {
    assert.deepEqual(reopened.get("capture-1"), snapshot);
    assert.equal(reopened.list().length, 1);
  } finally {
    reopened.close();
  }
});
