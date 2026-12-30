import { createHash } from "node:crypto";

import {
  DEVICE_CONTRACT_MAJOR_V1,
  type AdapterManifestV1,
  type CapabilityDescriptorV1,
  type DeviceActionRequestV1,
  type DeviceActionResultV1,
  type DeviceApprovalBindingV1,
  type DeviceCapabilitySnapshotV1,
  type DeviceErrorCodeV1,
  type DeviceObservationV1,
  type DeviceProfileV1,
  type DeviceRecoveryExecutionRequestV1,
  type DeviceTargetRecoveryTimerLeaseV1,
  type DeviceTargetRecoveryTimerV1,
  type DeviceTaskAttemptV1,
  type DeviceTaskV1,
  type DeviceVerificationResultV1,
  isAdapterManifestV1,
  isDeviceActionRequestV1,
  isDeviceActionResultV1,
  isDeviceVerificationResultV1,
  isDeviceCapabilitySnapshotV1,
  isDeviceProfileV1,
  isDeviceRecoveryPlanV1,
  isDeviceTargetRecoveryTimerLeaseV1,
} from "@ling-stack/contracts";

import { SqliteDeviceCommandEventProjection } from "./storage/sqlite/device-command-event-projection.js";
import type { SqliteDeviceSupportStore } from "./storage/sqlite/device-support-store.js";
import type { DeviceCommandEventJournal } from "./device-command-event-journal.js";

export interface DeviceAdapterDiscoveryInput {
  readonly connectionRef: string;
  readonly ownerId: string;
  readonly signal?: AbortSignal;
}

export interface DeviceRecoveryReadbackInput {
  readonly profile: DeviceProfileV1;
  readonly request: DeviceActionRequestV1;
  readonly signal: AbortSignal;
  /** Recheck the owner's authority after connecting and immediately before reading. */
  readonly beforeSend: () => void;
  /** Baseline observations used when a target-side recovery timer reports that it fired. */
  readonly baseline?: readonly DeviceObservationV1[];
}

export interface DeviceTargetRecoveryTimerObservation {
  readonly status: "armed" | "fired";
  readonly evidenceRefs: readonly string[];
}

export interface DeviceAdapter {
  readonly manifest: AdapterManifestV1;
  discover(input: DeviceAdapterDiscoveryInput): Promise<DeviceProfileV1>;
  /** For transports where a connection can be replaced independently of the device profile. */
  connectionRevision?(profile: DeviceProfileV1): string;
  getCapabilities(input: {
    readonly profile: DeviceProfileV1;
    readonly connectionRevision: string;
    readonly signal?: AbortSignal;
  }): Promise<DeviceCapabilitySnapshotV1>;
  execute(input: {
    readonly profile: DeviceProfileV1;
    readonly capability: CapabilityDescriptorV1;
    readonly request: DeviceActionRequestV1;
    readonly signal?: AbortSignal;
  }): Promise<DeviceActionResultV1>;
  /** Arm a target-side rollback timer before a mutating action is dispatched. */
  armTargetRecoveryTimer?(input: {
    readonly profile: DeviceProfileV1;
    readonly capability: CapabilityDescriptorV1;
    readonly request: DeviceActionRequestV1;
    readonly timer: DeviceTargetRecoveryTimerV1;
    readonly requestDigest: string;
    readonly connectionRevision: string;
    readonly signal?: AbortSignal;
  }): Promise<DeviceTargetRecoveryTimerLeaseV1>;
  /** Read the target-owned timer state after the recovery deadline. */
  readTargetRecoveryTimer?(input: {
    readonly profile: DeviceProfileV1;
    readonly lease: DeviceTargetRecoveryTimerLeaseV1;
    readonly signal?: AbortSignal;
  }): Promise<DeviceTargetRecoveryTimerObservation>;
  verify?(input: {
    readonly profile: DeviceProfileV1;
    readonly capability: CapabilityDescriptorV1;
    readonly request: DeviceActionRequestV1;
    readonly action: DeviceActionResultV1;
    readonly signal?: AbortSignal;
  }): Promise<DeviceVerificationResultV1>;
  /** Observe the approved write's expected state without resending the write. */
  readbackAfterReconnect?(input: DeviceRecoveryReadbackInput): Promise<{
    readonly observation: DeviceObservationV1;
    readonly matches: boolean;
  }>;
}

export interface DeviceSupportStoreAttemptRecord {
  readonly attempt: DeviceTaskAttemptV1;
  readonly request: DeviceActionRequestV1;
  readonly requestDigest: string;
}

export interface DeviceSupportBrokerOptions {
  readonly store: SqliteDeviceSupportStore;
  readonly now?: () => string;
  readonly leaseMs?: number;
  readonly policyRevision?: string;
  /** Optional owner event stream journal for action and verification receipts. */
  readonly commandEventJournal?: DeviceCommandEventJournal;
}

export class DeviceBrokerError extends Error {
  constructor(
    readonly code: DeviceErrorCodeV1,
    message: string,
  ) {
    super(message);
    this.name = "DeviceBrokerError";
  }
}

export class DeviceAdapterRegistry {
  #adapters = new Map<string, DeviceAdapter>();

  register(adapter: DeviceAdapter): void {
    if (!isAdapterManifestV1(adapter.manifest)) {
      throw new DeviceBrokerError("invalid_request", "adapter manifest is invalid");
    }
    if (adapter.manifest.contractMajor !== DEVICE_CONTRACT_MAJOR_V1) {
      throw new DeviceBrokerError("unsupported_contract", "adapter contract major is unsupported");
    }
    const existing = this.#adapters.get(adapter.manifest.adapterId);
    if (existing && existing.manifest.adapterVersion !== adapter.manifest.adapterVersion) {
      throw new DeviceBrokerError("target_changed", "adapter id is already registered at another version");
    }
    this.#adapters.set(adapter.manifest.adapterId, adapter);
  }

  get(adapterId: string): DeviceAdapter | undefined {
    return this.#adapters.get(adapterId);
  }

  list(): readonly DeviceAdapter[] {
    return [...this.#adapters.values()];
  }
}

export class DeviceCapabilityBroker {
  readonly adapters: DeviceAdapterRegistry;
  readonly store: SqliteDeviceSupportStore;
  readonly leaseMs: number;
  readonly policyRevision: string;
  readonly now: () => string;
  readonly commandEventJournal?: DeviceCommandEventJournal;
  readonly commandEvents?: SqliteDeviceCommandEventProjection;

  constructor(options: DeviceSupportBrokerOptions) {
    this.adapters = new DeviceAdapterRegistry();
    this.store = options.store;
    this.leaseMs = options.leaseMs ?? 30_000;
    this.policyRevision = options.policyRevision ?? "device-policy-v1";
    this.now = options.now ?? (() => new Date().toISOString());
    this.commandEventJournal = options.commandEventJournal;
    if (!this.commandEventJournal) this.commandEvents = new SqliteDeviceCommandEventProjection(this.store, this.now);
  }

  registerAdapter(adapter: DeviceAdapter): void {
    this.adapters.register(adapter);
  }

  async discover(adapterId: string, input: DeviceAdapterDiscoveryInput): Promise<DeviceProfileV1> {
    const adapter = this.requireAdapter(adapterId);
    const profile = await adapter.discover(input);
    this.assertProfileSupported(adapter, profile);
    const revision = adapter.connectionRevision?.(profile) ?? profile.device.profileRevision;
    this.store.registerDevice(profile, this.now());
    await this.refreshCapabilities(profile.device.id, revision);
    return this.store.getDevice(profile.device.id) ?? profile;
  }

  registerDevice(adapterId: string, profile: DeviceProfileV1): void {
    const adapter = this.requireAdapter(adapterId);
    this.assertProfileSupported(adapter, profile);
    this.store.registerDevice(profile, this.now());
  }

  async refreshCapabilities(deviceId: string, connectionRevision: string): Promise<DeviceCapabilitySnapshotV1> {
    const profile = this.requireDevice(deviceId);
    const adapter = this.requireAdapter(profile.adapterId);
    const snapshot = await adapter.getCapabilities({ profile, connectionRevision });
    if (!isDeviceCapabilitySnapshotV1(snapshot)
      || snapshot.deviceId !== deviceId
      || snapshot.adapterId !== profile.adapterId
      || snapshot.adapterVersion !== profile.adapterVersion
      || snapshot.connectionRevision !== connectionRevision) {
      throw new DeviceBrokerError("invalid_request", "adapter returned an invalid capability snapshot");
    }
    this.store.saveCapabilitySnapshot(snapshot, this.now());
    return snapshot;
  }

  createTask(task: DeviceTaskV1): DeviceTaskV1 {
    return this.store.createTask(task, this.now());
  }

  async execute(request: DeviceActionRequestV1, signal?: AbortSignal): Promise<DeviceSupportStoreAttemptRecord> {
    if (!isDeviceActionRequestV1(request)) {
      throw new DeviceBrokerError("invalid_request", "device action request is invalid");
    }
    const requestDigest = digestRequest(request);
    const replay = this.store.getAttemptByIdempotency(request.taskId, request.idempotencyKey);
    let replayPrepared = false;
    if (replay) {
      if (replay.requestDigest !== requestDigest) {
        throw new DeviceBrokerError("invalid_request", "idempotency key is bound to another action");
      }
      replayPrepared = replay.attempt.status === "prepared"
        && request.approval !== undefined
        && replay.request.approval !== undefined
        && JSON.stringify(replay.request.approval) === JSON.stringify(request.approval);
      if (!replayPrepared) return replay;
    }

    const task = this.store.getTask(request.taskId);
    if (!task) {
      throw new DeviceBrokerError("missing_target", `device task ${request.taskId} is not registered`);
    }
    if (!["planning", "awaiting_approval", "partial", "unknown"].includes(task.status)) {
      throw new DeviceBrokerError("permission_denied", `device task ${task.id} is not dispatchable`);
    }
    if (!task.targetDeviceIds.includes(request.targetDeviceId)) {
      throw new DeviceBrokerError("target_changed", "action target is not bound to the device task");
    }
    if (!task.capabilitySnapshotIds.includes(request.capabilitySnapshotId)) {
      throw new DeviceBrokerError("stale_snapshot", "action snapshot is not bound to the device task");
    }

    const profile = this.requireDevice(request.targetDeviceId);
    if (["revoked", "retired", "offline"].includes(profile.device.lifecycleStatus)) {
      throw new DeviceBrokerError("device_offline", `device ${profile.device.id} is unavailable`);
    }
    const snapshot = this.store.getCapabilitySnapshot(request.capabilitySnapshotId);
    if (!snapshot || snapshot.deviceId !== profile.device.id) {
      throw new DeviceBrokerError("stale_snapshot", "capability snapshot is missing or targets another device");
    }
    if (this.store.getConnectionRevision(profile.device.id) !== snapshot.connectionRevision) {
      throw new DeviceBrokerError("target_changed", "capability snapshot is bound to an older connection revision");
    }
    if (Date.parse(snapshot.freshnessUntil) <= Date.parse(this.now())) {
      throw new DeviceBrokerError("stale_snapshot", "capability snapshot has expired");
    }
    const capability = snapshot.capabilities.find(item => item.id === request.capabilityId);
    if (!capability || capability.schemaVersion !== request.capabilitySchemaVersion) {
      throw new DeviceBrokerError("unsupported_capability", "requested capability is not in the current snapshot");
    }
    const unresolved = this.store.hasUnknownAttempt(request.taskId);
    if (unresolved && capability.sideEffect !== "read_only") {
      throw new DeviceBrokerError("permission_denied", "Read back the unknown task outcome before starting another write");
    }
    this.assertRecoveryPlan(request, capability);
    if (capability.sideEffect !== "read_only" || request.approval) {
      this.assertApproval(request, snapshot.connectionRevision, requestDigest);
    }
    if (!this.store.acquireTargetLease(profile.device.id, request.taskId, this.policyRevision, this.now(), this.leaseMs)) {
      throw new DeviceBrokerError("target_busy", "device target is leased by another task");
    }

    const attemptKey = `${request.taskId}:${request.actionId}`;
    const attempt: DeviceTaskAttemptV1 = {
      attemptId: attemptKey.length <= 512 ? attemptKey : `attempt-${createHash("sha256").update(JSON.stringify([request.taskId, request.actionId])).digest("hex")}`,
      taskId: request.taskId,
      actionId: request.actionId,
      ownerKind: "daemon",
      ownerId: profile.device.runtimeOwnerId ?? "daemon",
      targetDeviceId: profile.device.id,
      dispatchIntentAt: this.now(),
      status: "prepared",
    };
    let attemptRecord: DeviceSupportStoreAttemptRecord;
    if (replayPrepared) {
      attemptRecord = replay!;
    } else {
      const created = this.store.createAttempt({ attempt, request, requestDigest }, this.now());
      if (created.replayed) {
        this.store.releaseTargetLease(profile.device.id, request.taskId);
        if (created.record.requestDigest !== requestDigest) {
          throw new DeviceBrokerError("invalid_request", "idempotency key is bound to another action");
        }
        return created.record;
      }
      attemptRecord = created.record;
    }

    try {
      const targetTimer = await this.armTargetTimerIfRequired(
        this.requireAdapter(profile.adapterId), profile, capability, request, requestDigest, snapshot.connectionRevision, signal,
      );
      this.store.transitionTask(request.taskId, "executing", { currentActionId: request.actionId }, this.now());
      const claimed = this.store.claimAttemptForDispatch(attemptRecord.attempt.attemptId, this.now());
      if (!claimed || claimed.attempt.status !== "dispatched") {
        return this.store.getAttemptByIdempotency(request.taskId, request.idempotencyKey)!;
      }
      let action: DeviceActionResultV1;
      try {
        action = await adapterExecute(this.requireAdapter(profile.adapterId), profile, capability, request, signal);
        if (!isDeviceActionResultV1(action) || action.actionId !== request.actionId) {
          throw new DeviceBrokerError("invalid_request", "adapter returned a receipt for an invalid action");
        }
      } catch (error) {
        action = uncertainActionResult(request.actionId, this.now(), error);
      }
      const attemptStatus = action.status === "completed" ? "completed"
        : action.status === "uncertain" ? "unknown" : "failed";
      this.store.updateAttempt(attemptRecord.attempt.attemptId, { status: attemptStatus, receipt: action }, this.now());
      if (action.status === "uncertain") {
        this.store.transitionTask(request.taskId, "unknown", {}, this.now());
        return this.completedAttempt(attemptRecord.attempt.attemptId);
      }

      if (action.status === "completed" && this.shouldVerify(capability, request)) {
        this.store.transitionTask(request.taskId, "verifying", {}, this.now());
        let verification: DeviceVerificationResultV1;
        try {
          verification = await this.verifyAction(this.requireAdapter(profile.adapterId), profile, capability, request, action, signal);
          if (!isDeviceVerificationResultV1(verification) || verification.actionId !== action.actionId) {
            throw new DeviceBrokerError("invalid_request", "adapter returned verification for an invalid action");
          }
        } catch (error) {
          verification = {
            actionId: request.actionId,
            status: "not_evaluable",
            rule: request.expectedVerification ?? null,
            observationIds: action.observationIds,
            checkedAt: this.now(),
            reason: verificationFailureDetail(error),
          };
          this.store.updateAttempt(attemptRecord.attempt.attemptId, { status: "unknown", verification }, this.now());
          this.store.transitionTask(request.taskId, "unknown", {}, this.now());
          return this.completedAttempt(attemptRecord.attempt.attemptId);
        }
        const effectUnknown = capability.sideEffect !== "read_only" && verification.status === "not_evaluable";
        let timerUnknown = false;
        if (targetTimer && verification.status === "verified") {
          const timerState = this.store.getTargetRecoveryTimer(targetTimer.timerId);
          if (!timerState || timerState.status === "fired" || verification.observationIds.length === 0) {
            timerUnknown = true;
          } else if (timerState.status === "armed") {
            this.store.reconcileTargetRecoveryTimer(targetTimer.timerId, verification.observationIds, this.now());
          }
        }
        this.store.updateAttempt(attemptRecord.attempt.attemptId, {
          verification,
          ...((effectUnknown || timerUnknown) && { status: "unknown" }),
        }, this.now());
        this.store.transitionTask(request.taskId, unresolved || effectUnknown || timerUnknown ? "unknown" : verification.status === "verified" ? "succeeded" : "failed", {
          lastVerificationId: `${request.actionId}:verification`,
        }, this.now());
      } else {
        this.store.transitionTask(request.taskId, unresolved ? "unknown" : action.status === "completed" ? "succeeded" : "failed", {}, this.now());
      }
      return this.completedAttempt(attemptRecord.attempt.attemptId);
    } finally {
      this.store.releaseTargetLease(profile.device.id, request.taskId);
    }
  }

  private completedAttempt(attemptId: string): DeviceSupportStoreAttemptRecord {
    const record = this.store.getAttempt(attemptId)!;
    this.commandEventJournal?.appendAttempt(record.attempt);
    return record;
  }

  /** Resolve only claims made by this broker on its direct Daemon connection. */
  recoverySource(attemptId: string): Omit<DeviceRecoveryExecutionRequestV1, "requestedAt"> {
    const record = this.store.getAttempt(attemptId);
    if (!record) throw new DeviceBrokerError("missing_target", "original device attempt was not found");
    const { attempt, request, requestDigest } = record;
    const task = this.store.getTask(attempt.taskId);
    const claimedAt = this.store.getDispatchClaimedAt(attempt);
    if (attempt.attemptId !== attemptId || attempt.status !== "unknown" || task?.status !== "unknown" || !claimedAt
      || attempt.ownerKind !== "daemon" || task.ownerKind !== attempt.ownerKind || task.ownerId !== attempt.ownerId
      || attempt.taskId !== request.taskId || attempt.actionId !== request.actionId || attempt.targetDeviceId !== request.targetDeviceId
      || !task.targetDeviceIds.includes(request.targetDeviceId) || !task.capabilitySnapshotIds.includes(request.capabilitySnapshotId)) {
      throw new DeviceBrokerError("permission_denied", "recovery requires an unresolved dispatch by this task owner");
    }
    const profile = this.requireDevice(attempt.targetDeviceId);
    const snapshot = this.store.getLatestCapabilitySnapshot(attempt.targetDeviceId);
    if (["revoked", "retired"].includes(profile.device.lifecycleStatus)
      || (profile.device.runtimeOwnerId ?? "daemon") !== attempt.ownerId
      || !snapshot || snapshot.snapshotId !== request.capabilitySnapshotId || snapshot.deviceId !== attempt.targetDeviceId
      || profile.adapterId !== snapshot.adapterId || profile.adapterVersion !== snapshot.adapterVersion
      || this.store.getConnectionRevision(attempt.targetDeviceId) !== snapshot.connectionRevision
      || (request.approval && request.approval.connectionRevision !== snapshot.connectionRevision)
      || Date.parse(snapshot.freshnessUntil) <= Date.parse(this.now())) {
      throw new DeviceBrokerError("target_changed", "the approved recovery target or snapshot is no longer current");
    }
    const capability = snapshot.capabilities.find(item => item.id === request.capabilityId);
    const dispatched = Date.parse(claimedAt);
    if (!capability || capability.schemaVersion !== request.capabilitySchemaVersion || capability.sideEffect === "read_only"
      || !request.recoveryPlan || !request.approval || requestDigest !== digestRequest(request)
      || !isApprovalForRequest(request.approval, request, snapshot.connectionRevision, this.policyRevision, requestDigest)
      || !Number.isFinite(dispatched) || Date.parse(request.approval.expiresAt) <= dispatched) {
      throw new DeviceBrokerError("permission_denied", "the original write has no matching recovery approval");
    }
    // A baseline describes the state before the write. Check its freshness at
    // dispatch, even when the independent recovery window extends past that TTL.
    this.assertRecoveryPlan(request, capability, dispatched);
    return {
      schemaVersion: "1.0",
      recoveryId: `recovery-${createHash("sha256").update(attemptId).digest("hex")}`,
      taskId: task.id, originalAttemptId: attemptId, originalActionId: attempt.actionId,
      targetDeviceId: attempt.targetDeviceId, capabilitySnapshotId: snapshot.snapshotId,
      connectionRevision: snapshot.connectionRevision, routeRevision: snapshot.connectionRevision,
      ownerKind: attempt.ownerKind, ownerId: attempt.ownerId, plan: request.recoveryPlan,
    };
  }

  cancelTask(taskId: string): DeviceTaskV1 {
    const attempt = this.store.getActiveAttempt(taskId);
    if (attempt && (attempt.attempt.status === "dispatched" || attempt.attempt.status === "unknown")) {
      this.store.updateAttempt(attempt.attempt.attemptId, { status: "unknown" }, this.now());
      return this.store.transitionTask(taskId, "unknown", {}, this.now());
    }
    this.store.releaseTargetLease(attempt?.attempt.targetDeviceId ?? "", taskId);
    return this.store.transitionTask(taskId, "cancelled", {}, this.now());
  }

  private assertApproval(request: DeviceActionRequestV1, connectionRevision: string, requestDigest: string): void {
    const approval = request.approval;
    if (!approval || !isApprovalForRequest(approval, request, connectionRevision, this.policyRevision, requestDigest)
      || Date.parse(approval.expiresAt) <= Date.parse(this.now())) {
      throw new DeviceBrokerError("permission_denied", "device action requires a current exact approval");
    }
  }

  private assertRecoveryPlan(request: DeviceActionRequestV1, capability: CapabilityDescriptorV1, now = Date.parse(this.now())): void {
    const requiresPlan = capability.rollbackCapabilityId !== undefined
      || capability.sideEffect === "irreversible"
      || capability.sideEffect === "critical";
    if (!requiresPlan && !request.recoveryPlan) return;
    const plan = request.recoveryPlan;
    if (!plan || !isDeviceRecoveryPlanV1(plan)) {
      throw new DeviceBrokerError("permission_denied", "this device action requires an explicit recovery plan");
    }
    if (Date.parse(plan.deadlineAt) <= now) {
      throw new DeviceBrokerError("permission_denied", "the device recovery plan has expired");
    }
    if (capability.verificationCapabilityId !== undefined
      && plan.verificationCapabilityId !== capability.verificationCapabilityId) {
      throw new DeviceBrokerError("target_changed", "the recovery plan verification capability is not bound to the action");
    }
    if (capability.rollbackCapabilityId !== undefined
      && (plan.strategy !== "rollback_and_verify" || plan.recoveryCapabilityId !== capability.rollbackCapabilityId)) {
      throw new DeviceBrokerError("target_changed", "the recovery plan rollback capability is not bound to the action");
    }
    if (plan.targetTimer !== undefined) {
      if (capability.rollbackCapabilityId !== plan.targetTimer.rollbackCapabilityId
        || plan.recoveryCapabilityId !== plan.targetTimer.rollbackCapabilityId) {
        throw new DeviceBrokerError("target_changed", "the target recovery timer is not bound to the rollback capability");
      }
      const baselineDigest = digestObservations(plan.baselineObservationIds.map(id => {
        const observation = this.store.listObservations(request.taskId).find(item => item.id === id);
        return observation;
      }));
      if (baselineDigest !== plan.targetTimer.baselineObservationDigest) {
        throw new DeviceBrokerError("target_changed", "the target recovery timer baseline digest is stale");
      }
      if (plan.targetTimer.deadlineAt !== undefined
        && Date.parse(plan.targetTimer.deadlineAt) >= Date.parse(plan.deadlineAt)) {
        throw new DeviceBrokerError("target_changed", "the target recovery timer must expire before the recovery plan deadline");
      }
    }
    const observations = new Map(this.store.listObservations(request.taskId).map(item => [item.id, item]));
    for (const id of plan.baselineObservationIds) {
      const baseline = observations.get(id);
      if (!baseline || baseline.subjectId !== request.targetDeviceId) {
        throw new DeviceBrokerError("target_changed", "the recovery baseline is not recorded for this task and target");
      }
      if (baseline.quality !== "good" || Date.parse(baseline.observedAt) > now
        || Date.parse(baseline.receivedAt) > now || Date.parse(baseline.freshnessUntil) <= now) {
        throw new DeviceBrokerError("stale_snapshot", "the recovery baseline needs a fresh observation");
      }
    }
  }

  private assertProfileSupported(adapter: DeviceAdapter, profile: DeviceProfileV1): void {
    if (!isDeviceProfileV1(profile) || profile.adapterId !== adapter.manifest.adapterId
      || profile.adapterVersion !== adapter.manifest.adapterVersion
      || !adapter.manifest.supportedDeviceKinds.includes(profile.device.kind)
      || profile.transports.some(transport => !adapter.manifest.supportedTransports.includes(transport))) {
      throw new DeviceBrokerError("unsupported_capability", "device profile is not supported by the adapter");
    }
  }

  private requireAdapter(adapterId: string): DeviceAdapter {
    const adapter = this.adapters.get(adapterId);
    if (!adapter) throw new DeviceBrokerError("unsupported_capability", `adapter ${adapterId} is not registered`);
    return adapter;
  }

  private requireDevice(deviceId: string): DeviceProfileV1 {
    const profile = this.store.getDevice(deviceId);
    if (!profile) throw new DeviceBrokerError("missing_target", `device ${deviceId} is not registered`);
    return profile;
  }

  private shouldVerify(capability: CapabilityDescriptorV1, request: DeviceActionRequestV1): boolean {
    return capability.sideEffect !== "read_only" || Boolean(capability.verificationCapabilityId || request.expectedVerification);
  }

  private async verifyAction(
    adapter: DeviceAdapter,
    profile: DeviceProfileV1,
    capability: CapabilityDescriptorV1,
    request: DeviceActionRequestV1,
    action: DeviceActionResultV1,
    signal?: AbortSignal,
  ): Promise<DeviceVerificationResultV1> {
    if (!adapter.verify) {
      return {
        actionId: request.actionId,
        status: "not_evaluable",
        rule: request.expectedVerification ?? null,
        observationIds: action.observationIds,
        checkedAt: this.now(),
        reason: "adapter does not expose a verification operation",
      };
    }
    return adapter.verify({ profile, capability, request, action, signal });
  }

  private async armTargetTimerIfRequired(
    adapter: DeviceAdapter,
    profile: DeviceProfileV1,
    capability: CapabilityDescriptorV1,
    request: DeviceActionRequestV1,
    requestDigest: string,
    connectionRevision: string,
    signal?: AbortSignal,
  ): Promise<DeviceTargetRecoveryTimerLeaseV1 | undefined> {
    const timer = request.recoveryPlan?.targetTimer;
    if (!timer || capability.sideEffect === "read_only") return undefined;
    const existing = this.store.getTargetRecoveryTimerForAction(request.taskId, request.actionId);
    if (existing) {
      if (existing.targetDeviceId !== request.targetDeviceId
        || existing.requestDigest !== requestDigest
        || existing.connectionRevision !== connectionRevision
        || existing.timerCapabilityId !== timer.timerCapabilityId
        || existing.rollbackCapabilityId !== timer.rollbackCapabilityId
        || existing.deadlineAt !== (timer.deadlineAt ?? request.recoveryPlan!.deadlineAt)
        || existing.baselineObservationDigest !== timer.baselineObservationDigest) {
        throw new DeviceBrokerError("target_changed", "the target recovery timer is already bound to another action revision");
      }
      if (existing.status !== "armed") {
        throw new DeviceBrokerError("target_changed", "the target recovery timer cannot be armed again after it changed state");
      }
      if (Date.parse(existing.deadlineAt) <= Date.parse(this.now())) {
        throw new DeviceBrokerError("permission_denied", "the target recovery timer deadline has passed; reconcile the target before dispatch");
      }
      return existing;
    }
    if (!adapter.armTargetRecoveryTimer) {
      throw new DeviceBrokerError("unsupported_capability", "the target does not expose a recovery timer arm operation");
    }
    const lease = await adapter.armTargetRecoveryTimer({
      profile, capability, request, timer, requestDigest, connectionRevision, signal,
    });
    if (!isDeviceTargetRecoveryTimerLeaseV1(lease)
      || lease.targetDeviceId !== request.targetDeviceId
      || lease.actionId !== request.actionId
      || lease.requestDigest !== requestDigest
      || lease.connectionRevision !== connectionRevision
      || lease.timerCapabilityId !== timer.timerCapabilityId
      || lease.rollbackCapabilityId !== timer.rollbackCapabilityId
      || lease.deadlineAt !== (timer.deadlineAt ?? request.recoveryPlan.deadlineAt)
      || lease.baselineObservationDigest !== timer.baselineObservationDigest
      || lease.status !== "armed") {
      throw new DeviceBrokerError("invalid_request", "adapter returned an invalid target recovery timer lease");
    }
    const hostNow = Date.parse(this.now());
    const armedAt = Date.parse(lease.armedAt);
    const deadlineAt = Date.parse(lease.deadlineAt);
    if (!Number.isFinite(hostNow) || !Number.isFinite(armedAt) || !Number.isFinite(deadlineAt)
      || armedAt > hostNow || deadlineAt <= hostNow) {
      throw new DeviceBrokerError("invalid_request", "adapter returned a target recovery timer outside the host recovery window");
    }
    this.store.saveTargetRecoveryTimer(lease, request.taskId, this.now());
    return lease;
  }
}

function verificationFailureDetail(error: unknown): string {
  const detail = error instanceof Error && error.message ? error.message : "verification outcome is unknown";
  return detail.slice(0, 512);
}

async function adapterExecute(
  adapter: DeviceAdapter,
  profile: DeviceProfileV1,
  capability: CapabilityDescriptorV1,
  request: DeviceActionRequestV1,
  signal?: AbortSignal,
): Promise<DeviceActionResultV1> {
  return adapter.execute({ profile, capability, request, signal });
}

function isApprovalForRequest(
  approval: DeviceApprovalBindingV1,
  request: DeviceActionRequestV1,
  connectionRevision: string,
  policyRevision: string,
  requestDigest: string,
): boolean {
  return approval.approvalId === request.approvalId
    && approval.taskId === request.taskId
    && approval.actionId === request.actionId
    && approval.targetDeviceId === request.targetDeviceId
    && approval.capabilitySnapshotId === request.capabilitySnapshotId
    && approval.connectionRevision === connectionRevision
    && approval.policyRevision === policyRevision
    && approval.normalizedInputDigest === requestDigest;
}

function uncertainActionResult(actionId: string, now: string, error: unknown): DeviceActionResultV1 {
  const detail = error instanceof Error ? error.message : "adapter execution failed";
  const errorCode: DeviceErrorCodeV1 = /timeout/i.test(detail) ? "timeout" : "unknown_outcome";
  return {
    actionId,
    status: "uncertain",
    errorCode,
    redactedDetails: detail.slice(0, 512),
    startedAt: now,
    finishedAt: now,
    observationIds: [],
  };
}

export function digestRequest(request: DeviceActionRequestV1): string {
  return createHash("sha256").update(canonicalJson({
    taskId: request.taskId,
    actionId: request.actionId,
    targetDeviceId: request.targetDeviceId,
    capabilityId: request.capabilityId,
    capabilitySchemaVersion: request.capabilitySchemaVersion,
    capabilitySnapshotId: request.capabilitySnapshotId,
    normalizedInput: request.normalizedInput,
    expectedVerification: request.expectedVerification ?? null,
    ...(request.recoveryPlan === undefined ? {} : { recoveryPlan: request.recoveryPlan }),
  })).digest("hex");
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
}

function digestObservations(observations: readonly (DeviceObservationV1 | undefined)[]): string {
  return createHash("sha256").update(canonicalJson(observations.map(observation => observation ?? null))).digest("hex");
}

export function digestRecoveryBaseline(observations: readonly DeviceObservationV1[]): string {
  return digestObservations(observations);
}
