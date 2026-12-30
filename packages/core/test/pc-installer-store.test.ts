import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  PcInstallerManager,
  SqlitePcInstallerStore,
  type PcInstallerExecutorV1,
} from "../dist/index.js";

const now = "2026-12-28T10:00:00.000Z";
const packageValue = { packageId: "com.example.tool", version: "1.2.3", contentSha256: "a".repeat(64) } as const;
const binding = { stableHostId: "host:1", connectionRevision: "conn:1", scopeId: "scope:tools" } as const;
const scope = { scopeId: "scope:tools", root: "/Applications/LingTools", privilege: "user" as const };

test("SQLite PC installer store reopens planned, approved and terminal records", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-pc-installer-store-"));
  const path = join(root, "pc-installers.sqlite");
  const firstStore = new SqlitePcInstallerStore({ databasePath: path });
  const manager = new PcInstallerManager({
    store: firstStore,
    allowedScopes: [scope],
    now: () => now,
    createInstallerId: () => "installer-sqlite-1",
  });
  const planned = manager.plan({
    ownerScope: "owner:one", deviceId: "pc:one", operation: "install", package: packageValue, binding, scope,
  });
  manager.approve(planned.installerId, {
    approvalId: "approval-sqlite-1", actionDigest: planned.actionDigest,
    approvedAt: now, expiresAt: "2026-12-28T11:00:00.000Z",
  });
  firstStore.close();

  const reopenedStore = new SqlitePcInstallerStore({ databasePath: path });
  const reopenedManager = new PcInstallerManager({ store: reopenedStore, allowedScopes: [scope], now: () => now });
  assert.equal(reopenedManager.get(planned.installerId).state, "approved");
  assert.equal(reopenedManager.list("owner:one", "pc:one").length, 1);
  assert.equal(reopenedManager.list("owner:other", "pc:one").length, 0);
  const executor: PcInstallerExecutorV1 = {
    binding,
    install: () => undefined,
    update: () => undefined,
    revoke: () => undefined,
    uninstall: () => undefined,
    readback: () => ({ state: "installed", package: packageValue, binding, observedAt: now }),
  };
  const completed = await reopenedManager.execute(planned.installerId, executor);
  assert.equal(completed.state, "completed");
  reopenedStore.close();

  const finalStore = new SqlitePcInstallerStore({ databasePath: path });
  assert.equal(finalStore.read(planned.installerId)?.state, "completed");
  finalStore.close();
  await rm(root, { recursive: true, force: true });
});

test("SQLite PC installer store rejects a stored record that fails the contract", () => {
  const store = new SqlitePcInstallerStore();
  store.database.prepare(`
    INSERT INTO pc_installers(installer_id,owner_scope,device_id,state,updated_at,record_json)
    VALUES(?,?,?,?,?,?)
  `).run("bad", "owner", "device", "planned", now, JSON.stringify({ installerId: "bad" }));
  assert.throws(() => store.read("bad"), /Stored PC installer record is invalid/);
  store.close();
});

test("independent SQLite owners serialize a host and fence late replies after restart", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-pc-installer-recovery-"));
  const databasePath = join(root, "pc-installers.sqlite");
  const firstStore = new SqlitePcInstallerStore({ databasePath });
  const secondStore = new SqlitePcInstallerStore({ databasePath });
  t.after(async () => {
    firstStore.close();
    secondStore.close();
    await rm(root, { recursive: true, force: true });
  });
  const first = new PcInstallerManager({ store: firstStore, allowedScopes: [scope], now: () => now });
  const second = new PcInstallerManager({ store: secondStore, allowedScopes: [scope], now: () => now });
  for (const id of ["a", "b"]) {
    const planned = first.plan({
      installerId: id, ownerScope: "owner:one", deviceId: id, operation: "install", package: packageValue, binding, scope,
    });
    first.approve(id, { approvalId: id, actionDigest: planned.actionDigest, approvedAt: now, expiresAt: "2026-12-28T11:00:00.000Z" });
  }
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const calls: string[] = [];
  const executor: PcInstallerExecutorV1 = {
    binding,
    install: ({ record }) => { calls.push(record.installerId); return pending; },
    update: () => assert.fail(),
    revoke: () => assert.fail(),
    uninstall: () => assert.fail(),
    readback: () => {
      calls.push("readback");
      return { state: "installed", package: packageValue, binding, observedAt: now };
    },
  };
  const late = first.execute("a", executor);
  await assert.rejects(second.execute("b", executor), { code: "invalid_transition" });
  assert.equal(second.get("b").state, "approved");
  assert.deepEqual(second.recoverAfterRestart().map(record => record.state), ["unknown"]);
  assert.deepEqual(second.recoverAfterRestart(), []);
  release();
  await assert.rejects(late, { code: "invalid_transition" });
  const record = second.get("a");
  assert.equal(record.state, "unknown");
  assert.equal(record.attempt, 2);
  const settled = await second.retry("a", executor, { ...record.approval!, approvalId: "reconcile" });
  assert.equal(settled.state, "completed");
  assert.deepEqual(calls, ["a", "readback"]);
});
