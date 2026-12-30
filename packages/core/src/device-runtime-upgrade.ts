import { randomUUID } from "node:crypto";

import {
  isDeviceLifecycleHealthRecordV1,
  isDeviceRuntimeUpgradePlanInputV1,
  isDeviceRuntimeUpgradeRecordV1,
  type DeviceLifecycleHealthRecordV1,
  type DeviceLifecycleRecordV1,
  type DeviceRuntimeUpgradePlanInputV1,
  type DeviceRuntimeUpgradeRecordV1,
  type DeviceRuntimeUpgradeStateV1,
} from "@ling-stack/contracts";

import { DeviceLifecycleError, DeviceLifecycleManager } from "./device-lifecycle.js";

export interface DeviceRuntimeUpgradeStore {
  transaction?<T>(operation: () => T): T;
  read(upgradeId: string): DeviceRuntimeUpgradeRecordV1 | undefined;
  list(ownerScope?: string, deviceId?: string): readonly DeviceRuntimeUpgradeRecordV1[];
  write(record: DeviceRuntimeUpgradeRecordV1): void;
}

export class InMemoryDeviceRuntimeUpgradeStore implements DeviceRuntimeUpgradeStore {
  readonly #records = new Map<string, DeviceRuntimeUpgradeRecordV1>();

  read(upgradeId: string): DeviceRuntimeUpgradeRecordV1 | undefined {
    return this.#records.get(upgradeId);
  }

  list(ownerScope?: string, deviceId?: string): readonly DeviceRuntimeUpgradeRecordV1[] {
    return [...this.#records.values()]
      .filter(record => ownerScope === undefined || record.ownerScope === ownerScope)
      .filter(record => deviceId === undefined || record.deviceId === deviceId)
      .sort((left, right) => left.updatedAt.localeCompare(right.updatedAt));
  }

  write(record: DeviceRuntimeUpgradeRecordV1): void {
    this.#records.set(record.upgradeId, record);
  }
}

export interface DeviceRuntimeUpgradeApplyInput {
  readonly upgrade: DeviceRuntimeUpgradeRecordV1;
}

export interface DeviceRuntimeUpgradeVerifyInput {
  readonly upgrade: DeviceRuntimeUpgradeRecordV1;
}

export interface DeviceRuntimeUpgradeRollbackInput {
  readonly upgrade: DeviceRuntimeUpgradeRecordV1;
}

/** Target-side runtime lifecycle hooks. The target owns the actual package/process operation. */
export interface DeviceRuntimeUpgradeExecutor {
  apply(input: DeviceRuntimeUpgradeApplyInput): void;
  verify(input: DeviceRuntimeUpgradeVerifyInput): DeviceLifecycleHealthRecordV1;
  rollback(input: DeviceRuntimeUpgradeRollbackInput): void;
}

export interface DeviceRuntimeUpgradeTarget {
  apply(input: DeviceRuntimeUpgradeApplyInput): void | Promise<void>;
  verify(input: DeviceRuntimeUpgradeVerifyInput): DeviceLifecycleHealthRecordV1 | Promise<DeviceLifecycleHealthRecordV1>;
  rollback(input: DeviceRuntimeUpgradeRollbackInput): void | Promise<void>;
}

export type DeviceRuntimeUpgradeErrorCode =
  | "not_found"
  | "invalid_plan"
  | "invalid_transition"
  | "owner_scope_mismatch"
  | "lifecycle_conflict"
  | "apply_failed"
  | "verification_failed"
  | "interrupted"
  | "rollback_failed"
  | "already_exists";

/** Marks whether a target-side exception may have applied the package. */
export type DeviceRuntimeUpgradeOutcome = "not_applied" | "unknown";

export class DeviceRuntimeUpgradeError extends Error {
  constructor(
    readonly code: DeviceRuntimeUpgradeErrorCode,
    message: string,
    readonly outcome: DeviceRuntimeUpgradeOutcome = "not_applied",
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "DeviceRuntimeUpgradeError";
  }
}

export interface DeviceRuntimeUpgradeManagerOptions {
  readonly lifecycle: DeviceLifecycleManager;
  readonly store?: DeviceRuntimeUpgradeStore;
  readonly resourceDelivery?: {
    read(deliveryId: string): {
      readonly state: string;
      readonly binding: { readonly runtimeId: string; readonly runtimeKind: string; readonly targetId?: string };
      readonly manifest?: { readonly kind: string; readonly resourceId: string; readonly revision: string };
    } | undefined;
  };
  readonly now?: () => string;
  readonly createUpgradeId?: () => string;
}

export class DeviceRuntimeUpgradeManager {
  readonly lifecycle: DeviceLifecycleManager;
  readonly store: DeviceRuntimeUpgradeStore;
  readonly #liveTargets = new Set<string>();
  readonly resourceDelivery?: DeviceRuntimeUpgradeManagerOptions["resourceDelivery"];
  readonly now: () => string;
  readonly createUpgradeId: () => string;

  constructor(options: DeviceRuntimeUpgradeManagerOptions) {
    this.lifecycle = options.lifecycle;
    this.store = options.store ?? new InMemoryDeviceRuntimeUpgradeStore();
    this.resourceDelivery = options.resourceDelivery;
    this.now = options.now ?? (() => new Date().toISOString());
    this.createUpgradeId = options.createUpgradeId ?? randomUUID;
    this.recoverAfterRestart();
  }

  plan(input: DeviceRuntimeUpgradePlanInputV1): DeviceRuntimeUpgradeRecordV1 {
    if (!isDeviceRuntimeUpgradePlanInputV1(input)) {
      throw new DeviceRuntimeUpgradeError("invalid_plan", "runtime upgrade plan is invalid");
    }
    const upgradeId = input.upgradeId ?? this.createUpgradeId();
    if (this.store.read(upgradeId)) {
      throw new DeviceRuntimeUpgradeError("already_exists", `runtime upgrade already exists: ${upgradeId}`);
    }
    const device = this.lifecycle.get(input.deviceId);
    if (device.ownership.ownerScope !== input.ownerScope) {
      throw new DeviceRuntimeUpgradeError("owner_scope_mismatch", "runtime upgrade owner scope does not match the device");
    }
    if (device.lifecycleRevision !== input.expectedLifecycleRevision) {
      throw new DeviceRuntimeUpgradeError("lifecycle_conflict", "runtime upgrade lifecycle revision is stale");
    }
    this.assertDispatchable(input.deviceId);
    if (device.profile.revision === input.targetProfile.revision) {
      throw new DeviceRuntimeUpgradeError("invalid_plan", "runtime upgrade target is already active");
    }
    this.assertActiveDelivery(input);
    const now = this.now();
    const record: DeviceRuntimeUpgradeRecordV1 = {
      schemaVersion: "1.0",
      upgradeId,
      ownerScope: input.ownerScope,
      deviceId: input.deviceId,
      expectedLifecycleRevision: input.expectedLifecycleRevision,
      sourceProfile: device.profile,
      sourceHealth: device.health,
      targetProfile: input.targetProfile,
      targetRuntimeVersion: input.targetRuntimeVersion,
      ...(input.resourceDeliveryId === undefined ? {} : { resourceDeliveryId: input.resourceDeliveryId }),
      binding: input.binding,
      state: "planned",
      attempt: 1,
      createdAt: now,
      updatedAt: now,
      evidenceRefs: [],
    };
    return this.write(record);
  }

  get(upgradeId: string): DeviceRuntimeUpgradeRecordV1 {
    const value = this.store.read(upgradeId);
    if (!value) throw new DeviceRuntimeUpgradeError("not_found", `runtime upgrade is not found: ${upgradeId}`);
    return value;
  }

  list(ownerScope?: string, deviceId?: string): readonly DeviceRuntimeUpgradeRecordV1[] {
    return this.store.list(ownerScope, deviceId);
  }

  execute(upgradeId: string, executor: DeviceRuntimeUpgradeExecutor): DeviceRuntimeUpgradeRecordV1;
  execute(upgradeId: string, executor: DeviceRuntimeUpgradeTarget): DeviceRuntimeUpgradeRecordV1 | Promise<DeviceRuntimeUpgradeRecordV1>;
  execute(upgradeId: string, executor: DeviceRuntimeUpgradeTarget) {
    const executing = this.commit(() => {
      const current = this.requireState(upgradeId, ["planned"]);
      this.assertCurrentLifecycle(current);
      this.assertActiveDelivery(current);
      this.assertTargetIdle(current);
      return this.write({ ...current, state: "executing", updatedAt: this.now(), failure: undefined });
    });
    return this.trackTarget(executing.deviceId, this.targetOperation(executing, "apply_failed", () => executor.apply({ upgrade: executing }), () => {
      const latest = this.get(upgradeId);
      if (latest.state !== "executing" || latest.attempt !== executing.attempt) return latest;
      const verifying = this.write({ ...executing, state: "verifying", updatedAt: this.now() });
      return this.targetOperation(verifying, "verification_failed", () => {
        this.assertCurrentLifecycle(verifying);
        this.assertActiveDelivery(verifying);
        return executor.verify({ upgrade: verifying });
      }, health => {
        const latest = this.get(upgradeId);
        if (latest.state !== "verifying" || latest.attempt !== verifying.attempt) return latest;
        return this.commit(() => this.finishVerification(verifying, health));
      });
    }));
  }

  private finishVerification(verifying: DeviceRuntimeUpgradeRecordV1, health: DeviceLifecycleHealthRecordV1) {
    if (!isDeviceLifecycleHealthRecordV1(health)
      || health.runtimeVersion !== verifying.targetRuntimeVersion
      || health.adapterVersion !== verifying.targetProfile.adapterVersion
      || health.state !== "healthy"
      || health.quality !== "good") {
      return this.fail(verifying, "verification_failed", "runtime upgrade verification did not match the requested target");
    }
    let applied: DeviceLifecycleRecordV1;
    try {
      this.assertCurrentLifecycle(verifying);
      this.assertActiveDelivery(verifying);
      applied = this.lifecycle.commitRuntimeUpgrade(
        verifying.deviceId,
        verifying.expectedLifecycleRevision,
        verifying.targetProfile,
        health,
      );
    } catch (error) {
      if (error instanceof DeviceLifecycleError || error instanceof DeviceRuntimeUpgradeError) return this.fail(verifying, "lifecycle_conflict", error.message);
      throw error;
    }
    return this.write({ ...verifying, state: "completed", appliedLifecycleRevision: applied.lifecycleRevision, updatedAt: this.now(), verification: health, failure: undefined });
  }

  markUnknown(upgradeId: string, evidenceRef = ""): DeviceRuntimeUpgradeRecordV1 {
    const current = this.requireState(upgradeId, ["executing", "verifying"]);
    return this.markUnknownInternal(current, "interrupted", evidenceRef || "runtime upgrade outcome is unknown after interruption");
  }

  retry(upgradeId: string): DeviceRuntimeUpgradeRecordV1 {
    const current = this.requireState(upgradeId, ["failed", "unknown"]);
    this.assertCurrentLifecycle(current);
    const now = this.now();
    return this.write({
      ...current,
      expectedLifecycleRevision: this.lifecycle.get(current.deviceId).lifecycleRevision,
      sourceProfile: this.lifecycle.get(current.deviceId).profile,
      sourceHealth: this.lifecycle.get(current.deviceId).health,
      state: "planned",
      attempt: current.attempt + 1,
      updatedAt: now,
      verification: undefined,
      failure: undefined,
      evidenceRefs: [...current.evidenceRefs].slice(-63),
    });
  }

  rollback(upgradeId: string, executor: DeviceRuntimeUpgradeExecutor): DeviceRuntimeUpgradeRecordV1;
  rollback(upgradeId: string, executor: DeviceRuntimeUpgradeTarget): DeviceRuntimeUpgradeRecordV1 | Promise<DeviceRuntimeUpgradeRecordV1>;
  rollback(upgradeId: string, executor: DeviceRuntimeUpgradeTarget) {
    const { current, device, rolling } = this.commit(() => {
      const current = this.requireState(upgradeId, ["completed", "failed", "unknown"]);
      const device = this.assertDispatchable(current.deviceId);
      if (device.ownership.ownerScope !== current.ownerScope) {
        throw new DeviceRuntimeUpgradeError("owner_scope_mismatch", "runtime upgrade owner scope does not match the device");
      }
      const expectedRevision = current.appliedLifecycleRevision ?? (current.state === "completed" ? undefined : current.expectedLifecycleRevision);
      if ((expectedRevision !== undefined && expectedRevision !== device.lifecycleRevision)
        || (current.state === "completed" && device.profile.revision !== current.targetProfile.revision)
        || (device.profile.revision !== current.targetProfile.revision && device.profile.revision !== current.sourceProfile.revision)) {
        throw new DeviceRuntimeUpgradeError("lifecycle_conflict", "device lifecycle or profile changed outside this runtime upgrade");
      }
      this.assertTargetIdle(current);
      const rolling = this.write({ ...current, state: "rolling_back", updatedAt: this.now(), failure: undefined });
      return { current, device, rolling };
    });
    return this.trackTarget(rolling.deviceId, this.targetOperation(rolling, "rollback_failed", () => executor.rollback({ upgrade: current }), () => this.commit(() => {
      const latest = this.get(upgradeId);
      if (latest.state !== "rolling_back" || latest.attempt !== current.attempt) return latest;
      const afterApply = this.lifecycle.get(current.deviceId);
      if (device.lifecycleRevision !== afterApply.lifecycleRevision || afterApply.ownership.ownerScope !== current.ownerScope) {
        return this.markUnknownInternal(rolling, "interrupted", "device lifecycle changed during target rollback");
      }
      try {
        this.assertDispatchable(current.deviceId);
        if (afterApply.profile.revision === current.targetProfile.revision) {
          this.lifecycle.commitRuntimeUpgrade(current.deviceId, afterApply.lifecycleRevision,
            { ...current.sourceProfile, restoredFromRevision: current.targetProfile.revision }, current.sourceHealth);
        } else if (afterApply.health.runtimeVersion !== current.sourceHealth.runtimeVersion
          || afterApply.health.adapterVersion !== current.sourceHealth.adapterVersion
          || afterApply.health.compatibilityKey !== current.sourceHealth.compatibilityKey) {
          this.lifecycle.updateHealth(current.deviceId, current.sourceHealth);
        }
      } catch (error) {
        if (error instanceof DeviceLifecycleError || error instanceof DeviceRuntimeUpgradeError) {
          return this.markUnknownInternal(rolling, "interrupted", error.message);
        }
        throw error;
      }
      return this.write({ ...rolling, state: "rolled_back", updatedAt: this.now(), failure: undefined });
    })));
  }

  private trackTarget(id: string, result: DeviceRuntimeUpgradeRecordV1 | Promise<DeviceRuntimeUpgradeRecordV1>) {
    if (!(result instanceof Promise)) return result;
    this.#liveTargets.add(id);
    return result.finally(() => { this.#liveTargets.delete(id); });
  }

  private commit<T>(operation: () => T): T {
    return this.store.transaction ? this.store.transaction(operation) : operation();
  }

  private assertTargetIdle(request: DeviceRuntimeUpgradeRecordV1): void {
    if (this.#liveTargets.has(request.deviceId) || this.store.list(request.ownerScope, request.deviceId).some(other =>
      ["executing", "verifying", "rolling_back"].includes(other.state))) {
      throw new DeviceRuntimeUpgradeError("invalid_transition", "another runtime transition is active for this device");
    }
  }

  private targetOperation<T>(
    record: DeviceRuntimeUpgradeRecordV1,
    failureCode: "apply_failed" | "verification_failed" | "rollback_failed",
    run: () => T | Promise<T>,
    settle: (value: T) => DeviceRuntimeUpgradeRecordV1 | Promise<DeviceRuntimeUpgradeRecordV1>,
  ): DeviceRuntimeUpgradeRecordV1 | Promise<DeviceRuntimeUpgradeRecordV1> {
    const failed = (error: unknown) => {
      const latest = this.get(record.upgradeId);
      if (latest.state !== record.state || latest.attempt !== record.attempt) return latest;
      if (error instanceof DeviceRuntimeUpgradeError && error.outcome === "unknown") {
        return this.markUnknownInternal(record, "interrupted", error.message);
      }
      return this.fail(record, failureCode, errorMessage(error));
    };
    let result: T | Promise<T>;
    try { result = run(); }
    catch (error) { return failed(error); }
    return result instanceof Promise ? result.then(settle, failed) : settle(result);
  }

  recoverAfterRestart(): readonly DeviceRuntimeUpgradeRecordV1[] {
    const recovered: DeviceRuntimeUpgradeRecordV1[] = [];
    for (const record of this.store.list()) {
      if (record.state !== "executing" && record.state !== "verifying" && record.state !== "rolling_back") continue;
      recovered.push(this.markUnknownInternal(record, "interrupted", "runtime upgrade was interrupted before verification completed"));
    }
    return recovered;
  }

  private assertDispatchable(deviceId: string): DeviceLifecycleRecordV1 {
    try {
      return this.lifecycle.assertDispatchable(deviceId);
    } catch (error) {
      if (error instanceof DeviceLifecycleError) {
        throw new DeviceRuntimeUpgradeError("lifecycle_conflict", error.message, "not_applied", { cause: error });
      }
      throw error;
    }
  }

  private assertActiveDelivery(plan: DeviceRuntimeUpgradePlanInputV1): void {
    if (plan.resourceDeliveryId === undefined) return;
    const delivery = this.resourceDelivery?.read(plan.resourceDeliveryId);
    if (!delivery || delivery.state !== "active" || delivery.binding.runtimeId !== plan.binding.runtimeId
      || delivery.binding.runtimeKind !== plan.binding.runtimeKind
      || (delivery.binding.targetId !== undefined && delivery.binding.targetId !== plan.deviceId)
      || (delivery.manifest?.kind === "profile" && ((delivery.binding.targetId ?? delivery.binding.runtimeId) !== plan.deviceId
        || delivery.manifest.resourceId !== plan.targetProfile.profileId || delivery.manifest.revision !== plan.targetProfile.revision))) {
      throw new DeviceRuntimeUpgradeError("invalid_plan", "runtime upgrade resource is not active for the requested target and profile");
    }
  }

  private assertCurrentLifecycle(record: DeviceRuntimeUpgradeRecordV1): void {
    const device = this.assertDispatchable(record.deviceId);
    if (device.ownership.ownerScope !== record.ownerScope) {
      throw new DeviceRuntimeUpgradeError("owner_scope_mismatch", "runtime upgrade owner scope does not match the device");
    }
    if (device.lifecycleRevision !== record.expectedLifecycleRevision || device.profile.revision !== record.sourceProfile.revision) {
      throw new DeviceRuntimeUpgradeError("lifecycle_conflict", "device lifecycle or profile changed during runtime upgrade");
    }
  }

  private requireState(upgradeId: string, states: readonly DeviceRuntimeUpgradeStateV1[]): DeviceRuntimeUpgradeRecordV1 {
    const current = this.get(upgradeId);
    if (!states.includes(current.state)) {
      throw new DeviceRuntimeUpgradeError("invalid_transition", `runtime upgrade cannot transition from ${current.state}`);
    }
    return current;
  }

  private markUnknownInternal(record: DeviceRuntimeUpgradeRecordV1, code: "interrupted", message: string): DeviceRuntimeUpgradeRecordV1 {
    return this.write({
      ...record,
      state: "unknown",
      updatedAt: this.now(),
      failure: { code, message: message.slice(0, 1024), at: this.now() },
    });
  }

  private fail(record: DeviceRuntimeUpgradeRecordV1, code: Exclude<import("@ling-stack/contracts").DeviceRuntimeUpgradeFailureCodeV1, "binding_mismatch" | "interrupted">, message: string): DeviceRuntimeUpgradeRecordV1 {
    return this.write({
      ...record,
      state: "failed",
      updatedAt: this.now(),
      failure: { code, message: message.slice(0, 1024), at: this.now() },
    });
  }

  private write(record: DeviceRuntimeUpgradeRecordV1): DeviceRuntimeUpgradeRecordV1 {
    if (!isDeviceRuntimeUpgradeRecordV1(record)) {
      throw new DeviceRuntimeUpgradeError("invalid_plan", "runtime upgrade record is invalid");
    }
    this.store.write(record);
    return record;
  }
}

function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 1024);
}
