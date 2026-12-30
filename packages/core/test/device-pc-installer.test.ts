import assert from "node:assert/strict";
import test from "node:test";

import {
  InMemoryPcInstallerStore,
  PcInstallerError,
  PcInstallerManager,
  type PcInstallerExecutorV1,
} from "../dist/index.js";

const now = "2026-12-28T10:00:00.000Z";
const packageValue = { packageId: "com.example.tool", version: "1.2.3", contentSha256: "a".repeat(64) } as const;
const binding = { stableHostId: "host:1", connectionRevision: "conn:1", scopeId: "scope:tools" } as const;
const scope = { scopeId: "scope:tools", root: "/Applications/LingTools", privilege: "user" as const };

function setup(operation: "install" | "update" | "revoke" | "uninstall" = "install") {
  const manager = new PcInstallerManager({
    store: new InMemoryPcInstallerStore(), allowedScopes: [scope], now: () => now, createInstallerId: () => `installer-${operation}`,
  });
  const planned = manager.plan({ ownerScope: "owner:installer", deviceId: "pc:stable-1", operation, package: packageValue, binding, scope });
  const approval = { approvalId: `approval-${operation}`, actionDigest: planned.actionDigest, approvedAt: now, expiresAt: "2026-12-28T11:00:00.000Z" } as const;
  return { manager, planned, approval };
}

function executor(readbackState: "installed" | "revoked" | "absent", calls: string[] = []): PcInstallerExecutorV1 {
  return {
    binding,
    async install() { calls.push("install"); },
    async update() { calls.push("update"); },
    async revoke() { calls.push("revoke"); },
    async uninstall() { calls.push("uninstall"); },
    readback() { calls.push(`readback:${readbackState}`); return { state: readbackState, package: packageValue, binding, observedAt: now }; },
  };
}

test("typed PC installer applies an approved allowlisted package and verifies stable-host readback", async () => {
  const { manager, planned, approval } = setup();
  manager.approve(planned.installerId, approval);
  const calls: string[] = [];
  const completed = await manager.execute(planned.installerId, executor("installed", calls));
  assert.equal(completed.state, "completed");
  assert.deepEqual(calls, ["install", "readback:installed"]);
  assert.equal(completed.readback?.binding.stableHostId, binding.stableHostId);
});

test("installer refuses an unallowlisted scope or a different stable host", async () => {
  const { manager, planned, approval } = setup();
  assert.throws(() => manager.plan({
    ownerScope: planned.ownerScope, deviceId: planned.deviceId, operation: "install", package: packageValue,
    binding, scope: { ...scope, root: "/tmp/other" },
  }), (error: unknown) => error instanceof PcInstallerError && error.code === "scope_not_allowlisted");
  manager.approve(planned.installerId, approval);
  const drifted = { ...executor("installed"), binding: { ...binding, stableHostId: "host:other" } } as PcInstallerExecutorV1;
  await assert.rejects(manager.execute(planned.installerId, drifted), /PC installer executor binding/);
});

test("lost installer reply becomes unknown and retry requires fresh readback and approval", async () => {
  const { manager, planned, approval } = setup("update");
  manager.approve(planned.installerId, approval);
  const lost = executor("absent");
  lost.update = async () => { throw new PcInstallerError("execution_failed", "installer reply was lost", "unknown"); };
  const unknown = await manager.execute(planned.installerId, lost);
  assert.equal(unknown.state, "unknown");
  await assert.rejects(manager.execute(planned.installerId, lost), /cannot transition from unknown/);
  const calls: string[] = [];
  let installed = false;
  const recoveredExecutor = executor("absent", calls);
  recoveredExecutor.update = async () => { calls.push("update"); installed = true; };
  recoveredExecutor.readback = () => {
    const state = installed ? "installed" : "absent";
    calls.push(`readback:${state}`);
    return { state, package: packageValue, binding, observedAt: now };
  };
  const retryApproval = { ...approval, approvalId: "approval-update-retry" };
  const completed = await manager.retry(planned.installerId, recoveredExecutor, retryApproval);
  assert.equal(completed.state, "completed");
  assert.deepEqual(calls, ["readback:absent", "update", "readback:installed"]);
});

test("retry settles an already-applied package without sending a second installer command", async () => {
  const { manager, planned, approval } = setup();
  manager.approve(planned.installerId, approval);
  const lost = executor("installed");
  lost.install = async () => { throw new PcInstallerError("execution_failed", "ack lost", "unknown"); };
  assert.equal((await manager.execute(planned.installerId, lost)).state, "unknown");
  const calls: string[] = [];
  const settled = await manager.retry(planned.installerId, executor("installed", calls), { ...approval, approvalId: "approval-retry" });
  assert.equal(settled.state, "completed");
  assert.deepEqual(calls, ["readback:installed"]);
});

test("revoke and uninstall require their distinct terminal readback states", async () => {
  for (const [operation, state] of [["revoke", "revoked"], ["uninstall", "absent"]] as const) {
    const { manager, planned, approval } = setup(operation);
    manager.approve(planned.installerId, approval);
    const result = await manager.execute(planned.installerId, executor(state));
    assert.equal(result.state, operation === "revoke" ? "revoked" : "uninstalled");
  }
});

test("readback binding drift settles as failed instead of leaving a verifying record", async () => {
  const { manager, planned, approval } = setup();
  manager.approve(planned.installerId, approval);
  const drifted = executor("installed");
  drifted.readback = () => ({ state: "installed", package: { ...packageValue, version: "9.9.9" }, binding, observedAt: now });
  const failed = await manager.execute(planned.installerId, drifted);
  assert.equal(failed.state, "failed");
  assert.equal(failed.failure?.code, "readback_mismatch");
  assert.match(failed.failure?.message ?? "", /readback/i);
});

test("retry advances the physical attempt once after a fresh approval", async () => {
  const { manager, planned, approval } = setup("update");
  manager.approve(planned.installerId, approval);
  const lost = executor("absent");
  lost.update = async () => { throw new PcInstallerError("execution_failed", "lost", "unknown"); };
  const unknown = await manager.execute(planned.installerId, lost);
  assert.equal(unknown.attempt, 2);
  let installed = false;
  const retryExecutor = executor("absent");
  retryExecutor.readback = () => ({ state: installed ? "installed" : "absent", package: packageValue, binding, observedAt: now });
  retryExecutor.update = async () => { installed = true; };
  const retry = await manager.retry(planned.installerId, retryExecutor, { ...approval, approvalId: "approval-retry-once" });
  assert.equal(retry.state, "completed");
  assert.equal(retry.attempt, 3);
});

test("dispatch rechecks the persisted approval, package and current installer scope before calling the executor", async () => {
  const { manager, planned, approval } = setup();
  const approved = manager.approve(planned.installerId, approval);
  const calls: string[] = [];
  const target = executor("installed", calls);
  const expired = new PcInstallerManager({ store: manager.store, allowedScopes: [scope], now: () => approval.expiresAt });
  await assert.rejects(expired.execute(planned.installerId, target), { code: "approval_mismatch" });
  const changed = new PcInstallerManager({ store: manager.store, allowedScopes: [{ ...scope, root: "/new-root" }], now: () => now });
  await assert.rejects(changed.execute(planned.installerId, target), { code: "scope_not_allowlisted" });
  manager.store.write({ ...approved, package: { ...packageValue, version: "1.2.4" } });
  await assert.rejects(manager.execute(planned.installerId, target), { code: "approval_mismatch" });
  assert.deepEqual(calls, []);
  assert.equal(manager.get(planned.installerId).state, "approved");
});

test("uncertain installer transport errors require readback and a different approval before retrying", async () => {
  const { manager, planned, approval } = setup();
  manager.approve(planned.installerId, approval);
  const lost = executor("absent");
  lost.install = () => { throw new Error("Connection closed after install"); };
  const result = await manager.execute(planned.installerId, lost);
  assert.equal(result.state, "unknown");
  assert.equal(result.failure?.code, "unknown_outcome");
  const calls: string[] = [];
  await assert.rejects(manager.retry(planned.installerId, executor("absent", calls), approval), { code: "approval_mismatch" });
  assert.deepEqual(calls, ["readback:absent"]);
  assert.equal(manager.get(planned.installerId).state, "unknown");
});

test("concurrent retries cannot use the same readback window to repeat a package installation", async () => {
  const { manager, planned, approval } = setup();
  manager.approve(planned.installerId, approval);
  const rejected = executor("absent");
  rejected.install = () => { throw new PcInstallerError("execution_failed", "not applied"); };
  assert.equal((await manager.execute(planned.installerId, rejected)).state, "failed");
  let installed = false;
  let installs = 0;
  const target = executor("absent");
  target.install = () => { installed = true; installs++; };
  target.readback = () => ({ state: installed ? "installed" : "absent", package: packageValue, binding, observedAt: now });
  const results = await Promise.allSettled(["retry-1", "retry-2"].map(approvalId =>
    manager.retry(planned.installerId, target, { ...approval, approvalId })));
  assert.equal(installs, 1);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(manager.get(planned.installerId).state, "completed");
});

test("installer cannot verify the command or reconcile a retry with a stale target observation", async () => {
  const { manager, planned, approval } = setup();
  manager.approve(planned.installerId, approval);
  const calls: string[] = [];
  const target = executor("installed", calls);
  target.readback = () => ({ state: "installed", package: packageValue, binding, observedAt: "2026-12-28T09:59:59.000Z" });
  const result = await manager.execute(planned.installerId, target);
  assert.equal(result.failure?.code, "readback_mismatch");
  await assert.rejects(manager.retry(planned.installerId, target, { ...approval, approvalId: "retry" }), { code: "readback_mismatch" });
  assert.deepEqual(calls, ["install"]);
});

test("approval expiring while the intent is persisted cannot reach the installer", async () => {
  const { manager, planned, approval } = setup();
  manager.approve(planned.installerId, approval);
  const dispatch = new PcInstallerManager({
    store: manager.store, allowedScopes: [scope],
    now: () => manager.get(planned.installerId).state === "executing" ? approval.expiresAt : now,
  });
  const calls: string[] = [];
  assert.equal((await dispatch.execute(planned.installerId, executor("installed", calls))).state, "failed");
  assert.deepEqual(calls, []);
});

test("expired approvals can be renewed once and failed retry reads retain only a redacted unknown result", async () => {
  const { manager, planned, approval } = setup();
  manager.approve(planned.installerId, approval);
  const later = new PcInstallerManager({ store: manager.store, allowedScopes: [scope], now: () => approval.expiresAt });
  const replacement = { ...approval, approvalId: "replacement", approvedAt: approval.expiresAt, expiresAt: "2026-12-28T12:00:00.000Z" };
  assert.throws(() => manager.approve(planned.installerId, replacement), { code: "invalid_transition" });
  later.approve(planned.installerId, replacement);
  const calls: string[] = [];
  const target = executor("absent", calls);
  target.readback = () => { throw new Error("private transport diagnostic"); };
  assert.equal((await later.execute(planned.installerId, target)).state, "unknown");
  const result = await later.retry(planned.installerId, target, { ...replacement, approvalId: "reconcile" });
  assert.equal(result.state, "unknown");
  assert.doesNotMatch(JSON.stringify(result), /private transport diagnostic/);
  assert.deepEqual(calls, ["install"]);
});
