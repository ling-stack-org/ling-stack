import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  DeviceTaskGraphStoreError,
  DurableDeviceTaskGraphManager,
  SqliteDeviceTaskGraphStore,
} from "../dist/storage/sqlite/device-task-graph-store.js";

import { DeviceTaskGraphRuntimeRouter } from "../dist/device-task-graph-runtime.js";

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
    id: "graph-durable",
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

test("durable graph manager reopens, fences CAS, and reconciles expired leases", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-device-task-graph-"));
  const databasePath = join(directory, "graphs.sqlite");
  let now = Date.parse(baseTime);
  try {
    const firstStore = new SqliteDeviceTaskGraphStore({ databasePath });
    const first = new DurableDeviceTaskGraphManager({
      store: firstStore,
      now: () => new Date(now).toISOString(),
      leaseDurationMs: 1_000,
    });
    first.create(fixture().graph, fixture().nodes);
    const lease = first.acquire("graph-durable", "observe", "mobile", "phone-1", "lease-1");
    assert.equal(lease.attemptId, "graph-durable:observe:lease-1");
    const stale = firstStore.getVersioned("graph-durable");
    assert.equal(stale?.revision, 2);
    firstStore.close();

    now += 1_001;
    const reopenedStore = new SqliteDeviceTaskGraphStore({ databasePath });
    const reopened = new DurableDeviceTaskGraphManager({
      store: reopenedStore,
      now: () => new Date(now).toISOString(),
      leaseDurationMs: 1_000,
    });
    assert.equal(reopened.get("graph-durable").nodes.find(node => node.id === "observe")?.status, "running");
    const beforeRecovery = reopenedStore.getVersioned("graph-durable");
    const recovered = reopened.recoverExpired();
    assert.equal(recovered.length, 1);
    assert.equal(recovered[0]?.nodes.find(node => node.id === "observe")?.status, "unknown");
    assert.equal(reopenedStore.getVersioned("graph-durable")?.revision, (beforeRecovery?.revision ?? 0) + 1);
    assert.deepEqual(reopened.ready("graph-durable"), []);
    reopened.reconcileUnknown("graph-durable", "observe", "verified", ["evidence:recovered"]);
    assert.deepEqual(reopened.ready("graph-durable").map(node => node.id), ["repair"]);
    assert.throws(
      () => reopenedStore.save(reopened.get("graph-durable"), stale?.revision),
      (error: unknown) => error instanceof DeviceTaskGraphStoreError && error.code === "revision_conflict",
    );
    reopenedStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("read-only graph queries do not advance durable revisions", () => {
  const store = new SqliteDeviceTaskGraphStore();
  const manager = new DurableDeviceTaskGraphManager({ store, now: () => baseTime });
  try {
    manager.create(fixture().graph, fixture().nodes);
    const initial = store.getVersioned("graph-durable");
    assert.deepEqual(manager.ready("graph-durable").map(node => node.id), ["observe"]);
    const afterReady = store.getVersioned("graph-durable");
    assert.equal(afterReady?.revision, initial?.revision);
    assert.equal(afterReady?.record.graph.revision, initial?.record.graph.revision);

    const observationLease = manager.acquire("graph-durable", "observe", "mobile", "phone-1", "lease-observe");
    manager.complete("graph-durable", "observe", observationLease.leaseId, "verified", ["evidence:observe"]);
    const repairLease = manager.acquire("graph-durable", "repair", "edge", "edge-1", "lease-repair");
    manager.complete("graph-durable", "repair", repairLease.leaseId, "verified", ["evidence:repair"]);
    const beforeResult = store.getVersioned("graph-durable");
    const first = manager.result("graph-durable");
    const second = manager.result("graph-durable");
    assert.deepEqual(second, first);
    const afterResult = store.getVersioned("graph-durable");
    assert.equal(afterResult?.revision, beforeResult?.revision);
    assert.equal(afterResult?.record.graph.revision, beforeResult?.record.graph.revision);
  } finally {
    store.close();
  }
});

test("durable graph store rejects malformed persisted leases", () => {
  const store = new SqliteDeviceTaskGraphStore();
  const { graph, nodes } = fixture();
  assert.throws(
    () => store.save({
      graph,
      nodes,
      leases: [{
        graphId: graph.id,
        nodeId: "observe",
        ownerKind: "mobile",
        ownerId: "phone-1",
        leaseId: "lease-invalid",
        attemptId: "attempt-invalid",
        expiresAt: baseTime,
      }],
    }),
    (error: unknown) => error instanceof DeviceTaskGraphStoreError && error.code === "invalid_record",
  );
  store.close();
});

test("bound graph retry after a process interruption reuses the pending receipt and never repeats the owner call", async () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-task-graph-recovery-"));
  const databasePath = join(directory, "graph.sqlite");
  const { graph, nodes } = fixture();
  const binding = {
    deviceId: "linux-1", ownerScope: "installation-1", identityRevision: "i-1", lifecycleRevision: "life-1",
    connectionId: "alias-1", connectionRevision: "link-1", profileRevision: "p-1",
    capabilitySnapshotId: "snapshot-1", authorizationRevision: "grant-1",
  };
  const boundNodes = nodes.map(node => ({ ...node, capabilityId: node.capabilityId ?? "read.link", targetBinding: binding }));
  const route = { schemaVersion: "1.0" as const, ownerKind: "mobile" as const, ownerId: "phone-1",
    routeRevision: "route-1", status: "active" as const, updatedAt: baseTime };
  let calls = 0;
  let now = Date.parse(baseTime);
  let store = new SqliteDeviceTaskGraphStore({ databasePath });
  try {
    const manager = new DurableDeviceTaskGraphManager({ store, now: () => new Date(now).toISOString(), leaseDurationMs: 100 });
    manager.create(graph, boundNodes);
    assert.throws(() => manager.create(graph, nodes), { code: "revision_conflict" });
    const router = new DeviceTaskGraphRuntimeRouter(manager, { resolveTargetBinding: () => binding });
    let entered!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    router.registerRoute(route, { ...route, async dispatch() {
      calls++;
      entered();
      return new Promise<never>(() => {});
    } });
    void router.dispatchReady(graph.id);
    await started;
    const actionId = `${graph.id}:observe`;
    assert.equal(router.journal.get(actionId)?.status, "pending");
    store.close();
    store = new SqliteDeviceTaskGraphStore({ databasePath });
    now += 101;
    const restarted = new DurableDeviceTaskGraphManager({ store, now: () => new Date(now).toISOString() });
    assert.deepEqual(restarted.get(graph.id).nodes[0]?.targetBinding, binding);
    assert.equal(restarted.recoverExpired()[0]?.nodes[0]?.status, "unknown");
    const reopened = new DeviceTaskGraphRuntimeRouter(restarted, { resolveTargetBinding: () => binding });
    reopened.registerRoute(route, { ...route, async dispatch() { calls++; return { status: "verified" }; } });
    reopened.retryUnknown(graph.id, "observe", "evidence:recover");
    const replay = await reopened.dispatchReady(graph.id);
    assert.equal(replay.graph.nodes[0]?.status, "unknown");
    assert.equal(calls, 1);
    reopened.reconcileUnknown(graph.id, "observe", "verified", ["readback:observed"]);
    assert.equal(reopened.journal.get(actionId)?.status, "verified");
    assert.deepEqual(restarted.ready(graph.id).map(node => node.id), ["repair"]);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a recovered graph with no dispatch receipt requires readback instead of redispatch", () => {
  const store = new SqliteDeviceTaskGraphStore();
  try {
    const manager = new DurableDeviceTaskGraphManager({ store, now: () => baseTime });
    const { graph, nodes } = fixture();
    manager.create(graph, nodes);
    const lease = manager.acquire(graph.id, "observe", "mobile", "phone-1", "lease-1");
    manager.complete(graph.id, "observe", lease.leaseId, "unknown");
    const router = new DeviceTaskGraphRuntimeRouter(manager);
    assert.throws(() => router.retryUnknown(graph.id, "observe", "readback:ambiguous"), { code: "recovery_required" });
    assert.throws(() => router.reconcileUnknown(graph.id, "observe", "verified", []), { code: "recovery_required" });
    const recovered = router.reconcileUnknown(graph.id, "observe", "verified", ["readback:verified"]);
    assert.deepEqual(recovered.nodes[0]?.resultRefs, ["readback:verified"]);
    assert.equal(router.journal.list().length, 0);
  } finally {
    store.close();
  }
});

test("the first committed cancellation or dispatch result survives its late competing response and SQLite reopen", async t => {
  for (const cancellationWins of [true, false]) {
    await t.test(cancellationWins ? "cancellation acknowledged first" : "dispatch completed first", async t => {
      const directory = mkdtempSync(join(tmpdir(), "ling-graph-cancel-race-"));
      const path = join(directory, "graph.sqlite");
      let store = new SqliteDeviceTaskGraphStore({ databasePath: path });
      t.after(() => { store.close(); rmSync(directory, { recursive: true, force: true }); });
      const manager = new DurableDeviceTaskGraphManager({ store, now: () => baseTime });
      const { graph, nodes } = fixture();
      manager.create(graph, nodes);
      const router = new DeviceTaskGraphRuntimeRouter(manager);
      let startDispatch!: () => void;
      let startCancel!: () => void;
      let endDispatch!: () => void;
      let endCancel!: () => void;
      const dispatching = new Promise<void>(resolve => { startDispatch = resolve; });
      const cancelling = new Promise<void>(resolve => { startCancel = resolve; });
      const dispatched = new Promise<void>(resolve => { endDispatch = resolve; });
      const cancelled = new Promise<void>(resolve => { endCancel = resolve; });
      const owner = { ownerKind: "mobile" as const, ownerId: "phone-1" };
      router.registerRoute({ schemaVersion: "1.0", ...owner, routeRevision: "1", status: "active", updatedAt: baseTime }, {
        ...owner,
        async dispatch() { startDispatch(); await dispatched; return { status: "verified", resultRefs: ["readback:dispatch"] }; },
        async cancel() { startCancel(); await cancelled; return { status: "cancelled", resultRefs: ["ack:cancel"] }; },
      });
      const execution = router.dispatchReady(graph.id);
      await dispatching;
      const cancellation = router.cancelRunning(graph.id, "observe");
      await cancelling;
      if (cancellationWins) {
        endCancel();
        await cancellation;
        endDispatch();
      } else {
        endDispatch();
        await execution;
        endCancel();
      }
      await Promise.all([execution, cancellation]);
      store.close();
      store = new SqliteDeviceTaskGraphStore({ databasePath: path });
      const reopened = new DurableDeviceTaskGraphManager({ store });
      const status = cancellationWins ? "cancelled" : "verified";
      assert.equal(reopened.get(graph.id).nodes.find(node => node.id === "observe")?.status, status);
      const receipt = reopened.dispatchJournal.get(`${graph.id}:observe`);
      assert.equal(receipt?.status, status);
      assert.deepEqual(new Set(receipt?.resultRefs), new Set(["ack:cancel", "readback:dispatch"]));
    });
  }
});
