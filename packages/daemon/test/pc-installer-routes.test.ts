import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  InMemoryPcInstallerStore,
  PcInstallerManager,
  SqlitePcInstallerStore,
  type PcInstallerExecutorV1,
} from "@ling-stack/core";
import { createDaemonServer } from "../dist/index.js";

const now = "2026-12-28T10:00:00.000Z";
const ownerScope = "owner:installer";
const deviceId = "pc:stable-1";
const packageValue = { packageId: "com.example.tool", version: "1.2.3", contentSha256: "a".repeat(64) } as const;
const binding = { stableHostId: "host:1", connectionRevision: "conn:1", scopeId: "scope:tools" } as const;
const scope = { scopeId: "scope:tools", root: "/Applications/LingTools", privilege: "user" as const };

test("daemon PC installer routes preserve owner/device scope and use a typed executor", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-pc-installer-route-"));
  const manager = new PcInstallerManager({
    store: new InMemoryPcInstallerStore(),
    allowedScopes: [scope],
    now: () => now,
    createInstallerId: () => "installer-route-1",
  });
  const calls: string[] = [];
  const executor: PcInstallerExecutorV1 = {
    binding,
    install: () => { calls.push("install"); },
    update: () => { calls.push("update"); },
    revoke: () => { calls.push("revoke"); },
    uninstall: () => { calls.push("uninstall"); },
    readback: () => {
      calls.push("readback");
      return { state: "installed", package: packageValue, binding, observedAt: now };
    },
  };
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root }, {
    pcInstallerManager: manager,
    pcInstallerExecutors: { get: candidate => candidate.stableHostId === binding.stableHostId ? executor : undefined },
  });
  t.after(async () => {
    await daemon.stop();
    await rm(root, { recursive: true, force: true });
  });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const collection = `${base}/device-support/pc-installers/${encodeURIComponent(deviceId)}?ownerScope=${encodeURIComponent(ownerScope)}`;
  const plan = await fetch(collection, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ownerScope, deviceId, operation: "install", package: packageValue, binding, scope }),
  });
  assert.equal(plan.status, 201);
  const planned = (await plan.json() as { installer: { installerId: string; actionDigest: string } }).installer;
  const itemPath = `${collection.split("?")[0]}/${planned.installerId}`;
  const item = `${itemPath}?ownerScope=${encodeURIComponent(ownerScope)}`;
  assert.equal((await fetch(item)).status, 200);
  assert.equal((await fetch(`${item.replace("owner%3Ainstaller", "owner%3Aother")}`)).status, 403);

  const approval = {
    approvalId: "approval-route-1",
    actionDigest: planned.actionDigest,
    approvedAt: now,
    expiresAt: "2026-12-28T11:00:00.000Z",
  };
  const approved = await fetch(`${itemPath}/approve?ownerScope=${encodeURIComponent(ownerScope)}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(approval),
  });
  assert.equal(approved.status, 200);
  const execute = await fetch(`${itemPath}/execute?ownerScope=${encodeURIComponent(ownerScope)}`, { method: "POST" });
  assert.equal(execute.status, 200);
  assert.equal((await execute.json() as { installer: { state: string } }).installer.state, "completed");
  assert.deepEqual(calls, ["install", "readback"]);

  const list = await fetch(collection);
  assert.equal(list.status, 200);
  assert.equal((await list.json() as { installers: unknown[] }).installers.length, 1);
});

test("daemon PC installer route fails closed when no manager is configured", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-pc-installer-unconfigured-"));
  const daemon = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root });
  t.after(async () => {
    await daemon.stop();
    await rm(root, { recursive: true, force: true });
  });
  await daemon.start();
  const address = daemon.server.address();
  assert.ok(address && typeof address === "object");
  const response = await fetch(`http://127.0.0.1:${address.port}/device-support/pc-installers/${encodeURIComponent(deviceId)}?ownerScope=${encodeURIComponent(ownerScope)}`);
  assert.equal(response.status, 503);
  assert.equal((await response.json() as { error: string }).error, "pc_installer_unavailable");
});

test("daemon default PC installer configuration restores SQLite records after restart", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-pc-installer-default-"));
  const configPath = join(root, "pc-installer.json");
  await writeFile(configPath, JSON.stringify({ allowedScopes: [scope] }), { mode: 0o600 });
  const savedHome = process.env.LING_STACK_HOME;
  const savedConfig = process.env.LING_STACK_PC_INSTALLER_CONFIG;
  process.env.LING_STACK_HOME = root;
  process.env.LING_STACK_PC_INSTALLER_CONFIG = configPath;
  let first = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root });
  t.after(async () => {
    await first.stop();
    if (savedHome === undefined) delete process.env.LING_STACK_HOME;
    else process.env.LING_STACK_HOME = savedHome;
    if (savedConfig === undefined) delete process.env.LING_STACK_PC_INSTALLER_CONFIG;
    else process.env.LING_STACK_PC_INSTALLER_CONFIG = savedConfig;
    await rm(root, { recursive: true, force: true });
  });
  await first.start();
  let address = first.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const collectionPath = `/device-support/pc-installers/${encodeURIComponent(deviceId)}?ownerScope=${encodeURIComponent(ownerScope)}`;
  const plan = await fetch(base + collectionPath, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ownerScope, deviceId, operation: "install", package: packageValue, binding, scope }),
  });
  assert.equal(plan.status, 201);
  const planned = (await plan.json() as { installer: { installerId: string; actionDigest: string } }).installer;
  const approvedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const approval = await fetch(`${base}${collectionPath.split("?")[0]}/${planned.installerId}/approve?ownerScope=${encodeURIComponent(ownerScope)}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ approvalId: "approval-default-1", actionDigest: planned.actionDigest, approvedAt, expiresAt }),
  });
  assert.equal(approval.status, 200);
  await first.stop();

  const interrupted = new SqlitePcInstallerStore({ databasePath: join(root, "state", "device-support", "pc-installers.sqlite") });
  const manager = new PcInstallerManager({ store: interrupted, allowedScopes: [scope] });
  for (const state of ["executing", "verifying"] as const) {
    const plan = manager.plan({ ownerScope, deviceId, installerId: state, operation: "install", package: packageValue, binding, scope });
    const approved = manager.approve(state, { approvalId: state, actionDigest: plan.actionDigest, approvedAt: new Date().toISOString(), expiresAt });
    interrupted.write({ ...approved, state, attempt: 2 });
  }
  interrupted.close();

  first = createDaemonServer({ host: "127.0.0.1", port: 0, defaultWorkspaceCwd: root });
  await first.start();
  address = first.server.address();
  assert.ok(address && typeof address === "object");
  const collection = `http://127.0.0.1:${address.port}${collectionPath.split("?")[0]}`;
  const restored = await fetch(`${collection}/${planned.installerId}?ownerScope=${encodeURIComponent(ownerScope)}`);
  assert.equal(restored.status, 200);
  assert.equal((await restored.json() as { installer: { state: string } }).installer.state, "approved");
  for (const previous of ["executing", "verifying"]) {
    const response = await fetch(`${collection}/${previous}?ownerScope=${encodeURIComponent(ownerScope)}`);
    assert.equal(response.status, 200);
    const { installer } = await response.json() as { installer: { state: string; attempt: number; failure: { code: string } } };
    assert.equal(installer.state, "unknown");
    assert.equal(installer.attempt, 2);
    assert.equal(installer.failure.code, "unknown_outcome");
  }
  const execute = await fetch(`${collection}/${planned.installerId}/execute?ownerScope=${encodeURIComponent(ownerScope)}`, { method: "POST" });
  assert.equal(execute.status, 503);
  assert.equal((await execute.json() as { error: string }).error, "pc_installer_executor_unavailable");
});
