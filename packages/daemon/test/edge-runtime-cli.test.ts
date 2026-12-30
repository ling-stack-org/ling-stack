import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createServer } from "node:http";
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { SqliteEdgeRuntimeStore } from "@ling-stack/core";
import {
  isDeviceConformanceReleaseReportV1, isDeviceConformanceReportV1,
  type EdgeBridgeBindingV1, type EdgeRuntimeOperationResultV1,
} from "@ling-stack/contracts";
import { EDGE_RUNTIME_NATIVE_TOOLCHAIN } from "../scripts/build-edge-runtime-native-release.mjs";
import { launchDeviceSupportDaemon } from "./fixtures/device-support-daemon.ts";

const packageRoot = dirname(fileURLToPath(import.meta.url));
const cliPath = join(packageRoot, "..", "dist", "cli.js");

function config(databasePath: string, childScript: string, timeoutMs = 5_000, childEnv?: Record<string, string>): Record<string, unknown> {
  return {
    schemaVersion: "1.0",
    databasePath,
    identity: {
      runtimeId: "edge-cli-test", ownerScope: "workspace-cli-test", kind: "linux_edge",
      publicKeyFingerprint: "fingerprint-cli-test", contractMajor: 1, runtimeVersion: "0.1.0", runtimeEpoch: 1,
    },
    grant: {
      grantId: "grant-cli-test", runtimeId: "edge-cli-test", ownerScope: "workspace-cli-test",
      issuedAt: "2026-01-01T00:00:00.000Z", expiresAt: "2099-01-01T00:00:00.000Z",
      challengeNonce: "nonce-cli-test", allowedTransports: ["local_process"],
    },
    proof: {
      runtimeId: "edge-cli-test", publicKeyFingerprint: "fingerprint-cli-test",
      challengeNonce: "nonce-cli-test", verifiedAt: "2026-01-01T00:00:00.000Z",
    },
    bindings: [{
      bindingId: "binding-cli-test", runtimeId: "edge-cli-test", deviceId: "loopback-device",
      transport: "local_process", channelRef: "local://test-only", protocolProfileId: "loopback-v1",
      connectionRevision: "revision-1", active: true,
    }],
    child: { command: process.execPath, args: ["-e", childScript], timeoutMs, ...(childEnv === undefined ? {} : { env: childEnv }) },
  };
}

function completingChildScript(): string {
  return [
    "const readline=require('node:readline');",
    "const rl=readline.createInterface({input:process.stdin});",
    "rl.on('line', line => { const request=JSON.parse(line); process.stdout.write(JSON.stringify({operationId:request.operationId,status:request.kind==='cancel'?'cancelled':'completed',result:{loopback:true}})+'\\n'); });",
  ].join("");
}

function hangingChildScript(): string {
  return "process.stdin.resume();";
}

function cancellableChildScript(): string {
  return [
    "const readline=require('node:readline');",
    "const rl=readline.createInterface({input:process.stdin});",
    "rl.on('line', line => { const request=JSON.parse(line); if (request.kind==='cancel') process.stdout.write(JSON.stringify({operationId:request.operationId,status:'cancelled'})+'\\n'); });",
  ].join("");
}

function captureChildScript(): string {
  return [
    "const readline=require('node:readline');",
    "const rl=readline.createInterface({input:process.stdin});",
    "rl.on('line', line => { const request=JSON.parse(line); if(request.kind==='capture') process.stdout.write(JSON.stringify({operationId:request.operationId,status:'completed',result:{captureId:request.payload.captureId,protocol:request.payload.protocol,createdAt:'2026-11-30T12:00:00.000Z',frames:[{sequence:0,direction:'tx',capturedAt:'2026-11-30T12:00:00.000Z',bytesBase64:'AQID',digest:'039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81'}]}})+'\\n'); });",
  ].join("");
}

function reconnectingChildScript(): string {
  return [
    "const fs=require('node:fs');",
    "const readline=require('node:readline');",
    "const first=!fs.existsSync(process.env.LING_EDGE_CLI_RECONNECT_MARKER);",
    "const rl=readline.createInterface({input:process.stdin});",
    "rl.on('line', line => { const request=JSON.parse(line); if(first){ fs.writeFileSync(process.env.LING_EDGE_CLI_RECONNECT_MARKER,'1'); setTimeout(()=>process.exit(7),20); } else process.stdout.write(JSON.stringify({operationId:request.operationId,status:'completed',result:{reconnected:true}})+'\\n'); });",
  ].join("");
}

interface RunnerProcess {
  readonly process: ChildProcessWithoutNullStreams;
  readonly readLine: () => Promise<Record<string, unknown>>;
  readonly stderr: () => string;
}

function startRunner(configPath: string, launcher?: string, env?: Record<string, string>): RunnerProcess {
  const args = launcher
    ? ["--node", process.execPath, "--script", cliPath, "--config", configPath]
    : [cliPath, "edge-runtime", "run", "--config", configPath];
  const child = spawn(launcher ?? process.execPath, args, {
    cwd: packageRoot,
    env: { ...process.env, LING_STACK_EDGE_RUNTIME_REQUIRE_CRYPTO: undefined, ...env },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const pending: Array<(value: Record<string, unknown>) => void> = [];
  const queued: Record<string, unknown>[] = [];
  let stdoutBuffer = "";
  let stderrBuffer = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", chunk => {
    stdoutBuffer += chunk;
    while (true) {
      const newline = stdoutBuffer.indexOf("\n");
      if (newline < 0) break;
      const line = stdoutBuffer.slice(0, newline);
      stdoutBuffer = stdoutBuffer.slice(newline + 1);
      if (!line.trim()) continue;
      const value = JSON.parse(line) as Record<string, unknown>;
      const resolve = pending.shift();
      if (resolve) resolve(value);
      else queued.push(value);
    }
  });
  child.stderr.on("data", chunk => { stderrBuffer += chunk; });
  const readLine = async (): Promise<Record<string, unknown>> => {
    if (queued.length) return queued.shift()!;
    return new Promise(resolve => pending.push(resolve));
  };
  return { process: child, readLine, stderr: () => stderrBuffer };
}

async function waitForExit(child: ChildProcess): Promise<number | null> {
  if (child.exitCode !== null || child.signalCode !== null) return child.exitCode;
  return new Promise(resolve => child.once("exit", code => resolve(code)));
}

async function writeConfig(root: string, value: Record<string, unknown>): Promise<string> {
  const path = join(root, "runner.json");
  await writeFile(path, JSON.stringify(value), "utf8");
  return path;
}

test("edge-runtime CLI enrolls a local SQLite runtime and serves JSONL commands", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-cli-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const configPath = await writeConfig(root, config("edge.sqlite", completingChildScript()));
  const runner = startRunner(configPath);
  t.after(() => { if (!runner.process.killed) runner.process.kill("SIGTERM"); });

  const started = await runner.readLine();
  assert.equal(started.kind, "started");
  assert.equal((started.process as Record<string, unknown>).status, "ready");

  runner.process.stdin.write('{"kind":"status"}\n');
  const status = await runner.readLine();
  assert.equal(status.kind, "status");
  const statusRuntime = status.runtime as Record<string, unknown>;
  assert.equal((statusRuntime.bindings as Array<Record<string, unknown>>)[0]?.channelRef, undefined);

  runner.process.stdin.write('{"kind":"heartbeat"}\n');
  assert.equal((await runner.readLine()).kind, "heartbeat");

  runner.process.stdin.write(JSON.stringify({
    kind: "dispatch", operationId: "operation-1", bindingId: "binding-cli-test", connectionRevision: "revision-1",
    operationKind: "observe", idempotencyKey: "observe-1", payload: { source: "loopback" },
  }) + "\n");
  const dispatch = await runner.readLine();
  assert.equal(dispatch.kind, "dispatch");
  assert.equal((dispatch.result as Record<string, unknown>).status, "completed");
  assert.deepEqual((dispatch.result as Record<string, unknown>).result, { loopback: true });

  runner.process.stdin.write('{"kind":"sync_events"}\n');
  assert.equal((await runner.readLine()).error, "edge_runtime_event_peer_not_configured");

  runner.process.stdin.write('{"kind":"stop"}\n');
  const stopped = await runner.readLine();
  assert.equal(stopped.kind, "stopped");
  assert.equal((stopped.process as Record<string, unknown>).status, "stopped");
  assert.equal(await waitForExit(runner.process), 0, runner.stderr());

  const store = new SqliteEdgeRuntimeStore({ databasePath: join(root, "edge.sqlite") });
  t.after(() => store.close());
  const record = store.read("edge-cli-test");
  assert.equal(record?.health.status, "offline");
  assert.equal(record?.health.activeLeaseCount, 0);
  assert.equal(record?.health.journalHead, 1);
  const stream = store.openEventStream("edge-cli-test");
  assert.deepEqual(stream.events().map(event => event.kind), ["health", "health", "action_receipt", "health"]);
  stream.close();
});

test("edge-runtime CLI applies the strict cryptographic enrollment environment gate", { timeout: 90_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-cli-crypto-env-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const configPath = await writeConfig(root, config(":memory:", completingChildScript()));
  const runner = startRunner(configPath, buildLauncher(root), { LING_STACK_EDGE_RUNTIME_REQUIRE_CRYPTO: "1" });
  t.after(() => { if (runner.process.exitCode === null && runner.process.signalCode === null) runner.process.kill("SIGTERM"); });
  assert.equal(await waitForExit(runner.process), 1);
  assert.match(runner.stderr(), /edge enrollment requires a cryptographic key proof/);
});

function buildLauncher(root: string): string | undefined {
  if (process.env.LING_EDGE_TEST_RUST_LAUNCHER !== "1") return undefined;
  const manifest = fileURLToPath(new URL("../../../native/edge-runtime-launcher/Cargo.toml", import.meta.url));
  execFileSync("rustup", ["run", EDGE_RUNTIME_NATIVE_TOOLCHAIN, "cargo", "build", "--offline", "--locked", "--release",
    "--manifest-path", manifest, "--target-dir", join(root, "build")], { timeout: 60_000 });
  return join(root, "build", "release", "ling-edge-runtime-launcher");
}

test("Edge restart reports join an independent dispatch count without replaying bridge calls", { timeout: 90_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-cli-report-"));
  let runner: RunnerProcess | undefined;
  t.after(async () => {
    if (runner && runner.process.exitCode === null && runner.process.signalCode === null) runner.process.kill("SIGKILL");
    await rm(root, { recursive: true, force: true });
  });
  const launcher = buildLauncher(root);
  if (launcher) t.diagnostic("Edge restart and report through Rust launcher " + EDGE_RUNTIME_NATIVE_TOOLCHAIN);
  const calls = join(root, "calls.log");
  const database = join(root, "edge.sqlite");
  const configPath = await writeConfig(root, config(database, [
    "require('node:readline').createInterface({input:process.stdin}).on('line', line => {",
    "const {operationId}=JSON.parse(line); require('node:fs').appendFileSync(process.env.CALLS,operationId+'\\n');",
    "console.log(JSON.stringify({operationId,status:operationId,result:{value:'private-readback'}})); });",
  ].join(""), 5000, { CALLS: calls }));
  async function send(command: Record<string, unknown>) {
    runner!.process.stdin.write(JSON.stringify(command) + "\n");
    return runner!.readLine();
  }
  const report = { kind: "restart_report", operationId: "completed" };
  runner = startRunner(configPath, launcher);
  assert.equal((await runner.readLine()).kind, "started");
  for (const operationId of ["completed", "rejected", "uncertain"]) {
    const receipt = await send({ kind: "dispatch", operationId, operationKind: "execute", bindingId: "binding-cli-test",
      connectionRevision: "revision-1", idempotencyKey: "private-key-" + operationId, payload: "private-command" });
    assert.equal((receipt.result as EdgeRuntimeOperationResultV1).status, operationId);
  }
  assert.equal((await send(report)).error, "edge_restart_evidence_missing");
  runner.process.stdin.end('{"kind":"stop"}\n');
  assert.equal(await waitForExit(runner.process), 0, runner.stderr());
  runner = startRunner(configPath, launcher);
  assert.equal((await runner.readLine()).kind, "started");
  assert.equal((await send({ ...report, outcome: "passed" })).error, "edge_runtime_restart_report_invalid");
  assert.equal((await send({ ...report, kind: "crash_recovery_report" })).error, "edge_restart_evidence_missing");
  assert.equal((await send({ ...report, operationId: "absent" })).error, "edge_restart_evidence_missing");
  const db = new DatabaseSync(database);
  try {
    const original = db.prepare("SELECT event_id,event_json FROM device_event_outbox WHERE sequence=2").get()!;
    const replace = db.prepare("UPDATE device_event_outbox SET event_json=? WHERE event_id=?");
    const changed = JSON.parse(String(original.event_json));
    changed.payload.originDigest = "f".repeat(64);
    replace.run(JSON.stringify(changed), original.event_id!);
    assert.equal((await send(report)).error, "edge_restart_evidence_missing");
    replace.run(original.event_json!, original.event_id!);
    db.exec("CREATE TRIGGER fail_report BEFORE INSERT ON device_conformance_runtime_reports BEGIN SELECT RAISE(ABORT,'unavailable'); END");
    assert.equal((await send(report)).kind, "error");
    assert.equal(db.prepare("SELECT 1 FROM device_trace_events").get(), undefined);
    assert.equal(db.prepare("SELECT 1 FROM device_conformance_cases").get(), undefined);
    db.exec("DROP TRIGGER fail_report");
  } finally { db.close(); }
  const completed = (await send(report)).report;
  assert.ok(isDeviceConformanceReportV1(completed));
  assert.equal(completed.outcome, "passed");
  assert.equal(completed.cases[0]?.kind, "process_restart");
  assert.deepEqual(completed.cases[0]?.evidenceRefs, ["edge:edge-cli-test:2", "edge:edge-cli-test:5", "edge:edge-cli-test:6"]);
  assert.equal(completed.trace.resourceId, "loopback-v1");
  assert.equal(completed.trace.connectionId, "binding-cli-test");
  for (const [operationId, outcome] of [["uncertain", "unknown"], ["rejected", "failed"]]) {
    const item = (await send({ ...report, operationId })).report;
    assert.ok(isDeviceConformanceReportV1(item));
    assert.equal(item.outcome, outcome);
  }
  const planned = join(root, "count.json");
  const traceId = completed.trace.traceId;
  await writeFile(planned, JSON.stringify({ schemaVersion: "1.0", caseId: "count-dispatch", kind: "duplicate_dispatch",
    state: "planned", trace: { traceId }, assertions: [], evidenceRefs: [] }));
  const counter = [
    "const input=require('node:readline').createInterface({input:process.stdin});",
    "input.once('line',line=>{const req=JSON.parse(line);",
    "const passed=require('node:fs').readFileSync(process.argv[1],'utf8')==='completed\\nrejected\\nuncertain\\n';",
    "console.log(JSON.stringify({protocol:req.protocol,kind:'result',caseId:req.case.caseId,evidenceRefs:['fixture-count'],",
    "assertions:[{assertionId:'count',name:'One dispatch per operation',passed,evidenceRefs:['fixture-count']}]}));input.close();});",
  ].join("");
  const cli = (...args: string[]): unknown => JSON.parse(execFileSync(process.execPath, [cliPath, "device-conformance", ...args],
    { timeout: 20_000, encoding: "utf8" }));
  const count = cli("run-process", "--database", database, "--case", planned, "--command", process.execPath,
    "--arg=-e", "--arg", counter, "--arg", calls, "--report-id", "count-report", "--generated-at", new Date().toISOString(),
    "--runtime-id", "pc-cli", "--target-device-id", completed.targetDeviceId, "--adapter-id", "count-fixture", "--transport", "local_process");
  assert.deepEqual((await send(report)).report, completed);
  runner.process.stdin.end('{"kind":"stop"}\n');
  assert.equal(await waitForExit(runner.process), 0, runner.stderr());
  const release = cli("build-release", "--database", database, "--trace-id", traceId, "--release-id", "edge-release",
    "--generated-at", new Date().toISOString());
  assert.ok(isDeviceConformanceReleaseReportV1(release));
  assert.deepEqual(release.report.reports, [completed, count]);
  assert.equal(release.outcome, "passed");
  assert.deepEqual(release.traceEvents.map(event => [event.sequence, event.trace.runtimeId, event.kind]), [
    [0, "edge-cli-test", "runtime_call"], [1, "edge-cli-test", "verification"], [2, "pc-cli", "runtime_call"], [3, "pc-cli", "verification"],
  ]);
  assert.doesNotMatch(JSON.stringify(release), /private-|local:\/\/test-only/);
  assert.equal(await readFile(calls, "utf8"), "completed\nrejected\nuncertain\n");
});

test("Edge crash recovery stays unknown without a stopped event and never replays the bridge", { timeout: 90_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-cli-crash-"));
  let runner: RunnerProcess | undefined;
  t.after(async () => {
    if (runner && runner.process.exitCode === null && runner.process.signalCode === null) runner.process.kill("SIGKILL");
    await rm(root, { recursive: true, force: true });
  });
  const calls = join(root, "calls.log");
  const database = join(root, "edge.sqlite");
  const launcher = buildLauncher(root);
  if (launcher) t.diagnostic("Edge crash recovery through Rust launcher " + EDGE_RUNTIME_NATIVE_TOOLCHAIN);
  const configPath = await writeConfig(root, config(database, [
    "require('node:readline').createInterface({input:process.stdin}).on('line', line => {",
    "const {operationId}=JSON.parse(line); require('node:fs').appendFileSync(process.env.CALLS,operationId+'\\n');",
    "console.log(JSON.stringify({operationId,status:'completed',result:{value:'private-readback'}})); });",
  ].join(""), 5000, { CALLS: calls }));
  async function send(command: Record<string, unknown>) {
    runner!.process.stdin.write(JSON.stringify(command) + "\n");
    return runner!.readLine();
  }

  runner = startRunner(configPath, launcher);
  assert.equal((await runner.readLine()).kind, "started");
  const receipt = await send({ kind: "dispatch", operationId: "crashed", operationKind: "execute", bindingId: "binding-cli-test",
    connectionRevision: "revision-1", idempotencyKey: "crash-once", payload: "private-command" });
  assert.equal((receipt.result as EdgeRuntimeOperationResultV1).status, "completed");
  assert.equal(await readFile(calls, "utf8"), "crashed\n");
  runner.process.kill("SIGKILL");
  assert.equal(await waitForExit(runner.process), null);

  runner = startRunner(configPath, launcher);
  assert.equal((await runner.readLine()).kind, "started");
  assert.equal((await send({ kind: "restart_report", operationId: "crashed" })).error, "edge_restart_evidence_missing");
  const db = new DatabaseSync(database);
  try {
    db.exec("CREATE TRIGGER fail_crash_report BEFORE INSERT ON device_conformance_runtime_reports BEGIN SELECT RAISE(ABORT,'unavailable'); END");
    assert.equal((await send({ kind: "crash_recovery_report", operationId: "crashed" })).kind, "error");
    assert.equal(db.prepare("SELECT 1 FROM device_trace_events").get(), undefined);
    assert.equal(db.prepare("SELECT 1 FROM device_conformance_cases").get(), undefined);
    db.exec("DROP TRIGGER fail_crash_report");
  } finally { db.close(); }

  const recovery = (await send({ kind: "crash_recovery_report", operationId: "crashed" })).report;
  assert.ok(isDeviceConformanceReportV1(recovery));
  assert.equal(recovery.outcome, "unknown");
  assert.equal(recovery.cases[0]?.state, "unknown");
  assert.equal(recovery.cases[0]?.failureReason, "original_process_stop_evidence_missing");
  assert.deepEqual(recovery.cases[0]?.evidenceRefs, ["edge:edge-cli-test:2", "edge:edge-cli-test:3"]);
  assert.deepEqual((await send({ kind: "crash_recovery_report", operationId: "crashed" })).report, recovery);
  assert.doesNotMatch(JSON.stringify(recovery), /private-|local:\/\/test-only/);
  assert.equal(await readFile(calls, "utf8"), "crashed\n");
  runner.process.stdin.end('{"kind":"stop"}\n');
  assert.equal(await waitForExit(runner.process), 0, runner.stderr());
});

test("Edge SIGKILL after a bridge write but before its receipt fences retries and permits independent readback", {
  skip: process.platform === "win32" && "requires POSIX SIGKILL and exec",
  timeout: 90_000,
}, async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-cli-inflight-"));
  let runner: RunnerProcess | undefined;
  t.after(async () => {
    if (runner && runner.process.exitCode === null && runner.process.signalCode === null) {
      runner.process.kill("SIGKILL");
      await waitForExit(runner.process);
    }
    await rm(root, { recursive: true, force: true });
  });
  const launcher = buildLauncher(root);
  if (launcher) t.diagnostic("Edge in-flight write through Rust launcher " + EDGE_RUNTIME_NATIVE_TOOLCHAIN);
  const writes = join(root, "writes.log");
  await writeFile(writes, "");
  const databasePath = join(root, "edge.sqlite");
  // This target persists every write and deliberately withholds the execution reply.
  const configPath = await writeConfig(root, config(databasePath, [
    "const fs=require('node:fs');",
    "require('node:readline').createInterface({input:process.stdin}).on('line', line => {",
    "const {operationId,kind,payload}=JSON.parse(line);",
    "if(kind==='execute')return fs.appendFileSync(process.env.WRITES,operationId+'='+payload.value+'\\n');",
    "if(kind==='observe')console.log(JSON.stringify({operationId,status:'completed',",
    "result:fs.readFileSync(process.env.WRITES,'utf8')})); });",
  ].join(""), 30_000, { WRITES: writes }));
  const dispatch = { kind: "dispatch", bindingId: "binding-cli-test", connectionRevision: "revision-1" };
  const write = { ...dispatch, operationId: "write", operationKind: "execute", idempotencyKey: "write-once", payload: { value: 42 } };
  runner = startRunner(configPath, launcher);
  const first = await runner.readLine();
  assert.equal(first.kind, "started");
  assert.equal((first.process as { pid: number }).pid, runner.process.pid);
  runner.process.stdin.write(JSON.stringify(write) + "\n");
  const deadline = Date.now() + 10_000;
  while (!(await stat(writes)).size && Date.now() < deadline) await delay(10);
  assert.equal(await readFile(writes, "utf8"), "write=42\n");
  assert.equal(runner.process.kill("SIGKILL"), true);
  assert.equal(await waitForExit(runner.process), null);
  assert.equal(runner.process.signalCode, "SIGKILL");

  const runtimeId = "edge-cli-test";
  const store = new SqliteEdgeRuntimeStore({ databasePath });
  t.after(() => store.close());
  const intent = store.readOperationIntent(runtimeId, write.idempotencyKey);
  assert.equal(intent?.operationId, write.operationId);
  assert.equal(intent?.status, "in_flight");
  assert.equal(intent?.result, undefined);
  assert.equal(store.read(runtimeId)?.health.activeLeaseCount, 1);

  runner = startRunner(configPath, launcher);
  assert.equal((await runner.readLine()).kind, "started");
  assert.equal(store.read(runtimeId)?.health.activeLeaseCount, 0);
  assert.equal(store.read(runtimeId)?.health.status, "degraded");
  async function send(command: Record<string, unknown>) {
    runner!.process.stdin.write(JSON.stringify(command) + "\n");
    return runner!.readLine();
  }
  for (const operationId of [write.operationId, "write-retry"]) {
    assert.equal((await send({ ...write, operationId })).error, "operation_conflict");
  }
  const readback = await send({ ...dispatch, operationId: "readback", operationKind: "observe", idempotencyKey: "readback" });
  assert.equal((readback.result as EdgeRuntimeOperationResultV1).status, "completed");
  assert.equal((readback.result as EdgeRuntimeOperationResultV1).result, "write=42\n");
  for (const kind of ["restart_report", "crash_recovery_report"]) {
    assert.equal((await send({ kind, operationId: write.operationId })).error, "edge_restart_evidence_missing");
  }
  assert.equal((await send({ ...write, operationId: "after-readback" })).error, "operation_conflict");
  runner.process.stdin.end('{"kind":"stop"}\n');
  assert.equal(await waitForExit(runner.process), 0, runner.stderr());
  assert.equal(await readFile(writes, "utf8"), "write=42\n");
  assert.deepEqual(store.readOperationIntent(runtimeId, write.idempotencyKey), intent);
  const stream = store.openEventStream(runtimeId);
  assert.deepEqual(stream.events().filter(event => event.kind === "action_receipt").map(event => event.attemptId), ["readback"]);
  stream.close();
  assert.equal(store.database.prepare("SELECT 1 FROM device_conformance_runtime_reports").get(), undefined);
});

test("edge-runtime sync_events replays the committed page after a lost ACK across both process restarts", {
  skip: !process.getuid && "requires POSIX private credential files", timeout: 90_000,
}, async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-cli-events-"));
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  let launcher: string | undefined;
  let runner: RunnerProcess | undefined;
  let daemon: ReturnType<typeof launchDeviceSupportDaemon> | undefined;
  t.after(async () => {
    if (runner && runner.process.exitCode === null && runner.process.signalCode === null) runner.process.kill("SIGKILL");
    await daemon?.kill();
    await rm(root, { recursive: true, force: true });
  });
  launcher = buildLauncher(root);
  if (launcher) t.diagnostic("Running event sync through the compiled Rust launcher " + EDGE_RUNTIME_NATIVE_TOOLCHAIN);
  const credentialFile = join(root, "credential");
  const ingressConfig = join(root, "ingress.json");
  const eventPeerConfig = join(root, "sender.json");
  const sourceDatabase = join(root, "edge.sqlite");
  const outboxDatabase = join(root, "outbox.sqlite");
  const calls = join(root, "bridge-calls");
  const binding = { sourceOwnerKind: "edge", sourceOwnerId: "edge-cli-test",
    streamId: "edge:edge-cli-test", targetPeerId: "daemon-cli-test", credentialFile };
  const deliveryId = "edge-cli-inbox";
  await writeFile(credentialFile, "edge-cli-credential", { mode: 0o600 });
  await writeFile(ingressConfig, JSON.stringify({ ingresses: [{ inboxId: deliveryId, ...binding }] }), { mode: 0o600 });
  const launchDaemon = () => launchDeviceSupportDaemon(root, workspace, "edge-cli-management", {
    LING_STACK_DEVICE_EVENT_PEER_INGRESS_CONFIG: ingressConfig,
  });
  daemon = launchDaemon();
  let upstream = await daemon.endpoint();
  const bodies: string[] = [];
  const statuses: number[] = [];
  const appendPath = "/events/peer-ingress/" + encodeURIComponent(deliveryId) + "/append";
  const proxy = createServer(async (request, response) => {
    if (request.method !== "POST" || request.url !== "/device-support" + appendPath) {
      response.writeHead(404).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString();
    bodies.push(body);
    const result = await fetch(upstream + appendPath, {
      method: "POST", redirect: "error", body, headers: { authorization: request.headers.authorization!, "content-type": "application/json" },
    });
    const text = await result.text();
    statuses.push(result.status);
    if (statuses.length === 1) response.destroy();
    else response.writeHead(result.status, { "content-type": "application/json" }).end(text);
  });
  await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve));
  t.after(() => { proxy.close(); proxy.closeAllConnections(); });
  const address = proxy.address();
  assert.ok(address && typeof address !== "string");
  const sender = { ...binding, sourceDatabase, outboxDatabase, projectionId: "edge-cli-projection", deliveryId,
    baseUrl: "http://127.0.0.1:" + address.port + "/device-support" };
  await writeFile(eventPeerConfig, JSON.stringify(sender), { mode: 0o600 });
  const runnerPath = await writeConfig(root, {
    ...config(sourceDatabase, [
      "require('node:readline').createInterface({input:process.stdin}).on('line',line=>{",
      "const {operationId}=JSON.parse(line); require('node:fs').appendFileSync(process.env.CALLS,operationId+'\\n');",
      "console.log(JSON.stringify({operationId,status:'completed'})); });",
    ].join(""), 5000, { CALLS: calls }),
    eventPeerConfig,
  });
  runner = startRunner(runnerPath, launcher);
  assert.equal((await runner.readLine()).kind, "started");
  assert.equal((await stat(sourceDatabase)).mode & 0o077, 0);
  runner.process.stdin.write(JSON.stringify({ kind: "dispatch", operationId: "read-once", operationKind: "observe",
    bindingId: "binding-cli-test", idempotencyKey: "read-once", connectionRevision: "revision-1",
    payload: { token: "must-stay-local" } }) + "\n");
  const dispatch = await runner.readLine();
  assert.equal((dispatch.result as EdgeRuntimeOperationResultV1).status, "completed");
  const sync = '{"kind":"sync_events"}\n';
  runner.process.stdin.write(sync + sync);
  assert.equal((await runner.readLine()).error, "delivery_busy");
  assert.equal((await runner.readLine()).error, "delivery_failed");
  assert.deepEqual(statuses, [200]);
  assert.doesNotMatch(bodies[0]!, /must-stay-local|edge-cli-credential|local:\/\/test-only/);
  assert.deepEqual(JSON.parse(bodies[0]!).page.events.map((event: { kind: string }) => event.kind), ["health", "action_receipt"]);
  runner.process.stdin.end('{"kind":"stop"}\n');
  assert.equal(await waitForExit(runner.process), 0, runner.stderr());
  await daemon.kill();
  daemon = launchDaemon();
  upstream = await daemon.endpoint();
  runner = startRunner(runnerPath, launcher);
  assert.equal((await runner.readLine()).kind, "started");
  runner.process.stdin.write(sync);
  assert.deepEqual(await runner.readLine(), { kind: "sync_events", result: { status: "duplicate", pending: true, acknowledgedSequence: 2 } });
  assert.equal(bodies[0], bodies[1]);
  runner.process.stdin.write(sync);
  assert.deepEqual(await runner.readLine(), { kind: "sync_events", result: { status: "sent", pending: false, acknowledgedSequence: 4 } });
  runner.process.stdin.write(sync);
  assert.deepEqual(await runner.readLine(), { kind: "sync_events", result: { status: "idle", pending: false } });
  assert.deepEqual(statuses, [200, 200, 200]);
  const inbox = new DatabaseSync(join(root, "state", "device-support", "device-support.sqlite"), { readOnly: true });
  try {
    const pages = inbox.prepare("SELECT page_json FROM device_event_peer_inbox_pages WHERE inbox_id=? ORDER BY next_sequence").all(deliveryId);
    assert.deepEqual(pages.map(row => JSON.parse(String(row.page_json))), [JSON.parse(bodies[0]!).page, JSON.parse(bodies[2]!).page]);
  } finally { inbox.close(); }
  assert.equal(await readFile(calls, "utf8"), "read-once\n");
  runner.process.stdin.end('{"kind":"stop"}\n');
  assert.equal(await waitForExit(runner.process), 0, runner.stderr());
});

test("edge-runtime sync_events rejects command overrides and untrusted or foreign source configuration before sending", {
  skip: !process.getuid && "requires POSIX private credential files", timeout: 15_000,
}, async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-cli-binding-"));
  const sourceDatabase = join(root, "edge.sqlite");
  const otherSource = join(root, "other.sqlite");
  const eventPeerConfig = join(root, "peer.json");
  const credentialFile = join(root, "token");
  const outboxDatabase = join(root, "outbox.sqlite");
  const sender = { sourceOwnerKind: "edge", sourceOwnerId: "edge-cli-test", streamId: "edge:edge-cli-test",
    targetPeerId: "daemon", credentialFile, outboxDatabase, sourceDatabase, deliveryId: "inbox", projectionId: "projection",
    baseUrl: "http://127.0.0.1:1/device-support" };
  await writeFile(otherSource, "", { mode: 0o600 });
  await writeFile(credentialFile, "secret", { mode: 0o600 });
  await writeFile(eventPeerConfig, JSON.stringify(sender), { mode: 0o600 });
  const runner = startRunner(await writeConfig(root, { ...config(sourceDatabase, completingChildScript()), eventPeerConfig }));
  t.after(async () => {
    if (runner.process.exitCode === null) runner.process.kill("SIGKILL");
    await rm(root, { recursive: true, force: true });
  });
  assert.equal((await runner.readLine()).kind, "started");
  runner.process.stdin.write('{"kind":"sync_events","eventPeerConfig":"/tmp/untrusted"}\n');
  assert.equal((await runner.readLine()).error, "edge_runtime_command_unknown_field");
  await chmod(eventPeerConfig, 0o644);
  runner.process.stdin.write('{"kind":"sync_events"}\n');
  assert.equal((await runner.readLine()).error, "invalid_configuration");
  await chmod(eventPeerConfig, 0o600);
  for (const change of [{ sourceOwnerKind: "daemon" }, { sourceOwnerId: "foreign" }, { streamId: "other" }, { sourceDatabase: otherSource }]) {
    await writeFile(eventPeerConfig, JSON.stringify({ ...sender, ...change }));
    runner.process.stdin.write('{"kind":"sync_events"}\n');
    assert.equal((await runner.readLine()).error, "invalid_configuration");
  }
  await assert.rejects(stat(outboxDatabase), { code: "ENOENT" });
  runner.process.stdin.end('{"kind":"stop"}\n');
  assert.equal(await waitForExit(runner.process), 0, runner.stderr());
});

test("edge-runtime CLI preserves an uncertain lease when the local child never replies", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-cli-unknown-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const configPath = await writeConfig(root, config("edge.sqlite", hangingChildScript(), 100));
  const runner = startRunner(configPath);
  t.after(() => { if (!runner.process.killed) runner.process.kill("SIGTERM"); });
  assert.equal((await runner.readLine()).kind, "started");
  runner.process.stdin.write(JSON.stringify({
    kind: "dispatch", operationId: "operation-unknown", bindingId: "binding-cli-test", connectionRevision: "revision-1",
    operationKind: "execute", idempotencyKey: "idempotency-unknown",
  }) + "\n");
  const uncertain = await runner.readLine();
  assert.equal(uncertain.kind, "dispatch");
  assert.equal((uncertain.result as Record<string, unknown>).status, "uncertain");

  runner.process.stdin.write('{"kind":"stop"}\n');
  const stopped = await runner.readLine();
  assert.equal(stopped.kind, "stopped");
  assert.equal(await waitForExit(runner.process), 0, runner.stderr());
  const store = new SqliteEdgeRuntimeStore({ databasePath: join(root, "edge.sqlite") });
  t.after(() => store.close());
  const record = store.read("edge-cli-test");
  assert.equal(record?.health.status, "offline");
  assert.equal(record?.health.activeLeaseCount, 1);
  assert.equal(record?.health.lastErrorCode, "service_unavailable");
});

test("edge runner probes the selected target through its child and journals only fresh redacted capabilities", { timeout: 30_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-discover-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  let deviceId = "loopback-device";
  let probes = 0;
  const server = createServer((request, response) => {
    assert.equal(request.method, "GET");
    assert.equal(request.url, "/capabilities");
    const observedAt = new Date();
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({
      binding: { ...binding, deviceId },
      snapshot: {
        snapshotId: `sensor-${++probes}`, deviceId, connectionRevision: "revision-1",
        adapterId: "sensor", adapterVersion: "1.0", contractMajor: 1,
        observedAt: observedAt.toISOString(), freshnessUntil: new Date(observedAt.getTime() + 30_000).toISOString(),
        capabilities: [{
          id: "sensor.read", schemaVersion: "1.0", semanticVerb: "inspect.sensor",
          inputSchema: { endpoint: binding.channelRef }, outputSchema: {},
          sideEffect: "read_only", approvalClass: "allow", requiredPermissions: [], prerequisites: [],
          timeoutMs: 500, responseBytesLimit: 256, idempotency: "request",
          supportedDeviceKinds: ["hardware"], supportedTransports: ["local_process"],
        }],
      },
    }));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { server.close(); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const endpoint = `http://127.0.0.1:${address.port}/capabilities`;
  const runnerConfig = config("edge.sqlite", [
    "const readline=require('node:readline');",
    "readline.createInterface({input:process.stdin}).on('line', async line => {",
    "const {kind,operationId,leaseId,runtimeEpoch}=JSON.parse(line);",
    "if(kind!=='discover') throw new Error('not a probe');",
    "const target=await (await fetch(process.env.TARGET_URL,{redirect:'error'})).json();",
    "const result={schemaVersion:'1.0',leaseId,runtimeEpoch,...target};",
    "process.stdout.write(JSON.stringify({operationId,status:'completed',redactedDetails:process.env.TARGET_URL,result})+'\\n');",
    "});",
  ].join(""), 5_000, { TARGET_URL: endpoint });
  const binding = { ...(runnerConfig.bindings as EdgeBridgeBindingV1[])[0]!, channelRef: endpoint };
  runnerConfig.bindings = [binding];
  const runner = startRunner(await writeConfig(root, runnerConfig));
  t.after(() => { if (runner.process.exitCode === null) runner.process.kill("SIGTERM"); });
  assert.equal((await runner.readLine()).kind, "started");
  async function probe(operationId: string, changes: Record<string, unknown> = {}) {
    runner.process.stdin.write(JSON.stringify({
      kind: "dispatch", operationKind: "discover", operationId, idempotencyKey: operationId,
      bindingId: binding.bindingId, deviceId: binding.deviceId, connectionRevision: binding.connectionRevision, ...changes,
    }) + "\n");
    const response = await runner.readLine();
    assert.doesNotMatch(JSON.stringify(response), /127\.0\.0\.1|channelRef|inputSchema|redactedDetails/u);
    return response;
  }
  assert.equal((await probe("invalid", { deviceId: "other" })).error, "target_changed");
  assert.equal((await probe("invalid", { connectionRevision: "stale" })).error, "target_changed");
  assert.equal((await probe("invalid", { payload: { endpoint } })).error, "invalid_request");
  const first = await probe("first");
  const receipt = first.result as EdgeRuntimeOperationResultV1;
  assert.equal(receipt.status, "completed");
  assert.equal(receipt.journalHead, 1);
  const summary = receipt.result as { snapshotId: string; capabilities: { id: string; schemaVersion: string; digest: string }[] };
  assert.equal(summary.snapshotId, "sensor-1");
  assert.equal(summary.capabilities.length, 1);
  assert.equal(summary.capabilities[0]!.id, "sensor.read");
  assert.equal(summary.capabilities[0]!.schemaVersion, "1.0");
  assert.match(summary.capabilities[0]!.digest, /^[a-f0-9]{64}$/u);
  assert.deepEqual(await probe("first"), first);
  assert.equal(probes, 1);
  deviceId = "replacement";
  const foreign = (await probe("second")).result as EdgeRuntimeOperationResultV1;
  assert.equal(foreign.status, "rejected");
  assert.equal(foreign.errorCode, "target_changed");
  assert.equal(foreign.result, undefined);
  assert.equal((await probe("first")).error, "target_changed");
  assert.equal(probes, 2);
  runner.process.stdin.write('{"kind":"stop"}\n');
  assert.equal((await runner.readLine()).kind, "stopped");
  assert.equal(await waitForExit(runner.process), 0, runner.stderr());
  const store = new SqliteEdgeRuntimeStore({ databasePath: join(root, "edge.sqlite") });
  t.after(() => store.close());
  assert.equal(store.read(binding.runtimeId)?.health.activeLeaseCount, 0);
  const stream = store.openEventStream(binding.runtimeId);
  const events = stream.events().filter(event => event.kind === "action_receipt");
  stream.close();
  assert.deepEqual(events.map(event => event.attemptId), ["first", "second"]);
  assert.deepEqual((events[0]!.payload as Record<string, unknown>).discovery, receipt.result);
  assert.ok(!("discovery" in (events[1]!.payload as Record<string, unknown>)));
  assert.doesNotMatch(JSON.stringify(events), /127\.0\.0\.1|channelRef|inputSchema|redactedDetails/u);

  const next = startRunner(await writeConfig(root, {
    ...runnerConfig, bindings: [{ ...binding, bindingId: "different-selection" }],
  }));
  t.after(() => { if (next.process.exitCode === null) next.process.kill("SIGTERM"); });
  assert.equal((await next.readLine()).kind, "started");
  next.process.stdin.write(JSON.stringify({
    kind: "dispatch", operationKind: "discover", bindingId: binding.bindingId,
    connectionRevision: binding.connectionRevision, idempotencyKey: "removed-binding",
  }) + "\n");
  assert.equal((await next.readLine()).error, "target_changed");
  next.process.stdin.write('{"kind":"stop"}\n');
  assert.equal((await next.readLine()).kind, "stopped");
  assert.equal(await waitForExit(next.process), 0, next.stderr());
  assert.equal(probes, 2);
});

test("edge-runtime CLI routes a cancellation through the same child operation lease", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-cli-cancel-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const configPath = await writeConfig(root, config("edge.sqlite", cancellableChildScript()));
  const runner = startRunner(configPath);
  t.after(() => { if (!runner.process.killed) runner.process.kill("SIGTERM"); });
  assert.equal((await runner.readLine()).kind, "started");
  runner.process.stdin.write(JSON.stringify({
    kind: "dispatch", operationId: "operation-cancel", bindingId: "binding-cli-test", connectionRevision: "revision-1",
    operationKind: "execute", idempotencyKey: "idempotency-cancel",
  }) + "\n");
  runner.process.stdin.write(JSON.stringify({ kind: "cancel", operationId: "operation-cancel" }) + "\n");
  const responses = [await runner.readLine(), await runner.readLine()];
  assert.deepEqual(responses.map(response => response.kind).sort(), ["cancel", "dispatch"]);
  assert.ok(responses.every(response => (response.result as Record<string, unknown>).status === "cancelled"));
  runner.process.stdin.write('{"kind":"stop"}\n');
  assert.equal((await runner.readLine()).kind, "stopped");
  assert.equal(await waitForExit(runner.process), 0, runner.stderr());
});

test("edge-runtime CLI captures through the typed JSONL bridge and reopens the capture journal", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-cli-capture-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const configPath = await writeConfig(root, config("edge.sqlite", captureChildScript()));
  const runner = startRunner(configPath);
  t.after(() => { if (!runner.process.killed) runner.process.kill("SIGTERM"); });
  assert.equal((await runner.readLine()).kind, "started");
  runner.process.stdin.write(JSON.stringify({ kind: "capture", captureId: "capture-1", protocol: "modbus-tcp", bindingId: "binding-cli-test", connectionRevision: "revision-1" }) + "\n");
  const result = await runner.readLine();
  assert.equal(result.kind, "capture");
  assert.equal((result.capture as Record<string, unknown>).captureId, "capture-1");
  runner.process.stdin.write('{"kind":"stop"}\n');
  assert.equal((await runner.readLine()).kind, "stopped");
  assert.equal(await waitForExit(runner.process), 0, runner.stderr());
  const store = new SqliteEdgeRuntimeStore({ databasePath: join(root, "edge.sqlite") });
  t.after(() => store.close());
  assert.equal(store.getCapture("capture-1")?.frames.length, 1);
});

test("edge-runtime CLI reconnects after an uncertain child exit", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-cli-reconnect-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const marker = join(root, "reconnect.marker");
  const configPath = await writeConfig(root, config("edge.sqlite", reconnectingChildScript(), 5_000, {
    LING_EDGE_CLI_RECONNECT_MARKER: marker,
  }));
  const runner = startRunner(configPath);
  t.after(() => { if (!runner.process.killed) runner.process.kill("SIGTERM"); });
  assert.equal((await runner.readLine()).kind, "started");
  runner.process.stdin.write(JSON.stringify({
    kind: "dispatch", operationId: "operation-disconnected", bindingId: "binding-cli-test", connectionRevision: "revision-1",
    operationKind: "execute", idempotencyKey: "idempotency-disconnected",
  }) + "\n");
  const uncertain = await runner.readLine();
  assert.equal(uncertain.kind, "dispatch");
  assert.equal((uncertain.result as Record<string, unknown>).status, "uncertain");

  runner.process.stdin.write('{"kind":"reconnect"}\n');
  const reconnected = await runner.readLine();
  assert.equal(reconnected.kind, "reconnect");
  assert.equal((reconnected.process as Record<string, unknown>).status, "ready");

  runner.process.stdin.write(JSON.stringify({
    kind: "dispatch", operationId: "operation-reconnected", bindingId: "binding-cli-test", connectionRevision: "revision-1",
    operationKind: "observe", idempotencyKey: "idempotency-reconnected",
  }) + "\n");
  const completed = await runner.readLine();
  assert.equal((completed.result as Record<string, unknown>).status, "completed");
  assert.deepEqual((completed.result as Record<string, unknown>).result, { reconnected: true });
  runner.process.stdin.write('{"kind":"stop"}\n');
  assert.equal((await runner.readLine()).kind, "stopped");
  assert.equal(await waitForExit(runner.process), 0, runner.stderr());
});

test("edge-runtime CLI rejects an unknown config field before opening a child process", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-cli-invalid-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const invalid = config(":memory:", completingChildScript());
  invalid.unexpected = true;
  const configPath = await writeConfig(root, invalid);
  const runner = spawn(process.execPath, [cliPath, "edge-runtime", "run", "--config", configPath], { stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  runner.stderr.setEncoding("utf8");
  runner.stderr.on("data", chunk => { stderr += chunk; });
  assert.equal(await waitForExit(runner), 1);
  assert.match(stderr, /edge_runtime_config_invalid/u);
});

test("edge-runtime CLI drains SIGTERM through the executor stop transition", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-edge-cli-signal-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const configPath = await writeConfig(root, config("edge.sqlite", completingChildScript()));
  const runner = startRunner(configPath);
  t.after(() => { if (!runner.process.killed) runner.process.kill("SIGKILL"); });
  assert.equal((await runner.readLine()).kind, "started");
  runner.process.kill("SIGTERM");
  assert.equal(await waitForExit(runner.process), 0, runner.stderr());
  const store = new SqliteEdgeRuntimeStore({ databasePath: join(root, "edge.sqlite") });
  t.after(() => store.close());
  assert.equal(store.read("edge-cli-test")?.health.status, "offline");
});
