import assert from "node:assert/strict";
import test from "node:test";

import type { DeviceTaskGraphNodeV1 } from "@ling-stack/contracts";
import {
  DeviceTaskGraphManager,
  DeviceTaskGraphRuntimeRouter,
  DeviceTaskGraphScheduler,
} from "../dist/index.js";

const now = "2026-11-30T12:00:00.000Z";

function node(id: string, ownerId: string): DeviceTaskGraphNodeV1 {
  return {
    schemaVersion: "1.0",
    id,
    revision: "1",
    kind: "device_action",
    ownerKind: "edge",
    ownerId,
    targetDeviceId: "device-1",
    capabilityId: `capability.${id}`,
    dependencyNodeIds: [],
    status: "planned",
    resultRefs: [],
  };
}

function graph(id: string, nodes: readonly DeviceTaskGraphNodeV1[]) {
  return {
    schemaVersion: "1.0" as const,
    id,
    revision: "1",
    requestingPrincipal: "user-1",
    coordinatingHostKind: "mobile" as const,
    coordinatingHostId: "phone-1",
    goal: "scheduled graph",
    nodeIds: nodes.map(item => item.id),
    edges: [],
    status: "planned" as const,
    updatedAt: now,
  };
}

function route(ownerId: string) {
  return {
    schemaVersion: "1.0" as const,
    ownerKind: "edge" as const,
    ownerId,
    routeRevision: `route-${ownerId}`,
    status: "active" as const,
    updatedAt: now,
  };
}

test("scheduler dispatches one node per graph tick and recovers expired leases first", async () => {
  const manager = new DeviceTaskGraphManager({ now: () => now });
  const first = [node("first-a", "edge-a"), node("first-b", "edge-b")];
  const second = [node("second-a", "edge-c")];
  manager.create(graph("graph-1", first), first);
  manager.create(graph("graph-2", second), second);
  const router = new DeviceTaskGraphRuntimeRouter(manager);
  const calls: string[] = [];
  for (const ownerId of ["edge-a", "edge-b", "edge-c"]) {
    router.registerRoute(route(ownerId), {
      ownerKind: "edge",
      ownerId,
      async dispatch({ node: current }) {
        calls.push(current.id);
        return { status: "verified", resultRefs: [`evidence:${current.id}`] };
      },
    });
  }
  let recoveries = 0;
  const scheduler = new DeviceTaskGraphScheduler({
    router,
    listGraphIds: () => ["graph-1", "graph-2"].filter(id => manager.get(id).nodes.some(item => item.status === "ready")),
    recoverExpired: () => {
      recoveries += 1;
      return [manager.get("graph-1")];
    },
    maxConcurrentGraphs: 2,
  });

  const firstTick = await scheduler.tick();
  assert.equal(recoveries, 1);
  assert.deepEqual(firstTick.selectedGraphIds, ["graph-1", "graph-2"]);
  assert.deepEqual(calls, ["first-a", "second-a"]);

  const secondTick = await scheduler.tick();
  assert.deepEqual(secondTick.selectedGraphIds, ["graph-1"]);
  assert.deepEqual(calls, ["first-a", "second-a", "first-b"]);
  assert.deepEqual(scheduler.activeGraphIds, []);
});

test("scheduler does not select a graph already being dispatched", async () => {
  const manager = new DeviceTaskGraphManager({ now: () => now });
  const current = node("slow", "edge-slow");
  manager.create(graph("graph-slow", [current]), [current]);
  const router = new DeviceTaskGraphRuntimeRouter(manager);
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  router.registerRoute(route("edge-slow"), {
    ownerKind: "edge",
    ownerId: "edge-slow",
    async dispatch() { await waiting; return { status: "verified" }; },
  });
  const scheduler = new DeviceTaskGraphScheduler({
    router,
    listGraphIds: () => ["graph-slow"],
  });
  const pending = scheduler.tick();
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual(scheduler.activeGraphIds, ["graph-slow"]);
  const skipped = await scheduler.tick();
  assert.deepEqual(skipped.selectedGraphIds, []);
  release();
  await pending;
  assert.deepEqual(scheduler.activeGraphIds, []);
});
