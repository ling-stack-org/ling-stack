import assert from "node:assert/strict";
import test from "node:test";

import type { MqttDeviceCommandObservationSourceV1, MqttDeviceCommandPublisherV1 } from "@ling-stack/core";
import { createDaemonServer, MqttDeviceCommandRuntime } from "../dist/index.js";

const binding = {
  schemaVersion: "1.0" as const,
  bindingId: "mqtt-binding-1",
  targetDeviceId: "mqtt-device-1",
  capabilityId: "mqtt.light.set",
  commandTopic: "devices/light/set",
  stateTopic: "devices/light/state",
  commandValuePath: "state",
  stateValuePath: "state",
  connectionRevision: "connection-1",
  freshnessTtlMs: 30_000,
};

function runtime(options: { readonly observation?: "matching" | "timeout" } = {}): MqttDeviceCommandRuntime {
  const publisher: MqttDeviceCommandPublisherV1 = {
    async publish(topic, payload) {
      assert.equal(topic, binding.commandTopic);
      assert.deepEqual(payload, { state: "on" });
      return { status: "published", publishedAt: "2026-12-28T12:00:01.000Z" };
    },
  };
  const observations: MqttDeviceCommandObservationSourceV1 = {
    async waitForObservation(input) {
      assert.equal(input.targetDeviceId, binding.targetDeviceId);
      if (options.observation === "timeout") return undefined;
      return {
        eventId: "mqtt-event-1",
        targetDeviceId: binding.targetDeviceId,
        topic: binding.stateTopic,
        observedAt: "2026-12-28T12:00:02.000Z",
        receivedAt: "2026-12-28T12:00:02.100Z",
        payload: { state: "on" },
      };
    },
  };
  return new MqttDeviceCommandRuntime({ targets: [{ ownerId: "owner-1", binding, publisher, observations }] });
}

async function start(runtimeInstance: MqttDeviceCommandRuntime) {
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, authToken: "mqtt-route-token" }, { mqttDeviceCommandRuntime: runtimeInstance });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  return { daemon, base: `http://127.0.0.1:${address.port}` };
}

function commandBody(overrides: Record<string, unknown> = {}) {
  return {
    commandId: "command-1",
    dispatchId: "dispatch-1",
    ownerId: "owner-1",
    capabilityId: binding.capabilityId,
    connectionRevision: binding.connectionRevision,
    payload: { state: "on" },
    requestedAt: "2026-12-28T12:00:00.000Z",
    deadlineAt: "2026-12-28T12:00:10.000Z",
    ...overrides,
  };
}

test("MQTT command route binds owner, target, capability and connection revision", async t => {
  const daemon = await start(runtime());
  t.after(async () => await daemon.daemon.stop());
  const response = await fetch(`${daemon.base}/device-support/mqtt/targets/${binding.targetDeviceId}/command`, {
    method: "POST",
    headers: { authorization: "Bearer mqtt-route-token", "content-type": "application/json" },
    body: JSON.stringify(commandBody()),
  });
  assert.equal(response.status, 200);
  const body = await response.json() as { verification: { status: string; eventId: string }; receipt: { status: string } };
  assert.equal(body.receipt.status, "published");
  assert.equal(body.verification.status, "verified");
  assert.equal(body.verification.eventId, "mqtt-event-1");
});

test("MQTT command route returns timeout after a publish without fresh state", async t => {
  const daemon = await start(runtime({ observation: "timeout" }));
  t.after(async () => await daemon.daemon.stop());
  const response = await fetch(`${daemon.base}/device-support/mqtt/targets/${binding.targetDeviceId}/command`, {
    method: "POST",
    headers: { authorization: "Bearer mqtt-route-token", "content-type": "application/json" },
    body: JSON.stringify(commandBody()),
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json() as { verification: { status: string } }).verification.status, "timeout");
});

test("MQTT command route rejects owner and connection drift before publish", async t => {
  const daemon = await start(runtime());
  t.after(async () => await daemon.daemon.stop());
  const owner = await fetch(`${daemon.base}/device-support/mqtt/targets/${binding.targetDeviceId}/command`, {
    method: "POST",
    headers: { authorization: "Bearer mqtt-route-token", "content-type": "application/json" },
    body: JSON.stringify(commandBody({ ownerId: "owner-2" })),
  });
  assert.equal(owner.status, 403);
  const revision = await fetch(`${daemon.base}/device-support/mqtt/targets/${binding.targetDeviceId}/command`, {
    method: "POST",
    headers: { authorization: "Bearer mqtt-route-token", "content-type": "application/json" },
    body: JSON.stringify(commandBody({ connectionRevision: "stale" })),
  });
  assert.equal(revision.status, 409);
});
