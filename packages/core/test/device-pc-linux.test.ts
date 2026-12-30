import assert from "node:assert/strict";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { LinuxPcTargetExecutor, parseLinuxPcTargetExecutorOptions } from "../dist/device-pc-linux.js";

const serviceName = "ling-worker.service";
const config = { serviceNames: ["logs.service"], restartServiceNames: [serviceName] };
const machineId = "123456789abcdef0123456789abcdef0";
const status = "MainPID=404\nId=ling-worker.service\nLoadState=loaded\nActiveState=active\nSubState=running\n";
type Host = NonNullable<ConstructorParameters<typeof LinuxPcTargetExecutor>[1]>;

function host(overrides: Partial<Host> = {}): Host {
  return {
    platform: "linux", getuid: () => 1001, geteuid: () => 1001,
    machineId: async () => machineId + "\n",
    systemOutput: async () => assert.fail("Unexpected systemctl invocation"),
    ...overrides,
  };
}

test("Linux selects exact service units and rejects command, path and version overrides", () => {
  assert.deepEqual(parseLinuxPcTargetExecutorOptions(config), config);
  for (const unit of ["worker", "worker.socket", "-x.service", "x@.service", "x*.service", "a/b.service",
    "x..service", "x.service --system", "x;true.service", "x\n.service", "x".repeat(121) + ".service"]) {
    assert.throws(() => parseLinuxPcTargetExecutorOptions({ restartServiceNames: [unit] }), TypeError);
  }
  for (const invalid of [{ serviceNames: [serviceName, serviceName] }, { systemOutput: "systemctl" },
    { uid: 0 }, { logSources: { log: { path: "/var/log/../auth", fields: ["message"] } } },
    { softwareVersionFiles: { linux: "/tmp/os" } }, { softwareVersionFiles: { product: "relative" } }]) {
    assert.throws(() => parseLinuxPcTargetExecutorOptions(invalid), TypeError);
  }
  if (process.platform !== "linux") assert.throws(() => new LinuxPcTargetExecutor(), { code: "service_unavailable" });
});

test("Linux binds inventory to a valid machine and user without exposing the machine id", async () => {
  const executor = new LinuxPcTargetExecutor({}, host());
  const description = await executor.describe();
  assert.match(description.stableId, /^[0-9a-f]{64}$/u);
  assert.equal(description.platform, "linux");
  assert.equal((await new LinuxPcTargetExecutor({}, host()).describe()).stableId, description.stableId);
  assert.notEqual((await new LinuxPcTargetExecutor({}, host({ getuid: () => 1002, geteuid: () => 1002 })).describe()).stableId, description.stableId);
  assert.notEqual((await new LinuxPcTargetExecutor({}, host({ machineId: async () => "f".repeat(32) })).describe()).stableId, description.stableId);
  for (const value of ["", "0".repeat(32), "uninitialized", machineId + "\nextra"]) {
    await assert.rejects(new LinuxPcTargetExecutor({}, host({ machineId: async () => value })).describe(), { code: "service_unavailable" });
  }
  const inventory = await executor.readInventory();
  assert.deepEqual(Object.keys(inventory as object).sort(), ["architecture", "cpuCount", "hostname", "memoryBytes", "osVersion", "platform"]);
  assert.equal(JSON.stringify([description, inventory]).includes(machineId), false);
  assert.deepEqual(await executor.readSoftwareVersion({ productId: "linux" }), { productId: "linux", version: description.osVersion });
  const network = await executor.readNetwork() as { interfaces: Record<string, unknown>[] };
  for (const row of network.interfaces) assert.deepEqual(Object.keys(row).sort(), ["families", "loopback", "name"]);
});

test("Linux user-level restart and readback pass fixed argv only to the injected runner", async () => {
  const calls: unknown[] = [];
  const signal = new AbortController().signal;
  const executor = new LinuxPcTargetExecutor(config, host({
    systemOutput: async (...args) => { calls.push(args); return status; },
  }));
  assert.deepEqual(await executor.readProcessService({}), { services: [serviceName, "logs.service"] });
  await assert.rejects(executor.restartService({ serviceName: "logs.service" }), { code: "permission_denied" });
  await assert.rejects(executor.readProcessService({ serviceName: "other.service" }), { code: "permission_denied" });
  await assert.rejects(executor.restartService({ serviceName, signal: AbortSignal.abort() }), { name: "AbortError" });
  await executor.restartService({ serviceName, signal });
  assert.deepEqual(await executor.readProcessService({ serviceName, signal }), { serviceName, state: "running", pid: 404 });
  const flags = ["--user", "--no-pager", "--no-ask-password"];
  assert.deepEqual(calls, [
    ["/usr/bin/systemctl", [...flags, "restart", "--", serviceName], signal, "/run/user/1001"],
    ["/usr/bin/systemctl", [...flags, "show", "--property=Id,LoadState,ActiveState,SubState,MainPID", "--", serviceName], signal, "/run/user/1001"],
  ]);
});

test("Linux denies privileged or changed user sessions before dispatch", async () => {
  for (const identity of [{ getuid: () => 0, geteuid: () => 0 }, { geteuid: () => 0 }]) {
    await assert.rejects(new LinuxPcTargetExecutor(config, host(identity)).restartService({ serviceName }), { code: "permission_denied" });
  }
  let uid = 1001;
  const executor = new LinuxPcTargetExecutor(config, host({ getuid: () => uid, geteuid: () => uid }));
  uid++;
  await assert.rejects(executor.restartService({ serviceName }), { code: "permission_denied" });
});

test("Linux readback checks the loaded unit, PID and running substate", async () => {
  const inspect = (text: string) => new LinuxPcTargetExecutor(config, host({ systemOutput: async () => text })).readProcessService({ serviceName });
  for (const changed of [status.replace(serviceName, "another.service"), status.replace("loaded", "not-found"),
    status + "Id=another.service\n", status.replace("MainPID=404\n", ""), status.replace("404", "0"),
    status.replace("404", "NaN"), status.replace("404", "4000000000")]) {
    await assert.rejects(inspect(changed), { code: "service_unavailable" });
  }
  for (const stopped of [status.replace("running", "exited"), status.replace("active", "inactive").replace("running", "dead")]) {
    assert.deepEqual(await inspect(stopped.replace("404", "0")), { serviceName, state: "not_running" });
  }
});

test("Linux projects only configured scalar log fields and bounded version files", { skip: process.platform === "win32" }, async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-linux-pc-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const log = join(root, "log"), version = join(root, "version"), link = join(root, "link");
  await writeFile(log, '{"event":"first"}\n{"event":"last","secret":"private","nested":{"token":"private"}}\n');
  await writeFile(version, "1.2.3-rc.1\n");
  await symlink(version, link);
  const executor = new LinuxPcTargetExecutor({ logSources: { events: { path: log, fields: ["event", "nested"] } },
    softwareVersionFiles: { worker: version, link } }, host());
  assert.deepEqual(await executor.readLogs({ source: "events", tail: 1 }), { source: "events", entries: [{ event: "last" }] });
  await assert.rejects(executor.readLogs({ source: log }), { code: "permission_denied" });
  await assert.rejects(executor.readLogs({ source: "events", tail: 201 }), { code: "permission_denied" });
  assert.deepEqual(await executor.readSoftwareVersion({ productId: "worker" }), { productId: "worker", version: "1.2.3-rc.1" });
  await assert.rejects(executor.readSoftwareVersion({ productId: "link" }), { code: "permission_denied" });
  await writeFile(version, "1".repeat(257));
  await assert.rejects(executor.readSoftwareVersion({ productId: "worker" }), { code: "service_unavailable" });
});
