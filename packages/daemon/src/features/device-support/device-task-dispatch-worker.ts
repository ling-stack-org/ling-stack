import {
  DeviceBrokerError,
  DeviceCapabilityBroker,
  type SqliteDeviceSupportStore,
} from "@ling-stack/core";
import type { DeviceActionResultV1 } from "@ling-stack/contracts";

export interface DeviceTaskDispatchWorkerOptions {
  readonly broker: DeviceCapabilityBroker;
  readonly store: SqliteDeviceSupportStore;
  readonly now?: () => string;
  readonly pollIntervalMs?: number;
  readonly onError?: (error: unknown) => void;
}

export interface DeviceTaskDispatchDrainResult {
  readonly dispatched: number;
  readonly failed: number;
  readonly skipped: number;
}

/** Resumes approved prepared device attempts and delegates them to the owning broker. */
export class DeviceTaskDispatchWorker {
  readonly broker: DeviceCapabilityBroker;
  readonly store: SqliteDeviceSupportStore;
  readonly now: () => string;
  readonly pollIntervalMs: number;
  readonly onError?: (error: unknown) => void;
  readonly #inFlight = new Set<string>();
  #timer?: NodeJS.Timeout;

  constructor(options: DeviceTaskDispatchWorkerOptions) {
    this.broker = options.broker;
    this.store = options.store;
    this.now = options.now ?? (() => new Date().toISOString());
    this.pollIntervalMs = options.pollIntervalMs ?? 250;
    this.onError = options.onError;
  }

  start(dispatchTasks = true): void {
    if (this.#timer) return;
    this.#timer = setInterval(() => {
      void this.drainOnce(32, dispatchTasks || this.broker.adapters.list().length > 0, !dispatchTasks).catch(error => this.onError?.(error));
    }, this.pollIntervalMs);
    this.#timer.unref();
  }

  stop(): void {
    if (!this.#timer) return;
    clearInterval(this.#timer);
    this.#timer = undefined;
  }

  async drainOnce(limit = 32, dispatchTasks = true, registeredOnly = false): Promise<DeviceTaskDispatchDrainResult> {
    if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error("device dispatch limit must be positive");
    let dispatched = 0;
    let failed = 0;
    let skipped = 0;
    const candidates = registeredOnly
      ? this.store.listApprovedTasksForAdapters(this.broker.adapters.list().map(adapter => adapter.manifest.adapterId), limit)
      : dispatchTasks ? this.store.listTasks() : [];
    for (const task of candidates) {
      if (dispatched + failed >= limit) break;
      if (!["planning", "awaiting_approval", "partial", "unknown"].includes(task.status)) {
        skipped += 1;
        continue;
      }
      const record = this.store.getActiveAttempt(task.id);
      if (!record || record.attempt.status !== "prepared" || !record.request.approval) {
        skipped += 1;
        continue;
      }
      if (registeredOnly && !this.broker.adapters.get(this.store.getDevice(record.request.targetDeviceId)?.adapterId ?? "")) {
        skipped += 1;
        continue;
      }
      if (this.#inFlight.has(record.attempt.attemptId)) {
        skipped += 1;
        continue;
      }
      this.#inFlight.add(record.attempt.attemptId);
      try {
        await this.broker.execute(record.request);
        dispatched += 1;
      } catch (error) {
        failed += 1;
        this.recordDispatchFailure(record.attempt.attemptId, record.attempt.actionId, task.id, error);
      } finally {
        this.#inFlight.delete(record.attempt.attemptId);
      }
    }
    this.broker.commandEvents?.drain(limit);
    return { dispatched, failed, skipped };
  }

  private recordDispatchFailure(attemptId: string, actionId: string, taskId: string, error: unknown): void {
    const errorCode = error instanceof DeviceBrokerError ? error.code : "unknown_outcome";
    const now = this.now();
    const receipt: DeviceActionResultV1 = {
      actionId,
      status: "rejected",
      errorCode,
      redactedDetails: "device dispatch was rejected before adapter execution",
      startedAt: now,
      finishedAt: now,
      observationIds: [],
    };
    const current = this.store.getAttempt(attemptId);
    if (!current || current.attempt.status !== "prepared") return;
    this.store.updateAttempt(attemptId, { status: "failed", receipt }, now);
    const task = this.store.getTask(taskId);
    if (task && ["planning", "awaiting_approval", "partial", "unknown"].includes(task.status)) {
      this.store.transitionTask(taskId, "failed", {}, now);
    }
  }
}
