import assert from "node:assert/strict";
import test from "node:test";

import { LingServerRelayAffinityError, LingServerRelayAffinityV1 } from "../dist/ling-server-relay-affinity.js";

test("relay affinity is deterministic across worker instances", () => {
  const options = { serverId: "server-1", workerId: "worker-a", workerIds: ["worker-a", "worker-b", "worker-c"] };
  const first = new LingServerRelayAffinityV1(options);
  const second = new LingServerRelayAffinityV1({ ...options, workerId: "worker-b" });
  for (const routeId of ["route-1", "route-2", "route-3", "route-4"]) {
    assert.equal(first.ownerFor(routeId) === "worker-a", first.canOpen(routeId));
    assert.equal(second.ownerFor(routeId) === "worker-b", second.canOpen(routeId));
    assert.equal(first.ownerFor(routeId), second.ownerFor(routeId));
  }
});

test("draining workers keep existing routes and reject new routes", () => {
  const affinity = new LingServerRelayAffinityV1({ serverId: "server-1", workerId: "worker-a", workerIds: ["worker-a"] });
  affinity.openRoute("route-1");
  const snapshot = affinity.beginDrain(10_000);
  assert.equal(snapshot.state, "draining");
  assert.equal(snapshot.activeRouteCount, 1);
  affinity.assertCanUse("route-1");
  assert.throws(() => affinity.assertCanOpen("route-2"), (error: unknown) =>
    error instanceof LingServerRelayAffinityError && error.code === "worker_draining");
  affinity.closeRoute("route-1");
  assert.equal(affinity.snapshot().activeRouteCount, 0);
});

test("a worker rejects routes owned by another worker", () => {
  const affinity = new LingServerRelayAffinityV1({ serverId: "server-1", workerId: "worker-a", workerIds: ["worker-a", "worker-b"] });
  const routeId = ["route-1", "route-2", "route-3", "route-4"].find(route => affinity.ownerFor(route) === "worker-b")!;
  assert.ok(routeId);
  assert.throws(() => affinity.assertCanOpen(routeId), (error: unknown) =>
    error instanceof LingServerRelayAffinityError && error.code === "worker_not_assigned");
});
