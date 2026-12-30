import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import { DEFAULT_WORKSPACE_ID, DeviceCapabilityBroker, SqliteDeviceSupportStore, SqliteModbusTcpTargetCatalog } from "@ling-stack/core";
import { createDaemonServer, SqliteDeviceTaskFacade } from "../dist/index.js";
import { RemoteAccessStateStore } from "../dist/features/remote-access/state-store.js";
import { createRemoteGatewayIdentity } from "../dist/features/remote-access/pairing-auth-service.js";
import { ModbusRegisterReadTasks } from "../dist/features/device-support/modbus-register-read-tasks.js";

type ReadResult = ReturnType<ModbusRegisterReadTasks["get"]>;

test("older register journals preserve history and resume only reads with their original authority", async t => {
  const assigned = { workspaceId: DEFAULT_WORKSPACE_ID, workspaceBindingId: "pair", deviceId: "phone", deviceEpoch: 1 };
  const now = "2026-12-02T10:00:00.000Z";
  const calls: number[] = [];
  const registers = createServer(socket => {
    let frame = Buffer.alloc(0);
    socket.on("data", chunk => {
      frame = Buffer.concat([frame, Buffer.from(chunk)]);
      if (frame.length < 12) return;
      calls.push(frame[6]!);
      const response = Buffer.from([0, 0, 0, 0, 0, 5, frame[6]!, frame[7]!, 2, 0x10, 0x7a]);
      response.writeUInt16BE(frame.readUInt16BE(0), 0);
      socket.end(response);
    });
  });
  await new Promise<void>(done => registers.listen(0, "127.0.0.1", done));
  const network = registers.address();
  assert.ok(network && typeof network === "object");
  t.after(() => new Promise<void>(done => registers.close(() => done())));
  for (const withFingerprint of [false, true]) {
    const store = new SqliteDeviceSupportStore();
    const catalog = new SqliteModbusTcpTargetCatalog();
    t.after(() => { catalog.close(); store.close(); });
    const reopen = () => {
      const broker = new DeviceCapabilityBroker({ store, now: () => now });
      return { broker, tasks: new ModbusRegisterReadTasks(broker, catalog, () => assigned) };
    };
    const { broker, tasks: before } = reopen();
    catalog.registerTarget({ targetId: "bench", profile: { schemaVersion: "1.0", host: "127.0.0.1", port: network.port, unitId: 7,
      profileRevision: "p1", connectionRevision: "c1" } }, now);
    const local = { requestId: "local", expectedConnectionRevision: "c1", capabilityId: "modbus.read_input_registers", address: 0,
      quantity: 1, approval: "local", shareReading: false } as const;
    const prepared = await before.create("bench", local);
    const waiting = await before.create("bench", { ...local, requestId: "paired", approval: "paired" });
    const history = await before.create("bench", { ...local, requestId: "history", shareReading: true });
    await broker.execute(store.getActiveAttempt(history.task.taskId)!.request);
    const db = store.database;
    db.exec("DROP INDEX idx_modbus_read_peer");
    for (const column of ["peer_binding", "unit_id", "expires_at", ...(withFingerprint ? [] : ["profile_fingerprint"])]) {
      db.exec(`ALTER TABLE modbus_register_read_tasks DROP COLUMN ${column}`);
    }
    const { tasks: migrated } = reopen();
    const archived = migrated.get("bench", history.task.taskId);
    assert.equal(archived.task.status, "succeeded");
    assert.deepEqual(archived.observations[0]?.value, { functionCode: 4, unitId: 7, address: 0, values: [4218] });
    assert.equal(migrated.permitsPeer(history.task.taskId, assigned, true), true);
    assert.equal(migrated.permitsPeer(history.task.taskId, assigned), false);
    assert.equal(migrated.permitsPeer(prepared.task.taskId, assigned, true), false);
    assert.equal(migrated.get("bench", waiting.task.taskId).task.status, "cancelled");
    assert.equal(migrated.permitsPeer(waiting.task.taskId, assigned), false);
    assert.deepEqual(migrated.listReviews(assigned), []);
    assert.equal(migrated.get("bench", prepared.task.taskId).task.status, withFingerprint ? "awaiting_approval" : "cancelled");
    const metadata = db.prepare("SELECT unit_id,expires_at FROM modbus_register_read_tasks WHERE task_id=?").get(prepared.task.taskId);
    assert.equal(metadata?.unit_id, 7);
    assert.equal(metadata?.expires_at, waiting.approval!.expiresAt);
    const length = store.listAttempts(prepared.task.taskId).length;
    const restarted = reopen();
    assert.equal((await restarted.tasks.create("bench", local)).task.taskId, prepared.task.taskId);
    assert.equal(store.listAttempts(prepared.task.taskId).length, length);
    if (withFingerprint) {
      await restarted.broker.execute(store.getActiveAttempt(prepared.task.taskId)!.request);
      assert.equal(migrated.get("bench", prepared.task.taskId).task.status, "succeeded");
    }
  }
  assert.deepEqual(calls, [7, 7, 7]);
});

test("local register reads survive daemon restart, require exact paired approval and project only shared measurements", async t => {
  const home = await mkdtemp(join(tmpdir(), "ling-modbus-read-"));
  const before = process.env.LING_STACK_HOME;
  process.env.LING_STACK_HOME = home;
  const calls: number[] = [];
  const registers = createServer(socket => {
    let pending = Buffer.alloc(0);
    socket.on("data", chunk => {
      pending = Buffer.concat([pending, Buffer.from(chunk)]);
      if (pending.length < 12) return;
      assert.equal(pending.length, 12);
      assert.equal(pending[6], 1);
      assert.equal(pending.readUInt16BE(8), 0);
      assert.equal(pending.readUInt16BE(10), 1);
      calls.push(pending[7]!);
      const response = Buffer.from([0, 0, 0, 0, 0, 5, 1, pending[7]!, 2, 0x10, 0x7a]);
      response.writeUInt16BE(pending.readUInt16BE(0), 0);
      socket.end(response);
    });
  });
  await new Promise<void>(resolve => registers.listen(0, "127.0.0.1", resolve));
  const listener = registers.address();
  assert.ok(listener && typeof listener === "object");
  const profile = { schemaVersion: "1.0", host: "127.0.0.1", port: listener.port, unitId: 1, profileRevision: "p1", connectionRevision: "c1" };
  const config = { host: "127.0.0.1", port: 0, defaultWorkspaceCwd: home, authToken: "isolated-test-device-token" };
  let daemon = createDaemonServer(config);
  let origin = "";
  async function launch() {
    await daemon.start();
    const address = daemon.server.address();
    assert.ok(address && typeof address === "object");
    origin = `http://127.0.0.1:${address.port}/device-support/modbus-tcp/targets`;
  }
  let observer: SqliteDeviceSupportStore | undefined;
  t.after(async () => {
    await daemon.stop();
    observer?.close();
    await new Promise<void>(resolve => registers.close(() => resolve()));
    if (before === undefined) delete process.env.LING_STACK_HOME;
    else process.env.LING_STACK_HOME = before;
    await rm(home, { recursive: true, force: true });
  });
  const headers = { authorization: `Bearer ${config.authToken}`, "content-type": "application/json" };
  const post = (path: string, value: unknown) => fetch(origin + path, { method: "POST", headers, body: JSON.stringify(value) });
  const path = "/bench/read-tasks";
  const local = { requestId: "on_pc", expectedConnectionRevision: "c1", capabilityId: "modbus.read_holding_registers", address: 0 };
  async function get(id: string): Promise<ReadResult> {
    const response = await fetch(origin + path + "/" + id, { headers });
    assert.equal(response.status, 200);
    return await response.json() as ReadResult;
  }
  async function until(id: string, status: string) {
    const end = Date.now() + 5000;
    for (;;) {
      const result = await get(id);
      if (result.task.status === status) return result;
      assert.ok(Date.now() < end, `Expected ${status}, got ${result.task.status}`);
      await delay(20);
    }
  }
  await launch();
  assert.equal((await fetch(origin + path, { method: "POST", body: JSON.stringify(local) })).status, 401);
  assert.equal((await post(path, local)).status, 404);
  assert.equal((await post("", { targetId: "bench", profile })).status, 201);
  assert.equal((await post(path, { ...local, workspaceId: "another" })).status, 400);
  assert.equal((await post(path, { ...local, host: "localhost" })).status, 400);
  assert.equal((await post(path, { ...local, capabilityId: "modbus.write_single_register" })).status, 400);
  assert.equal((await post(path, { ...local, expectedConnectionRevision: "old" })).status, 409);
  const simultaneous = await Promise.all([post(path, local), post(path, local)]);
  assert.ok(simultaneous.every(response => response.status === 202));
  const first = await simultaneous[0]!.json() as ReadResult;
  const privateResult = await until(first.task.taskId, "succeeded");
  assert.deepEqual(privateResult.observations[0]?.value, { functionCode: 3, unitId: 1, address: 0, values: [4218] });
  assert.equal(privateResult.task.observations[0]?.value, undefined);
  assert.equal((await post(path, { ...local, shareReading: true })).status, 409);
  const paired = { ...local, requestId: "on_phone", capabilityId: "modbus.read_input_registers", approval: "paired", shareReading: true };
  assert.equal((await post(path, paired)).status, 409);
  const enrollment = new RemoteAccessStateStore({ stateDir: join(home, "state"), listenerPort: 18994, createIdentity: createRemoteGatewayIdentity });
  const phone = createRemoteGatewayIdentity(new Date().toISOString());
  enrollment.updateState(state => ({
    ...state, enabled: true, gatewayOrigin: "https://pc.example", deviceEpoch: 1,
    pairedDevice: { deviceId: "test-phone", deviceEpoch: 1, platform: "ios", displayName: "Test phone", pairedAt: new Date().toISOString(),
      publicKeyFingerprint: phone.publicKeyFingerprint, publicKeyJwk: phone.publicKeyJwk },
  }));
  const waiting = await (await post(path, paired)).json() as ReadResult;
  assert.equal(waiting.task.status, "awaiting_approval");
  await daemon.stop();
  daemon = createDaemonServer(config);
  await launch();
  assert.deepEqual((await get(waiting.task.taskId)).approval, waiting.approval);
  assert.deepEqual(calls, [3]);
  observer = new SqliteDeviceSupportStore({ databasePath: join(home, "state", "device-support", "device-support.sqlite") });
  const facade = new SqliteDeviceTaskFacade({ store: observer });
  assert.equal(facade.listDevices({ workspaceId: DEFAULT_WORKSPACE_ID, commandId: "devices" }).devices.length, 1);
  assert.throws(() => facade.getTaskStatus({ workspaceId: "other", taskId: waiting.task.taskId, commandId: "wrong" }));
  const assignedPeer = { workspaceId: DEFAULT_WORKSPACE_ID, workspaceBindingId: enrollment.readState().workspaceBindingId, deviceId: "test-phone", deviceEpoch: 1 };
  const catalog = new SqliteModbusTcpTargetCatalog({ databasePath: join(home, "state", "device-support", "modbus-tcp-targets.sqlite") });
  t.after(() => catalog.close());
  const reviewed = new ModbusRegisterReadTasks(new DeviceCapabilityBroker({ store: observer }), catalog, () => assignedPeer);
  const [pending] = reviewed.listReviews(assignedPeer);
  assert.ok(pending?.approval);
  assert.deepEqual([pending.targetLabel, pending.functionCode, pending.unitId, pending.address, pending.quantity], ["bench", 4, 1, 0, 1]);
  for (const unrelated of [{ workspaceId: "other" }, { workspaceBindingId: "new" }, { deviceEpoch: 2 }, { deviceId: "other" }]) {
    assert.deepEqual(reviewed.listReviews({ ...assignedPeer, ...unrelated }), []);
    assert.equal(reviewed.permitsPeer(pending.taskId, { ...assignedPeer, ...unrelated }), false);
  }
  const scope = { ...pending.approval, taskId: pending.taskId, actionId: pending.actionId, workspaceId: DEFAULT_WORKSPACE_ID, expiresAt: pending.expiresAt };
  const approval = { commandId: "accept", workspaceId: scope.workspaceId, taskId: scope.taskId, actionId: scope.actionId, approvalId: "accept",
    capabilitySnapshotId: scope.capabilitySnapshotId, connectionRevision: scope.connectionRevision, normalizedInputDigest: scope.normalizedInputDigest,
    approvalExpiresAt: scope.expiresAt };
  assert.throws(() => facade.approveTask({ ...approval, normalizedInputDigest: "0".repeat(64) }));
  facade.approveTask(approval);
  const shared = await until(waiting.task.taskId, "succeeded");
  const peer = facade.getTaskStatus({ workspaceId: DEFAULT_WORKSPACE_ID, taskId: waiting.task.taskId, commandId: "status" });
  assert.deepEqual(peer.observations[0]?.value, shared.observations[0]?.value);
  assert.deepEqual(peer.observations[0]?.value, { functionCode: 4, unitId: 1, address: 0, values: [4218] });
  assert.equal(JSON.stringify(peer).includes("127.0.0.1"), false);
  assert.deepEqual(reviewed.listReviews(assignedPeer).map(row => [row.taskId, row.approval, row.values]), [[pending.taskId, undefined, [4218]]]);
  const toCancel = await (await post(path, { ...paired, requestId: "to_cancel" })).json() as ReadResult;
  facade.revokeTask({ commandId: "withdraw", workspaceId: DEFAULT_WORKSPACE_ID, taskId: toCancel.task.taskId });
  assert.equal(reviewed.listReviews(assignedPeer).find(row => row.taskId === toCancel.task.taskId)?.status, "cancelled");
  const expired = await (await post(path, { ...paired, requestId: "expired" })).json() as ReadResult;
  const earlierFacade = new SqliteDeviceTaskFacade({ store: observer, now: () => new Date(Date.now() - 3000).toISOString() });
  const expiry = new Date(Date.now() - 1000).toISOString();
  earlierFacade.approveTask({ ...approval, taskId: expired.task.taskId, actionId: expired.approval!.actionId, normalizedInputDigest: expired.approval!.normalizedInputDigest, approvalExpiresAt: expiry });
  await until(expired.task.taskId, "failed");
  const revoked = await (await post(path, { ...paired, requestId: "revoked" })).json() as ReadResult;
  assert.equal((await fetch(origin + "/bench", { method: "DELETE", headers, body: JSON.stringify({ expectedConnectionRevision: "c1" }) })).status, 200);
  facade.approveTask({ ...approval, taskId: revoked.task.taskId, actionId: revoked.approval!.actionId, normalizedInputDigest: revoked.approval!.normalizedInputDigest });
  await until(revoked.task.taskId, "failed");
  await post(path, paired);
  assert.deepEqual(calls, [3, 4]);
});
