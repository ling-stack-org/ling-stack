import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";

import { DeviceEventPeerProjectionManager } from "../dist/device-event-peer.js";
import { SqliteDeviceEventPeerProjectionSource } from "../dist/device-event-peer-source.js";
import { SqliteDeviceEventStore } from "../dist/storage/sqlite/device-event-store.js";

const event = {
  schemaVersion: "1.0" as const,
  eventId: "event-source-1",
  streamId: "stream-source-1",
  ownerKind: "daemon" as const,
  ownerId: "daemon-source-1",
  generation: 1,
  sequence: 1,
  subjectKind: "device" as const,
  subjectId: "device-source-1",
  kind: "device_state" as const,
  occurredAt: "2026-11-30T12:00:00.000Z",
  receivedAt: "2026-11-30T12:00:00.100Z",
  provenance: ["source-fixture"],
  redactionClass: "public" as const,
  payload: { connected: true },
};

test("SQLite event store is the durable source for peer projection", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-device-event-peer-source-"));
  const databasePath = join(directory, "events.sqlite");
  try {
    const store = new SqliteDeviceEventStore({ databasePath });
    assert.equal(store.append(event).status, "appended");
    const source = new SqliteDeviceEventPeerProjectionSource({ store, streamId: event.streamId });
    const manager = new DeviceEventPeerProjectionManager();
    const result = manager.project({
      schemaVersion: "1.0",
      projectionId: "projection-source-1",
      targetPeerId: "mobile-source-1",
      sourceOwnerKind: "daemon",
      sourceOwnerId: "daemon-source-1",
      streamId: event.streamId,
      generation: 1,
      afterSequence: 0,
      limit: 10,
      requestNonce: "source-nonce-1",
      requestedAt: "2026-11-30T12:00:01.000Z",
    }, source);
    assert.equal(result.status, "projected");
    assert.deepEqual(result.page.events.map(item => item.eventId), [event.eventId]);
    assert.equal(source.read(event.streamId, 0, 10).nextSequence, 1);
    assert.throws(() => source.read("other-stream", 0, 10), /stream mismatch/);
    store.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("peer source reopens the same SQLite stream after process restart", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-device-event-peer-source-reopen-"));
  const databasePath = join(directory, "events.sqlite");
  try {
    const first = new SqliteDeviceEventStore({ databasePath });
    first.append(event);
    first.close();
    const reopened = new SqliteDeviceEventStore({ databasePath });
    const source = new SqliteDeviceEventPeerProjectionSource({ store: reopened, streamId: event.streamId });
    assert.deepEqual(source.read(event.streamId, 0, 10).events.map(item => item.eventId), [event.eventId]);
    reopened.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
