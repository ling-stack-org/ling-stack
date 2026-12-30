import assert from "node:assert/strict";
import test from "node:test";

import {
  DEVICE_FABRIC_SCHEMA_VERSION_V1,
  isDeviceGraphConnectionAliasV1,
  isDeviceGraphIdentityV1,
  isDeviceTaskGraphEdgeV1,
  isDeviceTaskGraphNodeV1,
  isDeviceTaskGraphResultV1,
  isDeviceTaskGraphV1,
  isDeviceTwinViewV1,
} from "../dist/device-fabric.js";

const identity = {
  schemaVersion: DEVICE_FABRIC_SCHEMA_VERSION_V1,
  id: "device-linux-1",
  kind: "linux",
  ownerScope: "workspace-1",
  displayName: "Linux edge board",
  vendor: "Example",
  model: "Edge P",
  lifecycleRevision: "lifecycle-3",
  identityRevision: "identity-4",
} as const;

const connection = {
  schemaVersion: DEVICE_FABRIC_SCHEMA_VERSION_V1,
  id: "connection-ssh-1",
  deviceId: identity.id,
  adapterId: "linux-ssh",
  transport: "ssh",
  endpointRef: "endpoint://linux-edge-1",
  executionHostId: "host-mobile-1",
  authorizationScope: "device:linux-edge-1:diagnose",
  connectionRevision: "connection-7",
  status: "available",
  observedAt: "2026-11-29T15:00:00.000Z",
} as const;

const twin = {
  schemaVersion: DEVICE_FABRIC_SCHEMA_VERSION_V1,
  property: "network.wifi.connected",
  view: "reported",
  value: true,
  sourceId: connection.id,
  observedAt: "2026-11-29T15:00:00.000Z",
  receivedAt: "2026-11-29T15:00:01.000Z",
  freshnessUntil: "2026-11-29T15:05:00.000Z",
  quality: "good",
  revision: "twin-9",
  provenance: ["linux-network-adapter", "ssh-command-42"],
} as const;

const nodes = [
  {
    schemaVersion: DEVICE_FABRIC_SCHEMA_VERSION_V1,
    id: "node-observe",
    revision: "node-1",
    kind: "observation",
    ownerKind: "mobile",
    ownerId: "host-mobile-1",
    targetDeviceId: identity.id,
    dependencyNodeIds: [],
    status: "verified",
    resultRefs: ["evidence:network-before"],
  },
  {
    schemaVersion: DEVICE_FABRIC_SCHEMA_VERSION_V1,
    id: "node-repair",
    revision: "node-2",
    kind: "device_action",
    ownerKind: "edge",
    ownerId: "host-linux-edge-1",
    targetDeviceId: identity.id,
    capabilityId: "linux.network.reconnect",
    dependencyNodeIds: ["node-observe"],
    status: "unknown",
    approvalId: "approval-1",
    attemptId: "attempt-1",
    resultRefs: [],
  },
] as const;

const graph = {
  schemaVersion: DEVICE_FABRIC_SCHEMA_VERSION_V1,
  id: "graph-1",
  revision: "graph-4",
  requestingPrincipal: "user-1",
  coordinatingHostKind: "mobile",
  coordinatingHostId: "host-mobile-1",
  goal: "Diagnose and recover the Linux network connection",
  nodeIds: nodes.map((node) => node.id),
  edges: [
    {
      schemaVersion: DEVICE_FABRIC_SCHEMA_VERSION_V1,
      fromNodeId: "node-observe",
      toNodeId: "node-repair",
      predicate: "verified",
    },
  ],
  status: "running",
  updatedAt: "2026-11-29T15:00:02.000Z",
} as const;

test("device fabric identity and connection aliases keep stable identity separate from transport", () => {
  assert.equal(isDeviceGraphIdentityV1(identity), true);
  assert.equal(isDeviceGraphConnectionAliasV1(connection), true);
  assert.equal(isDeviceGraphConnectionAliasV1({ ...connection, endpointRef: "secret-password" }), true);
  assert.equal(isDeviceGraphIdentityV1({ ...identity, unexpected: true }), false);
  assert.equal(isDeviceGraphConnectionAliasV1({ ...connection, transport: "unknown" }), false);
});

test("device twin views require provenance and reject stale freshness windows", () => {
  assert.equal(isDeviceTwinViewV1(twin), true);
  assert.equal(isDeviceTwinViewV1({ ...twin, freshnessUntil: "2026-11-28T15:00:00.000Z" }), false);
  assert.equal(isDeviceTwinViewV1({ ...twin, receivedAt: "2026-11-29T14:59:59.000Z" }), false);
  assert.equal(isDeviceTwinViewV1({ ...twin, provenance: [] }), false);
  assert.equal(isDeviceTwinViewV1({ ...twin, unexpected: "wire field" }), false);
});

test("task graph validates owners, cross-device edges, and strict node fields", () => {
  assert.equal(isDeviceTaskGraphNodeV1(nodes[0]), true);
  assert.equal(isDeviceTaskGraphNodeV1(nodes[1]), true);
  assert.equal(isDeviceTaskGraphEdgeV1(graph.edges[0]), true);
  assert.equal(isDeviceTaskGraphV1(graph), true);
  assert.equal(isDeviceTaskGraphV1({ ...graph, nodeIds: ["node-observe", "node-observe"] }), false);
  assert.equal(isDeviceTaskGraphV1({
    ...graph,
    edges: [{ ...graph.edges[0], toNodeId: "missing-node" }],
  }), false);
  assert.equal(isDeviceTaskGraphV1({
    ...graph,
    edges: [graph.edges[0], graph.edges[0]],
  }), false);
  assert.equal(isDeviceTaskGraphV1({
    ...graph,
    edges: [
      graph.edges[0],
      {
        schemaVersion: DEVICE_FABRIC_SCHEMA_VERSION_V1,
        fromNodeId: "node-repair",
        toNodeId: "node-observe",
        predicate: "always",
      },
    ],
  }), false);
  assert.equal(isDeviceTaskGraphNodeV1({ ...nodes[0], unsupported: true }), false);
});

test("graph results preserve verified, partial, and unknown outcomes", () => {
  const partial = {
    schemaVersion: DEVICE_FABRIC_SCHEMA_VERSION_V1,
    graphId: graph.id,
    revision: "graph-5",
    status: "partial",
    verifiedNodeIds: ["node-observe"],
    completedNodeIds: ["node-observe"],
    failedNodeIds: [],
    unknownNodeIds: ["node-repair"],
    evidenceRefs: ["evidence:network-before"],
    reason: "The repair connection was lost before readback.",
  } as const;
  assert.equal(isDeviceTaskGraphResultV1(partial, graph), true);
  assert.equal(isDeviceTaskGraphResultV1({ ...partial, status: "unknown" }, graph), true);
  assert.equal(isDeviceTaskGraphResultV1({ ...partial, graphId: "other-graph" }, graph), false);
  assert.equal(isDeviceTaskGraphResultV1({ ...partial, completedNodeIds: ["missing-node"] }, graph), false);
  assert.equal(isDeviceTaskGraphResultV1({ ...partial, verifiedNodeIds: ["node-repair"] }, graph), false);
  assert.equal(isDeviceTaskGraphResultV1({ ...partial, status: "succeeded", unknownNodeIds: [] }, graph), false);
  assert.equal(isDeviceTaskGraphResultV1({ ...partial, unknownNodeIds: [] }), false);
});
