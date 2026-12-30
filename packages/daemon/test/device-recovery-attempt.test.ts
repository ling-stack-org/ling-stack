import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";

import type {
  AdapterManifestV1,
  DeviceActionRequestV1,
  DeviceCapabilitySnapshotV1,
  DeviceProfileV1,
  DeviceTaskV1,
} from "@ling-stack/contracts";
import {
  DeviceCapabilityBroker,
  type DeviceRecoveryRecordV1,
  SqliteDeviceRecoveryStore,
  SqliteDeviceSupportStore,
  digestRequest,
} from "@ling-stack/core";
import { createDaemonServer, type DeviceRecoveryExecutorRegistryV1 } from "../dist/index.js";

const now = "2026-12-26T12:00:00.000Z";
const later = "2026-12-26T12:00:30.000Z";
const deadline = "2099-12-26T12:00:00.000Z";
const transportDeployment = {
  transport: "ssh",
  mode: "none",
  pairing: "credential_reference",
  removal: "revoke_credentials",
} as const;

const capability = {
  id: "fixture.repair.network",
  schemaVersion: "1.0",
  semanticVerb: "repair.network",
  inputSchema: { type: "object" },
  outputSchema: { type: "object" },
  sideEffect: "critical",
  approvalClass: "ask",
  requiredPermissions: ["fixture.write"],
  prerequisites: [],
  timeoutMs: 5_000,
  responseBytesLimit: 64 * 1024,
  idempotency: "target_revision",
  verificationCapabilityId: "fixture.verify.network",
  rollbackCapabilityId: "fixture.rollback.network",
  supportedDeviceKinds: ["linux"],
  supportedTransports: ["ssh"],
} as const;

const manifest: AdapterManifestV1 = {
  adapterId: "fixture-recovery-adapter",
  adapterVersion: "1.0.0",
  contractMajor: 1,
  supportedDeviceKinds: ["linux"],
  supportedTransports: ["ssh"],
  transportDeployments: [transportDeployment],
  requiredRuntime: "pc",
  authenticationMethods: ["ssh_key"],
  capabilities: [capability],
  removalBehavior: "revoke_and_disconnect",
};

const profile: DeviceProfileV1 = {
  device: {
    id: "fixture-device-1",
    ownerScope: "workspace-recovery-fixture",
    runtimeOwnerId: "daemon-recovery-fixture",
    displayName: "Recovery fixture",
    kind: "linux",
    lifecycleStatus: "healthy",
    profileRevision: "profile-1",
  },
  adapterId: manifest.adapterId,
  adapterVersion: manifest.adapterVersion,
  transports: ["ssh"],
  connectionRefs: ["fixture://connection-1"],
  transportDeployments: [transportDeployment],
  profileRevision: "profile-1",
  source: "adapter",
};

const snapshot: DeviceCapabilitySnapshotV1 = {
  snapshotId: "fixture-snapshot-1",
  deviceId: profile.device.id,
  adapterId: manifest.adapterId,
  adapterVersion: manifest.adapterVersion,
  contractMajor: 1,
  connectionRevision: "connection-1",
  capabilities: [capability],
  observedAt: now,
  freshnessUntil: deadline,
};

const task: DeviceTaskV1 = {
  id: "fixture-task-1",
  ownerKind: "daemon",
  ownerId: profile.device.runtimeOwnerId!,
  targetDeviceIds: [profile.device.id],
  status: "planning",
  capabilitySnapshotIds: [snapshot.snapshotId],
  createdAt: now,
  updatedAt: now,
};

function recoveryPlan() {
  return {
    schemaVersion: "1.0" as const,
    strategy: "rollback_and_verify" as const,
    verificationCapabilityId: capability.verificationCapabilityId,
    baselineObservationIds: ["fixture-observation-before"],
    maxAttempts: 2,
    deadlineAt: deadline,
    recoveryCapabilityId: capability.rollbackCapabilityId,
  };
}

function actionRequest(): DeviceActionRequestV1 {
  const base = {
    actionId: "fixture-task-1-action-1",
    taskId: task.id,
    targetDeviceId: profile.device.id,
    capabilityId: capability.id,
    capabilitySchemaVersion: capability.schemaVersion,
    capabilitySnapshotId: snapshot.snapshotId,
    normalizedInput: { route: "fixture" },
    idempotencyKey: "fixture-task-1-action-1",
    expectedVerification: { connected: true },
    recoveryPlan: recoveryPlan(),
  } satisfies DeviceActionRequestV1;
  return {
    ...base,
    approvalId: "fixture-approval-1",
    approval: {
      approvalId: "fixture-approval-1",
      taskId: base.taskId,
      actionId: base.actionId,
      targetDeviceId: base.targetDeviceId,
      capabilitySnapshotId: base.capabilitySnapshotId,
      connectionRevision: snapshot.connectionRevision,
      policyRevision: "device-policy-v1",
      normalizedInputDigest: digestRequest(base),
      expiresAt: deadline,
      recoveryScope: { baselineObservationId: "fixture-observation-before" },
    },
  };
}

async function recoveryFixture(t: TestContext, onExecute?: (store: SqliteDeviceSupportStore) => void) {
  const root = await mkdtemp(join(tmpdir(), "ling-device-recovery-attempt-"));
  const previousHome = process.env.LING_STACK_HOME;
  process.env.LING_STACK_HOME = join(root, "user");
  const supportStore = new SqliteDeviceSupportStore({ databasePath: join(root, "device-support.sqlite") });
  const recoveryStore = new SqliteDeviceRecoveryStore({ databasePath: join(root, "device-recovery.sqlite") });
  let executorCalls = 0;
  let daemon: ReturnType<typeof createDaemonServer> | undefined;
  let started = false;
  t.after(async () => {
    if (daemon && started) await daemon.stop();
    recoveryStore.close();
    supportStore.close();
    if (previousHome === undefined) delete process.env.LING_STACK_HOME;
    else process.env.LING_STACK_HOME = previousHome;
    await rm(root, { recursive: true, force: true });
  });

  const broker = new DeviceCapabilityBroker({ store: supportStore, now: () => now });
  broker.registerAdapter({
    manifest,
    async discover() { return profile; },
    async getCapabilities() { return snapshot; },
    async execute({ request }) {
      return {
        actionId: request.actionId,
        status: "uncertain" as const,
        errorCode: "connection_failed" as const,
        redactedDetails: "fixture transport ended after dispatch",
        startedAt: now,
        finishedAt: later,
        observationIds: [],
      };
    },
  });
  broker.registerDevice(manifest.adapterId, profile);
  supportStore.saveCapabilitySnapshot(snapshot, now);
  supportStore.createTask(task, now);
  supportStore.appendObservation(task.id, {
    id: "fixture-observation-before",
    subjectId: profile.device.id,
    source: "fixture.observe.network",
    value: { connected: true },
    observedAt: now,
    receivedAt: now,
    freshnessUntil: deadline,
    quality: "good",
    provenance: [snapshot.snapshotId],
    redactionClass: "sensitive",
  }, now);
  const dispatched = await broker.execute(actionRequest());
  assert.equal(dispatched.attempt.status, "unknown");
  assert.equal(supportStore.getTask(task.id)?.status, "unknown");
  assert.equal(supportStore.getActiveAttempt(task.id)?.attempt.status, "unknown");

  const executors: DeviceRecoveryExecutorRegistryV1 = {
    get(_recoveryId, binding) {
      return {
        binding,
        async execute() {
          executorCalls += 1;
          onExecute?.(supportStore);
          return { status: "verified" as const, evidenceRefs: ["fixture:evidence:rollback"] };
        },
      };
    },
  };
  daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }, {
    deviceSupportStore: supportStore,
    deviceRecoveryStore: recoveryStore,
    deviceRecoveryExecutors: executors,
  });
  await daemon.start();
  started = true;
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}/device-support/recovery`;
  const post = (body: unknown) => fetch(base, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const source = { originalAttemptId: dispatched.attempt.attemptId };
  return { base, post, source, supportStore, recoveryStore, executorCalls: () => executorCalls };
}

test("daemon derives a recovery record from an uncertain approved attempt and fences revoked execution", async t => {
  const { base, post, source, supportStore, recoveryStore, executorCalls } = await recoveryFixture(t);
  const create = await post(source);
  assert.equal(create.status, 201);
  const { recovery } = await create.json() as { recovery: DeviceRecoveryRecordV1 };
  assert.equal(recovery.status, "planned");
  assert.equal(recovery.request.originalAttemptId, source.originalAttemptId);
  assert.deepEqual(recovery.request.plan, recoveryPlan());
  const duplicate = await post(source);
  assert.equal(duplicate.status, 201);
  assert.deepEqual(await duplicate.json(), { recovery });

  const { request } = recovery;
  assert.equal((await post({ ...source, plan: request.plan })).status, 400);
  assert.equal((await post({ originalAttemptId: "absent" })).status, 404);
  assert.equal((await post({ ...request, recoveryId: `${request.recoveryId}-tampered` })).status, 409);
  assert.equal((await post({ ...request, plan: { ...request.plan, maxAttempts: 1 } })).status, 409);
  assert.equal(recoveryStore.list().length, 1);
  supportStore.revokeDevice(profile.device.id, later);
  const execute = await fetch(`${base}/${encodeURIComponent(request.recoveryId)}/execute`, { method: "POST" });
  assert.equal(execute.status, 409);
  assert.equal((await execute.json() as { error: string }).error, "target_changed");
  assert.equal(executorCalls(), 0);
  assert.deepEqual(recoveryStore.get(request.recoveryId), recovery);
});

test("revocation during a rollback leaves the recovery unknown and prevents another dispatch", async t => {
  const { base, post, source, recoveryStore, executorCalls } = await recoveryFixture(t, store => {
    store.revokeDevice(profile.device.id, later);
  });
  const create = await post(source);
  assert.equal(create.status, 201);
  const { recovery } = await create.json() as { recovery: DeviceRecoveryRecordV1 };
  const { recoveryId } = recovery.request;
  const url = `${base}/${encodeURIComponent(recoveryId)}`;
  const execute = await fetch(`${url}/execute`, { method: "POST" });
  assert.equal(execute.status, 409);
  assert.equal((await execute.json() as { error: string }).error, "target_changed");
  const record = recoveryStore.get(recoveryId);
  assert.equal(record?.status, "unknown");
  assert.equal(record?.lastReceipt?.errorCode, "source_changed");
  assert.deepEqual(record?.lastReceipt?.evidenceRefs, ["fixture:evidence:rollback"]);
  const retry = await fetch(`${url}/retry`, { method: "POST" });
  assert.equal(retry.status, 409);
  assert.equal((await retry.json() as { error: string }).error, "target_changed");
  assert.equal(executorCalls(), 1);
  assert.deepEqual(recoveryStore.get(recoveryId), record);
});

test("a fired target timer performs an independent baseline readback and reconciles once", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-target-timer-recovery-"));
  const previousHome = process.env.LING_STACK_HOME;
  process.env.LING_STACK_HOME = join(root, "user");
  const supportStore = new SqliteDeviceSupportStore({ databasePath: join(root, "device-support.sqlite") });
  const recoveryStore = new SqliteDeviceRecoveryStore({ databasePath: join(root, "device-recovery.sqlite") });
  let daemon: ReturnType<typeof createDaemonServer> | undefined;
  let started = false;
  let clockNow = "2026-12-26T12:00:00.000Z";
  let timerReads = 0;
  let readbacks = 0;
  const timerDeadline = "2026-12-26T12:00:10.000Z";
  const planDeadline = "2099-12-26T12:00:00.000Z";
  const readCapability = {
    id: "fixture.verify.network",
    schemaVersion: "1.0",
    semanticVerb: "verify.network",
    inputSchema: { type: "object" }, outputSchema: { type: "object" }, sideEffect: "read_only" as const,
    approvalClass: "allow" as const, requiredPermissions: ["fixture.read"], prerequisites: [], timeoutMs: 5_000,
    responseBytesLimit: 64 * 1024, idempotency: "request" as const, supportedDeviceKinds: ["linux"] as const,
    supportedTransports: ["ssh"] as const,
  };
  const timerDescriptor = {
    schemaVersion: "1.0" as const, timerCapabilityId: "fixture.timer.arm",
    rollbackCapabilityId: capability.rollbackCapabilityId!, baselineObservationDigest: "0".repeat(64),
    deadlineAt: timerDeadline,
  };
  const baseline = {
    id: "timer-baseline", subjectId: profile.device.id, source: readCapability.id, value: { connected: true },
    observedAt: clockNow, receivedAt: clockNow, freshnessUntil: planDeadline, quality: "good" as const,
    provenance: [snapshot.snapshotId], redactionClass: "sensitive" as const,
  };
  const digestBaseline = (value: unknown): string => {
    const canonical = (input: unknown): string => {
      if (input === null || typeof input !== "object") return JSON.stringify(input);
      if (Array.isArray(input)) return `[${input.map(canonical).join(",")}]`;
      return `{${Object.entries(input as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
    };
    return createHash("sha256").update(canonical(value)).digest("hex");
  };
  const timer = { ...timerDescriptor, baselineObservationDigest: digestBaseline([baseline]) };
  const timerSnapshot: DeviceCapabilitySnapshotV1 = { ...snapshot, capabilities: [capability, readCapability] };
  const timerTask: DeviceTaskV1 = { ...task, id: "timer-recovery-task", capabilitySnapshotIds: [timerSnapshot.snapshotId] };
  const base: DeviceActionRequestV1 = {
    actionId: "timer-recovery-action", taskId: timerTask.id, targetDeviceId: profile.device.id,
    capabilityId: capability.id, capabilitySchemaVersion: capability.schemaVersion,
    capabilitySnapshotId: timerSnapshot.snapshotId, normalizedInput: { route: "timer" },
    idempotencyKey: "timer-recovery-action", recoveryPlan: {
      schemaVersion: "1.0", strategy: "rollback_and_verify", verificationCapabilityId: readCapability.id,
      baselineObservationIds: [baseline.id], maxAttempts: 2, deadlineAt: planDeadline,
      recoveryCapabilityId: capability.rollbackCapabilityId, targetTimer: timer,
    },
  };
  const action: DeviceActionRequestV1 = {
    ...base, approvalId: "timer-approval", approval: {
      approvalId: "timer-approval", taskId: base.taskId, actionId: base.actionId,
      targetDeviceId: base.targetDeviceId, capabilitySnapshotId: base.capabilitySnapshotId,
      connectionRevision: snapshot.connectionRevision, policyRevision: "device-policy-v1",
      normalizedInputDigest: digestRequest(base), expiresAt: planDeadline,
    },
  };
  const timerAdapter = {
    manifest,
    async discover() { return profile; },
    async getCapabilities() { return timerSnapshot; },
    async armTargetRecoveryTimer() {
      return {
        schemaVersion: "1.0" as const, timerId: "timer-recovery-1", targetDeviceId: profile.device.id,
        actionId: action.actionId, requestDigest: digestRequest(action), connectionRevision: snapshot.connectionRevision,
        timerCapabilityId: timer.timerCapabilityId, rollbackCapabilityId: timer.rollbackCapabilityId,
        deadlineAt: timerDeadline, baselineObservationDigest: timer.baselineObservationDigest,
        armedAt: clockNow, status: "armed" as const, evidenceRefs: ["timer:armed"],
      };
    },
    async execute() {
      return { actionId: action.actionId, status: "uncertain" as const, errorCode: "connection_failed" as const,
        redactedDetails: "connection ended", startedAt: clockNow, finishedAt: clockNow, observationIds: [] };
    },
    async readTargetRecoveryTimer() {
      timerReads += 1;
      return { status: "fired" as const, evidenceRefs: ["timer:fired"] };
    },
    async readbackAfterReconnect() {
      readbacks += 1;
      return { observation: { ...baseline, id: `timer-observation-${readbacks}`, observedAt: clockNow, receivedAt: clockNow }, matches: false };
    },
  };
  try {
    const broker = new DeviceCapabilityBroker({ store: supportStore, now: () => clockNow });
    broker.registerAdapter(timerAdapter);
    broker.registerDevice(manifest.adapterId, profile);
    supportStore.saveCapabilitySnapshot(timerSnapshot, clockNow);
    supportStore.createTask(timerTask, clockNow);
    supportStore.appendObservation(timerTask.id, baseline, clockNow);
    const dispatched = await broker.execute(action);
    assert.equal(dispatched.attempt.status, "unknown");
    daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }, {
      deviceSupportStore: supportStore, deviceRecoveryStore: recoveryStore, deviceCapabilityBroker: broker,
    });
    await daemon.start();
    started = true;
    const address = daemon.server.address();
    assert.ok(address && typeof address === "object");
    const baseUrl = `http://127.0.0.1:${address.port}/device-support/recovery`;
    const post = (body: unknown) => fetch(baseUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const created = await post({ originalAttemptId: dispatched.attempt.attemptId });
    assert.equal(created.status, 201);
    const recovery = (await created.json() as { recovery: DeviceRecoveryRecordV1 }).recovery;
    clockNow = "2026-12-26T12:00:20.000Z";
    const executed = await fetch(`${baseUrl}/${encodeURIComponent(recovery.request.recoveryId)}/execute`, { method: "POST" });
    assert.equal(executed.status, 200);
    const settled = (await executed.json() as { recovery: DeviceRecoveryRecordV1 }).recovery;
    assert.equal(settled.status, "verified");
    assert.equal(timerReads, 1);
    assert.equal(readbacks, 1);
    assert.equal(supportStore.getTargetRecoveryTimer("timer-recovery-1")?.status, "reconciled");
    assert.deepEqual(supportStore.getTargetRecoveryTimer("timer-recovery-1")?.evidenceRefs, ["timer:fired", "timer-observation-1"]);
    const replay = await fetch(`${baseUrl}/${encodeURIComponent(recovery.request.recoveryId)}/execute`, { method: "POST" });
    assert.equal(replay.status, 200);
    assert.equal(timerReads, 1);
    assert.equal(readbacks, 1);
  } finally {
    if (daemon && started) await daemon.stop();
    recoveryStore.close();
    supportStore.close();
    if (previousHome === undefined) delete process.env.LING_STACK_HOME;
    else process.env.LING_STACK_HOME = previousHome;
    await rm(root, { recursive: true, force: true });
  }
});
