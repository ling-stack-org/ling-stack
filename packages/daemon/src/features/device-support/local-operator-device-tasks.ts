import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { DeviceActionRequestV1, DeviceApprovalBindingV1, DeviceCapabilitySnapshotV1 } from "@ling-stack/contracts";
import { DeviceCapabilityBroker, digestRequest, type DeviceAdapter, type DeviceSupportStoreAttemptRecord } from "@ling-stack/core";
import { HttpError } from "../../errors.js";

export interface LocalOperatorTaskInput {
  readonly requestId: string;
  readonly deviceId: string;
  readonly connectionRevision: string;
  readonly capabilityId: string;
  readonly normalizedInput: DeviceActionRequestV1["normalizedInput"];
  readonly expectedVerification?: DeviceActionRequestV1["expectedVerification"];
  readonly recoveryPlan?: DeviceActionRequestV1["recoveryPlan"];
  readonly readOnly: boolean;
}

type Approval = Pick<DeviceApprovalBindingV1, "normalizedInputDigest" | "capabilitySnapshotId" | "connectionRevision">;
const approvalKeys = ["normalizedInputDigest", "capabilitySnapshotId", "connectionRevision"] as const;

/** Persists an operator's exact action and approval in an adapter-specific local scope. */
export class LocalOperatorDeviceTasks {
  constructor(
    private readonly broker: DeviceCapabilityBroker,
    private readonly scope: string,
    private readonly prefix: string,
    private readonly label = "Device",
  ) {}

  async discover(adapter: DeviceAdapter, connectionRef: string) {
    const profile = await adapter.discover({ connectionRef, ownerId: this.scope });
    const { store } = this.broker;
    const deviceId = profile.device.id;
    const currentSnapshot = () => {
      const current = store.getDevice(deviceId);
      if (current?.device.lifecycleStatus === "revoked" || current?.device.lifecycleStatus === "retired") {
        throw new HttpError(409, "device_revoked", "Operator discovery cannot re-enroll this device.");
      }
      const snapshot = store.getLatestCapabilitySnapshot(deviceId);
      if (current?.device.ownerScope === this.scope && current.profileRevision === profile.profileRevision
        && snapshot?.connectionRevision === profile.profileRevision && this.snapshotIsCurrent(snapshot, deviceId)) {
        return snapshot;
      }
      return undefined;
    };
    const previous = currentSnapshot();
    if (previous) return { profile, snapshot: previous };
    const candidate = await adapter.getCapabilities({ profile, connectionRevision: profile.profileRevision });
    const snapshot = this.transaction(() => {
      const concurrent = currentSnapshot();
      if (concurrent) return concurrent;
      this.broker.registerDevice(adapter.manifest.adapterId, profile);
      store.saveCapabilitySnapshot(candidate, this.broker.now());
      return candidate;
    });
    return { profile, snapshot };
  }

  prepare(input: LocalOperatorTaskInput) {
    const {
      requestId,
      deviceId,
      connectionRevision,
      capabilityId,
      normalizedInput,
      expectedVerification,
      recoveryPlan,
    } = input;
    const taskId =
      this.prefix +
      ":" +
      createHash("sha256")
        .update(JSON.stringify([deviceId, requestId]))
        .digest("hex");
    const idempotencyKey = JSON.stringify([requestId, connectionRevision]);
    const store = this.broker.store;
    const now = this.broker.now();
    this.transaction(() => {
      const prior = store.getAttempt(taskId);
      const contents = {
        targetDeviceId: deviceId,
        capabilityId,
        normalizedInput,
        expectedVerification,
        recoveryPlan,
      };
      if (prior) {
        if (
          store.getTask(taskId)?.ownerId !== this.scope ||
          prior.request.idempotencyKey !== idempotencyKey ||
          prior.requestDigest !== digestRequest({ ...prior.request, ...contents })
        ) {
          throw new HttpError(409, "task_conflict", "The request ID is already bound to another operation.");
        }
        return;
      }
      const snapshot = store.getLatestCapabilitySnapshot(deviceId);
      const capability = snapshot?.capabilities.find((c) => c.id === capabilityId);
      if (
        !this.snapshotIsCurrent(snapshot, deviceId) ||
        snapshot.connectionRevision !== connectionRevision ||
        !capability
      ) {
        throw new HttpError(409, "stale_snapshot", `Discover the current ${this.label} capabilities first.`);
      }
      if (input.readOnly && (capability.sideEffect !== "read_only" || capability.approvalClass !== "allow")) {
        throw new HttpError(409, "approval_required", "This capability requires an explicit operator approval.");
      }
      const request: DeviceActionRequestV1 = {
        taskId,
        actionId: taskId,
        ...contents,
        capabilitySchemaVersion: capability.schemaVersion,
        capabilitySnapshotId: snapshot.snapshotId,
        idempotencyKey,
      };
      const digest = digestRequest(request);
      this.broker.createTask({
        id: taskId,
        ownerKind: "daemon",
        ownerId: this.scope,
        targetDeviceIds: [deviceId],
        capabilitySnapshotIds: [snapshot.snapshotId],
        status: "awaiting_approval",
        createdAt: now,
        updatedAt: now,
        currentActionId: taskId,
      });
      store.createAttempt(
        {
          attempt: {
            attemptId: taskId,
            taskId,
            actionId: taskId,
            ownerKind: "daemon",
            ownerId: this.scope,
            targetDeviceId: deviceId,
            dispatchIntentAt: now,
            status: "prepared",
          },
          request,
          requestDigest: digest,
        },
        now,
      );
      if (input.readOnly) {
        this.saveApproval(
          taskId,
          deviceId,
          {
            normalizedInputDigest: digest,
            capabilitySnapshotId: snapshot.snapshotId,
            connectionRevision,
          },
          snapshot.freshnessUntil,
        );
      }
    });
    return this.get(taskId, deviceId);
  }

  get(taskId: string, deviceId?: string) {
    const { task, record } = this.read(taskId, deviceId);
    return {
      taskId,
      status: task.status,
      capabilityId: record.request.capabilityId,
      input: record.request.normalizedInput,
      approval: this.pendingApproval(record),
      receipt: record.attempt.receipt,
      verification: record.attempt.verification,
      observations: this.broker.store.listObservations(taskId),
    };
  }

  approve(taskId: string, body: unknown, deviceId?: string) {
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).length !== approvalKeys.length ||
      !approvalKeys.every((k) => Object.hasOwn(body, k))
    ) {
      throw new HttpError(400, "invalid_request", `Invalid ${this.label} request fields.`);
    }
    const binding = body as Record<keyof Approval, unknown>;
    this.transaction(() => {
      const { record } = this.read(taskId, deviceId);
      const previous = record.request.approval;
      if (previous && approvalKeys.every((key) => previous[key] === binding[key])) return;
      const pending = this.pendingApproval(record);
      if (!pending || !approvalKeys.every((key) => pending[key] === binding[key])) {
        throw new HttpError(409, "approval_changed", `A matching current ${this.label} approval is required.`);
      }
      const snapshot = this.broker.store.getCapabilitySnapshot(pending.capabilitySnapshotId)!;
      this.saveApproval(taskId, record.request.targetDeviceId, pending, snapshot.freshnessUntil);
    });
    return this.get(taskId, deviceId);
  }

  permits(request: DeviceActionRequestV1, phase: "execute" | "verify"): boolean {
    const owned = this.lookup(request.taskId, request.targetDeviceId);
    if (!owned) return false;
    const { task, record } = owned;
    const { attempt } = record;
    const phaseMatches =
      phase === "execute"
        ? task.status === "executing" && attempt.status === "dispatched"
        : task.status === "verifying" &&
          attempt.status === "completed" &&
          attempt.receipt?.status === "completed" &&
          attempt.receipt.actionId === request.actionId;
    const grant = record.request.approval;
    if (
      !phaseMatches ||
      !grant ||
      !isDeepStrictEqual(grant, request.approval) ||
      record.requestDigest !== digestRequest(request) ||
      grant.normalizedInputDigest !== record.requestDigest ||
      grant.policyRevision !== this.broker.policyRevision ||
      Date.parse(grant.expiresAt) <= Date.parse(this.broker.now())
    )
      return false;
    const snapshot = this.broker.store.getCapabilitySnapshot(request.capabilitySnapshotId);
    return (
      this.snapshotIsCurrent(snapshot, request.targetDeviceId) &&
      snapshot.connectionRevision === grant.connectionRevision
    );
  }

  private lookup(taskId: string, deviceId?: string) {
    if (!taskId.startsWith(this.prefix + ":")) return undefined;
    const store = this.broker.store;
    const task = store.getTask(taskId);
    const record = store.getAttempt(taskId);
    if (
      !task ||
      !record ||
      task.ownerId !== this.scope ||
      task.ownerKind !== "daemon" ||
      record.attempt.ownerId !== this.scope ||
      record.attempt.taskId !== taskId ||
      !task.targetDeviceIds.includes(record.request.targetDeviceId) ||
      (deviceId !== undefined && deviceId !== record.request.targetDeviceId)
    )
      return undefined;
    return { task, record };
  }

  private read(taskId: string, deviceId?: string) {
    const found = this.lookup(taskId, deviceId);
    if (!found) throw new HttpError(404, "missing_task", `${this.label} task is unavailable.`);
    return found;
  }

  private snapshotIsCurrent(
    snapshot: DeviceCapabilitySnapshotV1 | undefined,
    deviceId: string,
  ): snapshot is DeviceCapabilitySnapshotV1 {
    if (
      !snapshot ||
      snapshot.deviceId !== deviceId ||
      Date.parse(snapshot.freshnessUntil) <= Date.parse(this.broker.now())
    )
      return false;
    const store = this.broker.store;
    const profile = store.getDevice(deviceId);
    return (
      profile?.device.ownerScope === this.scope &&
      !["revoked", "retired", "offline"].includes(profile.device.lifecycleStatus) &&
      store.getConnectionRevision(deviceId) === snapshot.connectionRevision
    );
  }

  private pendingApproval(record: DeviceSupportStoreAttemptRecord): Approval | undefined {
    if (record.attempt.status !== "prepared" || record.request.approval) return undefined;
    const snapshot = this.broker.store.getCapabilitySnapshot(record.request.capabilitySnapshotId);
    if (!this.snapshotIsCurrent(snapshot, record.request.targetDeviceId)) return undefined;
    return {
      normalizedInputDigest: record.requestDigest,
      capabilitySnapshotId: snapshot.snapshotId,
      connectionRevision: snapshot.connectionRevision,
    };
  }

  private saveApproval(taskId: string, deviceId: string, binding: Approval, expiresAt: string) {
    this.broker.store.approveAttempt(
      taskId,
      taskId,
      {
        ...binding,
        approvalId: taskId,
        taskId,
        actionId: taskId,
        targetDeviceId: deviceId,
        policyRevision: this.broker.policyRevision,
        expiresAt,
      },
      this.broker.now(),
    );
  }

  private transaction<T>(write: () => T): T {
    const db = this.broker.store.database;
    db.exec("BEGIN IMMEDIATE");
    try {
      const value = write();
      db.exec("COMMIT");
      return value;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}
