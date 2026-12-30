import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import type {
  DeviceTaskGraphNodeV1, DeviceTaskGraphTargetBindingV1, DeviceTaskGraphV1, EdgeRuntimeOperationRequestV1,
} from "@ling-stack/contracts";
import {
  createEdgeGraphObservationRouter, deviceCapabilityBindingDigest, deviceGraphActionId, deviceGraphAttemptId,
  dispatchLeasedEdgeObservation, DurableDeviceTaskGraphManager,
  edgeGraphOperationId, EdgeRuntimeExecutor, EdgeRuntimeManager, ModbusTcpDeviceAdapter, SqliteDeviceTaskGraphStore,
  SqliteEdgeRuntimeStore, type EdgeGraphObservationRouterOptions, type EdgeRuntimeBridgeExecutionV1,
  type LeasedEdgeObservationAssignment,
} from "../dist/index.js";

const identity = {
  runtimeId: "edge-1", ownerScope: "workspace", runtimeEpoch: 1, kind: "linux_edge",
  publicKeyFingerprint: "key-1", contractMajor: 1, runtimeVersion: "1.0.0",
} as const;
const binding = {
  runtimeId: identity.runtimeId, bindingId: "local-1", transport: "local_process", channelRef: "local://registers",
  deviceId: "sensor-1", connectionRevision: "connection-1", protocolProfileId: "modbus", active: true,
} as const;
const { manifest } = new ModbusTcpDeviceAdapter({ resolveConnection() { throw new Error("unexpected adapter connection"); } });
const snapshot = {
  snapshotId: "snapshot-1", deviceId: binding.deviceId, adapterId: manifest.adapterId, adapterVersion: manifest.adapterVersion,
  contractMajor: manifest.contractMajor, connectionRevision: binding.connectionRevision, capabilities: manifest.capabilities,
  observedAt: "2026-12-01T00:00:00Z", freshnessUntil: "2026-12-01T01:00:00Z",
};
const capabilityId = "modbus.read_holding_registers";
const readCapability = snapshot.capabilities.find(item => item.id === capabilityId)!;
const targetBinding = {
  deviceId: binding.deviceId, ownerScope: identity.ownerScope, identityRevision: "sensor-r1", lifecycleRevision: "active-r2",
  connectionId: binding.bindingId, connectionRevision: binding.connectionRevision, profileRevision: "sensor-profile-r3",
  capabilitySnapshotId: snapshot.snapshotId, capabilityDigest: deviceCapabilityBindingDigest(snapshot, readCapability),
  authorizationRevision: "read-grant-1",
};

function fixture(t: TestContext, duringRead?: () => EdgeRuntimeBridgeExecutionV1) {
  const store = new SqliteDeviceTaskGraphStore();
  let currentTime = snapshot.observedAt;
  const now = () => currentTime;
  const graphs = new DurableDeviceTaskGraphManager({ store, now });
  const edge = new SqliteEdgeRuntimeStore({ database: store.database });
  const manager = new EdgeRuntimeManager({ store: edge, now });
  const { runtimeId, ownerScope, publicKeyFingerprint } = identity;
  manager.enroll(identity, {
    runtimeId, ownerScope, grantId: "enrollment", challengeNonce: "challenge", allowedTransports: ["local_process"],
    issuedAt: now(), expiresAt: snapshot.freshnessUntil,
  }, { runtimeId, publicKeyFingerprint, challengeNonce: "challenge", verifiedAt: now() });
  manager.bind(runtimeId, binding);
  const requests: EdgeRuntimeOperationRequestV1[] = [];
  const executor = new EdgeRuntimeExecutor({
    runtimeId, manager, now, bridge: {
      async execute(request) {
        requests.push(request);
        return duringRead ? duringRead() : { status: "completed", result: { values: [42] } };
      },
    },
  });
  executor.start();
  t.after(() => { executor.stop(); store.close(); });
  const authority: { current?: DeviceTaskGraphTargetBindingV1 } = { current: targetBinding };
  const options: EdgeGraphObservationRouterOptions = {
    graphs, executor, identity, binding, targetBinding, snapshot, capabilityId,
    resolveTargetBinding: () => authority.current,
    matchesReadback: value => !!value && typeof value === "object" && "values" in value
      && Array.isArray(value.values) && value.values.length === 1 && value.values[0] === 42,
  };
  const router = createEdgeGraphObservationRouter(options);
  async function run(graphId: string, node: Partial<DeviceTaskGraphNodeV1> = {}, principal: string = ownerScope) {
    graphs.create({
      schemaVersion: "1.0", id: graphId, revision: "1", requestingPrincipal: principal, coordinatingHostKind: "edge",
      coordinatingHostId: runtimeId, goal: "Read one register", nodeIds: ["read"], edges: [], status: "planned", updatedAt: now(),
    }, [{
      schemaVersion: "1.0", id: "read", revision: "1", kind: "observation", ownerKind: "edge", ownerId: runtimeId,
      targetDeviceId: binding.deviceId, capabilityId, targetBinding, dependencyNodeIds: [], status: "planned",
      resultRefs: [], ...node,
    }]);
    const report = await router.dispatchReady(graphId);
    const receipt = graphs.dispatchJournal.get(graphId + ":read");
    assert.ok(receipt);
    assert.equal(receipt.status, report.graph.nodes[0]?.status);
    return receipt;
  }
  return {
    authority, edge, executor, manager, options, requests, router, run,
    advance: (ms: number) => { currentTime = new Date(Date.parse(currentTime) + ms).toISOString(); },
    expire: () => { currentTime = snapshot.freshnessUntil; },
  };
}

test("Edge observation records the exact graph attempt and reads each register only once across repeat dispatch", async t => {
  const { executor, run, requests, edge, router } = fixture(t);
  for (let i = 0; i < 1000; i++) executor.heartbeat();
  const receipt = await run("g");
  assert.equal(receipt.status, "verified");
  assert.deepEqual((await router.dispatchReady("g")).dispatchedNodeIds, []);
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.kind, "observe");
  assert.equal(requests[0]?.operationId, receipt.attemptId);
  assert.equal(requests[0]?.idempotencyKey, receipt.actionId);
  assert.deepEqual(requests[0]?.payload, { capabilityId, capabilitySnapshotId: snapshot.snapshotId });
  const event = edge.openEventStream(identity.runtimeId).events(1002).at(-1)!;
  assert.equal(event.attemptId, receipt.attemptId);
  assert.equal(event.kind, "action_receipt");
  assert.deepEqual(receipt.resultRefs, [event.eventId]);
  assert.ok(!JSON.stringify(event.payload).includes("values"));
});

test("long graph attempts preserve the full receipt identity while Edge operations and events fit the wire limit", async t => {
  const { run, requests, edge } = fixture(t);
  for (const length of [128, 129, 256]) {
    const receipt = await run("g".repeat(length - ":read:".length - 36));
    assert.equal(receipt.status, "verified");
    assert.equal(receipt.attemptId?.length, length);
    const operationId = edgeGraphOperationId(receipt.attemptId!);
    if (length === 128) assert.equal(operationId, receipt.attemptId);
    else assert.match(operationId, /^operation\.[0-9a-f]{64}$/u);
    assert.equal(requests.at(-1)?.operationId, operationId);
    const event = edge.openEventStream(identity.runtimeId).events().at(-1)!;
    assert.equal(event.attemptId, operationId);
    assert.deepEqual(receipt.resultRefs, [event.eventId]);
  }
});

test("Edge refuses write capabilities, mismatched snapshots and mismatched owners before I/O", t => {
  const { options, requests } = fixture(t);
  const write = manifest.capabilities.find(item => item.id === "modbus.write_single_register")!;
  for (const changed of [
    { capabilityId: write.id, targetBinding: { ...targetBinding, capabilityDigest: deviceCapabilityBindingDigest(snapshot, write) } },
    { snapshot: { ...snapshot, connectionRevision: "changed" } },
    { identity: { ...identity, ownerScope: "other" } },
    { targetBinding: { ...targetBinding, capabilityDigest: undefined } },
  ]) {
    assert.throws(() => createEdgeGraphObservationRouter({ ...options, ...changed }), { code: "invalid_route" });
  }
  assert.equal(requests.length, 0);
});

test("Edge rejects unbound, non-observation, stale and unauthorized graph nodes without contacting the bridge", async t => {
  const f = fixture(t);
  assert.equal((await f.run("unbound", { targetBinding: undefined })).status, "unknown");
  assert.equal((await f.run("action", { kind: "device_action" })).status, "unknown");
  assert.equal((await f.run("principal", {}, "other")).status, "unknown");
  assert.equal((await f.run("capability", { capabilityId: "modbus.write_single_register" })).status, "unknown");
  assert.equal((await f.run("stale", { targetBinding: { ...targetBinding, lifecycleRevision: "changed" } })).status, "unknown");
  f.authority.current = { ...targetBinding, authorizationRevision: "changed" };
  assert.equal((await f.run("grant")).status, "unknown");
  f.authority.current = targetBinding;
  const registered = f.manager.get(identity.runtimeId)!;
  f.edge.write({ ...registered, bindings: [{ ...binding, channelRef: "local://other" }] });
  assert.equal((await f.run("rebound")).status, "unknown");
  f.edge.write(registered);
  f.expire();
  assert.equal((await f.run("expired")).status, "unknown");
  assert.equal(f.requests.length, 0);
});

test("Edge fences a grant withdrawal or route change during the read", async t => {
  for (const changed of ["grant", "route", "identity"]) {
    const f = fixture(t, () => {
      if (changed === "grant") f.authority.current = undefined;
      else if (changed === "route") f.router.registry.setStatus("edge", identity.runtimeId, "revoked", "connection-2", snapshot.observedAt);
      else f.edge.write({ ...f.manager.get(identity.runtimeId)!, identity: { ...identity, publicKeyFingerprint: "key-2" } });
      return { status: "completed", result: { values: [42] } };
    });
    assert.equal((await f.run(changed)).status, "unknown");
    assert.equal(f.requests.length, 1);
  }
});

test("Edge never verifies an ambiguous operation, absent readback, failed comparison or missing event", async t => {
  const cases: [EdgeRuntimeBridgeExecutionV1, string][] = [
    [{ status: "uncertain", result: { values: [42] } }, "unknown"],
    [{ status: "completed" }, "unknown"],
    [{ status: "completed", errorCode: "target_changed", result: { values: [42] } }, "unknown"],
    [{ status: "completed", result: { values: [7] } }, "failed"],
    [{ status: "rejected" }, "failed"],
    [{ status: "cancelled" }, "cancelled"],
  ];
  for (const [execution, status] of cases) {
    const receipt = await fixture(t, () => execution).run("outcome");
    assert.equal(receipt.status, status);
    assert.equal(receipt.resultRefs.length, 1);
  }
  const f = fixture(t);
  f.edge.database.exec(`CREATE TRIGGER drop_operation AFTER INSERT ON device_event_outbox
    WHEN json_extract(NEW.event_json, '$.kind') = 'action_receipt'
    BEGIN DELETE FROM device_event_outbox WHERE event_id = NEW.event_id; END`);
  const unconfirmed = await f.run("missing");
  assert.equal(unconfirmed.status, "unknown");
  assert.deepEqual(unconfirmed.resultRefs, []);
  assert.equal(f.requests.length, 1);
});

function coordinatorLease(t: TestContext, options: EdgeGraphObservationRouterOptions, leaseDurationMs = 1_000) {
  const store = new SqliteDeviceTaskGraphStore();
  t.after(() => store.close());
  const pc = new DurableDeviceTaskGraphManager({ store, now: options.graphs.now, leaseDurationMs });
  const graph: DeviceTaskGraphV1 = {
    schemaVersion: "1.0", id: "pc:observations", revision: "1", requestingPrincipal: identity.ownerScope,
    coordinatingHostKind: "daemon", coordinatingHostId: "pc-1", goal: "Observe the selected devices",
    nodeIds: ["sibling", "selected"], edges: [], status: "planned", updatedAt: pc.now(),
  };
  const nodes = graph.nodeIds.map((id): DeviceTaskGraphNodeV1 => ({
    schemaVersion: "1.0", id, revision: "1", kind: "observation", ownerKind: "edge", ownerId: identity.runtimeId,
    targetDeviceId: binding.deviceId, capabilityId, targetBinding, approvalId: "review-1",
    dependencyNodeIds: [], status: "planned", resultRefs: [],
  }));
  pc.create(graph, nodes);
  const node = pc.ready(graph.id).find(item => item.id === "selected")!;
  const lease = pc.acquire(graph.id, node.id, node.ownerKind, node.ownerId, "pc-lease");
  const assignment: LeasedEdgeObservationAssignment = {
    graph: pc.get(graph.id).graph, node, lease, routeRevision: binding.connectionRevision,
    idempotencyKey: deviceGraphActionId(graph.id, node.id),
  };
  return { pc, assignment, approve: () => options.graphs.create(graph, nodes) };
}

test("Edge executes only the locally approved PC lease and replays the same durable receipt", async t => {
  const { options, requests } = fixture(t);
  const { pc, assignment, approve } = coordinatorLease(t, options);
  const { graph, node, lease, idempotencyKey } = assignment;
  await assert.rejects(dispatchLeasedEdgeObservation(options, assignment), { code: "not_found" });
  assert.equal(options.graphs.store.get(graph.id), undefined);
  approve();
  const first = dispatchLeasedEdgeObservation(options, assignment);
  assert.equal((await dispatchLeasedEdgeObservation(options, assignment)).status, "pending");
  const receipt = await first;
  assert.equal(receipt.status, "verified");
  assert.equal(receipt.leaseId, lease.leaseId);
  assert.equal(receipt.attemptId, lease.attemptId);
  assert.equal(receipt.idempotencyKey, idempotencyKey);
  assert.equal(requests[0]?.operationId, lease.attemptId);
  assert.deepEqual(options.graphs.ready(graph.id).map(item => item.id), ["sibling"]);
  assert.equal(options.graphs.dispatchJournal.get(deviceGraphActionId(graph.id, "sibling")), undefined);
  const running = pc.get(graph.id).nodes.find(item => item.id === node.id)!;
  const reopened = new DurableDeviceTaskGraphManager({ store: options.graphs.store, now: options.graphs.now });
  assert.deepEqual(await dispatchLeasedEdgeObservation({ ...options, graphs: reopened }, { ...assignment, node: running }), receipt);
  const other = { ...lease, leaseId: "pc-retry", attemptId: deviceGraphAttemptId(graph.id, node.id, "pc-retry") };
  await assert.rejects(dispatchLeasedEdgeObservation(options, { ...assignment, lease: other }), { code: "idempotency_conflict" });
  pc.complete(graph.id, node.id, lease.leaseId, receipt.status, receipt.resultRefs);
  assert.equal(pc.get(graph.id).nodes.find(item => item.id === node.id)?.status, "verified");
  assert.equal(requests.length, 1);
});

test("Edge refuses a mismatched assignment without consuming an approved lease or reading sibling nodes", async t => {
  const { options, requests, authority } = fixture(t);
  const { assignment, approve } = coordinatorLease(t, options);
  const { graph, node, lease } = assignment;
  const approved = approve();
  const invalid: Partial<LeasedEdgeObservationAssignment>[] = [
    { graph: { ...graph, coordinatingHostId: "pc-2" } },
    { graph: { ...graph, coordinatingHostKind: "mobile" } },
    { graph: { ...graph, requestingPrincipal: "other" } },
    { graph: { ...graph, nodeIds: [node.id] } },
    { node: { ...node, ownerId: "edge-2" } },
    { node: { ...node, approvalId: "review-2" } },
    { node: { ...node, targetBinding: { ...targetBinding, profileRevision: "stale" } } },
    { node: { ...node, status: "running", attemptId: "different" } },
    { lease: { ...lease, ownerId: "edge-2" } },
    { lease: { ...lease, nodeId: "sibling" } },
    { lease: { ...lease, attemptId: "different" } },
    { lease: { ...lease, expiresAt: options.graphs.now() } },
    { lease: { ...lease, expiresAt: "invalid" } },
    { routeRevision: "other" }, { idempotencyKey: "other" },
  ];
  for (const patch of invalid) {
    await assert.rejects(dispatchLeasedEdgeObservation(options, { ...assignment, ...patch }),
      (error: { code: string }) => ["lease_conflict", "lease_expired", "invalid_route", "target_changed"].includes(error.code));
  }
  authority.current = undefined;
  await assert.rejects(dispatchLeasedEdgeObservation(options, assignment), { code: "target_changed" });
  assert.deepEqual(options.graphs.get(graph.id), approved);
  assert.deepEqual(options.graphs.dispatchJournal.list(), []);
  assert.equal(requests.length, 0);
});

test("an observation arriving after either lease expires cannot verify or cause a second read", async t => {
  for (const duration of [1_000, 60_000]) {
    const f = fixture(t, () => {
      f.advance(Math.min(duration, 30_000));
      return { status: "completed", result: { values: [42] } };
    });
    const { assignment, approve } = coordinatorLease(t, f.options, duration);
    approve();
    const receipt = await dispatchLeasedEdgeObservation(f.options, assignment);
    assert.equal(receipt.status, "unknown");
    if (duration < 30_000) {
      await assert.rejects(dispatchLeasedEdgeObservation(f.options, assignment), { code: "lease_expired" });
    } else {
      assert.deepEqual(await dispatchLeasedEdgeObservation(f.options, assignment), receipt);
    }
    assert.equal(f.requests.length, 1);
  }
});
