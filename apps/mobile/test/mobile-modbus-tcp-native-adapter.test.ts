import assert from "node:assert/strict";
import test from "node:test";
import {
  encodeModbusTcpRequest,
  parseModbusTcpFrame,
  type DeviceActionRequestV1,
  type JsonValue,
} from "@ling-stack/contracts";
import { NativeMobileModbusTcpAdapter, type MobileTcpSocketApi } from "../src/device/mobile-modbus-tcp-native-adapter.ts";

function base64(bytes: Uint8Array): string { return Buffer.from(bytes).toString("base64"); }
function bytes(value: string): Uint8Array { return Uint8Array.from(Buffer.from(value, "base64")); }

function fakeApi(): MobileTcpSocketApi & { readonly calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async open(host, port) { calls.push(`open:${host}:${port}`); return "handle-1"; },
    async request(handle, payload, _timeoutMs, framing) {
      calls.push(`request:${handle}:${framing ?? "default"}`);
      const requestBytes = bytes(payload);
      const parsed = parseModbusTcpFrame(requestBytes);
      assert.equal(parsed.status, "frame");
      const frame = parsed.frame;
      let data: Uint8Array;
      if (frame.pdu.functionCode === 3 || frame.pdu.functionCode === 4) {
        data = Uint8Array.from([2, 0, 99]);
      } else if (frame.pdu.functionCode === 6) {
        data = frame.pdu.data;
      } else if (frame.pdu.functionCode === 16) {
        data = frame.pdu.data.slice(0, 4);
      } else {
        throw new Error("unexpected function");
      }
      const response = encodeModbusTcpRequest({
        transactionId: frame.transactionId,
        unitId: frame.unitId,
        functionCode: frame.pdu.functionCode,
        data,
      });
      return base64(response);
    },
    async close(handle) { calls.push(`close:${handle}`); },
  };
}

const connection = {
  transport: "lan" as const,
  targetDeviceId: "device-1",
  endpointRef: "lan://device.example:502",
  connectionRevision: "connection-1",
  host: "device.example",
  port: 502,
  unitId: 7,
  profileRevision: "profile-1",
};

function action(capabilityId: string, normalizedInput: { readonly [key: string]: JsonValue }): DeviceActionRequestV1 {
  return {
    actionId: `action-${capabilityId}`,
    taskId: "task-1",
    targetDeviceId: "device-1",
    capabilityId,
    capabilitySchemaVersion: "1.0",
    capabilitySnapshotId: "snapshot-1",
    normalizedInput,
    idempotencyKey: `attempt-${capabilityId}`,
  } as const;
}

test("native mobile Modbus adapter performs a read over the platform TCP API", async () => {
  const api = fakeApi();
  const adapter = new NativeMobileModbusTcpAdapter({ api, now: () => "2026-11-30T17:00:00.000Z" });
  assert.deepEqual(await adapter.connect(connection), { connectionRevision: "connection-1", profileRevision: "profile-1" });
  const receipt = await adapter.execute({
    ...connection,
    action: action("modbus.read_holding_registers", { transactionId: 1, address: 0, quantity: 1 }),
  });
  assert.equal(receipt.status, "completed");
  assert.equal(receipt.observationIds.length, 1);
  await adapter.disconnect(connection);
  assert.deepEqual(api.calls, ["open:device.example:502", "request:handle-1:modbus_tcp", "close:handle-1"]);
});

test("native mobile Modbus adapter uses the wired socket API for USB Ethernet", async () => {
  const calls: string[] = [];
  const api: MobileTcpSocketApi = {
    async open() { throw new Error("LAN socket must not be selected"); },
    async openWired(host, port) { calls.push(`${host}:${port}`); return "wired-handle"; },
    async request() { return base64(encodeModbusTcpRequest({ transactionId: 1, unitId: 7, functionCode: 3, data: Uint8Array.of(2, 0, 99) })); },
    async close() {},
  };
  const adapter = new NativeMobileModbusTcpAdapter({ api });
  const wired = { ...connection, transport: "usb_ethernet" as const, endpointRef: "usb-ethernet://device.example:502" };
  await adapter.connect(wired);
  assert.deepEqual(calls, ["device.example:502"]);
  await adapter.disconnect(wired);
});

test("native mobile Modbus adapter fails closed when USB Ethernet is unavailable", async () => {
  const adapter = new NativeMobileModbusTcpAdapter({ api: { open: async () => "lan-handle", request: async () => "", close: async () => {} } });
  await assert.rejects(() => adapter.connect({ ...connection, transport: "usb_ethernet", endpointRef: "usb-ethernet://device.example:502" }), /USB Ethernet native TCP transport is unavailable/);
});

test("native mobile Modbus adapter verifies a write with a fresh readback", async () => {
  const api = fakeApi();
  const adapter = new NativeMobileModbusTcpAdapter({ api, now: () => "2026-11-30T17:00:00.000Z" });
  await adapter.connect(connection);
  const write = action("modbus.write_single_register", { transactionId: 1, address: 0, value: 99 });
  const receipt = await adapter.execute({ ...connection, action: write });
  assert.equal(receipt.status, "completed");
  const verification = await adapter.verify({ ...connection, action: write, receipt });
  assert.equal(verification.status, "verified");
  assert.deepEqual(verification.rule, { address: 0, values: [99] });
});

test("native mobile Modbus adapter keeps transport failures out of a false success receipt", async () => {
  const adapter = new NativeMobileModbusTcpAdapter({
    api: {
      async open() { return "handle-1"; },
      async request() { throw new Error("tcp_response_timeout"); },
      async close() {},
    },
  });
  await adapter.connect(connection);
  await assert.rejects(
    () => adapter.execute({ ...connection, action: action("modbus.write_single_register", { transactionId: 1, address: 0, value: 99 }) }),
    /tcp_response_timeout/,
  );
});


test("readback preserves register table and unit and returns the latest observation", async () => {
  for (const [capability, functionCode] of [["modbus.read_holding_registers", 3], ["modbus.read_input_registers", 4]] as const) {
    const api = fakeApi();
    const adapter = new NativeMobileModbusTcpAdapter({ api });
    await adapter.connect(connection);
    const read = action(capability, { transactionId: 65_535, address: 123, quantity: 1 });
    const receipt = await adapter.execute({ ...connection, action: read });
    const evidence = await adapter.verify({ ...connection, action: read, receipt });
    assert.equal(evidence.status, "verified");
    assert.deepEqual(evidence.rule, { address: 123, unitId: 7, functionCode, values: [99] });
    assert.notDeepEqual(evidence.observationIds, receipt.observationIds);
    assert.equal((await adapter.verify({ ...connection, action: { ...read, expectedVerification: { limit: 100 } }, receipt })).status, "not_evaluable");
  }
});

test("a request cannot select a different Unit Identifier on the bound socket", async () => {
  const api = fakeApi();
  const adapter = new NativeMobileModbusTcpAdapter({ api });
  await adapter.connect(connection);
  await assert.rejects(adapter.execute({ ...connection, action: action("modbus.write_single_register", {
    unitId: 8, transactionId: 1, address: 1, value: 1,
  }) }), /Unit Identifier/);
  assert.equal(api.calls.length, 1);
});

test("an unconfirmed write response leaves the device outcome uncertain", async () => {
  const api = fakeApi();
  const adapter = new NativeMobileModbusTcpAdapter({ api: { ...api, async request() {
    return base64(encodeModbusTcpRequest({ transactionId: 9, unitId: 7, functionCode: 6, data: Uint8Array.of(0, 0, 0, 99) }));
  } } });
  await adapter.connect(connection);
  const write = action("modbus.write_single_register", { transactionId: 1, address: 0, value: 99 });
  assert.equal((await adapter.execute({ ...connection, action: write })).status, "uncertain");
});
