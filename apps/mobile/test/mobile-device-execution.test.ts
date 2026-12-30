import assert from "node:assert/strict";
import test from "node:test";
import type { DeviceEventEnvelopeV1, PcMobileCollaborationMessageV1 } from "@ling-stack/contracts";

import {
  AsyncStorageMobileDeviceExecutionStorage,
  InMemoryMobileDeviceExecutionStorage,
  MobileDeviceExecutionError,
  MobileDeviceExecutionFacade,
  type MobileDeviceEventSink,
  type MobileDeviceCollaborationSink,
  type MobileDeviceTransportBridge,
} from "../src/device/mobile-device-execution.ts";
import { MobileOwnerReceiptOutbox } from "../src/device/mobile-owner-receipt-outbox.ts";

const binding = {
  transport: "lan" as const,
  protocol: "modbus_tcp" as const,
  endpointRef: "lan://device-1:502",
  connectionRevision: "connection-1",
  protocolProfile: {
    schemaVersion: "1.0" as const,
    host: "device-1",
    port: 502,
    unitId: 1,
    profileRevision: "profile-1",
  },
  requiresOsPermission: false,
  requiresTargetAuthorization: true,
  networkScoped: true,
};

function bridge(overrides: Partial<MobileDeviceTransportBridge> = {}): MobileDeviceTransportBridge {
  return {
    async connect() { return { state: "connected", connectionRevision: "connection-1", changedAt: "2026-11-29T17:00:01.000Z" }; },
    async execute(action) { return { actionId: action.actionId, status: "completed", startedAt: "2026-11-29T17:00:02.000Z", finishedAt: "2026-11-29T17:00:03.000Z", observationIds: [] }; },
    async verify(action) { return { actionId: action.actionId, status: "verified", rule: { connected: true }, observationIds: ["observation-1"], checkedAt: "2026-11-29T17:00:04.000Z" }; },
    ...overrides,
  };
}

function eventSink(options: { readonly failNext?: boolean } = {}): MobileDeviceEventSink & {
  readonly events: Map<string, DeviceEventEnvelopeV1>;
  readonly calls: { value: number };
  failNext: boolean;
} {
  const events = new Map<string, DeviceEventEnvelopeV1>();
  const calls = { value: 0 };
  return {
    events,
    calls,
    failNext: options.failNext ?? false,
    async append(event) {
      calls.value += 1;
      if (this.failNext) {
        this.failNext = false;
        throw new Error("event transport unavailable");
      }
      if (events.has(event.eventId)) return "duplicate";
      events.set(event.eventId, event);
      return "appended";
    },
  };
}

async function createFacade(transport = bridge()) {
  let tick = 0;
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const execution = new MobileDeviceExecutionFacade({
    ownerId: "phone-1",
    storage,
    bridge: transport,
    now: () => new Date(Date.parse("2026-11-29T17:00:00Z") + tick++ * 1_000).toISOString(),
  });
  await execution.createTask({ taskId: "task-1", targetDeviceId: "device-1", binding });
  return { execution, storage };
}

const action = {
  actionId: "action-1",
  taskId: "task-1",
  targetDeviceId: "device-1",
  capabilityId: "device.read",
  capabilitySchemaVersion: "1.0",
  capabilitySnapshotId: "snapshot-1",
  normalizedInput: { address: 1 },
  idempotencyKey: "attempt-1",
};

test("mobile facade requires target authorization and dispatches through the typed bridge", async () => {
  const { execution } = await createFacade();
  await assert.rejects(() => execution.connect("task-1"), (error: unknown) => error instanceof MobileDeviceExecutionError && error.code === "permission_denied");
  await execution.authorizeTarget("task-1");
  await execution.connect("task-1");
  await execution.approveAction("task-1", action, "2026-11-29T18:00:00Z");
  const record = await execution.dispatch("task-1", { attemptId: "attempt-1", action, requiresApproval: true, approved: true });
  assert.equal(record.taskStatus, "verifying");
  assert.equal(record.currentAttempt?.ownerId, "phone-1");
  assert.equal((await execution.verify("task-1", action)).taskStatus, "succeeded");
});

test("target authorization revision is carried into the owner receipt task binding", async () => {
  const { execution, storage } = await createFacade();
  const authorized = await execution.authorizeTarget("task-1");
  assert.equal(authorized.binding.targetAuthorizationRevision, "authorization:2");
  await execution.connect("task-1");
  await execution.dispatch("task-1", { attemptId: "attempt-1", action, requiresApproval: false, approved: false });
  const completed = await execution.verify("task-1", action);
  const values = new Map<string, string>();
  const outbox = new MobileOwnerReceiptOutbox({
    async getItem(key) { return values.get(key) ?? null; },
    async setItem(key, value) { values.set(key, value); },
    async getAllKeys() { return [...values.keys()]; },
  }, storage);
  const revision = completed.journal.at(-1)!.sequence;
  await outbox.select("scope", "phone-1", "task-1", revision);
  assert.equal((await outbox.list("scope"))[0]!.task.mobileAuthorizationRevision, "authorization:2");
});

test("mobile facade marks interruption unknown and reconciles after restart", async () => {
  const failing = await createFacade(bridge({ execute: async () => { throw new Error("link lost"); } }));
  await failing.execution.authorizeTarget("task-1");
  await failing.execution.connect("task-1");
  await assert.rejects(() => failing.execution.dispatch("task-1", { attemptId: "attempt-1", action, requiresApproval: false, approved: false }), (error: unknown) => error instanceof MobileDeviceExecutionError && error.code === "unknown_outcome");
  const restarted = new MobileDeviceExecutionFacade({ ownerId: "phone-1", storage: failing.storage, bridge: bridge(), now: () => "2026-11-29T17:00:10.000Z" });
  assert.equal((await restarted.restore("task-1")).taskStatus, "unknown");
  assert.equal((await restarted.reconcileUnknown("task-1", { actionId: "action-1", status: "verified", rule: { connected: true }, observationIds: ["observation-2"], checkedAt: "2026-11-29T17:00:11.000Z" })).taskStatus, "succeeded");
});

test("suspension fences new dispatch and a changed target is rejected", async () => {
  const { execution } = await createFacade();
  await execution.authorizeTarget("task-1");
  await execution.connect("task-1");
  await execution.suspend("task-1");
  await assert.rejects(() => execution.dispatch("task-1", { attemptId: "attempt-2", action: { ...action, targetDeviceId: "other-device" }, requiresApproval: false, approved: false }), (error: unknown) => error instanceof MobileDeviceExecutionError && error.code === "permission_denied");
});

test("permission denial is journaled and blocks a later connection", async () => {
  const { execution } = await createFacade();
  await execution.denyTargetAuthorization("task-1");
  await assert.rejects(() => execution.connect("task-1"), (error: unknown) => error instanceof MobileDeviceExecutionError && error.code === "permission_denied");
  const record = await execution.restore("task-1");
  assert.equal(record.targetAuthorization, "denied");
  assert.equal(record.binding.targetAuthorizationRevision, "authorization:2");
  assert.equal(record.connection.state, "authorization_required");
  assert.equal(record.journal.at(-1)?.kind, "target_authorization_changed");
});

test("a bridge factory pins operations to the selected binding and preserves rejected outcomes", async () => {
  let created = 0;
  let executeBinding: string | undefined;
  let verifyCalled = false;
  const execution = new MobileDeviceExecutionFacade({
    ownerId: "phone-1",
    storage: new InMemoryMobileDeviceExecutionStorage(),
    bridgeFactory: {
      supports(candidate) { return candidate.protocol === "modbus_tcp"; },
      create(candidate) {
        created += 1;
        return bridge({
          async connect() { return { state: "connected", connectionRevision: candidate.connectionRevision, changedAt: "2026-11-29T17:00:01.000Z" }; },
          async execute(action, binding) {
            executeBinding = binding.endpointRef;
            return { actionId: action.actionId, status: "rejected", errorCode: "permission_denied", startedAt: "2026-11-29T17:00:02.000Z", finishedAt: "2026-11-29T17:00:03.000Z", observationIds: [] };
          },
          async verify() { verifyCalled = true; throw new Error("verification must not run for a rejected action"); },
        });
      },
    },
    now: () => "2026-11-29T17:00:00.000Z",
  });
  await execution.createTask({ taskId: "task-1", targetDeviceId: "device-1", binding });
  await execution.authorizeTarget("task-1");
  await execution.connect("task-1");
  const rejected = await execution.dispatch("task-1", { attemptId: "attempt-1", action, requiresApproval: false, approved: false });
  assert.equal(created, 1);
  assert.equal(executeBinding, binding.endpointRef);
  assert.equal(rejected.taskStatus, "failed");
  await assert.rejects(() => execution.verify("task-1", action), (error: unknown) => error instanceof MobileDeviceExecutionError && error.code === "invalid_state");
  assert.equal(verifyCalled, false);
});

test("the AsyncStorage journal restores a phone task for a new facade instance", async () => {
  const values = new Map<string, string>();
  const storage = new AsyncStorageMobileDeviceExecutionStorage({
    async getItem(key) { return values.get(key) ?? null; },
    async setItem(key, value) { values.set(key, value); },
    async getAllKeys() { return [...values.keys()]; },
    async multiGet(keys) { return keys.map(key => [key, values.get(key) ?? null] as [string, string | null]); },
  });
  const first = new MobileDeviceExecutionFacade({ ownerId: "phone-1", storage, bridge: bridge() });
  await first.createTask({ taskId: "task-async", targetDeviceId: "device-1", binding });
  const restarted = new MobileDeviceExecutionFacade({ ownerId: "phone-1", storage, bridge: bridge() });
  assert.equal((await restarted.restore("task-async")).targetDeviceId, "device-1");
  assert.equal((await storage.list("phone-1")).length, 1);
});

test("an accepted receipt can complete later without replaying the action", async () => {
  const pending = await createFacade(bridge({
    async execute(action) {
      return { actionId: action.actionId, status: "accepted", startedAt: "2026-11-29T17:00:02.000Z", observationIds: [] };
    },
  }));
  await pending.execution.authorizeTarget("task-1");
  await pending.execution.connect("task-1");
  assert.equal((await pending.execution.dispatch("task-1", { attemptId: "attempt-1", action, requiresApproval: false, approved: false })).taskStatus, "executing");
  const completed = await pending.execution.recordReceipt("task-1", {
    actionId: "action-1", status: "completed", startedAt: "2026-11-29T17:00:02.000Z", finishedAt: "2026-11-29T17:00:03.000Z", observationIds: [],
  });
  assert.equal(completed.taskStatus, "verifying");
  assert.equal((await pending.execution.verify("task-1", action)).taskStatus, "succeeded");
});

test("mobile journal events publish through an idempotent D17 sink and replay without duplicate effects", async () => {
  const sink = eventSink();
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const first = new MobileDeviceExecutionFacade({
    ownerId: "phone-1",
    storage,
    bridge: bridge(),
    eventSink: sink,
    now: (() => {
      let index = 0;
      const times = ["2026-11-29T17:00:00.000Z", "2026-11-29T17:00:01.000Z", "2026-11-29T17:00:02.000Z"];
      return () => times[Math.min(index++, times.length - 1)]!;
    })(),
  });
  await first.createTask({ taskId: "task-1", targetDeviceId: "device-1", binding });
  await first.authorizeTarget("task-1");
  assert.equal(sink.events.size, 2);
  const callsBeforeFlush = sink.calls.value;
  assert.equal(await first.flushEvents("task-1"), 0);
  assert.equal(sink.calls.value, callsBeforeFlush);

  const restarted = new MobileDeviceExecutionFacade({ ownerId: "phone-1", storage, bridge: bridge(), eventSink: sink });
  assert.equal(await restarted.flushEvents("task-1"), 2);
  assert.equal(sink.events.size, 2);
});

test("event sink failure never returns a successful journal write and can be retried", async () => {
  const sink = eventSink({ failNext: true });
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const execution = new MobileDeviceExecutionFacade({ ownerId: "phone-1", storage, bridge: bridge(), eventSink: sink });
  await assert.rejects(
    () => execution.createTask({ taskId: "task-1", targetDeviceId: "device-1", binding }),
    (error: unknown) => error instanceof MobileDeviceExecutionError && error.code === "event_publish_failed",
  );
  assert.equal((await storage.read("task-1"))?.journal.length, 1);
  assert.equal(await execution.flushEvents("task-1"), 1);
  assert.equal(sink.events.size, 1);
});

test("mobile execution publishes a target-fenced PC-Mobile receipt after verification", async () => {
  const messages: PcMobileCollaborationMessageV1[] = [];
  const collaboration = {
    schemaVersion: "1.0" as const,
    collaborationId: "collaboration-mobile-1",
    state: "running" as const,
    task: {
      mobileAuthorizationRevision: "authorization:2",
      taskId: "task-1",
      mobileOwnerId: "phone-1",
      targetDeviceId: "device-1",
      targetConnectionRevision: "connection-1",
      mobileJournalRevision: 0,
    },
    pcId: "pc-1",
    mobileId: "phone-1",
    lastMobileRevision: 0,
    lastPcSequence: 0,
    updatedAt: "2026-11-29T17:00:00.000Z",
  };
  const sink: MobileDeviceCollaborationSink = {
    getCollaboration: () => collaboration,
    append: async message => { messages.push(message); },
  };
  const { execution } = await createFacade();
  const executionWithCollaboration = new MobileDeviceExecutionFacade({
    ownerId: "phone-1",
    storage: execution.storage,
    bridge: bridge(),
    collaborationSink: sink,
    now: () => "2026-11-29T17:00:10.000Z",
  });
  await executionWithCollaboration.authorizeTarget("task-1");
  await executionWithCollaboration.connect("task-1");
  await executionWithCollaboration.dispatch("task-1", { attemptId: "attempt-1", action, requiresApproval: false, approved: false });
  await executionWithCollaboration.verify("task-1", action);
  const receipt = messages.at(-1);
  assert.equal(receipt?.kind, "receipt");
  assert.equal(receipt?.task.targetConnectionRevision, "connection-1");
  assert.equal((receipt?.payload as { readonly status: string }).status, "succeeded");
});

function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { resolve, promise };
}

const dispatchInput = { attemptId: "attempt-1", action, requiresApproval: false, approved: false };

test("a pending dispatch and its restart replay share one native invocation", async () => {
  const started = signal();
  const finish = signal();
  let calls = 0;
  const native = bridge();
  const { execution, storage } = await createFacade(bridge({
    async execute(action, binding) {
      calls++;
      started.resolve();
      await finish.promise;
      return native.execute(action, binding);
    },
  }));
  await execution.authorizeTarget("task-1");
  await execution.connect("task-1");
  const pending = execution.dispatch("task-1", dispatchInput);
  await started.promise;
  const restarted = new MobileDeviceExecutionFacade({ ownerId: "phone-1", storage, bridge: native });
  assert.equal((await restarted.dispatch("task-1", dispatchInput)).taskStatus, "executing");
  finish.resolve();
  const settled = await pending;
  assert.deepEqual(await restarted.dispatch("task-1", dispatchInput), settled);
  await assert.rejects(restarted.dispatch("task-1", {
    ...dispatchInput, action: { ...action, normalizedInput: { address: 2 } },
  }), { code: "invalid_state" });
  assert.equal(calls, 1);
  assert.equal(settled.journal.filter(item => item.kind === "dispatch_intent").length, 1);
});

test("interruption fences delayed receipts and requires fresh readback evidence", async () => {
  const started = signal();
  const finish = signal();
  const native = bridge();
  const { execution } = await createFacade(bridge({
    async execute(action, binding) {
      started.resolve();
      await finish.promise;
      return native.execute(action, binding);
    },
  }));
  await execution.authorizeTarget("task-1");
  await execution.connect("task-1");
  const pending = execution.dispatch("task-1", dispatchInput);
  await started.promise;
  const interrupted = await execution.suspend("task-1");
  finish.resolve();
  await assert.rejects(pending, { code: "invalid_state" });
  const late = await native.execute(action, binding);
  await assert.rejects(execution.recordReceipt("task-1", late), { code: "invalid_state" });
  const evidence = await native.verify(action, late, binding);
  await assert.rejects(execution.reconcileUnknown("task-1", { ...evidence, checkedAt: "2025-01-01T00:00:00.000Z" }), { code: "invalid_state" });
  assert.deepEqual(await execution.restore("task-1"), interrupted);
  assert.equal(interrupted.currentAttempt?.status, "unknown");
});

test("a failed receipt publication keeps the completed receipt for replay and verification", async () => {
  const sink = eventSink();
  const native = bridge();
  const storage = new InMemoryMobileDeviceExecutionStorage();
  let calls = 0;
  const execution = new MobileDeviceExecutionFacade({
    ownerId: "phone-1", storage, eventSink: sink,
    bridge: bridge({ async execute(action, binding) {
      calls++;
      sink.failNext = true;
      return native.execute(action, binding);
    } }),
  });
  await execution.createTask({ taskId: "task-1", targetDeviceId: "device-1", binding });
  await execution.authorizeTarget("task-1");
  await execution.connect("task-1");
  await assert.rejects(execution.dispatch("task-1", dispatchInput), { code: "event_publish_failed" });
  const settled = await execution.dispatch("task-1", dispatchInput);
  assert.equal(calls, 1);
  assert.equal(settled.taskStatus, "verifying");
  assert.equal(await execution.flushEvents("task-1"), 1);
  await assert.rejects(execution.verify("task-1", { ...action, normalizedInput: { address: 2 } }), { code: "target_changed" });
  assert.deepEqual(await execution.recordReceipt("task-1", settled.lastReceipt!), settled);
  await assert.rejects(execution.recordReceipt("task-1", { ...settled.lastReceipt!, status: "rejected" }), { code: "invalid_state" });
  const verified = await execution.verify("task-1", action);
  assert.deepEqual(await execution.verify("task-1", action), verified);
  assert.deepEqual(await execution.recordReceipt("task-1", settled.lastReceipt!), verified);
});

test("native writes require a current local confirmation bound to the complete request", async () => {
  const native = bridge();
  let calls = 0;
  const { execution } = await createFacade(bridge({ async execute(action, binding) {
    calls++;
    return native.execute(action, binding);
  } }));
  await execution.authorizeTarget("task-1");
  await execution.connect("task-1");
  const write = { ...action, capabilityId: "modbus.write_single_register", normalizedInput: { address: 1, value: 5 } };
  const input = { ...dispatchInput, approved: true, action: write };
  await assert.rejects(execution.dispatch("task-1", input), { code: "permission_denied" });
  await assert.rejects(execution.approveAction("task-1", write, "2025-01-01T00:00:00Z"), { code: "invalid_request" });
  const approval = await execution.approveAction("task-1", write, "2026-11-29T18:00:00Z");
  assert.equal(approval.journal.at(-1)?.kind, "action_approved");
  await assert.rejects(execution.dispatch("task-1", { ...input, action: { ...write, normalizedInput: { address: 2, value: 5 } } }), { code: "permission_denied" });
  await execution.disconnect("task-1");
  await execution.connect("task-1");
  await assert.rejects(execution.dispatch("task-1", input), { code: "permission_denied" });
  await execution.approveAction("task-1", write, "2026-11-29T18:00:00Z");
  await execution.dispatch("task-1", input);
  assert.equal(calls, 1);
});

test("expiry during intent publication persists a rejected action without calling the adapter", async () => {
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const start = "2026-11-29T17:00:00.000Z";
  const expires = "2026-11-29T17:05:00.000Z";
  let now = start;
  let calls = 0;
  const native = bridge();
  const execution = new MobileDeviceExecutionFacade({
    ownerId: "phone-1", storage, now: () => now, eventSink: { async append(event) {
      if (event.attemptId === "attempt-1") now = expires;
      return "appended" as const;
    } },
    bridge: bridge({ async execute(action, binding) { calls++; return native.execute(action, binding); } }),
  });
  await execution.createTask({ taskId: "task-1", targetDeviceId: "device-1", binding });
  await execution.authorizeTarget("task-1");
  await execution.connect("task-1");
  await execution.approveAction("task-1", action, expires);
  await assert.rejects(execution.dispatch("task-1", { ...dispatchInput, requiresApproval: true, approved: true }), { code: "permission_denied" });
  assert.equal(calls, 0);
  const record = await execution.restore("task-1");
  assert.equal(record.taskStatus, "failed");
  assert.equal(record.lastReceipt?.errorCode, "permission_denied");
});

test("long Mobile identities and changed generations replay stable owner events", async () => {
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const sink = eventSink();
  const ownerId = "p".repeat(512);
  const taskId = "t".repeat(512);
  const targetDeviceId = "d".repeat(512);
  let generation = 1;
  const first = new MobileDeviceExecutionFacade({ ownerId, storage, eventSink: sink, eventGeneration: () => generation });
  await first.createTask({ taskId, targetDeviceId, binding });
  const original = [...sink.events.values()][0]!;
  assert.equal(original.ownerId, ownerId);
  assert.ok(original.streamId.length <= 128);
  assert.ok(original.eventId.length <= 128);
  const restarted = new MobileDeviceExecutionFacade({ ownerId, storage, eventSink: { append(event) {
    assert.deepEqual(event, original);
    return "duplicate";
  } } });
  assert.equal(await restarted.flushEvents(taskId), 1);
  generation = 2;
  assert.equal(await first.flushEvents(taskId), 1);
  assert.equal(sink.events.size, 2);
  assert.equal([...sink.events.values()][1]?.generation, 2);
});

test("event generation is persisted on the Mobile task and used after restart", async () => {
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const events: number[] = [];
  const sink: MobileDeviceEventSink = { append(event) { events.push(event.generation); return "appended" as const; } };
  const first = new MobileDeviceExecutionFacade({ ownerId: "phone-1", storage, eventSink: sink });
  await first.createTask({ taskId: "generation-task", targetDeviceId: "device-1", binding });
  const created = await first.restore("generation-task");
  assert.equal(created.eventGeneration, 1);
  await storage.write({ ...created, eventGeneration: 2 });
  const restarted = new MobileDeviceExecutionFacade({ ownerId: "phone-1", storage, eventSink: sink });
  await restarted.flushEvents("generation-task");
  assert.ok(events.includes(2));
});
