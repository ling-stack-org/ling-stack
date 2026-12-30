import assert from "node:assert/strict";
import test from "node:test";

import type { DeviceActionRequestV1, MqttDeviceCommandBindingV1 } from "@ling-stack/contracts";
import {
  DeviceCapabilityBroker,
  MqttDeviceCommandAdapter,
  SqliteDeviceSupportStore,
  digestRequest,
} from "../dist/index.js";

const now = "2026-11-30T12:00:00.000Z";
const binding: MqttDeviceCommandBindingV1 = {
  schemaVersion: "1.0",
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

function adapter(observation: () => Promise<unknown>) {
  const published: unknown[] = [];
  const instance = new MqttDeviceCommandAdapter({
    ownerId: "daemon-1",
    binding,
    now: () => now,
    publisher: {
      async publish(topic, payload) {
        assert.equal(topic, binding.commandTopic);
        published.push(payload);
        return { status: "published", publishedAt: now };
      },
    },
    observations: { waitForObservation: observation as never },
  });
  return { instance, published };
}

function request(snapshotId = "snapshot-1"): DeviceActionRequestV1 {
  return {
    actionId: "action-1",
    taskId: "task-1",
    targetDeviceId: binding.targetDeviceId,
    capabilityId: binding.capabilityId,
    capabilitySchemaVersion: "1.0",
    capabilitySnapshotId: snapshotId,
    normalizedInput: { setpoint: 23 },
    idempotencyKey: "task-1:action-1",
  };
}

test("MQTT command adapter registers a credential-free profile and catalog capability", async () => {
  const { instance } = adapter(async () => ({
    eventId: "event-1",
    targetDeviceId: binding.targetDeviceId,
    topic: binding.stateTopic,
    observedAt: "2026-11-30T12:00:01.000Z",
    receivedAt: "2026-11-30T12:00:01.100Z",
    payload: { setpoint: 23 },
  }));
  const store = new SqliteDeviceSupportStore();
  try {
    const broker = new DeviceCapabilityBroker({ store, now: () => now });
    broker.registerAdapter(instance);
    const profile = await broker.discover(instance.manifest.adapterId, {
      ownerId: "daemon-1",
      connectionRef: "mqtt-target:hvac-1",
    });
    assert.equal(profile.adapterId, "mqtt-device-command");
    assert.deepEqual(profile.connectionRefs, ["mqtt-target:hvac-1"]);
    assert.equal(profile.device.ownerScope, "daemon-1");
    assert.equal(instance.manifest.capabilities[0]?.id, binding.capabilityId);
    const snapshot = store.getLatestCapabilitySnapshot(binding.targetDeviceId);
    assert.equal(snapshot?.capabilities[0]?.id, binding.capabilityId);
    assert.equal(JSON.stringify(profile).includes("password"), false);
  } finally {
    store.close();
  }
});

test("MQTT catalog rejects credential-bearing connection references", () => {
  assert.throws(() => new MqttDeviceCommandAdapter({
    ownerId: "daemon-1",
    binding,
    connectionRef: "mqtt://user:secret@broker.example:1883",
    publisher: { async publish() { return { status: "published", publishedAt: now }; } },
    observations: { async waitForObservation() { return undefined; } },
  }), /must not carry credentials/);
});

test("MQTT catalog execution publishes once and verifies fresh state", async () => {
  const { instance, published } = adapter(async () => ({
    eventId: "event-1",
    targetDeviceId: binding.targetDeviceId,
    topic: binding.stateTopic,
    observedAt: "2026-11-30T12:00:01.000Z",
    receivedAt: "2026-11-30T12:00:01.100Z",
    payload: { setpoint: 23 },
  }));
  const store = new SqliteDeviceSupportStore();
  try {
    const broker = new DeviceCapabilityBroker({ store, now: () => now });
    broker.registerAdapter(instance);
    const profile = await broker.discover(instance.manifest.adapterId, { ownerId: "daemon-1", connectionRef: "mqtt-target:hvac-1" });
    const snapshot = store.getLatestCapabilitySnapshot(profile.device.id)!;
    store.createTask({ id: "task-1", ownerKind: "daemon", ownerId: "daemon-1", targetDeviceIds: [profile.device.id], capabilitySnapshotIds: [snapshot.snapshotId], status: "planning", createdAt: now, updatedAt: now }, now);
    const base = request(snapshot.snapshotId);
    const result = await broker.execute({
      ...base,
      approvalId: "approval-1",
      approval: {
        approvalId: "approval-1",
        taskId: base.taskId,
        actionId: base.actionId,
        targetDeviceId: base.targetDeviceId,
        capabilitySnapshotId: base.capabilitySnapshotId,
        connectionRevision: snapshot.connectionRevision,
        policyRevision: broker.policyRevision,
        normalizedInputDigest: digestRequest(base),
        expiresAt: "2026-11-30T12:00:10.000Z",
      },
    });
    assert.equal(result.attempt.status, "completed");
    assert.equal(result.attempt.verification?.status, "verified");
    assert.equal(store.getTask("task-1")?.status, "succeeded");
    assert.deepEqual(published, [{ setpoint: 23 }]);
  } finally {
    store.close();
  }
});

test("MQTT catalog keeps timeout and mismatch out of success", async () => {
  for (const [label, observation, expectedAttemptStatus, expectedVerificationStatus, expectedTaskStatus] of [
    ["timeout", async () => undefined, "unknown", "not_evaluable", "unknown"],
    ["mismatch", async () => ({
      eventId: "event-2", targetDeviceId: binding.targetDeviceId, topic: binding.stateTopic,
      observedAt: "2026-11-30T12:00:01.000Z", receivedAt: "2026-11-30T12:00:01.100Z", payload: { setpoint: 24 },
    }), "completed", "failed", "failed"],
    ["stale", async () => ({
      eventId: "event-3", targetDeviceId: binding.targetDeviceId, topic: binding.stateTopic,
      observedAt: "2026-11-30T12:00:01.000Z", receivedAt: "2026-11-30T12:00:20.000Z", payload: { setpoint: 23 },
    }), "unknown", "not_evaluable", "unknown"],
  ] as const) {
    const { instance } = adapter(observation);
    const store = new SqliteDeviceSupportStore();
    try {
      const broker = new DeviceCapabilityBroker({ store, now: () => now });
      broker.registerAdapter(instance);
      const profile = await broker.discover(instance.manifest.adapterId, { ownerId: "daemon-1", connectionRef: "mqtt-target:hvac-1" });
      const snapshot = store.getLatestCapabilitySnapshot(profile.device.id)!;
      store.createTask({ id: "task-1", ownerKind: "daemon", ownerId: "daemon-1", targetDeviceIds: [profile.device.id], capabilitySnapshotIds: [snapshot.snapshotId], status: "planning", createdAt: now, updatedAt: now }, now);
      const base = request(snapshot.snapshotId);
      const result = await broker.execute({ ...base, approvalId: "approval-1", approval: {
        approvalId: "approval-1", taskId: base.taskId, actionId: base.actionId, targetDeviceId: base.targetDeviceId,
        capabilitySnapshotId: base.capabilitySnapshotId, connectionRevision: snapshot.connectionRevision,
        policyRevision: broker.policyRevision, normalizedInputDigest: digestRequest(base), expiresAt: "2026-11-30T12:00:10.000Z",
      } });
      assert.equal(result.attempt.status, expectedAttemptStatus, label);
      assert.equal(result.attempt.verification?.status, expectedVerificationStatus, label);
      assert.equal(store.getTask("task-1")?.status, expectedTaskStatus, label);
    } finally {
      store.close();
    }
  }
});
