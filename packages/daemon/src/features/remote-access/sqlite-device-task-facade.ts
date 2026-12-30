import {
  DeviceTaskRemoteProjection,
  digestRequest,
  type SqliteDeviceSupportStore,
} from "@ling-stack/core";
import type {
  RemoteDeviceCapabilitiesCommandV1,
  RemoteDeviceCapabilitiesSnapshotV1,
  RemoteDeviceListCommandV1,
  RemoteDeviceListSnapshotV1,
  RemoteDeviceTaskApproveCommandV1,
  RemoteDeviceTaskRevokeCommandV1,
  RemoteDeviceTaskSnapshotV1,
  RemoteDeviceTaskStatusCommandV1,
} from "@ling-stack/contracts";
import { RemoteAccessError } from "./errors.js";
import type { RemoteDeviceTaskFacade } from "./device-task-facade.js";

const DEFAULT_DEVICE_POLICY_REVISION = "device-policy-v1";

export interface SqliteDeviceTaskFacadeOptions {
  readonly store: SqliteDeviceSupportStore;
  readonly policyRevision?: string;
  readonly now?: () => string;
}

/** Connects the daemon's durable device journal to the authenticated Gateway projection. */
export class SqliteDeviceTaskFacade implements RemoteDeviceTaskFacade {
  readonly projection: DeviceTaskRemoteProjection;
  readonly store: SqliteDeviceSupportStore;
  readonly policyRevision: string;
  readonly now: () => string;

  constructor(options: SqliteDeviceTaskFacadeOptions) {
    this.store = options.store;
    this.projection = new DeviceTaskRemoteProjection(options.store, options.now);
    this.policyRevision = options.policyRevision ?? DEFAULT_DEVICE_POLICY_REVISION;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  listDevices(command: RemoteDeviceListCommandV1): RemoteDeviceListSnapshotV1 {
    return this.withProjectionErrors(() => this.projection.listDevices(command.workspaceId));
  }

  getCapabilities(command: RemoteDeviceCapabilitiesCommandV1): RemoteDeviceCapabilitiesSnapshotV1 {
    return this.withProjectionErrors(() => this.projection.getCapabilities(command.workspaceId, command.deviceId));
  }

  getTaskStatus(command: RemoteDeviceTaskStatusCommandV1): RemoteDeviceTaskSnapshotV1 {
    return this.withProjectionErrors(() => this.projection.getTaskStatus(command.workspaceId, command.taskId));
  }

  approveTask(command: RemoteDeviceTaskApproveCommandV1): RemoteDeviceTaskSnapshotV1 {
    const current = this.getTaskStatus(command);
    const record = this.store.getActiveAttempt(command.taskId);
    if (!record) {
      throw new RemoteAccessError("pc_unavailable", `No prepared device action exists for task ${command.taskId}`);
    }
    if (!["planning", "awaiting_approval", "partial", "unknown"].includes(current.status)) {
      throw new RemoteAccessError("binding_changed", `Device task ${command.taskId} is not awaiting an approval`);
    }
    if (record.attempt.actionId !== command.actionId) {
      throw new RemoteAccessError("binding_changed", "The requested action is no longer the active device action");
    }
    const existingApproval = record.request.approval;
    if (existingApproval) {
      if (existingApproval.approvalId !== command.approvalId
        || existingApproval.capabilitySnapshotId !== command.capabilitySnapshotId
        || existingApproval.connectionRevision !== command.connectionRevision
        || existingApproval.normalizedInputDigest !== command.normalizedInputDigest
        || existingApproval.expiresAt !== command.approvalExpiresAt) {
        throw new RemoteAccessError("binding_changed", "The device action already has another approval binding");
      }
      if (Date.parse(existingApproval.expiresAt) <= Date.parse(this.now())) {
        throw new RemoteAccessError("command_expired", "The device approval has expired");
      }
      return current;
    }
    if (digestRequest(record.request) !== command.normalizedInputDigest) {
      throw new RemoteAccessError("binding_changed", "The approval input digest does not match the prepared action");
    }
    if (this.store.getConnectionRevision(record.request.targetDeviceId) !== command.connectionRevision) {
      throw new RemoteAccessError("binding_changed", "The device connection revision changed");
    }
    if (Date.parse(command.approvalExpiresAt) <= Date.parse(this.now())) {
      throw new RemoteAccessError("command_expired", "The device approval has expired");
    }
    this.store.approveAttempt(command.taskId, command.actionId, {
      approvalId: command.approvalId,
      taskId: command.taskId,
      actionId: command.actionId,
      targetDeviceId: record.request.targetDeviceId,
      capabilitySnapshotId: command.capabilitySnapshotId,
      connectionRevision: command.connectionRevision,
      policyRevision: this.policyRevision,
      normalizedInputDigest: command.normalizedInputDigest,
      expiresAt: command.approvalExpiresAt,
    }, this.now());
    return this.getTaskStatus(command);
  }

  revokeTask(command: RemoteDeviceTaskRevokeCommandV1): RemoteDeviceTaskSnapshotV1 {
    const current = this.getTaskStatus(command);
    const record = this.store.getActiveAttempt(command.taskId);
    if (!record) {
      if (isTerminal(current.status)) return current;
      this.store.transitionTask(command.taskId, "cancelled", {}, this.now());
      return this.getTaskStatus(command);
    }
    if (command.actionId !== undefined && record.attempt.actionId !== command.actionId) {
      throw new RemoteAccessError("binding_changed", "The requested action is no longer the active device action");
    }
    if (record.attempt.status === "prepared") {
      this.store.updateAttempt(record.attempt.attemptId, { status: "cancelled" }, this.now());
      this.store.releaseTargetLease(record.attempt.targetDeviceId, command.taskId);
      if (!isTerminal(current.status)) this.store.transitionTask(command.taskId, "cancelled", {}, this.now());
    } else if (record.attempt.status === "dispatched" || record.attempt.status === "unknown") {
      this.store.updateAttempt(record.attempt.attemptId, { status: "unknown" }, this.now());
      this.store.releaseTargetLease(record.attempt.targetDeviceId, command.taskId);
      if (current.status !== "unknown") this.store.transitionTask(command.taskId, "unknown", {}, this.now());
    }
    return this.getTaskStatus(command);
  }

  recoverAfterRestart(): readonly string[] {
    return this.store.recoverAfterRestart(this.now());
  }

  private withProjectionErrors<T>(read: () => T): T {
    try {
      return read();
    } catch (error) {
      if (error instanceof Error && "code" in error) {
        const code = (error as { readonly code?: unknown }).code;
        if (code === "workspace_not_allowed") {
          throw new RemoteAccessError("workspace_not_allowed", error.message);
        }
      }
      throw error;
    }
  }
}

function isTerminal(status: RemoteDeviceTaskSnapshotV1["status"]): boolean {
  return status === "succeeded" || status === "failed" || status === "cancelled";
}
