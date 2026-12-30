import assert from "node:assert/strict";
import test from "node:test";

import {
  evaluateDeviceSafetyV1,
  isDeviceSafetyExecutionRouteV1,
  isDeviceSecretUseAuditV1,
  isDeviceSafetyActionRequestV1,
  isDeviceSafetyAttemptV1,
} from "../dist/device-safety.js";

const now = "2026-11-29T12:00:00.000Z";
const action = {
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
  prerequisites: [
    { kind: "parked" as const, expected: true },
    { kind: "ignition_off" as const, expected: true },
  ],
  secretRefs: [{
    ref: "broker:head-unit-1/deploy-token",
    targetDeviceId: "head-unit-1",
    purpose: "vendor deployment",
    revision: "secret-2",
    expiresAt: "2026-11-29T12:05:00.000Z",
  }],
  requestedAt: now,
  recoveryCapabilityId: "head_unit.readback",
} as const;

const evidence = [
  {
    precondition: { kind: "parked" as const, expected: true },
    targetDeviceId: "head-unit-1",
    observed: true,
    source: "device_readback" as const,
    evidenceRef: "evidence-parked",
    observedAt: "2026-11-29T11:59:00.000Z",
    freshnessUntil: "2026-11-29T12:05:00.000Z",
  },
  {
    precondition: { kind: "ignition_off" as const, expected: true },
    targetDeviceId: "head-unit-1",
    observed: true,
    source: "model_observation" as const,
    evidenceRef: "evidence-model-ignition",
    observedAt: "2026-11-29T11:59:00.000Z",
    freshnessUntil: "2026-11-29T12:05:00.000Z",
  },
] as const;

test("safety evaluation requires fresh non-model physical evidence and live authority", () => {
  assert.deepEqual(evaluateDeviceSafetyV1(action, evidence, now), {
    admissible: false,
    reasons: ["precondition_missing:ignition_off"],
    evidenceRefs: ["evidence-parked"],
  });
  assert.equal(evaluateDeviceSafetyV1({ ...action, authority: { ...action.authority, expiresAt: now } }, evidence, now).admissible, false);
  assert.equal(evaluateDeviceSafetyV1({ ...action, secretRefs: [{ ...action.secretRefs[0], expiresAt: now }] }, evidence, now).admissible, false);
});

test("safety contracts bind every secret and audit record to the target without exposing values", () => {
  assert.equal(isDeviceSafetyActionRequestV1(action), true);
  assert.equal(isDeviceSafetyActionRequestV1({ ...action, secretRefs: [{ ...action.secretRefs[0], targetDeviceId: "other-device" }] }), false);
  assert.equal(isDeviceSafetyAttemptV1({
    schemaVersion: "1.0",
    action,
    state: "admitted",
    createdAt: now,
    updatedAt: now,
    evidenceRefs: [],
    secretAuditRefs: ["audit-1"],
  }), true);
  assert.equal(isDeviceSecretUseAuditV1({
    auditId: "audit-1",
    actionId: action.actionId,
    targetDeviceId: action.targetDeviceId,
    secretRef: action.secretRefs[0].ref,
    state: "consumed",
    requestedAt: now,
    completedAt: now,
    valueExposed: false,
  }), true);
  assert.equal(isDeviceSecretUseAuditV1({
    auditId: "audit-1",
    actionId: action.actionId,
    targetDeviceId: action.targetDeviceId,
    secretRef: action.secretRefs[0].ref,
    state: "consumed",
    requestedAt: now,
    valueExposed: true,
  }), false);
});

test("the newest eligible physical observation fences earlier, conflicting and future readings", () => {
  const parked = { ...action, prerequisites: [action.prerequisites[0]] };
  const original = evidence[0];
  const contrary = { ...original, observed: false, evidenceRef: "moving", observedAt: now };
  for (const readings of [[{ ...original, observedAt: "2026-11-29T12:01:00.000Z" }],
    [original, contrary], [contrary, original], [original, { ...contrary, observedAt: original.observedAt }]]) {
    assert.equal(evaluateDeviceSafetyV1(parked, readings, now).admissible, false);
  }
  assert.equal(evaluateDeviceSafetyV1(parked, [original], now).evidenceFreshnessUntil, original.freshnessUntil);
});

test("critical actions require a redacted certified-controller or vendor route with readback evidence", () => {
  const route = {
    routeKind: "vendor_maintenance" as const,
    routeId: "route-1",
    routeRef: "vendor-session:1",
    targetDeviceId: "head-unit-1",
    actionId: "critical-1",
    approvalRevision: "approval-3",
    readbackCapabilityId: "head_unit.readback",
    evidenceRefs: ["operator-handoff-1"],
    expiresAt: "2026-11-29T12:08:00.000Z",
  };
  const critical = {
    ...action,
    actionId: "critical-1",
    sideEffect: "critical" as const,
    authority: { ...action.authority, actionId: "critical-1" },
    prerequisites: [action.prerequisites[0]],
    executionRoute: route,
  };
  assert.equal(isDeviceSafetyExecutionRouteV1(route), true);
  assert.equal(isDeviceSafetyActionRequestV1(critical), true);
  const admitted = evaluateDeviceSafetyV1(critical, [evidence[0]], now);
  assert.equal(admitted.admissible, true);
  assert.deepEqual(admitted.evidenceRefs, ["operator-handoff-1", "evidence-parked"]);
  assert.equal(evaluateDeviceSafetyV1({ ...critical, executionRoute: undefined }, [evidence[0]], now).reasons.includes("execution_route_missing"), true);
  assert.equal(evaluateDeviceSafetyV1({ ...critical, executionRoute: { ...route, expiresAt: now } }, [evidence[0]], now).reasons.includes("execution_route_expired"), true);
  assert.equal(evaluateDeviceSafetyV1({ ...critical, executionRoute: { ...route, routeKind: "certified_controller" } }, [evidence[0]], now).reasons.includes("execution_route_authority_mismatch"), true);
});
