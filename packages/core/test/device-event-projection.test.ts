import assert from "node:assert/strict";
import test from "node:test";

import { DeviceEventTransportProjection } from "../dist/device-event-projection.js";

const mqttBinding = {
  schemaVersion: "1.0" as const,
  bindingId: "binding-mqtt",
  streamId: "stream-1",
  targetDeviceId: "device-1",
  ownerKind: "mobile" as const,
  ownerId: "phone-1",
  generation: 1,
  subjectKind: "device" as const,
  subjectId: "device-1",
  kind: "telemetry" as const,
  freshnessTtlMs: 30_000,
  provenance: ["mqtt-adapter"],
  redactionClass: "public" as const,
  transport: "mqtt" as const,
  topic: "devices/1/state",
};

test("MQTT projection maps a topic observation with freshness metadata", () => {
  const projection = new DeviceEventTransportProjection(mqttBinding);
  const result = projection.map({
    eventId: "event-1",
    sequence: 1,
    message: { transport: "mqtt", topic: "devices/1/state", payload: { state: "online" }, observedAt: "2026-11-29T12:00:00.000Z", receivedAt: "2026-11-29T12:00:01.000Z", retained: true },
  });
  assert.equal(result.status, "mapped");
  if (result.status === "mapped") {
    assert.equal(result.event.freshnessUntil, "2026-11-29T12:00:30.000Z");
    assert.deepEqual(result.event.payload, { transport: "mqtt", topic: "devices/1/state", retained: true, value: { state: "online" } });
  }
});

test("MQTT projection ignores another topic and rejects older observations", () => {
  const projection = new DeviceEventTransportProjection(mqttBinding);
  assert.deepEqual(projection.map({ eventId: "event-x", sequence: 1, message: { transport: "mqtt", topic: "devices/2/state", payload: true, observedAt: "2026-11-29T12:00:00.000Z", receivedAt: "2026-11-29T12:00:01.000Z", retained: false } }), { status: "ignored", reason: "topic_mismatch" });
  assert.equal(projection.map({ eventId: "event-1", sequence: 1, message: { transport: "mqtt", topic: "devices/1/state", payload: true, observedAt: "2026-11-29T12:00:00.000Z", receivedAt: "2026-11-29T12:00:01.000Z", retained: false } }).status, "mapped");
  assert.deepEqual(projection.map({ eventId: "event-2", sequence: 2, message: { transport: "mqtt", topic: "devices/1/state", payload: false, observedAt: "2026-11-29T11:59:59.000Z", receivedAt: "2026-11-29T12:00:02.000Z", retained: true } }), { status: "stale", reason: "older_observation" });
});

test("CoAP Observe projection orders serials and emits an expiry event", () => {
  const { topic: _topic, ...coapBase } = mqttBinding;
  const projection = new DeviceEventTransportProjection({ ...coapBase, bindingId: "binding-coap", transport: "coap", resourcePath: "/sensors/temp" });
  const message = (observeSequence: number, eventId: string, sequence: number) => {
    const observedAt = `2026-11-29T12:00:0${sequence - 1}.000Z`;
    const receivedAt = `2026-11-29T12:00:0${sequence + 1}.000Z`;
    return projection.map({ eventId, sequence, message: { transport: "coap", resourcePath: "/sensors/temp", payload: 21.5, observedAt, receivedAt, observeSequence } });
  };
  assert.equal(message(0xffffff, "event-1", 1).status, "mapped");
  assert.equal(message(0, "event-2", 2).status, "mapped");
  assert.deepEqual(message(0, "event-3", 3), { status: "stale", reason: "observe_sequence" });
  const expired = projection.expire({ eventId: "event-4", sequence: 4, now: "2026-11-29T12:00:33.000Z" });
  assert.equal(expired.status, "mapped");
  if (expired.status === "mapped") assert.deepEqual(expired.event.payload, { status: "stale", reason: "observation_expired", transport: "coap", bindingId: "binding-coap" });
});
