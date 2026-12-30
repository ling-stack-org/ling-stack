import assert from "node:assert/strict";
import test from "node:test";

import { isDeviceEventTransportBindingV1, isDeviceEventTransportMessageV1 } from "../src/device-event-transport.ts";

const base = {
  schemaVersion: "1.0" as const,
  bindingId: "binding-1",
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
};

test("event transport contracts accept MQTT and CoAP bindings", () => {
  assert.equal(isDeviceEventTransportBindingV1({ ...base, transport: "mqtt", topic: "devices/1/state" }), true);
  assert.equal(isDeviceEventTransportBindingV1({ ...base, transport: "coap", resourcePath: "/sensors/temp" }), true);
});

test("event transport contracts reject cross-transport fields and invalid freshness", () => {
  assert.equal(isDeviceEventTransportBindingV1({ ...base, transport: "mqtt", topic: "devices/1/state", resourcePath: "/x" }), false);
  assert.equal(isDeviceEventTransportBindingV1({ ...base, transport: "coap", resourcePath: "sensors/temp" }), false);
  assert.equal(isDeviceEventTransportBindingV1({ ...base, transport: "mqtt", topic: "x", freshnessTtlMs: 0 }), false);
});

test("event transport messages require ordered timestamps and the right discriminator", () => {
  assert.equal(isDeviceEventTransportMessageV1({ transport: "mqtt", topic: "x", payload: { value: 1 }, observedAt: "2026-11-29T12:00:00.000Z", receivedAt: "2026-11-29T12:00:01.000Z", retained: true }), true);
  assert.equal(isDeviceEventTransportMessageV1({ transport: "coap", resourcePath: "/x", payload: "ok", observedAt: "2026-11-29T12:00:01.000Z", receivedAt: "2026-11-29T12:00:00.000Z", observeSequence: 1 }), false);
});
