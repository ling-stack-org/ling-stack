import assert from "node:assert/strict";
import { createServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type {
  DeviceActionRequestV1,
  DeviceCapabilitySnapshotV1,
  DeviceObservationV1,
  DeviceProfileV1,
  DeviceTaskV1,
  ModbusTcpConnectionProfileV1,
} from "@ling-stack/contracts";
import {
  DeviceCapabilityBroker,
  ModbusTcpDeviceAdapter,
  ModbusTcpSocketTransport,
  SqliteDeviceRecoveryStore,
  SqliteDeviceSupportStore,
  digestRequest,
  type DeviceRecoveryRecordV1,
} from "@ling-stack/core";
import { createDaemonServer } from "../dist/index.js";

async function startModbusSimulator() {
  const functionCodes: number[] = [];
  let droppedWrite = false;
  const server = createServer(socket => {
    let buffer = Buffer.alloc(0);
    socket.on("error", () => undefined);
    socket.on("data", chunk => {
      buffer = Buffer.concat([buffer, typeof chunk === "string" ? Buffer.from(chunk) : chunk]);
      while (buffer.length >= 8) {
        const frameLength = 6 + buffer.readUInt16BE(4);
        if (buffer.length < frameLength) return;
        const frame = buffer.subarray(0, frameLength);
        buffer = buffer.subarray(frameLength);
        const functionCode = frame[7]!;
        functionCodes.push(functionCode);
        if (functionCode === 6 && !droppedWrite) {
          droppedWrite = true;
          socket.destroy();
          return;
        }
        if (functionCode === 3) {
          const transactionId = frame.readUInt16BE(0);
          const unitId = frame[6]!;
          const response = Buffer.from([
            transactionId >> 8, transactionId & 0xff,
            0, 0,
            0, 5,
            unitId,
            3,
            2,
            0,
            42,
          ]);
          socket.end(response);
          return;
        }
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return {
    port: address.port,
    functionCodes,
    close: async () => await new Promise<void>(resolve => server.close(() => resolve())),
  };
}

test("Modbus writeback recovery reads once after an unknown FC06 dispatch", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-modbus-readback-recovery-"));
  const previousHome = process.env.LING_STACK_HOME;
  process.env.LING_STACK_HOME = join(root, "home");
  const simulator = await startModbusSimulator();
  const store = new SqliteDeviceSupportStore({ databasePath: join(root, "device-support.sqlite") });
  const recoveryStore = new SqliteDeviceRecoveryStore({ databasePath: join(root, "device-recovery.sqlite") });
  let daemon: ReturnType<typeof createDaemonServer> | undefined;
  let started = false;
  t.after(async () => {
    if (daemon && started) await daemon.stop();
    recoveryStore.close();
    store.close();
    await simulator.close();
    if (previousHome === undefined) delete process.env.LING_STACK_HOME;
    else process.env.LING_STACK_HOME = previousHome;
    await rm(root, { recursive: true, force: true });
  });

  const observedAt = new Date().toISOString();
  const deadlineAt = new Date(Date.parse(observedAt) + 60_000).toISOString();
  const connection: ModbusTcpConnectionProfileV1 = {
    schemaVersion: "1.0",
    host: "127.0.0.1",
    port: simulator.port,
    unitId: 1,
    profileRevision: "profile-1",
    connectionRevision: "connection-1",
  };
  const profile: DeviceProfileV1 = {
    device: {
      id: "modbus-recovery-device",
      ownerScope: "workspace_default",
      displayName: "Loopback Modbus controller",
      kind: "hardware",
      lifecycleStatus: "healthy",
      profileRevision: connection.profileRevision,
      runtimeOwnerId: "daemon-1",
    },
    adapterId: "modbus-tcp-device",
    adapterVersion: "1.0.0",
    transports: ["tcp"],
    connectionRefs: [`modbus-tcp://127.0.0.1:${simulator.port}?unitId=1`],
    transportDeployments: [{ transport: "tcp", mode: "none", pairing: "user_confirmation", removal: "disconnect_only" }],
    profileRevision: connection.profileRevision,
    source: "adapter",
  };
  const adapter = new ModbusTcpDeviceAdapter({
    resolveConnection: () => connection,
    transportFactory: current => new ModbusTcpSocketTransport({ profile: current, requestTimeoutMs: 1_000 }),
    recordObservation: (taskId, observation) => store.appendObservation(taskId, observation, observation.observedAt),
    now: () => new Date().toISOString(),
  });
  const broker = new DeviceCapabilityBroker({ store, now: () => new Date().toISOString() });
  broker.registerAdapter(adapter);
  broker.registerDevice(adapter.manifest.adapterId, profile);
  const snapshot = await adapter.getCapabilities({ profile, connectionRevision: connection.connectionRevision });
  const capabilitySnapshot: DeviceCapabilitySnapshotV1 = { ...snapshot, snapshotId: "modbus-recovery-snapshot" };
  store.saveCapabilitySnapshot(capabilitySnapshot, observedAt);
  const task: DeviceTaskV1 = {
    id: "modbus-recovery-task",
    ownerKind: "daemon",
    ownerId: "daemon-1",
    targetDeviceIds: [profile.device.id],
    status: "planning",
    capabilitySnapshotIds: [capabilitySnapshot.snapshotId],
    createdAt: observedAt,
    updatedAt: observedAt,
  };
  store.createTask(task, observedAt);
  const baseline: DeviceObservationV1 = {
    id: "before",
    subjectId: profile.device.id,
    source: "modbus.read_holding_registers",
    value: { functionCode: 3, unitId: 1, address: 4, values: [0] },
    observedAt,
    receivedAt: observedAt,
    freshnessUntil: deadlineAt,
    quality: "good",
    provenance: [adapter.manifest.adapterId, connection.connectionRevision],
    redactionClass: "sensitive",
  };
  store.appendObservation(task.id, baseline, observedAt);

  const action: Omit<DeviceActionRequestV1, "approvalId" | "approval"> = {
    actionId: "modbus-recovery-action",
    taskId: task.id,
    targetDeviceId: profile.device.id,
    capabilityId: "modbus.write_single_register",
    capabilitySchemaVersion: "1.0",
    capabilitySnapshotId: capabilitySnapshot.snapshotId,
    normalizedInput: { transactionId: 1, address: 4, value: 42 },
    idempotencyKey: "modbus-recovery-action",
    recoveryPlan: {
      schemaVersion: "1.0",
      strategy: "reconnect_and_verify",
      verificationCapabilityId: "modbus.read_holding_registers",
      baselineObservationIds: [baseline.id],
      deadlineAt,
      maxAttempts: 2,
    },
  };
  const request: DeviceActionRequestV1 = {
    ...action,
    approvalId: "modbus-recovery-approval",
    approval: {
      approvalId: "modbus-recovery-approval",
      taskId: task.id,
      actionId: action.actionId,
      targetDeviceId: profile.device.id,
      capabilitySnapshotId: capabilitySnapshot.snapshotId,
      connectionRevision: connection.connectionRevision,
      policyRevision: "device-policy-v1",
      normalizedInputDigest: digestRequest(action),
      expiresAt: deadlineAt,
      recoveryScope: { baselineObservationId: baseline.id },
    },
  };
  const dispatched = await broker.execute(request);
  assert.equal(dispatched.attempt.status, "unknown");
  assert.equal(store.getTask(task.id)?.status, "unknown");
  assert.equal(store.getActiveAttempt(task.id)?.attempt.status, "unknown");
  assert.deepEqual(store.getActiveAttempt(task.id)?.request.recoveryPlan, action.recoveryPlan);
  assert.equal(store.getActiveAttempt(task.id)?.request.approval?.normalizedInputDigest, digestRequest(action));
  assert.deepEqual(simulator.functionCodes, [6]);

  daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }, {
    deviceSupportStore: store,
    deviceCapabilityBroker: broker,
    deviceRecoveryStore: recoveryStore,
  });
  await daemon.start();
  started = true;
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}/device-support/recovery`;
  const create = await fetch(base, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ originalAttemptId: dispatched.attempt.attemptId }),
  });
  assert.equal(create.status, 201);
  const created = await create.json() as { readonly recovery: DeviceRecoveryRecordV1 };
  assert.equal(created.recovery.request.originalAttemptId, dispatched.attempt.attemptId);
  assert.ok(created.recovery.request.recoveryId);
  const recoveryId = created.recovery.request.recoveryId;

  const execute = await fetch(`${base}/${encodeURIComponent(recoveryId)}/execute`, { method: "POST" });
  assert.equal(execute.status, 200);
  const executed = await execute.json() as { readonly recovery: DeviceRecoveryRecordV1 };
  assert.equal(executed.recovery.status, "verified");
  const readback = store.listObservations(task.id).find(observation => observation.id === executed.recovery.lastReceipt?.evidenceRefs[0]);
  assert.ok(readback);
  assert.equal(readback.redactionClass, "sensitive");
  assert.deepEqual(readback.value, { functionCode: 3, unitId: 1, address: 4, values: [42] });
  assert.deepEqual(executed.recovery.lastReceipt?.evidenceRefs, [readback.id]);
  assert.deepEqual(simulator.functionCodes, [6, 3]);
  assert.equal(store.getTask(task.id)?.status, "unknown");
  assert.equal(store.getActiveAttempt(task.id)?.attempt.status, "unknown");

  const duplicate = await fetch(`${base}/${encodeURIComponent(recoveryId)}/execute`, { method: "POST" });
  assert.equal(duplicate.status, 200);
  const duplicateBody = await duplicate.json() as { readonly recovery: DeviceRecoveryRecordV1 };
  assert.deepEqual(duplicateBody.recovery, executed.recovery);
  assert.deepEqual(simulator.functionCodes, [6, 3]);
});
