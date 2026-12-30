import assert from "node:assert/strict";
import test from "node:test";

import {
  InMemoryMobileDeviceExecutionStorage,
  MobileDeviceExecutionError,
} from "../src/device/mobile-device-execution.ts";
import { MobileBleGattBridge, type MobileBleGattAdapter } from "../src/device/mobile-ble-gatt-bridge.ts";
import {
  createBleGattScanner, readBleGatt, scanBleGatt, selectBleGattAttribute, selectBleGattPeripheral, writeBleGatt,
} from "../src/features/device/ble-gatt.ts";

function adapter() {
  const calls = { scan: 0, connect: 0, read: 0, write: 0, disconnect: 0 };
  const value: MobileBleGattAdapter & { readonly calls: typeof calls; scan: (serviceUuid?: string) => Promise<readonly unknown[]> } = {
    calls,
    async scan() { calls.scan++; return [{ peripheralId: "peripheral-1", serviceUuids: ["180d"] }]; },
    async connect(input) { calls.connect++; return { handle: "handle-1", connectionRevision: input.connectionRevision, profileRevision: input.profile.profileRevision }; },
    async discover() { return [{ uuid: "180d", characteristics: [{ uuid: "2a37", properties: ["read", "write"] }] }]; },
    async read() { calls.read++; return "AQ=="; },
    async write() { calls.write++; },
    async subscribe() {},
    async unsubscribe() {},
    async disconnect() { calls.disconnect++; },
  };
  return value;
}

const target = {
  peripheralId: "peripheral-1", serviceUuid: "180d", characteristicUuid: "2a37", profileRevision: "ble-profile-1",
};
const writeTarget = {
  ...target, writeCharacteristicUuid: "2a37", writeWithResponse: true, maxWriteBytes: 20,
};

function factory(targetDeviceId: string, transport: MobileBleGattAdapter) {
  const bridge = new MobileBleGattBridge({ targetDeviceId, adapter: transport, now: () => "2026-12-28T00:00:00.000Z" });
  return { supports: () => true, create: () => bridge };
}

test("BLE entry keeps permission denial in the local journal without opening native BLE", async () => {
  const transport = adapter();
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const record = await readBleGatt(target, "ble-read-denied", "phone-1", storage,
    targetDeviceId => factory(targetDeviceId, transport), async () => false);
  assert.equal(record.taskStatus, "created");
  assert.equal(record.osPermission, "denied");
  assert.equal(record.connection.state, "permission_required");
  assert.equal(transport.calls.connect, 0);
});

test("the screen scanner preserves the native receiver and does not scan before permission", async () => {
  const transport = adapter();
  transport.scan = async function (serviceUuid) {
    assert.equal(this, transport);
    this.calls.scan++;
    return [{ peripheralId: target.peripheralId, serviceUuids: [serviceUuid] }];
  };
  const scanner = createBleGattScanner(transport);
  assert.deepEqual(await scanBleGatt(scanner, async () => false, "180d"), []);
  assert.deepEqual(await scanBleGatt(scanner, async () => true, "180d"), [
    { peripheralId: target.peripheralId, serviceUuids: ["180d"] },
  ]);
  assert.equal(transport.calls.scan, 1);
});

test("selection binds one discovery snapshot, service and supported write mode at a time", () => {
  const first = { uuid: "180d", characteristics: [
    { uuid: "2a37", properties: ["read"] },
    { uuid: "2a39", properties: ["write", "write_without_response"] },
  ] } as const;
  const second = { uuid: "180f", characteristics: [
    { uuid: "2a37", properties: ["read"] }, { uuid: "2a39", properties: ["write"] },
  ] } as const;
  const initial = selectBleGattPeripheral("ble-1", [first, second]);
  const read = selectBleGattAttribute(initial, first, { uuid: "2a37", property: "read" });
  assert.equal(read.writeCharacteristicUuid, undefined);
  assert.equal(selectBleGattAttribute(read, first, { uuid: "2a37", property: "write" }), read);
  const write = selectBleGattAttribute(read, first, { uuid: "2a39", property: "write" });
  assert.equal(write.writeWithResponse, true);
  const noResponse = selectBleGattAttribute(write, first, { uuid: "2a39", property: "write_without_response" });
  assert.equal(noResponse.writeWithResponse, false);
  assert.equal(noResponse.readCharacteristicUuid, "2a37");
  const nextRead = selectBleGattAttribute(noResponse, second, { uuid: "2a37", property: "read" });
  assert.equal(nextRead.writeWithResponse, undefined);
  assert.equal(nextRead.writeCharacteristicUuid, undefined);
  const nextWrite = selectBleGattAttribute(noResponse, second, { uuid: "2a39", property: "write" });
  assert.equal(nextWrite.readCharacteristicUuid, undefined);
  assert.equal(selectBleGattAttribute(nextWrite, second, { uuid: "2a39", property: "write_without_response" }), nextWrite);
  const reselected = selectBleGattAttribute(noResponse, first);
  assert.equal(reselected.readCharacteristicUuid, undefined);
  assert.equal(reselected.writeCharacteristicUuid, undefined);
  for (const peripheralId of ["ble-1", "ble-2"]) {
    const fresh = selectBleGattPeripheral(peripheralId, [{ ...first }]);
    assert.equal(selectBleGattAttribute(fresh, first, { uuid: "2a37", property: "read" }), fresh);
    assert.equal(fresh.service, undefined);
  }
});

test("a standalone read verifies against an independent read of the selected characteristic", async () => {
  const transport = adapter();
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const record = await readBleGatt(target, "ble-read-1", "phone-1", storage,
    targetDeviceId => factory(targetDeviceId, transport), async () => true);
  assert.equal(record.taskStatus, "succeeded");
  assert.equal(record.lastVerification?.status, "verified");
  assert.notDeepEqual(record.lastVerification?.observationIds, record.lastReceipt?.observationIds);
  assert.equal(transport.calls.read, 2);
  assert.equal(transport.calls.disconnect, 1);
});

test("a write to a command characteristic uses the confirmed state characteristic for readback", async () => {
  const transport = adapter();
  const calls: string[] = [];
  transport.discover = async () => [{ uuid: "180d", characteristics: [
    { uuid: "2a37", properties: ["read"] }, { uuid: "2a39", properties: ["write_without_response"] },
  ] }];
  transport.write = async input => { calls.push(`write:${input.characteristicUuid}:${input.withResponse}`); };
  transport.read = async input => { calls.push(`read:${input.characteristicUuid}`); return "AQ=="; };
  const record = await writeBleGatt({ ...writeTarget, writeCharacteristicUuid: "2a39", writeWithResponse: false },
    "AQ==", "ble-split", "phone-1", new InMemoryMobileDeviceExecutionStorage(),
    targetDeviceId => factory(targetDeviceId, transport), async () => true, async input => {
      assert.equal(transport.calls.connect, 0);
      assert.deepEqual(input.action.expectedVerification, { serviceUuid: "180d", characteristicUuid: "2a37", valueBase64: "AQ==" });
      calls.push("confirmed");
      return true;
    });
  assert.equal(record.taskStatus, "succeeded");
  assert.deepEqual(calls, ["confirmed", "write:2a39:false", "read:2a37"]);
  assert.equal(transport.calls.disconnect, 1);
});

test("BLE entry binds a scan permission request and routes an approved write through the journal", async () => {
  const transport = adapter();
  const scans = await scanBleGatt(transport, async () => true, "180d");
  assert.equal(scans.length, 1);
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const record = await writeBleGatt(writeTarget, "AQ==", "ble-write-1", "phone-1", storage,
    targetDeviceId => factory(targetDeviceId, transport), async () => true, async input => {
      assert.equal(input.action.capabilityId, "ble.gatt.write");
      return true;
    });
  assert.equal(record.taskStatus, "succeeded");
  assert.equal(transport.calls.scan, 1);
  assert.equal(transport.calls.connect, 1);
  assert.equal(transport.calls.write, 1);
  assert.equal(transport.calls.read, 1);
  assert.equal(transport.calls.disconnect, 1);
});

test("invalid BLE payloads are rejected before requesting permission, confirming or connecting", async () => {
  const transport = adapter();
  const prompts: string[] = [];
  for (const payload of ["", "AR==", "AQ=", "A".repeat(28)]) {
    await assert.rejects(writeBleGatt(writeTarget, payload, "ble-invalid-write", "phone-1", new InMemoryMobileDeviceExecutionStorage(),
      targetDeviceId => factory(targetDeviceId, transport),
      async () => { prompts.push("permission"); return true; },
      async () => { prompts.push("confirmation"); return true; }), { code: "invalid_binding" });
  }
  assert.deepEqual(prompts, []);
  assert.equal(transport.calls.connect, 0);
  assert.equal(transport.calls.write, 0);
});

test("BLE write entry does not open native BLE when the confirmation is declined", async () => {
  const transport = adapter();
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const record = await writeBleGatt(writeTarget, "AQ==", "ble-write-declined", "phone-1", storage,
    targetDeviceId => factory(targetDeviceId, transport), async () => true, async () => false);
  assert.equal(record.taskStatus, "created");
  assert.equal(record.connection.state, "disconnected");
  assert.equal(record.targetAuthorization, "required");
  assert.equal(transport.calls.write, 0);
  assert.equal(transport.calls.connect, 0);
  assert.equal(transport.calls.disconnect, 0);
});

test("BLE entry rejects malformed native binding through the normal facade", async () => {
  const transport = adapter();
  const storage = new InMemoryMobileDeviceExecutionStorage();
  await assert.rejects(() => readBleGatt({ ...target, peripheralId: "" }, "ble-invalid", "phone-1", storage,
    targetDeviceId => factory(targetDeviceId, transport), async () => true), MobileDeviceExecutionError);
});
