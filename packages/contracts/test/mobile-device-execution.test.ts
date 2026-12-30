import assert from "node:assert/strict";
import test from "node:test";

import {
  isMobileDeviceExecutionRecordV1,
  isMobileBleGattProfileV1,
  isMobileBleGattConnectionV1,
  isMobileBleGattServiceSnapshotV1,
  isMobileModbusTcpProfileV1,
  isMobileTransportBindingV1,
} from "../dist/index.js";

const protocolProfile = {
  schemaVersion: "1.0",
  host: "device-1",
  port: 502,
  unitId: 7,
  profileRevision: "profile-1",
} as const;

const binding = {
  transport: "lan",
  protocol: "modbus_tcp",
  endpointRef: "lan://device-1:502",
  connectionRevision: "connection-1",
  protocolProfile,
  requiresOsPermission: false,
  requiresTargetAuthorization: true,
  networkScoped: true,
} as const;

test("mobile transport binding accepts typed standalone paths and rejects unknown fields", () => {
  assert.equal(isMobileModbusTcpProfileV1(protocolProfile), true);
  assert.equal(isMobileModbusTcpProfileV1({ ...protocolProfile, unitId: 256 }), false);
  assert.equal(isMobileModbusTcpProfileV1({ ...protocolProfile, extra: true }), false);
  assert.equal(isMobileTransportBindingV1(binding), true);
  assert.equal(isMobileTransportBindingV1({ ...binding, extra: true }), false);
  assert.equal(isMobileTransportBindingV1({ ...binding, protocol: "shell" }), false);
  assert.equal(isMobileTransportBindingV1({ ...binding, transport: "ble_gatt", protocol: "ble_gatt", protocolProfile: {
    schemaVersion: "1.0",
    peripheralId: "ios-peripheral-1",
    serviceUuid: "180d",
    readCharacteristicUuid: "2a37",
    notifyCharacteristicUuid: "2a37",
    writeWithResponse: true,
    maxWriteBytes: 20,
    profileRevision: "ble-profile-1",
  } }), true);
  assert.equal(isMobileBleGattProfileV1({ peripheralId: "p", serviceUuid: "180d", writeWithResponse: true, maxWriteBytes: 20, profileRevision: "p" }), false);
  assert.equal(isMobileBleGattServiceSnapshotV1({ uuid: "180d", characteristics: [{ uuid: "2a37", properties: ["read", "notify"] }] }), true);
  assert.equal(isMobileBleGattServiceSnapshotV1({ uuid: "180d", characteristics: [{ uuid: "2a37", properties: ["unknown"] }] }), false);
  assert.equal(isMobileBleGattConnectionV1({ targetDeviceId: "device-1", endpointRef: "ble://p", connectionRevision: "connection-1", profile: {
    schemaVersion: "1.0", peripheralId: "p", serviceUuid: "180d", readCharacteristicUuid: "2a37", writeWithResponse: true, maxWriteBytes: 20, profileRevision: "profile-1",
  } }), true);
  assert.equal(isMobileTransportBindingV1({ ...binding, protocol: "coap" }), false);
  assert.equal(isMobileTransportBindingV1({ ...binding, protocolProfile: undefined }), false);
  assert.equal(isMobileTransportBindingV1({
    ...binding,
    protocol: "vendor",
    protocolProfile: undefined,
  }), true);
});

test("mobile execution record requires a bounded journal and typed authorization states", () => {
  const record = {
    schemaVersion: "1.0",
    taskId: "mobile-task-1",
    ownerId: "phone-1",
    targetDeviceId: "device-1",
    taskStatus: "created",
    binding,
    connection: {
      state: "disconnected",
      connectionRevision: "connection-1",
      changedAt: "2026-11-29T12:00:00.000Z",
    },
    osPermission: "granted",
    targetAuthorization: "required",
    foreground: "active",
    journal: [{
      sequence: 1,
      kind: "task_created",
      at: "2026-11-29T12:00:00.000Z",
      taskStatus: "created",
      connectionState: {
        state: "disconnected",
        connectionRevision: "connection-1",
        changedAt: "2026-11-29T12:00:00.000Z",
      },
    }],
    updatedAt: "2026-11-29T12:00:00.000Z",
  } as const;
  assert.equal(isMobileDeviceExecutionRecordV1(record), true);
  assert.equal(isMobileDeviceExecutionRecordV1({ ...record, eventGeneration: 2 }), true);
  assert.equal(isMobileDeviceExecutionRecordV1({ ...record, eventGeneration: 0 }), false);
  assert.equal(isMobileDeviceExecutionRecordV1({ ...record, foreground: "background" }), false);
  assert.equal(isMobileDeviceExecutionRecordV1({ ...record, journal: [{ ...record.journal[0], extra: true }] }), false);
});
