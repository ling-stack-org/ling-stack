import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { DeviceSafetyManager, SqliteDeviceSafetyStore } from "@ling-stack/core";
import { createDaemonServer } from "../dist/index.js";

const now = "2026-11-29T12:00:00.000Z";
const action = {
  schemaVersion: "1.0" as const,
  actionId: "safety-route-action",
  taskId: "safety-route-task",
  targetDeviceId: "device-safety-1",
  capabilityId: "head_unit.deploy_app",
  sideEffect: "mutating" as const,
  authority: {
    authorityId: "authority-1",
    targetDeviceId: "device-safety-1",
    actionId: "safety-route-action",
    approvalRevision: "approval-1",
    grantedBy: "user" as const,
    expiresAt: "2026-11-29T12:10:00.000Z",
  },
  prerequisites: [{ kind: "parked" as const, expected: true }],
  secretRefs: [],
  requestedAt: now,
} as const;

const evidence = [{
  precondition: { kind: "parked" as const, expected: true },
  targetDeviceId: "device-safety-1",
  observed: true,
  source: "device_readback" as const,
  evidenceRef: "parked-1",
  observedAt: "2026-11-29T11:59:00.000Z",
  freshnessUntil: "2026-11-29T12:05:00.000Z",
}];

test("daemon safety routes persist an admitted action and fence its lifecycle", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-safety-route-"));
  const store = new SqliteDeviceSafetyStore({ databasePath: join(root, "safety.sqlite") });
  const manager = new DeviceSafetyManager({ store, now: () => now });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }, { deviceSafetyManager: manager });
  t.after(async () => {
    await daemon.stop();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;

  const admitted = await fetch(`${base}/device-support/safety/admit`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, evidence }),
  });
  assert.equal(admitted.status, 201);
  assert.equal((await admitted.json() as { attempt: { state: string } }).attempt.state, "admitted");

  const read = await fetch(`${base}/device-support/safety/${action.actionId}`);
  assert.equal(read.status, 200);
  assert.deepEqual((await read.json() as { audits: unknown[] }).audits, []);

  const started = await fetch(`${base}/device-support/safety/${action.actionId}/start`, { method: "POST" });
  assert.equal(started.status, 200);
  const outcome = await fetch(`${base}/device-support/safety/${action.actionId}/outcome`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ outcome: "verified", outcomeRef: "readback-1" }),
  });
  assert.equal(outcome.status, 200);
  assert.equal((await outcome.json() as { attempt: { state: string } }).attempt.state, "verified");

  const invalid = await fetch(`${base}/device-support/safety/${action.actionId}/outcome`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ outcome: "unknown" }),
  });
  assert.equal(invalid.status, 400);
});

test("daemon safety admission rejects model-only physical evidence", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-safety-route-invalid-"));
  const store = new SqliteDeviceSafetyStore({ databasePath: join(root, "safety.sqlite") });
  const manager = new DeviceSafetyManager({ store, now: () => now });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }, { deviceSafetyManager: manager });
  t.after(async () => {
    await daemon.stop();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const response = await fetch(`http://127.0.0.1:${address.port}/device-support/safety/admit`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, evidence: [{ ...evidence[0], source: "model_observation" }] }),
  });
  assert.equal(response.status, 409);
});

test("daemon safety routes retain a critical vendor handoff and readback binding", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-safety-route-critical-"));
  const store = new SqliteDeviceSafetyStore({ databasePath: join(root, "safety.sqlite") });
  const manager = new DeviceSafetyManager({ store, now: () => now });
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }, { deviceSafetyManager: manager });
  t.after(async () => {
    await daemon.stop();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const critical = {
    ...action,
    actionId: "safety-route-critical",
    sideEffect: "critical" as const,
    authority: { ...action.authority, actionId: "safety-route-critical" },
    executionRoute: {
      routeKind: "vendor_maintenance" as const,
      routeId: "route-1",
      routeRef: "vendor-session:1",
      targetDeviceId: action.targetDeviceId,
      actionId: "safety-route-critical",
      approvalRevision: action.authority.approvalRevision,
      readbackCapabilityId: "head_unit.readback",
      evidenceRefs: ["operator-handoff-1"],
      expiresAt: "2026-11-29T12:08:00.000Z",
    },
  };
  const admitted = await fetch(`http://127.0.0.1:${address.port}/device-support/safety/admit`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: critical, evidence }),
  });
  assert.equal(admitted.status, 201);
  const body = await admitted.json() as { attempt: { evidenceRefs: string[]; action: { executionRoute?: { readbackCapabilityId: string } } } };
  assert.deepEqual(body.attempt.evidenceRefs, ["operator-handoff-1", "parked-1"]);
  assert.equal(body.attempt.action.executionRoute?.readbackCapabilityId, "head_unit.readback");
});
