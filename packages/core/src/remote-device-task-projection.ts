import type {
  DeviceObservationV1,
  DeviceProfileV1,
  DeviceTaskAttemptV1,
  DeviceTaskV1,
  RemoteDeviceCapabilitiesSnapshotV1,
  RemoteDeviceListSnapshotV1,
  RemoteDeviceSummaryV1,
  RemoteDeviceTaskSnapshotV1,
} from "@ling-stack/contracts";

import type { SqliteDeviceSupportStore } from "./storage/sqlite/device-support-store.js";

export type RemoteDeviceProjectionErrorCode = "workspace_not_allowed" | "missing_target" | "stale_snapshot";

export class RemoteDeviceProjectionError extends Error {
  constructor(readonly code: RemoteDeviceProjectionErrorCode, message: string) {
    super(message);
    this.name = "RemoteDeviceProjectionError";
  }
}

/**
 * Projects durable device state for a paired client. It never returns connection
 * references, normalized action inputs, approval secrets, or raw sensitive values.
 */
export class DeviceTaskRemoteProjection {
  private readonly now: () => string;

  constructor(
    private readonly store: SqliteDeviceSupportStore,
    now?: () => string,
  ) {
    this.now = now ?? (() => new Date().toISOString());
  }

  listDevices(workspaceId: string): RemoteDeviceListSnapshotV1 {
    const devices = this.store.listDevices()
      .filter(profile => profile.device.ownerScope === workspaceId)
      .map(toRemoteDeviceSummary);
    return { workspaceId, devices, generatedAt: this.now() };
  }

  getCapabilities(workspaceId: string, deviceId: string): RemoteDeviceCapabilitiesSnapshotV1 {
    const profile = this.requireDevice(workspaceId, deviceId);
    const snapshot = this.store.getLatestCapabilitySnapshot(deviceId);
    if (!snapshot) throw new RemoteDeviceProjectionError("stale_snapshot", `No capability snapshot is available for ${deviceId}`);
    if (snapshot.deviceId !== profile.device.id) {
      throw new RemoteDeviceProjectionError("stale_snapshot", `Capability snapshot targets another device: ${deviceId}`);
    }
    const { deviceId: id, snapshotId, adapterId, adapterVersion, connectionRevision, capabilities, observedAt, freshnessUntil } = snapshot;
    return { deviceId: id, snapshotId, adapterId, adapterVersion, connectionRevision, capabilities, observedAt, freshnessUntil };
  }

  getTaskStatus(workspaceId: string, taskId: string): RemoteDeviceTaskSnapshotV1 {
    const task = this.store.getTask(taskId);
    if (!task) throw new RemoteDeviceProjectionError("missing_target", `Unknown device task: ${taskId}`);
    this.assertTaskWorkspace(task, workspaceId);
    return this.projectTask(task);
  }

  /**
   * Reconciles attempts that were in flight when the owning process restarted
   * and returns the affected task snapshots for a reconnecting client.
   */
  recoverAfterRestart(workspaceId: string): readonly RemoteDeviceTaskSnapshotV1[] {
    const attemptIds = this.store.recoverAfterRestart(this.now());
    const taskIds = new Set<string>();
    for (const attemptId of attemptIds) {
      const attempt = this.store.getAttempt(attemptId);
      if (attempt) taskIds.add(attempt.attempt.taskId);
    }
    return [...taskIds].map(taskId => {
      const task = this.store.getTask(taskId);
      if (!task) throw new RemoteDeviceProjectionError("missing_target", `Unknown device task: ${taskId}`);
      this.assertTaskWorkspace(task, workspaceId);
      return this.projectTask(task);
    });
  }

  private projectTask(task: DeviceTaskV1): RemoteDeviceTaskSnapshotV1 {
    const attempts = this.store.listAttempts(task.id).map(record => projectAttempt(record.attempt));
    const observations = this.store.listObservations(task.id).map(projectObservation);
    return {
      taskId: task.id,
      ownerKind: task.ownerKind,
      ownerId: task.ownerId,
      targetDeviceIds: task.targetDeviceIds,
      status: task.status,
      capabilitySnapshotIds: task.capabilitySnapshotIds,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      ...(task.currentActionId ? { currentActionId: task.currentActionId } : {}),
      ...(task.lastVerificationId ? { lastVerificationId: task.lastVerificationId } : {}),
      attempts,
      observations,
      generatedAt: this.now(),
    };
  }

  private requireDevice(workspaceId: string, deviceId: string): DeviceProfileV1 {
    const profile = this.store.getDevice(deviceId);
    if (!profile) throw new RemoteDeviceProjectionError("missing_target", `Unknown device: ${deviceId}`);
    if (profile.device.ownerScope !== workspaceId) {
      throw new RemoteDeviceProjectionError("workspace_not_allowed", `Device is not bound to workspace ${workspaceId}`);
    }
    return profile;
  }

  private assertTaskWorkspace(task: DeviceTaskV1, workspaceId: string): void {
    for (const deviceId of task.targetDeviceIds) this.requireDevice(workspaceId, deviceId);
  }
}

function toRemoteDeviceSummary(profile: DeviceProfileV1): RemoteDeviceSummaryV1 {
  return {
    deviceId: profile.device.id,
    displayName: profile.device.displayName,
    kind: profile.device.kind,
    lifecycleStatus: profile.device.lifecycleStatus,
    adapterId: profile.adapterId,
    adapterVersion: profile.adapterVersion,
    transports: profile.transports,
    profileRevision: profile.profileRevision,
    ...(profile.device.lastSeenAt ? { lastSeenAt: profile.device.lastSeenAt } : {}),
  };
}

function projectAttempt(attempt: DeviceTaskAttemptV1): RemoteDeviceTaskSnapshotV1["attempts"][number] {
  return {
    attemptId: attempt.attemptId,
    actionId: attempt.actionId,
    targetDeviceId: attempt.targetDeviceId,
    ownerKind: attempt.ownerKind,
    ownerId: attempt.ownerId,
    dispatchIntentAt: attempt.dispatchIntentAt,
    status: attempt.status,
    ...(attempt.receipt?.status ? { receiptStatus: attempt.receipt.status } : {}),
    ...(attempt.receipt?.errorCode ? { errorCode: attempt.receipt.errorCode } : {}),
    ...(attempt.verification?.status ? { verificationStatus: attempt.verification.status } : {}),
    observationIds: [
      ...(attempt.receipt?.observationIds ?? []),
      ...(attempt.verification?.observationIds ?? []),
    ],
  };
}

function projectObservation(observation: DeviceObservationV1): RemoteDeviceTaskSnapshotV1["observations"][number] {
  return {
    id: observation.id,
    subjectId: observation.subjectId,
    source: observation.source,
    ...(observation.redactionClass === "public" ? { value: observation.value } : {}),
    observedAt: observation.observedAt,
    receivedAt: observation.receivedAt,
    freshnessUntil: observation.freshnessUntil,
    quality: observation.quality,
    provenance: observation.provenance,
    redactionClass: observation.redactionClass,
  };
}
