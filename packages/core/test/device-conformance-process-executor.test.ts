import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";

import {
  DeviceConformanceFaultController,
  DeviceConformanceProcessExecutorV1,
  DeviceConformanceRunner,
  InMemoryDeviceConformanceStore,
} from "../dist/index.js";

const trace = { traceId: "trace-process-1", runtimeId: "runtime-process-1", deviceId: "device-process-1" } as const;

function planned(caseId: string, overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: "1.0" as const,
    caseId,
    kind: "simulation" as const,
    state: "planned" as const,
    trace,
    targetDeviceId: trace.deviceId,
    assertions: [],
    evidenceRefs: [],
    ...overrides,
  };
}

function childProgram(result: string): string {
  return `import { createInterface } from "node:readline";
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
input.once("line", line => {
  const request = JSON.parse(line);
  process.stdout.write(JSON.stringify(${result}) + "\\n");
  input.close();
});`;
}

test("process executor runs a redacted JSONL child and returns trace projections", async () => {
  const runner = new DeviceConformanceRunner({ store: new InMemoryDeviceConformanceStore(), now: () => "2026-12-27T12:00:00.000Z" });
  const executor = new DeviceConformanceProcessExecutorV1({
    command: process.execPath,
    args: ["--input-type=module", "-e", childProgram(`({
      protocol: "ling.device.conformance.process.v1",
      kind: "result",
      caseId: request.case.caseId,
      assertions: [{ assertionId: "child-verified", name: "child verified", passed: true, evidenceRefs: ["child:evidence"] }],
      evidenceRefs: ["child:evidence"],
      traceEvents: [{ kind: "target_observation", summary: "child observed target", attributes: { source: "child" } }]
    })`)],
  });
  const terminal = await runner.runCase({ case: planned("process-case") }, executor);
  assert.equal(terminal.state, "passed");
  assert.equal(runner.manager.listTraceEvents(trace.traceId).some(event => event.summary === "child observed target"), true);
});

test("process executor turns a deterministic process-exit checkpoint into unknown recovery", async () => {
  const runner = new DeviceConformanceRunner({ store: new InMemoryDeviceConformanceStore(), now: () => "2026-12-27T12:00:00.000Z" });
  const executor = new DeviceConformanceProcessExecutorV1({
    command: process.execPath,
    args: ["--input-type=module", "-e", "setInterval(() => {}, 1000)"],
    timeoutMs: 1000,
  });
  const terminal = await runner.runCase({
    case: planned("process-exit-case", {
      kind: "process_restart",
      faultPlan: { schemaVersion: "1.0", faultId: "fault-process-1", phase: "after_dispatch", fault: "process_exit" },
    }),
  }, executor);
  assert.equal(terminal.state, "unknown");
  assert.match(terminal.failureReason ?? "", /fault-process-1|process_exit/);
  assert.equal(runner.manager.listTraceEvents(trace.traceId).at(-1)?.kind, "reconciliation");
});

test("process executor rejects an unbound child result", async () => {
  const executor = new DeviceConformanceProcessExecutorV1({
    command: process.execPath,
    args: ["--input-type=module", "-e", childProgram(`({ protocol: "ling.device.conformance.process.v1", kind: "result", caseId: "other", assertions: [{ assertionId: "other", name: "other", passed: true, evidenceRefs: [] }], evidenceRefs: [] })`)],
  });
  await assert.rejects(() => executor.execute({
    case: planned("bound-case"),
    faultController: new DeviceConformanceFaultController(),
  }), /result is invalid/);
});

const readToEof = `
  let raw = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) raw += chunk;
  if (!raw.endsWith("\\n")) process.exit(2);
  const request = JSON.parse(raw);
  const result = {
    protocol: request.protocol, kind: "result", caseId: request.case.caseId,
    assertions: [{ assertionId: "ok", name: "observed", passed: true, evidenceRefs: ["child:evidence"] }],
    evidenceRefs: ["child:evidence"]
  };
  const line = JSON.stringify(result);
`;

function executeChild(program: string) {
  const executor = new DeviceConformanceProcessExecutorV1({
    command: process.execPath,
    args: ["--input-type=module", "-e", readToEof + program],
    timeoutMs: 2_000,
  });
  return executor.execute({ case: planned("child-boundary"), faultController: new DeviceConformanceFaultController() });
}

test("process executor closes stdin and accepts a split CRLF response at the byte limit", async () => {
  const result = await executeChild(`
    process.stdout.write(line.padEnd(256 * 1024) + "\\r");
    setImmediate(() => process.stdout.write("\\n"));
  `);
  assert.equal(result.assertions[0]?.passed, true);
});

for (const [name, program, code] of [
  ["nonzero exit after result", "console.log(line); process.exitCode = 42;", "process_failed"],
  ["exit without a result", "process.exitCode = 0;", "process_failed"],
  ["multiple JSONL results", "console.log(line); console.log(line);", "invalid_result"],
  ["a failed observation claiming success", 'console.log(JSON.stringify({ ...result, failureReason: "failed" }));', "invalid_result"],
  ["non-object trace attributes", 'console.log(JSON.stringify({ ...result, traceEvents: [{ kind: "target_observation", summary: "test", attributes: [] }] }));', "invalid_result"],
  ["an oversized response before newline or EOF", 'process.stdout.write("x".repeat(256 * 1024 + 1)); setTimeout(() => {}, 3000);', "invalid_result"],
] as const) {
  test(`process executor rejects ${name}`, async () => {
    await assert.rejects(executeChild(program), { code });
  });
}

test("process executor reaps a child that ignores SIGTERM even after emitting a result", async t => {
  const spawnProcess = t.mock.fn(spawn);
  const executor = new DeviceConformanceProcessExecutorV1({
    command: process.execPath,
    args: ["--input-type=module", "-e", readToEof + 'process.on("SIGTERM", () => {}); console.log(line); setTimeout(() => {}, 5000);'],
    timeoutMs: 500,
    spawnProcess,
  });
  await assert.rejects(executor.execute({
    case: planned("timeout"),
    faultController: new DeviceConformanceFaultController(),
  }), { code: "timeout" });
  const child = spawnProcess.mock.calls[0]?.result;
  assert.ok(child && (child.signalCode !== null || child.exitCode !== null));
});

function replayInput(frameCount: number) {
  const payload = "a".repeat(1024 * 1024);
  return {
    case: planned("replay", { kind: "protocol_replay", replayId: "replay" }),
    replay: {
      schemaVersion: "1.0" as const,
      trace,
      replayId: "replay",
      protocol: "test",
      targetDeviceId: trace.deviceId,
      capturedAt: "2026-12-27T12:00:00.000Z",
      sourceRef: "source",
      redacted: true as const,
      frames: Array.from({ length: frameCount }, (_, sequence) => ({
        sequence, direction: "request" as const, payloadEncoding: "utf8" as const, payload, digest: "a".repeat(64),
      })),
    },
    faultController: new DeviceConformanceFaultController(),
  };
}

test("process executor handles a broken pipe when a child exits during replay delivery", async () => {
  const executor = new DeviceConformanceProcessExecutorV1({ command: process.execPath, args: ["-e", "process.exit(0)"] });
  await assert.rejects(executor.execute(replayInput(1)), { code: "process_failed" });
});

test("process executor rejects an oversized replay request before spawning", async t => {
  const spawnProcess = t.mock.fn(spawn);
  const executor = new DeviceConformanceProcessExecutorV1({ command: process.execPath, args: ["-e", "process.exit(0)"], spawnProcess });
  await assert.rejects(executor.execute(replayInput(33)), { code: "invalid_config" });
  assert.equal(spawnProcess.mock.callCount(), 0);
});
