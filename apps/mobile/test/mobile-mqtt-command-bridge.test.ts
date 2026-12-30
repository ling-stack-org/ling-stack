import assert from "node:assert/strict";
import test from "node:test";

import type {
  DeviceActionRequestV1,
  MobileMqttProfileV1,
  MqttDeviceCommandObservationV1,
  MobileTransportBindingV1,
} from "@ling-stack/contracts";
import {
  InMemoryMobileDeviceExecutionStorage,
  MobileDeviceExecutionError,
  MobileDeviceExecutionFacade,
} from "../src/device/mobile-device-execution.ts";
import {
  MobileMqttCommandBridge,
  MobileMqttCommandBridgeError,
  MobileMqttCommandBridgeFactory,
  type MobileMqttCommandAdapter,
} from "../src/device/mobile-mqtt-command-bridge.ts";

const profile: MobileMqttProfileV1 = {
  schemaVersion: "1.0",
  capabilityId: "mqtt.setpoint.write",
  commandTopic: "hvac/1/set",
  stateTopic: "hvac/1/state",
  commandValuePath: "setpoint",
  stateValuePath: "setpoint",
  profileRevision: "mqtt-profile-1",
  freshnessTtlMs: 10_000,
  timeoutMs: 5_000,
};

const binding: MobileTransportBindingV1 = {
  transport: "lan",
  protocol: "mqtt",
  endpointRef: "mqtt://broker.example:1883",
  connectionRevision: "mqtt-connection-1",
  protocolProfile: profile,
  requiresOsPermission: false,
  requiresTargetAuthorization: true,
  networkScoped: true,
};

const action: DeviceActionRequestV1 = {
  actionId: "mqtt-action-1",
  taskId: "mqtt-task-1",
  targetDeviceId: "hvac-1",
  capabilityId: profile.capabilityId,
  capabilitySchemaVersion: "1.0",
  capabilitySnapshotId: "mqtt-snapshot-1",
  normalizedInput: { setpoint: 23 },
  idempotencyKey: "mqtt-attempt-1",
};

function adapter(overrides: Partial<MobileMqttCommandAdapter> = {}): MobileMqttCommandAdapter & {
  readonly calls: string[];
} {
  const calls: string[] = [];
  return {
    calls,
    async connect(input) {
      calls.push(`connect:${input.ownerId}:${input.endpointRef}`);
      return { connectionRevision: input.connectionRevision, profileRevision: input.profile.profileRevision };
    },
    async publish(input) {
      calls.push(`publish:${input.topic}:${JSON.stringify(input.payload)}`);
      return { status: "published", publishedAt: "2026-12-28T12:00:00.100Z" };
    },
    async waitForObservation(input) {
      calls.push(`observe:${input.topic}:${input.afterObservedAt}`);
      return {
        eventId: "mqtt-event-1",
        targetDeviceId: input.targetDeviceId,
        topic: input.topic,
        observedAt: "2026-12-28T12:00:01.000Z",
        receivedAt: "2026-12-28T12:00:01.100Z",
        payload: { setpoint: 23 },
      } satisfies MqttDeviceCommandObservationV1;
    },
    async disconnect(input) { calls.push(`disconnect:${input.connectionRevision}`); },
    ...overrides,
  };
}

test("Mobile MQTT bridge binds owner, target and profile before publish and verifies a fresh state report", async () => {
  const native = adapter();
  const bridge = new MobileMqttCommandBridge({ ownerId: "phone-1", targetDeviceId: "hvac-1", adapter: native, now: () => "2026-12-28T12:00:00.000Z" });
  assert.deepEqual((await bridge.connect(binding)).state, "connected");
  const receipt = await bridge.execute(action, binding);
  assert.equal(receipt.status, "completed");
  assert.equal(receipt.startedAt, "2026-12-28T12:00:00.000Z");
  assert.equal(receipt.finishedAt, "2026-12-28T12:00:00.100Z");
  const verification = await bridge.verify(action, receipt, binding);
  assert.equal(verification.status, "verified");
  assert.deepEqual(native.calls, [
    "connect:phone-1:mqtt://broker.example:1883",
    "publish:hvac/1/set:{\"setpoint\":23}",
    "observe:hvac/1/state:2026-12-28T12:00:00.100Z",
  ]);
});

test("Mobile MQTT rejects pre-publish reports and preserves the original request deadline", async () => {
  let observedAt = "2026-12-28T12:00:00.050Z";
  let time = "2026-12-28T12:00:00.000Z";
  const windows: string[][] = [];
  const bridge = new MobileMqttCommandBridge({
    ownerId: "phone-1", targetDeviceId: "hvac-1", now: () => time,
    adapter: adapter({ async waitForObservation(input) {
      windows.push([input.afterObservedAt, input.deadlineAt]);
      return { eventId: "old", targetDeviceId: input.targetDeviceId, topic: input.topic,
        observedAt, receivedAt: time, payload: { setpoint: 23 } };
    } }),
  });
  await bridge.connect(binding);
  const receipt = await bridge.execute(action, binding);
  time = "2026-12-28T12:00:00.200Z";
  for (const finishedAt of [undefined, "2026-12-28T11:59:59.999Z"]) {
    assert.equal((await bridge.verify(action, { ...receipt, finishedAt }, binding)).status, "not_evaluable");
  }
  assert.equal(windows.length, 0);
  assert.equal((await bridge.verify(action, receipt, binding)).status, "failed");
  observedAt = "2026-12-28T12:00:00.100Z";
  assert.equal((await bridge.verify(action, receipt, binding)).status, "failed");
  observedAt = "2026-12-28T12:00:00.101Z";
  assert.equal((await bridge.verify(action, receipt, binding)).status, "verified");
  assert.deepEqual(windows, Array(3).fill(["2026-12-28T12:00:00.100Z", "2026-12-28T12:00:05.000Z"]));
});

test("Mobile MQTT bridge reports timeout, mismatch and stale observations without treating publish as success", async () => {
  const timeout = new MobileMqttCommandBridge({
    ownerId: "phone-1", targetDeviceId: "hvac-1", adapter: adapter({ waitForObservation: async () => undefined }),
    now: () => "2026-12-28T12:00:00.000Z",
  });
  await timeout.connect(binding);
  const receipt = await timeout.execute(action, binding);
  assert.equal((await timeout.verify(action, receipt, binding)).status, "not_evaluable");

  const mismatch = new MobileMqttCommandBridge({
    ownerId: "phone-1", targetDeviceId: "hvac-1", adapter: adapter({ waitForObservation: async (input) => ({
      eventId: "mqtt-event-mismatch", targetDeviceId: input.targetDeviceId, topic: input.topic,
      observedAt: "2026-12-28T12:00:01.000Z", receivedAt: "2026-12-28T12:00:01.100Z", payload: { setpoint: 24 },
    }) }), now: () => "2026-12-28T12:00:00.000Z",
  });
  await mismatch.connect(binding);
  const mismatchReceipt = await mismatch.execute(action, binding);
  assert.equal((await mismatch.verify(action, mismatchReceipt, binding)).status, "failed");

  const stale = new MobileMqttCommandBridge({
    ownerId: "phone-1", targetDeviceId: "hvac-1", adapter: adapter({ waitForObservation: async (input) => ({
      eventId: "mqtt-event-stale", targetDeviceId: input.targetDeviceId, topic: input.topic,
      observedAt: "2026-12-27T12:00:01.000Z", receivedAt: "2026-12-28T12:00:01.100Z", payload: { setpoint: 23 },
    }) }), now: () => "2026-12-28T12:00:00.000Z",
  });
  await stale.connect(binding);
  const staleReceipt = await stale.execute(action, binding);
  assert.equal((await stale.verify(action, staleReceipt, binding)).status, "failed");
});

test("Mobile MQTT bridge rejects credential-bearing endpoints, profile drift and foreign targets", async () => {
  const factory = new MobileMqttCommandBridgeFactory({ targetDeviceId: "hvac-1", ownerId: "phone-1", adapterFactory: () => adapter() });
  assert.equal(factory.supports(binding), true);
  assert.equal(factory.supports({ ...binding, protocolProfile: { ...profile, stateTopic: profile.commandTopic } }), false);
  assert.equal(factory.supports({ ...binding, transport: "usb_ethernet", endpointRef: "mqtt://broker.example:1883" }), true);
  assert.equal(factory.supports({ ...binding, transport: "usb_ethernet", endpointRef: "mqtts://broker.example:8883" }), false);
  assert.equal(factory.supports({
    ...binding,
    transport: "usb_ethernet",
    endpointRef: "mqtts://broker.example:8883",
    protocolProfile: { ...profile, tlsCertificateSha256: "a".repeat(64) },
  }), true);
  assert.equal(factory.supports({ ...binding, endpointRef: "mqtt://user:secret@broker.example:1883" }), false);
  assert.equal(factory.supports({ ...binding, protocolProfile: { ...profile, capabilityId: "mqtt.other.write" } }), true);
  const bridge = factory.create(binding);
  await bridge.connect(binding);
  await assert.rejects(
    () => bridge.execute({ ...action, targetDeviceId: "other-device" }, binding),
    (error: unknown) => error instanceof MobileMqttCommandBridgeError && error.code === "target_changed",
  );
  await assert.rejects(
    () => bridge.execute({ ...action, capabilityId: "mqtt.other.write" }, binding),
    (error: unknown) => error instanceof MobileMqttCommandBridgeError && error.code === "target_changed",
  );
});

test("Mobile execution requires local MQTT approval even for a custom capability name", async () => {
  const native = adapter();
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const mapped = { ...action, capabilityId: "hvac.setpoint.write" };
  const execution = new MobileDeviceExecutionFacade({
    ownerId: "phone-1", storage,
    bridgeFactory: new MobileMqttCommandBridgeFactory({
      targetDeviceId: action.targetDeviceId, ownerId: "phone-1", adapterFactory: () => native,
      now: () => "2026-12-28T12:00:00.000Z",
    }),
    now: () => "2026-12-28T12:00:00.000Z",
  });
  await execution.createTask({ taskId: action.taskId, targetDeviceId: action.targetDeviceId,
    binding: { ...binding, protocolProfile: { ...profile, capabilityId: mapped.capabilityId } } });
  await execution.authorizeTarget(action.taskId);
  await execution.connect(action.taskId);
  const dispatch = (approved: boolean) => execution.dispatch(action.taskId,
    { attemptId: mapped.idempotencyKey, action: mapped, requiresApproval: false, approved });
  for (const approved of [false, true]) await assert.rejects(dispatch(approved), { code: "permission_denied" });
  assert.equal((await storage.read(action.taskId))?.currentAttempt, undefined);
  assert.deepEqual(native.calls, ["connect:phone-1:mqtt://broker.example:1883"]);
  await execution.approveAction(action.taskId, mapped, "2026-12-28T12:10:00.000Z");
  assert.equal((await dispatch(true)).taskStatus, "verifying");
  assert.equal(native.calls.length, 2);
});

test("Mobile execution journal requires approval for MQTT commands and persists the receipt and verification", async () => {
  const native = adapter();
  const storage = new InMemoryMobileDeviceExecutionStorage();
  let time = "2026-12-28T12:00:00.000Z";
  const execution = new MobileDeviceExecutionFacade({
    ownerId: "phone-1",
    storage,
    bridgeFactory: new MobileMqttCommandBridgeFactory({ targetDeviceId: "hvac-1", ownerId: "phone-1", adapterFactory: () => native, now: () => time }),
    now: () => time,
  });
  await execution.createTask({ taskId: action.taskId, targetDeviceId: action.targetDeviceId, binding });
  await execution.authorizeTarget(action.taskId);
  await execution.connect(action.taskId);
  await assert.rejects(
    () => execution.dispatch(action.taskId, { attemptId: "mqtt-attempt-1", action, requiresApproval: false, approved: false }),
    (error: unknown) => error instanceof MobileDeviceExecutionError && error.code === "permission_denied",
  );
  await execution.approveAction(action.taskId, action, "2026-12-28T12:10:00.000Z");
  const dispatched = await execution.dispatch(action.taskId, { attemptId: "mqtt-attempt-1", action, requiresApproval: false, approved: true });
  assert.equal(dispatched.taskStatus, "verifying");
  assert.equal((await storage.read(action.taskId))?.lastReceipt?.finishedAt, "2026-12-28T12:00:00.100Z");
  time = "2026-12-28T12:00:01.200Z";
  const verified = await execution.verify(action.taskId, action);
  assert.equal(verified.taskStatus, "succeeded");
  assert.deepEqual(verified.journal.map(event => event.kind), [
    "task_created", "target_authorization_changed", "connection_changed", "connection_changed",
    "action_approved", "dispatch_intent", "action_receipt", "verification",
  ]);
});
