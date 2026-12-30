import assert from "node:assert/strict";
import test from "node:test";
import type { DeviceActionRequestV1 } from "@ling-stack/contracts";

import {
  MobileBleGattBridge,
  MobileBleGattBridgeError,
  MobileBleGattBridgeFactory,
  type MobileBleGattAdapter,
} from "../src/device/mobile-ble-gatt-bridge.ts";

const binding = {
  transport: "ble_gatt" as const,
  protocol: "ble_gatt" as const,
  endpointRef: "ble://peripheral-1",
  connectionRevision: "connection-1",
  protocolProfile: {
    schemaVersion: "1.0" as const,
    peripheralId: "peripheral-1",
    serviceUuid: "180d",
    readCharacteristicUuid: "2a37",
    writeCharacteristicUuid: "2a39",
    notifyCharacteristicUuid: "2a37",
    writeWithResponse: true,
    maxWriteBytes: 20,
    profileRevision: "ble-profile-1",
  },
  requiresOsPermission: true,
  requiresTargetAuthorization: true,
  networkScoped: false,
};

const readAction = {
  actionId: "action-read",
  taskId: "task-1",
  targetDeviceId: "device-1",
  capabilityId: "ble.gatt.read",
  capabilitySchemaVersion: "1.0",
  capabilitySnapshotId: binding.protocolProfile.profileRevision,
  normalizedInput: {},
  idempotencyKey: "attempt-read",
};

const writeAction = {
  actionId: "action-write",
  taskId: "task-1",
  targetDeviceId: "device-1",
  capabilityId: "ble.gatt.write",
  capabilitySchemaVersion: "1.0",
  capabilitySnapshotId: binding.protocolProfile.profileRevision,
  normalizedInput: { payloadBase64: "AQ==" },
  idempotencyKey: "attempt-write",
  expectedVerification: { valueBase64: "AQ==" },
};

function adapter(): MobileBleGattAdapter & { readonly calls: { read: number; write: number; disconnect: number } } {
  const calls = { read: 0, write: 0, subscribe: 0, unsubscribe: 0, disconnect: 0 };
  return {
    calls,
    async connect(input) {
      return { handle: "handle-1", connectionRevision: input.connectionRevision, profileRevision: input.profile.profileRevision };
    },
    async discover() {
      return [{ uuid: "180d", characteristics: [
        { uuid: "2a37", properties: ["read", "notify"] },
        { uuid: "2a39", properties: ["write"] },
      ] }];
    },
    async read() {
      calls.read += 1;
      return "AQ==";
    },
    async write() {
      calls.write += 1;
    },
    async subscribe() {
      calls.subscribe += 1;
    },
    async unsubscribe() {
      calls.unsubscribe += 1;
    },
    async disconnect() {
      calls.disconnect += 1;
    },
  };
}

test("BLE bridge delegates read/write and preserves the approved binding", async () => {
  const transport = adapter();
  const bridge = new MobileBleGattBridge({ targetDeviceId: "device-1", adapter: transport, now: () => "2026-12-01T12:00:00.000Z" });
  assert.deepEqual(await bridge.connect(binding), {
    state: "connected",
    connectionRevision: "connection-1",
    changedAt: "2026-12-01T12:00:00.000Z",
  });
  const readReceipt = await bridge.execute(readAction, binding);
  assert.equal(readReceipt.status, "completed");
  const writeReceipt = await bridge.execute(writeAction, binding);
  assert.equal(writeReceipt.status, "completed");
  assert.equal((await bridge.discover(binding)).length, 1);
  await bridge.subscribe(binding);
  await bridge.unsubscribe(binding);
  const verification = await bridge.verify(writeAction, writeReceipt, binding);
  assert.equal(verification.status, "verified");
  await bridge.disconnect(binding);
  assert.deepEqual(transport.calls, { read: 2, write: 1, subscribe: 1, unsubscribe: 1, disconnect: 1 });
});

test("BLE bridge fences target and connection revisions before invoking native code", async () => {
  const transport = adapter();
  const bridge = new MobileBleGattBridge({ targetDeviceId: "device-1", adapter: transport });
  await bridge.connect(binding);
  await assert.rejects(
    () => bridge.execute(readAction, { ...binding, connectionRevision: "connection-2" }),
    (error: unknown) => error instanceof MobileBleGattBridgeError && error.code === "target_changed",
  );
  await assert.rejects(
    () => bridge.execute({ ...readAction, targetDeviceId: "device-2" }, binding),
    (error: unknown) => error instanceof MobileBleGattBridgeError && error.code === "target_changed",
  );
  assert.equal(transport.calls.read, 0);
});

test("BLE bridge rejects malformed endpoint and unsupported capability", async () => {
  const bridge = new MobileBleGattBridge({ targetDeviceId: "device-1", adapter: adapter() });
  await assert.rejects(
    () => bridge.connect({ ...binding, endpointRef: "lan://peripheral-1" }),
    (error: unknown) => error instanceof MobileBleGattBridgeError && error.code === "invalid_binding",
  );
  await bridge.connect(binding);
  await assert.rejects(
    () => bridge.execute({ ...readAction, capabilityId: "ble.gatt.subscribe" }, binding),
    (error: unknown) => error instanceof MobileBleGattBridgeError && error.code === "unsupported_capability",
  );
  await assert.rejects(
    () => bridge.execute({ ...writeAction, normalizedInput: { payloadBase64: "AAAAAAAAAAAAAAAAAAAAAAAAAAAA" } }, binding),
    (error: unknown) => error instanceof MobileBleGattBridgeError && error.code === "invalid_binding",
  );
});

test("BLE bridge fails closed when discovery does not satisfy the approved profile", async () => {
  const empty = new MobileBleGattBridge({ targetDeviceId: "device-1", adapter: {
    ...adapter(),
    async discover() { return []; },
  } });
  await assert.rejects(
    () => empty.connect(binding),
    (error: unknown) => error instanceof MobileBleGattBridgeError && error.code === "connection_failed",
  );
  const readOnly = adapter();
  readOnly.discover = async () => [{ uuid: "180d", characteristics: [{ uuid: "2a37", properties: ["read"] }] }];
  const bridge = new MobileBleGattBridge({ targetDeviceId: "device-1", adapter: readOnly });
  await assert.rejects(
    () => bridge.connect(binding),
    (error: unknown) => error instanceof MobileBleGattBridgeError && error.code === "connection_failed",
  );
});

test("BLE factory only advertises local BLE GATT bindings", () => {
  const factory = new MobileBleGattBridgeFactory({ targetDeviceId: "device-1", adapterFactory: () => adapter() });
  assert.equal(factory.supports(binding), true);
  assert.equal(factory.supports({ ...binding, networkScoped: true }), false);
  assert.equal(factory.supports({ ...binding, protocol: "modbus_tcp" }), false);
  assert.throws(() => factory.create({ ...binding, endpointRef: "ble://other" }), MobileBleGattBridgeError);
});

test("a request cannot override the selected BLE service, characteristic or write mode", async () => {
  const transport = adapter();
  const bridge = new MobileBleGattBridge({ targetDeviceId: "device-1", adapter: transport });
  await bridge.connect(binding);
  const otherService = { ...readAction, normalizedInput: { serviceUuid: "180f" } };
  await assert.rejects(bridge.execute(otherService, binding), { code: "invalid_binding" });
  await assert.rejects(bridge.subscribe(binding, "180d", "2a19"), { code: "invalid_binding" });
  await assert.rejects(bridge.execute({ ...writeAction, normalizedInput: { ...writeAction.normalizedInput, withResponse: false } }, binding), { code: "invalid_binding" });
  await assert.rejects(bridge.execute(readAction, { ...binding, protocolProfile: { ...binding.protocolProfile, maxWriteBytes: 21 } }), { code: "target_changed" });
  assert.equal(transport.calls.write, 0);
  assert.equal(transport.calls.read, 0);
  await bridge.execute({ ...readAction, normalizedInput: { serviceUuid: "0000180D-0000-1000-8000-00805F9B34FB" } }, binding);
  assert.equal(transport.calls.read, 1);
});

test("a BLE write requires a current profile and a matching, readable verification target before dispatch", async () => {
  const transport = adapter();
  const bridge = new MobileBleGattBridge({ targetDeviceId: "device-1", adapter: transport });
  await bridge.connect(binding);
  const invalidRules: DeviceActionRequestV1["expectedVerification"][] = [
    undefined, { valueBase64: "Ag==" }, { valueBase64: "AQ==", serviceUuid: "180f" },
    { valueBase64: "AQ==", characteristicUuid: "2a39" },
  ];
  for (const expectedVerification of invalidRules) {
    await assert.rejects(bridge.execute({ ...writeAction, expectedVerification }, binding), { code: "invalid_binding" });
  }
  await assert.rejects(bridge.execute({ ...writeAction, capabilitySnapshotId: "retired" }, binding), { code: "target_changed" });
  const writeOnly = { ...binding, protocolProfile: { ...binding.protocolProfile, readCharacteristicUuid: undefined } };
  await bridge.connect(writeOnly);
  await assert.rejects(bridge.execute(writeAction, writeOnly), { code: "invalid_binding" });
  assert.equal(transport.calls.write, 0);
  assert.equal(transport.calls.read, 0);
});

test("BLE verification requires the exact completed action once, on the original connection", async () => {
  const transport = adapter();
  const bridge = new MobileBleGattBridge({ targetDeviceId: "device-1", adapter: transport });
  await bridge.connect(binding);
  const receipt = await bridge.execute(readAction, binding);
  await assert.rejects(bridge.verify({ ...readAction, taskId: "foreign" }, receipt, binding), { code: "target_changed" });
  await assert.rejects(bridge.verify(readAction, { ...receipt, status: "uncertain" }, binding), { code: "target_changed" });
  await assert.rejects(bridge.verify(readAction, { ...receipt, observationIds: ["other"] }, binding), { code: "target_changed" });
  assert.equal(transport.calls.read, 1);
  assert.equal((await bridge.verify(readAction, receipt, binding)).status, "verified");
  await assert.rejects(bridge.verify(readAction, receipt, binding), { code: "target_changed" });
  const writeReceipt = await bridge.execute(writeAction, binding);
  await bridge.disconnect(binding);
  await bridge.connect(binding);
  await assert.rejects(bridge.verify(writeAction, writeReceipt, binding), { code: "target_changed" });
  assert.equal(transport.calls.read, 2);
  assert.equal(transport.calls.write, 1);
});

test("reconnecting with the same binding invalidates readback before the new link opens", async () => {
  const transport = adapter();
  const bridge = new MobileBleGattBridge({ targetDeviceId: "device-1", adapter: transport });
  await bridge.connect(binding);
  const receipt = await bridge.execute(writeAction, binding);
  let finishRead!: (value: string) => void;
  transport.read = () => new Promise(resolve => { finishRead = resolve; });
  const verification = bridge.verify(writeAction, receipt, binding);
  const open = transport.connect;
  let resume!: () => void;
  const paused = new Promise<void>(resolve => { resume = resolve; });
  transport.connect = async input => { await paused; return open(input); };
  const reconnecting = bridge.connect(binding);
  finishRead("AQ==");
  await assert.rejects(verification, { code: "target_changed" });
  resume();
  await reconnecting;
  await assert.rejects(bridge.verify(writeAction, receipt, binding), { code: "target_changed" });
  await bridge.disconnect(binding);
});

test("BLE actions compare a fresh read of the profile state and never verify missing or changed bytes", async () => {
  for (const action of [readAction, writeAction]) {
    for (const [value, status] of [["Ag==", "failed"], ["invalid", "not_evaluable"], ["AR==", "not_evaluable"], ["", "not_evaluable"]] as const) {
      const transport = adapter();
      const reads: string[] = [];
      transport.read = async ({ serviceUuid, characteristicUuid }) => {
        reads.push(`${serviceUuid}/${characteristicUuid}`);
        return action === readAction && reads.length === 1 ? "AQ==" : value;
      };
      const bridge = new MobileBleGattBridge({ targetDeviceId: "device-1", adapter: transport });
      await bridge.connect(binding);
      const receipt = await bridge.execute(action, binding);
      const result = await bridge.verify(action, receipt, binding);
      assert.equal(result.status, status);
      assert.deepEqual(reads, action === readAction ? ["180d/2a37", "180d/2a37"] : ["180d/2a37"]);
      assert.equal(transport.calls.write, action === readAction ? 0 : 1);
    }
  }
});
