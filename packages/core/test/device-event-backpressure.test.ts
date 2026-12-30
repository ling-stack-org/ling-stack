import assert from "node:assert/strict";
import test from "node:test";

import { DeviceEventBackpressureQueue } from "../dist/device-event-backpressure.js";

const base = {
  schemaVersion: "1.0" as const,
  streamId: "stream-1",
  ownerKind: "edge" as const,
  ownerId: "edge-1",
  generation: 1,
  subjectKind: "device" as const,
  subjectId: "device-1",
  occurredAt: "2026-11-29T12:00:00.000Z",
  receivedAt: "2026-11-29T12:00:00.000Z",
  provenance: ["sensor-1"],
  redactionClass: "public" as const,
};

function event(sequence: number, kind: "telemetry" | "health") {
  return {
    ...base,
    eventId: `event-${sequence}`,
    sequence,
    kind,
    payload: { sequence },
  } as const;
}

test("backpressure evicts telemetry before rejecting a control event", () => {
  const queue = new DeviceEventBackpressureQueue({ maxItems: 2, maxBytes: 10_000 });
  assert.equal(queue.enqueue(event(1, "telemetry")).status, "accepted");
  assert.equal(queue.enqueue(event(2, "telemetry")).status, "accepted");
  assert.equal(queue.enqueue(event(3, "health")).status, "accepted");
  assert.equal(queue.sampledTelemetry, 1);
  assert.deepEqual(queue.drain().map(item => item.eventId), ["event-2", "event-3"]);
});

test("backpressure samples telemetry and reports control overflow when no telemetry can be evicted", () => {
  const queue = new DeviceEventBackpressureQueue({ maxItems: 1, maxBytes: 10_000 });
  assert.equal(queue.enqueue(event(1, "health")).status, "accepted");
  assert.deepEqual(queue.enqueue(event(2, "telemetry")), { status: "sampled", reason: "telemetry_capacity" });
  assert.deepEqual(queue.enqueue(event(3, "health")), { status: "overflow", reason: "control_capacity" });
  assert.equal(queue.sampledTelemetry, 1);
});

test("oversized events follow their event class and invalid input is rejected", () => {
  const queue = new DeviceEventBackpressureQueue({ maxItems: 2, maxBytes: 10 });
  assert.deepEqual(queue.enqueue(event(1, "telemetry")), { status: "sampled", reason: "event_too_large" });
  assert.deepEqual(queue.enqueue(event(2, "health")), { status: "overflow", reason: "control_capacity" });
  assert.throws(() => queue.enqueue({} as never), /event is invalid/);
});
