import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

import type { DeviceEventPeerProjectionPageV1 } from "@ling-stack/contracts";
import { SqliteDeviceEventPeerInboxStore, SqliteDeviceEventPeerInboxStoreError } from "../dist/index.js";

const binding = {
  inboxId: "edge-inbox-1",
  sourceOwnerKind: "edge" as const,
  sourceOwnerId: "edge-1",
  targetPeerId: "daemon-1",
  streamId: "edge:edge-1",
};

const page = (overrides: Partial<DeviceEventPeerProjectionPageV1> = {}): DeviceEventPeerProjectionPageV1 => ({
  schemaVersion: "1.0", projectionId: "edge-projection-1", targetPeerId: binding.targetPeerId,
  sourceOwnerKind: binding.sourceOwnerKind, sourceOwnerId: binding.sourceOwnerId, streamId: binding.streamId,
  generation: 1, afterSequence: 0, nextSequence: 1, hasMore: false,
  events: [{ schemaVersion: "1.0", eventId: "edge:edge-1:1", streamId: binding.streamId,
    sourceOwnerKind: binding.sourceOwnerKind, sourceOwnerId: binding.sourceOwnerId, generation: 1, sequence: 1,
    subjectKind: "runtime", subjectId: "edge-1", kind: "health", occurredAt: "2026-12-20T00:00:00.000Z",
    receivedAt: "2026-12-20T00:00:00.000Z", provenance: ["redacted"], redacted: true, payload: { redacted: true } }],
  ...overrides,
});

test("independent event peer inbox commits exact pages, deduplicates replay and reopens", () => {
  const database = new DatabaseSync(":memory:");
  const first = new SqliteDeviceEventPeerInboxStore({ database });
  first.bind(binding);
  const appended = first.append(binding, page());
  assert.equal(appended.status, "appended");
  assert.equal(appended.acknowledgedSequence, 1);
  assert.equal(first.append(binding, page()).status, "duplicate");
  assert.equal(first.readPages(binding.inboxId).length, 1);
  assert.deepEqual(first.acknowledged(binding.inboxId), { generation: 1, sequence: 1 });
  const reopened = new SqliteDeviceEventPeerInboxStore({ database });
  assert.equal(reopened.append(binding, page()).status, "duplicate");
  assert.throws(() => reopened.append(binding, page({ afterSequence: 0, nextSequence: 2 })), (error: unknown) =>
    error instanceof SqliteDeviceEventPeerInboxStoreError && error.code === "sequence_gap");
  database.close();
});

test("independent event peer inbox requires a snapshot when changing generation", () => {
  const database = new DatabaseSync(":memory:");
  const store = new SqliteDeviceEventPeerInboxStore({ database });
  store.bind(binding);
  store.append(binding, page());
  const next = page({ generation: 2, afterSequence: 1, nextSequence: 1, events: [], snapshot: {
    schemaVersion: "1.0", snapshotId: "snapshot-2", streamId: binding.streamId, generation: 2, lastSequence: 1,
    generatedAt: "2026-12-20T00:01:00.000Z", redacted: true,
  } });
  assert.throws(() => store.append(binding, { ...next, snapshot: { ...next.snapshot!, lastSequence: 4 }, nextSequence: 4 }), { code: "sequence_gap" });
  assert.deepEqual(store.acknowledged(binding.inboxId), { generation: 1, sequence: 1 });
  assert.equal(store.append(binding, next).acknowledgedSequence, 1);
  assert.equal(store.append(binding, next).status, "duplicate");
  assert.throws(() => store.append(binding, page()), { code: "generation_mismatch" });
  assert.deepEqual(store.acknowledged(binding.inboxId), { generation: 2, sequence: 1 });
  assert.throws(() => store.append(binding, page({ generation: 3, afterSequence: 1, nextSequence: 1, events: [] })), (error: unknown) =>
    error instanceof SqliteDeviceEventPeerInboxStoreError && error.code === "generation_mismatch");
  database.close();
});
