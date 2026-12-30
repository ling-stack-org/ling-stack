import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { DeviceRecoveryRuntime, SqliteDeviceRecoveryStore } from "@ling-stack/core";
import { createDaemonServer, type DeviceRecoveryExecutorRegistryV1 } from "../dist/index.js";

const request = {
  schemaVersion: "1.0" as const,
  recoveryId: "recovery-route-1",
  taskId: "task-route-1",
  originalAttemptId: "attempt-route-1",
  originalActionId: "action-route-1",
  targetDeviceId: "device-route-1",
  capabilitySnapshotId: "snapshot-route-1",
  connectionRevision: "connection-route-1",
  ownerKind: "daemon" as const,
  ownerId: "daemon-route-1",
  routeRevision: "route-1",
  plan: {
    schemaVersion: "1.0" as const,
    strategy: "rollback_and_verify" as const,
    verificationCapabilityId: "device.verify",
    baselineObservationIds: ["observation:before"],
    maxAttempts: 2,
    deadlineAt: "2099-11-30T13:00:00.000Z",
    recoveryCapabilityId: "device.rollback",
  },
  requestedAt: "2026-11-30T12:00:00.000Z",
};

test("daemon recovery routes persist, execute through an injected executor, and allow explicit retry", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-recovery-route-"));
  const store = new SqliteDeviceRecoveryStore({ databasePath: join(root, "recovery.sqlite") });
  const runtime = new DeviceRecoveryRuntime({ store, now: () => "2026-11-30T12:00:01.000Z" });
  let calls = 0;
  const executors: DeviceRecoveryExecutorRegistryV1 = {
    get(recoveryId, binding) {
      if (recoveryId !== request.recoveryId) return undefined;
      assert.deepEqual(binding, {
        targetDeviceId: request.targetDeviceId,
        ownerKind: request.ownerKind,
        ownerId: request.ownerId,
        routeRevision: request.routeRevision,
        connectionRevision: request.connectionRevision,
      });
      return {
        binding,
        async execute(input) {
          calls += 1;
          assert.equal(input.attemptNumber, calls);
          return calls === 1
            ? { status: "unknown" as const, errorCode: "link_lost" }
            : { status: "verified" as const, evidenceRefs: ["evidence:recovered"] };
        },
      };
    },
  };
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }, {
    deviceRecoveryRuntime: runtime,
    deviceRecoveryExecutors: executors,
  });
  t.after(async () => {
    await daemon.stop();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;

  const created = await fetch(`${base}/device-support/recovery`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request),
  });
  assert.equal(created.status, 201);
  assert.equal((await created.json() as { recovery: { status: string } }).recovery.status, "planned");

  const first = await fetch(`${base}/device-support/recovery/${request.recoveryId}/execute`, { method: "POST" });
  assert.equal(first.status, 200);
  assert.equal((await first.json() as { recovery: { status: string } }).recovery.status, "unknown");

  const duplicate = await fetch(`${base}/device-support/recovery/${request.recoveryId}/execute`, { method: "POST" });
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json() as { error: string }).error, "conflict");
  assert.equal(calls, 1);

  const retry = await fetch(`${base}/device-support/recovery/${request.recoveryId}/retry`, { method: "POST" });
  assert.equal(retry.status, 200);
  assert.equal((await retry.json() as { recovery: { status: string } }).recovery.status, "planned");

  const second = await fetch(`${base}/device-support/recovery/${request.recoveryId}/execute`, { method: "POST" });
  assert.equal(second.status, 200);
  const recovered = await second.json() as { recovery: { status: string; lastReceipt?: { evidenceRefs: string[] } } };
  assert.equal(recovered.recovery.status, "verified");
  assert.deepEqual(recovered.recovery.lastReceipt?.evidenceRefs, ["evidence:recovered"]);
  assert.equal(calls, 2);
});

test("daemon recovery execution rejects an executor bound to another target", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-recovery-route-mismatch-"));
  const store = new SqliteDeviceRecoveryStore({ databasePath: join(root, "recovery.sqlite") });
  const runtime = new DeviceRecoveryRuntime({ store, now: () => "2026-11-30T12:00:01.000Z" });
  const executors: DeviceRecoveryExecutorRegistryV1 = {
    get() {
      return {
        binding: {
          targetDeviceId: "other-device",
          ownerKind: "daemon",
          ownerId: request.ownerId,
          routeRevision: request.routeRevision,
          connectionRevision: request.connectionRevision,
        },
        async execute() {
          throw new Error("must not run");
        },
      };
    },
  };
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }, {
    deviceRecoveryRuntime: runtime,
    deviceRecoveryExecutors: executors,
  });
  t.after(async () => {
    await daemon.stop();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const created = await fetch(`${base}/device-support/recovery`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...request, recoveryId: "recovery-route-mismatch" }),
  });
  assert.equal(created.status, 201);
  const execute = await fetch(`${base}/device-support/recovery/recovery-route-mismatch/execute`, { method: "POST" });
  assert.equal(execute.status, 409);
  assert.equal((await execute.json() as { error: string }).error, "executor_binding_mismatch");
});

test("daemon recovery execution fails closed without an executor registry", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-recovery-route-closed-"));
  const store = new SqliteDeviceRecoveryStore({ databasePath: join(root, "recovery.sqlite") });
  const runtime = new DeviceRecoveryRuntime({ store, now: () => "2026-11-30T12:00:01.000Z" });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }, { deviceRecoveryRuntime: runtime });
  t.after(async () => {
    await daemon.stop();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const created = await fetch(`${base}/device-support/recovery`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...request, recoveryId: "recovery-route-closed" }),
  });
  assert.equal(created.status, 201);
  const execute = await fetch(`${base}/device-support/recovery/recovery-route-closed/execute`, { method: "POST" });
  assert.equal(execute.status, 503);
});
