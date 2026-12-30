import assert from "node:assert/strict";
import test from "node:test";

import {
  NativeMobileBleGattAdapter,
  MobileBleGattNativeAdapterError,
  type MobileBleGattNativeApi,
} from "../src/device/mobile-ble-gatt-native-adapter.ts";

const connection = {
  targetDeviceId: "device-1",
  endpointRef: "ble://peripheral-1",
  connectionRevision: "connection-1",
  profile: {
    schemaVersion: "1.0" as const,
    peripheralId: "peripheral-1",
    serviceUuid: "180d",
    readCharacteristicUuid: "2a37",
    writeCharacteristicUuid: "2a39",
    notifyCharacteristicUuid: "2a37",
    writeWithResponse: true,
    maxWriteBytes: 20,
    profileRevision: "profile-1",
  },
};

function api(overrides: Partial<MobileBleGattNativeApi> = {}): MobileBleGattNativeApi {
  return {
    async scan() { return JSON.stringify([{ peripheralId: "peripheral-1", name: "Heart Sensor", rssi: -40, serviceUuids: ["180d"] }]); },
    async open() { return "handle-1"; },
    async discover() { return JSON.stringify([{ uuid: "180d", characteristics: [{ uuid: "2a37", properties: ["read", "notify"] }] }]); },
    async read() { return "AQ=="; },
    async write() {},
    async subscribe() {},
    async unsubscribe() {},
    close() {},
    ...overrides,
  };
}

test("native BLE adapter parses scan and discovery results and fences the handle", async () => {
  const adapter = new NativeMobileBleGattAdapter({ api: api() });
  await assert.rejects(() => adapter.read({ ...connection, serviceUuid: "180d", characteristicUuid: "2a37" }), (error: unknown) => error instanceof MobileBleGattNativeAdapterError && error.code === "device_offline");
  assert.deepEqual(await adapter.scan("180d"), [{ peripheralId: "peripheral-1", name: "Heart Sensor", rssi: -40, serviceUuids: ["180d"] }]);
  assert.deepEqual(await adapter.connect(connection), { handle: "handle-1", connectionRevision: "connection-1", profileRevision: "profile-1" });
  assert.deepEqual(await adapter.discover(connection), [{ uuid: "180d", characteristics: [{ uuid: "2a37", properties: ["read", "notify"] }] }]);
  assert.equal(await adapter.read({ ...connection, serviceUuid: "180d", characteristicUuid: "2a37" }), "AQ==");
  await adapter.write({ ...connection, serviceUuid: "180d", characteristicUuid: "2a39", payloadBase64: "AQ==", withResponse: true });
  await adapter.disconnect(connection);
});

test("native BLE discovery helper closes its temporary handle", async () => {
  const closed: string[] = [];
  const adapter = new NativeMobileBleGattAdapter({ api: api({ close(handle) { closed.push(handle); } }) });
  assert.deepEqual(await adapter.discoverPeripheral("peripheral-1"), [{ uuid: "180d", characteristics: [{ uuid: "2a37", properties: ["read", "notify"] }] }]);
  assert.deepEqual(closed, ["handle-1"]);
});

test("native BLE discovery helper closes its temporary handle after malformed discovery", async () => {
  const closed: string[] = [];
  const adapter = new NativeMobileBleGattAdapter({
    api: api({
      async discover() { return "{}"; },
      close(handle) { closed.push(handle); },
    }),
  });
  await assert.rejects(() => adapter.discoverPeripheral("peripheral-1"), (error: unknown) => error instanceof MobileBleGattNativeAdapterError && error.code === "invalid_native_result");
  assert.deepEqual(closed, ["handle-1"]);
});

test("native BLE adapter rejects malformed native results", async () => {
  const invalidScan = new NativeMobileBleGattAdapter({ api: api({ async scan() { return "{}"; } }) });
  await assert.rejects(() => invalidScan.scan(), (error: unknown) => error instanceof MobileBleGattNativeAdapterError && error.code === "invalid_native_result");
  const invalidPayload = new NativeMobileBleGattAdapter({ api: api({ async read() { return "not-base64"; } }) });
  await invalidPayload.connect(connection);
  await assert.rejects(() => invalidPayload.read({ ...connection, serviceUuid: "180d", characteristicUuid: "2a37" }), (error: unknown) => error instanceof MobileBleGattNativeAdapterError && error.code === "invalid_native_result");
});

test("native BLE adapter validates notification events", async () => {
  let listener: ((event: unknown) => void) | undefined;
  const adapter = new NativeMobileBleGattAdapter({ api: api({ addListener(_name, callback) { listener = callback as (event: unknown) => void; return { remove() {} }; } }) });
  const notifications: unknown[] = [];
  adapter.onNotification((event) => notifications.push(event));
  listener?.({ handle: "handle-1", serviceUuid: "180d", characteristicUuid: "2a37", valueBase64: "AQ==" });
  assert.equal(notifications.length, 1);
});

test("native BLE notification calls pass the handle, GATT binding, and timeout", async () => {
  const starts: Parameters<MobileBleGattNativeApi["subscribe"]>[] = [];
  const stops: Parameters<MobileBleGattNativeApi["unsubscribe"]>[] = [];
  const adapter = new NativeMobileBleGattAdapter({
    timeoutMs: 1_500,
    api: api({
      async subscribe(...args) { starts.push(args); },
      async unsubscribe(...args) { stops.push(args); },
    }),
  });
  await adapter.connect(connection);
  const target = { ...connection, serviceUuid: "180d", characteristicUuid: "2a37" };
  await adapter.subscribe(target);
  await adapter.unsubscribe(target);
  const expected = [["handle-1", "180d", "2a37", 1_500]];
  assert.deepEqual(starts, expected);
  assert.deepEqual(stops, expected);
  await adapter.disconnect(connection);
});
