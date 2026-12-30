import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import type { DeviceEventEnvelopeV1, EdgeRuntimeOperationRequestV1, JsonValue } from "@ling-stack/contracts";

import {
  EdgeRuntimeError,
  EdgeRuntimeEventJournal,
  edgeRuntimeEventStreamId,
  EdgeRuntimeExecutor,
  EdgeRuntimeExecutorError,
  EdgeRuntimeManager,
  EdgeRuntimeProcessBridge,
  InMemoryDeviceEventStream,
  SqliteEdgeRuntimeStore,
  type EdgeRuntimeBridgeExecutionV1,
  type EdgeRuntimeStore,
} from "../dist/index.js";

const identity = {
  runtimeId: "edge-executor-1", ownerScope: "workspace-1", kind: "linux_edge" as const,
  publicKeyFingerprint: "fingerprint-1", contractMajor: 1 as const, runtimeVersion: "0.1.0", runtimeEpoch: 1,
};

function manager(store?: EdgeRuntimeStore) {
  let tick = 0;
  const now = () => `2026-11-30T12:00:0${tick++}.000Z`;
  const value = new EdgeRuntimeManager({ now, store });
  value.enroll(identity, {
    grantId: "grant-1", runtimeId: identity.runtimeId, ownerScope: identity.ownerScope,
    issuedAt: "2026-11-30T12:00:00.000Z", expiresAt: "2099-11-30T12:01:00.000Z", challengeNonce: "nonce-1", allowedTransports: ["rs485"],
  }, { runtimeId: identity.runtimeId, publicKeyFingerprint: identity.publicKeyFingerprint, challengeNonce: "nonce-1", verifiedAt: "2026-11-30T12:00:00.000Z" });
  value.bind(identity.runtimeId, {
    bindingId: "binding-1", runtimeId: identity.runtimeId, deviceId: "device-1", transport: "rs485",
    channelRef: "serial://adapter-1/channel-0", protocolProfileId: "modbus-profile-1", connectionRevision: "connection-1", active: true,
  });
  return value;
}

test("edge executor starts with a process identity, heartbeats, and settles a typed bridge operation", async () => {
  const execution = manager();
  const calls: string[] = [];
  const executor = new EdgeRuntimeExecutor({
    manager: execution,
    runtimeId: identity.runtimeId,
    processInstanceId: "process-1",
    pid: 42,
    now: () => "2026-11-30T12:00:10.000Z",
    bridge: {
      async execute(operation) {
        calls.push(operation.operationId);
        return { status: "completed", result: { ok: true } };
      },
    },
  });
  assert.equal(executor.start().status, "ready");
  assert.equal(executor.heartbeat().status, "ready");
  const receipt = await executor.dispatch({
    operationId: "operation-1", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "execute", idempotencyKey: "idempotency-1", payload: { command: "read" },
  });
  assert.equal(receipt.status, "completed");
  assert.equal(receipt.journalHead, 1);
  assert.deepEqual(calls, ["operation-1"]);
  assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, 0);
  const duplicate = await executor.dispatch({
    operationId: "operation-1", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "execute", idempotencyKey: "idempotency-1", payload: { command: "read" },
  });
  assert.deepEqual(duplicate, receipt);
  assert.deepEqual(calls, ["operation-1"]);
});

test("settlement observes the clock after releasing a lease across a tick", async () => {
  const execution = manager();
  const executor = new EdgeRuntimeExecutor({
    manager: execution, runtimeId: identity.runtimeId, now: execution.now,
    bridge: { async execute() { return { status: "completed" }; } },
  });
  executor.start();
  const receipt = await executor.dispatch({
    bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "observe", idempotencyKey: "read-1",
  });
  const { health } = execution.get(identity.runtimeId)!;
  assert.equal(receipt.status, "completed");
  assert.equal(health.observedAt, receipt.finishedAt);
  assert.equal(health.activeLeaseCount, 0);
  assert.equal(health.journalHead, 1);
  assert.equal(executor.processIdentity.heartbeatAt, health.observedAt);
});

test("bridge interruption becomes unknown and replacement process recovers the lease without replay", async () => {
  const execution = manager();
  const first = new EdgeRuntimeExecutor({
    manager: execution,
    runtimeId: identity.runtimeId,
    processInstanceId: "process-1",
    now: () => "2026-11-30T12:00:10.000Z",
    bridge: { async execute() { throw new Error("transport disconnected"); } },
  });
  first.start();
  const uncertain = await first.dispatch({
    operationId: "operation-uncertain", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "execute", idempotencyKey: "idempotency-uncertain",
  });
  assert.equal(uncertain.status, "uncertain");
  assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, 1);
  const second = new EdgeRuntimeExecutor({
    manager: execution,
    runtimeId: identity.runtimeId,
    processInstanceId: "process-2",
    now: () => "2026-11-30T12:00:20.000Z",
    bridge: { async execute() { return { status: "completed" }; } },
  });
  assert.equal(second.start().status, "ready");
  assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, 0);
  assert.equal(execution.get(identity.runtimeId)?.health.status, "degraded");
  assert.throws(() => execution.endDispatch(uncertain.leaseId), (error: unknown) =>
    error instanceof EdgeRuntimeError && error.code === "target_changed");
});

test("edge executor reconnect recovers an uncertain lease and keeps its operation id fenced", async () => {
  const execution = manager();
  let reconnects = 0;
  let attempts = 0;
  const executor = new EdgeRuntimeExecutor({
    manager: execution,
    runtimeId: identity.runtimeId,
    now: workerClock,
    bridge: {
      async execute() {
        attempts += 1;
        if (attempts === 1) throw new Error("transport disconnected");
        return { status: "completed", result: { reconnected: true } };
      },
      reconnect() { reconnects += 1; },
    },
  });
  executor.start();
  const uncertain = await executor.dispatch({
    operationId: "operation-reconnect-uncertain", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "execute", idempotencyKey: "idempotency-reconnect-uncertain",
  });
  assert.equal(uncertain.status, "uncertain");
  assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, 1);

  assert.equal(executor.reconnect().status, "ready");
  assert.equal(reconnects, 1);
  assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, 0);
  assert.equal(execution.get(identity.runtimeId)?.health.status, "degraded");
  assert.deepEqual(await executor.dispatch({
    operationId: "operation-reconnect-readback", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "observe", idempotencyKey: "idempotency-reconnect-readback",
  }).then(result => ({ status: result.status, result: result.result })), {
    status: "completed", result: { reconnected: true },
  });
  assert.equal(attempts, 2);
  assert.deepEqual(await executor.dispatch({
    operationId: "operation-reconnect-uncertain", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "execute", idempotencyKey: "idempotency-reconnect-uncertain",
  }), uncertain);
  assert.equal(attempts, 2);
});

test("edge executor cancellation remains binding-fenced and leaves unknown cancellation unresolved", async () => {
  const execution = manager();
  let cancelled = false;
  const executor = new EdgeRuntimeExecutor({
    manager: execution,
    runtimeId: identity.runtimeId,
    now: () => "2026-11-30T12:00:10.000Z",
    bridge: {
      async execute() { return { status: "uncertain", errorCode: "device_offline" as const }; },
      async cancel() { cancelled = true; return { status: "cancelled" as const }; },
    },
  });
  executor.start();
  const uncertain = await executor.dispatch({
    operationId: "operation-cancel", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "execute", idempotencyKey: "idempotency-cancel",
  });
  const result = await executor.cancel(uncertain.operationId);
  assert.equal(result.status, "cancelled");
  assert.equal(cancelled, true);
  assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, 0);
  await assert.rejects(() => executor.dispatch({
    operationId: "operation-revision", bindingId: "binding-1", connectionRevision: "connection-old",
    kind: "execute", idempotencyKey: "idempotency-revision",
  }), (error: unknown) => error instanceof EdgeRuntimeExecutorError && error.code === "target_changed");
});

test("manager recovers one runtime without mutating another runtime's lease", () => {
  const execution = manager();
  const other = { ...identity, runtimeId: "edge-executor-2" };
  execution.enroll(other, {
    grantId: "grant-2", runtimeId: other.runtimeId, ownerScope: other.ownerScope,
    issuedAt: "2026-11-30T12:00:00.000Z", expiresAt: "2099-11-30T12:01:00.000Z", challengeNonce: "nonce-2", allowedTransports: ["rs485"],
  }, { runtimeId: other.runtimeId, publicKeyFingerprint: other.publicKeyFingerprint, challengeNonce: "nonce-2", verifiedAt: "2026-11-30T12:00:00.000Z" });
  execution.bind(other.runtimeId, {
    bindingId: "binding-2", runtimeId: other.runtimeId, deviceId: "device-2", transport: "rs485",
    channelRef: "serial://adapter-2/channel-0", protocolProfileId: "modbus-profile-1", connectionRevision: "connection-2", active: true,
  });
  execution.beginDispatch(identity.runtimeId, "binding-1", "connection-1");
  execution.beginDispatch(other.runtimeId, "binding-2", "connection-2");
  const recovered = execution.recoverRuntimeAfterRestart(identity.runtimeId);
  assert.equal(recovered?.identity.runtimeId, identity.runtimeId);
  assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, 0);
  assert.equal(execution.get(other.runtimeId)?.health.activeLeaseCount, 1);
});

test("edge executor appends redacted health and action events to its owner stream", async () => {
  const execution = manager();
  const stream = new InMemoryDeviceEventStream();
  const executor = new EdgeRuntimeExecutor({
    manager: execution,
    runtimeId: identity.runtimeId,
    processInstanceId: "process-events",
    now: () => "2026-11-30T12:01:00.000Z",
    eventStream: stream,
    bridge: {
      async execute() { return { status: "completed", result: { ok: true } }; },
    },
  });
  executor.start();
  executor.heartbeat();
  await executor.dispatch({
    operationId: "operation-events", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "execute", idempotencyKey: "idempotency-events", payload: { command: "read" },
  });
  assert.deepEqual(stream.events().map(event => event.kind), ["health", "health", "action_receipt"]);
  assert.ok(stream.events().every(event => event.ownerKind === "edge" && event.ownerId === identity.runtimeId));
  const operation = stream.events()[2]!;
  assert.equal(operation.attemptId, "operation-events");
  assert.ok(operation.payload && typeof operation.payload === "object" && !Array.isArray(operation.payload));
  const payload = operation.payload as Record<string, unknown>;
  assert.equal(payload.source, "edge_runtime_operation");
  assert.equal(payload.operationId, "operation-events");
  assert.equal(payload.bindingId, "binding-1");
  assert.equal(payload.deviceId, "device-1");
  assert.equal(payload.connectionRevision, "connection-1");
  assert.equal(payload.operationKind, "execute");
  assert.equal(payload.status, "completed");
  assert.equal(payload.runtimeEpoch, 1);
  assert.equal(typeof payload.leaseId, "string");
  assert.equal(payload.journalHead, 1);
  assert.equal(JSON.stringify(operation.payload).includes("channelRef"), false);
});

test("edge executor captures a bounded bridge receipt, persists it, and journals only metadata", async () => {
  const execution = manager();
  const stream = new InMemoryDeviceEventStream();
  const executor = new EdgeRuntimeExecutor({
    manager: execution, runtimeId: identity.runtimeId, now: () => "2026-11-30T12:02:00.000Z", eventStream: stream,
    bridge: {
      async execute() { return { status: "completed" as const }; },
      async capture() {
        return {
          status: "completed" as const,
          result: {
            captureId: "capture-1", protocol: "modbus-tcp", createdAt: "2026-11-30T12:02:00.000Z",
            frames: [{ sequence: 0, direction: "tx", capturedAt: "2026-11-30T12:02:00.000Z", bytesBase64: "AQID", digest: "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81" }],
          },
        };
      },
    },
  });
  executor.start();
  const capture = await executor.capture({ captureId: "capture-1", bindingId: "binding-1", connectionRevision: "connection-1", protocol: "modbus-tcp" });
  assert.equal(capture.captureId, "capture-1");
  assert.equal(execution.store.getCapture("capture-1")?.runtimeId, identity.runtimeId);
  const event = stream.events().find(item => item.kind === "protocol_capture");
  assert.ok(event);
  assert.equal(JSON.stringify(event.payload).includes("secret://"), false);
  assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, 0);
});

test("edge capture keeps an uncertain capture id fenced until a new capture id is chosen", async () => {
  const execution = manager();
  const executor = new EdgeRuntimeExecutor({
    manager: execution, runtimeId: identity.runtimeId, bridge: {
      async execute() { return { status: "completed" as const }; },
      async capture() { throw new Error("disconnected"); },
    },
  });
  executor.start();
  await assert.rejects(() => executor.capture({ captureId: "capture-uncertain", bindingId: "binding-1", connectionRevision: "connection-1", protocol: "modbus-tcp" }));
  await assert.rejects(() => executor.capture({ captureId: "capture-uncertain", bindingId: "binding-1", connectionRevision: "connection-1", protocol: "modbus-tcp" }), (error: unknown) => error instanceof EdgeRuntimeExecutorError && error.code === "operation_conflict");
  assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, 1);
});


test("SQLite edge executor reopens its owner stream and continues the sequence", async t => {
  const dir = mkdtempSync(join(tmpdir(), "ling-edge-owner-stream-"));
  const databasePath = join(dir, "edge.sqlite");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const now = () => "2026-11-30T12:03:00.000Z";
  const first = new SqliteEdgeRuntimeStore({ databasePath });
  try {
    const executor = new EdgeRuntimeExecutor({
      manager: manager(first), runtimeId: identity.runtimeId, now,
      bridge: { async execute() { return { status: "completed", result: { localOnly: true } }; } },
    });
    executor.start();
    await executor.dispatch({
      operationId: "read-1", bindingId: "binding-1", connectionRevision: "connection-1",
      kind: "observe", idempotencyKey: "read-1",
    });
    executor.stop();
  } finally {
    first.close();
  }
  const second = new SqliteEdgeRuntimeStore({ databasePath });
  t.after(() => second.close());
  const stream = second.openEventStream(identity.runtimeId);
  const previous = stream.events();
  assert.deepEqual(previous.map(event => event.kind), ["health", "action_receipt", "health"]);
  assert.equal(previous[1]?.attemptId, "read-1");
  assert.ok(previous.every(event => event.ownerId === identity.runtimeId && event.ownerKind === "edge"));
  assert.ok(!JSON.stringify(previous).includes("localOnly"));
  stream.close();
  const executor = new EdgeRuntimeExecutor({
    manager: new EdgeRuntimeManager({ store: second, now }), runtimeId: identity.runtimeId, now,
    bridge: { async execute() { throw new Error("unexpected bridge execution on reopen"); } },
  });
  executor.start();
  assert.deepEqual(second.openEventStream(identity.runtimeId).events().map(event => event.sequence), [1, 2, 3, 4]);
  assert.deepEqual(second.openEventStream("other-runtime").events(), []);
});

test("edge retries an unacknowledged receipt without dispatching the operation twice", async () => {
  const owner = new InMemoryDeviceEventStream();
  let loseReceiptAck = true;
  let calls = 0;
  const executor = new EdgeRuntimeExecutor({
    manager: manager(), runtimeId: identity.runtimeId, now: () => "2026-11-30T12:03:00.000Z",
    eventStream: {
      get generation() { return owner.generation; },
      get lastSequence() { return owner.lastSequence; },
      append(event) {
        const result = owner.append(event);
        if (event.kind === "action_receipt" && loseReceiptAck) {
          loseReceiptAck = false;
          throw new Error("receipt acknowledgement interrupted");
        }
        return result;
      },
    },
    bridge: { async execute() { calls += 1; return { status: "completed" }; } },
  });
  executor.start();
  const input = {
    operationId: "read-1", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "observe" as const, idempotencyKey: "read-1",
  };
  await assert.rejects(executor.dispatch(input), /receipt acknowledgement interrupted/);
  const result = await executor.dispatch(input);
  assert.equal(result.status, "completed");
  assert.equal(calls, 1);
  assert.deepEqual(owner.events().map(event => event.kind), ["health", "action_receipt"]);
});

test("long edge owner IDs fit the event envelope and keep distinct stream identities", () => {
  const runtimeId = "r".repeat(512);
  const stream = new InMemoryDeviceEventStream();
  const journal = new EdgeRuntimeEventJournal({ runtimeId, stream, now: () => "2026-11-30T12:03:00.000Z" });
  const event: DeviceEventEnvelopeV1 = journal.appendProcess({
    schemaVersion: "1.0", runtimeId, runtimeEpoch: 1, processInstanceId: "long-owner",
    startedAt: "2026-11-30T12:02:00.000Z", heartbeatAt: "2026-11-30T12:03:00.000Z", status: "ready", journalHead: 0,
  }).event;
  assert.equal(event.ownerId, runtimeId);
  assert.equal(event.streamId, edgeRuntimeEventStreamId(runtimeId));
  assert.notEqual(event.streamId, edgeRuntimeEventStreamId(runtimeId.slice(1)));
});

function childBridge() {
  return new EdgeRuntimeProcessBridge({
    command: process.execPath, args: [fileURLToPath(new URL("./support/edge-operation-worker.ts", import.meta.url))],
    timeoutMs: 5_000,
  });
}

const workerClock = () => "2026-12-01T12:00:00.000Z";

const discover = {
  operationId: "probe-1", bindingId: "binding-1", deviceId: "device-1", connectionRevision: "connection-1",
  kind: "discover", idempotencyKey: "probe-1",
} as const;

function discoveryFixture() {
  const execution = manager();
  const binding = { ...execution.get(identity.runtimeId)!.bindings[0]! };
  const eventStream = new InMemoryDeviceEventStream();
  const state = {
    now: workerClock(), requests: 0,
    snapshot: {
      snapshotId: "observed-1", adapterId: "sensor", adapterVersion: "1.0.0", contractMajor: 1,
      deviceId: binding.deviceId, connectionRevision: binding.connectionRevision, capabilities: [],
      observedAt: workerClock(), freshnessUntil: "2026-12-01T12:00:30.000Z",
    },
    changes: {} as Record<string, JsonValue>,
    onProbe: (_request: EdgeRuntimeOperationRequestV1) => {},
  };
  const executor = new EdgeRuntimeExecutor({
    manager: execution, runtimeId: identity.runtimeId, eventStream, now: () => state.now,
    bridge: {
      async execute(request) {
        state.requests++;
        assert.equal(request.kind, "discover");
        assert.equal(request.payload, undefined);
        assert.ok(!JSON.stringify(request).includes(binding.channelRef));
        assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, 1);
        state.onProbe(request);
        return {
          status: "completed", redactedDetails: binding.channelRef,
          result: {
            schemaVersion: "1.0", leaseId: request.leaseId, runtimeEpoch: request.runtimeEpoch,
            binding, snapshot: state.snapshot, ...state.changes,
          },
        };
      },
      reconnect() {},
    },
  });
  executor.start();
  return { executor, state, execution, binding, eventStream };
}

test("Edge discovery rejects a stale observation, changed channel, profile or device and does not journal target data", async () => {
  for (const mismatch of ["old", "future", "expired", "channel", "profile", "device", "unsafe_id"]) {
    const { executor, state, binding, execution, eventStream } = discoveryFixture();
    if (mismatch === "old") state.snapshot.observedAt = "2026-12-01T11:59:59Z";
    if (mismatch === "future") state.snapshot.observedAt = "2026-12-01T12:00:01Z";
    if (mismatch === "expired") state.snapshot.freshnessUntil = state.now;
    if (mismatch === "channel") binding.channelRef = "serial://replacement";
    if (mismatch === "profile") binding.protocolProfileId = "other";
    if (mismatch === "device") binding.deviceId = state.snapshot.deviceId = "replacement";
    if (mismatch === "unsafe_id") state.snapshot.snapshotId = "https://target.invalid";
    const receipt = await executor.dispatch(discover);
    assert.equal(receipt.status, "rejected", mismatch);
    assert.equal(receipt.result, undefined);
    assert.equal(receipt.errorCode, mismatch === "unsafe_id" ? "service_unavailable" : "target_changed");
    assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, 0);
    assert.doesNotMatch(JSON.stringify([receipt, eventStream.events()]), /serial:|replacement|target\.invalid|channelRef|redactedDetails/u);
  }
});

test("unbound or malformed discovery cannot release a lease and a withdrawn binding cannot publish a late snapshot", async () => {
  for (const changes of [{ leaseId: "other" }, { runtimeEpoch: 4 }, { extra: true }]) {
    const { executor, state, execution } = discoveryFixture();
    Object.assign(state.changes, changes);
    const receipt = await executor.dispatch(discover);
    assert.equal(receipt.status, "uncertain");
    assert.equal(receipt.result, undefined);
    assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, 1);
    executor.reconnect();
    assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, 0);
  }
  const { executor, state, execution, binding, eventStream } = discoveryFixture();
  state.onProbe = () => execution.bind(identity.runtimeId, { ...binding, active: false });
  const receipt = await executor.dispatch(discover);
  assert.equal(receipt.status, "uncertain");
  assert.equal(receipt.errorCode, "target_changed");
  assert.equal(receipt.result, undefined);
  assert.ok(!JSON.stringify(eventStream.events()).includes(state.snapshot.snapshotId));
  await assert.rejects(executor.dispatch(discover), /binding is not active/u);
  assert.equal(state.requests, 1);
});

test("Edge discovery checks caller pins before I/O and will not reuse an expired or disconnected probe", async () => {
  for (const invalidate of ["expiry", "reconnect", "reactivate", "revoke"]) {
    const { executor, state, execution, binding } = discoveryFixture();
    await assert.rejects(executor.dispatch({ ...discover, payload: { target: "other" } }), /enrolled bridge binding/u);
    await assert.rejects(executor.dispatch({ ...discover, deviceId: "other" }), /target device changed/u);
    await assert.rejects(executor.dispatch({ ...discover, connectionRevision: "other" }), /revision changed/u);
    assert.equal(state.requests, 0);
    const receipt = await executor.dispatch(discover);
    assert.equal(receipt.status, "completed");
    assert.deepEqual((receipt.result as Record<string, unknown>).capabilities, []);
    assert.deepEqual(await executor.dispatch(discover), receipt);
    if (invalidate === "expiry") state.now = state.snapshot.freshnessUntil;
    if (invalidate === "reconnect") executor.reconnect();
    if (invalidate === "reactivate") {
      execution.bind(identity.runtimeId, { ...binding, active: false });
      execution.bind(identity.runtimeId, binding);
    }
    if (invalidate === "revoke") execution.revoke(identity.runtimeId);
    await assert.rejects(executor.dispatch(discover), /fresh target probe|revoked/u);
    assert.equal(state.requests, 1);
  }
});

test("an independent late bridge callback cannot replace a committed Edge outcome", async t => {
  for (const first of ["completed", "cancelled"] as const) {
    await t.test(first, async () => {
      let complete!: (receipt: EdgeRuntimeBridgeExecutionV1) => void;
      let stop!: (receipt: EdgeRuntimeBridgeExecutionV1) => void;
      const eventStream = new InMemoryDeviceEventStream();
      const execution = manager();
      const executor = new EdgeRuntimeExecutor({
        manager: execution, runtimeId: identity.runtimeId, eventStream, now: workerClock,
        bridge: {
          execute: () => new Promise(resolve => { complete = resolve; }),
          cancel: () => new Promise(resolve => { stop = resolve; }),
        },
      });
      executor.start();
      const dispatch = executor.dispatch({ operationId: "op", bindingId: "binding-1", connectionRevision: "connection-1",
        kind: "execute", idempotencyKey: "op" });
      const cancel = executor.cancel("op");
      const [commit, late] = first === "completed" ? [complete, stop] : [stop, complete];
      commit({ status: first });
      const committed = await (first === "completed" ? dispatch : cancel);
      late({ status: first === "completed" ? "cancelled" : "completed" });
      assert.equal(committed.status, first);
      assert.deepEqual(await Promise.all([dispatch, cancel]), [committed, committed]);
      assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, 0);
      assert.equal(executor.processIdentity.journalHead, 1);
      assert.deepEqual(eventStream.events().map(event => event.kind), ["health", "action_receipt"]);
    });
  }
});

test("a child receipt settles the original lease once even if execution and cancellation both reply", async t => {
  for (const first of ["completed", "cancelled", "rejected"] as const) {
    await t.test(first, async t => {
      const execution = manager();
      const eventStream = new InMemoryDeviceEventStream();
      const bridge = childBridge();
      t.after(() => bridge.close());
      const executor = new EdgeRuntimeExecutor({ manager: execution, runtimeId: identity.runtimeId, bridge, eventStream, now: workerClock });
      executor.start();
      const input = {
        operationId: "one-operation", bindingId: "binding-1", connectionRevision: "connection-1",
        kind: "execute" as const, idempotencyKey: "one-operation", payload: first,
      };
      const [result, stopped] = await Promise.all([executor.dispatch(input), executor.cancel(input.operationId)]);
      assert.deepEqual(stopped, result);
      assert.equal(result.status, first === "rejected" ? "uncertain" : first);
      assert.deepEqual(result.result, { executions: 1, cancellations: 1 });
      assert.deepEqual(await executor.dispatch(input), result);
      assert.equal(execution.get(identity.runtimeId)?.health.activeLeaseCount, first === "rejected" ? 1 : 0);
      assert.equal(executor.processIdentity.journalHead, 1);
      assert.deepEqual(eventStream.events().map(event => event.kind), ["health", "action_receipt"]);
    });
  }
});

test("an Edge child exit during cancellation leaves one uncertain receipt and restart recovers without replay", async t => {
  const directory = mkdtempSync(join(tmpdir(), "ling-edge-cancel-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const databasePath = join(directory, "runtime.sqlite");
  const first = new SqliteEdgeRuntimeStore({ databasePath });
  const bridge = childBridge();
  const operationId = "interrupted";
  try {
    const executor = new EdgeRuntimeExecutor({ manager: manager(first), runtimeId: identity.runtimeId, bridge, now: workerClock });
    executor.start();
    const [result, cancelled] = await Promise.all([
      executor.dispatch({ operationId, bindingId: "binding-1", connectionRevision: "connection-1",
        kind: "execute", idempotencyKey: operationId, payload: "exit" }),
      executor.cancel(operationId),
    ]);
    assert.equal(result.status, "uncertain");
    assert.deepEqual(result, cancelled);
    assert.equal(first.read(identity.runtimeId)?.health.activeLeaseCount, 1);
  } finally {
    bridge.close();
    first.close();
  }
  const second = new SqliteEdgeRuntimeStore({ databasePath });
  t.after(() => second.close());
  const replacement = childBridge();
  t.after(() => replacement.close());
  const executor = new EdgeRuntimeExecutor({
    manager: new EdgeRuntimeManager({ store: second, now: workerClock }), runtimeId: identity.runtimeId, bridge: replacement, now: workerClock,
  });
  assert.equal(executor.start().journalHead, 1);
  assert.equal(second.read(identity.runtimeId)?.health.activeLeaseCount, 0);
  assert.equal(second.read(identity.runtimeId)?.health.status, "degraded");
  await assert.rejects(executor.cancel(operationId), /not known to this process/);
  const probe = await executor.dispatch({ operationId: "readback", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "observe", idempotencyKey: "readback" });
  assert.deepEqual(probe.result, { executions: 0, cancellations: 0 });
  assert.equal(probe.journalHead, 2);
  const events = second.openEventStream(identity.runtimeId).events();
  assert.deepEqual(events.filter(event => event.kind === "action_receipt").map(event => event.attemptId), [operationId, "readback"]);
});

test("durable operation intent reuses a completed receipt when a retry changes operation id", async t => {
  const directory = mkdtempSync(join(tmpdir(), "ling-edge-idempotency-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const databasePath = join(directory, "runtime.sqlite");
  const firstStore = new SqliteEdgeRuntimeStore({ databasePath });
  let firstCalls = 0;
  const first = new EdgeRuntimeExecutor({
    manager: manager(firstStore), runtimeId: identity.runtimeId, now: workerClock,
    bridge: { async execute() { firstCalls += 1; return { status: "completed", result: { applied: true } }; } },
  });
  first.start();
  const receipt = await first.dispatch({
    operationId: "operation-original", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "execute", idempotencyKey: "stable-write", payload: { command: "write", value: 7 },
  });
  assert.equal(firstCalls, 1);
  firstStore.close();

  const secondStore = new SqliteEdgeRuntimeStore({ databasePath });
  t.after(() => secondStore.close());
  let replayCalls = 0;
  const replacement = new EdgeRuntimeExecutor({
    manager: new EdgeRuntimeManager({ store: secondStore, now: workerClock }), runtimeId: identity.runtimeId, now: workerClock,
    bridge: { async execute() { replayCalls += 1; return { status: "completed" }; } },
  });
  replacement.start();
  const replay = await replacement.dispatch({
    operationId: "operation-retry", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "execute", idempotencyKey: "stable-write", payload: { command: "write", value: 7 },
  });
  assert.deepEqual(replay, receipt);
  assert.equal(replayCalls, 0);
  await assert.rejects(() => replacement.dispatch({
    operationId: "operation-different-payload", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "execute", idempotencyKey: "stable-write", payload: { command: "write", value: 8 },
  }), (error: unknown) => error instanceof EdgeRuntimeExecutorError && error.code === "operation_conflict");
});

test("durable uncertain intent rejects a post-restart mutation replay", async t => {
  const directory = mkdtempSync(join(tmpdir(), "ling-edge-uncertain-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const databasePath = join(directory, "runtime.sqlite");
  const firstStore = new SqliteEdgeRuntimeStore({ databasePath });
  const first = new EdgeRuntimeExecutor({
    manager: manager(firstStore), runtimeId: identity.runtimeId, now: workerClock,
    bridge: { async execute() { throw new Error("transport dropped"); } },
  });
  first.start();
  const uncertain = await first.dispatch({
    operationId: "operation-uncertain-durable", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "execute", idempotencyKey: "stable-uncertain", payload: { command: "write", value: 9 },
  });
  assert.equal(uncertain.status, "uncertain");
  firstStore.close();

  const secondStore = new SqliteEdgeRuntimeStore({ databasePath });
  t.after(() => secondStore.close());
  let calls = 0;
  const replacement = new EdgeRuntimeExecutor({
    manager: new EdgeRuntimeManager({ store: secondStore, now: workerClock }), runtimeId: identity.runtimeId, now: workerClock,
    bridge: { async execute() { calls += 1; return { status: "completed" }; } },
  });
  replacement.start();
  await assert.rejects(() => replacement.dispatch({
    operationId: "operation-uncertain-retry", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "execute", idempotencyKey: "stable-uncertain", payload: { command: "write", value: 9 },
  }), (error: unknown) => error instanceof EdgeRuntimeExecutorError && error.code === "operation_conflict");
  assert.equal(calls, 0);
  const readback = await replacement.dispatch({
    operationId: "operation-readback", bindingId: "binding-1", connectionRevision: "connection-1",
    kind: "observe", idempotencyKey: "stable-readback",
  });
  assert.equal(readback.status, "completed");
});
