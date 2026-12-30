import assert from "node:assert/strict";
import test from "node:test";

import {
  DeviceSafetyManager,
  DeviceSafetyManagerError,
  InMemoryDeviceSecretBroker,
} from "../dist/index.js";

const action = {
  schemaVersion: "1.0" as const,
  actionId: "broker-action-1",
  taskId: "broker-task-1",
  targetDeviceId: "head-unit-broker-1",
  capabilityId: "head_unit.deploy_app",
  sideEffect: "mutating" as const,
  authority: {
    authorityId: "broker-authority-1",
    targetDeviceId: "head-unit-broker-1",
    actionId: "broker-action-1",
    approvalRevision: "approval-1",
    grantedBy: "user" as const,
    expiresAt: "2026-11-29T12:10:00.000Z",
  },
  prerequisites: [],
  secretRefs: [{
    ref: "broker:head-unit-broker-1/deploy",
    targetDeviceId: "head-unit-broker-1",
    purpose: "vendor deployment",
    revision: "secret-1",
    expiresAt: "2026-11-29T12:05:00.000Z",
  }],
  requestedAt: "2026-11-29T12:00:00.000Z",
} as const;

test("target-scoped broker resolves only the bound revision and never persists material", () => {
  const broker = new InMemoryDeviceSecretBroker();
  broker.register(action.secretRefs[0], "deployment-token");
  const manager = new DeviceSafetyManager({ secretBroker: broker });
  manager.admit(action, [], "2026-11-29T12:00:00.000Z");

  const lease = manager.resolveSecret(action.actionId, action.secretRefs[0].ref, action.targetDeviceId, "2026-11-29T12:00:01.000Z");
  assert.equal(lease.value, "deployment-token");
  assert.equal(manager.store.readAudit(lease.auditId)?.valueExposed, false);
  assert.equal(manager.consumeSecret(action.actionId, lease.auditId, "2026-11-29T12:00:02.000Z").state, "consumed");
  assert.equal(manager.store.readAudit(lease.auditId)?.valueExposed, false);

  assert.throws(() => manager.resolveSecret(action.actionId, action.secretRefs[0].ref, "other-device", "2026-11-29T12:00:03.000Z"), (error: unknown) =>
    error instanceof DeviceSafetyManagerError && error.code === "secret_rejected");
});

test("broker and authority expiry are audited as failed without exposing material", () => {
  const broker = new InMemoryDeviceSecretBroker();
  broker.register(action.secretRefs[0], "deployment-token");
  const manager = new DeviceSafetyManager({ secretBroker: broker });
  manager.admit(action, [], "2026-11-29T12:00:00.000Z");
  assert.throws(() => manager.resolveSecret(action.actionId, action.secretRefs[0].ref, action.targetDeviceId, "2026-11-29T12:06:00.000Z"), (error: unknown) =>
    error instanceof DeviceSafetyManagerError && error.code === "secret_rejected");
  const audits = "listAudits" in manager.store && typeof manager.store.listAudits === "function"
    ? manager.store.listAudits(action.actionId) : [];
  assert.equal(audits.at(-1)?.state, "failed");
  assert.equal(audits.at(-1)?.failureCode, "expired");
  assert.equal(audits.at(-1)?.valueExposed, false);
});

test("a caller cannot extend the registered reference lifetime or change its purpose", () => {
  const broker = new InMemoryDeviceSecretBroker(), reference = action.secretRefs[0];
  broker.register(reference, "fixture");
  const input = { actionId: action.actionId, targetDeviceId: action.targetDeviceId, now: action.requestedAt };
  assert.throws(() => broker.resolve({ ...input, reference: { ...reference, purpose: "another purpose" } }), { code: "target_mismatch" });
  assert.throws(() => broker.resolve({ ...input, now: reference.expiresAt, reference: { ...reference, expiresAt: action.authority.expiresAt } }), { code: "expired" });
});

test("cancellation, recovery, revocation, and expiry fence grants and consumption at the same timestamp", () => {
  const reference = action.secretRefs[0], at = action.requestedAt;
  for (const finish of ["cancel", "unknown", "revoke", "verified", "expired"] as const) {
    let resolves = 0;
    const manager = new DeviceSafetyManager({ secretBroker: { resolve() {
      resolves++;
      return { secretRef: reference.ref, targetDeviceId: reference.targetDeviceId, revision: reference.revision, value: "fixture" };
    } } });
    manager.admit(action, [], at);
    manager.start(action.actionId, at);
    const lease = manager.resolveSecret(action.actionId, reference.ref, action.targetDeviceId, at);
    if (finish === "cancel") manager.requestCancel(action.actionId, at);
    else if (finish === "revoke") manager.revoke(action.actionId, at);
    else if (finish !== "expired") manager.recordOutcome(action.actionId, finish, "receipt", at);
    const useAt = finish === "expired" ? reference.expiresAt : at;
    assert.throws(() => manager.resolveSecret(action.actionId, reference.ref, action.targetDeviceId, useAt));
    assert.throws(() => manager.consumeSecret(action.actionId, lease.auditId, useAt));
    assert.equal(resolves, 1);
  }
});

test("unrelated broker output and private failures are rejected without exposing material", () => {
  const reference = action.secretRefs[0];
  for (const output of ["wrong-target", "wrong-reference", "wrong-revision", "private-error"]) {
    const manager = new DeviceSafetyManager({ secretBroker: { resolve() {
      if (output === "private-error") throw new Error("fixture-credential-value");
      return { secretRef: output === "wrong-reference" ? "other" : reference.ref,
        targetDeviceId: output === "wrong-target" ? "other" : action.targetDeviceId,
        revision: output === "wrong-revision" ? "other" : reference.revision, value: "fixture-credential-value" };
    } } });
    manager.admit(action, [], action.requestedAt);
    assert.throws(() => manager.resolveSecret(action.actionId, reference.ref, action.targetDeviceId, action.requestedAt),
      (error: unknown) => error instanceof DeviceSafetyManagerError && !error.message.includes("fixture-credential-value"));
    assert.equal(manager.store.listAudits(action.actionId)[0].state, "failed");
  }
});
