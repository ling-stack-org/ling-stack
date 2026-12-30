import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";

import { HardwareProtocolWorkbench, SqliteHardwareProtocolCaptureStore } from "../dist/index.js";

test("SQLite hardware protocol capture store reopens validated UDP captures", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "ling-hardware-capture-store-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, "captures.sqlite");
  const capture = new HardwareProtocolWorkbench().capture({
    captureId: "udp-capture-1", targetDeviceId: "bacnet-1", transport: "udp", createdAt: "2026-11-30T00:00:00.000Z",
    frames: [{ direction: "tx", capturedAt: "2026-11-30T00:00:01.000Z", bytes: new Uint8Array([1, 2, 3]) }],
  });
  const first = new SqliteHardwareProtocolCaptureStore({ databasePath: path });
  try {
    assert.deepEqual(first.save(capture), capture);
    assert.throws(() => first.save(capture), { code: "capture_id_conflict" });
  } finally {
    first.close();
  }
  const reopened = new SqliteHardwareProtocolCaptureStore({ databasePath: path });
  try {
    assert.deepEqual(reopened.get(capture.captureId), capture);
    assert.equal(reopened.list().length, 1);
  } finally {
    reopened.close();
  }
});
