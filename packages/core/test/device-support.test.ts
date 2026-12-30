import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type {
  AdapterManifestV1,
  DeviceActionRequestV1,
  DeviceCapabilitySnapshotV1,
  DeviceProfileV1,
  DeviceTaskAttemptV1,
  DeviceTaskV1,
  DeviceObservationV1,
} from "@ling-stack/contracts";
import {
  DeviceBrokerError,
  DeviceCapabilityBroker,
  type DeviceAdapter,
  digestRequest,
  digestRecoveryBaseline,
} from "../dist/device-support.js";
import { DeviceCommandEventJournal, deviceCommandEventStreamId } from "../dist/device-command-event-journal.js";
import { DeviceRecoveryRuntime } from "../dist/device-recovery-runtime.js";
import { InMemoryDeviceEventStream as EventStream } from "../dist/device-events.js";
import { SqliteDeviceSupportStore } from "../dist/storage/sqlite/device-support-store.js";

const now = "2026-11-21T00:00:00.000Z";
const later = "2026-11-21T00:01:00.000Z";

const transportDeployment = {
  transport: "ssh",
  mode: "none",
  pairing: "credential_reference",
  removal: "revoke_credentials",
} as const;

const readCapability = {
  id: "linux.inspect.network",
  schemaVersion: "1.0",
  semanticVerb: "inspect.network",
  inputSchema: { type: "object" },
  outputSchema: { type: "object" },
  sideEffect: "read_only",
  approvalClass: "allow",
  requiredPermissions: ["ssh"],
  prerequisites: [],
  timeoutMs: 5_000,
  responseBytesLimit: 64 * 1024,
  idempotency: "request",
  supportedDeviceKinds: ["linux"],
  supportedTransports: ["ssh"],
} as const;

const writeCapability = {
  id: "linux.repair.network",
  schemaVersion: "1.0",
  semanticVerb: "repair.network",
  inputSchema: { type: "object" },
  outputSchema: { type: "object" },
  sideEffect: "reversible",
  approvalClass: "ask",
  requiredPermissions: ["ssh", "sudo"],
  prerequisites: [],
  timeoutMs: 5_000,
  responseBytesLimit: 64 * 1024,
  idempotency: "request",
  verificationCapabilityId: "linux.inspect.network",
  supportedDeviceKinds: ["linux"],
  supportedTransports: ["ssh"],
} as const;

const criticalCapability = {
  ...writeCapability,
  id: "linux.repair.network-critical",
  sideEffect: "critical",
  rollbackCapabilityId: "linux.rollback.network",
} as const;

const manifest: AdapterManifestV1 = {
  adapterId: "linux-ssh",
  adapterVersion: "1.0.0",
  contractMajor: 1,
  supportedDeviceKinds: ["linux"],
  supportedTransports: ["ssh"],
  transportDeployments: [transportDeployment],
  requiredRuntime: "pc",
  authenticationMethods: ["ssh_key"],
  capabilities: [readCapability, writeCapability],
  removalBehavior: "revoke_and_disconnect",
};

const profile: DeviceProfileV1 = {
  device: {
    id: "device-linux-1",
    ownerScope: "workspace-1",
    displayName: "Linaro board",
    kind: "linux",
    lifecycleStatus: "healthy",
    profileRevision: "profile-1",
    runtimeOwnerId: "daemon-1",
  },
  adapterId: manifest.adapterId,
  adapterVersion: manifest.adapterVersion,
  transports: ["ssh"],
  connectionRefs: ["connection-1"],
  transportDeployments: [transportDeployment],
  profileRevision: "profile-1",
  source: "adapter",
};

function snapshot(): DeviceCapabilitySnapshotV1 {
  return {
    snapshotId: "snapshot-1",
    deviceId: profile.device.id,
    adapterId: manifest.adapterId,
    adapterVersion: manifest.adapterVersion,
    contractMajor: 1,
    connectionRevision: "connection-1",
    capabilities: [readCapability, writeCapability],
    observedAt: now,
    freshnessUntil: "2026-11-21T00:05:00.000Z",
  };
}

function task(id = "task-1"): DeviceTaskV1 {
  return {
    id,
    ownerKind: "daemon",
    ownerId: "daemon-1",
    targetDeviceIds: [profile.device.id],
    status: "planning",
    capabilitySnapshotIds: ["snapshot-1"],
    createdAt: now,
    updatedAt: now,
  };
}

function request(capabilityId: string = readCapability.id, taskId = "task-1"): DeviceActionRequestV1 {
  return {
    actionId: `${taskId}-action-1`,
    taskId,
    targetDeviceId: profile.device.id,
    capabilityId,
    capabilitySchemaVersion: "1.0",
    capabilitySnapshotId: "snapshot-1",
    normalizedInput: { includeDns: true },
    idempotencyKey: `${taskId}:action-1`,
  };
}

function createAdapter(): DeviceAdapter {
  return {
    manifest,
    async discover() { return profile; },
    async getCapabilities() { return snapshot(); },
    async execute({ request: action }) {
      return {
        actionId: action.actionId,
        status: "completed",
        startedAt: now,
        finishedAt: later,
        observationIds: [],
      };
    },
    async verify({ request: action }) {
      return {
        actionId: action.actionId,
        status: "verified",
        rule: { connected: true },
        observationIds: [],
        checkedAt: later,
      };
    },
  };
}

function brokerFixture() {
  const store = new SqliteDeviceSupportStore();
  const broker = new DeviceCapabilityBroker({ store, now: () => now });
  broker.registerAdapter(createAdapter());
  broker.registerDevice(manifest.adapterId, profile);
  store.saveCapabilitySnapshot(snapshot(), now);
  return { store, broker };
}

test("broker journals action and verification receipts when an owner stream is configured", async () => {
  const store = new SqliteDeviceSupportStore();
  const stream = new EventStream();
  const journal = new DeviceCommandEventJournal({
    stream,
    streamId: "daemon:device-events",
    ownerKind: "daemon",
    ownerId: "daemon-1",
    now: () => later,
  });
  const broker = new DeviceCapabilityBroker({ store, now: () => now, commandEventJournal: journal });
  broker.registerAdapter(createAdapter());
  broker.registerDevice(manifest.adapterId, profile);
  store.saveCapabilitySnapshot(snapshot(), now);
  const taskValue = task("task-journal");
  store.createTask(taskValue, now);
  const result = await broker.execute(request(readCapability.id, taskValue.id));
  assert.equal(result.attempt.status, "completed");
  assert.deepEqual(stream.events().map(event => event.kind), ["action_receipt"]);
  assert.equal(stream.events()[0]?.attemptId, result.attempt.attemptId);
  store.close();
});

test("registry discovers a device and broker executes a fresh read-only capability", async () => {
  const { store, broker } = brokerFixture();
  store.createTask(task(), now);
  const result = await broker.execute(request());
  assert.equal(result.attempt.status, "completed");
  assert.equal(result.attempt.receipt?.status, "completed");
  assert.equal(store.getTask("task-1")?.status, "succeeded");
  assert.equal(store.listEvents("task-1").some(event => event.type === "attempt_updated"), true);
  store.close();
});

test("target recovery timer is armed before a mutating dispatch and reconciled after verification", async () => {
  const store = new SqliteDeviceSupportStore();
  const broker = new DeviceCapabilityBroker({ store, now: () => now });
  let armCalls = 0;
  let executeCalls = 0;
  const adapter: DeviceAdapter = {
    ...createAdapter(),
    async armTargetRecoveryTimer({ request: action, timer, requestDigest: digest, connectionRevision }) {
      armCalls += 1;
      return {
        schemaVersion: "1.0" as const,
        timerId: "timer-1",
        targetDeviceId: action.targetDeviceId,
        actionId: action.actionId,
        requestDigest: digest,
        connectionRevision,
        timerCapabilityId: timer.timerCapabilityId,
        rollbackCapabilityId: timer.rollbackCapabilityId,
        deadlineAt: action.recoveryPlan!.deadlineAt,
        baselineObservationDigest: timer.baselineObservationDigest,
        armedAt: now,
        status: "armed" as const,
        evidenceRefs: ["evidence:timer-armed"],
      };
    },
    async execute({ request: action }) {
      executeCalls += 1;
      return { actionId: action.actionId, status: "completed", startedAt: now, finishedAt: later, observationIds: [] };
    },
    async verify({ request: action }) {
      return { actionId: action.actionId, status: "verified", rule: { connected: true }, observationIds: ["observation:after"], checkedAt: later };
    },
  };
  broker.registerAdapter(adapter);
  broker.registerDevice(manifest.adapterId, profile);
  const criticalSnapshot = { ...snapshot(), capabilities: [readCapability, criticalCapability] };
  store.saveCapabilitySnapshot(criticalSnapshot, now);
  const taskValue = task("timer-task");
  store.createTask(taskValue, now);
  const baseline: DeviceObservationV1 = {
    id: "timer-baseline",
    subjectId: profile.device.id,
    source: readCapability.id,
    value: { connected: true },
    observedAt: now,
    receivedAt: now,
    freshnessUntil: "2026-11-21T00:05:00.000Z",
    quality: "good",
    provenance: [criticalSnapshot.snapshotId],
    redactionClass: "sensitive",
  };
  store.appendObservation(taskValue.id, baseline, now);
  const plan = {
    schemaVersion: "1.0" as const,
    strategy: "rollback_and_verify" as const,
    verificationCapabilityId: readCapability.id,
    baselineObservationIds: [baseline.id],
    maxAttempts: 1,
    deadlineAt: "2026-11-21T00:05:00.000Z",
    recoveryCapabilityId: criticalCapability.rollbackCapabilityId,
    targetTimer: {
      schemaVersion: "1.0" as const,
      timerCapabilityId: "linux.timer.arm",
      rollbackCapabilityId: criticalCapability.rollbackCapabilityId!,
      baselineObservationDigest: digestRecoveryBaseline([baseline]),
    },
  };
  const base = { ...request(criticalCapability.id, taskValue.id), capabilitySnapshotId: criticalSnapshot.snapshotId, recoveryPlan: plan };
  const approved = {
    ...base,
    approvalId: "timer-approval",
    approval: {
      approvalId: "timer-approval",
      taskId: base.taskId,
      actionId: base.actionId,
      targetDeviceId: base.targetDeviceId,
      capabilitySnapshotId: base.capabilitySnapshotId,
      connectionRevision: criticalSnapshot.connectionRevision,
      policyRevision: broker.policyRevision,
      normalizedInputDigest: digestRequest(base),
      expiresAt: "2026-11-21T00:05:00.000Z",
    },
  } satisfies DeviceActionRequestV1;
  const result = await broker.execute(approved);
  assert.equal(armCalls, 1);
  assert.equal(executeCalls, 1);
  assert.equal(result.attempt.receipt?.status, "completed");
  assert.equal(store.getTargetRecoveryTimer("timer-1")?.status, "reconciled");
  assert.deepEqual(store.getTargetRecoveryTimer("timer-1")?.evidenceRefs, ["observation:after"]);
  assert.throws(() => store.saveTargetRecoveryTimer({
    ...store.getTargetRecoveryTimer("timer-1")!, actionId: "another-action",
  }, taskValue.id, later), /bound to another action/);
  store.close();
});

test("target recovery timer arm failure prevents the mutating adapter call", async () => {
  const store = new SqliteDeviceSupportStore();
  const broker = new DeviceCapabilityBroker({ store, now: () => now });
  let executeCalls = 0;
  broker.registerAdapter({
    ...createAdapter(),
    async armTargetRecoveryTimer() { throw new Error("watchdog rejected"); },
    async execute(input) { executeCalls += 1; return createAdapter().execute(input); },
  });
  broker.registerDevice(manifest.adapterId, profile);
  const criticalSnapshot = { ...snapshot(), capabilities: [readCapability, criticalCapability] };
  store.saveCapabilitySnapshot(criticalSnapshot, now);
  const taskValue = task("timer-arm-failure");
  store.createTask(taskValue, now);
  const baseline: DeviceObservationV1 = {
    id: "timer-failure-baseline", subjectId: profile.device.id, source: readCapability.id, value: { connected: true },
    observedAt: now, receivedAt: now, freshnessUntil: "2026-11-21T00:05:00.000Z", quality: "good",
    provenance: [criticalSnapshot.snapshotId], redactionClass: "sensitive",
  };
  store.appendObservation(taskValue.id, baseline, now);
  const plan = {
    schemaVersion: "1.0" as const, strategy: "rollback_and_verify" as const,
    verificationCapabilityId: readCapability.id, baselineObservationIds: [baseline.id], maxAttempts: 1,
    deadlineAt: "2026-11-21T00:05:00.000Z", recoveryCapabilityId: criticalCapability.rollbackCapabilityId,
    targetTimer: {
      schemaVersion: "1.0" as const, timerCapabilityId: "linux.timer.arm",
      rollbackCapabilityId: criticalCapability.rollbackCapabilityId!, baselineObservationDigest: digestRecoveryBaseline([baseline]),
    },
  };
  const base = { ...request(criticalCapability.id, taskValue.id), capabilitySnapshotId: criticalSnapshot.snapshotId, recoveryPlan: plan };
  await assert.rejects(() => broker.execute({
    ...base,
    approvalId: "timer-arm-failure-approval",
    approval: {
      approvalId: "timer-arm-failure-approval", taskId: base.taskId, actionId: base.actionId,
      targetDeviceId: base.targetDeviceId, capabilitySnapshotId: base.capabilitySnapshotId,
      connectionRevision: criticalSnapshot.connectionRevision, policyRevision: broker.policyRevision,
      normalizedInputDigest: digestRequest(base), expiresAt: "2026-11-21T00:05:00.000Z",
    },
  }), /watchdog rejected/);
  assert.equal(executeCalls, 0);
  assert.equal(store.getTask(taskValue.id)?.status, "planning");
  assert.equal(store.getAttemptByIdempotency(taskValue.id, base.idempotencyKey)?.attempt.status, "prepared");
  store.close();
});

test("target recovery timer state survives SQLite reopen and requires evidence to reconcile", async t => {
  const root = mkdtempSync(join(tmpdir(), "ling-target-timer-"));
  const databasePath = join(root, "timers.sqlite");
  const first = new SqliteDeviceSupportStore({ databasePath });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  first.createTask(task("timer-persist"), now);
  first.saveTargetRecoveryTimer({
    schemaVersion: "1.0",
    timerId: "timer-persist-1",
    targetDeviceId: profile.device.id,
    actionId: "timer-persist-action",
    requestDigest: "c".repeat(64),
    connectionRevision: "connection-1",
    timerCapabilityId: "linux.timer.arm",
    rollbackCapabilityId: "linux.rollback.network",
    deadlineAt: "2026-11-21T00:05:00.000Z",
    baselineObservationDigest: "d".repeat(64),
    armedAt: now,
    status: "armed",
    evidenceRefs: ["evidence:armed"],
  }, "timer-persist", now);
  first.close();
  const reopened = new SqliteDeviceSupportStore({ databasePath });
  assert.equal(reopened.getTargetRecoveryTimer("timer-persist-1")?.status, "armed");
  assert.throws(() => reopened.reconcileTargetRecoveryTimer("timer-persist-1", [], later), /Invalid target recovery timer evidence/);
  reopened.markTargetRecoveryTimerFired("timer-persist-1", ["evidence:expired"], later);
  assert.throws(() => reopened.markTargetRecoveryTimerFired("timer-persist-1", [], later), /Invalid target recovery timer evidence/);
  assert.throws(() => reopened.saveTargetRecoveryTimer({
    ...reopened.getTargetRecoveryTimer("timer-persist-1")!, status: "armed",
  }, "timer-persist", later), /cannot be re-armed/);
  const reconciled = reopened.reconcileTargetRecoveryTimer("timer-persist-1", ["observation:baseline-restored"], later);
  assert.equal(reconciled.status, "reconciled");
  assert.deepEqual(reconciled.evidenceRefs, ["observation:baseline-restored"]);
  reopened.close();
});

test("broker distinguishes stale snapshots, target leases, and revoked devices", async () => {
  const { store, broker } = brokerFixture();
  store.createTask(task(), now);
  store.acquireTargetLease(profile.device.id, "other-task", "other-owner", now, 60_000);
  await assert.rejects(() => broker.execute(request()), (error: unknown) => error instanceof DeviceBrokerError && error.code === "target_busy");
  store.releaseTargetLease(profile.device.id, "other-task");
  store.revokeDevice(profile.device.id, now);
  await assert.rejects(() => broker.execute({ ...request(), idempotencyKey: "revoked" }), (error: unknown) => error instanceof DeviceBrokerError && error.code === "device_offline");
  store.close();
});

test("mutating capability requires an exact, unexpired approval and records verification", async () => {
  const { store, broker } = brokerFixture();
  const mutatingTask = task("task-write");
  store.createTask(mutatingTask, now);
  const base = request(writeCapability.id, mutatingTask.id);
  await assert.rejects(() => broker.execute(base), (error: unknown) => error instanceof DeviceBrokerError && error.code === "permission_denied");
  const approved: DeviceActionRequestV1 = {
    ...base,
    expectedVerification: { connected: true },
    approvalId: "approval-1",
    approval: {
      approvalId: "approval-1",
      taskId: base.taskId,
      actionId: base.actionId,
      targetDeviceId: base.targetDeviceId,
      capabilitySnapshotId: base.capabilitySnapshotId,
      connectionRevision: "connection-1",
      policyRevision: "device-policy-v1",
      normalizedInputDigest: digestRequest({ ...base, expectedVerification: { connected: true } }),
      expiresAt: "2026-11-21T00:05:00.000Z",
      recoveryScope: { baseline: "network" },
    },
  };
  const result = await broker.execute(approved);
  assert.equal(result.attempt.verification?.status, "verified");
  assert.equal(store.getTask(mutatingTask.id)?.status, "succeeded");
  store.close();
});

test("submitted writes preserve unknown readback across restart while an observed mismatch is failed", async t => {
  const dir = mkdtempSync(join(tmpdir(), "ling-write-readback-"));
  const databasePath = join(dir, "journal.sqlite");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new SqliteDeviceSupportStore({ databasePath });
  const broker = new DeviceCapabilityBroker({ store, now: () => now });
  broker.registerAdapter({ ...createAdapter(), async verify({ request }) {
    return { actionId: request.actionId, status: request.taskId === "ambiguous" ? "not_evaluable" : "failed",
      rule: request.expectedVerification!, observationIds: [], checkedAt: now };
  } });
  broker.registerDevice(manifest.adapterId, profile);
  store.saveCapabilitySnapshot(snapshot(), now);
  try {
    for (const id of ["ambiguous", "mismatch"]) {
      store.createTask(task(id), now);
      const base = { ...request(writeCapability.id, id), expectedVerification: { connected: true } };
      const approved: DeviceActionRequestV1 = { ...base, approvalId: id, approval: {
        approvalId: id, taskId: id, actionId: base.actionId, targetDeviceId: profile.device.id, capabilitySnapshotId: base.capabilitySnapshotId,
        connectionRevision: "connection-1", policyRevision: broker.policyRevision, normalizedInputDigest: digestRequest(base), expiresAt: later,
      } };
      const result = await broker.execute(approved);
      assert.equal(result.attempt.receipt?.status, "completed");
      assert.equal(result.attempt.verification?.status, id === "ambiguous" ? "not_evaluable" : "failed");
      assert.equal(store.getTask(id)?.status, id === "ambiguous" ? "unknown" : "failed");
      if (id === "ambiguous") {
        assert.equal((await broker.execute(approved)).attempt.attemptId, result.attempt.attemptId);
        const changed = { ...base, actionId: "second-action", idempotencyKey: "second-key" };
        const approvalId = "second-approval";
        await assert.rejects(broker.execute({ ...changed, approvalId, approval: { ...approved.approval!, approvalId,
          actionId: changed.actionId, normalizedInputDigest: digestRequest(changed) } }), /Read back the unknown/);
        assert.equal(store.listAttempts(id).length, 1);
        const observation = { ...request(readCapability.id, id), actionId: "readback", idempotencyKey: "readback" };
        assert.equal((await broker.execute(observation)).attempt.receipt?.status, "completed");
        assert.equal(store.getTask(id)?.status, "unknown");
        assert.equal(store.hasUnknownAttempt(id), true);
      }
    }
  } finally {
    store.close();
  }
  const reopened = new SqliteDeviceSupportStore({ databasePath });
  try {
    assert.deepEqual(reopened.recoverAfterRestart(later), []);
    assert.equal(reopened.getTask("ambiguous")?.status, "unknown");
    assert.equal(reopened.getActiveAttempt("ambiguous")?.attempt.status, "unknown");
    assert.equal(reopened.getTask("mismatch")?.status, "failed");
  } finally {
    reopened.close();
  }
});

test("a completed write with no readback support leaves the task unknown", async t => {
  const { store, broker } = brokerFixture();
  t.after(() => store.close());
  const capability = { ...writeCapability, verificationCapabilityId: undefined };
  const unsupported = { ...snapshot(), snapshotId: "without-verify", capabilities: [capability] };
  broker.registerAdapter({ ...createAdapter(), verify: undefined });
  store.saveCapabilitySnapshot(unsupported, now);
  store.createTask({ ...task(), capabilitySnapshotIds: [unsupported.snapshotId] }, now);
  const base = { ...request(capability.id), capabilitySnapshotId: unsupported.snapshotId };
  const result = await broker.execute({ ...base, approvalId: "approval", approval: {
    approvalId: "approval", taskId: base.taskId, actionId: base.actionId, targetDeviceId: base.targetDeviceId,
    capabilitySnapshotId: base.capabilitySnapshotId, connectionRevision: unsupported.connectionRevision,
    policyRevision: broker.policyRevision, normalizedInputDigest: digestRequest(base), expiresAt: later,
  } });
  assert.equal(result.attempt.receipt?.status, "completed");
  assert.equal(result.attempt.verification?.status, "not_evaluable");
  assert.equal(result.attempt.status, "unknown");
  assert.equal(store.getTask(base.taskId)?.status, "unknown");
});

test("critical device actions require a bound recovery plan and reject expired or mismatched rollback", async () => {
  const { store, broker } = brokerFixture();
  const criticalSnapshot = { ...snapshot(), snapshotId: "snapshot-critical", capabilities: [criticalCapability] };
  store.saveCapabilitySnapshot(criticalSnapshot, now);
  const criticalTask = task("task-critical");
  store.createTask({ ...criticalTask, capabilitySnapshotIds: [criticalSnapshot.snapshotId] }, now);
  const recoveryPlan = {
    schemaVersion: "1.0" as const,
    strategy: "rollback_and_verify" as const,
    verificationCapabilityId: readCapability.id,
    baselineObservationIds: ["observation-before-critical"],
    maxAttempts: 2,
    deadlineAt: "2026-11-21T00:05:00.000Z",
    recoveryCapabilityId: criticalCapability.rollbackCapabilityId,
  };
  const base = {
    ...request(criticalCapability.id, criticalTask.id),
    capabilitySnapshotId: criticalSnapshot.snapshotId,
    recoveryPlan,
  };
  await assert.rejects(() => broker.execute({ ...base, recoveryPlan: undefined }), (error: unknown) =>
    error instanceof DeviceBrokerError && error.code === "permission_denied");
  const approved: DeviceActionRequestV1 = {
    ...base,
    approvalId: "approval-critical",
    approval: {
      approvalId: "approval-critical",
      taskId: base.taskId,
      actionId: base.actionId,
      targetDeviceId: base.targetDeviceId,
      capabilitySnapshotId: base.capabilitySnapshotId,
      connectionRevision: "connection-1",
      policyRevision: "device-policy-v1",
      normalizedInputDigest: digestRequest(base),
      expiresAt: "2026-11-21T00:05:00.000Z",
    },
  };
  await assert.rejects(() => broker.execute({
    ...approved,
    recoveryPlan: { ...recoveryPlan, deadlineAt: "2026-11-20T23:59:00.000Z" },
  }), (error: unknown) => error instanceof DeviceBrokerError && error.code === "permission_denied");
  await assert.rejects(() => broker.execute({
    ...approved,
    recoveryPlan: { ...recoveryPlan, recoveryCapabilityId: "linux.rollback.other" },
  }), (error: unknown) => error instanceof DeviceBrokerError && error.code === "target_changed");
  await assert.rejects(broker.execute(approved), { code: "target_changed" });
  const baseline = {
    id: recoveryPlan.baselineObservationIds[0], subjectId: profile.device.id,
    source: readCapability.id, value: { connected: true }, observedAt: now, receivedAt: now,
    freshnessUntil: later, quality: "good" as const, provenance: [criticalSnapshot.snapshotId], redactionClass: "sensitive" as const,
  };
  for (const [observation, code] of [
    [{ ...baseline, id: "other-target", subjectId: "other" }, "target_changed"],
    [{ ...baseline, id: "expired", freshnessUntil: now }, "stale_snapshot"],
    [{ ...baseline, id: "unreliable", quality: "unknown" }, "stale_snapshot"],
  ] as const) {
    store.appendObservation(criticalTask.id, observation, now);
    const changed = { ...base, recoveryPlan: { ...recoveryPlan, baselineObservationIds: [observation.id] } };
    await assert.rejects(broker.execute({ ...changed, approvalId: approved.approvalId,
      approval: { ...approved.approval!, normalizedInputDigest: digestRequest(changed) } }), { code });
  }
  assert.equal(store.listAttempts(criticalTask.id).length, 0);
  store.appendObservation(criticalTask.id, baseline, now);
  const result = await broker.execute(approved);
  assert.equal(result.attempt.status, "completed");
  assert.equal((await broker.execute(approved)).attempt.status, "completed");
  store.close();
});

test("a crash between a write receipt and verification fences writes and preserves the approved recovery budget", async t => {
  const root = mkdtempSync(join(tmpdir(), "ling-write-recovery-"));
  const databasePath = join(root, "tasks.sqlite");
  let store = new SqliteDeviceSupportStore({ databasePath });
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true }); });
  store.registerDevice(profile, now);
  store.saveCapabilitySnapshot(snapshot(), now);
  const plan = {
    schemaVersion: "1.0", strategy: "reconnect_and_verify", verificationCapabilityId: readCapability.id,
    baselineObservationIds: ["before"], maxAttempts: 1, deadlineAt: snapshot().freshnessUntil,
  } as const;
  const base = { ...request(writeCapability.id), recoveryPlan: plan };
  const approved = { ...base, approvalId: "approval", approval: {
    approvalId: "approval", taskId: base.taskId, actionId: base.actionId, targetDeviceId: base.targetDeviceId,
    capabilitySnapshotId: base.capabilitySnapshotId, connectionRevision: snapshot().connectionRevision,
    policyRevision: "device-policy-v1", normalizedInputDigest: digestRequest(base), expiresAt: later,
  } };
  store.createTask({ ...task(), status: "verifying", currentActionId: base.actionId }, now);
  store.appendObservation(base.taskId, { id: "before", subjectId: base.targetDeviceId, source: readCapability.id,
    value: { connected: false }, observedAt: now, receivedAt: now, freshnessUntil: later, quality: "good",
    provenance: [base.capabilitySnapshotId], redactionClass: "sensitive" }, now);
  const attemptId = "write-attempt";
  store.createAttempt({ attempt: {
    attemptId, actionId: base.actionId, taskId: base.taskId, targetDeviceId: base.targetDeviceId,
    status: "prepared", ownerKind: "daemon", ownerId: task().ownerId, dispatchIntentAt: now,
  }, request: approved, requestDigest: digestRequest(approved) }, now);
  store.claimAttemptForDispatch(attemptId, now);
  store.updateAttempt(attemptId, { status: "completed", receipt: {
    actionId: base.actionId, status: "completed", startedAt: now, finishedAt: now, observationIds: [],
  } }, now);
  store.close();
  store = new SqliteDeviceSupportStore({ databasePath });
  assert.deepEqual(store.recoverAfterRestart(later), [attemptId]);
  assert.deepEqual(store.recoverAfterRestart(later), []);
  assert.equal(store.getTask(base.taskId)?.status, "unknown");
  assert.equal(store.getAttempt(attemptId)?.attempt.status, "unknown");
  assert.equal(store.getAttempt(attemptId)?.attempt.receipt?.status, "completed");
  const broker = new DeviceCapabilityBroker({ store, now: () => later });
  await assert.rejects(broker.execute({ ...approved, idempotencyKey: "second-write" }), /Read back the unknown/);
  assert.throws(() => new DeviceCapabilityBroker({ store, now: () => later, policyRevision: "changed" })
    .recoverySource(attemptId), { code: "permission_denied" });
  const runtime = new DeviceRecoveryRuntime({ resolveAttempt: id => broker.recoverySource(id), now: () => later });
  const { request: recovery } = runtime.createFromAttempt(attemptId);
  assert.deepEqual(recovery.plan, plan);
  assert.equal(recovery.originalActionId, base.actionId);
  assert.equal(recovery.routeRevision, snapshot().connectionRevision);
  const outcome = await runtime.execute(recovery.recoveryId, {
    binding: { targetDeviceId: base.targetDeviceId, ownerKind: task().ownerKind, ownerId: task().ownerId,
      routeRevision: snapshot().connectionRevision, connectionRevision: snapshot().connectionRevision },
    async execute() { return { status: "unknown", errorCode: "link_lost" }; },
  });
  assert.equal(outcome.attempts, 1);
  assert.deepEqual(runtime.createFromAttempt(attemptId), outcome);
  assert.equal(runtime.retryUnknown(recovery.recoveryId).status, "exhausted");
  assert.equal(store.listAttempts(base.taskId).length, 1);
  store.saveCapabilitySnapshot({ ...snapshot(), connectionRevision: "another-connection" }, later);
  assert.throws(() => runtime.createFromAttempt(attemptId), { code: "target_changed" });
});

test("approved prepared attempts dispatch once and retain idempotent replay", async () => {
  const { store, broker } = brokerFixture();
  let executions = 0;
  const adapter = createAdapter();
  broker.registerAdapter({
    ...adapter,
    async execute(input) {
      executions += 1;
      return adapter.execute(input);
    },
  });
  const preparedTask = task("task-approved");
  store.createTask({ ...preparedTask, status: "awaiting_approval" }, now);
  const base = request(writeCapability.id, preparedTask.id);
  const approved: DeviceActionRequestV1 = {
    ...base,
    expectedVerification: { connected: true },
    approvalId: "approval-prepared",
    approval: {
      approvalId: "approval-prepared",
      taskId: base.taskId,
      actionId: base.actionId,
      targetDeviceId: base.targetDeviceId,
      capabilitySnapshotId: base.capabilitySnapshotId,
      connectionRevision: "connection-1",
      policyRevision: "device-policy-v1",
      normalizedInputDigest: digestRequest({ ...base, expectedVerification: { connected: true } }),
      expiresAt: "2026-11-21T00:05:00.000Z",
    },
  };
  store.createAttempt({
    attempt: {
      attemptId: `${preparedTask.id}:${base.actionId}`,
      taskId: preparedTask.id,
      actionId: base.actionId,
      ownerKind: "daemon",
      ownerId: "daemon-1",
      targetDeviceId: base.targetDeviceId,
      dispatchIntentAt: now,
      status: "prepared",
    },
    request: approved,
    requestDigest: digestRequest(approved),
  }, now);
  const result = await broker.execute(approved);
  assert.equal(result.attempt.status, "completed");
  assert.equal(executions, 1);
  const replay = await broker.execute(approved);
  assert.equal(replay.attempt.status, "completed");
  assert.equal(executions, 1);
  store.close();
});

test("idempotent retry returns the recorded attempt and a restart preserves an unknown outcome", t => {
  const root = mkdtempSync(join(tmpdir(), "ling-device-support-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const databasePath = join(root, "device.sqlite");
  const first = new SqliteDeviceSupportStore({ databasePath });
  first.registerDevice(profile, now);
  first.saveCapabilitySnapshot(snapshot(), now);
  first.createTask(task(), now);
  const action = request();
  const attempt: DeviceTaskAttemptV1 = {
    attemptId: "task-1:action-1",
    taskId: action.taskId,
    actionId: action.actionId,
    ownerKind: "daemon",
    ownerId: "daemon-1",
    targetDeviceId: action.targetDeviceId,
    dispatchIntentAt: now,
    status: "dispatched",
  };
  const firstRecord = first.createAttempt({ attempt, request: action, requestDigest: digestRequest(action) }, now).record;
  first.close();

  const second = new SqliteDeviceSupportStore({ databasePath });
  assert.equal(second.getAttemptByIdempotency(action.taskId, action.idempotencyKey)?.attempt.attemptId, firstRecord.attempt.attemptId);
  assert.deepEqual(second.recoverAfterRestart(later), [attempt.attemptId]);
  assert.equal(second.getAttemptByIdempotency(action.taskId, action.idempotencyKey)?.attempt.status, "unknown");
  assert.equal(second.getTask(action.taskId)?.status, "unknown");
  second.close();
});

test("cancelled tasks reject a new action instead of dispatching a new idempotency key", async () => {
  const { store, broker } = brokerFixture();
  store.createTask(task("task-cancelled"), now);
  assert.equal(broker.cancelTask("task-cancelled").status, "cancelled");
  await assert.rejects(
    () => broker.execute(request(readCapability.id, "task-cancelled")),
    (error: unknown) => error instanceof DeviceBrokerError && error.code === "permission_denied",
  );
  assert.equal(store.getActiveAttempt("task-cancelled"), undefined);
  store.close();
});

test("actions remain bound to the task target and capability snapshot", async () => {
  const { store, broker } = brokerFixture();
  store.createTask({ ...task("task-binding"), targetDeviceIds: ["another-device"] }, now);
  await assert.rejects(
    () => broker.execute(request(readCapability.id, "task-binding")),
    (error: unknown) => error instanceof DeviceBrokerError && error.code === "target_changed",
  );
  store.close();

  const second = brokerFixture();
  second.store.createTask({ ...task("task-snapshot"), capabilitySnapshotIds: ["snapshot-old"] }, now);
  await assert.rejects(
    () => second.broker.execute(request(readCapability.id, "task-snapshot")),
    (error: unknown) => error instanceof DeviceBrokerError && error.code === "stale_snapshot",
  );
  second.store.close();
});

test("a refreshed device connection fences an older capability snapshot", async () => {
  const { store, broker } = brokerFixture();
  store.createTask(task("task-revision"), now);
  store.registerDevice({ ...profile, device: { ...profile.device, profileRevision: "profile-2" } }, later);
  await assert.rejects(
    () => broker.execute(request(readCapability.id, "task-revision")),
    (error: unknown) => error instanceof DeviceBrokerError && error.code === "target_changed",
  );
  store.close();
});

test("old SQLite receipts survive a failed event append, reopen and compaction without redispatch", t => {
  const root = mkdtempSync(join(tmpdir(), "ling-command-projection-"));
  const databasePath = join(root, "support.sqlite");
  let store = new SqliteDeviceSupportStore({ databasePath });
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true }); });
  const ownerId = "device-owner".repeat(20);
  const attemptId = "old-attempt".repeat(30);
  const action = request(readCapability.id, "historic-task");
  store.createTask({ ...task(action.taskId), status: "verifying", currentActionId: action.actionId }, now);
  store.createAttempt({
    attempt: {
      attemptId, taskId: action.taskId, ownerKind: "edge", ownerId, actionId: action.actionId, targetDeviceId: action.targetDeviceId,
      dispatchIntentAt: now, status: "completed",
      receipt: { actionId: action.actionId, status: "completed", startedAt: later, finishedAt: later, observationIds: [] },
      verification: { actionId: action.actionId, status: "verified", checkedAt: later, observationIds: [],
        rule: { privateRule: "sensitive" } },
    },
    request: action, requestDigest: digestRequest(action),
  }, now);
  store.close();
  store = new SqliteDeviceSupportStore({ databasePath });
  const broker = new DeviceCapabilityBroker({ store, now: () => now });
  const projection = broker.commandEvents!;
  const streamId = deviceCommandEventStreamId("edge", ownerId);
  assert.deepEqual(store.recoverAfterRestart(now), [attemptId]);
  assert.equal(store.getTask(action.taskId)?.status, "succeeded");
  store.database.exec(`CREATE TRIGGER reject_verification BEFORE INSERT ON device_event_outbox
    WHEN json_extract(NEW.event_json,'$.kind')='verification' BEGIN SELECT RAISE(ABORT,'test write failure'); END`);
  assert.throws(() => projection.drain(), /test write failure/);
  assert.equal(projection.events.getHead(streamId), undefined);
  store.database.exec("DROP TRIGGER reject_verification");
  store.close();
  store = new SqliteDeviceSupportStore({ databasePath });
  const recovered = new DeviceCapabilityBroker({ store, now: () => now }).commandEvents!;
  assert.equal(recovered.drain(), 2);
  const page = recovered.events.read(streamId, 0, 10);
  assert.deepEqual(page.events.map(event => [event.kind, event.sequence]), [["action_receipt", 1], ["verification", 2]]);
  for (const event of page.events) {
    assert.equal(event.ownerId, ownerId);
    assert.equal(event.subjectId, attemptId);
    assert.equal(event.attemptId, undefined);
    assert.equal(event.receivedAt, now);
    assert.equal(event.occurredAt, later);
    assert.ok(!JSON.stringify(event.payload).includes("privateRule"));
  }
  recovered.events.prune(streamId, 3);
  assert.equal(recovered.drain(), 0);
  assert.equal(recovered.events.getHead(streamId)?.lastSequence, 2);
});

test("injected journal failure leaves the device task terminal and replay returns its committed receipt", async t => {
  const store = new SqliteDeviceSupportStore();
  t.after(() => store.close());
  const journal = new DeviceCommandEventJournal({
    ownerKind: "daemon", ownerId: "daemon-1", streamId: "daemon:test", now: () => now,
    stream: { generation: 1, lastSequence: 0, append() { throw new Error("simulated event failure"); } },
  });
  const broker = new DeviceCapabilityBroker({ store, commandEventJournal: journal, now: () => now });
  let executions = 0;
  const adapter = createAdapter();
  broker.registerAdapter({ ...adapter, async execute(input) { executions++; return adapter.execute(input); } });
  broker.registerDevice(manifest.adapterId, profile);
  store.saveCapabilitySnapshot(snapshot(), now);
  store.createTask(task(), now);
  await assert.rejects(broker.execute(request()), /simulated event failure/);
  assert.equal(store.getTask(task().id)?.status, "succeeded");
  assert.equal((await broker.execute(request())).attempt.receipt?.status, "completed");
  assert.equal(executions, 1);
});
