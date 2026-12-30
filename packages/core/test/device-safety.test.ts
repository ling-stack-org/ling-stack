import assert from "node:assert/strict";
import test from "node:test";

import { DeviceSafetyManager, DeviceSafetyManagerError } from "../dist/device-safety.js";

const baseAction = {
  schemaVersion: "1.0" as const,
  actionId: "action-1",
  taskId: "task-1",
  targetDeviceId: "head-unit-1",
  capabilityId: "head_unit.deploy_app",
  sideEffect: "mutating" as const,
  authority: {
    authorityId: "authority-1",
    targetDeviceId: "head-unit-1",
    actionId: "action-1",
    approvalRevision: "approval-3",
    grantedBy: "user" as const,
    expiresAt: "2026-11-29T12:10:00.000Z",
  },
  prerequisites: [{ kind: "parked" as const, expected: true }],
  secretRefs: [{
    ref: "broker:head-unit-1/deploy-token",
    targetDeviceId: "head-unit-1",
    purpose: "vendor deployment",
    revision: "secret-2",
    expiresAt: "2026-11-29T12:05:00.000Z",
  }],
  requestedAt: "2026-11-29T12:00:00.000Z",
} as const;

const evidence = [{
  precondition: { kind: "parked" as const, expected: true },
  targetDeviceId: "head-unit-1",
  observed: true,
  source: "device_readback" as const,
  evidenceRef: "evidence-parked",
  observedAt: "2026-11-29T11:59:00.000Z",
  freshnessUntil: "2026-11-29T12:05:00.000Z",
}] as const;

test("safety manager fences physical action lifecycle and recovery", () => {
  const manager = new DeviceSafetyManager();
  const admitted = manager.admit(baseAction, evidence, "2026-11-29T12:00:00.000Z");
  assert.equal(admitted.state, "admitted");
  const audit = manager.recordSecretUse(baseAction.actionId, baseAction.secretRefs[0].ref, baseAction.targetDeviceId, "consumed", undefined, "2026-11-29T12:00:00.500Z");
  assert.equal(audit.valueExposed, false);
  assert.equal(manager.get(baseAction.actionId).secretAuditRefs.length, 2);
  assert.equal(manager.start(baseAction.actionId, "2026-11-29T12:00:01.000Z").state, "executing");
  assert.equal(manager.recordOutcome(baseAction.actionId, "unknown", "outcome-1", "2026-11-29T12:00:02.000Z").state, "recovery_required");
  assert.equal(manager.reconcile(baseAction.actionId, "verified", "readback-1", "2026-11-29T12:00:03.000Z").state, "recovered");
  assert.throws(() => manager.start(baseAction.actionId, "2026-11-29T12:00:04.000Z"), (error: unknown) =>
    error instanceof DeviceSafetyManagerError && error.code === "invalid_transition");
});

test("secret use is target scoped and expires before access", () => {
  const manager = new DeviceSafetyManager();
  manager.admit(baseAction, evidence, "2026-11-29T12:00:00.000Z");
  assert.throws(() => manager.recordSecretUse(baseAction.actionId, baseAction.secretRefs[0].ref, "other-device", "granted"), (error: unknown) =>
    error instanceof DeviceSafetyManagerError && error.code === "secret_rejected");
  assert.throws(() => manager.recordSecretUse(baseAction.actionId, baseAction.secretRefs[0].ref, baseAction.targetDeviceId, "granted", undefined, "2026-11-29T12:06:00.000Z"), (error: unknown) =>
    error instanceof DeviceSafetyManagerError && error.code === "secret_rejected");
});

test("revoke and cancellation prevent further execution", () => {
  const manager = new DeviceSafetyManager();
  manager.admit(baseAction, evidence, "2026-11-29T12:00:00.000Z");
  assert.equal(manager.requestCancel(baseAction.actionId, "2026-11-29T12:00:01.000Z").state, "cancelled");
  assert.throws(() => manager.start(baseAction.actionId, "2026-11-29T12:00:02.000Z"), (error: unknown) =>
    error instanceof DeviceSafetyManagerError && error.code === "invalid_transition");

  const secondAction = { ...baseAction, actionId: "action-2", authority: { ...baseAction.authority, actionId: "action-2" } };
  manager.admit(secondAction, evidence, "2026-11-29T12:00:00.000Z");
  assert.equal(manager.revoke(secondAction.actionId, "2026-11-29T12:00:01.000Z").state, "revoked");
  assert.throws(() => manager.start(secondAction.actionId, "2026-11-29T12:00:02.000Z"), (error: unknown) =>
    error instanceof DeviceSafetyManagerError && error.code === "revoked");
});

test("physical evidence and authority remain current at dispatch and secret access", () => {
  const manager = new DeviceSafetyManager();
  manager.admit(baseAction, evidence, baseAction.requestedAt);
  const at = evidence[0].freshnessUntil;
  assert.throws(() => manager.start(baseAction.actionId, at), { code: "not_admissible" });
  assert.throws(() => manager.resolveSecret(baseAction.actionId, baseAction.secretRefs[0].ref, baseAction.targetDeviceId, at), { code: "not_admissible" });
  const legacy = { ...manager.get(baseAction.actionId) };
  delete legacy.evidenceFreshnessUntil;
  manager.store.writeAttempt(legacy);
  assert.throws(() => manager.start(baseAction.actionId, baseAction.requestedAt), { code: "not_admissible" });
  const noEvidence = new DeviceSafetyManager();
  noEvidence.admit({ ...baseAction, prerequisites: [] }, [], baseAction.requestedAt);
  assert.throws(() => noEvidence.start(baseAction.actionId, baseAction.authority.expiresAt), { code: "not_admissible" });
});

test("critical action execution is fenced by the retained vendor route and its expiry", () => {
  const critical = {
    ...baseAction,
    actionId: "critical-action",
    sideEffect: "critical" as const,
    authority: { ...baseAction.authority, actionId: "critical-action" },
    executionRoute: {
      routeKind: "vendor_maintenance" as const,
      routeId: "route-1",
      routeRef: "vendor-session:1",
      targetDeviceId: baseAction.targetDeviceId,
      actionId: "critical-action",
      approvalRevision: baseAction.authority.approvalRevision,
      readbackCapabilityId: "head_unit.readback",
      evidenceRefs: ["operator-handoff-1"],
      expiresAt: "2026-11-29T12:08:00.000Z",
    },
  };
  const manager = new DeviceSafetyManager();
  const admitted = manager.admit(critical, evidence, "2026-11-29T12:00:00.000Z");
  assert.deepEqual(admitted.evidenceRefs, ["operator-handoff-1", "evidence-parked"]);
  assert.equal(manager.start(critical.actionId, "2026-11-29T12:04:00.000Z").state, "executing");

  const expired = { ...critical, actionId: "critical-expired", authority: { ...critical.authority, actionId: "critical-expired" }, executionRoute: { ...critical.executionRoute, actionId: "critical-expired" } };
  manager.admit(expired, evidence, "2026-11-29T12:00:00.000Z");
  assert.throws(() => manager.start(expired.actionId, "2026-11-29T12:08:00.000Z"), { code: "not_admissible" });

  const tampered = manager.get(expired.actionId);
  manager.store.writeAttempt({ ...tampered, evidenceRefs: ["evidence-parked"] });
  assert.throws(() => manager.start(expired.actionId, "2026-11-29T12:04:00.000Z"), { code: "not_admissible" });
});

test("certified-controller routes require matching certified-controller authority", () => {
  const critical = {
    ...baseAction,
    actionId: "critical-controller-mismatch",
    sideEffect: "critical" as const,
    executionRoute: {
      routeKind: "certified_controller" as const,
      routeId: "route-controller",
      routeRef: "controller-session:1",
      targetDeviceId: baseAction.targetDeviceId,
      actionId: "critical-controller-mismatch",
      approvalRevision: baseAction.authority.approvalRevision,
      readbackCapabilityId: "head_unit.readback",
      evidenceRefs: ["controller-handoff-1"],
      expiresAt: "2026-11-29T12:08:00.000Z",
    },
    authority: { ...baseAction.authority, actionId: "critical-controller-mismatch" },
  };
  assert.throws(() => new DeviceSafetyManager().admit(critical, evidence, "2026-11-29T12:00:00.000Z"), { code: "not_admissible" });
});
