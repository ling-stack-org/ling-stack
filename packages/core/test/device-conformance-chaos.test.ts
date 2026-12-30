import assert from "node:assert/strict";
import test from "node:test";

import { DeviceConformanceChaosRunner } from "../dist/device-conformance-chaos.js";
import { DeviceConformanceRunner } from "../dist/device-conformance-runner.js";
import { InMemoryDeviceConformanceStore } from "../dist/device-conformance.js";

const trace = { traceId: "chaos-trace-1", runtimeId: "runtime-1", deviceId: "device-1" };

const passingExecutor = {
  async execute({ case: item, faultController }: { case: { caseId: string }; faultController: { checkpoint(phase: "before_dispatch" | "after_dispatch" | "before_verification" | "after_verification"): void } }) {
    faultController.checkpoint("after_dispatch");
    faultController.checkpoint("after_verification");
    return {
      assertions: [{ assertionId: `${item.caseId}:assertion`, name: "executor completed", passed: true, evidenceRefs: [`evidence:${item.caseId}`] }],
      evidenceRefs: [`evidence:${item.caseId}`],
    };
  },
};

test("chaos runner creates a stable interruption matrix and preserves unknown outcomes", async () => {
  const runner = new DeviceConformanceChaosRunner({
    runner: new DeviceConformanceRunner({ store: new InMemoryDeviceConformanceStore(), now: () => "2026-12-27T12:00:00.000Z" }),
  });
  const cases = runner.createCases({ trace, targetDeviceId: "device-1", protocol: "modbus-tcp", dispatchId: "dispatch-1", operationDigest: "sha256:abc", casePrefix: "run-1" });
  assert.deepEqual(cases.map((item) => item.caseId), ["run-1:network-interruption", "run-1:process-restart", "run-1:resource-rollback", "run-1:duplicate-dispatch"]);
  assert.deepEqual(cases.map((item) => item.faultPlan?.fault), ["connection_drop", "process_exit", "activation_failure", undefined]);
  assert.deepEqual(cases.map((item) => item.faultPlan?.phase), ["after_dispatch", "after_dispatch", "after_verification", undefined]);

  const report = await runner.run({
    plan: { trace, targetDeviceId: "device-1", protocol: "modbus-tcp", casePrefix: "run-1" },
    report: { reportId: "chaos-report-1", generatedAt: "2026-12-27T12:01:00.000Z", trace, runtimeId: "runtime-1", targetDeviceId: "device-1", adapterId: "adapter-1", transport: "simulator" },
  }, passingExecutor);

  assert.equal(report.outcome, "unknown");
  assert.deepEqual(report.cases.map((item) => item.state), ["passed", "unknown", "unknown", "unknown"]);
  assert.equal(runner.runner.manager.listTraceEvents(trace.traceId).every((event) => event.redacted), true);
});

test("chaos runner rejects an empty target or oversized prefix before creating cases", () => {
  const runner = new DeviceConformanceChaosRunner();
  assert.throws(() => runner.createCases({ trace, targetDeviceId: "" }), /target/);
  assert.throws(() => runner.createCases({ trace, targetDeviceId: "device-1", casePrefix: "x".repeat(97) }), /prefix/);
});
