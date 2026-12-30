import assert from "node:assert/strict";
import test from "node:test";

import type {
  DeviceActionRequestV1,
  DeviceCapabilitySnapshotV1,
  DeviceObservationV1,
  DeviceProfileV1,
  DeviceTaskAttemptV1,
  DeviceTaskV1,
} from "@ling-stack/contracts";
import {
  DeviceTaskRemoteProjection,
  RemoteDeviceProjectionError,
  digestRequest,
} from "../dist/index.js";
import { SqliteDeviceSupportStore } from "../dist/storage/sqlite/device-support-store.js";

const now = "2026-07-19T10:00:00.000Z";
const profile: DeviceProfileV1 = {
  device: {
    id: "pc-1",
    ownerScope: "workspace-1",
    displayName: "Lab PC",
    kind: "pc",
    lifecycleStatus: "healthy",
    profileRevision: "profile-1",
    runtimeOwnerId: "daemon-1",
    lastSeenAt: now,
  },
  adapterId: "pc-target-executor",
  adapterVersion: "1.0.0",
  transports: ["local_process"],
  connectionRefs: ["local://lab-pc"],
  transportDeployments: [{ transport: "local_process", mode: "target_executor", pairing: "os_permission", removal: "remove_target_executor" }],
  profileRevision: "profile-1",
  source: "adapter",
};
const capability = {
  id: "pc.observe.network",
  schemaVersion: "1.0",
  semanticVerb: "inspect.network",
  inputSchema: { type: "object" },
  outputSchema: { type: "object" },
  sideEffect: "read_only",
  approvalClass: "allow",
  requiredPermissions: ["pc.read_network"],
  prerequisites: ["pc.executor_reachable"],
  timeoutMs: 10_000,
  responseBytesLimit: 64 * 1024,
  idempotency: "request",
  supportedDeviceKinds: ["pc"],
  supportedTransports: ["local_process"],
} as const;

function fixture() {
  const store = new SqliteDeviceSupportStore();
  store.registerDevice(profile, now);
  const snapshot: DeviceCapabilitySnapshotV1 = {
    snapshotId: "snapshot-1",
    deviceId: profile.device.id,
    adapterId: profile.adapterId,
    adapterVersion: profile.adapterVersion,
    contractMajor: 1,
    connectionRevision: "connection-1",
    capabilities: [capability],
    observedAt: now,
    freshnessUntil: "2026-07-19T10:05:00.000Z",
  };
  store.saveCapabilitySnapshot(snapshot, now);
  const task: DeviceTaskV1 = {
    id: "task-1",
    ownerKind: "daemon",
    ownerId: "daemon-1",
    targetDeviceIds: [profile.device.id],
    status: "succeeded",
    capabilitySnapshotIds: [snapshot.snapshotId],
    createdAt: now,
    updatedAt: now,
  };
  store.createTask(task, now);
  const request: DeviceActionRequestV1 = {
    actionId: "action-1",
    taskId: task.id,
    targetDeviceId: profile.device.id,
    capabilityId: capability.id,
    capabilitySchemaVersion: capability.schemaVersion,
    capabilitySnapshotId: snapshot.snapshotId,
    normalizedInput: {},
    idempotencyKey: "task-1:action-1",
  };
  const attempt: DeviceTaskAttemptV1 = {
    attemptId: "task-1:action-1",
    taskId: task.id,
    actionId: request.actionId,
    ownerKind: "daemon",
    ownerId: "daemon-1",
    targetDeviceId: profile.device.id,
    dispatchIntentAt: now,
    status: "completed",
    receipt: {
      actionId: request.actionId,
      status: "completed",
      startedAt: now,
      finishedAt: now,
      observationIds: ["observation-public", "observation-secret"],
    },
    verification: {
      actionId: request.actionId,
      status: "verified",
      rule: { connected: true },
      observationIds: ["observation-public"],
      checkedAt: now,
    },
  };
  store.createAttempt({ attempt, request, requestDigest: digestRequest(request) }, now);
  const publicObservation: DeviceObservationV1 = {
    id: "observation-public",
    subjectId: profile.device.id,
    source: capability.id,
    value: { connected: true },
    observedAt: now,
    receivedAt: now,
    freshnessUntil: "2026-07-19T10:05:00.000Z",
    quality: "good",
    provenance: [profile.device.id],
    redactionClass: "public",
  };
  const secretObservation: DeviceObservationV1 = {
    ...publicObservation,
    id: "observation-secret",
    value: "should-not-cross-boundary",
    redactionClass: "secret_adjacent",
  };
  store.appendObservation(task.id, publicObservation, now);
  store.appendObservation(task.id, secretObservation, now);
  return { store, task };
}

test("device task projection omits connection refs and sensitive observation values", () => {
  const { store, task } = fixture();
  try {
    const projection = new DeviceTaskRemoteProjection(store, () => now);
    const devices = projection.listDevices("workspace-1");
    assert.equal(devices.devices[0]?.deviceId, "pc-1");
    assert.equal(Object.hasOwn(devices.devices[0]!, "connectionRefs"), false);
    const capabilities = projection.getCapabilities("workspace-1", "pc-1");
    assert.equal(capabilities.snapshotId, "snapshot-1");
    assert.equal(Object.hasOwn(capabilities, "contractMajor"), false);
    const snapshot = projection.getTaskStatus("workspace-1", task.id);
    assert.equal(snapshot.attempts[0]?.verificationStatus, "verified");
    assert.deepEqual(snapshot.observations.find(item => item.id === "observation-public")?.value, { connected: true });
    assert.equal(Object.hasOwn(snapshot.observations.find(item => item.id === "observation-secret")!, "value"), false);
  } finally {
    store.close();
  }
});

test("device task projection fences workspace and missing targets", () => {
  const { store } = fixture();
  try {
    const projection = new DeviceTaskRemoteProjection(store, () => now);
    assert.throws(() => projection.getCapabilities("workspace-other", "pc-1"), (error: unknown) =>
      error instanceof RemoteDeviceProjectionError && error.code === "workspace_not_allowed");
    assert.throws(() => projection.getTaskStatus("workspace-1", "task-missing"), (error: unknown) =>
      error instanceof RemoteDeviceProjectionError && error.code === "missing_target");
  } finally {
    store.close();
  }
});

test("device task projection reconciles in-flight attempts for a reconnecting client", () => {
  const { store } = fixture();
  try {
    const recoveryTask: DeviceTaskV1 = {
      id: "task-recovery",
      ownerKind: "daemon",
      ownerId: "daemon-1",
      targetDeviceIds: [profile.device.id],
      status: "executing",
      capabilitySnapshotIds: ["snapshot-1"],
      createdAt: now,
      updatedAt: now,
    };
    store.createTask(recoveryTask, now);
    const request: DeviceActionRequestV1 = {
      actionId: "action-recovery",
      taskId: recoveryTask.id,
      targetDeviceId: profile.device.id,
      capabilityId: capability.id,
      capabilitySchemaVersion: capability.schemaVersion,
      capabilitySnapshotId: "snapshot-1",
      normalizedInput: {},
      idempotencyKey: "task-recovery:action-recovery",
    };
    store.createAttempt({
      attempt: {
        attemptId: "attempt-recovery",
        taskId: recoveryTask.id,
        actionId: request.actionId,
        ownerKind: "daemon",
        ownerId: "daemon-1",
        targetDeviceId: profile.device.id,
        dispatchIntentAt: now,
        status: "dispatched",
      },
      request,
      requestDigest: digestRequest(request),
    }, now);

    const projection = new DeviceTaskRemoteProjection(store, () => "2026-07-19T10:00:01.000Z");
    const recovered = projection.recoverAfterRestart("workspace-1");
    assert.equal(recovered.length, 1);
    assert.equal(recovered[0]?.taskId, recoveryTask.id);
    assert.equal(recovered[0]?.status, "unknown");
    assert.equal(recovered[0]?.attempts[0]?.status, "unknown");
    assert.deepEqual(projection.recoverAfterRestart("workspace-1"), []);
  } finally {
    store.close();
  }
});

test("device task approval binds the prepared request without changing its digest", () => {
  const { store, task } = fixture();
  try {
    const request = store.getAttemptByIdempotency(task.id, "task-1:action-1")!.request;
    const approval = {
      approvalId: "approval-1",
      taskId: task.id,
      actionId: request.actionId,
      targetDeviceId: request.targetDeviceId,
      capabilitySnapshotId: request.capabilitySnapshotId,
      connectionRevision: "connection-1",
      policyRevision: "device-policy-v1",
      normalizedInputDigest: digestRequest(request),
      expiresAt: "2026-07-19T10:05:00.000Z",
    } as const;
    const approved = store.approveAttempt(task.id, request.actionId, approval, now);
    assert.equal(approved.request.approval?.approvalId, approval.approvalId);
    assert.equal(approved.request.approval?.normalizedInputDigest, digestRequest(request));
    assert.throws(() => store.approveAttempt(task.id, request.actionId, {
      ...approval,
      connectionRevision: "connection-old",
    }, now), /another revision/);
  } finally {
    store.close();
  }
});
