import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { DeviceEventEnvelopeV1, DeviceEventPeerProjectionRequestV1 } from "@ling-stack/contracts";
import {
  DeviceEventPeerProjectionError,
  DeviceEventPeerProjectionManager,
  InMemoryDeviceEventPeerProjectionStore,
  SqliteDeviceEventPeerProjectionStore,
  type DeviceEventPeerProjectionSourceV1,
} from "../dist/index.js";

const request = (overrides: Partial<DeviceEventPeerProjectionRequestV1> = {}): DeviceEventPeerProjectionRequestV1 => ({
  schemaVersion: "1.0",
  projectionId: "projection-1",
  targetPeerId: "mobile-1",
  sourceOwnerKind: "daemon",
  sourceOwnerId: "daemon-1",
  streamId: "stream-1",
  generation: 1,
  afterSequence: 0,
  limit: 20,
  requestNonce: "nonce-1",
  requestedAt: "2026-11-30T12:00:00.000Z",
  ...overrides,
});

const event = (sequence: number, redactionClass: "public" | "sensitive" | "secret_adjacent" = "public", ownerId = "daemon-1"): DeviceEventEnvelopeV1 => ({
  schemaVersion: "1.0" as const,
  eventId: `event-${sequence}`,
  streamId: "stream-1",
  ownerKind: "daemon" as const,
  ownerId,
  generation: 1,
  sequence,
  subjectKind: "device" as const,
  subjectId: "device-1",
  kind: "telemetry" as const,
  occurredAt: `2026-11-30T12:00:0${sequence}.000Z`,
  receivedAt: `2026-11-30T12:00:0${sequence}.100Z`,
  provenance: ["fixture", "device-output"],
  redactionClass,
  payload: redactionClass === "public" ? { value: sequence } : { token: "device-secret", value: sequence },
});

function source(events: ReturnType<typeof event>[], generation = 1): DeviceEventPeerProjectionSourceV1 {
  return {
    read: (_streamId, afterSequence, limit) => {
      const selected = events.filter(item => item.sequence > afterSequence).slice(0, limit);
      return {
        streamId: "stream-1",
        generation,
        events: selected,
        nextSequence: selected.at(-1)?.sequence ?? afterSequence,
        hasMore: events.filter(item => item.sequence > afterSequence).length > limit,
      };
    },
    snapshot: streamId => ({
      schemaVersion: "1.0",
      snapshotId: "snapshot-2",
      streamId,
      generation,
      lastSequence: 4,
      generatedAt: "2026-11-30T12:01:00.000Z",
      state: { token: "private-state" },
    }),
  };
}

test("peer projection forwards public events and redacts sensitive payloads", () => {
  const manager = new DeviceEventPeerProjectionManager();
  const result = manager.project(request(), source([event(1), event(2, "secret_adjacent")]));
  assert.equal(result.status, "projected");
  if (result.status !== "projected") return;
  assert.equal(result.page.nextSequence, 2);
  assert.deepEqual(result.page.events[0]?.payload, { value: 1 });
  assert.equal(result.page.events[0]?.redacted, false);
  assert.deepEqual(result.page.events[1]?.payload, { redacted: true });
  assert.equal(result.page.events[1]?.redacted, true);
  assert.deepEqual(result.page.events[1]?.provenance, ["redacted"]);
});

test("peer projection binds event owner and rejects a mismatched source owner", () => {
  const manager = new DeviceEventPeerProjectionManager();
  assert.throws(() => manager.project(request(), source([event(1, "public", "other-daemon")])), (error: unknown) =>
    error instanceof DeviceEventPeerProjectionError && error.code === "owner_scope");
});

test("peer projection deduplicates request nonces and returns a gap for a forward cursor jump", () => {
  const manager = new DeviceEventPeerProjectionManager();
  const first = manager.project(request(), source([event(1)]));
  assert.equal(first.status, "projected");
  const duplicate = manager.project(request(), source([event(1)]));
  assert.equal(duplicate.status, "duplicate");
  if (duplicate.status === "duplicate" && first.status === "projected") assert.deepEqual(duplicate.page, first.page);
  const gap = manager.project(request({ requestNonce: "nonce-2", afterSequence: 2 }), source([event(1)]));
  assert.deepEqual(gap, {
    status: "gap",
    expectedSequence: 1,
    page: {
      schemaVersion: "1.0", projectionId: "projection-1", targetPeerId: "mobile-1", sourceOwnerKind: "daemon",
      sourceOwnerId: "daemon-1", streamId: "stream-1", generation: 1, afterSequence: 2, nextSequence: 2,
      hasMore: false, events: [],
    },
  });
  const stale = manager.project(request({ requestNonce: "nonce-3", afterSequence: 0 }), source([event(1)]));
  assert.equal(stale.status, "duplicate");
});

test("peer projection requires a redacted snapshot when stream generation changes", () => {
  const manager = new DeviceEventPeerProjectionManager();
  manager.project(request(), source([event(1)]));
  const result = manager.project(request({ generation: 2, afterSequence: 1, requestNonce: "nonce-2" }), source([event(1)], 2));
  assert.equal(result.status, "snapshot_required");
  if (result.status !== "snapshot_required") return;
  assert.equal(result.page.generation, 2);
  assert.deepEqual(result.page.events, []);
  assert.deepEqual(result.page.snapshot, {
    schemaVersion: "1.0", snapshotId: "snapshot-2", streamId: "stream-1", generation: 2,
    lastSequence: 4, generatedAt: "2026-11-30T12:01:00.000Z", redacted: true,
  });
});

test("peer projection cursor store enforces monotonic revisions and survives SQLite reopen", () => {
  const memoryStore = new InMemoryDeviceEventPeerProjectionStore();
  const manager = new DeviceEventPeerProjectionManager({ store: memoryStore });
  const first = manager.project(request(), source([event(1)]));
  assert.equal(first.status, "projected");
  const cursor = memoryStore.read("projection-1");
  assert.ok(cursor);
  assert.throws(() => memoryStore.write({ ...cursor, revision: cursor.revision }, cursor.revision), (error: unknown) =>
    error instanceof DeviceEventPeerProjectionError && error.code === "store_conflict");

  const directory = mkdtempSync(join(tmpdir(), "ling-device-event-peer-"));
  const databasePath = join(directory, "peer.sqlite");
  try {
    const firstStore = new SqliteDeviceEventPeerProjectionStore({ databasePath });
    const firstManager = new DeviceEventPeerProjectionManager({ store: firstStore });
    const projected = firstManager.project(request(), source([event(1)]));
    assert.equal(projected.status, "projected");
    firstStore.close();

    const reopenedStore = new SqliteDeviceEventPeerProjectionStore({ databasePath });
    const reopened = new DeviceEventPeerProjectionManager({ store: reopenedStore });
    const duplicate = reopened.project(request(), source([event(1)]));
    assert.equal(duplicate.status, "duplicate");
    assert.equal(reopenedStore.read("projection-1")?.lastSentSequence, 1);
    reopenedStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
