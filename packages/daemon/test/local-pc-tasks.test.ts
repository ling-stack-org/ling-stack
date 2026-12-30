import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import {
  DeviceCapabilityBroker, LinuxPcTargetExecutor, SqliteDeviceSupportStore, WindowsPcTargetExecutor,
} from "@ling-stack/core";
import { DeviceTaskDispatchWorker } from "../dist/features/device-support/device-task-dispatch-worker.js";
import { LocalPcTasks } from "../dist/features/device-support/local-pc-tasks.js";

function openBroker(t: TestContext) {
  const store = new SqliteDeviceSupportStore();
  t.after(() => store.close());
  return new DeviceCapabilityBroker({ store });
}

function onHost<T>(host: NodeJS.Platform, fn: () => T): T {
  const original = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { value: host });
  try {
    return fn();
  } finally {
    Object.defineProperty(process, "platform", original);
  }
}

test("local PC startup rejects incompatible, conflicting and oversized enrollments before registration", t => {
  const broker = openBroker(t);
  const linux = { LING_STACK_LINUX_PC_CONFIG: "/unread" };
  const windows = { LING_STACK_WINDOWS_PC_CONFIG_JSON: "{}" };
  assert.equal(LocalPcTasks.fromEnvironment(broker, {}), undefined);
  onHost("linux", () => {
    for (const env of [windows, { ...windows, ...linux }]) {
      assert.throws(() => LocalPcTasks.fromEnvironment(broker, env), /current operating system/u);
    }
  });
  onHost("win32", () => {
    assert.throws(() => LocalPcTasks.fromEnvironment(broker, linux), /current operating system/u);
    for (const value of [" ".repeat(65_536) + "{}", '{"command":"exec"}', '{"serviceNames":["*"]}']) {
      assert.throws(() => LocalPcTasks.fromEnvironment(broker, { LING_STACK_WINDOWS_PC_CONFIG_JSON: value }));
    }
  });
  assert.deepEqual(broker.adapters.list(), []);
});

for (const platform of ["linux", "windows"] as const) {
  test(platform + " operator scopes native aliases and binds approval, independent readback and replay", async t => {
    const broker = openBroker(t);
    const worker = new DeviceTaskDispatchWorker({ store: broker.store, broker });
    const windows = platform === "windows";
    const serviceName = windows ? "LingFixture" : "ling-fixture.service";
    const config = JSON.stringify({ restartServiceNames: [serviceName] });
    const env: NodeJS.ProcessEnv = {};
    if (windows) {
      env.LING_STACK_WINDOWS_PC_CONFIG_JSON = config;
    } else {
      const root = await mkdtemp(join(tmpdir(), "ling-linux-operator-"));
      t.after(() => rm(root, { recursive: true, force: true }));
      const file = join(root, "operator.json");
      await writeFile(file, config, { mode: 0o600 });
      env.LING_STACK_LINUX_PC_CONFIG = file;
      await chmod(file, 0o644);
      assert.throws(() => onHost("linux", () => LocalPcTasks.fromEnvironment(broker, env)), /only to their owner/u);
      await chmod(file, 0o600);
    }

    const target = windows ? WindowsPcTargetExecutor.prototype : LinuxPcTargetExecutor.prototype;
    const calls: string[] = [];
    t.mock.method(target, "describe", async () => ({
      platform, stableId: platform + "-test", hostname: "fixture", displayName: "PC fixture",
    }));
    t.mock.method(target, "restartService", async (input: { serviceName: string }) => {
      calls.push("restart " + input.serviceName);
    });
    t.mock.method(target, "readProcessService", async (input: { serviceName: string }) => {
      calls.push("read " + input.serviceName);
      return { serviceName: input.serviceName, state: "running", pid: 24 };
    });
    const tasks = onHost(windows ? "win32" : "linux", () => LocalPcTasks.fromEnvironment(broker, env));
    assert.ok(tasks);
    assert.equal(tasks.route, platform + "-pc");
    const profile = await tasks.discover();
    assert.deepEqual(profile.softwareProducts, [platform]);
    assert.deepEqual(profile.restartServiceNames, [serviceName]);
    assert.deepEqual(broker.store.getDevice(profile.deviceId)?.connectionRefs, ["local://" + platform]);
    const request = { requestId: "restart", deviceId: profile.deviceId, connectionRevision: profile.connectionRevision,
      capabilityId: "pc.repair.restart_service", input: { serviceName } };
    assert.throws(() => tasks.prepare({ ...request, input: { serviceName: "unlisted" } }), { statusCode: 400 });
    const version = { ...request, requestId: "version", capabilityId: "pc.observe.software_version" };
    assert.throws(() => tasks.prepare({ ...version, input: { productId: "unlisted" } }), { statusCode: 400 });
    const pending = tasks.prepare(request);
    assert.ok(pending.approval);
    assert.throws(() => tasks.approve(pending.taskId, { ...pending.approval, connectionRevision: "stale" }), { statusCode: 409 });
    assert.equal((await worker.drainOnce()).dispatched, 0);
    assert.deepEqual(calls, []);
    tasks.approve(pending.taskId, pending.approval);
    assert.equal((await worker.drainOnce()).dispatched, 1);
    assert.equal(tasks.get(pending.taskId).verification?.status, "verified");
    assert.equal(tasks.prepare(request).taskId, pending.taskId);
    assert.equal((await worker.drainOnce()).dispatched, 0);
    assert.deepEqual(calls, ["restart " + serviceName, "read " + serviceName]);
  });
}
