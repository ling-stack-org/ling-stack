import { createHash } from "node:crypto";

import {
  isDeviceRecoveryExecutorBindingV1,
  isDeviceRecoveryExecutionReceiptV1,
  isDeviceRecoveryExecutionRequestV1,
  type DeviceRecoveryAttemptStatusV1,
  type DeviceRecoveryExecutorBindingV1,
  type DeviceRecoveryExecutionReceiptV1,
  type DeviceRecoveryExecutionRequestV1,
} from "@ling-stack/contracts";

export interface DeviceRecoveryRecordV1 {
  readonly schemaVersion: "1.0";
  readonly request: DeviceRecoveryExecutionRequestV1;
  readonly requestDigest: string;
  readonly status: DeviceRecoveryAttemptStatusV1;
  readonly attempts: number;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lastReceipt?: DeviceRecoveryExecutionReceiptV1;
}

export type DeviceRecoveryExecutionOutcomeV1 = {
  readonly status: "verified" | "failed" | "unknown";
  readonly evidenceRefs?: readonly string[];
  readonly errorCode?: string;
};

export interface DeviceRecoveryExecutorV1 {
  readonly binding: DeviceRecoveryExecutorBindingV1;
  execute(input: {
    readonly request: DeviceRecoveryExecutionRequestV1;
    readonly attemptNumber: number;
    /** Stop any remaining work at the deadline. A dispatched action may still have taken effect. */
    readonly signal: AbortSignal;
  }): Promise<DeviceRecoveryExecutionOutcomeV1>;
}

/** Installation-local executor lookup used by the Daemon recovery boundary. */
export interface DeviceRecoveryExecutorRegistryV1 {
  get(recoveryId: string, binding: DeviceRecoveryExecutorBindingV1): DeviceRecoveryExecutorV1 | undefined;
}

/**
 * Process-local registry for executors installed by an adapter/runtime.
 *
 * Recovery records are durable, while executor instances are deliberately
 * ephemeral.  A reconnect therefore replaces the instance under the same
 * recovery id and the route still derives the binding from the durable
 * request.  A stale instance can never be returned for a different binding.
 */
export class InMemoryDeviceRecoveryExecutorRegistry implements DeviceRecoveryExecutorRegistryV1 {
  readonly #executors = new Map<string, DeviceRecoveryExecutorV1>();

  register(recoveryId: string, executor: DeviceRecoveryExecutorV1): void {
    if (!isNonEmptyText(recoveryId, 256)) {
      throw new DeviceRecoveryRuntimeError("invalid_request", "recovery executor id is invalid");
    }
    if (!executor || !isDeviceRecoveryExecutorBindingV1(executor.binding)
      || typeof executor.execute !== "function") {
      throw new DeviceRecoveryRuntimeError("invalid_request", "recovery executor is invalid");
    }
    this.#executors.set(recoveryId, executor);
  }

  get(recoveryId: string, binding: DeviceRecoveryExecutorBindingV1): DeviceRecoveryExecutorV1 | undefined {
    const executor = this.#executors.get(recoveryId);
    if (!executor || !sameBinding(executor.binding, binding)) return undefined;
    return executor;
  }

  /** Removes only the currently bound executor; stale disconnects are ignored. */
  unregister(recoveryId: string, binding?: DeviceRecoveryExecutorBindingV1): boolean {
    const current = this.#executors.get(recoveryId);
    if (!current || (binding !== undefined && !sameBinding(current.binding, binding))) return false;
    this.#executors.delete(recoveryId);
    return true;
  }

  clear(): void {
    this.#executors.clear();
  }
}

export interface DeviceRecoveryStoreV1 {
  get(recoveryId: string): DeviceRecoveryRecordV1 | undefined;
  list(): readonly DeviceRecoveryRecordV1[];
  save(record: DeviceRecoveryRecordV1, expectedRevision?: number): DeviceRecoveryRecordV1;
}

/** An owner supplies the approved scope. The runtime timestamps its first request. */
export type DeviceRecoveryAttemptResolver = (attemptId: string) => Omit<DeviceRecoveryExecutionRequestV1, "requestedAt">;

export type DeviceRecoveryRuntimeErrorCodeV1 =
  | "invalid_request"
  | "not_found"
  | "conflict"
  | "deadline_expired"
  | "attempts_exhausted"
  | "already_running"
  | "executor_binding_mismatch"
  | "invalid_outcome"
  | "store_conflict";

export class DeviceRecoveryRuntimeError extends Error {
  constructor(readonly code: DeviceRecoveryRuntimeErrorCodeV1, message: string) {
    super(message);
    this.name = "DeviceRecoveryRuntimeError";
  }
}

export class InMemoryDeviceRecoveryStore implements DeviceRecoveryStoreV1 {
  readonly #records = new Map<string, DeviceRecoveryRecordV1>();

  get(recoveryId: string): DeviceRecoveryRecordV1 | undefined {
    const record = this.#records.get(recoveryId);
    return record ? cloneRecord(record) : undefined;
  }

  list(): readonly DeviceRecoveryRecordV1[] {
    return [...this.#records.values()].map(cloneRecord);
  }

  save(record: DeviceRecoveryRecordV1, expectedRevision?: number): DeviceRecoveryRecordV1 {
    const current = this.#records.get(record.request.recoveryId);
    if (expectedRevision !== undefined && (!current || current.revision !== expectedRevision)) {
      throw new DeviceRecoveryRuntimeError("store_conflict", "recovery record revision changed");
    }
    if (current && record.revision !== current.revision + 1) {
      throw new DeviceRecoveryRuntimeError("store_conflict", "recovery record revision is stale");
    }
    if (!current && record.revision !== 1) {
      throw new DeviceRecoveryRuntimeError("store_conflict", "recovery record must start at revision one");
    }
    const stored = cloneRecord(record);
    this.#records.set(record.request.recoveryId, stored);
    return cloneRecord(stored);
  }
}

/**
 * Owns recovery-attempt state without selecting a transport or adapter. A
 * running attempt is persisted before the injected executor is called. On a
 * process restart it becomes unknown, so recovery is never replayed silently.
 */
export class DeviceRecoveryRuntime {
  readonly store: DeviceRecoveryStoreV1;
  readonly now: () => string;
  readonly #resolveAttempt?: DeviceRecoveryAttemptResolver;

  constructor(options: {
    readonly store?: DeviceRecoveryStoreV1;
    readonly now?: () => string;
    readonly resolveAttempt?: DeviceRecoveryAttemptResolver;
  } = {}) {
    this.store = options.store ?? new InMemoryDeviceRecoveryStore();
    this.now = options.now ?? (() => new Date().toISOString());
    this.#resolveAttempt = options.resolveAttempt;
  }

  createFromAttempt(originalAttemptId: string): DeviceRecoveryRecordV1 {
    if (!this.#resolveAttempt || !isNonEmptyText(originalAttemptId, 256)) {
      throw new DeviceRecoveryRuntimeError("invalid_request", "a local recovery source and attempt id are required");
    }
    const source = this.#resolveAttempt(originalAttemptId);
    const requestedAt = this.store.get(source.recoveryId)?.request.requestedAt ?? this.now();
    const request = { ...source, requestedAt };
    assertRequest(request);
    return this.persist(request);
  }

  create(request: DeviceRecoveryExecutionRequestV1): DeviceRecoveryRecordV1 {
    assertRequest(request);
    this.assertApprovedSource(request);
    return this.persist(request);
  }

  assertApprovedSource(request: DeviceRecoveryExecutionRequestV1): void {
    if (!this.#resolveAttempt) return;
    const source = this.#resolveAttempt(request.originalAttemptId);
    if (digest({ ...source, requestedAt: request.requestedAt }) !== digest(request)) {
      throw new DeviceRecoveryRuntimeError("conflict", "recovery does not match the approved attempt");
    }
  }

  private persist(request: DeviceRecoveryExecutionRequestV1): DeviceRecoveryRecordV1 {
    const now = this.now();
    if (Date.parse(request.plan.deadlineAt) <= Date.parse(now)) {
      throw new DeviceRecoveryRuntimeError("deadline_expired", "recovery plan deadline has passed");
    }
    const requestDigest = digest(request);
    const existing = this.store.get(request.recoveryId);
    if (existing) {
      if (existing.requestDigest !== requestDigest) {
        throw new DeviceRecoveryRuntimeError("conflict", "recovery id is bound to another request");
      }
      return existing;
    }
    return this.store.save({
      schemaVersion: "1.0",
      request: cloneRequest(request),
      requestDigest,
      status: "planned",
      attempts: 0,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    });
  }

  get(recoveryId: string): DeviceRecoveryRecordV1 {
    const record = this.store.get(recoveryId);
    if (!record) throw new DeviceRecoveryRuntimeError("not_found", `recovery record is not known: ${recoveryId}`);
    return record;
  }

  list(): readonly DeviceRecoveryRecordV1[] {
    return this.store.list();
  }

  async execute(recoveryId: string, executor: DeviceRecoveryExecutorV1): Promise<DeviceRecoveryRecordV1> {
    const current = this.get(recoveryId);
    if (["verified", "failed", "exhausted"].includes(current.status)) return current;
    if (current.status === "running") {
      throw new DeviceRecoveryRuntimeError("already_running", "recovery attempt is already running");
    }
    if (current.status === "unknown") {
      throw new DeviceRecoveryRuntimeError("conflict", "unknown recovery requires an explicit retry");
    }
    assertExecutorBinding(executor, current.request);
    const now = this.now();
    if (Date.parse(current.request.plan.deadlineAt) <= Date.parse(now)) {
      return this.settleExpired(current, now, "deadline_expired");
    }
    if (current.attempts >= current.request.plan.maxAttempts) {
      return this.settleExpired(current, now, "max_attempts");
    }
    this.assertApprovedSource(current.request);
    const attemptNumber = current.attempts + 1;
    const running = this.store.save({
      ...current,
      status: "running",
      attempts: attemptNumber,
      revision: current.revision + 1,
      updatedAt: now,
    }, current.revision);
    const deadline = Date.parse(running.request.plan.deadlineAt);
    const issuedAt = this.now();
    if (Date.parse(issuedAt) >= deadline) return this.settleExpired(running, issuedAt, "deadline_expired");
    const outcome = await this.runExecutor(running, executor, deadline, Date.parse(issuedAt));
    const completedAt = this.now();
    const attempt = {
      schemaVersion: "1.0" as const,
      recoveryId,
      attemptNumber,
      issuedAt: running.updatedAt,
      completedAt,
    };
    let receipt: DeviceRecoveryExecutionReceiptV1 | undefined;
    try {
      assertOutcome(outcome);
      const candidate = {
        ...attempt,
        status: outcome.status,
        evidenceRefs: [...(outcome.evidenceRefs ?? [])],
        ...(outcome.errorCode === undefined ? {} : { errorCode: outcome.errorCode }),
      };
      if (!isDeviceRecoveryExecutionReceiptV1(candidate)) {
        throw new DeviceRecoveryRuntimeError("invalid_outcome", "recovery executor returned an invalid receipt");
      }
      receipt = candidate;
      if (receipt.status !== "unknown") this.assertApprovedSource(running.request);
    } catch (error) {
      // A valid receipt from a superseded route remains evidence of the attempt.
      // It cannot establish the outcome on the currently approved target.
      this.store.save({
        ...running,
        status: "unknown",
        revision: running.revision + 1,
        updatedAt: completedAt,
        lastReceipt: {
          ...attempt,
          status: "unknown",
          evidenceRefs: receipt?.evidenceRefs ?? [],
          errorCode: receipt ? "source_changed" : "invalid_outcome",
        },
      }, running.revision);
      throw error;
    }
    return this.store.save({
      ...running,
      status: receipt.status,
      revision: running.revision + 1,
      updatedAt: completedAt,
      lastReceipt: receipt,
    }, running.revision);
  }

  private async runExecutor(
    running: DeviceRecoveryRecordV1,
    executor: DeviceRecoveryExecutorV1,
    deadline: number,
    started: number,
  ): Promise<DeviceRecoveryExecutionOutcomeV1> {
    const controller = new AbortController();
    const expired = { status: "unknown", errorCode: "deadline_expired" } as const;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<DeviceRecoveryExecutionOutcomeV1>(resolve => {
      // Node clamps a timeout beyond the signed 32-bit range to one millisecond.
      const schedule = (remaining: number) => {
        timer = setTimeout(() => {
          const left = deadline - Date.parse(this.now());
          if (left > 0) return schedule(left);
          resolve(expired);
          controller.abort();
        }, Math.min(remaining, 2_147_483_647));
      };
      schedule(deadline - started);
    });
    try {
      const result = await Promise.race([timeout, executor.execute({
        request: cloneRequest(running.request), attemptNumber: running.attempts, signal: controller.signal,
      })]);
      // A blocked event loop can deliver a completion before the overdue timer runs.
      return Date.parse(this.now()) >= deadline ? expired : result;
    } catch {
      return { status: "unknown", errorCode: "executor_failed" };
    } finally {
      clearTimeout(timer);
    }
  }

  retryUnknown(recoveryId: string): DeviceRecoveryRecordV1 {
    const current = this.get(recoveryId);
    if (current.status !== "unknown") {
      throw new DeviceRecoveryRuntimeError("conflict", "only an unknown recovery can be retried");
    }
    const now = this.now();
    if (Date.parse(current.request.plan.deadlineAt) <= Date.parse(now)) {
      return this.settleExpired(current, now, "deadline_expired");
    }
    if (current.attempts >= current.request.plan.maxAttempts) {
      return this.settleExpired(current, now, "max_attempts");
    }
    this.assertApprovedSource(current.request);
    return this.store.save({ ...current, status: "planned", revision: current.revision + 1, updatedAt: now }, current.revision);
  }

  /** Marks an interrupted running call unknown without invoking the executor. */
  recoverAfterRestart(): readonly string[] {
    const recovered: string[] = [];
    for (const current of this.store.list()) {
      if (current.status !== "running") continue;
      const now = this.now();
      const receipt: DeviceRecoveryExecutionReceiptV1 = {
        schemaVersion: "1.0",
        recoveryId: current.request.recoveryId,
        status: "unknown",
        attemptNumber: Math.max(1, current.attempts),
        issuedAt: current.updatedAt,
        completedAt: now,
        evidenceRefs: [],
        errorCode: "process_restarted",
      };
      this.store.save({
        ...current,
        status: "unknown",
        revision: current.revision + 1,
        updatedAt: now,
        lastReceipt: receipt,
      }, current.revision);
      recovered.push(current.request.recoveryId);
    }
    return recovered;
  }

  private settleExpired(current: DeviceRecoveryRecordV1, now: string, errorCode: string): DeviceRecoveryRecordV1 {
    const receipt: DeviceRecoveryExecutionReceiptV1 = {
      schemaVersion: "1.0",
      recoveryId: current.request.recoveryId,
      status: "exhausted",
      attemptNumber: Math.max(1, current.attempts),
      issuedAt: current.updatedAt,
      completedAt: now,
      evidenceRefs: [],
      errorCode,
    };
    return this.store.save({
      ...current,
      status: "exhausted",
      revision: current.revision + 1,
      updatedAt: now,
      lastReceipt: receipt,
    }, current.revision);
  }
}

function assertRequest(value: unknown): asserts value is DeviceRecoveryExecutionRequestV1 {
  if (!isDeviceRecoveryExecutionRequestV1(value)) {
    throw new DeviceRecoveryRuntimeError("invalid_request", "recovery execution request is invalid");
  }
}

function assertExecutorBinding(
  executor: DeviceRecoveryExecutorV1,
  request: DeviceRecoveryExecutionRequestV1,
): void {
  if (!isDeviceRecoveryExecutorBindingV1(executor.binding)
    || executor.binding.targetDeviceId !== request.targetDeviceId
    || executor.binding.ownerKind !== request.ownerKind
    || executor.binding.ownerId !== request.ownerId
    || executor.binding.routeRevision !== request.routeRevision
    || executor.binding.connectionRevision !== request.connectionRevision) {
    throw new DeviceRecoveryRuntimeError(
      "executor_binding_mismatch",
      "recovery executor is not bound to the requested target route",
    );
  }
}

function sameBinding(left: DeviceRecoveryExecutorBindingV1, right: DeviceRecoveryExecutorBindingV1): boolean {
  return left.targetDeviceId === right.targetDeviceId
    && left.ownerKind === right.ownerKind
    && left.ownerId === right.ownerId
    && left.routeRevision === right.routeRevision
    && left.connectionRevision === right.connectionRevision;
}

function isNonEmptyText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max && value.trim() === value;
}

function assertOutcome(value: DeviceRecoveryExecutionOutcomeV1): void {
  if (!value || !["verified", "failed", "unknown"].includes(value.status)) {
    throw new DeviceRecoveryRuntimeError("invalid_outcome", "recovery executor returned an invalid status");
  }
  const evidenceRefs = value.evidenceRefs ?? [];
  if (!Array.isArray(evidenceRefs) || new Set(evidenceRefs).size !== evidenceRefs.length || evidenceRefs.some(ref => !isNonEmptyText(ref, 512))) {
    throw new DeviceRecoveryRuntimeError("invalid_outcome", "recovery executor returned invalid evidence references");
  }
  if (value.errorCode !== undefined && !isNonEmptyText(value.errorCode, 128)) {
    throw new DeviceRecoveryRuntimeError("invalid_outcome", "recovery executor returned an invalid error code");
  }
  if (value.status === "verified" && evidenceRefs.length === 0) {
    throw new DeviceRecoveryRuntimeError("invalid_outcome", "verified recovery requires evidence");
  }
}

function cloneRequest(request: DeviceRecoveryExecutionRequestV1): DeviceRecoveryExecutionRequestV1 {
  return structuredClone(request);
}

function cloneRecord(record: DeviceRecoveryRecordV1): DeviceRecoveryRecordV1 {
  return {
    ...record,
    request: cloneRequest(record.request),
    ...(record.lastReceipt === undefined ? {} : { lastReceipt: { ...record.lastReceipt, evidenceRefs: [...record.lastReceipt.evidenceRefs] } }),
  };
}

function digest(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
}
