import assert from "node:assert/strict";
import test from "node:test";

import {
  DeviceTaskGraphCoordinator,
  DeviceTaskGraphManager,
} from "../dist/index.js";
import type { DeviceTaskGraphNodeV1 } from "@ling-stack/contracts";

const now = "2026-11-29T15:00:00.000Z";

function graphFixture(singleNode = false) {
  const observe = {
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
  };
  const repair = {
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
  };
  const nodes = singleNode ? [observe] : [observe, repair];
  return {
    graph: {
      schemaVersion: "1.0" as const,
      id: singleNode ? "graph-single" : "graph-cross-runtime",
      revision: "1",
      requestingPrincipal: "user-1",
      coordinatingHostKind: "mobile" as const,
      coordinatingHostId: "phone-1",
      goal: "Recover the Linux network",
      nodeIds: nodes.map((node) => node.id),
      edges: singleNode ? [] : [{ schemaVersion: "1.0" as const, fromNodeId: "observe", toNodeId: "repair", predicate: "verified" as const }],
      status: "planned" as const,
      updatedAt: now,
    },
    nodes,
  };
}

test("coordinator dispatches each ready node to its declared owner", async () => {
  const manager = new DeviceTaskGraphManager({ now: () => now });
  const fixture = graphFixture();
  manager.create(fixture.graph, fixture.nodes);
  const calls: string[] = [];
  const coordinator = new DeviceTaskGraphCoordinator(manager);
  const mobile = {
    ownerKind: "mobile" as const,
    ownerId: "phone-1",
    async dispatch({ node }: { readonly node: DeviceTaskGraphNodeV1 }) {
      calls.push(`${node.ownerKind}:${node.id}`);
      return { status: "verified" as const, resultRefs: [`evidence:${node.id}`] };
    },
  };
  const first = await coordinator.dispatchReady(fixture.graph.id, [mobile]);
  assert.deepEqual(first.dispatchedNodeIds, ["observe"]);
  assert.deepEqual(first.skippedNodeIds, []);
  assert.deepEqual(manager.ready(fixture.graph.id).map((node) => node.id), ["repair"]);

  const edge = {
    ownerKind: "edge" as const,
    ownerId: "edge-1",
    async dispatch({ node }: { readonly node: DeviceTaskGraphNodeV1 }) {
      calls.push(`${node.ownerKind}:${node.id}`);
      return { status: "verified" as const, resultRefs: [`evidence:${node.id}`] };
    },
  };
  const second = await coordinator.dispatchReady(fixture.graph.id, [mobile, edge]);
  assert.deepEqual(second.dispatchedNodeIds, ["repair"]);
  assert.deepEqual(calls, ["mobile:observe", "edge:repair"]);
  assert.equal(manager.result(fixture.graph.id).status, "succeeded");
});

test("unknown execution requires explicit recovery before retry and uses a new attempt", async () => {
  const manager = new DeviceTaskGraphManager({ now: () => now });
  const fixture = graphFixture(true);
  manager.create(fixture.graph, fixture.nodes);
  let dispatchCount = 0;
  const coordinator = new DeviceTaskGraphCoordinator(manager);
  const executor = {
    ownerKind: "mobile" as const,
    ownerId: "phone-1",
    async dispatch() {
      dispatchCount += 1;
      return dispatchCount === 1
        ? { status: "unknown" as const, resultRefs: ["evidence:uncertain"] }
        : { status: "verified" as const, resultRefs: ["evidence:verified"] };
    },
  };
  await coordinator.dispatchReady(fixture.graph.id, [executor]);
  const unknown = manager.get(fixture.graph.id);
  assert.equal(unknown.nodes[0]?.status, "unknown");
  assert.throws(() => manager.retryUnknown(fixture.graph.id, "observe", ""), { code: "recovery_required" });
  coordinator.retryUnknown(fixture.graph.id, "observe", "evidence:readback-clear");
  assert.equal(manager.get(fixture.graph.id).nodes[0]?.status, "ready");
  await coordinator.dispatchReady(fixture.graph.id, [executor]);
  const completed = manager.get(fixture.graph.id);
  assert.equal(completed.nodes[0]?.status, "verified");
  assert.notEqual(completed.nodes[0]?.attemptId, unknown.nodes[0]?.attemptId);
  assert.deepEqual(completed.nodes[0]?.resultRefs, ["evidence:uncertain", "evidence:readback-clear", "evidence:verified"]);
});

test("running cancellation is completed only after the owning executor acknowledges it", async () => {
  const manager = new DeviceTaskGraphManager({ now: () => now });
  const fixture = graphFixture(true);
  manager.create(fixture.graph, fixture.nodes);
  const lease = manager.acquire(fixture.graph.id, "observe", "mobile", "phone-1", "lease-cancel");
  const coordinator = new DeviceTaskGraphCoordinator(manager);
  const cancelled = await coordinator.cancelRunning(fixture.graph.id, "observe", {
    ownerKind: "mobile",
    ownerId: "phone-1",
    async dispatch() { return { status: "failed" as const }; },
    async cancel() { return { status: "cancelled" as const, resultRefs: ["evidence:cancelled"] }; },
  });
  assert.equal(lease.attemptId, "graph-single:observe:lease-cancel");
  assert.equal(cancelled.nodes[0]?.status, "cancelled");
  assert.deepEqual(cancelled.nodes[0]?.resultRefs, ["evidence:cancelled"]);
});
