import assert from "node:assert/strict";
import test from "node:test";
import {
  MobileModbusTcpBridge,
  MobileModbusTcpBridgeError,
  MobileModbusTcpBridgeFactory,
  type MobileModbusTcpAdapter,
} from "../src/device/mobile-modbus-tcp-bridge.ts";

const binding = {
  transport: "lan" as const,
  protocol: "modbus_tcp" as const,
  endpointRef: "lan://device.example:502",
  connectionRevision: "connection-1",
  protocolProfile: {
    schemaVersion: "1.0" as const,
    host: "device.example",
    port: 502,
    unitId: 7,
    profileRevision: "profile-1",
  },
  requiresOsPermission: false,
  requiresTargetAuthorization: true,
  networkScoped: true,
};

const action = {
  actionId: "action-1",
  taskId: "task-1",
  targetDeviceId: "device-1",
  capabilityId: "modbus.read_holding_registers",
  capabilitySchemaVersion: "1.0",
  capabilitySnapshotId: "snapshot-1",
  normalizedInput: { address: 1, quantity: 1 },
  idempotencyKey: "attempt-1",
};

function adapter(overrides: Partial<MobileModbusTcpAdapter> = {}): MobileModbusTcpAdapter & {
  readonly calls: { readonly execute: number; readonly verify: number; readonly disconnect: number };
} {
  const calls = { execute: 0, verify: 0, disconnect: 0 };
  return {
    calls,
    async connect(input) {
      return { connectionRevision: input.connectionRevision, profileRevision: input.profileRevision };
    },
    async execute(input) {
      calls.execute += 1;
      return {
        actionId: input.action.actionId,
        status: "completed",
        startedAt: "2026-11-30T15:00:00.000Z",
        finishedAt: "2026-11-30T15:00:01.000Z",
        observationIds: ["observation-1"],
      };
    },
    async verify(input) {
      calls.verify += 1;
      return {
        actionId: input.action.actionId,
        status: "verified",
        rule: { values: [42] },
        observationIds: ["observation-2"],
        checkedAt: "2026-11-30T15:00:02.000Z",
      };
    },
    async disconnect() { calls.disconnect += 1; },
    ...overrides,
  };
}

test("mobile Modbus bridge delegates typed operations and preserves the approved binding", async () => {
  const transport = adapter();
  const bridge = new MobileModbusTcpBridge({ targetDeviceId: "device-1", adapter: transport, now: () => "2026-11-30T15:00:00.000Z" });
  assert.deepEqual(await bridge.connect(binding), {
    state: "connected",
    connectionRevision: "connection-1",
    changedAt: "2026-11-30T15:00:00.000Z",
  });
  const receipt = await bridge.execute(action, binding);
  assert.equal(receipt.status, "completed");
  const verification = await bridge.verify(action, receipt, binding);
  assert.equal(verification.status, "verified");
  await bridge.disconnect(binding);
  assert.deepEqual(transport.calls, { execute: 1, verify: 1, disconnect: 1 });
});

test("mobile Modbus bridge fences target and connection revisions before invoking native code", async () => {
  const transport = adapter();
  const bridge = new MobileModbusTcpBridge({ targetDeviceId: "device-1", adapter: transport });
  await bridge.connect(binding);
  await assert.rejects(
    () => bridge.execute(action, { ...binding, connectionRevision: "connection-2" }),
    (error: unknown) => error instanceof MobileModbusTcpBridgeError && error.code === "target_changed",
  );
  await assert.rejects(
    () => bridge.execute({ ...action, targetDeviceId: "device-2" }, binding),
    (error: unknown) => error instanceof MobileModbusTcpBridgeError && error.code === "target_changed",
  );
  assert.equal(transport.calls.execute, 0);
});

test("mobile Modbus bridge rejects malformed endpoints and invalid adapter results", async () => {
  const bridge = new MobileModbusTcpBridge({ targetDeviceId: "device-1", adapter: adapter() });
  await assert.rejects(
    () => bridge.connect({ ...binding, endpointRef: "lan://user:password@device.example:502" }),
    (error: unknown) => error instanceof MobileModbusTcpBridgeError && error.code === "invalid_binding",
  );
  await assert.rejects(
    () => bridge.connect({ ...binding, transport: "usb_ethernet", endpointRef: "lan://device.example:502" }),
    (error: unknown) => error instanceof MobileModbusTcpBridgeError && error.code === "invalid_binding",
  );
  await assert.rejects(
    () => bridge.connect({ ...binding, protocolProfile: { ...binding.protocolProfile, host: "other.example" } }),
    (error: unknown) => error instanceof MobileModbusTcpBridgeError && error.code === "invalid_binding",
  );
  const mismatchedProfile = adapter({
    async connect(input) {
      return { connectionRevision: input.connectionRevision, profileRevision: "profile-other" };
    },
  });
  const mismatchedBridge = new MobileModbusTcpBridge({ targetDeviceId: "device-1", adapter: mismatchedProfile });
  await assert.rejects(
    () => mismatchedBridge.connect(binding),
    (error: unknown) => error instanceof MobileModbusTcpBridgeError && error.code === "target_changed",
  );
  const invalid = adapter({
    async execute(input) {
      return { actionId: `${input.action.actionId}-other`, status: "completed", startedAt: "2026-11-30T15:00:00.000Z", observationIds: [] };
    },
  });
  const invalidBridge = new MobileModbusTcpBridge({ targetDeviceId: "device-1", adapter: invalid });
  await invalidBridge.connect(binding);
  await assert.rejects(
    () => invalidBridge.execute(action, binding),
    (error: unknown) => error instanceof MobileModbusTcpBridgeError && error.code === "connection_failed",
  );
});

test("mobile Modbus factory only advertises LAN and USB Ethernet Modbus bindings", () => {
  const factory = new MobileModbusTcpBridgeFactory({ targetDeviceId: "device-1", adapterFactory: () => adapter() });
  assert.equal(factory.supports(binding), true);
  assert.equal(factory.supports({ ...binding, protocol: "coap" }), false);
  assert.equal(factory.supports({ ...binding, transport: "ble_gatt" }), false);
  assert.equal(factory.supports({ ...binding, endpointRef: "lan://device.example/path" }), false);
  assert.throws(() => factory.create({ ...binding, protocol: "coap" }), MobileModbusTcpBridgeError);
});
