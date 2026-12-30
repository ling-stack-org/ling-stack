import assert from "node:assert/strict";
import test from "node:test";

import { InMemoryDeviceEventStream, DeviceEventStreamError } from "../dist/device-events.js";

const base = {
  schemaVersion: "1.0" as const, streamId: "stream-1", ownerKind: "edge" as const, ownerId: "edge-1",
  generation: 1, subjectKind: "device" as const, subjectId: "device-1", kind: "device_state" as const,
  occurredAt: "2026-11-29T12:00:00.000Z", receivedAt: "2026-11-29T12:00:00.100Z",
  provenance: ["adapter-1"], redactionClass: "public" as const, payload: { state: "online" },
};

const makeEvent = (eventId: string, sequence: number) => ({ ...base, eventId, sequence });

test("event stream deduplicates events and reports sequence gaps", () => {
  const stream = new InMemoryDeviceEventStream();
  assert.equal(stream.append(makeEvent("event-1", 1)).status, "appended");
  assert.equal(stream.append(makeEvent("event-1", 1)).status, "duplicate");
  const gap = stream.append(makeEvent("event-3", 3));
  assert.equal(gap.status, "gap");
  if (gap.status === "gap") assert.equal(gap.expectedSequence, 2);
  assert.equal(stream.append(makeEvent("event-2", 2)).status, "appended");
  assert.equal(stream.append(makeEvent("event-3", 3)).status, "appended");
  assert.equal(stream.events().length, 3);
});

test("event stream applies a snapshot and fences old generations", () => {
  const stream = new InMemoryDeviceEventStream();
  stream.applySnapshot({
    schemaVersion: "1.0", snapshotId: "snapshot-2", streamId: "stream-1", generation: 2,
    lastSequence: 4, generatedAt: "2026-11-29T12:00:01.000Z", state: { status: "online" },
  });
  assert.equal(stream.generation, 2);
  assert.equal(stream.lastSequence, 4);
  assert.throws(() => stream.append(makeEvent("old-event", 5)), (error: unknown) =>
    error instanceof DeviceEventStreamError && error.code === "generation_mismatch");
});
