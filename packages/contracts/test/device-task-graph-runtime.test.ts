import assert from "node:assert/strict";
import test from "node:test";

import {
  isDeviceTaskGraphDispatchReceiptV1,
  isDeviceTaskGraphNodeV1,
  isDeviceTaskGraphReceiptReplicationEnvelopeV1,
  isDeviceTaskGraphRuntimeRouteV1,
} from "../dist/index.js";

test("runtime route and dispatch receipt contracts accept fenced execution records", () => {
  assert.equal(isDeviceTaskGraphRuntimeRouteV1({
    schemaVersion: "1.0", ownerKind: "mobile", ownerId: "phone-1", routeRevision: "route-2",
    status: "active", updatedAt: "2026-11-30T12:00:00.000Z",
  }), true);
  assert.equal(isDeviceTaskGraphDispatchReceiptV1({
    schemaVersion: "1.0", actionId: "graph-1:node-1", graphId: "graph-1", nodeId: "node-1",
    ownerKind: "edge", ownerId: "edge-1", idempotencyKey: "graph-1:node-1",
    fingerprint: "a".repeat(64), routeRevision: "route-1", status: "pending", resultRefs: [],
    issuedAt: "2026-11-30T12:00:00.000Z", attemptId: "attempt-1", leaseId: "lease-1",
  }), true);
  assert.equal(isDeviceTaskGraphDispatchReceiptV1({
    schemaVersion: "1.0", actionId: "graph-1:node-1", graphId: "graph-1", nodeId: "node-1",
    ownerKind: "edge", ownerId: "edge-1", idempotencyKey: "graph-1:node-1",
    fingerprint: "a".repeat(64), routeRevision: "route-1", status: "verified", resultRefs: ["evidence-1"],
    issuedAt: "2026-11-30T12:00:00.000Z", completedAt: "2026-11-30T12:00:01.000Z",
  }), true);
});

test("runtime contracts reject incomplete terminal receipts and unknown fields", () => {
  assert.equal(isDeviceTaskGraphRuntimeRouteV1({
    schemaVersion: "1.0", ownerKind: "mobile", ownerId: "phone-1", routeRevision: "route-2",
    status: "offline", updatedAt: "not-a-date", extra: true,
  }), false);
  assert.equal(isDeviceTaskGraphDispatchReceiptV1({
    schemaVersion: "1.0", actionId: "graph-1:node-1", graphId: "graph-1", nodeId: "node-1",
    ownerKind: "edge", ownerId: "edge-1", idempotencyKey: "graph-1:node-1",
    fingerprint: "a".repeat(64), routeRevision: "route-1", status: "verified", resultRefs: [],
    issuedAt: "2026-11-30T12:00:00.000Z",
  }), false);
});

test("receipt replication envelopes bind peer scope, sequence, nonce and receipt owner", () => {
  const receipt = {
    schemaVersion: "1.0" as const,
    actionId: "graph-1:node-1",
    graphId: "graph-1",
    nodeId: "node-1",
    ownerKind: "daemon" as const,
    ownerId: "daemon-1",
    idempotencyKey: "graph-1:node-1",
    fingerprint: "a".repeat(64),
    routeRevision: "route-1",
    status: "verified" as const,
    resultRefs: ["evidence-1"],
    issuedAt: "2026-11-30T12:00:00.000Z",
    completedAt: "2026-11-30T12:00:01.000Z",
  };
  assert.equal(isDeviceTaskGraphReceiptReplicationEnvelopeV1({
    schemaVersion: "1.0",
    replicationId: "replication-1",
    sourceOwnerKind: "daemon",
    sourceOwnerId: "daemon-1",
    targetOwnerKind: "mobile",
    targetOwnerId: "phone-1",
    sequence: 1,
    nonce: "nonce-1",
    revision: 1,
    issuedAt: "2026-11-30T12:00:02.000Z",
    receipt,
  }), true);
  assert.equal(isDeviceTaskGraphReceiptReplicationEnvelopeV1({
    schemaVersion: "1.0",
    replicationId: "replication-1",
    sourceOwnerKind: "daemon",
    sourceOwnerId: "daemon-1",
    targetOwnerKind: "mobile",
    targetOwnerId: "phone-1",
    sequence: 1,
    nonce: "nonce-1",
    revision: 1,
    issuedAt: "2026-11-30T12:00:02.000Z",
    receipt: { ...receipt, ownerId: "other-daemon" },
  }), false);
  assert.equal(isDeviceTaskGraphReceiptReplicationEnvelopeV1({
    schemaVersion: "1.0",
    replicationId: "replication-1",
    sourceOwnerKind: "daemon",
    sourceOwnerId: "daemon-1",
    targetOwnerKind: "mobile",
    targetOwnerId: "phone-1",
    sequence: 0,
    nonce: "nonce-1",
    revision: 1,
    issuedAt: "2026-11-30T12:00:02.000Z",
    receipt,
    unknown: true,
  }), false);
});

test("graph target bindings pin the device, capability, and a complete set of revisions", () => {
  const node = {
    schemaVersion: "1.0", id: "observe", revision: "1", kind: "observation", ownerKind: "mobile",
    ownerId: "phone-1", targetDeviceId: "sensor-1", capabilityId: "read.value",
    dependencyNodeIds: [], status: "planned", resultRefs: [],
  };
  const binding = {
    deviceId: "sensor-1", ownerScope: "installation-1", identityRevision: "identity-1", lifecycleRevision: "life-1",
    connectionId: "alias-1", connectionRevision: "link-1", capabilitySnapshotId: "capabilities-1",
    profileRevision: "profile-1", authorizationRevision: "grant-1",
  };
  assert.ok(isDeviceTaskGraphNodeV1(node));
  assert.ok(isDeviceTaskGraphNodeV1({ ...node, targetBinding: binding }));
  assert.ok(isDeviceTaskGraphNodeV1({ ...node, targetBinding: { ...binding, componentId: "channel", componentRevision: "1" } }));
  for (const invalid of [
    { deviceId: "another-device" }, { componentId: "channel" }, { componentRevision: "1" },
    { authorizationRevision: undefined }, { capabilitySnapshotId: undefined }, { endpointRef: "private" },
  ]) {
    assert.equal(isDeviceTaskGraphNodeV1({ ...node, targetBinding: { ...binding, ...invalid } }), false);
  }
  assert.equal(isDeviceTaskGraphNodeV1({ ...node, targetBinding: binding, capabilityId: undefined }), false);
});
