import assert from "node:assert/strict";
import test from "node:test";

import { projectMobileExecutionReceiptMessageV1, projectMobileExecutionReceiptV1, MobileDeviceCollaborationProjectionError } from "../src/device/mobile-device-collaboration.ts";

const collaboration = {
  schemaVersion: "1.0" as const,
  collaborationId: "collaboration-1",
  state: "running" as const,
  task: {
    taskId: "task-1",
    mobileOwnerId: "mobile-1",
    targetDeviceId: "device-1",
    targetConnectionRevision: "connection-1",
    mobileJournalRevision: 1,
  },
  pcId: "pc-1",
  mobileId: "mobile-1",
  lastMobileRevision: 1,
  lastPcSequence: 0,
  updatedAt: "2026-12-02T12:00:00.000Z",
};

const record = {
  schemaVersion: "1.0" as const,
  taskId: "task-1",
  ownerId: "mobile-1",
  targetDeviceId: "device-1",
  taskStatus: "succeeded" as const,
  binding: {
    transport: "ble_gatt" as const,
    protocol: "ble_gatt" as const,
    endpointRef: "ble://peripheral-1",
    connectionRevision: "connection-1",
    protocolProfile: {
      schemaVersion: "1.0" as const,
      peripheralId: "peripheral-1",
      serviceUuid: "180d",
      readCharacteristicUuid: "2a37",
      writeCharacteristicUuid: "2a39",
      writeWithResponse: true,
      maxWriteBytes: 20,
      profileRevision: "profile-1",
    },
    requiresOsPermission: true,
    requiresTargetAuthorization: true,
    networkScoped: false,
  },
  connection: { state: "connected" as const, connectionRevision: "connection-1", changedAt: "2026-12-02T12:00:00.000Z" },
  osPermission: "granted" as const,
  targetAuthorization: "granted" as const,
  foreground: "active" as const,
  currentAttempt: {
    attemptId: "attempt-1",
    taskId: "task-1",
    actionId: "action-1",
    ownerKind: "mobile" as const,
    ownerId: "mobile-1",
    targetDeviceId: "device-1",
    dispatchIntentAt: "2026-12-02T12:00:00.000Z",
    status: "completed" as const,
  },
  lastReceipt: {
    actionId: "action-1",
    status: "completed" as const,
    startedAt: "2026-12-02T12:00:00.000Z",
    finishedAt: "2026-12-02T12:00:01.000Z",
    observationIds: ["observation-1"],
  },
  lastVerification: {
    actionId: "action-1",
    status: "verified" as const,
    rule: null,
    observationIds: ["verification-1"],
    checkedAt: "2026-12-02T12:00:02.000Z",
  },
  journal: [{
    sequence: 4,
    kind: "verification" as const,
    at: "2026-12-02T12:00:02.000Z",
    taskStatus: "succeeded" as const,
    connectionState: { state: "connected" as const, connectionRevision: "connection-1", changedAt: "2026-12-02T12:00:02.000Z" },
  }],
  updatedAt: "2026-12-02T12:00:02.000Z",
};

test("Mobile execution projects a verified receipt with target and journal revision", () => {
  assert.deepEqual(projectMobileExecutionReceiptV1({ record, collaboration }), {
    taskId: "task-1",
    attemptId: "attempt-1",
    actionId: "action-1",
    status: "succeeded",
    mobileJournalRevision: 4,
    observedAt: "2026-12-02T12:00:02.000Z",
    verificationRef: "verification-1",
  });
  assert.deepEqual(projectMobileExecutionReceiptMessageV1({ record, collaboration, messageId: "message-1", sequence: 1, createdAt: "2026-12-02T12:00:02.000Z" })?.payload, {
    taskId: "task-1",
    attemptId: "attempt-1",
    actionId: "action-1",
    status: "succeeded",
    mobileJournalRevision: 4,
    observedAt: "2026-12-02T12:00:02.000Z",
    verificationRef: "verification-1",
  });
});

test("Mobile collaboration projection rejects a changed target", () => {
  assert.throws(
    () => projectMobileExecutionReceiptV1({ record, collaboration: { ...collaboration, task: { ...collaboration.task, targetConnectionRevision: "connection-2" } } }),
    (error: unknown) => error instanceof MobileDeviceCollaborationProjectionError && error.code === "target_changed",
  );
});

test("Mobile collaboration projection rejects a stale target authorization revision", () => {
  const authorizedRecord = { ...record, binding: { ...record.binding, targetAuthorizationRevision: "authorization:2" } };
  assert.throws(
    () => projectMobileExecutionReceiptV1({ record: authorizedRecord, collaboration: {
      ...collaboration, task: { ...collaboration.task, mobileAuthorizationRevision: "authorization:1" },
    } }),
    (error: unknown) => error instanceof MobileDeviceCollaborationProjectionError && error.code === "target_changed",
  );
});
