import assert from "node:assert/strict";
import test from "node:test";

import type {
  DeviceActionRequestV1,
  DeviceCapabilitySnapshotV1,
  DeviceProfileV1,
  DeviceTaskAttemptV1,
  DeviceTaskV1,
  RemoteDeviceTaskApproveCommandV1,
} from "@ling-stack/contracts";
import {
  SqliteDeviceSupportStore,
  digestRequest,
} from "@ling-stack/core";
import { SqliteDeviceTaskFacade } from "../dist/features/remote-access/sqlite-device-task-facade.js";
import { RemoteAccessError } from "../dist/features/remote-access/errors.js";

const now = "2026-11-29T12:00:00.000Z";

const profile: DeviceProfileV1 = {
  device: {
    id: "pc-remote-1",
    ownerScope: "workspace-1",
    displayName: "Remote PC",
    kind: "pc",
    lifecycleStatus: "healthy",
    profileRevision: "profile-1",
    runtimeOwnerId: "daemon-1",
  },
  adapterId: "pc-target-executor",
  adapterVersion: "1.0.0",
  transports: ["local_process"],
  connectionRefs: ["local://remote-pc"],
  transportDeployments: [{ transport: "local_process", mode: "target_executor", pairing: "os_permission", removal: "remove_target_executor" }],
  profileRevision: "profile-1",
  source: "adapter",
};

const capability = {
  id: "pc.restart_service",
  schemaVersion: "1.0",
  semanticVerb: "repair.service",
  inputSchema: { type: "object" },
  outputSchema: { type: "object" },
  sideEffect: "reversible",
  approvalClass: "ask",
  requiredPermissions: ["pc.service_restart"],
  prerequisites: [],
  timeoutMs: 10_000,
  responseBytesLimit: 1024,
  idempotency: "request",
  supportedDeviceKinds: ["pc"],
  supportedTransports: ["local_process"],
} as const;

function fixture(): { readonly store: SqliteDeviceSupportStore; readonly request: DeviceActionRequestV1 } {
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
    freshnessUntil: "2026-11-29T12:05:00.000Z",
  };
  store.saveCapabilitySnapshot(snapshot, now);
  const task: DeviceTaskV1 = {
    id: "task-remote-1",
    ownerKind: "daemon",
    ownerId: "daemon-1",
    targetDeviceIds: [profile.device.id],
    status: "awaiting_approval",
    capabilitySnapshotIds: [snapshot.snapshotId],
    createdAt: now,
    updatedAt: now,
  };
  store.createTask(task, now);
  const request: DeviceActionRequestV1 = {
    actionId: "action-remote-1",
    taskId: task.id,
    targetDeviceId: profile.device.id,
    capabilityId: capability.id,
    capabilitySchemaVersion: capability.schemaVersion,
    capabilitySnapshotId: snapshot.snapshotId,
    normalizedInput: { service: "network-manager" },
    idempotencyKey: "task-remote-1:action-remote-1",
  };
  const attempt: DeviceTaskAttemptV1 = {
    attemptId: "task-remote-1:action-remote-1",
    taskId: task.id,
    actionId: request.actionId,
    ownerKind: "daemon",
    ownerId: "daemon-1",
    targetDeviceId: profile.device.id,
    dispatchIntentAt: now,
    status: "prepared",
  };
  store.createAttempt({ attempt, request, requestDigest: digestRequest(request) }, now);
  return { store, request };
}

function approvalCommand(request: DeviceActionRequestV1): RemoteDeviceTaskApproveCommandV1 {
  return {
    commandId: "command-approve-1",
    workspaceId: "workspace-1",
    taskId: request.taskId,
    actionId: request.actionId,
    approvalId: "approval-remote-1",
    capabilitySnapshotId: request.capabilitySnapshotId,
    connectionRevision: "connection-1",
    normalizedInputDigest: digestRequest(request),
    approvalExpiresAt: "2026-11-29T12:05:00.000Z",
  };
}

test("SQLite Remote Gateway facade persists exact approval and revocation", () => {
  const { store, request } = fixture();
  try {
    const facade = new SqliteDeviceTaskFacade({ store, now: () => now });
    const approved = facade.approveTask(approvalCommand(request));
    assert.equal(approved.taskId, request.taskId);
    assert.equal(store.getAttempt(request.taskId + ":" + request.actionId)?.request.approval?.approvalId, "approval-remote-1");
    const revoked = facade.revokeTask({ commandId: "command-revoke-1", workspaceId: "workspace-1", taskId: request.taskId, actionId: request.actionId });
    assert.equal(revoked.status, "cancelled");
    assert.equal(store.getAttempt(request.taskId + ":" + request.actionId)?.attempt.status, "cancelled");
  } finally {
    store.close();
  }
});

test("SQLite Remote Gateway facade rejects changed connection revisions", () => {
  const { store, request } = fixture();
  try {
    const facade = new SqliteDeviceTaskFacade({ store, now: () => now });
    assert.throws(() => facade.approveTask({ ...approvalCommand(request), connectionRevision: "connection-old" }), (error: unknown) =>
      error instanceof RemoteAccessError && error.code === "binding_changed");
  } finally {
    store.close();
  }
});
