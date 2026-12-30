import { createHash, randomUUID } from "node:crypto";

import {
  isPcInstallerApprovalV1,
  isPcInstallerBindingV1,
  isPcInstallerPlanInputV1,
  isPcInstallerReadbackV1,
  isPcInstallerRecordV1,
  isPcInstallerScopeV1,
  type PcInstallerApprovalV1,
  type PcInstallerBindingV1,
  type PcInstallerOperationV1,
  type PcInstallerPlanInputV1,
  type PcInstallerReadbackV1,
  type PcInstallerRecordV1,
  type PcInstallerScopeV1,
  type PcInstallerStateV1,
} from "@ling-stack/contracts";

export interface PcInstallerStoreV1 {
  read(installerId: string): PcInstallerRecordV1 | undefined;
  list(ownerScope?: string, deviceId?: string): readonly PcInstallerRecordV1[];
  write(record: PcInstallerRecordV1): void;
  transaction?<T>(operation: () => T): T;
}

export class InMemoryPcInstallerStore implements PcInstallerStoreV1 {
  readonly #records = new Map<string, PcInstallerRecordV1>();

  read(installerId: string): PcInstallerRecordV1 | undefined {
    const record = this.#records.get(installerId);
    return record && structuredClone(record);
  }

  list(ownerScope?: string, deviceId?: string): readonly PcInstallerRecordV1[] {
    return [...this.#records.values()]
      .filter(record => ownerScope === undefined || record.ownerScope === ownerScope)
      .filter(record => deviceId === undefined || record.deviceId === deviceId)
      .map(record => structuredClone(record));
  }

  write(record: PcInstallerRecordV1): void { this.#records.set(record.installerId, structuredClone(record)); }
}

export type PcInstallerErrorCodeV1 =
  | "invalid_request"
  | "not_found"
  | "invalid_transition"
  | "approval_mismatch"
  | "scope_not_allowlisted"
  | "binding_mismatch"
  | "readback_mismatch"
  | "execution_failed"
  | "unknown_outcome";

export class PcInstallerError extends Error {
  constructor(
    readonly code: PcInstallerErrorCodeV1,
    message: string,
    readonly outcome: "not_applied" | "unknown" = "not_applied",
  ) {
    super(message);
    this.name = "PcInstallerError";
  }
}

export interface PcInstallerExecutionInputV1 { readonly record: PcInstallerRecordV1 }

/** Target-side typed installer boundary. No shell command or free-form argv crosses this interface. */
export interface PcInstallerExecutorV1 {
  readonly binding: PcInstallerBindingV1;
  install(input: PcInstallerExecutionInputV1): void | Promise<void>;
  update(input: PcInstallerExecutionInputV1): void | Promise<void>;
  revoke(input: PcInstallerExecutionInputV1): void | Promise<void>;
  uninstall(input: PcInstallerExecutionInputV1): void | Promise<void>;
  readback(input: PcInstallerExecutionInputV1): PcInstallerReadbackV1 | Promise<PcInstallerReadbackV1>;
}

export interface PcInstallerManagerOptionsV1 {
  readonly store?: PcInstallerStoreV1;
  readonly allowedScopes: readonly PcInstallerScopeV1[];
  readonly now?: () => string;
  readonly createInstallerId?: () => string;
}

export class PcInstallerManager {
  readonly store: PcInstallerStoreV1;
  readonly allowedScopes: readonly PcInstallerScopeV1[];
  readonly now: () => string;
  readonly createInstallerId: () => string;

  constructor(options: PcInstallerManagerOptionsV1) {
    if (!Array.isArray(options.allowedScopes) || options.allowedScopes.length === 0 || options.allowedScopes.some(scope => !isPcInstallerScopeV1(scope))) {
      throw new PcInstallerError("invalid_request", "at least one valid PC installer scope is required");
    }
    this.store = options.store ?? new InMemoryPcInstallerStore();
    this.allowedScopes = options.allowedScopes.map(scope => structuredClone(scope));
    this.now = options.now ?? (() => new Date().toISOString());
    this.createInstallerId = options.createInstallerId ?? randomUUID;
  }

  plan(input: PcInstallerPlanInputV1): PcInstallerRecordV1 {
    if (!isPcInstallerPlanInputV1(input)) throw new PcInstallerError("invalid_request", "PC installer plan is invalid");
    this.assertScope(input.scope);
    if (input.binding.stableHostId.trim().length === 0 || input.binding.connectionRevision.trim().length === 0) {
      throw new PcInstallerError("invalid_request", "stable host and connection revision are required");
    }
    const installerId = input.installerId ?? this.createInstallerId();
    if (this.store.read(installerId)) throw new PcInstallerError("invalid_request", `PC installer id already exists: ${installerId}`);
    const now = this.now();
    const record: PcInstallerRecordV1 = {
      schemaVersion: "1.0",
      installerId,
      ownerScope: input.ownerScope,
      deviceId: input.deviceId,
      operation: input.operation,
      package: input.package,
      binding: input.binding,
      scope: input.scope,
      actionDigest: actionDigest(input),
      state: "planned",
      attempt: 1,
      createdAt: now,
      updatedAt: now,
      evidenceRefs: [],
    };
    return this.write(record);
  }

  get(installerId: string): PcInstallerRecordV1 {
    const record = this.store.read(installerId);
    if (!record) throw new PcInstallerError("not_found", `PC installer record is not known: ${installerId}`);
    return record;
  }

  list(ownerScope?: string, deviceId?: string): readonly PcInstallerRecordV1[] { return this.store.list(ownerScope, deviceId); }

  approve(installerId: string, approval: PcInstallerApprovalV1): PcInstallerRecordV1 {
    const current = this.requireState(installerId, ["planned", "approved"]);
    if (current.state === "approved" && current.approval && Date.parse(current.approval.expiresAt) > Date.parse(this.now())) {
      throw new PcInstallerError("invalid_transition", "PC installer already has a current approval");
    }
    const candidate = { ...current, state: "approved" as const, approval: structuredClone(approval), updatedAt: this.now(), failure: undefined };
    this.assertApproval(candidate, current);
    if (current.approval?.approvalId === approval.approvalId) {
      throw new PcInstallerError("approval_mismatch", "PC installer approval must use a new approval id");
    }
    return this.write(candidate, current);
  }

  /** An interrupted installer must be reconciled by readback before another operation. */
  recoverAfterRestart(): readonly PcInstallerRecordV1[] {
    const recovered: PcInstallerRecordV1[] = [];
    for (const current of this.store.list()) {
      if (current.state !== "executing" && current.state !== "verifying") continue;
      const failure = failureRecord("unknown_outcome", undefined, this.now());
      recovered.push(this.write({ ...current, state: "unknown", updatedAt: failure.at, failure }, current));
    }
    return recovered;
  }

  async execute(installerId: string, executor: PcInstallerExecutorV1): Promise<PcInstallerRecordV1> {
    const current = this.requireState(installerId, ["approved"]);
    this.assertExecutor(current, executor);
    const executing = this.write({ ...current, state: "executing", attempt: current.attempt + 1, updatedAt: this.now(), failure: undefined }, current);
    try {
      // Committing the intent may consume the remaining approval window.
      this.assertApproval(executing, current);
      await this.operation(executor, executing);
    } catch (error) {
      const unknown = !(error instanceof PcInstallerError) || error.outcome === "unknown";
      const failure = failureRecord(unknown ? "unknown_outcome" : "execution_failed", error, this.now());
      return this.write({ ...executing, state: unknown ? "unknown" : "failed", updatedAt: failure.at, failure }, executing);
    }
    const verifying = this.write({ ...executing, state: "verifying", updatedAt: this.now() }, executing);
    let readback: PcInstallerReadbackV1;
    try {
      readback = await executor.readback({ record: verifying });
    } catch (error) {
      const failure = failureRecord("unknown_outcome", error, this.now());
      return this.write({ ...verifying, state: "unknown", updatedAt: failure.at, failure }, verifying);
    }
    try {
      this.assertReadback(verifying, readback, verifying.updatedAt);
    } catch (error) {
      const failure = failureRecord("readback_mismatch", error, this.now());
      return this.write({ ...verifying, state: "failed", updatedAt: failure.at, readback: undefined, failure }, verifying);
    }
    if (readback.state !== expectedReadbackState(verifying.operation)) {
      const failure = failureRecord("readback_mismatch", new PcInstallerError("readback_mismatch", "installer readback does not match the requested operation"), this.now());
      return this.write({ ...verifying, state: "failed", updatedAt: failure.at, readback, failure }, verifying);
    }
    return this.write({ ...verifying, state: terminalState(verifying.operation), updatedAt: readback.observedAt, readback, failure: undefined }, verifying);
  }

  /**
   * Reconcile an unknown effect with a fresh target readback and fresh approval.
   * If the desired state is already present, this settles without another call.
   */
  async retry(installerId: string, executor: PcInstallerExecutorV1, approval: PcInstallerApprovalV1): Promise<PcInstallerRecordV1> {
    const current = this.requireState(installerId, ["unknown", "failed"]);
    this.assertExecutor(current, executor);
    const startedAt = this.now();
    let readback: PcInstallerReadbackV1;
    try {
      readback = await executor.readback({ record: current });
    } catch (error) {
      const failure = failureRecord("unknown_outcome", error, this.now());
      return this.write({ ...current, state: "unknown", updatedAt: failure.at, failure }, current);
    }
    this.assertReadback(current, readback, startedAt);
    if (readback.state === expectedReadbackState(current.operation)) {
      return this.write({ ...current, state: terminalState(current.operation), updatedAt: readback.observedAt, readback, failure: undefined }, current);
    }
    if (current.approval?.approvalId === approval.approvalId) {
      throw new PcInstallerError("approval_mismatch", "PC installer retry requires a fresh approval id");
    }
    const approved = this.write({ ...current, state: "approved", updatedAt: this.now(), approval: structuredClone(approval), readback, failure: undefined }, current);
    return this.execute(approved.installerId, executor);
  }

  private async operation(executor: PcInstallerExecutorV1, record: PcInstallerRecordV1): Promise<void> {
    const input = { record };
    if (record.operation === "install") return executor.install(input);
    if (record.operation === "update") return executor.update(input);
    if (record.operation === "revoke") return executor.revoke(input);
    return executor.uninstall(input);
  }

  private assertScope(scope: PcInstallerScopeV1): void {
    if (!this.allowedScopes.some(candidate => candidate.scopeId === scope.scopeId && candidate.root === scope.root && candidate.privilege === scope.privilege)) {
      throw new PcInstallerError("scope_not_allowlisted", "PC installer scope is not allowlisted");
    }
  }

  private assertExecutor(record: PcInstallerRecordV1, executor: PcInstallerExecutorV1): void {
    this.assertScope(record.scope);
    if (actionDigest(record) !== record.actionDigest) {
      throw new PcInstallerError("approval_mismatch", "PC installer action no longer matches the reviewed plan");
    }
    if (!executor || !isPcInstallerBindingV1(executor.binding)
      || executor.binding.stableHostId !== record.binding.stableHostId
      || executor.binding.connectionRevision !== record.binding.connectionRevision
      || executor.binding.scopeId !== record.binding.scopeId) {
      throw new PcInstallerError("binding_mismatch", "PC installer executor binding does not match the approved host");
    }
  }

  private assertApproval(record: PcInstallerRecordV1, previous: PcInstallerRecordV1): void {
    this.assertScope(record.scope);
    const approval = record.approval;
    const now = Date.parse(this.now());
    if (!isPcInstallerApprovalV1(approval) || approval.actionDigest !== record.actionDigest || actionDigest(record) !== record.actionDigest
      || Date.parse(approval.approvedAt) < Date.parse(record.createdAt)
      || Date.parse(approval.approvedAt) > now || Date.parse(approval.expiresAt) <= now
      || (record.state === "approved" && Date.parse(approval.approvedAt) < Date.parse(previous.updatedAt))) {
      throw new PcInstallerError("approval_mismatch", "PC installer approval is missing, stale, or bound to another action");
    }
  }

  private assertReadback(record: PcInstallerRecordV1, readback: PcInstallerReadbackV1, startedAt: string): void {
    if (!isPcInstallerReadbackV1(readback)
      || Date.parse(readback.observedAt) < Date.parse(startedAt) || Date.parse(readback.observedAt) > Date.parse(this.now())
      || readback.package.packageId !== record.package.packageId
      || readback.package.version !== record.package.version
      || readback.package.contentSha256 !== record.package.contentSha256
      || readback.binding.stableHostId !== record.binding.stableHostId
      || readback.binding.connectionRevision !== record.binding.connectionRevision
      || readback.binding.scopeId !== record.binding.scopeId) {
      throw new PcInstallerError("readback_mismatch", "PC installer readback does not match the package or stable host");
    }
  }

  private requireState(installerId: string, states: readonly PcInstallerStateV1[]): PcInstallerRecordV1 {
    const current = this.get(installerId);
    if (!states.includes(current.state)) throw new PcInstallerError("invalid_transition", `PC installer cannot transition from ${current.state}`);
    return current;
  }

  private write(record: PcInstallerRecordV1, previous?: PcInstallerRecordV1): PcInstallerRecordV1 {
    if (!isPcInstallerRecordV1(record)) throw new PcInstallerError("invalid_request", "PC installer record is invalid");
    const commit = () => {
      // A readback can finish after a competing retry or owner restart.
      if (JSON.stringify(this.store.read(record.installerId)) !== JSON.stringify(previous)) {
        throw new PcInstallerError("invalid_transition", "PC installer changed during the operation");
      }
      if (record.state === "executing" && this.store.list().some(other =>
        (other.state === "executing" || other.state === "verifying") && other.binding.stableHostId === record.binding.stableHostId)) {
        throw new PcInstallerError("invalid_transition", "Another installer is active on this host");
      }
      if (previous && (record.state === "approved" || record.state === "executing")) this.assertApproval(record, previous);
      this.store.write(record);
      return structuredClone(record);
    };
    return this.store.transaction ? this.store.transaction(commit) : commit();
  }
}

function expectedReadbackState(operation: PcInstallerOperationV1): PcInstallerReadbackV1["state"] {
  return operation === "install" || operation === "update" ? "installed" : operation === "revoke" ? "revoked" : "absent";
}

function terminalState(operation: PcInstallerOperationV1): PcInstallerStateV1 {
  return operation === "revoke" ? "revoked" : operation === "uninstall" ? "uninstalled" : "completed";
}

function actionDigest(input: PcInstallerPlanInputV1): string {
  const { ownerScope, deviceId, operation, package: pkg, binding, scope } = input;
  return createHash("sha256").update(JSON.stringify({ ownerScope, deviceId, operation, package: pkg, binding, scope })).digest("hex");
}

function failureRecord(code: string, error: unknown, at: string): NonNullable<PcInstallerRecordV1["failure"]> {
  return { code, message: safeFailureMessage(code, error), at };
}

function safeFailureMessage(code: string, error: unknown): string {
  if (code === "unknown_outcome") return "PC installer outcome is unknown and requires target readback";
  if (code === "readback_mismatch") return "PC installer target readback does not match the approved package or host";
  if (code === "execution_failed") return "PC installer execution failed before verification";
  return error instanceof PcInstallerError ? error.code : "PC installer operation failed";
}
