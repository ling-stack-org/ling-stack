import assert from "node:assert/strict";
import test from "node:test";

import type { MqttDeviceCommandBindingV1 } from "@ling-stack/contracts";
import {
  DeviceCapabilityBroker,
  SqliteDeviceSupportStore,
  type MqttDeviceCommandObservationSourceV1,
  type MqttDeviceCommandPublisherV1,
} from "@ling-stack/core";
import { MqttDeviceCommandRuntime } from "../dist/index.js";

function target(targetDeviceId: string, ownerId: string) {
  const binding: MqttDeviceCommandBindingV1 = {
    schemaVersion: "1.0",
    bindingId: `${targetDeviceId}-binding`,
    targetDeviceId,
    capabilityId: `${targetDeviceId}.set`,
    commandTopic: `devices/${targetDeviceId}/set`,
    stateTopic: `devices/${targetDeviceId}/state`,
    commandValuePath: "state",
    stateValuePath: "state",
    connectionRevision: `${targetDeviceId}-connection-1`,
    freshnessTtlMs: 30_000,
  };
  const publisher: MqttDeviceCommandPublisherV1 = {
    async publish() {
      return { status: "published" as const, publishedAt: "2026-12-28T12:00:00.000Z" };
    },
  };
  const observations: MqttDeviceCommandObservationSourceV1 = {
    async waitForObservation() {
      return undefined;
    },
  };
  return { ownerId, binding, publisher, observations };
}

test("MQTT runtime registers every configured target with distinct catalog identities", async () => {
  const runtime = new MqttDeviceCommandRuntime({
    targets: [target("mqtt-device-a", "owner-a"), target("mqtt-device-b", "owner-b")],
  });
  const store = new SqliteDeviceSupportStore();
  try {
    const broker = new DeviceCapabilityBroker({ store, now: () => "2026-12-28T12:00:00.000Z" });
    await runtime.registerWithBroker(broker);

    assert.deepEqual(
      broker.adapters.list().map(adapter => adapter.manifest.adapterId),
      ["mqtt-device-command:mqtt-device-a", "mqtt-device-command:mqtt-device-b"],
    );
    for (const [deviceId, ownerId] of [["mqtt-device-a", "owner-a"], ["mqtt-device-b", "owner-b"]] as const) {
      const profile = store.getDevice(deviceId);
      assert.equal(profile?.device.id, deviceId);
      assert.equal(profile?.device.ownerScope, ownerId);
      assert.equal(profile?.adapterId, `mqtt-device-command:${deviceId}`);
      assert.equal(store.getLatestCapabilitySnapshot(deviceId)?.capabilities[0]?.id, `${deviceId}.set`);
    }
  } finally {
    runtime.close();
    store.close();
  }
});
