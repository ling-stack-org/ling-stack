import assert from "node:assert/strict";
import test from "node:test";

import { DeviceConformanceRunner } from "../dist/device-conformance-runner.js";
import { InMemoryDeviceConformanceStore } from "../dist/device-conformance.js";

const trace = { traceId: "trace-runner-1", runtimeId: "runtime-1", deviceId: "device-1" };

const planned = (caseId: string, kind: "simulation" | "protocol_replay" = "simulation") => ({
  schemaVersion: "1.0" as const,
  caseId,
  kind,
  state: "planned" as const,
  trace,
  targetDeviceId: "device-1",
  ...(kind === "protocol_replay" ? { replayId: "replay-1" } : {}),
  assertions: [],
  evidenceRefs: [],
});

const assertion = (id: string, passed: boolean) => ({
  assertionId: id,
  name: id,
  passed,
  evidenceRefs: [`evidence:${id}`],
});

test("conformance runner persists lifecycle, ordered trace, and a reproducible report", async () => {
  const store = new InMemoryDeviceConformanceStore();
  let tick = 0;
  const runner = new DeviceConformanceRunner({ store, now: () => `2026-11-30T12:00:0${tick++}.000Z` });
  const result = await runner.runAll([
    { case: planned("case-1") },
    { case: planned("case-2") },
  ], {
    async execute({ case: item }) {
      return {
        assertions: [assertion(item.caseId, true)],
        evidenceRefs: [`evidence:${item.caseId}`],
        traceEvents: [{ kind: "target_observation", summary: `observed ${item.caseId}` }],
      };
    },
  }, {
    reportId: "report-1",
    generatedAt: "2026-11-30T12:01:00.000Z",
    trace,
    runtimeId: "runtime-1",
    targetDeviceId: "device-1",
    adapterId: "adapter-1",
    transport: "simulator",
  });

  assert.equal(result.outcome, "passed");
  assert.deepEqual(result.cases.map(item => item.state), ["passed", "passed"]);
  assert.deepEqual(runner.manager.listTraceEvents(trace.traceId).map(item => item.sequence), [0, 1, 2, 3, 4, 5]);
  assert.equal(runner.manager.listTraceEvents(trace.traceId).every(item => item.redacted), true);
});

test("protocol replay requires the matching replay and executor errors remain unknown", async () => {
  const runner = new DeviceConformanceRunner({ now: () => "2026-11-30T12:00:00.000Z" });
  const replay = {
    schemaVersion: "1.0" as const,
    replayId: "replay-1",
    protocol: "modbus-tcp",
    targetDeviceId: "device-1",
    capturedAt: "2026-11-30T11:59:00.000Z",
    trace,
    frames: [{ direction: "request" as const, sequence: 0, payload: "0103", payloadEncoding: "hex" as const, digest: "a".repeat(64) }],
    sourceRef: "capture:1",
    redacted: true as const,
  };
  await assert.rejects(() => runner.runCase({ case: planned("replay-case", "protocol_replay") }, { execute: async () => ({ assertions: [assertion("a", true)], evidenceRefs: [] }) }), /replay record/);
  const terminal = await runner.runCase({ case: planned("replay-case", "protocol_replay"), replay }, {
    async execute() { throw new Error("link interrupted after dispatch"); },
  });
  assert.equal(terminal.state, "unknown");
  assert.equal(runner.manager.store.readReplay("replay-1")?.trace.traceId, trace.traceId);
  assert.match(terminal.failureReason ?? "", /link interrupted/);
  assert.equal(runner.manager.listTraceEvents(trace.traceId).at(-1)?.kind, "reconciliation");
});

test("protocol replay rejects trace, target, and protocol drift before execution", async () => {
  const runner = new DeviceConformanceRunner({ now: () => "2026-11-30T12:00:00.000Z" });
  const replay = {
    schemaVersion: "1.0" as const,
    replayId: "replay-1",
    protocol: "modbus-tcp",
    targetDeviceId: "device-1",
    capturedAt: "2026-11-30T11:59:00.000Z",
    trace,
    frames: [{ direction: "request" as const, sequence: 0, payload: "0103", payloadEncoding: "hex" as const, digest: "a".repeat(64) }],
    sourceRef: "capture:1",
    redacted: true as const,
  };
  const execute = async () => ({ assertions: [assertion("should-not-run", true)], evidenceRefs: [] });
  await assert.rejects(() => runner.runCase({ case: { ...planned("trace-drift", "protocol_replay"), replayId: "replay-1", trace: { ...trace, traceId: "other-trace" } }, replay }, { execute }), /trace, target, or protocol/);
  await assert.rejects(() => runner.runCase({ case: { ...planned("target-drift", "protocol_replay"), replayId: "replay-1", targetDeviceId: "other-device" }, replay }, { execute }), /trace, target, or protocol/);
  await assert.rejects(() => runner.runCase({ case: { ...planned("protocol-drift", "protocol_replay"), replayId: "replay-1", protocol: "bacnet-ip" }, replay }, { execute }), /trace, target, or protocol/);
});

test("failed assertions produce a failed case without claiming verification", async () => {
  const runner = new DeviceConformanceRunner({ now: () => "2026-11-30T12:00:00.000Z" });
  const terminal = await runner.runCase({ case: planned("failed-case") }, {
    async execute() {
      return { assertions: [assertion("state", false)], evidenceRefs: ["capture:failed"], failureReason: "readback mismatch" };
    },
  });
  assert.equal(terminal.state, "failed");
  assert.equal(terminal.failureReason, "readback mismatch");
  assert.equal(runner.manager.listTraceEvents(trace.traceId).at(-1)?.kind, "verification");
});

test("deterministic fault plans inject one interruption and preserve unknown recovery evidence", async () => {
  const runner = new DeviceConformanceRunner({ now: () => "2026-11-30T12:00:00.000Z" });
  const terminal = await runner.runCase({
    case: {
      ...planned("network-case"),
      kind: "network_interruption",
      faultPlan: {
        schemaVersion: "1.0",
        faultId: "fault-network-1",
        phase: "after_dispatch",
        fault: "connection_drop",
        reason: "simulated link loss",
      },
    },
  }, {
    async execute({ faultController }) {
      faultController.checkpoint("before_dispatch");
      faultController.checkpoint("after_dispatch");
      return { assertions: [assertion("should-not-run", true)], evidenceRefs: [] };
    },
  });

  assert.equal(terminal.state, "unknown");
  assert.match(terminal.failureReason ?? "", /simulated link loss/);
  const events = runner.manager.listTraceEvents(trace.traceId);
  assert.equal(events.some(event => event.summary.includes("conformance fault injected")), true);
  assert.deepEqual(events.at(-1)?.kind, "reconciliation");
});
