import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  type DeviceActionRequestV1,
  type DeviceActionResultV1,
  type DeviceCapabilitySnapshotV1,
  type DeviceApprovalBindingV1,
  type DeviceObservationV1,
  type DeviceProfileV1,
  type DeviceTaskAttemptV1,
  type DeviceTaskStatusV1,
  type DeviceTaskV1,
  type DeviceTargetRecoveryTimerLeaseV1,
  type DeviceVerificationResultV1,
  isDeviceActionRequestV1,
  isDeviceActionResultV1,
  isDeviceCapabilitySnapshotV1,
  isDeviceApprovalBindingV1,
  isDeviceObservationV1,
  isDeviceProfileV1,
  isDeviceTaskAttemptV1,
  isDeviceTaskV1,
  isDeviceVerificationResultV1,
  isDeviceTargetRecoveryTimerLeaseV1,
} from "@ling-stack/contracts";

import type { DeviceSupportStoreAttemptRecord } from "../../device-support.js";

export interface DeviceSupportStoreOptions {
  readonly databasePath?: string;
}

export interface DeviceTaskPatch {
  readonly currentActionId?: string;
  readonly lastVerificationId?: string;
}

export interface DeviceTaskEvent {
  readonly sequence: number;
  readonly taskId: string;
  readonly type: string;
  readonly body: Record<string, unknown>;
  readonly createdAt: string;
}

export interface DeviceAttemptPatch {
  readonly status?: DeviceTaskAttemptV1["status"];
  readonly receipt?: DeviceActionResultV1;
  readonly verification?: DeviceVerificationResultV1;
}

export class SqliteDeviceSupportStore {
  readonly database: DatabaseSync;

  constructor(options: DeviceSupportStoreOptions = {}) {
    const path = options.databasePath ?? ":memory:";
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.database = new DatabaseSync(path);
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.applySchema();
  }

  registerDevice(profile: DeviceProfileV1, now: string): void {
    assertValid(isDeviceProfileV1(profile), "device profile");
    this.database.prepare(`
      INSERT INTO device_registry (
        device_id, adapter_id, adapter_version, lifecycle_status, connection_revision,
        profile_json, capability_snapshot_json, registered_at, updated_at, revoked_at
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL)
      ON CONFLICT(device_id) DO UPDATE SET
        adapter_id = excluded.adapter_id,
        adapter_version = excluded.adapter_version,
        lifecycle_status = excluded.lifecycle_status,
        connection_revision = excluded.connection_revision,
        profile_json = excluded.profile_json,
        updated_at = excluded.updated_at,
        revoked_at = NULL
    `).run(
      profile.device.id,
      profile.adapterId,
      profile.adapterVersion,
      profile.device.lifecycleStatus,
      profile.device.profileRevision,
      JSON.stringify(profile),
      now,
      now,
    );
  }

  getDevice(deviceId: string): DeviceProfileV1 | undefined {
    const row = this.database.prepare("SELECT profile_json,lifecycle_status FROM device_registry WHERE device_id=?").get(deviceId) as Row | undefined;
    if (!row) return undefined;
    const profile = parseJson<DeviceProfileV1>(row.profile_json, isDeviceProfileV1, "device profile");
    if (profile.device.lifecycleStatus === row.lifecycle_status) return profile;
    return { ...profile, device: { ...profile.device, lifecycleStatus: readString(row, "lifecycle_status") as DeviceProfileV1["device"]["lifecycleStatus"] } };
  }

  listDevices(): readonly DeviceProfileV1[] {
    return (this.database.prepare("SELECT device_id FROM device_registry ORDER BY device_id").all() as Row[])
      .map(row => this.getDevice(readString(row, "device_id")))
      .filter((profile): profile is DeviceProfileV1 => profile !== undefined);
  }

  getConnectionRevision(deviceId: string): string | undefined {
    const row = this.database.prepare("SELECT connection_revision FROM device_registry WHERE device_id=?")
      .get(deviceId) as Row | undefined;
    return row ? readString(row, "connection_revision") : undefined;
  }

  revokeDevice(deviceId: string, now: string): DeviceProfileV1 {
    const profile = this.requireDevice(deviceId);
    const revoked = { ...profile, device: { ...profile.device, lifecycleStatus: "revoked" as const, lastSeenAt: now } };
    this.database.prepare("UPDATE device_registry SET lifecycle_status='revoked', profile_json=?, revoked_at=?, updated_at=? WHERE device_id=?")
      .run(JSON.stringify(revoked), now, now, deviceId);
    return revoked;
  }

  saveCapabilitySnapshot(snapshot: DeviceCapabilitySnapshotV1, now: string): void {
    assertValid(isDeviceCapabilitySnapshotV1(snapshot), "capability snapshot");
    if (!this.getDevice(snapshot.deviceId)) throw new Error(`Unknown device: ${snapshot.deviceId}`);
    this.database.prepare(`
      UPDATE device_registry
      SET connection_revision=?, capability_snapshot_json=?, lifecycle_status='healthy', updated_at=?
      WHERE device_id=?
    `).run(snapshot.connectionRevision, JSON.stringify(snapshot), now, snapshot.deviceId);
  }

  getCapabilitySnapshot(snapshotId: string): DeviceCapabilitySnapshotV1 | undefined {
    const row = this.database.prepare("SELECT capability_snapshot_json FROM device_registry WHERE json_extract(capability_snapshot_json,'$.snapshotId')=?")
      .get(snapshotId) as Row | undefined;
    if (!row || row.capability_snapshot_json === null) return undefined;
    return parseJson<DeviceCapabilitySnapshotV1>(row.capability_snapshot_json, isDeviceCapabilitySnapshotV1, "capability snapshot");
  }

  getLatestCapabilitySnapshot(deviceId: string): DeviceCapabilitySnapshotV1 | undefined {
    const row = this.database.prepare("SELECT capability_snapshot_json FROM device_registry WHERE device_id=?")
      .get(deviceId) as Row | undefined;
    if (!row || row.capability_snapshot_json === null) return undefined;
    return parseJson<DeviceCapabilitySnapshotV1>(row.capability_snapshot_json, isDeviceCapabilitySnapshotV1, "capability snapshot");
  }

  createTask(task: DeviceTaskV1, now: string): DeviceTaskV1 {
    assertValid(isDeviceTaskV1(task), "device task");
    if (this.database.prepare("SELECT 1 FROM device_tasks WHERE task_id=?").get(task.id)) {
      throw new Error(`Device task already exists: ${task.id}`);
    }
    this.database.prepare("INSERT INTO device_tasks(task_id,revision,status,task_json,created_at,updated_at) VALUES(?,?,?,?,?,?)")
      .run(task.id, 0, task.status, JSON.stringify(task), task.createdAt, now);
    this.appendEvent(task.id, "task_created", { task });
    return task;
  }

  getTask(taskId: string): DeviceTaskV1 | undefined {
    const row = this.database.prepare("SELECT task_json FROM device_tasks WHERE task_id=?").get(taskId) as Row | undefined;
    return row ? parseJson<DeviceTaskV1>(row.task_json, isDeviceTaskV1, "device task") : undefined;
  }

  listTasks(): readonly DeviceTaskV1[] {
    return (this.database.prepare("SELECT task_json FROM device_tasks ORDER BY created_at,task_id").all() as Row[])
      .map(row => parseJson<DeviceTaskV1>(row.task_json, isDeviceTaskV1, "device task"));
  }

  listApprovedTasksForAdapters(adapterIds: readonly string[], limit: number): readonly DeviceTaskV1[] {
    if (!adapterIds.length) return [];
    const rows = this.database.prepare(`
      SELECT t.task_json FROM device_task_attempts a
      JOIN device_tasks t ON t.task_id=a.task_id JOIN device_registry d ON d.device_id=a.target_device_id
      WHERE json_extract(a.attempt_json,'$.status')='prepared' AND json_type(a.request_json,'$.approval')='object'
        AND t.status IN ('planning','awaiting_approval','partial','unknown')
        AND d.adapter_id IN (SELECT value FROM json_each(?))
        AND a.attempt_id=(
          SELECT latest.attempt_id FROM device_task_attempts latest
          WHERE latest.task_id=a.task_id AND json_extract(latest.attempt_json,'$.status') IN ('prepared','dispatched','unknown')
          ORDER BY latest.created_at DESC,latest.rowid DESC LIMIT 1
        )
      ORDER BY a.created_at,a.attempt_id LIMIT ?
    `).all(JSON.stringify(adapterIds), limit) as Row[];
    return rows.map(row => parseJson<DeviceTaskV1>(row.task_json, isDeviceTaskV1, "device task"));
  }

  transitionTask(taskId: string, status: DeviceTaskStatusV1, patch: DeviceTaskPatch, now: string): DeviceTaskV1 {
    const current = this.requireTask(taskId);
    if (!isAllowedTransition(current.status, status)) throw new Error(`Invalid device task transition: ${current.status} -> ${status}`);
    const next: DeviceTaskV1 = {
      ...current,
      ...patch,
      status,
      updatedAt: now,
    };
    this.database.prepare("UPDATE device_tasks SET revision=revision+1,status=?,task_json=?,updated_at=? WHERE task_id=?")
      .run(status, JSON.stringify(next), now, taskId);
    this.appendEvent(taskId, "task_transition", { from: current.status, to: status, task: next });
    return next;
  }

  createAttempt(record: DeviceSupportStoreAttemptRecord, now: string): { readonly record: DeviceSupportStoreAttemptRecord; readonly replayed: boolean } {
    assertValid(isDeviceTaskAttemptV1(record.attempt), "device task attempt");
    assertValid(isDeviceActionRequestV1(record.request), "device action request");
    const existing = this.getAttemptByIdempotency(record.request.taskId, record.request.idempotencyKey);
    if (existing) return { record: existing, replayed: true };
    this.database.prepare(`
      INSERT INTO device_task_attempts (
        attempt_id, task_id, action_id, idempotency_key, request_digest, target_device_id,
        attempt_json, request_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.attempt.attemptId,
      record.attempt.taskId,
      record.attempt.actionId,
      record.request.idempotencyKey,
      record.requestDigest,
      record.attempt.targetDeviceId,
      JSON.stringify(record.attempt),
      JSON.stringify(record.request),
      now,
      now,
    );
    this.appendEvent(record.attempt.taskId, "attempt_prepared", { attemptId: record.attempt.attemptId, actionId: record.attempt.actionId });
    return { record, replayed: false };
  }

  getAttemptByIdempotency(taskId: string, idempotencyKey: string): DeviceSupportStoreAttemptRecord | undefined {
    const row = this.database.prepare("SELECT attempt_json,request_json,request_digest FROM device_task_attempts WHERE task_id=? AND idempotency_key=?")
      .get(taskId, idempotencyKey) as Row | undefined;
    return row ? this.parseAttempt(row) : undefined;
  }

  getActiveAttempt(taskId: string): DeviceSupportStoreAttemptRecord | undefined {
    const row = this.database.prepare("SELECT attempt_json,request_json,request_digest FROM device_task_attempts WHERE task_id=? AND json_extract(attempt_json,'$.status') IN ('prepared','dispatched','unknown') ORDER BY created_at DESC,rowid DESC LIMIT 1")
      .get(taskId) as Row | undefined;
    return row ? this.parseAttempt(row) : undefined;
  }

  getAttempt(attemptId: string): DeviceSupportStoreAttemptRecord | undefined {
    const row = this.database.prepare("SELECT attempt_json,request_json,request_digest FROM device_task_attempts WHERE attempt_id=?")
      .get(attemptId) as Row | undefined;
    return row ? this.parseAttempt(row) : undefined;
  }

  hasUnknownAttempt(taskId: string): boolean {
    return !!this.database.prepare("SELECT 1 FROM device_task_attempts WHERE task_id=? AND json_extract(attempt_json,'$.status')='unknown' LIMIT 1").get(taskId);
  }

  listAttempts(taskId: string): readonly DeviceSupportStoreAttemptRecord[] {
    return (this.database.prepare("SELECT attempt_json,request_json,request_digest FROM device_task_attempts WHERE task_id=? ORDER BY created_at,attempt_id").all(taskId) as Row[])
      .map(row => this.parseAttempt(row));
  }

  updateAttempt(attemptId: string, patch: DeviceAttemptPatch, now: string): DeviceSupportStoreAttemptRecord {
    const row = this.database.prepare("SELECT attempt_json,request_json,request_digest FROM device_task_attempts WHERE attempt_id=?").get(attemptId) as Row | undefined;
    if (!row) throw new Error(`Unknown device attempt: ${attemptId}`);
    const current = this.parseAttempt(row);
    if (patch.receipt) assertValid(isDeviceActionResultV1(patch.receipt), "device action result");
    if (patch.verification) assertValid(isDeviceVerificationResultV1(patch.verification), "device verification result");
    const next: DeviceTaskAttemptV1 = {
      ...current.attempt,
      ...patch,
    };
    const nextRecord = { ...current, attempt: next };
    this.database.prepare("UPDATE device_task_attempts SET attempt_json=?,updated_at=? WHERE attempt_id=?")
      .run(JSON.stringify(next), now, attemptId);
    this.appendEvent(current.attempt.taskId, "attempt_updated", { attemptId, status: next.status });
    return nextRecord;
  }

  claimAttemptForDispatch(attemptId: string, now: string): DeviceSupportStoreAttemptRecord | undefined {
    const row = this.database.prepare("SELECT attempt_json,request_json,request_digest FROM device_task_attempts WHERE attempt_id=?").get(attemptId) as Row | undefined;
    if (!row) return undefined;
    const current = this.parseAttempt(row);
    if (current.attempt.status !== "prepared") return undefined;
    const next: DeviceTaskAttemptV1 = { ...current.attempt, status: "dispatched" };
    const result = this.database.prepare("UPDATE device_task_attempts SET attempt_json=?,updated_at=? WHERE attempt_id=? AND json_extract(attempt_json,'$.status')='prepared'")
      .run(JSON.stringify(next), now, attemptId);
    if (Number(result.changes) !== 1) return undefined;
    this.appendEvent(current.attempt.taskId, "attempt_dispatched", { attemptId: current.attempt.attemptId, actionId: current.attempt.actionId }, now);
    return { ...current, attempt: next };
  }

  getDispatchClaimedAt(attempt: DeviceTaskAttemptV1): string | undefined {
    const row = this.database.prepare(`
      SELECT created_at FROM device_task_events WHERE task_id=? AND type='attempt_dispatched'
        AND json_extract(body_json,'$.attemptId')=? AND json_extract(body_json,'$.actionId')=?
      ORDER BY sequence LIMIT 1
    `).get(attempt.taskId, attempt.attemptId, attempt.actionId);
    return row && readString(row, "created_at");
  }

  approveAttempt(
    taskId: string,
    actionId: string,
    approval: DeviceApprovalBindingV1,
    now: string,
  ): DeviceSupportStoreAttemptRecord {
    const row = this.database.prepare("SELECT attempt_id,attempt_json,request_json,request_digest FROM device_task_attempts WHERE task_id=? AND action_id=? ORDER BY created_at DESC LIMIT 1")
      .get(taskId, actionId) as Row | undefined;
    if (!row) throw new Error(`Unknown device attempt: ${taskId}:${actionId}`);
    const current = this.parseAttempt(row);
    if (!isDeviceApprovalBindingV1(approval)
      || approval.taskId !== taskId
      || approval.actionId !== actionId
      || approval.targetDeviceId !== current.request.targetDeviceId
      || approval.capabilitySnapshotId !== current.request.capabilitySnapshotId) {
      throw new Error("Device approval does not match the prepared attempt");
    }
    if (current.request.approval && JSON.stringify(current.request.approval) !== JSON.stringify(approval)) {
      throw new Error("Device approval is already bound to another revision");
    }
    const nextRequest: DeviceActionRequestV1 = {
      ...current.request,
      approvalId: approval.approvalId,
      approval,
    };
    this.database.prepare("UPDATE device_task_attempts SET request_json=?,updated_at=? WHERE attempt_id=?")
      .run(JSON.stringify(nextRequest), now, current.attempt.attemptId);
    this.appendEvent(taskId, "attempt_approved", { attemptId: current.attempt.attemptId, approvalId: approval.approvalId });
    return { ...current, request: nextRequest };
  }

  appendObservation(taskId: string, observation: DeviceObservationV1, now: string): void {
    assertValid(isDeviceObservationV1(observation), "device observation");
    this.requireTask(taskId);
    this.database.prepare("INSERT INTO device_observations(observation_id,task_id,body_json,created_at) VALUES(?,?,?,?)")
      .run(observation.id, taskId, JSON.stringify(observation), now);
    this.appendEvent(taskId, "observation_recorded", { observationId: observation.id });
  }

  listObservations(taskId: string): readonly DeviceObservationV1[] {
    return (this.database.prepare("SELECT body_json FROM device_observations WHERE task_id=? ORDER BY created_at,observation_id").all(taskId) as Row[])
      .map(row => parseJson<DeviceObservationV1>(row.body_json, isDeviceObservationV1, "device observation"));
  }

  acquireTargetLease(targetDeviceId: string, taskId: string, ownerId: string, now: string, leaseMs: number): boolean {
    const expiresAt = new Date(Date.parse(now) + leaseMs).toISOString();
    const result = this.database.prepare(`
      INSERT INTO device_target_leases(target_device_id,task_id,owner_id,expires_at,updated_at)
      VALUES(?,?,?,?,?)
      ON CONFLICT(target_device_id) DO UPDATE SET task_id=excluded.task_id,owner_id=excluded.owner_id,expires_at=excluded.expires_at,updated_at=excluded.updated_at
      WHERE device_target_leases.task_id=excluded.task_id OR julianday(device_target_leases.expires_at)<=julianday(excluded.updated_at)
    `).run(targetDeviceId, taskId, ownerId, expiresAt, now);
    return Number(result.changes) === 1;
  }

  holdsTargetLease(targetDeviceId: string, taskId: string, now: string): boolean {
    return !!this.database.prepare(`
      SELECT 1 FROM device_target_leases WHERE target_device_id=? AND task_id=? AND julianday(expires_at)>julianday(?)
    `).get(targetDeviceId, taskId, now);
  }

  releaseTargetLease(targetDeviceId: string, taskId: string): void {
    if (!targetDeviceId) return;
    this.database.prepare("DELETE FROM device_target_leases WHERE target_device_id=? AND task_id=?").run(targetDeviceId, taskId);
  }

  saveTargetRecoveryTimer(lease: DeviceTargetRecoveryTimerLeaseV1, taskId: string, now: string): void {
    assertValid(isDeviceTargetRecoveryTimerLeaseV1(lease), "target recovery timer lease");
    this.requireTask(taskId);
    const existing = this.getTargetRecoveryTimer(lease.timerId);
    if (existing && (existing.targetDeviceId !== lease.targetDeviceId
      || existing.actionId !== lease.actionId
      || existing.requestDigest !== lease.requestDigest
      || existing.connectionRevision !== lease.connectionRevision
      || existing.timerCapabilityId !== lease.timerCapabilityId
      || existing.rollbackCapabilityId !== lease.rollbackCapabilityId
      || existing.deadlineAt !== lease.deadlineAt
      || existing.baselineObservationDigest !== lease.baselineObservationDigest)) {
      throw new Error("Target recovery timer id is bound to another action");
    }
    if (existing && existing.status !== "armed") {
      throw new Error("Target recovery timer cannot be re-armed after it fired or reconciled");
    }
    this.database.prepare(`
      INSERT INTO device_target_recovery_timers(
        timer_id, task_id, target_device_id, action_id, request_digest, connection_revision,
        status, lease_json, created_at, updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(timer_id) DO UPDATE SET
        task_id=excluded.task_id, target_device_id=excluded.target_device_id,
        action_id=excluded.action_id, request_digest=excluded.request_digest,
        connection_revision=excluded.connection_revision, status=excluded.status,
        lease_json=excluded.lease_json, updated_at=excluded.updated_at
    `).run(
      lease.timerId, taskId, lease.targetDeviceId, lease.actionId, lease.requestDigest,
      lease.connectionRevision, lease.status, JSON.stringify(lease), now, now,
    );
    this.appendEvent(taskId, "target_recovery_timer_armed", { timerId: lease.timerId, actionId: lease.actionId });
  }

  getTargetRecoveryTimer(timerId: string): DeviceTargetRecoveryTimerLeaseV1 | undefined {
    const row = this.database.prepare("SELECT lease_json FROM device_target_recovery_timers WHERE timer_id=?")
      .get(timerId) as Row | undefined;
    return row ? parseJson<DeviceTargetRecoveryTimerLeaseV1>(row.lease_json, isDeviceTargetRecoveryTimerLeaseV1, "target recovery timer lease") : undefined;
  }

  getTargetRecoveryTimerForAction(taskId: string, actionId: string): DeviceTargetRecoveryTimerLeaseV1 | undefined {
    const row = this.database.prepare(`
      SELECT lease_json FROM device_target_recovery_timers
      WHERE task_id=? AND action_id=? ORDER BY updated_at DESC, timer_id DESC LIMIT 1
    `).get(taskId, actionId) as Row | undefined;
    return row ? parseJson<DeviceTargetRecoveryTimerLeaseV1>(row.lease_json, isDeviceTargetRecoveryTimerLeaseV1, "target recovery timer lease") : undefined;
  }

  reconcileTargetRecoveryTimer(timerId: string, evidenceRefs: readonly string[], now: string): DeviceTargetRecoveryTimerLeaseV1 {
    const current = this.getTargetRecoveryTimer(timerId);
    if (!current) throw new Error(`Unknown target recovery timer: ${timerId}`);
    if (!Array.isArray(evidenceRefs) || evidenceRefs.length === 0 || new Set(evidenceRefs).size !== evidenceRefs.length) {
      throw new Error("Invalid target recovery timer evidence");
    }
    if (current.status === "reconciled") {
      if (JSON.stringify(current.evidenceRefs) !== JSON.stringify(evidenceRefs)) throw new Error("Target recovery timer has already been reconciled with different evidence");
      return current;
    }
    const next: DeviceTargetRecoveryTimerLeaseV1 = { ...current, status: "reconciled", evidenceRefs: [...evidenceRefs] };
    this.database.prepare("UPDATE device_target_recovery_timers SET status=?,lease_json=?,updated_at=? WHERE timer_id=?")
      .run(next.status, JSON.stringify(next), now, timerId);
    this.appendEvent(this.requireTimerTask(timerId), "target_recovery_timer_reconciled", { timerId, evidenceRefs: [...evidenceRefs] }, now);
    return next;
  }

  markTargetRecoveryTimerFired(timerId: string, evidenceRefs: readonly string[], now: string): DeviceTargetRecoveryTimerLeaseV1 {
    const current = this.getTargetRecoveryTimer(timerId);
    if (!current) throw new Error(`Unknown target recovery timer: ${timerId}`);
    if (current.status === "reconciled") throw new Error("A reconciled target recovery timer cannot fire");
    if (!Array.isArray(evidenceRefs) || evidenceRefs.length === 0 || new Set(evidenceRefs).size !== evidenceRefs.length
      || evidenceRefs.some(ref => typeof ref !== "string" || ref.length === 0 || ref.length > 512 || ref.trim() !== ref)) {
      throw new Error("Invalid target recovery timer evidence");
    }
    if (current.status === "fired") {
      if (JSON.stringify(current.evidenceRefs) !== JSON.stringify(evidenceRefs)) throw new Error("Target recovery timer fired evidence changed on replay");
      return current;
    }
    const next: DeviceTargetRecoveryTimerLeaseV1 = { ...current, status: "fired", evidenceRefs: [...evidenceRefs] };
    this.database.prepare("UPDATE device_target_recovery_timers SET status=?,lease_json=?,updated_at=? WHERE timer_id=?")
      .run(next.status, JSON.stringify(next), now, timerId);
    this.appendEvent(this.requireTimerTask(timerId), "target_recovery_timer_fired", { timerId, evidenceRefs: [...evidenceRefs] }, now);
    return next;
  }

  recoverAfterRestart(now: string): readonly string[] {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const recovered = this.recoverInterruptedAttempts(now);
      this.database.exec("COMMIT");
      return recovered;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  private recoverInterruptedAttempts(now: string): string[] {
    const rows = this.database.prepare(`
      SELECT attempt_json FROM device_task_attempts
      WHERE json_extract(attempt_json,'$.status') IN ('prepared','dispatched')
    `).all();
    const priorDispatch = this.database.prepare(`
      SELECT 1 FROM device_task_events WHERE task_id=? AND json_extract(body_json,'$.attemptId')=?
        AND (type='attempt_dispatched' OR (type='attempt_updated' AND json_extract(body_json,'$.status')='dispatched'))
      LIMIT 1
    `);
    const recovered: string[] = [];
    for (const row of rows) {
      const attempt = parseJson<DeviceTaskAttemptV1>(row.attempt_json, isDeviceTaskAttemptV1, "device task attempt");
      const task = this.requireTask(attempt.taskId);
      // An unclaimed approval stays queued. An executing task or a durable dispatch claim requires reconciliation.
      const executing = (task.status === "executing" || task.status === "verifying")
        && (task.currentActionId === undefined || task.currentActionId === attempt.actionId);
      if (attempt.status === "prepared" && !attempt.receipt && !attempt.verification && !executing
        && !priorDispatch.get(attempt.taskId, attempt.attemptId)) continue;
      this.updateAttempt(attempt.attemptId, { status: "unknown" }, now);
      if (!["unknown", "succeeded", "failed", "cancelled"].includes(task.status)) {
        this.transitionTask(task.id, "unknown", {}, now);
      }
      recovered.push(attempt.attemptId);
    }
    const interrupted = this.database.prepare(`
      SELECT a.attempt_json, a.request_json FROM device_task_attempts a
      JOIN device_tasks t ON t.task_id=a.task_id
      WHERE t.status IN ('executing','verifying') AND json_extract(t.task_json,'$.currentActionId')=a.action_id
        AND json_extract(a.attempt_json,'$.receipt.actionId')=a.action_id
    `).all();
    for (const row of interrupted) {
      const attempt = parseJson<DeviceTaskAttemptV1>(row.attempt_json, isDeviceTaskAttemptV1, "device task attempt");
      const verified = attempt.verification?.actionId === attempt.actionId ? attempt.verification.status : undefined;
      // A crash can leave the adapter receipt committed before verification starts.
      // Preserve that receipt and fence the write, even if the snapshot has since changed.
      if (attempt.status === "completed" && (!verified || verified === "not_evaluable")) {
        const request = parseJson<DeviceActionRequestV1>(row.request_json, isDeviceActionRequestV1, "device action request");
        const capability = this.getCapabilitySnapshot(request.capabilitySnapshotId)?.capabilities.find(item => item.id === request.capabilityId);
        if (request.approval && capability?.sideEffect !== "read_only") {
          this.updateAttempt(attempt.attemptId, { status: "unknown" }, now);
        }
      }
      const status = this.hasUnknownAttempt(attempt.taskId) ? "unknown" : attempt.receipt?.status === "rejected" || verified === "failed" ? "failed"
        : attempt.receipt?.status === "completed" && verified === "verified" ? "succeeded" : "unknown";
      this.transitionTask(attempt.taskId, status, verified ? { lastVerificationId: `${attempt.actionId}:verification` } : {}, now);
      recovered.push(attempt.attemptId);
    }
    return recovered;
  }

  listEvents(taskId: string): readonly DeviceTaskEvent[] {
    return (this.database.prepare("SELECT sequence,task_id,type,body_json,created_at FROM device_task_events WHERE task_id=? ORDER BY sequence").all(taskId) as Row[])
      .map(row => ({
        sequence: Number(row.sequence),
        taskId: readString(row, "task_id"),
        type: readString(row, "type"),
        body: JSON.parse(readString(row, "body_json")) as Record<string, unknown>,
        createdAt: readString(row, "created_at"),
      }));
  }

  close(): void {
    this.database.close();
  }

  private parseAttempt(row: Row): DeviceSupportStoreAttemptRecord {
    return {
      attempt: parseJson<DeviceTaskAttemptV1>(row.attempt_json, isDeviceTaskAttemptV1, "device task attempt"),
      request: parseJson<DeviceActionRequestV1>(row.request_json, isDeviceActionRequestV1, "device action request"),
      requestDigest: readString(row, "request_digest"),
    };
  }

  private requireDevice(deviceId: string): DeviceProfileV1 {
    const profile = this.getDevice(deviceId);
    if (!profile) throw new Error(`Unknown device: ${deviceId}`);
    return profile;
  }

  private requireTask(taskId: string): DeviceTaskV1 {
    const task = this.getTask(taskId);
    if (!task) throw new Error(`Unknown device task: ${taskId}`);
    return task;
  }

  private appendEvent(taskId: string, type: string, body: Record<string, unknown>, createdAt = new Date().toISOString()): void {
    this.database.prepare("INSERT INTO device_task_events(task_id,type,body_json,created_at) VALUES(?,?,?,?)")
      .run(taskId, type, JSON.stringify(body), createdAt);
  }

  private applySchema(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_registry (
        device_id TEXT PRIMARY KEY NOT NULL,
        adapter_id TEXT NOT NULL,
        adapter_version TEXT NOT NULL,
        lifecycle_status TEXT NOT NULL,
        connection_revision TEXT NOT NULL,
        profile_json TEXT NOT NULL,
        capability_snapshot_json TEXT,
        registered_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        revoked_at TEXT
      );
      CREATE TABLE IF NOT EXISTS device_tasks (
        task_id TEXT PRIMARY KEY NOT NULL,
        revision INTEGER NOT NULL,
        status TEXT NOT NULL,
        task_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS device_task_attempts (
        attempt_id TEXT PRIMARY KEY NOT NULL,
        task_id TEXT NOT NULL REFERENCES device_tasks(task_id),
        action_id TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        request_digest TEXT NOT NULL,
        target_device_id TEXT NOT NULL,
        attempt_json TEXT NOT NULL,
        request_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(task_id,idempotency_key)
      );
      CREATE TABLE IF NOT EXISTS device_observations (
        observation_id TEXT PRIMARY KEY NOT NULL,
        task_id TEXT NOT NULL REFERENCES device_tasks(task_id),
        body_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS device_task_events (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id TEXT NOT NULL REFERENCES device_tasks(task_id),
        type TEXT NOT NULL,
        body_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS device_target_leases (
        target_device_id TEXT PRIMARY KEY NOT NULL,
        task_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS device_target_recovery_timers (
        timer_id TEXT PRIMARY KEY NOT NULL,
        task_id TEXT NOT NULL REFERENCES device_tasks(task_id),
        target_device_id TEXT NOT NULL,
        action_id TEXT NOT NULL,
        request_digest TEXT NOT NULL,
        connection_revision TEXT NOT NULL,
        status TEXT NOT NULL,
        lease_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_device_approved_queue ON device_task_attempts(created_at,attempt_id)
      WHERE json_extract(attempt_json,'$.status')='prepared' AND json_type(request_json,'$.approval')='object';
      CREATE INDEX IF NOT EXISTS idx_device_task_attempts_task ON device_task_attempts(task_id,created_at);
      CREATE INDEX IF NOT EXISTS idx_device_task_events_task ON device_task_events(task_id,sequence);
    `);
  }

  private requireTimerTask(timerId: string): string {
    const row = this.database.prepare("SELECT task_id FROM device_target_recovery_timers WHERE timer_id=?")
      .get(timerId) as Row | undefined;
    if (!row) throw new Error(`Unknown target recovery timer: ${timerId}`);
    return readString(row, "task_id");
  }
}

type Row = Record<string, SQLOutputValue>;

function assertValid(condition: boolean, label: string): void {
  if (!condition) throw new Error(`Invalid ${label}`);
}

function parseJson<T>(raw: SQLOutputValue, validator: (value: unknown) => value is T, label: string): T {
  if (typeof raw !== "string") throw new Error(`Stored ${label} is not JSON`);
  const value: unknown = JSON.parse(raw);
  assertValid(validator(value), label);
  return value as T;
}

function readString(row: Row, key: string): string {
  const value = row[key];
  if (typeof value !== "string") throw new Error(`Expected ${key} to be a string`);
  return value;
}

function isAllowedTransition(from: DeviceTaskStatusV1, to: DeviceTaskStatusV1): boolean {
  if (from === to) return true;
  const allowed: Record<DeviceTaskStatusV1, readonly DeviceTaskStatusV1[]> = {
    created: ["target_resolved", "planning", "cancelled"],
    target_resolved: ["capabilities_loaded", "planning", "cancelled"],
    capabilities_loaded: ["planning", "awaiting_approval", "cancelled"],
    planning: ["awaiting_approval", "executing", "cancelled", "failed", "unknown"],
    awaiting_approval: ["executing", "cancelled", "failed", "unknown"],
    executing: ["verifying", "succeeded", "partial", "failed", "cancelled", "unknown"],
    verifying: ["succeeded", "partial", "failed", "unknown"],
    succeeded: [],
    partial: ["planning", "executing", "cancelled", "unknown"],
    failed: ["planning", "cancelled"],
    cancelled: [],
    unknown: ["planning", "executing", "cancelled", "failed"],
  };
  return allowed[from].includes(to);
}
