import {
  evaluateDeviceSafetyV1,
  isDeviceSafetyActionRequestV1,
  isDeviceSafetyAttemptV1,
  isDeviceSecretUseAuditV1,
  type DevicePhysicalEvidenceV1,
  type DeviceSecretUseAuditV1,
  type DeviceSafetyActionRequestV1,
  type DeviceSafetyAttemptStateV1,
  type DeviceSafetyAttemptV1,
} from "@ling-stack/contracts";
import {
  DeviceSecretBrokerError,
  assertDeviceSecretResolution,
  type DeviceSecretBrokerV1,
  type DeviceSecretLeaseV1,
} from "./device-secret-broker.js";

export type DeviceSafetyManagerErrorCode = "invalid_action" | "not_found" | "not_admissible" | "invalid_transition" | "revoked" | "secret_rejected";

export class DeviceSafetyManagerError extends Error {
  constructor(readonly code: DeviceSafetyManagerErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DeviceSafetyManagerError";
  }
}

export interface DeviceSafetyStore {
  readAttempt(actionId: string): DeviceSafetyAttemptV1 | undefined;
  writeAttempt(attempt: DeviceSafetyAttemptV1): void;
  readAudit(auditId: string): DeviceSecretUseAuditV1 | undefined;
  writeAudit(audit: DeviceSecretUseAuditV1): void;
  listAudits(actionId: string): readonly DeviceSecretUseAuditV1[];
}

export class InMemoryDeviceSafetyStore implements DeviceSafetyStore {
  readonly #attempts = new Map<string, DeviceSafetyAttemptV1>();
  readonly #audits = new Map<string, DeviceSecretUseAuditV1>();

  readAttempt(actionId: string): DeviceSafetyAttemptV1 | undefined { return this.#attempts.get(actionId); }
  writeAttempt(attempt: DeviceSafetyAttemptV1): void { this.#attempts.set(attempt.action.actionId, attempt); }
  readAudit(auditId: string): DeviceSecretUseAuditV1 | undefined { return this.#audits.get(auditId); }
  writeAudit(audit: DeviceSecretUseAuditV1): void { this.#audits.set(audit.auditId, audit); }
  listAudits(actionId: string): readonly DeviceSecretUseAuditV1[] {
    return [...this.#audits.values()]
      .filter(audit => audit.actionId === actionId)
      .sort((left, right) => left.requestedAt.localeCompare(right.requestedAt) || left.auditId.localeCompare(right.auditId));
  }
}

export interface DeviceSafetyManagerOptions {
  readonly now?: () => string;
  readonly store?: DeviceSafetyStore;
  readonly secretBroker?: DeviceSecretBrokerV1;
}

export class DeviceSafetyManager {
  readonly store: DeviceSafetyStore;
  readonly now: () => string;
  readonly secretBroker?: DeviceSecretBrokerV1;

  constructor(options: DeviceSafetyManagerOptions = {}) {
    this.store = options.store ?? new InMemoryDeviceSafetyStore();
    this.now = options.now ?? (() => new Date().toISOString());
    this.secretBroker = options.secretBroker;
  }

  admit(action: DeviceSafetyActionRequestV1, evidence: readonly DevicePhysicalEvidenceV1[] = [], now = this.now()): DeviceSafetyAttemptV1 {
    if (!isDeviceSafetyActionRequestV1(action)) throw new DeviceSafetyManagerError("invalid_action", "device safety action is invalid");
    if (this.store.readAttempt(action.actionId)) throw new DeviceSafetyManagerError("invalid_transition", `action already exists: ${action.actionId}`);
    const evaluation = evaluateDeviceSafetyV1(action, evidence, now);
    if (!evaluation.admissible) throw new DeviceSafetyManagerError("not_admissible", evaluation.reasons.join(","));
    const attempt: DeviceSafetyAttemptV1 = {
      schemaVersion: "1.0",
      action,
      state: "admitted",
      createdAt: now,
      updatedAt: now,
      evidenceRefs: [...evaluation.evidenceRefs],
      ...(evaluation.evidenceFreshnessUntil && { evidenceFreshnessUntil: evaluation.evidenceFreshnessUntil }),
      secretAuditRefs: action.secretRefs.map((secret, index) => `${action.actionId}:secret:${index}:${secret.revision}`),
    };
    if (!isDeviceSafetyAttemptV1(attempt)) throw new DeviceSafetyManagerError("invalid_action", "device safety attempt is invalid");
    this.store.writeAttempt(attempt);
    return attempt;
  }

  get(actionId: string): DeviceSafetyAttemptV1 {
    const attempt = this.store.readAttempt(actionId);
    if (!attempt) throw new DeviceSafetyManagerError("not_found", `device safety action is not registered: ${actionId}`);
    return attempt;
  }

  recordSecretUse(
    actionId: string,
    secretRef: string,
    targetDeviceId: string,
    state: DeviceSecretUseAuditV1["state"],
    failureCode?: DeviceSecretUseAuditV1["failureCode"],
    now = this.now(),
  ): DeviceSecretUseAuditV1 {
    const attempt = this.get(actionId);
    if (attempt.state === "revoked") throw new DeviceSafetyManagerError("revoked", `action has been revoked: ${actionId}`);
    const secret = attempt.action.secretRefs.find(item => item.ref === secretRef);
    if (!secret || secret.targetDeviceId !== targetDeviceId) {
      throw new DeviceSafetyManagerError("secret_rejected", "secret reference is not bound to the action target");
    }
    const nowMs = Date.parse(now);
    if (!Number.isFinite(nowMs) || nowMs < Date.parse(attempt.updatedAt)) {
      throw new DeviceSafetyManagerError("secret_rejected", "secret audit timestamp is invalid");
    }
    if (state === "granted" || state === "consumed") {
      if (nowMs >= Math.min(Date.parse(secret.expiresAt), Date.parse(attempt.action.authority.expiresAt))) {
        throw new DeviceSafetyManagerError("secret_rejected", "secret reference or action authority has expired");
      }
      assertSecretActionActive(attempt, now);
    }
    const auditId = nextAuditId(actionId, this.store.listAudits(actionId));
    const completed = state === "consumed" || state === "denied" || state === "failed";
    const audit: DeviceSecretUseAuditV1 = {
      auditId,
      actionId,
      targetDeviceId,
      secretRef,
      state,
      requestedAt: now,
      ...(completed ? { completedAt: now } : {}),
      valueExposed: false,
      ...(failureCode ? { failureCode } : {}),
    };
    if (!isDeviceSecretUseAuditV1(audit)) throw new DeviceSafetyManagerError("secret_rejected", "secret use audit is invalid");
    this.store.writeAudit(audit);
    const next = { ...attempt, secretAuditRefs: [...attempt.secretAuditRefs, auditId], updatedAt: now };
    if (!isDeviceSafetyAttemptV1(next)) throw new DeviceSafetyManagerError("secret_rejected", "safety attempt audit is invalid");
    this.store.writeAttempt(next);
    return audit;
  }

  /** Resolve material only for the admitted target action and create an audit row first. */
  resolveSecret(actionId: string, secretRef: string, targetDeviceId: string, now = this.now()): DeviceSecretLeaseV1 {
    const attempt = this.get(actionId);
    assertSecretActionActive(attempt, now);
    const reference = attempt.action.secretRefs.find(item => item.ref === secretRef);
    if (!reference || reference.targetDeviceId !== targetDeviceId) {
      throw new DeviceSafetyManagerError("secret_rejected", "secret reference is not bound to the action target");
    }
    if (!Number.isFinite(Date.parse(now)) || Date.parse(now) < Date.parse(attempt.updatedAt)) {
      throw new DeviceSafetyManagerError("secret_rejected", "secret resolution time is invalid");
    }
    if (Math.min(Date.parse(reference.expiresAt), Date.parse(attempt.action.authority.expiresAt)) <= Date.parse(now)) {
      this.recordSecretUse(actionId, secretRef, targetDeviceId, "failed", "expired", now);
      throw new DeviceSafetyManagerError("secret_rejected", "action authority has expired");
    }
    if (!this.secretBroker) {
      this.recordSecretUse(actionId, secretRef, targetDeviceId, "failed", "broker_unavailable", now);
      throw new DeviceSafetyManagerError("secret_rejected", "device secret broker is unavailable");
    }
    try {
      const resolved = this.secretBroker.resolve({ actionId, targetDeviceId, reference, now });
      assertDeviceSecretResolution(reference, resolved);
      const audit = this.recordSecretUse(actionId, secretRef, targetDeviceId, "granted", undefined, now);
      return { ...resolved, auditId: audit.auditId };
    } catch (error) {
      const failureCode = error instanceof DeviceSecretBrokerError
        ? error.code === "expired" ? "expired"
          : error.code === "target_mismatch" ? "target_mismatch"
            : error.code === "unavailable" ? "broker_unavailable" : "missing"
        : "broker_unavailable";
      this.recordSecretUse(actionId, secretRef, targetDeviceId, "failed", failureCode, now);
      throw new DeviceSafetyManagerError("secret_rejected", "device secret resolution was rejected", { cause: error });
    }
  }

  /** Mark a previously granted secret lease as consumed without storing its material. */
  consumeSecret(actionId: string, auditId: string, now = this.now()): DeviceSecretUseAuditV1 {
    const attempt = this.get(actionId);
    assertSecretActionActive(attempt, now);
    const audit = this.store.readAudit(auditId);
    if (!audit || audit.actionId !== actionId || audit.state !== "granted") {
      throw new DeviceSafetyManagerError("secret_rejected", "secret lease is not active");
    }
    const secret = attempt.action.secretRefs.find(item => item.ref === audit.secretRef && item.targetDeviceId === audit.targetDeviceId);
    if (!secret || !Number.isFinite(Date.parse(now)) || Date.parse(secret.expiresAt) <= Date.parse(now)
      || Date.parse(attempt.action.authority.expiresAt) <= Date.parse(now)
      || Date.parse(audit.requestedAt) > Date.parse(now)
      || Date.parse(audit.requestedAt) < Date.parse(attempt.updatedAt)) {
      throw new DeviceSafetyManagerError("secret_rejected", "action authority has expired");
    }
    const consumed: DeviceSecretUseAuditV1 = { ...audit, state: "consumed", completedAt: now, failureCode: undefined };
    if (!isDeviceSecretUseAuditV1(consumed)) throw new DeviceSafetyManagerError("secret_rejected", "secret use audit is invalid");
    this.store.writeAudit(consumed);
    this.store.writeAttempt({ ...attempt, updatedAt: now });
    return consumed;
  }

  start(actionId: string, now = this.now()): DeviceSafetyAttemptV1 {
    return this.transition(actionId, "executing", now);
  }

  requestCancel(actionId: string, now = this.now()): DeviceSafetyAttemptV1 {
    const attempt = this.get(actionId);
    if (attempt.state === "admitted") return this.transition(actionId, "cancelled", now, { cancellationRequestedAt: now });
    if (attempt.state !== "executing" && attempt.state !== "recovery_required" && attempt.state !== "unknown") {
      throw new DeviceSafetyManagerError("invalid_transition", `cannot cancel action in ${attempt.state} state`);
    }
    return this.transition(actionId, "cancellation_requested", now, { cancellationRequestedAt: now });
  }

  recordOutcome(actionId: string, outcome: "verified" | "failed" | "unknown" | "cancelled", outcomeRef: string, now = this.now()): DeviceSafetyAttemptV1 {
    const attempt = this.get(actionId);
    if (attempt.state !== "executing" && attempt.state !== "cancellation_requested") {
      throw new DeviceSafetyManagerError("invalid_transition", `cannot record outcome from ${attempt.state} state`);
    }
    const state: DeviceSafetyAttemptStateV1 = outcome === "unknown" ? "recovery_required" : outcome;
    return this.transition(actionId, state, now, { outcomeRef });
  }

  reconcile(actionId: string, result: "verified" | "failed", recoveryRef: string, now = this.now()): DeviceSafetyAttemptV1 {
    const attempt = this.get(actionId);
    if (attempt.state !== "recovery_required" && attempt.state !== "unknown" && attempt.state !== "cancellation_requested") {
      throw new DeviceSafetyManagerError("invalid_transition", `cannot reconcile action in ${attempt.state} state`);
    }
    return this.transition(actionId, result === "verified" ? "recovered" : "failed", now, { recoveryRef });
  }

  revoke(actionId: string, now = this.now()): DeviceSafetyAttemptV1 {
    const attempt = this.get(actionId);
    if (attempt.state === "verified" || attempt.state === "failed" || attempt.state === "recovered" || attempt.state === "cancelled") {
      throw new DeviceSafetyManagerError("invalid_transition", `terminal action cannot be revoked: ${actionId}`);
    }
    return this.transition(actionId, "revoked", now);
  }

  private transition(
    actionId: string,
    state: DeviceSafetyAttemptStateV1,
    now: string,
    fields: Partial<Pick<DeviceSafetyAttemptV1, "cancellationRequestedAt" | "outcomeRef" | "recoveryRef">> = {},
  ): DeviceSafetyAttemptV1 {
    const current = this.get(actionId);
    if (current.state === "revoked") throw new DeviceSafetyManagerError("revoked", `action has been revoked: ${actionId}`);
    const allowed: Record<DeviceSafetyAttemptStateV1, readonly DeviceSafetyAttemptStateV1[]> = {
      admitted: ["executing", "cancelled", "revoked"],
      executing: ["cancellation_requested", "cancelled", "verified", "failed", "recovery_required", "revoked"],
      cancellation_requested: ["cancelled", "verified", "failed", "recovery_required", "revoked"],
      cancelled: [],
      unknown: ["recovery_required", "cancellation_requested", "revoked"],
      recovery_required: ["recovered", "failed", "cancellation_requested", "revoked"],
      recovered: [],
      failed: [],
      verified: [],
      revoked: [],
    };
    if (!allowed[current.state].includes(state)) {
      throw new DeviceSafetyManagerError("invalid_transition", `cannot move action from ${current.state} to ${state}`);
    }
    if (!Number.isFinite(Date.parse(now)) || Date.parse(now) < Date.parse(current.updatedAt)) {
      throw new DeviceSafetyManagerError("invalid_transition", `safety transition timestamp is invalid: ${actionId}`);
    }
    if (state === "executing") {
      assertExecutionRouteCurrent(current, now);
      assertPhysicalEvidenceCurrent(current, now);
      if (Date.parse(current.action.authority.expiresAt) <= Date.parse(now)) {
        throw new DeviceSafetyManagerError("not_admissible", "device action authority has expired");
      }
    }
    const next: DeviceSafetyAttemptV1 = { ...current, state, updatedAt: now, ...fields };
    if (!isDeviceSafetyAttemptV1(next)) throw new DeviceSafetyManagerError("invalid_transition", `invalid safety transition: ${actionId}`);
    this.store.writeAttempt(next);
    return next;
  }
}

function assertSecretActionActive(attempt: DeviceSafetyAttemptV1, now: string): void {
  if (attempt.state === "revoked") throw new DeviceSafetyManagerError("revoked", "device action has been revoked");
  if (attempt.state !== "admitted" && attempt.state !== "executing") {
    throw new DeviceSafetyManagerError("invalid_transition", `cannot use a secret for action in ${attempt.state} state`);
  }
  assertExecutionRouteCurrent(attempt, now);
  assertPhysicalEvidenceCurrent(attempt, now);
}

function assertExecutionRouteCurrent(attempt: DeviceSafetyAttemptV1, now: string): void {
  if (attempt.action.sideEffect !== "critical") return;
  const route = attempt.action.executionRoute;
  if (!route) throw new DeviceSafetyManagerError("not_admissible", "safety-critical action requires an execution route");
  if (Date.parse(route.expiresAt) <= Date.parse(now)) {
    throw new DeviceSafetyManagerError("not_admissible", "safety-critical execution route has expired");
  }
  if (route.routeKind === "certified_controller" && attempt.action.authority.grantedBy !== "certified_controller") {
    throw new DeviceSafetyManagerError("not_admissible", "certified-controller route is not backed by certified-controller authority");
  }
  if (route.evidenceRefs.some(reference => !attempt.evidenceRefs.includes(reference))) {
    throw new DeviceSafetyManagerError("not_admissible", "execution-route evidence was not retained with the safety attempt");
  }
}

function assertPhysicalEvidenceCurrent(attempt: DeviceSafetyAttemptV1, now: string): void {
  if (attempt.action.prerequisites.length && !(Date.parse(attempt.evidenceFreshnessUntil ?? "") > Date.parse(now))) {
    throw new DeviceSafetyManagerError("not_admissible", "physical prerequisite evidence is no longer current");
  }
}

function nextAuditId(actionId: string, audits: readonly DeviceSecretUseAuditV1[]): string {
  const prefix = `${actionId}:secret:`;
  let sequence = audits.length + 1;
  while (audits.some(audit => audit.auditId === `${prefix}${sequence}`)) sequence += 1;
  return `${prefix}${sequence}`;
}
