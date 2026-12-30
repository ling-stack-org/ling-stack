import assert from "node:assert/strict";
import test from "node:test";

import {
  isDeviceEventEnvelopeV1, isDeviceEventSnapshotV1,
  type DeviceEventEnvelopeV1, type DeviceEventSnapshotV1, type MobileTransportBindingV1,
} from "@ling-stack/contracts";
import {
  AsyncStorageMobileDeviceExecutionStorage, MobileDeviceExecutionFacade,
} from "../src/device/mobile-device-execution.ts";

const taskId = "phone-job";
const ownerId = "owner";
const binding: MobileTransportBindingV1 = {
  transport: "lan", protocol: "modbus_tcp", endpointRef: "lan://station.local:502", connectionRevision: "link-1",
  protocolProfile: { schemaVersion: "1.0", host: "station.local", port: 502, unitId: 7, profileRevision: "restricted" },
  requiresOsPermission: false, requiresTargetAuthorization: true, networkScoped: true,
};
const scope = { targetDeviceId: "meter", connectionRevision: "link-1", isAuthorized: () => true };

async function fixture() {
  const values = new Map<string, string>();
  const native = {
    async getItem(key: string) { return values.get(key) ?? null; },
    async setItem(key: string, value: string) { values.set(key, value); },
    async getAllKeys() { return [...values.keys()]; },
    async multiGet(keys: readonly string[]) { return keys.map(key => [key, values.get(key) ?? null] as [string, string | null]); },
  };
  let generation = 1;
  const open = (owner = ownerId) => new MobileDeviceExecutionFacade({
    ownerId: owner, storage: new AsyncStorageMobileDeviceExecutionStorage(native), eventGeneration: () => generation,
  });
  const writer = open();
  await writer.createTask({ taskId, targetDeviceId: scope.targetDeviceId, binding });
  await writer.authorizeTarget(taskId);
  return { writer, open, values, advance: () => { generation += 1; } };
}

async function replay(reader: MobileDeviceExecutionFacade, through: number, after?: DeviceEventEnvelopeV1 | DeviceEventSnapshotV1) {
  const controller = new AbortController();
  const events: DeviceEventEnvelopeV1[] = [];
  await reader.subscribeEvents(taskId, {
    ...scope, after, signal: controller.signal, sink: { append(event) {
      events.push(event);
      if (event.sequence >= through) controller.abort();
      return "appended";
    } },
  });
  return events;
}

test("native storage commits wake a separate reader and a slow sink replays persisted rows in order", async () => {
  const { open, values, writer } = await fixture();
  const reader = open();
  const events: DeviceEventEnvelopeV1[] = [];
  const controller = new AbortController();
  let release!: () => void, first!: () => void;
  const ready = new Promise<void>(resolve => { first = resolve; });
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const watching = reader.subscribeEvents(taskId, {
    ...scope, signal: controller.signal, sink: { async append(event) {
      assert.ok(isDeviceEventEnvelopeV1(event));
      assert.ok((await writer.restore(taskId)).journal.length >= event.sequence);
      events.push(event);
      if (event.sequence === 1) { first(); await blocked; }
      if (event.sequence === 4) controller.abort();
      return "appended" as const;
    } },
  });
  await ready;
  await writer.disconnect(taskId, "station.local:502 secret");
  await writer.authorizeTarget(taskId);
  assert.deepEqual(events.map(event => event.sequence), [1]);
  release();
  await watching;
  assert.deepEqual(events.map(event => event.sequence), [1, 2, 3, 4]);
  assert.ok(!JSON.stringify(events).includes("station.local"));
  assert.ok(!JSON.stringify(events).includes("restricted"));
  assert.equal(values.size, 1);
  await writer.disconnect(taskId);
  const resumed = await replay(open(), 5, events.at(-1));
  assert.deepEqual(resumed.map(event => event.sequence), [5]);
  assert.deepEqual(await replay(open(), 5), [...events, ...resumed]);
});

test("an idle subscription resumes from a snapshot and generation changes require the current snapshot", async () => {
  const { open, writer, advance } = await fixture();
  const snapshot = await open().eventSnapshot(taskId);
  assert.ok(isDeviceEventSnapshotV1(snapshot));
  assert.equal(snapshot.lastSequence, 2);
  assert.equal(snapshot.generation, 1);
  assert.ok(!JSON.stringify(snapshot).includes("station.local"));
  const events = replay(open(), 3, snapshot);
  await new Promise<void>(resolve => setImmediate(resolve));
  await writer.disconnect(taskId);
  assert.deepEqual((await events).map(event => event.sequence), [3]);
  advance();
  await assert.rejects(replay(open(), 3, snapshot), { code: "generation_mismatch" });
  const current = await open().eventSnapshot(taskId);
  assert.equal(current.generation, 2);
  assert.notEqual(current.snapshotId, snapshot.snapshotId);
  await writer.authorizeTarget(taskId);
  const [next] = await replay(open(), 4, current);
  assert.equal(next?.generation, 2);
  assert.equal(next?.sequence, 4);
});

test("replay rejects a foreign, forged or future acknowledgement before crossing a task boundary", async () => {
  const { open } = await fixture();
  const [event] = await replay(open(), 1);
  assert.ok(event);
  await assert.rejects(replay(open(), 2, { ...event, ownerId: "other" }), { code: "owner_mismatch" });
  await assert.rejects(replay(open(), 2, { ...event, payload: null }), { code: "sequence_mismatch" });
  await assert.rejects(replay(open(), 2, { ...event, sequence: 3 }), { code: "sequence_mismatch" });
  await assert.rejects(replay(open(), 2, { ...await open().eventSnapshot(taskId), lastSequence: 9 }), { code: "sequence_mismatch" });
  await assert.rejects(replay(open("other"), 2), { code: "permission_denied" });
  await assert.rejects(open("other").eventSnapshot(taskId), { code: "permission_denied" });
  for (const override of [{ targetDeviceId: "other" }, { connectionRevision: "other" }]) {
    await assert.rejects(open().subscribeEvents(taskId, {
      ...scope, ...override, signal: new AbortController().signal, sink: { append: () => assert.fail("foreign subscription") },
    }), { code: "target_mismatch" });
  }
});

test("cancellation and permission loss interrupt a blocked sink without admitting subsequent events", async () => {
  for (const action of ["cancel", "denyOsPermission", "denyTargetAuthorization", "suspend"] as const) {
    const { open, writer } = await fixture();
    const controller = new AbortController();
    let started!: () => void;
    const ready = new Promise<void>(resolve => { started = resolve; });
    let calls = 0;
    let active: AbortSignal | undefined;
    const watching = open().subscribeEvents(taskId, {
      ...scope, signal: controller.signal, sink: { append(_event, signal) {
        calls++;
        active = signal;
        started();
        return new Promise<"appended">(() => {});
      } },
    });
    await ready;
    if (action === "cancel") controller.abort();
    else await writer[action](taskId);
    await watching;
    assert.equal(active?.aborted, true);
    assert.equal(calls, 1);
    if (action !== "cancel") {
      await assert.rejects(open().eventSnapshot(taskId), { code: "permission_denied" });
      await assert.rejects(replay(open(), 1), { code: "permission_denied" });
    }
    if (action === "denyTargetAuthorization") {
      await writer.authorizeTarget(taskId);
      const events = await replay(open(), 4);
      assert.deepEqual(events.slice(-2).map(event => event.kind), ["revocation", "approval"]);
    }
  }
});

test("a revoked consumer, failed sink or stale generation cannot advance a replay checkpoint", async () => {
  const { open, advance } = await fixture();
  const controller = new AbortController();
  let authorized = true;
  const seen: number[] = [];
  await open().subscribeEvents(taskId, {
    ...scope, isAuthorized: () => authorized, signal: controller.signal,
    sink: { append(event) { seen.push(event.sequence); authorized = false; return "appended"; } },
  });
  assert.deepEqual(seen, [1]);
  await assert.rejects(open().subscribeEvents(taskId, {
    ...scope, signal: controller.signal, sink: { append() { throw new Error("consumer unavailable"); } },
  }), /consumer unavailable/u);
  await assert.rejects(open().subscribeEvents(taskId, {
    ...scope, signal: controller.signal, sink: { append() { advance(); return "duplicate"; } },
  }), { code: "generation_mismatch" });
  assert.deepEqual((await replay(open(), 2)).map(event => event.sequence), [1, 2]);
});

test("cancelling a pending native storage read does not wait for the backend or publish a late row", async () => {
  let started = false;
  const controller = new AbortController();
  const reader = new MobileDeviceExecutionFacade({
    ownerId, storage: {
      read() { started = true; return new Promise(() => {}); },
      async list() { return []; },
      async write() { assert.fail("reading events cannot write task history"); },
    },
  });
  const watching = reader.subscribeEvents(taskId, {
    ...scope, signal: controller.signal, sink: { append() { assert.fail("cancelled subscription"); } },
  });
  assert.equal(started, true);
  controller.abort();
  await watching;
});
