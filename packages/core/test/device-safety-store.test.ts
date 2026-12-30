import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  DeviceSafetyManager,
  SqliteDeviceSafetyStore,
} from "../dist/index.js";

const action = {
  schemaVersion: "1.0" as const,
  actionId: "action-durable-1",
  taskId: "task-durable-1",
  targetDeviceId: "head-unit-durable-1",
  capabilityId: "head_unit.deploy_app",
  sideEffect: "mutating" as const,
  authority: {
    authorityId: "authority-durable-1",
    targetDeviceId: "head-unit-durable-1",
    actionId: "action-durable-1",
    approvalRevision: "approval-1",
    grantedBy: "user" as const,
    expiresAt: "2026-11-29T12:10:00.000Z",
  },
  prerequisites: [{ kind: "parked" as const, expected: true }],
  secretRefs: [{
    ref: "broker:head-unit-durable-1/deploy-token",
    targetDeviceId: "head-unit-durable-1",
    purpose: "vendor deployment",
    revision: "secret-1",
    expiresAt: "2026-11-29T12:05:00.000Z",
  }],
  requestedAt: "2026-11-29T12:00:00.000Z",
} as const;
const evidence = [{
  precondition: { kind: "parked" as const, expected: true },
  targetDeviceId: "head-unit-durable-1",
  observed: true,
  source: "device_readback" as const,
  evidenceRef: "evidence-durable-parked",
  observedAt: "2026-11-29T11:59:00.000Z",
  freshnessUntil: "2026-11-29T12:05:00.000Z",
}] as const;

test("sqlite safety store reopens unknown attempt and secret audit without values", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-device-safety-"));
  const databasePath = join(directory, "safety.sqlite");
  try {
    const firstStore = new SqliteDeviceSafetyStore({ databasePath });
    const first = new DeviceSafetyManager({ store: firstStore });
    first.admit(action, evidence, "2026-11-29T12:00:00.000Z");
    first.recordSecretUse(action.actionId, action.secretRefs[0].ref, action.targetDeviceId, "consumed", undefined, "2026-11-29T12:00:00.500Z");
    first.start(action.actionId, "2026-11-29T12:00:01.000Z");
    first.recordOutcome(action.actionId, "unknown", "outcome-durable-1", "2026-11-29T12:00:02.000Z");
    firstStore.close();

    const secondStore = new SqliteDeviceSafetyStore({ databasePath });
    const second = new DeviceSafetyManager({ store: secondStore });
    assert.equal(second.get(action.actionId).state, "recovery_required");
    assert.equal(secondStore.listAudits(action.actionId).length, 1);
    assert.equal(secondStore.listAudits(action.actionId)[0]?.valueExposed, false);
    assert.equal(second.reconcile(action.actionId, "verified", "readback-durable-1", "2026-11-29T12:00:03.000Z").state, "recovered");
    secondStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
