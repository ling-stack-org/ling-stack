import assert from "node:assert/strict";
import test from "node:test";

import {
  isMqttDeviceCommandBindingV1,
  isMqttDeviceCommandObservationV1,
  isMqttDeviceCommandRequestV1,
  isMqttDeviceCommandVerificationV1,
} from "../src/device-mqtt-command.ts";

const binding = {
  schemaVersion: "1.0" as const,
  bindingId: "hvac-setpoint",
  targetDeviceId: "hvac-1",
  capabilityId: "hvac.setpoint.write",
  commandTopic: "hvac/1/set",
  stateTopic: "hvac/1/state",
  commandValuePath: "setpoint",
  stateValuePath: "setpoint",
  connectionRevision: "conn-1",
  freshnessTtlMs: 10_000,
};

test("MQTT command contracts bind command and state topics", () => {
  assert.equal(isMqttDeviceCommandBindingV1(binding), true);
  assert.equal(isMqttDeviceCommandRequestV1({
    schemaVersion: "1.0", commandId: "command-1", dispatchId: "dispatch-1", bindingId: binding.bindingId,
    targetDeviceId: binding.targetDeviceId, ownerKind: "mobile", ownerId: "phone-1", connectionRevision: "conn-1",
    payload: { setpoint: 23 }, requestedAt: "2026-11-30T12:00:00.000Z", deadlineAt: "2026-11-30T12:00:10.000Z",
  }), true);
  assert.equal(isMqttDeviceCommandObservationV1({
    eventId: "event-1", targetDeviceId: "hvac-1", topic: "hvac/1/state",
    observedAt: "2026-11-30T12:00:01.000Z", receivedAt: "2026-11-30T12:00:01.100Z", payload: { setpoint: 23 },
  }), true);
  assert.equal(isMqttDeviceCommandVerificationV1({ status: "verified", eventId: "event-1", observedAt: "2026-11-30T12:00:01.000Z" }), true);
});

test("MQTT value paths allow dots and hyphens after a letter or underscore and cap the full length at 256", () => {
  for (const path of ["_", "_zone.1.temp-c", "sensor..value.", "a".repeat(256)]) {
    assert.equal(isMqttDeviceCommandBindingV1({ ...binding, commandValuePath: path, stateValuePath: path }), true);
  }
  for (const path of ["", ".sensor", "1sensor", "-sensor", "sensor/value", "sensor value", "a".repeat(257)]) {
    assert.equal(isMqttDeviceCommandBindingV1({ ...binding, commandValuePath: path }), false);
    assert.equal(isMqttDeviceCommandBindingV1({ ...binding, stateValuePath: path }), false);
  }
});

test("MQTT command contracts reject wildcard topics, stale deadlines and unknown fields", () => {
  assert.equal(isMqttDeviceCommandBindingV1({ ...binding, commandTopic: "hvac/+/set" }), false);
  assert.equal(isMqttDeviceCommandRequestV1({
    schemaVersion: "1.0", commandId: "command-1", dispatchId: "dispatch-1", bindingId: binding.bindingId,
    targetDeviceId: binding.targetDeviceId, ownerKind: "mobile", ownerId: "phone-1", connectionRevision: "conn-1",
    payload: {}, requestedAt: "2026-11-30T12:00:10.000Z", deadlineAt: "2026-11-30T12:00:00.000Z",
  }), false);
  assert.equal(isMqttDeviceCommandVerificationV1({ status: "verified", unexpected: true }), false);
  assert.equal(isMqttDeviceCommandVerificationV1({ status: "verified" }), false);
  assert.equal(isMqttDeviceCommandVerificationV1({ status: "timeout" }), false);
});
