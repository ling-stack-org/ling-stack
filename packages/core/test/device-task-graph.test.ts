import assert from "node:assert/strict";
import test from "node:test";

import {
  DeviceTaskGraphError,
  DeviceTaskGraphManager,
} from "../dist/device-task-graph.js";

const baseTime = "2026-11-29T15:00:00.000Z";

const fixture = () => {
  const nodes = [
    {
      schemaVersion: "1.0" as const,
      id: "observe",
      revision: "1",
      kind: "observation" as const,
      ownerKind: "mobile" as const,
      ownerId: "phone-1",
      targetDeviceId: "linux-1",
      dependencyNodeIds: [],
      status: "planned" as const,
      resultRefs: [],
    },
    {
      schemaVersion: "1.0" as const,
      id: "repair",
      revision: "1",
      kind: "device_action" as const,
      ownerKind: "edge" as const,
      ownerId: "edge-1",
      targetDeviceId: "linux-1",
      capabilityId: "linux.network.reconnect",
      dependencyNodeIds: ["observe"],
      status: "planned" as const,
      resultRefs: [],
    },
  ];
  const graph = {
    schemaVersion: "1.0" as const,
    id: "graph-1",
    revision: "1",
    requestingPrincipal: "user-1",
    coordinatingHostKind: "mobile" as const,
    coordinatingHostId: "phone-1",
    goal: "Recover the Linux network",
    nodeIds: ["observe", "repair"],
    edges: [{ schemaVersion: "1.0" as const, fromNodeId: "observe", toNodeId: "repair", predicate: "verified" as const }],
    status: "planned" as const,
    updatedAt: baseTime,
  };
  return { graph, nodes };
};

test("graph manager advances dependencies and preserves owner leases", () => {
  const { graph, nodes } = fixture();
  const manager = new DeviceTaskGraphManager({ now: () => baseTime });
  manager.create(graph, nodes);
  assert.deepEqual(manager.ready("graph-1").map((node) => node.id), ["observe"]);
  const lease = manager.acquire("graph-1", "observe", "mobile", "phone-1", "lease-observe");
  assert.equal(lease.ownerId, "phone-1");
  manager.complete("graph-1", "observe", lease.leaseId, "verified", ["evidence:network"]);
  assert.deepEqual(manager.ready("graph-1").map((node) => node.id), ["repair"]);
  assert.throws(() => manager.result("graph-1"), (error: unknown) => error instanceof DeviceTaskGraphError && error.code === "invalid_transition");
});

test("expired owner lease turns an effect unknown and requires explicit reconciliation", () => {
  const { graph, nodes } = fixture();
  let now = Date.parse(baseTime);
  const manager = new DeviceTaskGraphManager({ now: () => new Date(now).toISOString(), leaseDurationMs: 1000 });
  manager.create(graph, nodes);
  const first = manager.acquire("graph-1", "observe", "mobile", "phone-1", "lease-observe");
  now += 1001;
  assert.equal(manager.result("graph-1").status, "unknown");
  assert.deepEqual(manager.get("graph-1").nodes.find((node) => node.id === "observe")?.status, "unknown");
  assert.throws(() => manager.acquire("graph-1", "observe", "mobile", "phone-1", "replay"), (error: unknown) => error instanceof DeviceTaskGraphError && error.code === "dependency_blocked");
  manager.reconcileUnknown("graph-1", "observe", "verified", ["evidence:reconciled"]);
  assert.deepEqual(manager.ready("graph-1").map((node) => node.id), ["repair"]);
  assert.equal(first.attemptId, "graph-1:observe:lease-observe");
});

test("graph manager rejects owner and target drift before dispatch", () => {
  const { graph, nodes } = fixture();
  const manager = new DeviceTaskGraphManager({ now: () => baseTime });
  manager.create(graph, nodes);
  assert.throws(() => manager.acquire("graph-1", "observe", "edge", "edge-1", "lease"), (error: unknown) => error instanceof DeviceTaskGraphError && error.code === "lease_conflict");
  assert.throws(() => manager.assertTarget("graph-1", "observe", "other-device"), (error: unknown) => error instanceof DeviceTaskGraphError && error.code === "target_changed");
});

test("graph result aggregates failed and partial nodes", () => {
  const { graph, nodes } = fixture();
  const manager = new DeviceTaskGraphManager({ now: () => baseTime });
  manager.create(graph, nodes);
  const observeLease = manager.acquire("graph-1", "observe", "mobile", "phone-1", "lease-observe");
  manager.complete("graph-1", "observe", observeLease.leaseId, "verified", ["evidence:network"]);
  const repairLease = manager.acquire("graph-1", "repair", "edge", "edge-1", "lease-repair");
  const result = manager.complete("graph-1", "repair", repairLease.leaseId, "failed", ["evidence:failure"]);
  assert.equal(result.graph.status, "failed");
  assert.equal(manager.result("graph-1").status, "failed");
  assert.deepEqual(manager.result("graph-1").failedNodeIds, ["repair"]);
});
