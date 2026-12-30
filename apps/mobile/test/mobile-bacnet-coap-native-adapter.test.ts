import assert from "node:assert/strict";
import test from "node:test";

import type { DeviceActionRequestV1, MobileBacnetIpProfileV1, MobileCoapProfileV1 } from "@ling-stack/contracts";
import { encodeBacnetIpReadProperty, encodeCoapRequest } from "@ling-stack/contracts";
import {
  MobileBacnetCoapNativeAdapterError,
  NativeMobileBacnetCoapAdapter,
  type MobileUdpSocketApi,
} from "../src/device/mobile-bacnet-coap-native-adapter.ts";
import type { MobileBacnetCoapConnectionV1 } from "../src/device/mobile-bacnet-coap-bridge.ts";

const bacnetProfile: MobileBacnetIpProfileV1 = {
  schemaVersion: "1.0", host: "192.0.2.40", port: 47808,
  invokeId: 7, objectType: 2, objectInstance: 1, propertyId: 85, profileRevision: "bacnet-profile-1",
};
const coapProfile: MobileCoapProfileV1 = {
  schemaVersion: "1.0", host: "192.0.2.41", port: 5683,
  method: "get", path: "/sensors/temp", profileRevision: "coap-profile-1",
};

const action: DeviceActionRequestV1 = {
  actionId: "udp-action-1", taskId: "udp-task-1", targetDeviceId: "device-1",
  capabilityId: "coap.get", capabilitySchemaVersion: "1.0", capabilitySnapshotId: coapProfile.profileRevision,
  normalizedInput: {}, idempotencyKey: "udp-attempt-1",
};

function connection(protocol: "bacnet_ip" | "coap"): MobileBacnetCoapConnectionV1 {
  return protocol === "bacnet_ip"
    ? { transport: "lan" as const, targetDeviceId: "device-1", endpointRef: "bacnet-ip://192.0.2.40:47808", connectionRevision: "udp-connection-1", protocol, host: bacnetProfile.host, port: bacnetProfile.port, profile: bacnetProfile }
    : { transport: "lan" as const, targetDeviceId: "device-1", endpointRef: "coap://192.0.2.41:5683", connectionRevision: "udp-connection-1", protocol, host: coapProfile.host, port: coapProfile.port, profile: coapProfile };
}

function socket(responseBase64: string): MobileUdpSocketApi & { readonly calls: string[]; readonly requests: string[] } {
  const calls: string[] = [];
  const requests: string[] = [];
  return {
    calls, requests,
    async open(host, port) { calls.push(`open:${host}:${port}`); return "handle-1"; },
    async request(handle, payload) { calls.push(`request:${handle}`); requests.push(payload); return responseBase64; },
    async close(handle) { calls.push(`close:${handle}`); },
  };
}

test("native BACnet/IP adapter uses shared framing and closes its UDP handle", async () => {
  const response = Uint8Array.from([0x81, 0x0a, 0x00, 0x13, 0x01, 0x04, 0x30, 0x07, 0x0c, 0x0c, 0x00, 0x80, 0x00, 0x01, 0x19, 0x55, 0x3e, 0x11, 0x3f]);
  const api = socket(Buffer.from(response).toString("base64"));
  const adapter = new NativeMobileBacnetCoapAdapter({ api, now: () => "2026-12-29T12:00:00.000Z" });
  await adapter.connect(connection("bacnet_ip"));
  const result = await adapter.execute({ connection: connection("bacnet_ip"), action: { ...action, capabilityId: "bacnet.read_property", capabilitySnapshotId: bacnetProfile.profileRevision } });
  assert.equal(result.status, "completed");
  assert.equal(api.requests.length, 1);
  assert.deepEqual(Buffer.from(api.requests[0]!, "base64"), Buffer.from(encodeBacnetIpReadProperty({ invokeId: 7, objectType: 2, objectInstance: 1, propertyId: 85 })));
  await adapter.disconnect(connection("bacnet_ip"));
  assert.deepEqual(api.calls, ["open:192.0.2.40:47808", "request:handle-1", "close:handle-1"]);
});

test("native CoAP adapter matches the response token and message id", async () => {
  const response = Uint8Array.from([0x61, 0x45, 0x00, 0x02, 0x00, 0xff, 0x32]);
  const api = socket(Buffer.from(response).toString("base64"));
  const adapter = new NativeMobileBacnetCoapAdapter({ api, now: () => "2026-12-29T12:00:00.000Z" });
  const current = connection("coap");
  await adapter.connect(current);
  const result = await adapter.verify({ connection: current, action, receipt: { actionId: action.actionId, status: "completed", startedAt: "2026-12-29T12:00:00.000Z", finishedAt: "2026-12-29T12:00:00.000Z", observationIds: ["receipt"] } });
  assert.equal(result.status, "verified");
  assert.deepEqual(result.rule, { protocol: "coap", profileRevision: "coap-profile-1", value: "2" });
  assert.deepEqual(Buffer.from(api.requests[0]!, "base64"), Buffer.from(encodeCoapRequest({ messageId: 2, token: Uint8Array.of(0), method: "get", path: "/sensors/temp" })));
});

test("native UDP adapter rejects a mismatched protocol response", async () => {
  const api = socket(Buffer.from(Uint8Array.of(0x61, 0x45, 0, 2, 1)).toString("base64"));
  const adapter = new NativeMobileBacnetCoapAdapter({ api });
  const current = connection("coap");
  await adapter.connect(current);
  await assert.rejects(() => adapter.execute({ connection: current, action }), (error: unknown) =>
    error instanceof MobileBacnetCoapNativeAdapterError && error.code === "protocol_error");
});

test("native UDP adapter refuses a missing or unsupported route before opening any socket", async () => {
  const api = socket("");
  api.openWired = async () => { api.calls.push("wired"); return "wired-udp"; };
  const adapter = new NativeMobileBacnetCoapAdapter({ api });
  for (const transport of [undefined, "usb_host"]) {
    const invalid = { ...connection("coap"), transport } as unknown as MobileBacnetCoapConnectionV1;
    await assert.rejects(adapter.connect(invalid), { code: "connection_failed" });
  }
  await assert.rejects(new NativeMobileBacnetCoapAdapter({ api: { ...api, openWired: undefined } })
    .connect({ ...connection("bacnet_ip"), transport: "usb_ethernet" }), /USB Ethernet native UDP transport is unavailable/);
  assert.deepEqual(api.calls, []);
});

test("native UDP adapter selects the wired socket for USB Ethernet", async () => {
  const response = Uint8Array.from([0x81, 0x0a, 0x00, 0x13, 0x01, 0x04, 0x30, 0x07, 0x0c, 0x0c, 0x00, 0x80, 0x00, 0x01, 0x19, 0x55, 0x3e, 0x11, 0x3f]);
  const calls: string[] = [];
  const api: MobileUdpSocketApi = {
    async open() { throw new Error("LAN socket must not be selected"); },
    async openWired(host, port) { calls.push(`${host}:${port}`); return "wired-udp"; },
    async request() { return Buffer.from(response).toString("base64"); },
    async close() {},
  };
  const adapter = new NativeMobileBacnetCoapAdapter({ api });
  const wired = { ...connection("bacnet_ip"), transport: "usb_ethernet" as const };
  await adapter.connect(wired);
  assert.deepEqual(calls, ["192.0.2.40:47808"]);
  await adapter.disconnect(wired);
});
