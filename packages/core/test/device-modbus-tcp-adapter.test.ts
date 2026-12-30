import assert from "node:assert/strict";
import test from "node:test";

import type {
  DeviceActionRequestV1,
  DeviceCapabilitySnapshotV1,
  DeviceProfileV1,
  DeviceTaskV1,
  ModbusTcpConnectionProfileV1,
} from "@ling-stack/contracts";
import {
  DeviceBrokerError,
  DeviceCapabilityBroker,
  ModbusTcpDeviceAdapter,
  ModbusTcpTransportError,
  digestRequest,
  type ModbusTcpDeviceTransport,
  type ModbusTcpDeviceAdapterOptions,
} from "../dist/index.js";
import { SqliteDeviceSupportStore } from "../dist/storage/sqlite/device-support-store.js";

const now = "2026-11-29T12:00:00.000Z";
const later = "2026-11-29T12:00:01.000Z";
const connection: ModbusTcpConnectionProfileV1 = {
  schemaVersion: "1.0",
  host: "192.0.2.20",
  port: 502,
  unitId: 1,
  profileRevision: "profile-1",
  connectionRevision: "connection-1",
};

const profile: DeviceProfileV1 = {
  device: {
    id: "modbus-device-1",
    ownerScope: "workspace-1",
    displayName: "Bench controller",
    kind: "hardware",
    lifecycleStatus: "healthy",
    profileRevision: "profile-1",
    runtimeOwnerId: "daemon-1",
  },
  adapterId: "modbus-tcp-device",
  adapterVersion: "1.0.0",
  transports: ["tcp"],
  connectionRefs: ["modbus-tcp://192.0.2.20:502?unitId=1"],
  transportDeployments: [{ transport: "tcp", mode: "none", pairing: "user_confirmation", removal: "disconnect_only" }],
  profileRevision: "profile-1",
  source: "adapter",
};

class FakeTransport implements ModbusTcpDeviceTransport {
  readonly requests: number[] = [];
  readonly fail: boolean;
  readonly failOnFunctionCode?: number;

  constructor(fail = false, failOnFunctionCode?: number) {
    this.fail = fail;
    this.failOnFunctionCode = failOnFunctionCode;
  }

  async connect(): Promise<void> {}

  async exchange(request: { readonly transactionId: number; readonly unitId: number; readonly functionCode: number; readonly data?: Uint8Array }) {
    this.requests.push(request.functionCode);
    if (this.fail || request.functionCode === this.failOnFunctionCode) throw new ModbusTcpTransportError("request_timeout", "bench response timeout");
    if (request.functionCode === 3) {
      const quantity = ((request.data?.[2] ?? 0) << 8) | (request.data?.[3] ?? 0);
      const data = new Uint8Array(1 + quantity * 2);
      data[0] = quantity * 2;
      for (let index = 0; index < quantity; index += 1) {
        data[index * 2 + 1] = 0;
        data[index * 2 + 2] = 0x2a;
      }
      return { transactionId: request.transactionId, protocolId: 0, length: data.length + 2, unitId: request.unitId, pdu: { functionCode: 3, data } } as const;
    }
    return { transactionId: request.transactionId, protocolId: 0, length: (request.data?.length ?? 0) + 2, unitId: request.unitId, pdu: { functionCode: request.functionCode, data: request.data ?? new Uint8Array() } } as const;
  }

  close(): void {}
}

function adapter(fake: FakeTransport, recordObservation?: ModbusTcpDeviceAdapterOptions["recordObservation"]): ModbusTcpDeviceAdapter {
  return new ModbusTcpDeviceAdapter({
    resolveConnection: () => connection,
    recordObservation,
    transportFactory: () => fake,
    now: () => now,
  });
}

function task(id: string): DeviceTaskV1 {
  return { id, ownerKind: "daemon", ownerId: "daemon-1", targetDeviceIds: [profile.device.id], status: "planning", capabilitySnapshotIds: ["snapshot-1"], createdAt: now, updatedAt: now };
}

function request(capabilityId: string, id = "action-1", taskId = "task-1"): DeviceActionRequestV1 {
  const normalizedInput: Record<string, number> = capabilityId === "modbus.write_single_register"
    ? { transactionId: 1, address: 4, value: 0x2a }
    : { transactionId: 1, address: 4, quantity: 1 };
  return {
    actionId: id,
    taskId,
    targetDeviceId: profile.device.id,
    capabilityId,
    capabilitySchemaVersion: "1.0",
    capabilitySnapshotId: "snapshot-1",
    normalizedInput,
    idempotencyKey: `${taskId}:${id}`,
  };
}

function fixture(fake: FakeTransport) {
  const store = new SqliteDeviceSupportStore();
  const adapterInstance = adapter(fake, (taskId, observation) => store.appendObservation(taskId, observation, observation.observedAt));
  const broker = new DeviceCapabilityBroker({ store, now: () => now });
  broker.registerAdapter(adapterInstance);
  broker.registerDevice(adapterInstance.manifest.adapterId, profile);
  const snapshot = adapterInstance.getCapabilities({ profile, connectionRevision: connection.connectionRevision });
  return snapshot.then((value: DeviceCapabilitySnapshotV1) => {
    store.saveCapabilitySnapshot({ ...value, snapshotId: "snapshot-1" }, now);
    return { store, broker, adapter: adapterInstance };
  });
}

test("discovery binds the live Modbus connection independently of the profile revision", async t => {
  const store = new SqliteDeviceSupportStore();
  t.after(() => store.close());
  const broker = new DeviceCapabilityBroker({ store, now: () => now });
  let active = connection;
  let transports = 0;
  const device = new ModbusTcpDeviceAdapter({
    resolveConnection: () => active, now: () => now,
    transportFactory() { transports += 1; return new FakeTransport(); },
  });
  broker.registerAdapter(device);
  const found = await broker.discover(device.manifest.adapterId, { ownerId: "daemon-1", connectionRef: profile.connectionRefs[0]! });
  const snapshot = store.getLatestCapabilitySnapshot(found.device.id)!;
  assert.equal(found.profileRevision, connection.profileRevision);
  assert.equal(snapshot.connectionRevision, connection.connectionRevision);
  store.createTask({ ...task("discovered"), targetDeviceIds: [found.device.id], capabilitySnapshotIds: [snapshot.snapshotId] }, now);
  const base = { ...request("modbus.write_single_register", "write", "discovered"), targetDeviceId: found.device.id,
    capabilitySnapshotId: snapshot.snapshotId };
  active = { ...connection, connectionRevision: "replacement" };
  const result = await broker.execute({ ...base, approvalId: "grant", approval: {
    approvalId: "grant", taskId: base.taskId, actionId: base.actionId, targetDeviceId: base.targetDeviceId,
    capabilitySnapshotId: snapshot.snapshotId, connectionRevision: snapshot.connectionRevision,
    policyRevision: broker.policyRevision, normalizedInputDigest: digestRequest(base), expiresAt: later,
  } });
  assert.equal(result.attempt.receipt?.status, "rejected");
  assert.equal(result.attempt.receipt?.errorCode, "target_changed");
  assert.equal(transports, 0);
});

test("Modbus TCP adapter executes a typed read through the broker", async () => {
  const fake = new FakeTransport();
  const { store, broker } = await fixture(fake);
  store.createTask(task("task-1"), now);
  const result = await broker.execute(request("modbus.read_holding_registers"));
  assert.equal(result.attempt.status, "completed");
  assert.equal(store.getTask("task-1")?.status, "succeeded");
  const observation = store.listObservations("task-1")[0]!;
  assert.equal(observation.id, result.attempt.receipt?.observationIds[0]);
  assert.equal(observation.redactionClass, "sensitive");
  assert.deepEqual(observation.value, { unitId: 1, functionCode: 3, address: 4, values: [42] });
  assert.deepEqual(fake.requests, [3]);
  store.close();
});

test("Modbus TCP writes require exact approval and verify by readback", async () => {
  const fake = new FakeTransport();
  const { store, broker } = await fixture(fake);
  store.createTask(task("task-write"), now);
  const base = request("modbus.write_single_register", "action-write", "task-write");
  await assert.rejects(() => broker.execute(base), (error: unknown) => error instanceof DeviceBrokerError && error.code === "permission_denied");
  const approved: DeviceActionRequestV1 = {
    ...base,
    approvalId: "approval-write",
    approval: {
      approvalId: "approval-write",
      taskId: base.taskId,
      actionId: base.actionId,
      targetDeviceId: base.targetDeviceId,
      capabilitySnapshotId: base.capabilitySnapshotId,
      connectionRevision: connection.connectionRevision,
      policyRevision: "device-policy-v1",
      normalizedInputDigest: digestRequest(base),
      expiresAt: "2026-11-29T12:05:00.000Z",
    },
  };
  const result = await broker.execute(approved);
  assert.equal(result.attempt.status, "completed");
  assert.equal(result.attempt.verification?.status, "verified");
  assert.equal(store.getTask("task-write")?.status, "succeeded");
  assert.deepEqual(fake.requests, [6, 3]);
  store.close();
});

test("Modbus TCP transport timeout becomes an unknown task outcome", async () => {
  const fake = new FakeTransport(true);
  const { store, broker } = await fixture(fake);
  store.createTask(task("task-timeout"), now);
  const result = await broker.execute(request("modbus.read_holding_registers", "action-timeout", "task-timeout"));
  assert.equal(result.attempt.status, "unknown");
  assert.equal(result.attempt.receipt?.errorCode, "timeout");
  assert.equal(store.getTask("task-timeout")?.status, "unknown");
  store.close();
});

test("Modbus TCP readback timeout keeps a completed write unknown", async () => {
  const fake = new FakeTransport(false, 3);
  const { store, broker } = await fixture(fake);
  const writeTask = task("task-readback-timeout");
  store.createTask(writeTask, now);
  const base = request("modbus.write_single_register", "action-readback-timeout", writeTask.id);
  const approved: DeviceActionRequestV1 = {
    ...base,
    approvalId: "approval-readback-timeout",
    approval: {
      approvalId: "approval-readback-timeout",
      taskId: base.taskId,
      actionId: base.actionId,
      targetDeviceId: base.targetDeviceId,
      capabilitySnapshotId: base.capabilitySnapshotId,
      connectionRevision: connection.connectionRevision,
      policyRevision: "device-policy-v1",
      normalizedInputDigest: digestRequest(base),
      expiresAt: "2026-11-29T12:05:00.000Z",
    },
  };
  const result = await broker.execute(approved);
  assert.equal(result.attempt.status, "unknown");
  assert.equal(result.attempt.verification?.status, "not_evaluable");
  assert.equal(store.getTask(writeTask.id)?.status, "unknown");
  assert.deepEqual(fake.requests, [6, 3]);
  store.close();
});

test("Modbus broker cannot address an alternative unit on the selected connection", async t => {
  const fake = new FakeTransport();
  const { store, broker } = await fixture(fake);
  t.after(() => store.close());
  const readTask = task("unit-task");
  store.createTask(readTask, now);
  const action = request("modbus.read_holding_registers", "unit-read", readTask.id);
  const result = await broker.execute({ ...action, normalizedInput: { transactionId: 1, address: 0, quantity: 1, unitId: 7 } });
  assert.equal(result.attempt.receipt?.status, "rejected");
  assert.equal(result.attempt.receipt?.errorCode, "target_changed");
  assert.deepEqual(fake.requests, []);
});

test("recovery of a block write rechecks authority at send time and records a mismatching FC03 observation", async () => {
  const transport = new FakeTransport();
  const device = adapter(transport);
  const base = { ...request("modbus.write_multiple_registers"), normalizedInput: { transactionId: 8, address: 4, values: [42, 43] },
    recoveryPlan: { schemaVersion: "1.0", strategy: "reconnect_and_verify", verificationCapabilityId: "modbus.read_holding_registers",
      baselineObservationIds: ["before"], deadlineAt: later, maxAttempts: 2 } } as const;
  const approved = { ...base, approvalId: "grant", approval: {
    approvalId: "grant", taskId: base.taskId, actionId: base.actionId, targetDeviceId: base.targetDeviceId,
    capabilitySnapshotId: base.capabilitySnapshotId, connectionRevision: connection.connectionRevision,
    policyRevision: "device-policy-v1", normalizedInputDigest: digestRequest(base), expiresAt: later,
  } };
  let revoked = false;
  const input = { profile, request: approved, signal: new AbortController().signal, beforeSend() {
    if (revoked) throw new Error("revoked during connect");
  } };
  transport.connect = async () => { revoked = true; };
  await assert.rejects(device.readbackAfterReconnect(input), /revoked during connect/);
  await assert.rejects(device.readbackAfterReconnect({ ...input, request: { ...approved,
    recoveryPlan: { ...base.recoveryPlan, strategy: "operator_reconnect" } } }), { code: "permission_denied" });
  await assert.rejects(device.readbackAfterReconnect({ ...input, request: { ...approved,
    approval: { ...approved.approval, connectionRevision: "different" } } }), { code: "target_changed" });
  assert.deepEqual(transport.requests, []);
  transport.connect = async () => { revoked = false; };
  const { matches, observation } = await device.readbackAfterReconnect(input);
  assert.equal(matches, false);
  assert.equal(observation.redactionClass, "sensitive");
  assert.deepEqual(observation.value, { functionCode: 3, address: 4, unitId: 1, values: [42, 42] });
  assert.deepEqual(transport.requests, [3]);
});

test("changing a binding or expiring approval during socket setup prevents any frame", async () => {
  for (const change of ["connection", "expiry"] as const) {
    let active = connection;
    let clock = now;
    const fake = new FakeTransport();
    fake.connect = async () => {
      if (change === "connection") active = { ...connection, unitId: 3, connectionRevision: "r2" };
      else clock = later;
    };
    const adapter = new ModbusTcpDeviceAdapter({ resolveConnection: () => active, transportFactory: () => fake, now: () => clock });
    const snapshot = await adapter.getCapabilities({ profile, connectionRevision: connection.connectionRevision });
    const requestWithGrant = request("modbus.write_single_register");
    const receipt = await adapter.execute({ profile,
      capability: snapshot.capabilities.find(cap => cap.id === requestWithGrant.capabilityId)!,
      request: { ...requestWithGrant, approvalId: "a1", approval: { approvalId: "a1", taskId: requestWithGrant.taskId,
        actionId: requestWithGrant.actionId, targetDeviceId: requestWithGrant.targetDeviceId, capabilitySnapshotId: requestWithGrant.capabilitySnapshotId,
        connectionRevision: connection.connectionRevision, policyRevision: "device-policy-v1", normalizedInputDigest: digestRequest(requestWithGrant), expiresAt: later } },
    });
    assert.equal(receipt.status, "rejected");
    assert.equal(receipt.errorCode, change === "connection" ? "target_changed" : "permission_denied");
    assert.deepEqual(fake.requests, []);
  }
});
