import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { SqliteDeviceEventStore, SqliteDeviceEventStoreError } from "../dist/storage/sqlite/device-event-store.js";

const event = (sequence: number, eventId = `event-${sequence}`, generation = 1) => ({
  schemaVersion: "1.0" as const,
  eventId,
  streamId: "task-stream",
  ownerKind: "mobile" as const,
  ownerId: "mobile-1",
  generation,
  sequence,
  subjectKind: "task" as const,
  subjectId: "task-1",
  kind: "task_transition" as const,
  occurredAt: `2026-11-29T12:00:0${sequence}.000Z`,
  receivedAt: `2026-11-29T12:00:0${sequence}.100Z`,
  provenance: ["mobile-journal"],
  redactionClass: "public" as const,
  payload: { status: sequence === 1 ? "created" : "executing" },
});

test("sqlite outbox enforces sequence gaps, idempotency, and cursor pages", () => {
  const store = new SqliteDeviceEventStore();
  assert.deepEqual(store.append(event(1)), { status: "appended", event: event(1) });
  assert.deepEqual(store.append(event(1)), { status: "duplicate", event: event(1) });
  assert.deepEqual(store.append(event(3)), { status: "gap", expectedSequence: 2, event: event(3) });
  assert.equal(store.append(event(2)).status, "appended");
  assert.equal(store.append(event(3)).status, "appended");
  assert.deepEqual(store.read("task-stream", 1, 1), {
    streamId: "task-stream",
    generation: 1,
    events: [event(2)],
    nextSequence: 2,
    hasMore: true,
  });
  assert.equal(store.read("task-stream", 2).events[0]?.sequence, 3);
  assert.equal(store.read("unknown").events.length, 0);
  store.close();
});

test("sqlite outbox persists redaction and applies snapshots with generation fencing", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-device-event-store-"));
  const databasePath = join(directory, "events.sqlite");
  try {
    const store = new SqliteDeviceEventStore({ databasePath });
    store.append({ ...event(1), redactionClass: "secret_adjacent", payload: { token: "[REDACTED]" } });
    store.applySnapshot({
      schemaVersion: "1.0",
      snapshotId: "snapshot-2",
      streamId: "task-stream",
      generation: 2,
      lastSequence: 1,
      generatedAt: "2026-11-29T12:01:00.000Z",
      state: { status: "verified" },
    });
    assert.equal(store.getSnapshot("task-stream")?.snapshotId, "snapshot-2");
    assert.deepEqual(store.getHead("task-stream"), { generation: 2, lastSequence: 1 });
    store.close();

    const reopened = new SqliteDeviceEventStore({ databasePath });
    assert.equal(reopened.read("task-stream").events.length, 0);
    assert.throws(() => reopened.append(event(2, "old-event", 1)), (error: unknown) =>
      error instanceof SqliteDeviceEventStoreError && error.code === "generation_mismatch");
    const next = { ...event(2, "event-g2-2", 2), redactionClass: "secret_adjacent" as const, payload: { token: "[REDACTED]" } };
    assert.equal(reopened.append(next).status, "appended");
    assert.equal(reopened.read("task-stream").events[0]?.redactionClass, "secret_adjacent");
    assert.equal(reopened.prune("task-stream", 2), 0);
    reopened.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("sqlite outbox persists consumer acknowledgements and fences generation changes", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-device-event-consumer-"));
  const databasePath = join(directory, "events.sqlite");
  try {
    const first = new SqliteDeviceEventStore({ databasePath });
    first.append(event(1));
    first.append(event(2));
    assert.deepEqual(first.readPending("task-stream", "gateway-1", 10).events.map(item => item.sequence), [1, 2]);
    assert.deepEqual(first.acknowledge("task-stream", "gateway-1", 1, 1, "2026-11-29T12:00:02.000Z"), {
      streamId: "task-stream", consumerId: "gateway-1", generation: 1, lastAckSequence: 1, updatedAt: "2026-11-29T12:00:02.000Z",
    });
    assert.deepEqual(first.readPending("task-stream", "gateway-1", 10).events.map(item => item.sequence), [2]);
    assert.throws(() => first.acknowledge("task-stream", "gateway-1", 1, 0, "2026-11-29T12:00:02.100Z"), (error: unknown) =>
      error instanceof SqliteDeviceEventStoreError && error.code === "ack_conflict");
    assert.throws(() => first.acknowledge("task-stream", "gateway-1", 1, 3, "2026-11-29T12:00:02.200Z"), (error: unknown) =>
      error instanceof SqliteDeviceEventStoreError && error.code === "ack_conflict");
    first.close();

    const reopened = new SqliteDeviceEventStore({ databasePath });
    assert.equal(reopened.getConsumerCheckpoint("task-stream", "gateway-1")?.lastAckSequence, 1);
    reopened.acknowledge("task-stream", "gateway-1", 1, 2, "2026-11-29T12:00:03.000Z");
    assert.equal(reopened.readPending("task-stream", "gateway-1").events.length, 0);
    reopened.applySnapshot({
      schemaVersion: "1.0", snapshotId: "snapshot-3", streamId: "task-stream", generation: 2,
      lastSequence: 2, generatedAt: "2026-11-29T12:01:00.000Z", state: { status: "verified" },
    });
    assert.throws(() => reopened.readPending("task-stream", "gateway-1"), (error: unknown) =>
      error instanceof SqliteDeviceEventStoreError && error.code === "generation_mismatch");
    reopened.acknowledge("task-stream", "gateway-1", 2, 2, "2026-11-29T12:01:01.000Z");
    assert.equal(reopened.readPending("task-stream", "gateway-1").events.length, 0);
    reopened.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
