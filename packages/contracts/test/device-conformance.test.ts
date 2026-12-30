import assert from "node:assert/strict";
import test from "node:test";
import { isDeviceConformanceCaseV1, isDeviceConformanceCrossRuntimeReportV1, isDeviceConformanceFaultPlanV1, isDeviceConformanceReleaseReportV1, isDeviceConformanceReportV1, isDeviceConformanceSignedReleaseArtifactV1, isDeviceProtocolReplayRecordV1 } from "../dist/index.js";

const trace = { traceId: "trace-1", deviceId: "device-1", runtimeId: "runtime-1", nodeId: "node-1" } as const;
const assertion = { assertionId: "assert-1", name: "verified", passed: true, evidenceRefs: ["evidence-1"] } as const;
const conformanceCase = { schemaVersion: "1.0", caseId: "case-1", kind: "protocol_replay", state: "passed", trace, targetDeviceId: "device-1", protocol: "modbus-tcp", replayId: "replay-1", assertions: [assertion], evidenceRefs: ["evidence-1"] } as const;

test("conformance contracts validate trace, replay and report metadata", () => {
  assert.equal(isDeviceConformanceCaseV1(conformanceCase), true);
  assert.equal(isDeviceProtocolReplayRecordV1({ schemaVersion: "1.0", replayId: "replay-1", protocol: "modbus-tcp", targetDeviceId: "device-1", capturedAt: "2026-11-29T12:00:00.000Z", trace, frames: [{ direction: "request", sequence: 0, payload: "01", payloadEncoding: "hex", digest: `sha256:${"a".repeat(64)}` }], sourceRef: "capture-1", redacted: true }), true);
  assert.equal(isDeviceProtocolReplayRecordV1({ schemaVersion: "1.0", replayId: "replay-1", protocol: "modbus-tcp", targetDeviceId: "device-1", capturedAt: "2026-11-29T12:00:00.000Z", trace, frames: [{ direction: "request", sequence: 1, payload: "01", payloadEncoding: "hex", digest: `sha256:${"a".repeat(64)}` }], sourceRef: "capture-1", redacted: true }), false);
  assert.equal(isDeviceConformanceReportV1({ schemaVersion: "1.0", reportId: "report-1", generatedAt: "2026-11-29T12:00:00.000Z", trace, runtimeId: "runtime-1", targetDeviceId: "device-1", adapterId: "adapter-1", transport: "wifi", cases: [conformanceCase], outcome: "passed" }), true);
  assert.equal(isDeviceConformanceCrossRuntimeReportV1({ schemaVersion: "1.0", reportId: "cross-report-1", generatedAt: "2026-11-29T12:00:00.000Z", trace, targetDeviceId: "device-1", reports: [{ schemaVersion: "1.0", reportId: "report-1", generatedAt: "2026-11-29T12:00:00.000Z", trace, runtimeId: "runtime-1", targetDeviceId: "device-1", adapterId: "adapter-1", transport: "wifi", cases: [conformanceCase], outcome: "passed" }], outcome: "passed" }), true);
  assert.equal(isDeviceConformanceCrossRuntimeReportV1({ schemaVersion: "1.0", reportId: "cross-report-unknown", generatedAt: "2026-11-29T12:00:00.000Z", trace, targetDeviceId: "device-1", reports: [{ schemaVersion: "1.0", reportId: "report-1", generatedAt: "2026-11-29T12:00:00.000Z", trace, runtimeId: "runtime-1", targetDeviceId: "device-1", adapterId: "adapter-1", transport: "wifi", cases: [conformanceCase], outcome: "unknown" }], outcome: "passed" }), false);
  assert.equal(isDeviceConformanceReportV1({
    schemaVersion: "1.0", reportId: "report-failed-self-passed", generatedAt: "2026-11-29T12:00:00.000Z", trace,
    runtimeId: "runtime-1", targetDeviceId: "device-1", adapterId: "adapter-1", transport: "wifi",
    cases: [{ ...conformanceCase, state: "failed", assertions: [{ ...assertion, passed: false }] }], outcome: "passed",
  }), false);
  assert.equal(isDeviceConformanceReportV1({
    schemaVersion: "1.0", reportId: "report-assertion-failed", generatedAt: "2026-11-29T12:00:00.000Z", trace,
    runtimeId: "runtime-1", targetDeviceId: "device-1", adapterId: "adapter-1", transport: "wifi",
    cases: [{ ...conformanceCase, assertions: [{ ...assertion, passed: false }] }], outcome: "failed",
  }), true);
  assert.equal(isDeviceConformanceReportV1({
    schemaVersion: "1.0", reportId: "report-skipped", generatedAt: "2026-11-29T12:00:00.000Z", trace,
    runtimeId: "runtime-1", targetDeviceId: "device-1", adapterId: "adapter-1", transport: "wifi",
    cases: [{ ...conformanceCase, state: "skipped", assertions: [] }], outcome: "passed",
  }), false);
  assert.equal(isDeviceConformanceCaseV1({ ...conformanceCase, trace: { traceId: "" } }), false);
});

test("conformance contracts validate deterministic interruption plans", () => {
  const faultPlan = { schemaVersion: "1.0" as const, faultId: "fault-1", phase: "after_dispatch" as const, fault: "connection_drop" as const, reason: "link interrupted" };
  assert.equal(isDeviceConformanceFaultPlanV1(faultPlan), true);
  assert.equal(isDeviceConformanceCaseV1({ ...conformanceCase, kind: "network_interruption", state: "planned", faultPlan, assertions: [], evidenceRefs: [] }), true);
  assert.equal(isDeviceConformanceCaseV1({ ...conformanceCase, state: "planned", faultPlan, assertions: [], evidenceRefs: [] }), false);
  assert.equal(isDeviceConformanceFaultPlanV1({ ...faultPlan, phase: "unknown" }), false);
  assert.equal(isDeviceConformanceFaultPlanV1({ ...faultPlan, secret: "should-not-be-accepted" }), false);
  assert.equal(isDeviceConformanceCrossRuntimeReportV1({ schemaVersion: "1.0", reportId: "cross-report-1", generatedAt: "2026-11-29T12:00:00.000Z", trace, targetDeviceId: "device-1", reports: [{ schemaVersion: "1.0", reportId: "report-1", generatedAt: "2026-11-29T12:00:00.000Z", trace, runtimeId: "runtime-1", targetDeviceId: "device-1", adapterId: "adapter-1", transport: "wifi", cases: [conformanceCase], outcome: "passed" }, { schemaVersion: "1.0", reportId: "report-2", generatedAt: "2026-11-29T12:00:00.000Z", trace, runtimeId: "runtime-1", targetDeviceId: "device-1", adapterId: "adapter-1", transport: "wifi", cases: [conformanceCase], outcome: "passed" }], outcome: "passed" }), false);
});

test("release conformance reports require an ordered redacted trace for the same aggregate", () => {
  const report = {
    schemaVersion: "1.0" as const,
    reportId: "cross-report-1",
    generatedAt: "2026-11-29T12:00:00.000Z",
    trace,
    targetDeviceId: "device-1",
    reports: [{
      schemaVersion: "1.0" as const,
      reportId: "report-1",
      generatedAt: "2026-11-29T12:00:00.000Z",
      trace,
      runtimeId: "runtime-1",
      targetDeviceId: "device-1",
      adapterId: "adapter-1",
      transport: "wifi",
      cases: [conformanceCase],
      outcome: "passed" as const,
    }],
    outcome: "passed" as const,
  };
  const event = {
    schemaVersion: "1.0" as const,
    eventId: "trace-event-1",
    trace,
    sequence: 0,
    kind: "verification" as const,
    occurredAt: "2026-11-29T12:00:00.000Z",
    summary: "verified",
    refs: ["evidence-1"],
    attributes: {},
    redacted: true as const,
  };
  const release = {
    schemaVersion: "1.0" as const,
    releaseId: "release-1",
    generatedAt: "2026-11-29T12:01:00.000Z",
    trace,
    targetDeviceId: "device-1",
    report,
    traceEvents: [event],
    outcome: "passed" as const,
  };
  assert.equal(isDeviceConformanceReleaseReportV1(release), true);
  assert.equal(isDeviceConformanceReleaseReportV1({ ...release, traceEvents: [{ ...event, sequence: 1 }] }), false);
  assert.equal(isDeviceConformanceReleaseReportV1({ ...release, traceEvents: [] }), false);
  assert.equal(isDeviceConformanceReleaseReportV1({ ...release, traceEvents: [{ ...event, kind: "runtime_call" as const }] }), false);
  assert.equal(isDeviceConformanceReleaseReportV1({ ...release, traceEvents: [{ ...event, trace: { ...trace, deviceId: "foreign-device" } }] }), false);
  assert.equal(isDeviceConformanceReleaseReportV1({ ...release, traceEvents: [{ ...event, trace: { ...trace, runtimeId: "foreign-runtime" } }] }), false);
  assert.equal(isDeviceConformanceReleaseReportV1({ ...release, report: { ...report, reports: [{ ...report.reports[0]!, cases: [] }] } }), false);
  assert.equal(isDeviceConformanceReleaseReportV1({ ...release, outcome: "unknown" }), false);
});

test("signed release artifacts validate the redacted release and signature envelope", () => {
  const release = {
    schemaVersion: "1.0" as const,
    releaseId: "release-signed-1",
    generatedAt: "2026-11-29T12:01:00.000Z",
    trace,
    targetDeviceId: "device-1",
    report: {
      schemaVersion: "1.0" as const,
      reportId: "cross-report-signed-1",
      generatedAt: "2026-11-29T12:00:00.000Z",
      trace,
      targetDeviceId: "device-1",
      reports: [{
        schemaVersion: "1.0" as const,
        reportId: "report-signed-1",
        generatedAt: "2026-11-29T12:00:00.000Z",
        trace,
        runtimeId: "runtime-1",
        targetDeviceId: "device-1",
        adapterId: "adapter-1",
        transport: "wifi",
        cases: [conformanceCase],
        outcome: "passed" as const,
      }],
      outcome: "passed" as const,
    },
    traceEvents: [{
      schemaVersion: "1.0" as const,
      eventId: "trace-event-signed-1",
      trace,
      sequence: 0,
      kind: "verification" as const,
      occurredAt: "2026-11-29T12:00:00.000Z",
      summary: "verified",
      refs: ["evidence-1"],
      attributes: {},
      redacted: true as const,
    }],
    outcome: "passed" as const,
  };
  const signature = Buffer.from(new Uint8Array(64)).toString("base64");
  assert.equal(isDeviceConformanceSignedReleaseArtifactV1({ schemaVersion: "1.0", signerKeyId: "release-key-1", signature: `ed25519:${signature}`, release }), true);
  assert.equal(isDeviceConformanceSignedReleaseArtifactV1({ schemaVersion: "1.0", signerKeyId: "release-key-1", signature: `ed25519:${signature}`, release, privateKey: "nope" }), false);
  assert.equal(isDeviceConformanceSignedReleaseArtifactV1({ schemaVersion: "1.0", signerKeyId: "release-key-1", signature: "ed25519:bad", release }), false);
});
