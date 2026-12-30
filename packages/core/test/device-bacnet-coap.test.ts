import assert from "node:assert/strict";
import test from "node:test";

import {
  HardwareProtocolError,
  HardwareProtocolProfileRegistry,
  HardwareProtocolWorkbench,
  bacnetIpReadPropertyCodec,
  coapResourceCodec,
  encodeBacnetIpReadProperty,
  encodeCoapRequest,
} from "../dist/index.js";

test("hardware protocol workbench decodes and replays BACnet/IP captures", () => {
  const workbench = new HardwareProtocolWorkbench();
  workbench.registerCodec(bacnetIpReadPropertyCodec);
  const request = encodeBacnetIpReadProperty({ invokeId: 4, objectType: 8, objectInstance: 2, propertyId: 85 });
  const capture = workbench.capture({
    captureId: "capture-bacnet-1",
    targetDeviceId: "device-controller-1",
    transport: "udp",
    frames: [{ direction: "tx", bytes: request, capturedAt: "2026-11-29T15:00:00.000Z" }],
    createdAt: "2026-11-29T15:00:00.000Z",
  });
  const decoded = workbench.decode(capture, bacnetIpReadPropertyCodec.manifest.codecId);
  assert.equal(decoded[0]?.messageType, "read_property_request");
  assert.equal(decoded[0]?.fields.objectInstance, 2);
  const replayed: number[] = [];
  workbench.replay(capture, frame => replayed.push(frame.sequence));
  assert.deepEqual(replayed, [0]);
});

test("hardware protocol workbench resolves CoAP profiles by device facts", () => {
  const workbench = new HardwareProtocolWorkbench();
  workbench.registerCodec(coapResourceCodec);
  const profiles = new HardwareProtocolProfileRegistry(workbench);
  profiles.register({
    profileId: "coap-sensor",
    version: "1.0.0",
    codecId: coapResourceCodec.manifest.codecId,
    transport: "udp",
    supportedDeviceKinds: ["hardware"],
    supportedModels: ["sensor-p"],
    capabilityIds: ["protocol.read_resource"],
    license: "MIT",
  });
  assert.equal(profiles.resolve({ deviceKind: "hardware", model: "sensor-p" }).profileId, "coap-sensor");
  assert.throws(() => profiles.resolve({ deviceKind: "hardware", model: "other" }), (error: unknown) =>
    error instanceof HardwareProtocolError && error.code === "target_missing");
  const request = encodeCoapRequest({ messageId: 7, token: Uint8Array.of(1), method: "get", path: "/temperature" });
  const capture = workbench.capture({
    captureId: "capture-coap-1",
    targetDeviceId: "device-sensor-1",
    transport: "udp",
    frames: [{ direction: "tx", bytes: request, capturedAt: "2026-11-29T15:00:00.000Z" }],
    createdAt: "2026-11-29T15:00:00.000Z",
  });
  assert.equal(workbench.decode(capture, coapResourceCodec.manifest.codecId)[0]?.fields.path, "/temperature");
});

test("hardware protocol workbench rejects a capture with a changed frame digest", () => {
  const workbench = new HardwareProtocolWorkbench();
  assert.throws(() => workbench.replay({
    captureId: "capture-invalid",
    targetDeviceId: "device-1",
    transport: "udp",
    source: "imported",
    createdAt: "2026-11-29T15:00:00.000Z",
    frames: [{ sequence: 0, direction: "tx", capturedAt: "2026-11-29T15:00:00.000Z", bytesBase64: "AQ==", digest: "bad" }],
  }, () => {}), (error: unknown) => error instanceof HardwareProtocolError && error.code === "revision_conflict");
});
