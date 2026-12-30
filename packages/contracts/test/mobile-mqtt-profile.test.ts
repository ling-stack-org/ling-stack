import assert from "node:assert/strict";
import test from "node:test";

import { isMobileMqttProfileV1, isMobileTransportBindingV1 } from "../dist/index.js";

const profile = {
  schemaVersion: "1.0",
  capabilityId: "mqtt.setpoint.write",
  commandTopic: "hvac/1/set",
  stateTopic: "hvac/1/state",
  commandValuePath: "setpoint",
  stateValuePath: "setpoint",
  profileRevision: "mqtt-profile-1",
  freshnessTtlMs: 10_000,
  timeoutMs: 5_000,
} as const;

const binding = {
  transport: "lan",
  protocol: "mqtt",
  endpointRef: "mqtt://broker.example:1883",
  connectionRevision: "mqtt-connection-1",
  protocolProfile: profile,
  requiresOsPermission: false,
  requiresTargetAuthorization: true,
  networkScoped: true,
} as const;

test("Mobile MQTT profile validates command/state mapping and network binding", () => {
  assert.equal(isMobileMqttProfileV1(profile), true);
  assert.equal(isMobileTransportBindingV1(binding), true);
  assert.equal(isMobileMqttProfileV1({ ...profile, commandTopic: "hvac/+/set" }), false);
  assert.equal(isMobileMqttProfileV1({ ...profile, commandTopic: " hvac/1/set" }), false);
  assert.equal(isMobileMqttProfileV1({ ...profile, tlsCertificateSha256: "a".repeat(64) }), true);
  assert.equal(isMobileMqttProfileV1({ ...profile, tlsCertificateSha256: "A".repeat(64) }), false);
  assert.equal(isMobileMqttProfileV1({ ...profile, tlsCertificateSha256: "a".repeat(63) }), false);
  assert.equal(isMobileMqttProfileV1({ ...profile, extra: true }), false);
  assert.equal(isMobileTransportBindingV1({ ...binding, protocolProfile: undefined }), false);
  assert.equal(isMobileTransportBindingV1({ ...binding, protocol: "coap" }), false);
});
