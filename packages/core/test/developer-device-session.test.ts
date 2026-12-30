import test from "node:test";
import assert from "node:assert/strict";
import type { DeveloperDeviceExecutorLeaseV1, DeveloperJobRecordV1 } from "@ling-stack/contracts";
import { DeveloperDeviceSessionManager, DeveloperDeviceSessionError } from "../dist/developer-device-session.js";
import { SqliteDeveloperDeviceSessionStore } from "../dist/storage/sqlite/developer-device-session-store.js";

const target = { deviceId: "head-unit-1", kind: "head_unit" as const, connectionRevision: "conn-1", profileRevision: "profile-1", authorizationRevision: "auth-1", transports: ["adb"] as const };

function executorLease(job: DeveloperJobRecordV1): DeveloperDeviceExecutorLeaseV1 {
  const now = Date.now();
  return {
    schemaVersion: "1.0", leaseId: "lease", jobId: job.jobId, sessionId: job.sessionId,
    executorId: "executor", processNonce: "process-nonce", targetDeviceId: target.deviceId,
    connectionRevision: target.connectionRevision,
    issuedAt: new Date(now - 1_000).toISOString(), expiresAt: new Date(now + 60_000).toISOString(),
  };
}

test("developer jobs remain target-pinned across reconnect and distinguish unknown", () => {
  const manager = new DeveloperDeviceSessionManager({ executorLease });
  manager.open({ sessionId: "s", ownerId: "u", workspaceId: "w", mode: "developer", target, effectiveCapabilities: ["adb:install"], now: "2026-11-29T00:00:00.000Z" });
  manager.authorize("s", "2026-11-29T00:00:01.000Z");
  manager.startJob("s", "j", "install", "2026-11-29T00:00:02.000Z");
  manager.completeJob("j", "unknown", "2026-11-29T00:00:03.000Z", [], "connection_lost");
  assert.equal(manager.get("s").jobs[0]?.state, "unknown");
  assert.throws(() => manager.reconnectJob("j", { ...target, connectionRevision: "changed" }, "2026-11-29T00:00:04.000Z"), (error: unknown) => error instanceof DeveloperDeviceSessionError && error.code === "target_changed");
  manager.reconnectJob("j", target, "2026-11-29T00:00:05.000Z");
  assert.equal(manager.get("s").jobs[0]?.state, "running");
});

test("developer reconnect refuses a live job instead of creating a second executor", () => {
  const manager = new DeveloperDeviceSessionManager();
  manager.open({ sessionId: "live-session", ownerId: "u", workspaceId: "w", mode: "developer", target, effectiveCapabilities: ["adb:install"], now: "2026-11-29T00:00:00.000Z" });
  manager.authorize("live-session", "2026-11-29T00:00:01.000Z");
  manager.startJob("live-session", "live-job", "install", "2026-11-29T00:00:02.000Z");
  assert.throws(() => manager.reconnectJob("live-job", target, "2026-11-29T00:00:03.000Z"), (error: unknown) =>
    error instanceof DeveloperDeviceSessionError && error.code === "invalid_transition");
});

test("developer session manager reloads durable jobs and rejects duplicate sessions", () => {
  const store = new SqliteDeveloperDeviceSessionStore();
  const first = new DeveloperDeviceSessionManager({ persistence: store });
  first.open({ sessionId: "durable-session", ownerId: "u", workspaceId: "w", mode: "developer", target, effectiveCapabilities: ["adb:install"], now: "2026-11-29T00:00:00.000Z" });
  first.authorize("durable-session", "2026-11-29T00:00:01.000Z");
  first.startJob("durable-session", "durable-job", "install", "2026-11-29T00:00:02.000Z");
  first.completeJob("durable-job", "unknown", "2026-11-29T00:00:03.000Z", [], "connection_lost");

  const reopened = new DeveloperDeviceSessionManager({ persistence: store, executorLease });
  assert.equal(reopened.get("durable-session").jobs[0]?.state, "unknown");
  assert.throws(() => reopened.open({ sessionId: "durable-session", ownerId: "u", workspaceId: "w", mode: "developer", target, effectiveCapabilities: [], now: "2026-11-29T00:00:04.000Z" }), (error: unknown) => error instanceof DeveloperDeviceSessionError && error.code === "duplicate_session");
  reopened.reconnectJob("durable-job", target, "2026-11-29T00:00:05.000Z");
  assert.equal(reopened.get("durable-session").jobs[0]?.reconnectRevision, 1);
  assert.equal(reopened.get("durable-session").jobs[0]?.finishedAt, undefined);
  assert.equal(reopened.get("durable-session").jobs[0]?.errorCode, undefined);
  store.close();
});

test("suspension and revocation survive late job receipts, reconnect requests and restart recovery", t => {
  const now = "2026-12-14T12:00:00.000Z";
  for (const action of ["suspend", "revoke"] as const) {
    const persistence = new SqliteDeveloperDeviceSessionStore();
    t.after(() => persistence.close());
    const manager = new DeveloperDeviceSessionManager({ persistence, executorLease });
    manager.open({ sessionId: "s", ownerId: "u", workspaceId: "w", mode: "developer", target, effectiveCapabilities: [], now });
    manager.authorize("s", now);
    manager.startJob("s", "active", "test", now);
    manager.startJob("s", "late", "logs", now);
    const locked = manager[action]("s", now);
    manager.completeJob("late", "failed", now);
    assert.equal(manager.get("s").state, locked.state);
    assert.throws(() => manager.reconnectJob("active", target, now), { code: "authorization_expired" });
    const restored = new DeveloperDeviceSessionManager({ persistence, executorLease });
    assert.equal(restored.recoverAfterRestart(now)[0]?.state, locked.state);
    assert.equal(restored.get("s").jobs[0]?.state, "unknown");
    assert.throws(() => restored.reconnectJob("active", target, now), { code: "authorization_expired" });
    if (action === "revoke") assert.throws(() => restored.authorize("s", now), { code: "authorization_expired" });
    else {
      restored.authorize("s", now);
      assert.equal(restored.reconnectJob("active", target, now).state, "running");
    }
  }
});

test("a stale or mismatched executor lease cannot reactivate a job, even with a backdated request", t => {
  const now = "2026-01-01T00:00:00.000Z";
  const persistence = new SqliteDeveloperDeviceSessionStore();
  t.after(() => persistence.close());
  let override: Partial<DeveloperDeviceExecutorLeaseV1> = {};
  let lookups = 0;
  const manager = new DeveloperDeviceSessionManager({ persistence, executorLease: job => {
    lookups++;
    return { ...executorLease(job), ...override };
  } });
  manager.open({ sessionId: "s", ownerId: "u", workspaceId: "w", mode: "developer", target, effectiveCapabilities: [], now });
  manager.authorize("s", now);
  manager.startJob("s", "j", "build", now);
  manager.completeJob("j", "unknown", now, ["build:started"], "connection_lost");
  const before = persistence.getVersioned("s");
  for (override of [
    { sessionId: "another" }, { jobId: "another" }, { targetDeviceId: "another" },
    { connectionRevision: "changed" }, { processNonce: "" }, { executorId: "" },
    { issuedAt: "2025-12-31T23:59:00Z", expiresAt: "2026-01-01T00:01:00Z" },
    { issuedAt: "2099-01-01T00:00:00Z", expiresAt: "2099-01-01T00:01:00Z" },
  ]) {
    assert.throws(() => manager.reconnectJob("j", target, now), { code: "executor_unavailable" });
    assert.deepEqual(persistence.getVersioned("s"), before);
  }
  new DeveloperDeviceSessionManager({ persistence }).revoke("s", now);
  const attempts = lookups;
  override = {};
  assert.throws(() => manager.reconnectJob("j", target, now), { code: "authorization_expired" });
  assert.equal(lookups, attempts);
});

test("developer reconnect fails closed without a supervised executor lease", () => {
  const manager = new DeveloperDeviceSessionManager();
  manager.open({ sessionId: "unattached-session", ownerId: "u", workspaceId: "w", mode: "developer", target, effectiveCapabilities: [], now: "2026-11-29T00:00:00.000Z" });
  manager.authorize("unattached-session", "2026-11-29T00:00:01.000Z");
  manager.startJob("unattached-session", "unattached-job", "test", "2026-11-29T00:00:02.000Z");
  manager.completeJob("unattached-job", "unknown", "2026-11-29T00:00:03.000Z", [], "connection_lost");
  assert.throws(() => manager.reconnectJob("unattached-job", target, "2026-11-29T00:00:04.000Z"), (error: unknown) =>
    error instanceof DeveloperDeviceSessionError && error.code === "executor_unavailable");
  assert.equal(manager.get("unattached-session").jobs[0]?.state, "unknown");
});
