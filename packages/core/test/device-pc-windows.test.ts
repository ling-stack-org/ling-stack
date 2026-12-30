import assert from "node:assert/strict";
import childProcess, { type ExecFileOptions } from "node:child_process";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import test, { type TestContext } from "node:test";
import { parseWindowsPcTargetExecutorOptions, WindowsPcTargetExecutor } from "../dist/device-pc-windows.js";

const serviceName = "Ling.Test";
const system = "\\\\?\\GLOBALROOT\\SystemRoot\\System32";
const config = {
  restartServiceNames: [serviceName], serviceNames: ["ReadOnly"],
  logSources: { activity: { path: "C:\\Ling\\events.jsonl", fields: ["event"] } },
  softwareVersionFiles: { app: "C:\\Program Files\\Ling\\version" },
};

test("Windows configuration accepts exact service labels and bounded local file aliases", () => {
  assert.deepEqual(parseWindowsPcTargetExecutorOptions(config), config);
  for (const invalid of [
    { command: "sc.exe" }, { serviceNames: ["\\\\host"] }, { restartServiceNames: ["stop Ling.Test"] },
    { serviceNames: ["Ling.Test"], restartServiceNames: ["ling.test"] }, { serviceNames: ["*"] },
    { serviceNames: ["-s"] }, { serviceNames: ["s&x"] }, { serviceNames: ["a".repeat(129)] },
    { softwareVersionFiles: { windows: config.softwareVersionFiles.app } },
    { logSources: { test: { path: config.logSources.activity.path, fields: [] } } },
  ]) assert.throws(() => parseWindowsPcTargetExecutorOptions(invalid), TypeError);
  for (const path of [
    "C:", "C:\\", "C:foo", "/tmp/foo", "\\\\server\\share\\app", "\\\\?\\C:\\app", "\\\\.\\NUL",
    "C:\\file:stream", "C:\\logs\\..\\private", "C:\\CON.txt", "C:\\tmp\\COM1", "C:\\logs\\name. ",
    "C:\\logs\\*.txt", "C:\\tmp\\", "C:/tmp/file",
  ]) assert.throws(() => parseWindowsPcTargetExecutorOptions({ softwareVersionFiles: { app: path } }), TypeError, path);
  if (process.platform !== "win32") assert.throws(() => new WindowsPcTargetExecutor(), { code: "service_unavailable" });
});

function fixture(t: TestContext) {
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { value: "win32" });
  t.after(() => {
    Object.defineProperty(process, "platform", platform);
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  const calls: string[][] = [];
  const replies: (string | number)[] = [];
  const executor = new WindowsPcTargetExecutor(config);
  const output = {
    guid: "    MachineGuid    REG_SZ    7456c573-09c2-4f7d-a427-4871818dc999\r\n",
    user: '"domain\\test","S-1-5-21-123-456-789-1001"\r\n',
  };
  t.mock.method(os, "release", () => "10.0.22621");
  syncBuiltinESMExports();
  t.mock.method(childProcess, "execFile", ((
    file: string, args: string[], options: ExecFileOptions, complete: (failure: Error | null, stdout: string) => void,
  ) => {
    assert.equal(options.cwd, system);
    assert.equal(options.shell, false);
    assert.equal(options.windowsHide, true);
    assert.deepEqual(Object.keys(options.env!), ["SystemRoot"]);
    assert.ok(options.timeout! <= 8_000 && options.maxBuffer! <= 64 * 1024);
    calls.push([file, ...args]);
    const result = file === system + "\\reg.exe" ? output.guid : file === system + "\\whoami.exe" ? output.user : replies.shift();
    if (result === undefined) assert.fail("Unexpected command " + args.join(" "));
    if (typeof result === "number") complete(Object.assign(new Error("private failure"), { code: result }), "");
    else complete(null, result);
  }) as unknown as typeof childProcess.execFile);
  return { calls, replies, executor, output };
}

function status(state: string, pid = 0): string {
  return ["", "SERVICE_NAME: Ling.Test", "        TYPE               : 10  WIN32_OWN_PROCESS",
    "        STATE              : " + state, "        PID                : " + pid, ""].join("\r\n");
}

test("Windows identity binds both the machine and current user without disclosing either identifier", async t => {
  const { executor, calls, output } = fixture(t);
  const description = await executor.describe();
  assert.match(description.stableId, /^[0-9a-f]{64}$/u);
  assert.deepEqual(calls, [
    [system + "\\reg.exe", "query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid", "/reg:64"],
    [system + "\\whoami.exe", "/user", "/fo", "csv", "/nh"],
  ]);
  assert.equal(description.platform, "windows");
  assert.equal(description.osVersion, "10.0.22621");
  assert.doesNotMatch(JSON.stringify([description, await executor.readInventory()]), /7456c573|S-1-5-21|domain\\/u);
  assert.deepEqual(await executor.readSoftwareVersion({ productId: "windows" }), { productId: "windows", version: "10.0.22621" });
  output.user = output.user.replace("1001", "1002");
  const other = await executor.describe();
  assert.notEqual(description.stableId, other.stableId);
  output.guid = output.guid.replace("7456c573", "7456c574");
  assert.notEqual((await executor.describe()).stableId, other.stableId);
  output.guid = output.guid.replace(/[0-9a-f-]{36}/u, "00000000-0000-0000-0000-000000000000");
  await assert.rejects(executor.describe(), { code: "service_unavailable" });
});

test("Windows SCM only restarts an approved running service and observes both transitions", async t => {
  const { calls, replies, executor } = fixture(t);
  assert.deepEqual(await executor.readProcessService({}), { services: ["Ling.Test", "ReadOnly"] });
  await assert.rejects(executor.readProcessService({ serviceName: "Other" }), { code: "permission_denied" });
  await assert.rejects(executor.restartService({ serviceName: "ReadOnly" }), { code: "permission_denied" });
  await assert.rejects(executor.restartService({ serviceName, signal: AbortSignal.abort() }), { name: "AbortError" });
  assert.equal(calls.length, 0);
  replies.push(status("4  RUNNING", 12), "", status("3 STOP_PENDING", 12), status("1 STOPPED"),
    "", status("2 START_PENDING"), status("4 RUNNING", 24), status("4 RUNNING", 24));
  await executor.restartService({ serviceName });
  assert.deepEqual(await executor.readProcessService({ serviceName }), { serviceName, state: "running", pid: 24 });
  assert.deepEqual(calls, ["queryex", "stop", "queryex", "queryex", "start", "queryex", "queryex", "queryex"]
    .map(verb => [system + "\\sc.exe", verb, serviceName]));
});

test("Windows SCM rejects wrong or ambiguous targets and preserves uncertainty after a stop", async t => {
  const { calls, replies, executor } = fixture(t);
  const running = status("4 RUNNING", 12);
  for (const bad of [
    running.replace(serviceName, "Other"), running + running, running.replace("10  WIN32_OWN_PROCESS", "1  KERNEL_DRIVER"),
    status("4 STOPPED"), status("4 RUNNING", 0), status("4 RUNNING", 0x100000000),
  ]) {
    replies.push(bad);
    await assert.rejects(executor.restartService({ serviceName }), { code: "service_unavailable" });
  }
  replies.push(status("1 STOPPED"));
  await assert.rejects(executor.restartService({ serviceName }), { code: "permission_denied" });
  assert.ok(calls.every(([, verb]) => verb === "queryex"));
  replies.push(running, 5);
  await assert.rejects(executor.restartService({ serviceName }), { code: "permission_denied" });
  replies.push(running, "", status("1 STOPPED"), 5);
  await assert.rejects(executor.restartService({ serviceName }), { code: "service_unavailable" });
  assert.equal(calls.filter(([, verb]) => verb === "start").length, 1);
});

test("Windows file projections reject aliases and a swapped file before reading", async t => {
  const { executor } = fixture(t);
  let canonical = config.logSources.activity.path;
  let inode = 1n;
  let closes = 0;
  let reads = 0;
  const data = Buffer.from('{"event":"ok","token":"secret"}\n');
  t.mock.method(fs, "lstat", async () => ({ isFile: () => true, ino: 1n, dev: 2n }));
  t.mock.method(fs, "realpath", async () => canonical);
  t.mock.method(fs, "open", async () => ({
    stat: async () => ({ isFile: () => true, ino: inode, dev: 2n, size: data.length }),
    read: async (target: Buffer) => { reads++; return { bytesRead: data.copy(target) }; },
    close: async () => { closes++; },
  }));
  syncBuiltinESMExports();
  const read = () => executor.readLogs({ source: "activity" });
  assert.deepEqual(await read(), { source: "activity", entries: [{ event: "ok" }] });
  inode++;
  await assert.rejects(read(), { code: "permission_denied" });
  canonical = "C:\\Private\\other.jsonl";
  await assert.rejects(read(), { code: "permission_denied" });
  assert.equal(reads, 1);
  assert.equal(closes, 2);
});
