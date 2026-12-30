import assert from "node:assert/strict";
import test from "node:test";

import type {
  DeviceActionRequestV1,
  DeviceActionResultV1,
  DeviceVerificationResultV1,
  MobileBacnetIpProfileV1,
  MobileCoapProfileV1,
  MobileTransportBindingV1,
} from "@ling-stack/contracts";
import {
  InMemoryMobileDeviceExecutionStorage,
  MobileDeviceExecutionError,
  MobileDeviceExecutionFacade,
} from "../src/device/mobile-device-execution.ts";
import {
  MobileBacnetCoapBridgeError,
  MobileBacnetCoapBridgeFactory,
  type MobileBacnetCoapAdapter,
} from "../src/device/mobile-bacnet-coap-bridge.ts";
import { readUdpResource } from "../src/features/device/udp-read.ts";

const bacnetProfile: MobileBacnetIpProfileV1 = {
  schemaVersion: "1.0", host: "192.0.2.40", port: 47808,
  invokeId: 7, objectType: 2, objectInstance: 1, propertyId: 85, profileRevision: "bacnet-profile-1",
};
const coapProfile: MobileCoapProfileV1 = {
  schemaVersion: "1.0", host: "192.0.2.41", port: 5683,
  method: "get", path: "/sensors/temp", profileRevision: "coap-profile-1",
};

function binding(protocol: "bacnet_ip" | "coap", profile: MobileBacnetIpProfileV1 | MobileCoapProfileV1): MobileTransportBindingV1 {
  return {
    transport: "lan", protocol,
    endpointRef: protocol === "bacnet_ip" ? "bacnet-ip://192.0.2.40:47808" : "coap://192.0.2.41:5683",
    connectionRevision: `${protocol}-connection-1`, protocolProfile: profile,
    requiresOsPermission: false, requiresTargetAuthorization: true, networkScoped: true,
  };
}

const action: DeviceActionRequestV1 = {
  actionId: "udp-action-1", taskId: "udp-task-1", targetDeviceId: "device-1",
  capabilityId: "bacnet.read_property", capabilitySchemaVersion: "1.0", capabilitySnapshotId: bacnetProfile.profileRevision,
  normalizedInput: { objectType: 2, objectInstance: 1, propertyId: 85 }, idempotencyKey: "udp-attempt-1",
};

function adapter(): MobileBacnetCoapAdapter & { readonly calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async connect(input) { calls.push(`connect:${input.protocol}:${input.host}:${input.port}`); return { connectionRevision: input.connectionRevision, profileRevision: input.profile.profileRevision }; },
    async execute(input) {
      calls.push(`execute:${input.connection.protocol}:${input.action.actionId}`);
      return { actionId: input.action.actionId, status: "completed", startedAt: "2026-12-29T12:00:00.000Z", finishedAt: "2026-12-29T12:00:00.100Z", observationIds: ["udp-observation-1"] } satisfies DeviceActionResultV1;
    },
    async verify(input) {
      calls.push(`verify:${input.connection.protocol}:${input.receipt.actionId}`);
      return { actionId: input.action.actionId, status: "verified", rule: {}, observationIds: ["udp-observation-1"], checkedAt: "2026-12-29T12:00:01.000Z" } satisfies DeviceVerificationResultV1;
    },
    async disconnect(input) { calls.push(`disconnect:${input.protocol}`); },
  };
}

test("Mobile BACnet/IP and CoAP bridges bind endpoint and revision before delegating", async () => {
  for (const [protocol, profile] of [["bacnet_ip", bacnetProfile], ["coap", coapProfile]] as const) {
    const native = adapter();
    const factory = new MobileBacnetCoapBridgeFactory({ targetDeviceId: "device-1", adapterFactory: () => native });
    const selected = binding(protocol, profile);
    assert.equal(factory.supports(selected), true);
    const bridge = factory.create(selected);
    assert.equal((await bridge.connect(selected)).state, "connected");
    const read = protocol === "bacnet_ip" ? action
      : { ...action, capabilityId: "coap.get", capabilitySnapshotId: profile.profileRevision, normalizedInput: {} };
    const result = await bridge.execute(read, selected);
    assert.equal(result.status, "completed");
    assert.equal((await bridge.verify(read, result, selected)).status, "verified");
    await bridge.disconnect?.(selected);
    assert.deepEqual(native.calls, [`connect:${protocol}:${profile.host}:${profile.port}`, `execute:${protocol}:udp-action-1`, `verify:${protocol}:udp-action-1`, `disconnect:${protocol}`]);
  }
});

test("Mobile UDP bridge rejects endpoint, profile and target drift before adapter calls", async () => {
  const native = adapter();
  const factory = new MobileBacnetCoapBridgeFactory({ targetDeviceId: "device-1", adapterFactory: () => native });
  const selected = binding("bacnet_ip", bacnetProfile);
  assert.equal(factory.supports({ ...selected, endpointRef: "bacnet-ip://user:secret@192.0.2.40:47808" }), false);
  assert.equal(factory.supports({ ...selected, transport: "usb_ethernet", endpointRef: "usb-ethernet://192.0.2.40:47808" }), true);
  assert.equal(factory.supports({ ...selected, transport: "usb_ethernet", endpointRef: "bacnet-ip://192.0.2.40:47808" }), false);
  assert.equal(factory.supports({ ...selected, protocolProfile: { ...bacnetProfile, port: 47809 } }), false);
  const bridge = factory.create(selected);
  await bridge.connect(selected);
  await assert.rejects(() => bridge.execute({ ...action, targetDeviceId: "other-device" }, selected), (error: unknown) => error instanceof MobileBacnetCoapBridgeError && error.code === "target_changed");
  await assert.rejects(() => bridge.execute(action, { ...selected, connectionRevision: "other-revision" }), (error: unknown) => error instanceof MobileBacnetCoapBridgeError && error.code === "target_changed");
  await assert.rejects(() => bridge.execute(action, { ...selected, protocolProfile: { ...bacnetProfile, propertyId: 7 } }), MobileBacnetCoapBridgeError);
  await assert.rejects(() => bridge.execute({ ...action, normalizedInput: { objectInstance: 8 } }, selected), MobileBacnetCoapBridgeError);
  await assert.rejects(() => bridge.execute({ ...action, capabilitySnapshotId: "old" }, selected), MobileBacnetCoapBridgeError);
  await assert.rejects(() => bridge.execute({ ...action, capabilityId: "udp.read" }, selected), MobileBacnetCoapBridgeError);
  assert.equal(factory.supports(binding("coap", { ...coapProfile, method: "delete" })), false);
  assert.deepEqual(native.calls, ["connect:bacnet_ip:192.0.2.40:47808"]);
});

test("Mobile execution facade requires approval for BACnet/IP and CoAP actions", async () => {
  for (const [protocol, profile, capability] of [
    ["bacnet_ip", bacnetProfile, "bacnet.read_property"],
    ["coap", coapProfile, "coap.get"],
  ] as const) {
    const selected = binding(protocol, profile);
    const native = adapter();
    const execution = new MobileDeviceExecutionFacade({
      ownerId: "phone-1", storage: new InMemoryMobileDeviceExecutionStorage(),
      bridgeFactory: new MobileBacnetCoapBridgeFactory({ targetDeviceId: "device-1", adapterFactory: () => native }),
      now: () => "2026-12-29T12:00:00.000Z",
    });
    const taskId = `${protocol}-task`;
    const currentAction = { ...action, taskId, capabilityId: capability, capabilitySnapshotId: profile.profileRevision, normalizedInput: {} };
    await execution.createTask({ taskId, targetDeviceId: "device-1", binding: selected });
    await execution.authorizeTarget(taskId);
    await execution.connect(taskId);
    await assert.rejects(() => execution.dispatch(taskId, { attemptId: `${protocol}-attempt`, action: currentAction, requiresApproval: false, approved: false }), (error: unknown) => error instanceof MobileDeviceExecutionError && error.code === "permission_denied");
    await assert.rejects(() => execution.dispatch(taskId, { attemptId: "alias", action: { ...currentAction, capabilityId: "udp.read" }, requiresApproval: false, approved: false }),
      (error: unknown) => error instanceof MobileDeviceExecutionError && error.code === "permission_denied");
    assert.equal(native.calls.length, 1);
  }
});

test("the standalone UDP entry point preserves an explicit USB Ethernet route", async () => {
  const storage = new InMemoryMobileDeviceExecutionStorage();
  let selected: MobileTransportBindingV1 | undefined;
  const factory = (targetDeviceId: string): MobileBacnetCoapBridgeFactory => new MobileBacnetCoapBridgeFactory({
    targetDeviceId,
    adapterFactory: () => ({
      async connect(input) {
        selected = {
          transport: input.transport, protocol: input.protocol, endpointRef: input.endpointRef,
          connectionRevision: input.connectionRevision, protocolProfile: input.profile,
          requiresOsPermission: false, requiresTargetAuthorization: true, networkScoped: true,
        };
        return { connectionRevision: input.connectionRevision, profileRevision: input.profile.profileRevision };
      },
      async execute(input) {
        return { actionId: input.action.actionId, status: "completed", startedAt: "2026-12-29T12:00:00.000Z", finishedAt: "2026-12-29T12:00:00.100Z", observationIds: ["udp-frame"] };
      },
      async verify(input) {
        return { actionId: input.action.actionId, status: "verified", rule: { protocol: input.connection.protocol, profileRevision: input.connection.profile.profileRevision, value: "23.5" }, observationIds: ["udp-readback"], checkedAt: "2026-12-29T12:00:01.000Z" };
      },
      async disconnect() {},
    }),
  });
  const record = await readUdpResource(
    { protocol: "bacnet_ip", host: "192.0.2.40", port: "47808", objectType: "2", objectInstance: "1", propertyId: "85" },
    "udp_read_usb", "phone-1", storage, factory, async () => true, "usb_ethernet",
  );
  assert.equal(record?.binding.transport, "usb_ethernet");
  assert.equal(record?.binding.endpointRef, "usb-ethernet://192.0.2.40:47808");
  assert.equal(selected?.transport, "usb_ethernet");
});
