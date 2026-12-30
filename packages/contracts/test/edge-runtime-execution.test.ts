import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";

import {
  EDGE_RUNTIME_CAPTURE_MAX_BYTES_V1,
  EDGE_RUNTIME_CAPTURE_MAX_FRAMES_V1,
  createEdgeRuntimeCaptureV1,
  isEdgeRuntimeCaptureFrameV1,
  isEdgeRuntimeCapturePayloadV1,
  isEdgeRuntimeOperationRequestV1,
  isEdgeRuntimeOperationResultV1,
  isEdgeRuntimeProcessIdentityV1,
  isEdgeTargetDiscoveryV1,
  isEdgeRuntimeCaptureRequestV1,
  isEdgeRuntimeCaptureV1,
} from "../dist/index.js";

test("edge process and operation contracts accept a bounded execution envelope", () => {
  assert.equal(isEdgeRuntimeProcessIdentityV1({
    schemaVersion: "1.0", runtimeId: "edge-1", runtimeEpoch: 1, processInstanceId: "process-1",
    pid: 42, startedAt: "2026-11-30T12:00:00.000Z", heartbeatAt: "2026-11-30T12:00:01.000Z",
    status: "ready", journalHead: 3,
  }), true);
  assert.equal(isEdgeRuntimeOperationRequestV1({
    schemaVersion: "1.0", operationId: "operation-1", runtimeId: "edge-1", runtimeEpoch: 1,
    leaseId: "lease-1", bindingId: "binding-1", deviceId: "device-1", connectionRevision: "connection-1",
    kind: "execute", idempotencyKey: "idempotency-1", issuedAt: "2026-11-30T12:00:01.000Z",
    payload: { command: "read" },
  }), true);
  assert.equal(isEdgeRuntimeOperationResultV1({
    schemaVersion: "1.0", operationId: "operation-1", runtimeId: "edge-1", runtimeEpoch: 1,
    leaseId: "lease-1", status: "completed", startedAt: "2026-11-30T12:00:01.000Z",
    finishedAt: "2026-11-30T12:00:02.000Z", journalHead: 4, result: { value: 1 },
  }), true);
});

test("edge execution contracts reject unknown fields, invalid status, and non-JSON payloads", () => {
  assert.equal(isEdgeRuntimeProcessIdentityV1({
    schemaVersion: "1.0", runtimeId: "edge-1", runtimeEpoch: 1, processInstanceId: "process-1",
    startedAt: "2026-11-30T12:00:00.000Z", heartbeatAt: "2026-11-30T12:00:01.000Z",
    status: "ready", journalHead: 3, extra: true,
  }), false);
  assert.equal(isEdgeRuntimeOperationRequestV1({
    schemaVersion: "1.0", operationId: "operation-1", runtimeId: "edge-1", runtimeEpoch: 1,
    leaseId: "lease-1", bindingId: "binding-1", deviceId: "device-1", connectionRevision: "connection-1",
    kind: "execute", idempotencyKey: "idempotency-1", issuedAt: "2026-11-30T12:00:01.000Z",
    payload: { value: BigInt(1) },
  }), false);
  assert.equal(isEdgeRuntimeOperationResultV1({
    schemaVersion: "1.0", operationId: "operation-1", runtimeId: "edge-1", runtimeEpoch: 1,
    leaseId: "lease-1", status: "unknown", startedAt: "2026-11-30T12:00:01.000Z",
    finishedAt: "2026-11-30T12:00:02.000Z", journalHead: 4,
  }), false);
});

function frameFor(bytes: Buffer, sequence = 0) {
  return {
    sequence, direction: "tx", capturedAt: "2026-11-30T12:00:00.000Z",
    bytesBase64: bytes.toString("base64"), digest: createHash("sha256").update(bytes).digest("hex"),
  };
}

test("edge capture verifies the decoded bytes and requires canonical padded Base64", () => {
  for (const length of [1, 2, 3, 55, 56, 63, 64, 65, 4096, EDGE_RUNTIME_CAPTURE_MAX_BYTES_V1]) {
    const frame = frameFor(Buffer.alloc(length, 0xfb));
    assert.ok(isEdgeRuntimeCaptureFrameV1(frame));
    assert.equal(isEdgeRuntimeCaptureFrameV1({ ...frame, digest: "a".repeat(64) }), false);
  }
  const one = frameFor(Buffer.from([1]));
  for (const bytesBase64 of ["", "AQ", "AQ=", "AR==", "AQ==\n", "A===", "A=ID", "Ag=="]) {
    assert.equal(isEdgeRuntimeCaptureFrameV1({ ...one, bytesBase64 }), false);
  }
  assert.equal(isEdgeRuntimeCaptureFrameV1({ ...frameFor(Buffer.from([1, 2])), bytesBase64: "AQJ=" }), false);
  assert.equal(isEdgeRuntimeCaptureFrameV1(frameFor(Buffer.alloc(EDGE_RUNTIME_CAPTURE_MAX_BYTES_V1 + 1))), false);
});

test("edge capture enforces sequence and aggregate decoded-byte limits on payloads and receipts", () => {
  const request = {
    operationId: "op-1", runtimeId: "edge-1", runtimeEpoch: 1,
    leaseId: "lease-1", bindingId: "binding-1", deviceId: "device-1", connectionRevision: "rev-1",
    payload: { schemaVersion: "1.0", captureId: "capture-1", protocol: "modbus-tcp", maxFrames: 2, maxBytes: 3 },
  };
  const frames = [frameFor(Buffer.from([1])), frameFor(Buffer.from([2, 3]), 1)];
  const payload = { captureId: "capture-1", protocol: "modbus-tcp", createdAt: frames[0].capturedAt, frames };
  assert.ok(isEdgeRuntimeCaptureRequestV1(request.payload));
  const receipt = createEdgeRuntimeCaptureV1(request, payload);
  assert.ok(isEdgeRuntimeCaptureV1(receipt));
  for (const limit of [{ maxBytes: 2 }, { maxFrames: 1 }, { captureId: "other" }, { protocol: "other" }]) {
    assert.equal(createEdgeRuntimeCaptureV1({ ...request, payload: { ...request.payload, ...limit } }, payload), undefined);
  }
  for (const invalid of [
    [frames[1]], [frames[0], { ...frames[1], digest: "f".repeat(64) }],
    new Array(1), new Array(EDGE_RUNTIME_CAPTURE_MAX_FRAMES_V1 + 1),
    [frameFor(Buffer.alloc(EDGE_RUNTIME_CAPTURE_MAX_BYTES_V1)), frames[1]],
  ]) {
    assert.equal(isEdgeRuntimeCapturePayloadV1({ ...payload, frames: invalid }), false);
    assert.equal(isEdgeRuntimeCaptureV1({ ...receipt, frames: invalid }), false);
  }
});

test("edge discovery validates the live target, transport and capability catalog, including an empty catalog", () => {
  const binding = {
    bindingId: "binding", runtimeId: "edge", deviceId: "sensor", connectionRevision: "c1", active: true,
    transport: "rs485", channelRef: "serial://test/0", protocolProfileId: "modbus-1",
  };
  const read = {
    id: "sensor.read", schemaVersion: "1.0", semanticVerb: "inspect.sensor", inputSchema: {}, outputSchema: {},
    sideEffect: "read_only", approvalClass: "allow", requiredPermissions: [], prerequisites: [],
    timeoutMs: 500, responseBytesLimit: 256, idempotency: "request", supportedDeviceKinds: ["hardware"],
    supportedTransports: ["rs485"],
  };
  const snapshot = {
    deviceId: binding.deviceId, connectionRevision: binding.connectionRevision, capabilities: [read],
    snapshotId: "live-1", adapterId: "sensor", adapterVersion: "1.0", contractMajor: 1,
    observedAt: "2026-12-26T12:00:00Z", freshnessUntil: "2026-12-26T12:00:30Z",
  };
  const probe = { schemaVersion: "1.0", leaseId: "lease", runtimeEpoch: 1, binding, snapshot };
  assert.ok(isEdgeTargetDiscoveryV1(probe));
  assert.ok(isEdgeTargetDiscoveryV1({ ...probe, snapshot: { ...snapshot, capabilities: [] } }));
  for (const invalid of [
    { leaseId: "" }, { runtimeEpoch: 0 }, { extra: true }, { binding: { ...binding, active: false } },
    { snapshot: { ...snapshot, deviceId: "other" } }, { snapshot: { ...snapshot, connectionRevision: "c2" } },
    { snapshot: { ...snapshot, capabilities: [read, read] } },
    { snapshot: { ...snapshot, capabilities: [{ ...read, supportedTransports: ["ble"] }] } },
  ]) assert.equal(isEdgeTargetDiscoveryV1({ ...probe, ...invalid }), false);
});
