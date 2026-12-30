import assert from "node:assert/strict";
import test from "node:test";

import {
  DeviceEventRetentionPolicy,
  DeviceEventSourceRuntime,
  InMemoryDeviceEventStream,
  SqliteDeviceEventStore,
} from "../dist/index.js";

const event = (kind: "telemetry" | "task_transition" | "revocation", sequence: number, receivedAt: string) => ({
  schemaVersion: "1.0" as const,
  eventId: `event-${kind}-${sequence}`,
  streamId: "retention-stream",
  ownerKind: "daemon" as const,
  ownerId: "daemon-1",
  generation: 1,
  sequence,
  subjectKind: "device" as const,
  subjectId: "device-1",
  kind,
  occurredAt: receivedAt,
  receivedAt,
  provenance: ["fixture"],
  redactionClass: "public" as const,
  payload: { value: sequence },
});

test("retention policy samples high-rate telemetry but preserves control events", () => {
  const policy = new DeviceEventRetentionPolicy({ telemetryMinIntervalMs: 1_000, telemetryWindowMs: 10_000, maxTelemetryPerWindow: 2 });
  assert.equal(policy.decide(event("telemetry", 1, "2026-11-29T12:00:00.000Z")), "durable");
  assert.equal(policy.decide(event("telemetry", 2, "2026-11-29T12:00:00.100Z")), "sampled");
  assert.equal(policy.decide(event("task_transition", 3, "2026-11-29T12:00:00.200Z")), "durable");
  assert.equal(policy.decide(event("revocation", 4, "2026-11-29T12:00:00.300Z")), "durable");
  assert.equal(policy.decide(event("telemetry", 5, "2026-11-29T12:00:01.100Z")), "durable");
  assert.equal(policy.decide(event("telemetry", 6, "2026-11-29T12:00:02.100Z")), "sampled");
  assert.equal(policy.decide(event("telemetry", 7, "2026-11-29T12:00:11.100Z")), "durable");
});

test("source runtime reports sampled telemetry without consuming a stream sequence", () => {
  const stream = new InMemoryDeviceEventStream();
  const runtime = new DeviceEventSourceRuntime({
    stream,
    retentionPolicy: new DeviceEventRetentionPolicy({ telemetryMinIntervalMs: 1_000 }),
  });
  runtime.addBinding({
    schemaVersion: "1.0", bindingId: "binding", streamId: "retention-stream", targetDeviceId: "device-1",
    ownerKind: "daemon", ownerId: "daemon-1", generation: 1, subjectKind: "device", subjectId: "device-1",
    kind: "telemetry", freshnessTtlMs: 10_000, provenance: ["fixture"], redactionClass: "public",
    transport: "mqtt", topic: "device/1/telemetry",
  });
  const message = (value: number, observedAt: string) => runtime.ingest("binding", {
    transport: "mqtt", topic: "device/1/telemetry", payload: { value }, observedAt, receivedAt: observedAt, retained: false,
  });
  assert.equal(message(1, "2026-11-29T12:00:00.000Z").status, "appended");
  assert.equal(message(2, "2026-11-29T12:00:00.100Z").status, "sampled");
  assert.equal(message(3, "2026-11-29T12:00:01.100Z").status, "appended");
  assert.deepEqual(stream.events().map(item => item.sequence), [1, 2]);
});

test("sqlite telemetry retention removes only expired telemetry", () => {
  const store = new SqliteDeviceEventStore();
  store.append(event("telemetry", 1, "2026-11-29T12:00:00.000Z"));
  store.append(event("task_transition", 2, "2026-11-29T12:00:01.000Z"));
  store.append(event("revocation", 3, "2026-11-29T12:00:02.000Z"));
  assert.equal(store.pruneTelemetry("retention-stream", "2026-11-29T12:00:01.000Z"), 1);
  assert.deepEqual(store.read("retention-stream").events.map(item => item.kind), ["task_transition", "revocation"]);
  store.close();
});
