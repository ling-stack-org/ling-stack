import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { isDeviceConformanceReportV1 } from "@ling-stack/contracts";
import { buildDeviceConformanceCrossRuntimeReport, buildDeviceConformanceReleaseReport, DeviceConformanceError, DeviceConformanceManager } from "../dist/device-conformance.js";
import { signDeviceConformanceReleaseV1, verifyDeviceConformanceReleaseV1 } from "../dist/device-conformance-release-signing.js";
import { SqliteDeviceConformanceStore } from "../dist/storage/sqlite/device-conformance-store.js";

const trace = { traceId: "trace-1", deviceId: "device-1", runtimeId: "runtime-1", nodeId: "node-1" } as const;
const makeCase = (caseId: string, state: "passed" | "failed" | "unknown") => ({ schemaVersion: "1.0" as const, caseId, kind: "simulation" as const, state, trace, targetDeviceId: "device-1", assertions: [{ assertionId: `${caseId}-a`, name: "result", passed: state === "passed", evidenceRefs: [`${caseId}-e`] }], evidenceRefs: [`${caseId}-e`] });

test("conformance manager deduplicates dispatch and requires reconciliation for changed operations", () => {
  const manager = new DeviceConformanceManager();
  assert.equal(manager.observeDispatch({ dispatchId: "dispatch-1", operationDigest: "digest-1", outcome: "accepted", evidenceRefs: [] }).status, "accepted");
  assert.equal(manager.observeDispatch({ dispatchId: "dispatch-1", operationDigest: "digest-1", outcome: "accepted", evidenceRefs: [] }).status, "duplicate");
  assert.equal(manager.observeDispatch({ dispatchId: "dispatch-1", operationDigest: "digest-2", outcome: "accepted", evidenceRefs: [] }).status, "reconcile_required");
  assert.equal(manager.observeDispatch({ dispatchId: "dispatch-2", operationDigest: "digest-2", outcome: "unknown", evidenceRefs: [] }).status, "accepted");
  assert.equal(manager.observeDispatch({ dispatchId: "dispatch-2", operationDigest: "digest-2", outcome: "verified", evidenceRefs: ["receipt-1"] }).status, "accepted");
});

test("conformance manager aggregates trace cases into a reproducible report", () => {
  const manager = new DeviceConformanceManager();
  manager.recordCase(makeCase("case-1", "passed"));
  manager.recordCase(makeCase("case-2", "passed"));
  const report = manager.buildReport({ reportId: "report-1", generatedAt: "2026-11-29T12:00:00.000Z", trace, runtimeId: "runtime-1", targetDeviceId: "device-1", adapterId: "adapter-1", transport: "wifi" });
  assert.equal(report.outcome, "passed");
  assert.equal(report.cases.length, 2);
  manager.recordCase(makeCase("case-3", "unknown"));
  assert.equal(manager.buildReport({ reportId: "report-2", generatedAt: "2026-11-29T12:00:00.000Z", trace, runtimeId: "runtime-1", targetDeviceId: "device-1", adapterId: "adapter-1", transport: "wifi" }).outcome, "unknown");
});

test("conformance report outcomes are derived from case state and assertion evidence", () => {
  const manager = new DeviceConformanceManager();
  manager.recordCase({ ...makeCase("case-failed-assertion", "passed"), assertions: [{ ...makeCase("case-failed-assertion", "passed").assertions[0]!, passed: false }] });
  assert.equal(manager.buildReport({ reportId: "report-failed-assertion", generatedAt: "2026-11-29T12:00:00.000Z", trace, runtimeId: "runtime-1", targetDeviceId: "device-1", adapterId: "adapter-1", transport: "wifi" }).outcome, "failed");

  const skipped = new DeviceConformanceManager();
  skipped.recordCase({ ...makeCase("case-skipped", "passed"), state: "skipped", assertions: [] });
  assert.equal(skipped.buildReport({ reportId: "report-skipped", generatedAt: "2026-11-29T12:00:00.000Z", trace, runtimeId: "runtime-1", targetDeviceId: "device-1", adapterId: "adapter-1", transport: "wifi" }).outcome, "partial");
});

test("conformance release signing verifies the exact redacted artifact", () => {
  const report = buildDeviceConformanceCrossRuntimeReport({
    reportId: "cross-signed-1",
    generatedAt: "2026-11-29T12:01:00.000Z",
    trace,
    targetDeviceId: "device-1",
    reports: [{
      schemaVersion: "1.0",
      reportId: "report-signed-1",
      generatedAt: "2026-11-29T12:00:00.000Z",
      trace,
      runtimeId: "runtime-1",
      targetDeviceId: "device-1",
      adapterId: "adapter-1",
      transport: "wifi",
      cases: [makeCase("case-signed-1", "passed")],
      outcome: "passed",
    }],
  });
  const release = buildDeviceConformanceReleaseReport({
    releaseId: "release-signed-1",
    generatedAt: "2026-11-29T12:02:00.000Z",
    report,
    traceEvents: [{
      schemaVersion: "1.0",
      eventId: "trace-signed-1",
      trace,
      sequence: 0,
      kind: "verification",
      occurredAt: "2026-11-29T12:01:00.000Z",
      summary: "verified",
      refs: [],
      attributes: {},
      redacted: true,
    }],
  });
  const keys = generateKeyPairSync("ed25519");
  const artifact = signDeviceConformanceReleaseV1(release, "release-key-1", keys.privateKey);
  assert.equal(verifyDeviceConformanceReleaseV1(artifact, keyId => keyId === "release-key-1" ? keys.publicKey : undefined), true);
  assert.equal(verifyDeviceConformanceReleaseV1({ ...artifact, release: { ...artifact.release, releaseId: "tampered" } }, () => keys.publicKey), false);
  assert.equal(verifyDeviceConformanceReleaseV1(artifact, () => undefined), false);
});

test("conformance manager rejects invalid dispatch observations", () => {
  const manager = new DeviceConformanceManager();
  assert.throws(() => manager.observeDispatch({ dispatchId: "", operationDigest: "digest", outcome: "accepted", evidenceRefs: [] }), (error: unknown) =>
    error instanceof DeviceConformanceError && error.code === "invalid_dispatch");
});

test("conformance manager keeps an ordered redacted cross-runtime trace", () => {
  const manager = new DeviceConformanceManager();
  const base = {
    schemaVersion: "1.0" as const,
    trace,
    kind: "model_plan" as const,
    occurredAt: "2026-11-29T12:00:00.000Z",
    summary: "typed graph proposal accepted",
    refs: ["proposal-1"],
    attributes: { provider: "model" },
    redacted: true as const,
  };
  manager.recordTraceEvent({ ...base, eventId: "trace-event-1", sequence: 0 });
  manager.recordTraceEvent({ ...base, eventId: "trace-event-2", sequence: 1, kind: "graph_node", refs: ["node-1"] });
  assert.deepEqual(manager.listTraceEvents(trace.traceId).map(event => event.sequence), [0, 1]);
  assert.throws(() => manager.recordTraceEvent({ ...base, eventId: "trace-event-3", sequence: 1 }), /monotonic/);
  assert.throws(() => manager.recordTraceEvent({ ...base, eventId: "trace-event-1", sequence: 0, summary: "changed" }), /already exists/);
});

test("conformance trace sequence starts at zero and stays contiguous after SQLite reopen", () => {
  const base = {
    schemaVersion: "1.0" as const,
    trace,
    kind: "model_plan" as const,
    occurredAt: "2026-11-29T12:00:00.000Z",
    summary: "ordered trace event",
    refs: [],
    attributes: {},
    redacted: true as const,
  };
  const memory = new DeviceConformanceManager();
  assert.throws(() => memory.recordTraceEvent({ ...base, eventId: "memory-gap-first", sequence: 1 }), (error: unknown) =>
    error instanceof DeviceConformanceError && error.code === "trace_sequence_conflict");
  memory.recordTraceEvent({ ...base, eventId: "memory-zero", sequence: 0 });
  assert.throws(() => memory.recordTraceEvent({ ...base, eventId: "memory-gap", sequence: 2 }), (error: unknown) =>
    error instanceof DeviceConformanceError && error.code === "trace_sequence_conflict");

  const directory = mkdtempSync(join(tmpdir(), "ling-device-conformance-trace-sequence-"));
  const databasePath = join(directory, "conformance.sqlite");
  try {
    const firstStore = new SqliteDeviceConformanceStore({ databasePath });
    const first = new DeviceConformanceManager({ store: firstStore });
    first.recordTraceEvent({ ...base, eventId: "sqlite-zero", sequence: 0 });
    firstStore.close();

    const reopenedStore = new SqliteDeviceConformanceStore({ databasePath });
    const reopened = new DeviceConformanceManager({ store: reopenedStore });
    assert.throws(() => reopened.recordTraceEvent({ ...base, eventId: "sqlite-gap", sequence: 2 }), (error: unknown) =>
      error instanceof DeviceConformanceError && error.code === "trace_sequence_conflict");
    reopened.recordTraceEvent({ ...base, eventId: "sqlite-one", sequence: 1 });
    assert.deepEqual(reopened.listTraceEvents(trace.traceId).map(event => event.sequence), [0, 1]);
    reopenedStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("cross-runtime report aggregates PC, Mobile, and Edge reports deterministically", () => {
  const makeReport = (runtimeId: string, outcome: "passed" | "unknown") => ({
    schemaVersion: "1.0" as const,
    reportId: `report-${runtimeId}`,
    generatedAt: "2026-11-29T12:00:00.000Z",
    trace,
    runtimeId,
    targetDeviceId: "device-1",
    adapterId: "modbus-tcp-device",
    transport: "tcp",
    cases: outcome === "passed" ? [{ ...makeCase(`${runtimeId}-case`, "passed"), trace: { ...trace, runtimeId } }] : [],
    outcome,
  });
  const report = buildDeviceConformanceCrossRuntimeReport({
    reportId: "cross-report-1",
    generatedAt: "2026-11-29T12:01:00.000Z",
    trace,
    targetDeviceId: "device-1",
    reports: [makeReport("edge", "unknown"), makeReport("pc", "passed"), makeReport("mobile", "passed")],
  });
  assert.deepEqual(report.reports.map(item => item.runtimeId), ["edge", "mobile", "pc"]);
  assert.equal(report.outcome, "unknown");
  assert.throws(() => buildDeviceConformanceCrossRuntimeReport({
    reportId: "cross-report-2",
    generatedAt: "2026-11-29T12:01:00.000Z",
    trace,
    targetDeviceId: "device-1",
    reports: [makeReport("pc", "passed"), { ...makeReport("mobile", "passed"), targetDeviceId: "other-device" }],
  }), (error: unknown) => error instanceof DeviceConformanceError && error.code === "invalid_report");
});

test("runtime reports reject cases that drift from the report trace or target", () => {
  const report = {
    schemaVersion: "1.0" as const,
    reportId: "report-boundary",
    generatedAt: "2026-11-29T12:00:00.000Z",
    trace,
    runtimeId: "runtime-1",
    targetDeviceId: "device-1",
    adapterId: "modbus-tcp-device",
    transport: "tcp",
    cases: [makeCase("foreign-case", "passed")],
    outcome: "passed" as const,
  };
  assert.equal(report.cases[0].trace.traceId, trace.traceId);
  assert.equal(isDeviceConformanceReportV1(report), true);
  assert.equal(isDeviceConformanceReportV1({
    ...report,
    cases: [{ ...report.cases[0], trace: { ...trace, traceId: "foreign-trace" } }],
  }), false);
  assert.equal(isDeviceConformanceReportV1({
    ...report,
    cases: [{ ...report.cases[0], targetDeviceId: "foreign-device" }],
  }), false);
  assert.equal(isDeviceConformanceReportV1({ ...report, trace: { ...trace, deviceId: "foreign-device" } }), false);
});

test("cross-runtime reports persist durably and reject same-id drift", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-device-conformance-cross-"));
  const databasePath = join(directory, "conformance.sqlite");
  const makeReport = (runtimeId: string) => ({
    schemaVersion: "1.0" as const,
    reportId: `report-${runtimeId}`,
    generatedAt: "2026-11-29T12:00:00.000Z",
    trace: { ...trace, runtimeId },
    runtimeId,
    targetDeviceId: "device-1",
    adapterId: "modbus-tcp-device",
    transport: "tcp",
    cases: [{ ...makeCase(`${runtimeId}-case`, "passed"), trace: { ...trace, runtimeId } }],
    outcome: "passed" as const,
  });
  try {
    const firstStore = new SqliteDeviceConformanceStore({ databasePath });
    const first = new DeviceConformanceManager({ store: firstStore });
    const report = first.buildAndRecordCrossRuntimeReport({
      reportId: "cross-report-1",
      generatedAt: "2026-11-29T12:01:00.000Z",
      trace,
      targetDeviceId: "device-1",
      reports: [makeReport("edge"), makeReport("pc")],
    });
    assert.deepEqual(report.reports.map(item => item.runtimeId), ["edge", "pc"]);
    assert.deepEqual(first.listCrossRuntimeReports(trace.traceId).map(item => item.reportId), ["cross-report-1"]);
    assert.equal(first.recordCrossRuntimeReport(report).reportId, "cross-report-1");
    assert.throws(() => first.recordCrossRuntimeReport({ ...report, generatedAt: "2026-11-29T12:02:00.000Z" }), /already exists/);
    firstStore.close();

    const secondStore = new SqliteDeviceConformanceStore({ databasePath });
    const second = new DeviceConformanceManager({ store: secondStore });
    assert.deepEqual(second.listCrossRuntimeReports(trace.traceId)[0]?.reports.map(item => item.runtimeId), ["edge", "pc"]);
    secondStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("native runtime reports project into durable SQLite state before cross-runtime aggregation", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-device-conformance-runtime-projection-"));
  const databasePath = join(directory, "conformance.sqlite");
  const makeReport = (runtimeId: string, outcome: "passed" | "unknown") => ({
    schemaVersion: "1.0" as const,
    reportId: `runtime-report-${runtimeId}`,
    generatedAt: "2026-11-29T12:00:00.000Z",
    trace: { ...trace, runtimeId },
    runtimeId,
    targetDeviceId: "device-1",
    adapterId: "modbus-tcp-device",
    transport: "tcp",
    cases: outcome === "passed" ? [{ ...makeCase(`${runtimeId}-case`, "passed"), trace: { ...trace, runtimeId } }] : [],
    outcome,
  });
  try {
    const firstStore = new SqliteDeviceConformanceStore({ databasePath });
    const first = new DeviceConformanceManager({ store: firstStore });
    first.recordRuntimeReport(makeReport("pc", "passed"));
    first.recordRuntimeReport(makeReport("edge", "unknown"));
    assert.throws(() => first.recordRuntimeReport({ ...makeReport("mobile", "passed"), trace: { ...trace, runtimeId: "other-runtime" } }), /trace identity/);
    assert.deepEqual(first.listRuntimeReports(trace.traceId).map(item => item.runtimeId), ["edge", "pc"]);
    const aggregate = first.buildStoredCrossRuntimeReport({
      reportId: "stored-cross-1", generatedAt: "2026-11-29T12:01:00.000Z", trace, targetDeviceId: "device-1",
    });
    assert.equal(aggregate.outcome, "unknown");
    assert.throws(() => first.recordRuntimeReport({ ...makeReport("pc", "passed"), generatedAt: "2026-11-29T12:02:00.000Z" }), /already exists/);
    firstStore.close();

    const secondStore = new SqliteDeviceConformanceStore({ databasePath });
    const second = new DeviceConformanceManager({ store: secondStore });
    assert.deepEqual(second.listRuntimeReports(trace.traceId).map(item => item.reportId), ["runtime-report-edge", "runtime-report-pc"]);
    secondStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("release report generation sorts redacted trace events and uses the persisted stream", () => {
  const manager = new DeviceConformanceManager();
  const makeReport = (runtimeId: string) => ({
    schemaVersion: "1.0" as const,
    reportId: `report-${runtimeId}`,
    generatedAt: "2026-11-29T12:00:00.000Z",
    trace: { ...trace, runtimeId },
    runtimeId,
    targetDeviceId: "device-1",
    adapterId: "modbus-tcp-device",
    transport: "tcp",
    cases: [{ ...makeCase(`${runtimeId}-case`, "passed"), trace: { ...trace, runtimeId } }],
    outcome: "passed" as const,
  });
  const aggregate = buildDeviceConformanceCrossRuntimeReport({
    reportId: "cross-release-1",
    generatedAt: "2026-11-29T12:01:00.000Z",
    trace,
    targetDeviceId: "device-1",
    reports: [makeReport("mobile"), makeReport("pc")],
  });
  const makeEvent = (eventId: string, sequence: number) => ({
    schemaVersion: "1.0" as const,
    eventId,
    trace,
    sequence,
    kind: "verification" as const,
    occurredAt: "2026-11-29T12:00:00.000Z",
    summary: eventId,
    refs: [eventId],
    attributes: {},
    redacted: true as const,
  });
  manager.recordTraceEvent(makeEvent("event-0", 0));
  manager.recordTraceEvent(makeEvent("event-1", 1));
  const release = manager.buildReleaseReport({ releaseId: "release-1", generatedAt: "2026-11-29T12:02:00.000Z", report: aggregate });
  assert.deepEqual(release.traceEvents.map(event => event.eventId), ["event-0", "event-1"]);
  assert.equal(release.outcome, "passed");

  const rebuilt = buildDeviceConformanceReleaseReport({
    releaseId: "release-2", generatedAt: "2026-11-29T12:03:00.000Z", report: aggregate,
    traceEvents: [makeEvent("event-1", 1), makeEvent("event-0", 0)],
  });
  assert.deepEqual(rebuilt.traceEvents.map(event => event.sequence), [0, 1]);
  assert.throws(() => buildDeviceConformanceReleaseReport({
    releaseId: "release-invalid", generatedAt: "2026-11-29T12:03:00.000Z", report: aggregate,
    traceEvents: [{ ...makeEvent("event-other", 0), trace: { traceId: "other-trace" } }],
  }), (error: unknown) => error instanceof DeviceConformanceError && error.code === "invalid_report");
});

test("sqlite conformance store reopens replay, cases, and dispatch fences", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-device-conformance-"));
  const databasePath = join(directory, "conformance.sqlite");
  try {
    const firstStore = new SqliteDeviceConformanceStore({ databasePath });
    const first = new DeviceConformanceManager({ store: firstStore });
    first.recordCase(makeCase("case-1", "passed"));
    first.recordCase({
      ...makeCase("fault-case", "unknown"),
      kind: "network_interruption",
      faultPlan: { schemaVersion: "1.0", faultId: "fault-1", phase: "after_dispatch", fault: "connection_drop" },
    });
    first.recordTraceEvent({ schemaVersion: "1.0", eventId: "trace-event-1", trace, sequence: 0, kind: "runtime_call", occurredAt: "2026-11-29T12:00:00.000Z", summary: "runtime call", refs: ["attempt-1"], attributes: { adapter: "linux" }, redacted: true });
    assert.equal(first.observeDispatch({ dispatchId: "dispatch-1", operationDigest: "digest-1", outcome: "unknown", evidenceRefs: [] }).status, "accepted");
    firstStore.close();

    const secondStore = new SqliteDeviceConformanceStore({ databasePath });
    const second = new DeviceConformanceManager({ store: secondStore });
    assert.equal(second.getCase("case-1").state, "passed");
    assert.equal(second.getCase("fault-case").faultPlan?.faultId, "fault-1");
    assert.equal(second.listTraceEvents(trace.traceId)[0]?.refs[0], "attempt-1");
    assert.equal(second.observeDispatch({ dispatchId: "dispatch-1", operationDigest: "digest-1", outcome: "unknown", evidenceRefs: [] }).status, "duplicate");
    assert.equal(second.observeDispatch({ dispatchId: "dispatch-1", operationDigest: "digest-2", outcome: "accepted", evidenceRefs: [] }).status, "reconcile_required");
    assert.equal(second.observeDispatch({ dispatchId: "dispatch-1", operationDigest: "digest-1", outcome: "verified", evidenceRefs: ["receipt-1"] }).status, "accepted");
    secondStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
