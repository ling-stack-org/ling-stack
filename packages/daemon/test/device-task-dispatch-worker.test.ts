import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";

import type {
  AdapterManifestV1,
  DeviceActionRequestV1,
  DeviceCapabilitySnapshotV1,
  DeviceProfileV1,
  DeviceTaskAttemptV1,
  DeviceTaskV1,
} from "@ling-stack/contracts";
import {
  DeviceCapabilityBroker,
  SqliteDeviceEventStore,
  SqliteDeviceSupportStore,
  digestRequest,
  type DeviceAdapter,
} from "@ling-stack/core";
import { createDaemonServer } from "../dist/index.js";
import { DeviceTaskDispatchWorker } from "../dist/features/device-support/device-task-dispatch-worker.js";

const now = "2026-11-29T12:00:00.000Z";
const manifest: AdapterManifestV1 = {
  adapterId: "test-device-adapter",
  adapterVersion: "1.0.0",
  contractMajor: 1,
  supportedDeviceKinds: ["linux"],
  supportedTransports: ["ssh"],
  transportDeployments: [{ transport: "ssh", mode: "none", pairing: "credential_reference", removal: "revoke_credentials" }],
  requiredRuntime: "pc",
  authenticationMethods: ["ssh_key"],
  capabilities: [{
    id: "linux.read",
    schemaVersion: "1.0",
    semanticVerb: "inspect.network",
    inputSchema: { type: "object" },
    outputSchema: { type: "object" },
    sideEffect: "read_only",
    approvalClass: "allow",
    requiredPermissions: [],
    prerequisites: [],
    timeoutMs: 1_000,
    responseBytesLimit: 1_024,
    idempotency: "request",
    supportedDeviceKinds: ["linux"],
    supportedTransports: ["ssh"],
  }],
  removalBehavior: "revoke_and_disconnect",
};
const profile: DeviceProfileV1 = {
  device: { id: "device-worker-1", ownerScope: "workspace-1", displayName: "Worker device", kind: "linux", lifecycleStatus: "healthy", profileRevision: "profile-1", runtimeOwnerId: "daemon-1" },
  adapterId: manifest.adapterId,
  adapterVersion: manifest.adapterVersion,
  transports: ["ssh"],
  connectionRefs: ["ssh://device-worker"],
  transportDeployments: manifest.transportDeployments,
  profileRevision: "profile-1",
  source: "adapter",
};
const capability = manifest.capabilities[0]!;

function fixture(withAdapter: boolean, approved = true): { readonly store: SqliteDeviceSupportStore; readonly broker: DeviceCapabilityBroker; readonly request: DeviceActionRequestV1 } {
  const store = new SqliteDeviceSupportStore();
  const broker = new DeviceCapabilityBroker({ store, now: () => now });
  if (withAdapter) {
    const adapter: DeviceAdapter = {
      manifest,
      async discover() { return profile; },
      async getCapabilities() { return { snapshotId: "snapshot-1", deviceId: profile.device.id, adapterId: manifest.adapterId, adapterVersion: manifest.adapterVersion, contractMajor: 1, connectionRevision: "connection-1", capabilities: [capability], observedAt: now, freshnessUntil: "2026-11-29T12:05:00.000Z" }; },
      async execute({ request }) { return { actionId: request.actionId, status: "completed", startedAt: now, finishedAt: now, observationIds: [] }; },
    };
    broker.registerAdapter(adapter);
  }
  store.registerDevice(profile, now);
  const snapshot: DeviceCapabilitySnapshotV1 = { snapshotId: "snapshot-1", deviceId: profile.device.id, adapterId: manifest.adapterId, adapterVersion: manifest.adapterVersion, contractMajor: 1, connectionRevision: "connection-1", capabilities: [capability], observedAt: now, freshnessUntil: "2026-11-29T12:05:00.000Z" };
  store.saveCapabilitySnapshot(snapshot, now);
  const task: DeviceTaskV1 = { id: "task-worker-1", ownerKind: "daemon", ownerId: "daemon-1", targetDeviceIds: [profile.device.id], status: "awaiting_approval", capabilitySnapshotIds: [snapshot.snapshotId], createdAt: now, updatedAt: now };
  store.createTask(task, now);
  const request: DeviceActionRequestV1 = {
    actionId: "action-worker-1", taskId: task.id, targetDeviceId: profile.device.id, capabilityId: capability.id,
    capabilitySchemaVersion: capability.schemaVersion, capabilitySnapshotId: snapshot.snapshotId, normalizedInput: {}, idempotencyKey: "task-worker-1:action-worker-1",
    approvalId: "approval-worker-1", approval: {
      approvalId: "approval-worker-1", taskId: task.id, actionId: "action-worker-1", targetDeviceId: profile.device.id,
      capabilitySnapshotId: snapshot.snapshotId, connectionRevision: "connection-1", policyRevision: "device-policy-v1", normalizedInputDigest: digestRequest({
        actionId: "action-worker-1", taskId: task.id, targetDeviceId: profile.device.id, capabilityId: capability.id,
        capabilitySchemaVersion: capability.schemaVersion, capabilitySnapshotId: snapshot.snapshotId, normalizedInput: {}, idempotencyKey: "task-worker-1:action-worker-1",
      }), expiresAt: "2026-11-29T12:05:00.000Z",
    },
  };
  const attempt: DeviceTaskAttemptV1 = { attemptId: "task-worker-1:action-worker-1", taskId: task.id, actionId: request.actionId, ownerKind: "daemon", ownerId: "daemon-1", targetDeviceId: profile.device.id, dispatchIntentAt: now, status: "prepared" };
  const prepared = approved ? request : { ...request, approvalId: undefined, approval: undefined };
  store.createAttempt({ attempt, request: prepared, requestDigest: digestRequest(prepared) }, now);
  return { store, broker, request };
}

test("dispatch worker resumes an approved prepared attempt once", async () => {
  const { store, broker } = fixture(true);
  try {
    const worker = new DeviceTaskDispatchWorker({ store, broker, now: () => now });
    assert.deepEqual(await worker.drainOnce(), { dispatched: 1, failed: 0, skipped: 0 });
    assert.equal(store.getTask("task-worker-1")?.status, "succeeded");
    assert.deepEqual(await worker.drainOnce(), { dispatched: 0, failed: 0, skipped: 1 });
  } finally {
    store.close();
  }
});

test("dispatch worker rejects an unregistered adapter before claiming dispatch", async t => {
  const { store, broker, request } = fixture(false);
  t.after(() => store.close());
  const worker = new DeviceTaskDispatchWorker({ store, broker, now: () => now });
  assert.deepEqual(await worker.drainOnce(), { dispatched: 0, failed: 1, skipped: 0 });
  const { attempt } = store.getAttemptByIdempotency(request.taskId, request.idempotencyKey)!;
  assert.equal(store.getDispatchClaimedAt(attempt), undefined);
  assert.equal(store.getTask(request.taskId)?.status, "failed");
  assert.equal(attempt.status, "failed");
  assert.equal(attempt.receipt?.status, "rejected");
  assert.equal(attempt.receipt?.errorCode, "unsupported_capability");
  assert.deepEqual(await worker.drainOnce(), { dispatched: 0, failed: 0, skipped: 1 });
});

test("dispatch worker preserves an adapter disconnect after dispatch as unknown without replay", async t => {
  const { store, broker, request } = fixture(true);
  t.after(() => store.close());
  let executions = 0;
  broker.registerAdapter({
    ...broker.adapters.get(manifest.adapterId)!,
    async execute() {
      executions += 1;
      throw new Error("adapter disconnected before acknowledgement");
    },
  });
  const worker = new DeviceTaskDispatchWorker({ store, broker, now: () => now });
  assert.deepEqual(await worker.drainOnce(), { dispatched: 1, failed: 0, skipped: 0 });
  const { attempt } = store.getAttemptByIdempotency(request.taskId, request.idempotencyKey)!;
  assert.equal(store.getDispatchClaimedAt(attempt), now);
  assert.equal(store.getTask(request.taskId)?.status, "unknown");
  assert.equal(attempt.status, "unknown");
  assert.equal(attempt.receipt?.status, "uncertain");
  assert.equal(attempt.receipt?.errorCode, "unknown_outcome");
  assert.deepEqual(await worker.drainOnce(), { dispatched: 0, failed: 0, skipped: 1 });
  assert.equal(executions, 1);
});

test("registered worker reaches an approved task behind unavailable and superseded attempts", async t => {
  const { store, broker, request } = fixture(true);
  t.after(() => store.close());
  const original = store.getActiveAttempt(request.taskId)!;
  const earlier = "2026-11-29T11:00:00.000Z";
  const missingDevice = { ...profile.device, id: "unavailable-device" };
  store.registerDevice({ ...profile, device: missingDevice, adapterId: "unavailable-adapter" }, earlier);
  for (const [id, targetDeviceId] of [["missing", missingDevice.id], ["superseded", profile.device.id]] as const) {
    store.createTask({ ...store.getTask(request.taskId)!, id, targetDeviceIds: [targetDeviceId], createdAt: earlier, updatedAt: earlier }, earlier);
    const action = { ...request, taskId: id, targetDeviceId, approval: { ...request.approval!, taskId: id, targetDeviceId } };
    const attempt = { ...original.attempt, attemptId: id, taskId: id, targetDeviceId };
    store.createAttempt({ attempt, request: action, requestDigest: digestRequest(action) }, earlier);
    if (id === "superseded") {
      const active = { ...action, actionId: "reconcile", idempotencyKey: "reconcile", approvalId: undefined, approval: undefined };
      store.createAttempt({ attempt: { ...attempt, attemptId: "reconcile", actionId: active.actionId, status: "unknown" },
        request: active, requestDigest: digestRequest(active) }, now);
    }
  }
  const worker = new DeviceTaskDispatchWorker({ store, broker, now: () => now });
  assert.deepEqual(await worker.drainOnce(1, true, true), { dispatched: 1, failed: 0, skipped: 0 });
  assert.equal(store.getTask(request.taskId)?.status, "succeeded");
  assert.equal(store.getActiveAttempt("missing")?.attempt.status, "prepared");
  assert.equal(store.getActiveAttempt("superseded")?.attempt.status, "unknown");
});

test("default daemon publishes committed receipts on startup with no device adapters", async () => {
  const root = await mkdtemp(join(tmpdir(), "ling-daemon-command-events-"));
  const previousRoot = process.env.LING_STACK_HOME;
  process.env.LING_STACK_HOME = join(root, "user");
  const path = join(root, "user", "state", "device-support", "device-support.sqlite");
  const { store: source, broker, request } = fixture(true);
  let daemon: ReturnType<typeof createDaemonServer> | undefined;
  let events: SqliteDeviceEventStore | undefined;
  try {
    const receipt = await broker.execute(request);
    const seed = new SqliteDeviceSupportStore({ databasePath: path });
    try {
      seed.createTask(source.getTask(request.taskId)!, now);
      seed.createAttempt(receipt, now);
      for (const approved of [false, true]) {
        const taskId = approved ? "resume-after-approval" : "wait-for-approval";
        const actionId = `${taskId}:action`;
        const unsigned = { ...request, taskId, actionId, idempotencyKey: actionId, approvalId: undefined, approval: undefined };
        const pending = approved ? {
          ...unsigned, approvalId: "approval", approval: {
            ...request.approval!, approvalId: "approval", taskId, actionId, normalizedInputDigest: digestRequest(unsigned),
          },
        } : unsigned;
        seed.createTask({ ...source.getTask(request.taskId)!, id: taskId, status: "awaiting_approval", currentActionId: undefined }, now);
        seed.createAttempt({ attempt: {
          attemptId: actionId, actionId, taskId, targetDeviceId: request.targetDeviceId,
          ownerKind: "daemon", ownerId: "daemon-1", status: "prepared", dispatchIntentAt: now,
        }, request: pending, requestDigest: digestRequest(pending) }, now);
      }
    } finally {
      seed.close();
    }
    daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root });
    await daemon.start();
    events = new SqliteDeviceEventStore({ databasePath: path });
    const deadline = Date.now() + 5_000;
    while (!events.getHead("daemon:daemon-1") && Date.now() < deadline) await delay(40);
    const page = events.read("daemon:daemon-1", 0, 10);
    assert.deepEqual(page.events.map(event => [event.kind, event.subjectId]), [["action_receipt", receipt.attempt.attemptId]]);
    const recovered = new SqliteDeviceSupportStore({ databasePath: path });
    try {
      for (const id of ["resume-after-approval", "wait-for-approval"]) {
        assert.equal(recovered.getTask(id)?.status, "awaiting_approval");
        assert.equal(recovered.getActiveAttempt(id)?.attempt.status, "prepared");
      }
    } finally {
      recovered.close();
    }
  } finally {
    if (daemon) await daemon.stop();
    events?.close();
    source.close();
    if (previousRoot === undefined) delete process.env.LING_STACK_HOME;
    else process.env.LING_STACK_HOME = previousRoot;
    await rm(root, { recursive: true, force: true });
  }
});

test("startup preserves pending approval and resumes an approved attempt only after the owner claims it", async () => {
  for (const approved of [false, true]) {
    const { store, broker } = fixture(true, approved);
    try {
      const worker = new DeviceTaskDispatchWorker({ store, broker, now: () => now });
      assert.deepEqual(store.recoverAfterRestart(now), []);
      assert.equal(store.getTask("task-worker-1")?.status, "awaiting_approval");
      assert.equal(store.getActiveAttempt("task-worker-1")?.attempt.status, "prepared");
      const result = await worker.drainOnce();
      assert.equal(result.dispatched, approved ? 1 : 0);
      assert.equal(store.getTask("task-worker-1")?.status, approved ? "succeeded" : "awaiting_approval");
      assert.equal((await worker.drainOnce()).dispatched, 0);
    } finally {
      store.close();
    }
  }
});

test("a historical dispatch record fences a conflicting prepared attempt from replay", async () => {
  const { store, broker } = fixture(true);
  try {
    const record = store.getActiveAttempt("task-worker-1")!;
    store.updateAttempt(record.attempt.attemptId, { status: "dispatched" }, now);
    store.updateAttempt(record.attempt.attemptId, { status: "prepared" }, now);
    assert.deepEqual(store.recoverAfterRestart(now), [record.attempt.attemptId]);
    assert.equal(store.getTask("task-worker-1")?.status, "unknown");
    assert.equal(store.getAttempt(record.attempt.attemptId)?.attempt.status, "unknown");
    assert.equal((await new DeviceTaskDispatchWorker({ store, broker }).drainOnce()).dispatched, 0);
    assert.deepEqual(store.recoverAfterRestart(now), []);
  } finally {
    store.close();
  }
});
