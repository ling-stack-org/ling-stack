import assert from "node:assert/strict";
import test from "node:test";
import type { MobileTransportBindingV1 } from "@ling-stack/contracts";
import { installMobileDeviceAppLifecycle, MobileDeviceAppLifecycle } from "../src/device/mobile-device-app-state.ts";
import {
  InMemoryMobileDeviceExecutionStorage, MobileDeviceExecutionError, MobileDeviceExecutionFacade,
  type MobileDeviceTransportBridge, type MobileDeviceTransportBridgeFactory,
} from "../src/device/mobile-device-execution.ts";

const binding: MobileTransportBindingV1 = {
  transport: "lan", protocol: "modbus_tcp", endpointRef: "lan://bench", connectionRevision: "revision-1",
  protocolProfile: { schemaVersion: "1.0", host: "bench", port: 502, unitId: 1, profileRevision: "profile" },
  requiresOsPermission: true, requiresTargetAuthorization: true, networkScoped: true,
};

const connected = { state: "connected" as const, connectionRevision: binding.connectionRevision, changedAt: "2026-12-02T10:00:00Z" };
function bridge(overrides: Partial<MobileDeviceTransportBridge> = {}): MobileDeviceTransportBridge {
  return {
    async connect() { return connected; },
    async execute() { throw new Error("unexpected native dispatch"); },
    async verify() { throw new Error("unexpected native verification"); },
    ...overrides,
  };
}

async function setupTask(facade: MobileDeviceExecutionFacade, id: string) {
  await facade.createTask({ taskId: id, targetDeviceId: "device-" + id, binding });
  await facade.grantOsPermission(id);
  await facade.authorizeTarget(id);
}

function runtime(storage: InMemoryMobileDeviceExecutionStorage, factory: MobileDeviceTransportBridgeFactory) {
  const lifecycle: MobileDeviceAppLifecycle = new MobileDeviceAppLifecycle({
    storage, journalFacade: ownerId => new MobileDeviceExecutionFacade({ ownerId, storage, lifecycle }),
    async checkOsPermission() { return "denied"; },
  });
  const facade = new MobileDeviceExecutionFacade({ ownerId: "phone", storage, lifecycle, bridgeFactory: factory });
  return { lifecycle, facade };
}

test("AppState fences immediately, journals each task before releasing its handle and rechecks grants on resume", async () => {
  const storage = new InMemoryMobileDeviceExecutionStorage();
  const closed: string[] = [];
  let attempts = 0;
  const { lifecycle, facade } = runtime(storage, {
    supports: () => true,
    create() {
      const id = ["one", "two"][attempts++];
      return bridge({ async disconnect() {
        assert.equal((await storage.read(id))!.foreground, "suspended");
        closed.push(id);
      } });
    },
  });
  let listener: ((value: string) => void) | undefined;
  const errors: unknown[] = [];
  const stop = installMobileDeviceAppLifecycle(lifecycle, {
    currentState: "active", addEventListener(_event, next) { listener = next; return { remove() { listener = undefined; } }; },
  }, error => errors.push(error));
  try {
    await lifecycle.settled;
    for (const id of ["one", "two"]) { await setupTask(facade, id); await facade.connect(id); }
    listener!("background");
    assert.equal(lifecycle.active, false);
    await assert.rejects(facade.authorizeTarget("one"), (e: unknown) => e instanceof MobileDeviceExecutionError && e.code === "permission_denied");
    listener!("active");
    await lifecycle.settled;
    assert.deepEqual(closed.sort(), ["one", "two"]);
    for (const record of await storage.list()) {
      assert.equal(record.connection.state, "permission_required");
      assert.equal(record.osPermission, "denied");
      assert.equal(record.targetAuthorization, "required");
      assert.deepEqual(record.journal.slice(-2).map(event => event.kind), ["app_suspended", "app_resumed"]);
    }
    assert.equal(attempts, 2);
    assert.deepEqual(errors, []);
    assert.equal(lifecycle.active, true);
  } finally { stop(); }
  assert.equal(listener, undefined);
});

test("cold startup recovers an interrupted intent and preserves the original attempt without replay", async () => {
  const storage = new InMemoryMobileDeviceExecutionStorage();
  let calls = 0;
  const previous = new MobileDeviceExecutionFacade({ ownerId: "phone", storage, bridge: bridge({
    async execute(action) {
      calls++;
      return { actionId: action.actionId, status: "accepted", startedAt: connected.changedAt, observationIds: [] };
    },
  }) });
  await setupTask(previous, "old");
  await previous.connect("old");
  await previous.dispatch("old", { attemptId: "attempt", approved: false, requiresApproval: false, action: {
    taskId: "old", actionId: "action", targetDeviceId: "device-old", capabilityId: "read",
    capabilitySchemaVersion: "1.0", capabilitySnapshotId: "snapshot", normalizedInput: {}, idempotencyKey: "read-once",
  } });
  const { lifecycle, facade } = runtime(storage, { supports: () => true, create: () => { throw Error("unexpected transport creation"); } });
  await lifecycle.transition("active");
  const restored = await facade.restore("old");
  assert.equal(restored.taskStatus, "unknown");
  assert.equal(restored.currentAttempt?.attemptId, "attempt");
  assert.equal(restored.currentAttempt?.status, "unknown");
  assert.equal(restored.connection.state, "permission_required");
  assert.equal(calls, 1);
  await lifecycle.transition("active");
  assert.deepEqual((await facade.restore("old")).journal, restored.journal);
});

test("native open completing after suspension is closed and cannot publish a connected record", async () => {
  const storage = new InMemoryMobileDeviceExecutionStorage();
  let started!: () => void, release!: () => void;
  const opening = new Promise<void>(resolve => { started = resolve; });
  const blocked = new Promise<void>(resolve => { release = resolve; });
  let closes = 0;
  const { lifecycle, facade } = runtime(storage, { supports: () => true, create: () => bridge({
    async connect() { started(); await blocked; return connected; },
    async disconnect() { closes++; },
  }) });
  await lifecycle.transition("active"); await setupTask(facade, "one");
  const result = facade.connect("one");
  await opening;
  const background = lifecycle.transition("background");
  release();
  await assert.rejects(result);
  await background;
  assert.equal(closes, 1);
  const record = await facade.restore("one");
  assert.equal(record.connection.state, "offline"); assert.equal(record.foreground, "suspended");
  assert.equal(record.journal.some(event => event.detail === "connection established"), false);
});

test("a release failure keeps the app fenced and can be retried without repeating the journal transition", async () => {
  const storage = new InMemoryMobileDeviceExecutionStorage();
  let calls = 0;
  const { lifecycle, facade } = runtime(storage, { supports: () => true, create: () => bridge({ async disconnect() {
    if (++calls === 1) throw Error("close unavailable");
  } }) });
  await lifecycle.transition("active"); await setupTask(facade, "one"); await facade.connect("one");
  await assert.rejects(lifecycle.transition("background"), /close unavailable/);
  assert.equal(lifecycle.active, false);
  await lifecycle.transition("background");
  assert.equal(calls, 2);
  assert.equal((await facade.restore("one")).journal.filter(event => event.kind === "app_suspended").length, 1);
});
