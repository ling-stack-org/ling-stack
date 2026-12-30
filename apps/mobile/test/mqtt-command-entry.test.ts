import assert from "node:assert/strict";
import test from "node:test";

import type { MobileMqttCommandAdapter } from "../src/device/mobile-mqtt-command-bridge.ts";
import { MobileMqttCommandBridgeFactory } from "../src/device/mobile-mqtt-command-bridge.ts";
import { InMemoryMobileDeviceExecutionStorage } from "../src/device/mobile-device-execution.ts";
import { executeMqttCommand, mqttCommandTarget, parseMqttJsonValue, setMqttJsonPath } from "../src/features/device/mqtt-command.ts";

function adapter(calls: string[], onPublish: () => void = () => {}): MobileMqttCommandAdapter {
  return {
    async connect(input) { calls.push(`connect:${input.endpointRef}`); return { connectionRevision: input.connectionRevision, profileRevision: input.profile.profileRevision }; },
    async publish(input) { calls.push(`publish:${input.topic}`); onPublish(); return { status: "published", publishedAt: "2026-12-30T00:00:00.100Z" }; },
    async waitForObservation(input) { calls.push(`observe:${input.topic}`); return { eventId: "event-1", targetDeviceId: input.targetDeviceId, topic: input.topic, observedAt: "2026-12-30T00:00:00.200Z", receivedAt: "2026-12-30T00:00:00.300Z", payload: { setpoint: 23 } }; },
    async disconnect() { calls.push("disconnect"); },
  };
}

const target = {
  transport: "lan" as const,
  host: "broker.example",
  port: 1883,
  capabilityId: "mqtt.setpoint.write",
  commandTopic: "hvac/1/set",
  stateTopic: "hvac/1/state",
  commandValuePath: "setpoint",
  stateValuePath: "setpoint",
  freshnessTtlMs: 10_000,
  timeoutMs: 5_000,
};

function factory(targetDeviceId: string, ownerId: string, calls: string[], onPublish?: () => void, now?: () => string) {
  return new MobileMqttCommandBridgeFactory({ targetDeviceId, ownerId, adapterFactory: () => adapter(calls, onPublish), now: now ?? (() => "2026-12-30T00:00:00.000Z") });
}

test("MQTT entry validates JSON values and creates a nested command payload", () => {
  assert.deepEqual(parseMqttJsonValue("23"), 23);
  assert.deepEqual(parseMqttJsonValue("true"), true);
  assert.deepEqual(setMqttJsonPath("setpoint.value", 23), { setpoint: { value: 23 } });
  assert.throws(() => parseMqttJsonValue("not-json"), /合法 JSON/u);
  assert.throws(() => mqttCommandTarget({ ...target, commandTopic: "hvac/#" }), /topic/u);
  assert.throws(() => mqttCommandTarget({ ...target, host: "user@broker.example" }), /主机/u);
  assert.throws(() => mqttCommandTarget({ ...target, stateTopic: ` ${target.commandTopic}` }), /不同的 topic/u);
  assert.throws(() => mqttCommandTarget({ ...target, tlsCertificateSha256: "A".repeat(64) }), /小写十六进制/u);
  assert.equal(mqttCommandTarget({ ...target, tlsCertificateSha256: "a".repeat(64) }).tlsCertificateSha256, "a".repeat(64));
});

test("MQTT entry keeps TLS profile data on the approved target", async () => {
  const calls: string[] = [];
  const storage = new InMemoryMobileDeviceExecutionStorage();
  await executeMqttCommand({ ...target, tlsCertificateSha256: "a".repeat(64) }, 23, "mqtt-tls", "phone-1", storage,
    (targetDeviceId, ownerId) => factory(targetDeviceId, ownerId, calls), async () => false, () => "2026-12-30T00:00:00.000Z");
  assert.deepEqual(calls, []);
  assert.equal((await storage.read("mqtt-tls"))?.binding.endpointRef, "mqtts://broker.example:1883");
});

test("MQTT entry keeps a declined command local and never opens the adapter", async () => {
  const calls: string[] = [];
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const record = await executeMqttCommand(target, 23, "mqtt-declined", "phone-1", storage,
    (targetDeviceId, ownerId) => factory(targetDeviceId, ownerId, calls), async () => false, () => "2026-12-30T00:00:00.000Z");
  assert.equal(record.taskStatus, "created");
  assert.equal(record.targetAuthorization, "required");
  assert.deepEqual(calls, []);
});

test("MQTT entry requires confirmation then persists publish and verification", async () => {
  const calls: string[] = [];
  let published = false;
  const now = () => published ? "2026-12-30T00:00:00.400Z" : "2026-12-30T00:00:00.000Z";
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const record = await executeMqttCommand(target, 23, "mqtt-approved", "phone-1", storage,
    (targetDeviceId, ownerId, currentNow) => factory(targetDeviceId, ownerId, calls, () => { published = true; }, currentNow ?? now), async input => {
      assert.equal(input.action.capabilityId, "mqtt.setpoint.write");
      assert.deepEqual(input.value, 23);
      return true;
    }, now);
  assert.equal(record.taskStatus, "succeeded");
  assert.deepEqual(calls, ["connect:mqtt://broker.example:1883", "publish:hvac/1/set", "observe:hvac/1/state", "disconnect"]);
  assert.equal((await storage.read("mqtt-approved"))?.taskStatus, "succeeded");
});
