import assert from "node:assert/strict";
import test from "node:test";

import {
  isDeviceRecoveryExecutorBindingV1,
  isDeviceRecoveryExecutionReceiptV1,
  isDeviceRecoveryExecutionRequestV1,
  isDeviceTargetRecoveryTimerLeaseV1,
  isDeviceTargetRecoveryTimerV1,
} from "../dist/index.js";

const plan = {
  schemaVersion: "1.0" as const,
  strategy: "rollback_and_verify" as const,
  verificationCapabilityId: "device.verify",
  baselineObservationIds: ["observation:before"],
  maxAttempts: 2,
  deadlineAt: "2026-11-30T13:00:00.000Z",
  recoveryCapabilityId: "device.rollback",
};

test("recovery runtime contracts bind original attempt, target route and plan", () => {
  assert.equal(isDeviceRecoveryExecutorBindingV1({
    targetDeviceId: "device-1",
    ownerKind: "daemon",
    ownerId: "daemon-1",
    routeRevision: "route-1",
    connectionRevision: "connection-1",
  }), true);
  assert.equal(isDeviceRecoveryExecutionRequestV1({
    schemaVersion: "1.0",
    recoveryId: "recovery-1",
    taskId: "task-1",
    originalAttemptId: "attempt-1",
    originalActionId: "action-1",
    targetDeviceId: "device-1",
    capabilitySnapshotId: "snapshot-1",
    connectionRevision: "connection-1",
    ownerKind: "daemon",
    ownerId: "daemon-1",
    routeRevision: "route-1",
    plan,
    requestedAt: "2026-11-30T12:00:00.000Z",
  }), true);
  assert.equal(isDeviceRecoveryExecutionReceiptV1({
    schemaVersion: "1.0",
    recoveryId: "recovery-1",
    status: "verified",
    attemptNumber: 1,
    issuedAt: "2026-11-30T12:00:01.000Z",
    completedAt: "2026-11-30T12:00:02.000Z",
    evidenceRefs: ["evidence:recovered"],
  }), true);
});

test("recovery runtime contracts reject mismatched or unknown fields", () => {
  assert.equal(isDeviceRecoveryExecutorBindingV1({
    targetDeviceId: "device-1",
    ownerKind: "daemon",
    ownerId: "daemon-1",
    routeRevision: "route-1",
    connectionRevision: "connection-1",
    extra: true,
  }), false);
  assert.equal(isDeviceRecoveryExecutionRequestV1({
    schemaVersion: "1.0",
    recoveryId: "recovery-1",
    taskId: "task-1",
    originalAttemptId: "attempt-1",
    originalActionId: "action-1",
    targetDeviceId: "device-1",
    capabilitySnapshotId: "snapshot-1",
    connectionRevision: "connection-1",
    ownerKind: "daemon",
    ownerId: "daemon-1",
    routeRevision: "route-1",
    plan: { ...plan, recoveryCapabilityId: undefined },
    requestedAt: "2026-11-30T12:00:00.000Z",
    unknown: true,
  }), false);
  assert.equal(isDeviceRecoveryExecutionReceiptV1({
    schemaVersion: "1.0",
    recoveryId: "recovery-1",
    status: "running",
    attemptNumber: 1,
    issuedAt: "2026-11-30T12:00:01.000Z",
    completedAt: "2026-11-30T12:00:02.000Z",
    evidenceRefs: [],
  }), false);
});

test("target recovery timer contracts require a digest-bound strict lease", () => {
  const timer = {
    schemaVersion: "1.0" as const,
    timerCapabilityId: "device.timer.arm",
    rollbackCapabilityId: "device.rollback",
    baselineObservationDigest: "a".repeat(64),
  };
  assert.equal(isDeviceTargetRecoveryTimerV1(timer), true);
  assert.equal(isDeviceTargetRecoveryTimerV1({ ...timer, extra: true }), false);
  assert.equal(isDeviceTargetRecoveryTimerV1({ ...timer, baselineObservationDigest: "stale" }), false);
  const lease = {
    schemaVersion: "1.0" as const,
    timerId: "timer-1",
    targetDeviceId: "device-1",
    actionId: "action-1",
    requestDigest: "b".repeat(64),
    connectionRevision: "connection-1",
    timerCapabilityId: timer.timerCapabilityId,
    rollbackCapabilityId: timer.rollbackCapabilityId,
    deadlineAt: "2026-11-30T13:00:00.000Z",
    baselineObservationDigest: timer.baselineObservationDigest,
    armedAt: "2026-11-30T12:00:00.000Z",
    status: "armed" as const,
    evidenceRefs: ["evidence:armed"],
  };
  assert.equal(isDeviceTargetRecoveryTimerLeaseV1(lease), true);
  assert.equal(isDeviceTargetRecoveryTimerLeaseV1({ ...lease, status: "unknown" }), false);
  assert.equal(isDeviceTargetRecoveryTimerLeaseV1({ ...lease, evidenceRefs: ["evidence:armed", "evidence:armed"] }), false);
  assert.equal(isDeviceTargetRecoveryTimerLeaseV1({ ...lease, armedAt: lease.deadlineAt }), false);
  assert.equal(isDeviceTargetRecoveryTimerV1({ ...timer, deadlineAt: lease.deadlineAt }), true);
});
