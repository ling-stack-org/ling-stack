import {
  type DeviceActionResultV1,
  type DeviceTaskAttemptV1,
  type DeviceTaskStatusV1,
  type DeviceVerificationResultV1,
  isMobileDeviceExecutionRecordV1,
  isMobileTransportBindingV1,
  type MobileAuthorizationStateV1,
  type MobileConnectionStateV1,
  type MobileDeviceExecutionRecordV1,
  type MobileDeviceJournalEventV1,
  type MobileTransportBindingV1,
} from "@ling-stack/contracts";

export interface MobileDeviceExecutionJournal {
  read(taskId: string): MobileDeviceExecutionRecordV1 | undefined;
  write(record: MobileDeviceExecutionRecordV1): void;
}

export class InMemoryMobileDeviceExecutionJournal implements MobileDeviceExecutionJournal {
  readonly #records = new Map<string, MobileDeviceExecutionRecordV1>();

  read(taskId: string): MobileDeviceExecutionRecordV1 | undefined {
    return this.#records.get(taskId);
  }

  write(record: MobileDeviceExecutionRecordV1): void {
    this.#records.set(record.taskId, record);
  }
}

export class MobileDeviceExecutionError extends Error {
  constructor(
    readonly code:
      | "invalid_request"
      | "permission_denied"
      | "connection_failed"
      | "device_offline"
      | "target_changed"
      | "unknown_outcome"
      | "invalid_state",
    message: string,
  ) {
    super(message);
    this.name = "MobileDeviceExecutionError";
  }
}

export interface MobileDeviceExecutionOwnerOptions {
  readonly ownerId: string;
  readonly journal?: MobileDeviceExecutionJournal;
  readonly now?: () => string;
}

export interface MobileDeviceTaskInput {
  readonly taskId: string;
  readonly targetDeviceId: string;
  readonly binding: MobileTransportBindingV1;
}

export interface MobileDeviceActionInput {
  readonly attemptId: string;
  readonly actionId: string;
  readonly capabilitySnapshotId: string;
  readonly requiresApproval: boolean;
  readonly approved: boolean;
}

export type MobileUnknownReconciliation = "verified" | "failed" | "unknown";

export class MobileDeviceExecutionOwner {
  readonly ownerId: string;
  readonly journal: MobileDeviceExecutionJournal;
  readonly now: () => string;

  constructor(options: MobileDeviceExecutionOwnerOptions) {
    if (!options.ownerId) throw new MobileDeviceExecutionError("invalid_request", "mobile owner id is required");
    this.ownerId = options.ownerId;
    this.journal = options.journal ?? new InMemoryMobileDeviceExecutionJournal();
    this.now = options.now ?? (() => new Date().toISOString());
  }

  createTask(input: MobileDeviceTaskInput): MobileDeviceExecutionRecordV1 {
    if (!input.taskId || !input.targetDeviceId || !isMobileTransportBindingV1(input.binding)) {
      throw new MobileDeviceExecutionError("invalid_request", "mobile task and transport binding are required");
    }
    if (this.journal.read(input.taskId)) {
      throw new MobileDeviceExecutionError("invalid_request", "mobile task already exists");
    }
    const now = this.now();
    const connection = this.connection("disconnected", input.binding.connectionRevision, now);
    const record: MobileDeviceExecutionRecordV1 = {
      schemaVersion: "1.0",
      taskId: input.taskId,
      ownerId: this.ownerId,
      targetDeviceId: input.targetDeviceId,
      taskStatus: "created",
      binding: input.binding,
      connection,
      osPermission: input.binding.requiresOsPermission ? "required" : "granted",
      targetAuthorization: input.binding.requiresTargetAuthorization ? "required" : "granted",
      foreground: "active",
      eventGeneration: 1,
      journal: [],
      updatedAt: now,
    };
    return this.save(this.append(record, "task_created"));
  }

  restore(taskId: string): MobileDeviceExecutionRecordV1 {
    const record = this.require(taskId);
    if (!isMobileDeviceExecutionRecordV1(record)) {
      throw new MobileDeviceExecutionError("invalid_request", "stored mobile task journal is invalid");
    }
    return record;
  }

  grantOsPermission(taskId: string): MobileDeviceExecutionRecordV1 {
    const record = this.requireForeground(taskId);
    return this.save(this.append({ ...record, osPermission: "granted" }, "permission_changed", "OS permission granted"));
  }

  denyOsPermission(taskId: string): MobileDeviceExecutionRecordV1 {
    const record = this.requireForeground(taskId);
    return this.save(this.append({
      ...record,
      osPermission: "denied",
      connection: this.connection("permission_required", record.binding.connectionRevision, this.now(), "permission_denied"),
    }, "permission_changed", "OS permission denied"));
  }

  authorizeTarget(taskId: string): MobileDeviceExecutionRecordV1 {
    const record = this.requireForeground(taskId);
    return this.save(this.append({ ...record, targetAuthorization: "granted" }, "target_authorization_changed", "target authorization granted"));
  }

  denyTargetAuthorization(taskId: string): MobileDeviceExecutionRecordV1 {
    const record = this.requireForeground(taskId);
    return this.save(this.append({
      ...record,
      targetAuthorization: "denied",
      connection: this.connection("authorization_required", record.binding.connectionRevision, this.now(), "authentication_required"),
    }, "target_authorization_changed", "target authorization denied"));
  }

  connect(taskId: string): MobileDeviceExecutionRecordV1 {
    const record = this.requireForeground(taskId);
    this.assertAuthorized(record);
    const connecting = this.save(this.append({
      ...record,
      connection: this.connection("connecting", record.binding.connectionRevision, this.now()),
    }, "connection_changed", "connection attempt started"));
    return this.save(this.append({
      ...connecting,
      connection: this.connection("connected", connecting.binding.connectionRevision, this.now()),
    }, "connection_changed", "connection established"));
  }

  disconnect(taskId: string, reason = "connection closed"): MobileDeviceExecutionRecordV1 {
    const record = this.require(taskId);
    const nextStatus = record.taskStatus === "executing" || record.taskStatus === "verifying"
      ? "unknown"
      : record.taskStatus;
    const next = {
      ...record,
      taskStatus: nextStatus,
      connection: this.connection("disconnected", record.binding.connectionRevision, this.now(), "connection_failed"),
    } satisfies MobileDeviceExecutionRecordV1;
    return this.save(this.append(next, "connection_changed", reason));
  }

  beginAction(taskId: string, input: MobileDeviceActionInput): MobileDeviceExecutionRecordV1 {
    const record = this.requireForeground(taskId);
    this.assertAuthorized(record);
    if (record.connection.state !== "connected") {
      throw new MobileDeviceExecutionError("device_offline", "mobile task is not connected to its target");
    }
    if (!input.attemptId || !input.actionId || !input.capabilitySnapshotId) {
      throw new MobileDeviceExecutionError("invalid_request", "action identity is required");
    }
    if (input.requiresApproval && !input.approved) {
      throw new MobileDeviceExecutionError("permission_denied", "mobile action requires current approval");
    }
    if (record.currentAttempt && record.currentAttempt.status !== "completed" && record.currentAttempt.status !== "failed" && record.currentAttempt.status !== "cancelled") {
      throw new MobileDeviceExecutionError("invalid_state", "mobile task already has an active attempt");
    }
    const attempt: DeviceTaskAttemptV1 = {
      attemptId: input.attemptId,
      taskId,
      actionId: input.actionId,
      ownerKind: "mobile",
      ownerId: this.ownerId,
      targetDeviceId: record.targetDeviceId,
      dispatchIntentAt: this.now(),
      status: "prepared",
    };
    return this.save(this.append({
      ...record,
      taskStatus: "executing",
      currentAttempt: attempt,
      lastReceipt: undefined,
      lastVerification: undefined,
    }, "dispatch_intent", "dispatch intent recorded", input.attemptId));
  }

  recordReceipt(taskId: string, receipt: DeviceActionResultV1): MobileDeviceExecutionRecordV1 {
    const record = this.require(taskId);
    const attempt = this.requireAttempt(record);
    if (receipt.actionId !== attempt.actionId) {
      throw new MobileDeviceExecutionError("target_changed", "action receipt belongs to another action");
    }
    const attemptStatus: DeviceTaskAttemptV1["status"] = receipt.status === "completed"
      ? "completed"
      : receipt.status === "uncertain" ? "unknown" : receipt.status === "accepted" ? "dispatched" : "failed";
    const taskStatus: DeviceTaskStatusV1 = receipt.status === "completed"
      ? "verifying"
      : receipt.status === "uncertain" ? "unknown" : receipt.status === "accepted" ? "executing" : "failed";
    const nextAttempt = { ...attempt, status: attemptStatus, receipt } satisfies DeviceTaskAttemptV1;
    return this.save(this.append({
      ...record,
      taskStatus,
      currentAttempt: nextAttempt,
      lastReceipt: receipt,
    }, "action_receipt", receipt.status, attempt.attemptId, receipt.observationIds));
  }

  recordVerification(taskId: string, verification: DeviceVerificationResultV1): MobileDeviceExecutionRecordV1 {
    const record = this.require(taskId);
    const attempt = this.requireAttempt(record);
    if (attempt.receipt?.status !== "completed" || verification.actionId !== attempt.actionId) {
      throw new MobileDeviceExecutionError("invalid_state", "verification requires a completed matching action");
    }
    const taskStatus: DeviceTaskStatusV1 = verification.status === "verified" ? "succeeded" : "failed";
    const nextAttempt = { ...attempt, verification } satisfies DeviceTaskAttemptV1;
    return this.save(this.append({
      ...record,
      taskStatus,
      currentAttempt: nextAttempt,
      lastVerification: verification,
    }, "verification", verification.status, attempt.attemptId, verification.observationIds));
  }

  suspend(taskId: string, reason = "application suspended"): MobileDeviceExecutionRecordV1 {
    const record = this.require(taskId);
    const hasUncertainWork = record.taskStatus === "executing" || record.taskStatus === "verifying";
    const next = {
      ...record,
      foreground: "suspended",
      taskStatus: hasUncertainWork ? "unknown" : record.taskStatus,
      connection: this.connection("offline", record.binding.connectionRevision, this.now(), "device_offline"),
    } satisfies MobileDeviceExecutionRecordV1;
    return this.save(this.append(next, "app_suspended", reason, record.currentAttempt?.attemptId));
  }

  resume(taskId: string): MobileDeviceExecutionRecordV1 {
    const record = this.require(taskId);
    const next = {
      ...record,
      foreground: "active",
      connection: this.connection("disconnected", record.binding.connectionRevision, this.now()),
    } satisfies MobileDeviceExecutionRecordV1;
    return this.save(this.append(next, "app_resumed", "foreground authorization restored", record.currentAttempt?.attemptId));
  }

  reconcileUnknown(taskId: string, outcome: MobileUnknownReconciliation, observationIds: readonly string[] = []): MobileDeviceExecutionRecordV1 {
    const record = this.require(taskId);
    if (record.taskStatus !== "unknown") {
      throw new MobileDeviceExecutionError("invalid_state", "only an unknown mobile task can be reconciled");
    }
    const nextStatus: DeviceTaskStatusV1 = outcome === "verified" ? "succeeded" : outcome === "failed" ? "failed" : "unknown";
    const nextAttempt = record.currentAttempt && outcome !== "unknown"
      ? { ...record.currentAttempt, status: outcome === "verified" ? "completed" : "failed" } satisfies DeviceTaskAttemptV1
      : record.currentAttempt;
    return this.save(this.append({
      ...record,
      taskStatus: nextStatus,
      currentAttempt: nextAttempt,
    }, "reconciliation", outcome, record.currentAttempt?.attemptId, observationIds));
  }

  private require(taskId: string): MobileDeviceExecutionRecordV1 {
    const record = this.journal.read(taskId);
    if (!record) throw new MobileDeviceExecutionError("invalid_request", `mobile task ${taskId} is not registered`);
    return record;
  }

  private requireForeground(taskId: string): MobileDeviceExecutionRecordV1 {
    const record = this.require(taskId);
    if (record.foreground !== "active") {
      throw new MobileDeviceExecutionError("permission_denied", "mobile task requires foreground authorization");
    }
    return record;
  }

  private assertAuthorized(record: MobileDeviceExecutionRecordV1): void {
    if (record.osPermission === "denied" || record.targetAuthorization === "denied") {
      throw new MobileDeviceExecutionError("permission_denied", "mobile target authorization is denied");
    }
    if (record.osPermission === "required" || record.targetAuthorization === "required") {
      throw new MobileDeviceExecutionError("permission_denied", "mobile target authorization is incomplete");
    }
  }

  private requireAttempt(record: MobileDeviceExecutionRecordV1): DeviceTaskAttemptV1 {
    if (!record.currentAttempt) throw new MobileDeviceExecutionError("invalid_state", "mobile task has no active attempt");
    return record.currentAttempt;
  }

  private connection(
    state: MobileConnectionStateV1["state"],
    connectionRevision: string,
    changedAt: string,
    errorCode?: MobileConnectionStateV1["errorCode"],
  ): MobileConnectionStateV1 {
    return {
      state,
      connectionRevision,
      changedAt,
      ...(errorCode ? { errorCode } : {}),
    };
  }

  private append(
    record: MobileDeviceExecutionRecordV1,
    kind: MobileDeviceJournalEventV1["kind"],
    detail?: string,
    attemptId?: string,
    observationIds?: readonly string[],
  ): MobileDeviceExecutionRecordV1 {
    const event: MobileDeviceJournalEventV1 = {
      sequence: record.journal.length + 1,
      kind,
      at: this.now(),
      taskStatus: record.taskStatus,
      connectionState: record.connection,
      ...(detail ? { detail: detail.slice(0, 1_024) } : {}),
      ...(attemptId ? { attemptId } : {}),
      ...(observationIds && observationIds.length > 0 ? { observationIds: [...observationIds] } : {}),
    };
    return {
      ...record,
      journal: [...record.journal, event],
      updatedAt: event.at,
    };
  }

  private save(record: MobileDeviceExecutionRecordV1): MobileDeviceExecutionRecordV1 {
    if (!isMobileDeviceExecutionRecordV1(record)) {
      throw new MobileDeviceExecutionError("invalid_request", "mobile execution record is invalid");
    }
    this.journal.write(record);
    return record;
  }
}
