import assert from "node:assert/strict";
import test from "node:test";

import {
  isDeviceEventEnvelopeV1,
  type MobileDeviceExecutionRecordV1,
  type MobileDeviceJournalEventV1,
} from "@ling-stack/contracts";
import {
  MobileDeviceEventProjectionError,
  projectMobileDeviceJournalEventV1,
} from "../src/device/mobile-device-event-projection.ts";

const binding = {
  transport: "lan" as const,
  protocol: "modbus_tcp" as const,
  endpointRef: "lan://device.example:502",
  connectionRevision: "connection-1",
  protocolProfile: {
    schemaVersion: "1.0" as const,
    host: "device.example",
    port: 502,
    unitId: 7,
    profileRevision: "profile-1",
  },
  requiresOsPermission: false,
  requiresTargetAuthorization: true,
  networkScoped: true,
};

const journalEvent: MobileDeviceJournalEventV1 = {
  sequence: 1,
  kind: "action_receipt",
  at: "2026-11-30T12:00:00.000Z",
  taskStatus: "verifying",
  connectionState: {
    state: "connected",
    connectionRevision: "connection-1",
    changedAt: "2026-11-30T11:59:59.000Z",
  },
  detail: "completed",
  attemptId: "attempt-1",
  observationIds: ["observation-1"],
};

const record: MobileDeviceExecutionRecordV1 = {
  schemaVersion: "1.0",
  taskId: "task-1",
  ownerId: "phone-1",
  targetDeviceId: "device-1",
  taskStatus: "verifying",
  binding,
  connection: journalEvent.connectionState,
  osPermission: "granted",
  targetAuthorization: "granted",
  foreground: "active",
  currentAttempt: {
    attemptId: "attempt-1",
    taskId: "task-1",
    actionId: "action-1",
    ownerKind: "mobile",
    ownerId: "phone-1",
    targetDeviceId: "device-1",
    dispatchIntentAt: "2026-11-30T11:59:58.000Z",
    status: "completed",
  },
  journal: [journalEvent],
  updatedAt: journalEvent.at,
};

const projectionInput = {
  record,
  journalEvent,
  streamId: "mobile-stream-task-1",
  generation: 1,
  receivedAt: "2026-11-30T12:00:00.100Z",
  ownerId: "phone-1",
  targetDeviceId: "device-1",
};

test("Mobile journal projection emits a typed redacted D17 receipt event", () => {
  const event = projectMobileDeviceJournalEventV1(projectionInput);
  assert.equal(isDeviceEventEnvelopeV1(event), true);
  assert.equal(event.kind, "action_receipt");
  assert.equal(event.subjectKind, "attempt");
  assert.equal(event.subjectId, "attempt-1");
  assert.equal(event.redactionClass, "sensitive");
  assert.equal(event.attemptId, "attempt-1");
  assert.equal(JSON.stringify(event).includes(binding.endpointRef), false);
  assert.deepEqual(event.payload, {
    source: "mobile_journal",
    journalKind: "action_receipt",
    taskStatus: "verifying",
    connection: { state: "connected", connectionRevision: "connection-1" },
    detail: "completed",
    observationIds: ["observation-1"],
  });
});

test("Mobile journal projection rejects owner, target, sequence, and time drift", () => {
  assert.throws(
    () => projectMobileDeviceJournalEventV1({ ...projectionInput, ownerId: "other-phone" }),
    (error: unknown) => error instanceof MobileDeviceEventProjectionError && error.code === "owner_mismatch",
  );
  assert.throws(
    () => projectMobileDeviceJournalEventV1({ ...projectionInput, targetDeviceId: "other-device" }),
    (error: unknown) => error instanceof MobileDeviceEventProjectionError && error.code === "target_mismatch",
  );
  assert.throws(
    () => projectMobileDeviceJournalEventV1({
      ...projectionInput,
      journalEvent: { ...journalEvent, sequence: 2 },
    }),
    (error: unknown) => error instanceof MobileDeviceEventProjectionError && error.code === "sequence_mismatch",
  );
  assert.throws(
    () => projectMobileDeviceJournalEventV1({ ...projectionInput, receivedAt: "2026-11-30T11:59:59.000Z" }),
    (error: unknown) => error instanceof MobileDeviceEventProjectionError && error.code === "time_mismatch",
  );
});

test("native output, endpoints and long attempt labels stay out of the redacted event payload", () => {
  const row = {
    ...journalEvent, kind: "reconciliation" as const, attemptId: "untrusted endpoint: " + "x".repeat(250),
    detail: "Authorization: secret", observationIds: ["untrusted endpoint: secret"],
    connectionState: { ...journalEvent.connectionState, redactedDetails: "Authorization: secret" },
  };
  const event = projectMobileDeviceJournalEventV1({
    ...projectionInput, record: { ...record, journal: [row] }, journalEvent: row,
  });
  assert.equal(event.kind, "verification");
  assert.equal(event.redactionClass, "sensitive");
  assert.equal(event.subjectId, event.attemptId);
  assert.ok(isDeviceEventEnvelopeV1(event));
  assert.doesNotMatch(JSON.stringify(event), /untrusted|Authorization|secret|device\.example/u);
  const drift = { ...row, connectionState: { ...row.connectionState, connectionRevision: "other" } };
  assert.throws(() => projectMobileDeviceJournalEventV1({
    ...projectionInput, record: { ...record, journal: [drift] }, journalEvent: drift,
  }), { code: "target_mismatch" });
});
