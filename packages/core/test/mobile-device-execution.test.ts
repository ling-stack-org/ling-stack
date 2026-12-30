import assert from "node:assert/strict";
import test from "node:test";

import {
  InMemoryMobileDeviceExecutionJournal,
  MobileDeviceExecutionError,
  MobileDeviceExecutionOwner,
} from "../dist/mobile-device-execution.js";

const times = [
  "2026-11-29T12:00:00.000Z",
  "2026-11-29T12:00:01.000Z",
  "2026-11-29T12:00:02.000Z",
  "2026-11-29T12:00:03.000Z",
  "2026-11-29T12:00:04.000Z",
  "2026-11-29T12:00:05.000Z",
  "2026-11-29T12:00:06.000Z",
  "2026-11-29T12:00:07.000Z",
  "2026-11-29T12:00:08.000Z",
  "2026-11-29T12:00:09.000Z",
];

function owner(journal = new InMemoryMobileDeviceExecutionJournal()) {
  let index = 0;
  const nextNow = () => times[Math.min(index++, times.length - 1)]!;
  const execution = new MobileDeviceExecutionOwner({ ownerId: "phone-1", journal, now: nextNow });
  return { execution, journal };
}

function create(execution: MobileDeviceExecutionOwner) {
  return execution.createTask({
    taskId: "mobile-task-1",
    targetDeviceId: "device-1",
    binding: {
      transport: "lan",
      protocol: "modbus_tcp",
      endpointRef: "lan://device-1:502",
      connectionRevision: "connection-1",
      protocolProfile: {
        schemaVersion: "1.0",
        host: "device-1",
        port: 502,
        unitId: 1,
        profileRevision: "profile-1",
      },
      requiresOsPermission: false,
      requiresTargetAuthorization: true,
      networkScoped: true,
    },
  });
}

test("standalone owner requires target authorization before connecting or dispatching", () => {
  const { execution } = owner();
  create(execution);
  assert.throws(() => execution.connect("mobile-task-1"), (error: unknown) =>
    error instanceof MobileDeviceExecutionError && error.code === "permission_denied");
  execution.authorizeTarget("mobile-task-1");
  assert.equal(execution.connect("mobile-task-1").connection.state, "connected");
  const record = execution.beginAction("mobile-task-1", {
    attemptId: "attempt-1", actionId: "action-1", capabilitySnapshotId: "snapshot-1",
    requiresApproval: false, approved: false,
  });
  assert.equal(record.taskStatus, "executing");
  assert.equal(record.currentAttempt?.ownerKind, "mobile");
  assert.equal(record.journal.some((event) => event.kind === "dispatch_intent"), true);
});

test("foreground suspension preserves an uncertain attempt and resume does not reconnect or replay it", () => {
  const { execution, journal } = owner();
  create(execution);
  execution.authorizeTarget("mobile-task-1");
  execution.connect("mobile-task-1");
  execution.beginAction("mobile-task-1", {
    attemptId: "attempt-1", actionId: "action-1", capabilitySnapshotId: "snapshot-1",
    requiresApproval: true, approved: true,
  });
  const suspended = execution.suspend("mobile-task-1");
  assert.equal(suspended.taskStatus, "unknown");
  assert.equal(suspended.connection.state, "offline");
  assert.throws(() => execution.beginAction("mobile-task-1", {
    attemptId: "attempt-2", actionId: "action-2", capabilitySnapshotId: "snapshot-1",
    requiresApproval: false, approved: false,
  }), (error: unknown) => error instanceof MobileDeviceExecutionError && error.code === "permission_denied");
  const resumed = execution.resume("mobile-task-1");
  assert.equal(resumed.foreground, "active");
  assert.equal(resumed.connection.state, "disconnected");
  assert.equal(resumed.taskStatus, "unknown");

  const restarted = new MobileDeviceExecutionOwner({ ownerId: "phone-1", journal, now: () => "2026-11-29T12:00:10.000Z" });
  assert.equal(restarted.restore("mobile-task-1").taskStatus, "unknown");
  assert.equal(restarted.reconcileUnknown("mobile-task-1", "verified", ["observation-1"]).taskStatus, "succeeded");
});

test("receipt and verification remain separate and approval is checked before dispatch", () => {
  const { execution } = owner();
  create(execution);
  execution.authorizeTarget("mobile-task-1");
  execution.connect("mobile-task-1");
  assert.throws(() => execution.beginAction("mobile-task-1", {
    attemptId: "attempt-1", actionId: "action-1", capabilitySnapshotId: "snapshot-1",
    requiresApproval: true, approved: false,
  }), (error: unknown) => error instanceof MobileDeviceExecutionError && error.code === "permission_denied");
  execution.beginAction("mobile-task-1", {
    attemptId: "attempt-1", actionId: "action-1", capabilitySnapshotId: "snapshot-1",
    requiresApproval: true, approved: true,
  });
  execution.recordReceipt("mobile-task-1", {
    actionId: "action-1", status: "completed", startedAt: times[4]!, finishedAt: times[5]!, observationIds: [],
  });
  assert.equal(execution.restore("mobile-task-1").taskStatus, "verifying");
  const result = execution.recordVerification("mobile-task-1", {
    actionId: "action-1", status: "verified", rule: { connected: true }, observationIds: ["observation-1"], checkedAt: times[6]!,
  });
  assert.equal(result.taskStatus, "succeeded");
  assert.equal(result.lastVerification?.status, "verified");
});
