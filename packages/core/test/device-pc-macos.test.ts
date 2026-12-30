import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import test from "node:test";
import type { DeviceActionRequestV1 } from "@ling-stack/contracts";
import { MacosPcTargetExecutor, parseMacosPcTargetExecutorOptions } from "../dist/device-pc-macos.js";
import { PcAdapter } from "../dist/device-pc.js";
import { DeviceCapabilityBroker, digestRequest } from "../dist/device-support.js";
import { SqliteDeviceSupportStore } from "../dist/storage/sqlite/device-support-store.js";

test("macOS executor configuration accepts only specific services and bounded file projections", () => {
  const config = { restartServiceNames: ["local.ling.fixture"], logSources: { sample: { path: "/tmp/ling-test.log", fields: ["event"] } } };
  assert.deepEqual(parseMacosPcTargetExecutorOptions(config), config);
  for (const invalid of [
    { extra: true }, { serviceNames: ["system/daemon"] }, { restartServiceNames: ["-k"] }, { serviceNames: ["x", "x"] },
    { logSources: { log: { path: "/tmp/out", fields: [], raw: true } } }, { logSources: { log: { path: "/tmp/out", fields: ["a.b"] } } },
    { softwareVersionFiles: { macos: "/tmp/replace" } }, { softwareVersionFiles: { "../alias": "/tmp/file" } },
    { softwareVersionFiles: { tool: "relative" } }, { logSources: { log: { path: "/tmp/../tmp/file", fields: ["a"] } } },
  ]) assert.throws(() => parseMacosPcTargetExecutorOptions(invalid));
});

test("macOS reads authorized fields and restarts one approved temporary GUI service with independent health verification",
  { skip: process.platform !== "darwin" || process.env.LING_MACOS_LAUNCHD_ACCEPTANCE !== "1" }, async () => {
    const dir = mkdtempSync(join(tmpdir(), "ling-pc-macos-"));
    const label = "local.ling.acceptance." + randomUUID();
    const gui = "gui/" + process.getuid!();
    const target = gui + "/" + label;
    const launch = (...args: string[]) => promisify(execFile)("/bin/launchctl", args, { timeout: 12_000 });
    const script = join(dir, "fixture.cjs"), plist = join(dir, "fixture.plist");
    const health = join(dir, "health.json"), journal = join(dir, "journal.jsonl"), version = join(dir, "version");
    writeFileSync(script, `const fs = require('node:fs');
      const server = require('node:http').createServer((req, res) => {res.end(String(process.pid))});
      server.listen(0, '127.0.0.1', () => {
        fs.appendFileSync(process.argv[3], JSON.stringify({pid:process.pid, event:"started", privateField:"excluded"})+"\\n");
        fs.writeFileSync(process.argv[2]+".tmp", JSON.stringify({pid:process.pid, port:server.address().port}));
        fs.renameSync(process.argv[2]+".tmp",process.argv[2]);
      });`);
    const xml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    writeFileSync(plist, '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>Label</key><string>' + label
      + '</string><key>ProgramArguments</key><array>' + [process.execPath, script, health, journal].map(arg => "<string>" + xml(arg) + "</string>").join("")
      + '</array><key>RunAtLoad</key><true/><key>ThrottleInterval</key><integer>1</integer></dict></plist>');
    writeFileSync(version, "1.2.3-rc.1\n");
    const store = new SqliteDeviceSupportStore();
    let loaded = false;
    const healthy = async (previous?: number) => {
      const until = Date.now() + 12_000;
      while (Date.now() < until) {
        if (existsSync(health)) {
          const data: { pid: number; port: number } = JSON.parse(readFileSync(health, "utf8"));
          if (data.pid !== previous) {
            const res = await fetch("http://127.0.0.1:" + data.port, { signal: AbortSignal.timeout(2000) });
            assert.equal(await res.text(), String(data.pid));
            return data.pid;
          }
        }
        await setTimeout(50);
      }
      throw new Error("The temporary launch agent did not pass its health check");
    };
    try {
      await launch("bootstrap", gui, plist);
      loaded = true;
      const before = await healthy();
      const readOnly = new MacosPcTargetExecutor();
      await assert.rejects(readOnly.restartService({ serviceName: label }), { code: "permission_denied" });
      const executor = new MacosPcTargetExecutor({ restartServiceNames: [label],
        logSources: { activity: { path: journal, fields: ["event"] } }, softwareVersionFiles: { fixture: version } });
      const description = await executor.describe();
      assert.match(description.stableId ?? "", /^[0-9a-f]{64}$/);
      assert.equal((await readOnly.describe()).stableId, description.stableId);
      const inventory = await executor.readInventory();
      assert.deepEqual(Object.keys(inventory as object).sort(), ["architecture", "cpuCount", "hostname", "memoryBytes", "osVersion", "platform"]);
      const network = await executor.readNetwork() as { interfaces: Record<string, unknown>[] };
      assert.ok(network.interfaces.some(item => item.loopback === true));
      assert.ok(network.interfaces.every(item => Object.keys(item).sort().join(",") === "families,loopback,name"));
      assert.deepEqual(await executor.readProcessService({}), { services: [label] });
      assert.deepEqual(await executor.readProcessService({ serviceName: label }), { serviceName: label, state: "running", pid: before });
      assert.deepEqual(await executor.readLogs({ source: "activity" }), { source: "activity", entries: [{ event: "started" }] });
      assert.deepEqual(await executor.readSoftwareVersion({ productId: "fixture" }), { productId: "fixture", version: "1.2.3-rc.1" });
      await assert.rejects(executor.readLogs({ source: journal }), { code: "permission_denied" });
      const adapter = new PcAdapter({ executor, allowedServiceNames: [label] });
      const broker = new DeviceCapabilityBroker({ store });
      broker.registerAdapter(adapter);
      const profile = await broker.discover(adapter.manifest.adapterId, { ownerId: "test-owner", connectionRef: "local://macos" });
      const snapshot = store.getLatestCapabilitySnapshot(profile.device.id)!;
      const now = new Date().toISOString();
      broker.createTask({ id: "restart-fixture", ownerKind: "daemon", ownerId: "test-owner", status: "planning",
        targetDeviceIds: [profile.device.id], capabilitySnapshotIds: [snapshot.snapshotId], createdAt: now, updatedAt: now });
      const action: DeviceActionRequestV1 = { taskId: "restart-fixture", actionId: "restart", capabilityId: "pc.repair.restart_service",
        capabilitySchemaVersion: "1.0", capabilitySnapshotId: snapshot.snapshotId, targetDeviceId: profile.device.id,
        normalizedInput: { serviceName: label }, expectedVerification: { serviceName: label, state: "running" }, idempotencyKey: "fixture-restart" };
      await assert.rejects(broker.execute(action), { code: "permission_denied" });
      assert.equal(await healthy(), before);
      const approved = { ...action, approvalId: "fixture-approval", approval: {
        approvalId: "fixture-approval", taskId: action.taskId, actionId: action.actionId, targetDeviceId: profile.device.id,
        capabilitySnapshotId: snapshot.snapshotId, connectionRevision: snapshot.connectionRevision, policyRevision: broker.policyRevision,
        normalizedInputDigest: digestRequest(action), expiresAt: new Date(Date.now() + 60_000).toISOString(),
      } };
      const result = await broker.execute(approved);
      assert.equal(result.attempt.verification?.status, "verified", JSON.stringify(result.attempt));
      const after = await healthy(before);
      assert.notEqual(before, after);
      assert.deepEqual(await executor.readProcessService({ serviceName: label }), { serviceName: label, state: "running", pid: after });
      assert.equal((await broker.execute(approved)).attempt.attemptId, result.attempt.attemptId);
      assert.equal(readFileSync(journal, "utf8").trim().split("\n").length, 2);
      const alias = join(dir, "alias");
      symlinkSync(version, alias);
      await assert.rejects(new MacosPcTargetExecutor({ softwareVersionFiles: { reference: alias } }).readSoftwareVersion({ productId: "reference" }), { code: "permission_denied" });
    } finally {
      store.close();
      try { if (loaded) await launch("bootout", target); }
      finally { rmSync(dir, { recursive: true, force: true }); }
    }
    await assert.rejects(launch("print", target));
  });
