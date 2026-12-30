import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { SqliteDeviceEventStream } from "../dist/device-events.js";

const event = (sequence: number) => ({
  schemaVersion: "1.0" as const,
  eventId: `event-${sequence}`,
  streamId: "durable-stream",
  ownerKind: "edge" as const,
  ownerId: "edge-1",
  generation: 1,
  sequence,
  subjectKind: "device" as const,
  subjectId: "device-1",
  kind: "device_state" as const,
  occurredAt: `2026-11-29T12:00:0${sequence}.000Z`,
  receivedAt: `2026-11-29T12:00:0${sequence}.100Z`,
  provenance: ["adapter-1"],
  redactionClass: "public" as const,
  payload: { state: sequence === 1 ? "online" : "verified" },
});

test("sqlite event stream reopens with sequence and snapshot state", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-event-stream-"));
  const databasePath = join(directory, "events.sqlite");
  try {
    const first = new SqliteDeviceEventStream({ databasePath, streamId: "durable-stream" });
    assert.equal(first.append(event(1)).status, "appended");
    first.applySnapshot({
      schemaVersion: "1.0",
      snapshotId: "snapshot-1",
      streamId: "durable-stream",
      generation: 2,
      lastSequence: 1,
      generatedAt: "2026-11-29T12:01:00.000Z",
      state: { state: "verified" },
    });
    first.close();

    const reopened = new SqliteDeviceEventStream({ databasePath, streamId: "durable-stream" });
    assert.equal(reopened.generation, 2);
    assert.equal(reopened.lastSequence, 1);
    assert.equal(reopened.snapshot()?.snapshotId, "snapshot-1");
    assert.equal(reopened.append({ ...event(2), generation: 2 }).status, "appended");
    assert.equal(reopened.events()[0]?.sequence, 2);
    reopened.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
