import assert from "node:assert/strict";
import test from "node:test";

import {
  DeviceTaskGraphCoordinator,
  DeviceTaskGraphManager,
  DeviceTaskGraphRuntimeError,
  DeviceTaskGraphRuntimeRouter,
  DurableDeviceTaskGraphManager,
  InMemoryDeviceTaskGraphDispatchJournal,
  SqliteDeviceTaskGraphStore,
} from "../dist/index.js";
import type { DeviceTaskGraphNodeV1, DeviceTaskGraphTargetBindingV1 } from "@ling-stack/contracts";

const baseNow = "2026-11-30T12:00:00.000Z";

function graphFixture(nodes: readonly DeviceTaskGraphNodeV1[]) {
  return {
    schemaVersion: "1.0" as const,
    id: `graph-${nodes.map(node => node.id).join("-")}`,
    revision: "1",
    requestingPrincipal: "user-1",
    coordinatingHostKind: "mobile" as const,
    coordinatingHostId: "phone-1",
    goal: "run a cross-runtime graph",
    nodeIds: nodes.map(node => node.id),
    edges: [],
    status: "planned" as const,
    updatedAt: baseNow,
  };
}

function node(id: string, ownerKind: DeviceTaskGraphNodeV1["ownerKind"], ownerId: string): DeviceTaskGraphNodeV1 {
  return {
    schemaVersion: "1.0",
    id,
    revision: "1",
    kind: "device_action",
    ownerKind,
    ownerId,
    targetDeviceId: "linux-1",
    capabilityId: `capability.${id}`,
    dependencyNodeIds: [],
    status: "planned",
    resultRefs: [],
  };
}

function route(ownerKind: DeviceTaskGraphNodeV1["ownerKind"], ownerId: string, revision: string, status: "active" | "offline" | "revoked" = "active") {
  return {
    schemaVersion: "1.0" as const,
    ownerKind,
    ownerId,
    routeRevision: revision,
    status,
    updatedAt: baseNow,
  };
}

test("router dispatches daemon, mobile, and edge nodes through their declared routes", async () => {
  const manager = new DeviceTaskGraphManager({ now: () => baseNow });
  const nodes = [node("daemon-node", "daemon", "daemon-1"), node("mobile-node", "mobile", "phone-1"), node("edge-node", "edge", "edge-1")];
  const graph = graphFixture(nodes);
  manager.create(graph, nodes);
  const calls: string[] = [];
  const router = new DeviceTaskGraphRuntimeRouter(manager);
  for (const item of [
    ["daemon", "daemon-1", "daemon-route"],
    ["mobile", "phone-1", "mobile-route"],
    ["edge", "edge-1", "edge-route"],
  ] as const) {
    router.registerRoute(route(item[0], item[1], item[2]), {
      ownerKind: item[0], ownerId: item[1],
      async dispatch({ node: current }) {
        calls.push(current.id);
        return { status: "verified", resultRefs: [`evidence:${current.id}`] };
      },
    });
  }
  const report = await router.dispatchReady(graph.id);
  assert.deepEqual(report.dispatchedNodeIds, ["daemon-node", "mobile-node", "edge-node"]);
  assert.deepEqual(calls, ["daemon-node", "mobile-node", "edge-node"]);
  assert.equal(manager.result(graph.id).status, "succeeded");
});

test("offline and revoked routes become unknown without invoking their executors", async () => {
  const manager = new DeviceTaskGraphManager({ now: () => baseNow });
  const nodes = [node("offline-node", "mobile", "phone-1"), node("revoked-node", "edge", "edge-1")];
  const graph = graphFixture(nodes);
  manager.create(graph, nodes);
  let calls = 0;
  const router = new DeviceTaskGraphRuntimeRouter(manager);
  router.registerRoute(route("mobile", "phone-1", "r1", "offline"), { ownerKind: "mobile", ownerId: "phone-1", async dispatch() { calls += 1; return { status: "verified" }; } });
  router.registerRoute(route("edge", "edge-1", "r1", "revoked"), { ownerKind: "edge", ownerId: "edge-1", async dispatch() { calls += 1; return { status: "verified" }; } });
  await router.dispatchReady(graph.id);
  assert.equal(calls, 0);
  assert.deepEqual(manager.get(graph.id).nodes.map(current => current.status), ["unknown", "unknown"]);
});

test("route replacement during execution fences the outcome to unknown and preserves partial evidence", async () => {
  const manager = new DeviceTaskGraphManager({ now: () => baseNow });
  const currentNode = node("edge-node", "edge", "edge-1");
  const graph = graphFixture([currentNode]);
  manager.create(graph, [currentNode]);
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const router = new DeviceTaskGraphRuntimeRouter(manager);
  router.registerRoute(route("edge", "edge-1", "r1"), {
    ownerKind: "edge", ownerId: "edge-1",
    async dispatch() { await waiting; return { status: "partial", resultRefs: ["capture:before-reconnect"] }; },
  });
  const pending = router.dispatchReady(graph.id);
  await new Promise<void>(resolve => setImmediate(resolve));
  router.registry.replace(route("edge", "edge-1", "r2"), {
    ownerKind: "edge", ownerId: "edge-1", async dispatch() { return { status: "verified" }; },
  });
  release();
  await pending;
  const result = manager.get(graph.id);
  assert.equal(result.nodes[0]?.status, "unknown");
  assert.deepEqual(result.nodes[0]?.resultRefs, ["capture:before-reconnect"]);
  assert.equal(router.journal.get(`${graph.id}:edge-node`)?.status, "unknown");
});

test("unknown retry with the same idempotency key returns the existing receipt without a second mutation", async () => {
  const manager = new DeviceTaskGraphManager({ now: () => baseNow });
  const currentNode = node("edge-node", "edge", "edge-1");
  const graph = graphFixture([currentNode]);
  manager.create(graph, [currentNode]);
  let calls = 0;
  const router = new DeviceTaskGraphRuntimeRouter(manager);
  router.registerRoute(route("edge", "edge-1", "r1"), {
    ownerKind: "edge", ownerId: "edge-1",
    async dispatch() { calls += 1; return { status: "unknown", resultRefs: ["receipt:ambiguous"] }; },
  });
  await router.dispatchReady(graph.id);
  router.retryUnknown(graph.id, currentNode.id, "evidence:recovered");
  await router.dispatchReady(graph.id);
  assert.equal(calls, 1);
  assert.equal(manager.get(graph.id).nodes[0]?.status, "unknown");
  assert.deepEqual(manager.get(graph.id).nodes[0]?.resultRefs, ["receipt:ambiguous", "evidence:recovered"]);
});

test("journal rejects an action id reused with a different payload", () => {
  const journal = new InMemoryDeviceTaskGraphDispatchJournal();
  const common = {
    actionId: "graph-1:node-1", graphId: "graph-1", nodeId: "node-1", ownerKind: "mobile" as const,
    ownerId: "phone-1", idempotencyKey: "graph-1:node-1", routeRevision: "r1", attemptId: "a1", leaseId: "l1",
    issuedAt: baseNow,
  };
  journal.begin({ ...common, payload: { command: "read" } });
  assert.throws(() => journal.begin({ ...common, payload: { command: "write" } }), { code: "idempotency_conflict" });
});

test("lease expiry turns a late owner response into unknown without a second call", async () => {
  let nowMs = Date.parse(baseNow);
  const manager = new DeviceTaskGraphManager({ now: () => new Date(nowMs).toISOString(), leaseDurationMs: 1 });
  const currentNode = node("edge-node", "edge", "edge-1");
  const graph = graphFixture([currentNode]);
  manager.create(graph, [currentNode]);
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  let calls = 0;
  const router = new DeviceTaskGraphRuntimeRouter(manager, { now: () => new Date(nowMs).toISOString() });
  router.registerRoute(route("edge", "edge-1", "r1"), {
    ownerKind: "edge", ownerId: "edge-1",
    async dispatch() { calls += 1; await waiting; return { status: "verified", resultRefs: ["evidence:late"] }; },
  });
  const pending = router.dispatchReady(graph.id);
  await new Promise<void>(resolve => setImmediate(resolve));
  nowMs += 10;
  release();
  const report = await pending;
  assert.deepEqual(report.dispatchedNodeIds, []);
  assert.deepEqual(report.skippedNodeIds, ["edge-node"]);
  assert.equal(calls, 1);
  assert.equal(manager.get(graph.id).nodes[0]?.status, "unknown");
  assert.equal(router.journal.get(`${graph.id}:edge-node`)?.status, "unknown");
});

test("cancellation is fenced when the owner route revision changes", async () => {
  const manager = new DeviceTaskGraphManager({ now: () => baseNow });
  const currentNode = node("edge-node", "edge", "edge-1");
  const graph = graphFixture([currentNode]);
  manager.create(graph, [currentNode]);
  const router = new DeviceTaskGraphRuntimeRouter(manager);
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  router.registerRoute(route("edge", "edge-1", "r1"), {
    ownerKind: "edge", ownerId: "edge-1",
    async dispatch() { await waiting; return { status: "unknown" }; },
    async cancel() { return { status: "cancelled" }; },
  });
  const pending = router.dispatchReady(graph.id);
  await new Promise<void>(resolve => setImmediate(resolve));
  const running = manager.get(graph.id);
  assert.equal(running.nodes[0]?.status, "running");
  router.registry.replace(route("edge", "edge-1", "r2"), {
    ownerKind: "edge", ownerId: "edge-1", async dispatch() { return { status: "verified" }; }, async cancel() { return { status: "cancelled" }; },
  });
  const cancelled = await router.cancelRunning(graph.id, "edge-node");
  release();
  await pending;
  assert.equal(cancelled.nodes[0]?.status, "unknown");
});

test("reconciliation settles the receipt and graph with fresh evidence", async () => {
  const manager = new DeviceTaskGraphManager({ now: () => baseNow });
  const currentNode = node("edge-node", "edge", "edge-1");
  const graph = graphFixture([currentNode]);
  manager.create(graph, [currentNode]);
  const router = new DeviceTaskGraphRuntimeRouter(manager);
  router.registerRoute(route("edge", "edge-1", "r1"), { ownerKind: "edge", ownerId: "edge-1", async dispatch() { return { status: "unknown" }; } });
  await router.dispatchReady(graph.id);
  router.reconcileUnknown(graph.id, currentNode.id, "verified", ["readback:verified"]);
  assert.equal(manager.get(graph.id).nodes[0]?.status, "verified");
  assert.equal(router.journal.get(`${graph.id}:edge-node`)?.status, "verified");
});


const selectedTarget: DeviceTaskGraphTargetBindingV1 = {
  deviceId: "linux-1", ownerScope: "installation-1", identityRevision: "i-1", lifecycleRevision: "life-1",
  componentId: "channel-1", componentRevision: "component-1", connectionId: "alias-1", connectionRevision: "link-1",
  capabilitySnapshotId: "snapshot-1", profileRevision: "profile-1", authorizationRevision: "grant-1",
};

test("an expired SQLite dispatch stays unknown after a retry on a revoked route", async t => {
  let now = Date.parse(baseNow);
  const store = new SqliteDeviceTaskGraphStore();
  t.after(() => store.close());
  const manager = new DurableDeviceTaskGraphManager({ store, now: () => new Date(now).toISOString(), leaseDurationMs: 10 });
  const selected = { ...node("read", "edge", "edge-1"), targetBinding: selectedTarget };
  const graph = graphFixture([selected]);
  manager.create(graph, [selected]);
  let calls = 0;
  let current: DeviceTaskGraphTargetBindingV1 | undefined = selectedTarget;
  const router = new DeviceTaskGraphRuntimeRouter(manager, { resolveTargetBinding: () => current });
  router.registerRoute(route("edge", "edge-1", "r1"), {
    ownerKind: "edge", ownerId: "edge-1",
    async dispatch() {
      calls++;
      now += 10;
      return { status: "verified", resultRefs: ["late-read"] };
    },
  });
  const first = await router.dispatchReady(graph.id);
  const actionId = `${graph.id}:read`;
  const receipt = router.journal.get(actionId);
  assert.equal(first.graph.nodes[0]?.status, "unknown");
  assert.equal(receipt?.status, "unknown");
  assert.equal(receipt?.attemptId, first.graph.nodes[0]?.attemptId);
  current = undefined;
  router.registry.setStatus("edge", "edge-1", "revoked", "r2", manager.now());
  router.retryUnknown(graph.id, selected.id, "readback:inconclusive");
  const replay = await router.dispatchReady(graph.id);
  assert.notEqual(replay.graph.nodes[0]?.attemptId, receipt?.attemptId);
  assert.equal(replay.graph.nodes[0]?.status, "unknown");
  assert.deepEqual(router.journal.get(actionId), receipt);
  assert.equal(calls, 1);
});

test("a verified target-bound receipt needs the same attempt, live route and current grant for replay", async () => {
  const journal = new InMemoryDeviceTaskGraphDispatchJournal();
  const selected = { ...node("read", "edge", "edge-1"), targetBinding: selectedTarget };
  const graph = graphFixture([selected]);
  let calls = 0;
  async function dispatch(leaseId: string, current: DeviceTaskGraphTargetBindingV1 | undefined,
    revision = "r1", status: "active" | "revoked" = "active") {
    const manager = new DeviceTaskGraphManager({ now: () => baseNow });
    manager.create(graph, [selected]);
    const router = new DeviceTaskGraphRuntimeRouter(manager, {
      journal, leaseId: () => leaseId, resolveTargetBinding: () => current,
    });
    router.registerRoute(route("edge", "edge-1", revision, status), {
      ownerKind: "edge", ownerId: "edge-1",
      async dispatch() { calls++; return { status: "verified", resultRefs: ["original-read"] }; },
    });
    return (await router.dispatchReady(graph.id)).graph.nodes[0]!;
  }
  const first = await dispatch("lease-1", selectedTarget);
  assert.equal(first.status, "verified");
  const original = journal.list();
  assert.equal((await dispatch("lease-2", selectedTarget)).status, "unknown");
  assert.equal((await dispatch("lease-1", undefined)).status, "unknown");
  assert.equal((await dispatch("lease-1", { ...selectedTarget, authorizationRevision: "revoked" })).status, "unknown");
  assert.equal((await dispatch("lease-1", selectedTarget, "r2")).status, "unknown");
  assert.equal((await dispatch("lease-1", selectedTarget, "r1", "revoked")).status, "unknown");
  assert.deepEqual(await dispatch("lease-1", selectedTarget), first);
  assert.deepEqual(journal.list(), original);
  assert.equal(calls, 1);
});

test("coordinator fences every selected target dimension and fails closed without an owner resolver", async () => {
  const selected = { ...node("read", "edge", "edge-1"), targetBinding: selectedTarget };
  const differentBindings = Object.keys(selectedTarget).map(key => ({ ...selectedTarget, [key]: "replacement" }));
  for (const current of [undefined, ...differentBindings, selectedTarget]) {
    const graph = graphFixture([selected]);
    const manager = new DeviceTaskGraphManager();
    manager.create(graph, [selected]);
    const coordinator = new DeviceTaskGraphCoordinator(manager, current && {
      resolveTargetBinding: (request, target) => {
        assert.equal(request.requestingPrincipal, graph.requestingPrincipal);
        assert.equal(target.ownerId, selected.ownerId);
        return current;
      },
    });
    let calls = 0;
    const report = await coordinator.dispatchReady(graph.id, [{
      ownerKind: selected.ownerKind, ownerId: selected.ownerId,
      async dispatch() { calls++; return { status: "verified" }; },
    }]);
    assert.equal(calls, current === selectedTarget ? 1 : 0);
    assert.equal(report.graph.nodes[0]?.status, current === selectedTarget ? "verified" : "unknown");
  }
});

test("a revoked target blocks owner cancellation and fences the in-flight receipt with its evidence", async () => {
  const selected = { ...node("read", "edge", "edge-1"), targetBinding: selectedTarget };
  const graph = graphFixture([selected]);
  const manager = new DeviceTaskGraphManager();
  manager.create(graph, [selected]);
  let current: DeviceTaskGraphTargetBindingV1 | undefined = selectedTarget;
  const router = new DeviceTaskGraphRuntimeRouter(manager, { resolveTargetBinding: () => current });
  let release!: () => void;
  const execution = new Promise<void>(resolve => { release = resolve; });
  let notifyStarted!: () => void;
  const started = new Promise<void>(resolve => { notifyStarted = resolve; });
  let cancellations = 0;
  router.registerRoute(route("edge", "edge-1", "route-1"), {
    ownerKind: "edge", ownerId: "edge-1",
    async dispatch() { notifyStarted(); await execution; return { status: "verified", resultRefs: ["evidence:read"] }; },
    async cancel() { cancellations++; return { status: "cancelled" }; },
  });
  const dispatch = router.dispatchReady(graph.id);
  await started;
  current = undefined;
  assert.equal((await router.cancelRunning(graph.id, selected.id)).nodes[0]?.status, "unknown");
  assert.equal(cancellations, 0);
  release();
  await dispatch;
  const receipt = router.journal.get(`${graph.id}:${selected.id}`);
  assert.equal(receipt?.status, "unknown");
  assert.deepEqual(receipt?.resultRefs, ["evidence:read"]);
});

test("reusing a graph action with a different target binding conflicts even when both bindings are current", async () => {
  const journal = new InMemoryDeviceTaskGraphDispatchJournal();
  let calls = 0;
  async function dispatch(binding: DeviceTaskGraphTargetBindingV1) {
    const selected = { ...node("read", "edge", "edge-1"), targetBinding: binding };
    const graph = graphFixture([selected]);
    const manager = new DeviceTaskGraphManager();
    manager.create(graph, [selected]);
    const router = new DeviceTaskGraphRuntimeRouter(manager, { journal, resolveTargetBinding: () => binding });
    router.registerRoute(route("edge", "edge-1", "route-1"), {
      ownerKind: "edge", ownerId: "edge-1", async dispatch() { calls++; return { status: "verified" }; },
    });
    await router.dispatchReady(graph.id);
  }
  await dispatch(selectedTarget);
  await assert.rejects(dispatch({ ...selectedTarget, capabilitySnapshotId: "snapshot-2" }), { code: "idempotency_conflict" });
  assert.equal(calls, 1);
});

test("dispatch separates ambiguous graph and node IDs, reuses legacy receipts and bounds long wire identities", async () => {
  const manager = new DeviceTaskGraphManager({ now: () => baseNow });
  const router = new DeviceTaskGraphRuntimeRouter(manager, { now: () => baseNow });
  const owner = { ownerKind: "edge" as const, ownerId: "edge-1" };
  const keys: string[] = [];
  router.registerRoute(route("edge", owner.ownerId, "r1"), { ...owner,
    async dispatch({ idempotencyKey }) { keys.push(idempotencyKey!); return { status: "verified" }; },
  });
  const graphs = [["a:b", "c"], ["a", "b:c"], ["g".repeat(500), "n".repeat(500)]];
  for (const [graphId, nodeId] of graphs) {
    const item = node(nodeId!, "edge", owner.ownerId);
    manager.create({ ...graphFixture([item]), id: graphId! }, [item]);
  }
  const first = manager.get("a:b").nodes[0]!;
  const legacy = "a:b:c";
  router.journal.begin({ ...owner, actionId: legacy, graphId: "a:b", nodeId: "c", idempotencyKey: legacy, routeRevision: "r1",
    issuedAt: baseNow, attemptId: "prior-attempt", leaseId: "prior-lease", payload: {
      id: first.id, kind: first.kind, ...owner, targetDeviceId: first.targetDeviceId, capabilityId: first.capabilityId,
      dependencyNodeIds: first.dependencyNodeIds, approvalId: first.approvalId,
    } });
  router.journal.settle(legacy, "verified", ["prior-observation"], baseNow);
  for (const [id] of graphs) assert.equal((await router.dispatchReady(id!)).graph.nodes[0]?.status, "verified");
  assert.deepEqual(manager.get("a:b").nodes[0]?.resultRefs, ["prior-observation"]);
  assert.equal(new Set(keys).size, 2);
  assert.ok(keys.every(key => key.length <= 256 && key !== legacy));
  assert.equal(router.journal.list().length, 3);
});

test("concurrent dispatch of independent siblings returns their shared completion", async () => {
  const manager = new DeviceTaskGraphManager({ now: () => baseNow });
  const nodes = [node("first", "edge", "bridge"), node("second", "edge", "bridge")];
  const graph = graphFixture(nodes);
  manager.create(graph, nodes);
  const router = new DeviceTaskGraphRuntimeRouter(manager);
  const calls: string[] = [];
  let release!: () => void;
  const first = new Promise<void>(resolve => { release = resolve; });
  router.registerRoute(route("edge", "bridge", "1"), {
    ownerKind: "edge", ownerId: "bridge", async dispatch({ node }) {
      calls.push(node.id);
      if (node.id === "first") await first;
      return { status: "verified" };
    },
  });
  const left = router.dispatchReady(graph.id);
  await router.dispatchReady(graph.id);
  release();
  const completed = await left;
  assert.equal(completed.graph.graph.status, "succeeded");
  assert.deepEqual(calls, ["first", "second"]);
});
