import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { isDeviceConformanceReportV1, isDeviceConformanceReleaseReportV1, isDeviceTraceEventV1 } from "@ling-stack/contracts";

const packageRoot = dirname(fileURLToPath(import.meta.url));
const cliPath = join(packageRoot, "..", "dist", "cli.js");

function traceFor(runtimeId: string) {
  return { traceId: "trace-cli-1", deviceId: "device-cli-1", runtimeId, nodeId: "node-cli-1" } as const;
}

function reportFor(runtimeId: string) {
  const trace = traceFor(runtimeId);
  return {
    schemaVersion: "1.0" as const,
    reportId: `report-${runtimeId}`,
    generatedAt: "2026-12-27T12:00:00.000Z",
    trace,
    runtimeId,
    targetDeviceId: "device-cli-1",
    adapterId: "cli-fixture",
    transport: "loopback",
    cases: [{
      schemaVersion: "1.0" as const,
      caseId: `case-${runtimeId}`,
      kind: "simulation" as const,
      state: "passed" as const,
      trace,
      targetDeviceId: "device-cli-1",
      assertions: [{ assertionId: `assert-${runtimeId}`, name: "verified", passed: true, evidenceRefs: [`evidence-${runtimeId}`] }],
      evidenceRefs: [`evidence-${runtimeId}`],
    }],
    outcome: "passed" as const,
  };
}

function verificationEvent() {
  return [{
    schemaVersion: "1.0" as const,
    eventId: "event-cli-1",
    trace: traceFor("pc"),
    sequence: 0,
    kind: "verification" as const,
    occurredAt: "2026-12-27T12:00:01.000Z",
    summary: "verified from CLI fixture",
    refs: ["evidence-pc"],
    attributes: {},
    redacted: true as const,
  }];
}

function plannedCase() {
  return {
    schemaVersion: "1.0" as const,
    caseId: "case-process-cli-1",
    kind: "simulation" as const,
    state: "planned" as const,
    trace: { traceId: "trace-process-cli-1", nodeId: "node-process-cli-1" },
    assertions: [],
    evidenceRefs: [],
  };
}

function runCli(args: readonly string[]): Promise<{ readonly code: number | null; readonly stdout: string; readonly stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], { cwd: packageRoot, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", code => resolve({ code, stdout, stderr }));
  });
}

test("device-conformance CLI ingests runtime reports and builds a persisted release projection", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-conformance-cli-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const database = join(root, "conformance.sqlite");
  const pcReport = join(root, "pc-report.json");
  const mobileReport = join(root, "mobile-report.json");
  const trace = join(root, "trace.json");
  const release = join(root, "release.json");
  await writeFile(pcReport, JSON.stringify(reportFor("pc")), "utf8");
  await writeFile(mobileReport, JSON.stringify(reportFor("mobile")), "utf8");
  await writeFile(trace, JSON.stringify(verificationEvent()), "utf8");

  const first = await runCli(["device-conformance", "ingest-report", "--database", database, "--report", pcReport, "--trace", trace]);
  assert.equal(first.code, 0, first.stderr);
  assert.equal(JSON.parse(first.stdout).kind, "runtime_report_ingested");
  const second = await runCli(["device-conformance", "ingest-report", "--database", database, "--report", mobileReport]);
  assert.equal(second.code, 0, second.stderr);

  const built = await runCli([
    "device-conformance", "build-release", "--database", database, "--trace-id", "trace-cli-1",
    "--release-id", "release-cli-1", "--generated-at", "2026-12-27T12:01:00.000Z", "--output", release,
  ]);
  assert.equal(built.code, 0, built.stderr);
  const projected = JSON.parse(await readFile(release, "utf8")) as Record<string, unknown>;
  assert.equal(isDeviceConformanceReleaseReportV1(projected), true);
  assert.equal((projected.report as Record<string, unknown>).reports instanceof Array
    && (projected.report as { reports: readonly unknown[] }).reports.length, 2);
  assert.equal((projected.traceEvents as readonly unknown[]).length, 1);
});

test("device-conformance CLI refuses an empty trace release instead of emitting passed evidence", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-conformance-cli-empty-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const database = join(root, "conformance.sqlite");
  const report = join(root, "report.json");
  await writeFile(report, JSON.stringify(reportFor("pc")), "utf8");
  const ingested = await runCli(["device-conformance", "ingest-report", "--database", database, "--report", report]);
  assert.equal(ingested.code, 0, ingested.stderr);
  const built = await runCli([
    "device-conformance", "build-release", "--database", database, "--trace-id", "trace-cli-1",
    "--release-id", "release-cli-empty", "--generated-at", "2026-12-27T12:01:00.000Z",
  ]);
  assert.equal(built.code, 1);
  assert.match(built.stderr, /release conformance report is invalid/u);
});

test("device-conformance CLI signs and verifies a redacted release, rejecting wrong keys and output collisions", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-conformance-cli-sign-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const database = join(root, "conformance.sqlite");
  const report = join(root, "report.json");
  const trace = join(root, "trace.json");
  const release = join(root, "release.json");
  const signed = join(root, "release.signed.json");
  const privatePem = join(root, "signing-private.pem");
  const publicPem = join(root, "signing-public.pem");
  await writeFile(report, JSON.stringify(reportFor("pc")), "utf8");
  await writeFile(trace, JSON.stringify(verificationEvent()), "utf8");
  assert.equal((await runCli(["device-conformance", "ingest-report", "--database", database, "--report", report, "--trace", trace])).code, 0);
  assert.equal((await runCli([
    "device-conformance", "build-release", "--database", database, "--trace-id", "trace-cli-1",
    "--release-id", "release-cli-sign", "--generated-at", "2026-12-27T12:01:00.000Z", "--output", release,
  ])).code, 0);
  const keys = generateKeyPairSync("ed25519");
  await writeFile(privatePem, keys.privateKey.export({ format: "pem", type: "pkcs8" }), "utf8");
  await writeFile(publicPem, keys.publicKey.export({ format: "pem", type: "spki" }), "utf8");

  const signedResult = await runCli([
    "device-conformance", "sign-release", "--input", release, "--key", privatePem, "--key-id", "local-test-key", "--output", signed,
  ]);
  assert.equal(signedResult.code, 0, signedResult.stderr);
  assert.equal((await runCli([
    "device-conformance", "verify-release", "--input", signed, "--key", publicPem, "--key-id", "local-test-key",
  ])).code, 0);
  const wrongKey = generateKeyPairSync("ed25519");
  const wrongPublicPem = join(root, "wrong-public.pem");
  await writeFile(wrongPublicPem, wrongKey.publicKey.export({ format: "pem", type: "spki" }), "utf8");
  assert.equal((await runCli([
    "device-conformance", "verify-release", "--input", signed, "--key", wrongPublicPem, "--key-id", "local-test-key",
  ])).code, 1);
  assert.equal((await runCli([
    "device-conformance", "verify-release", "--input", signed, "--key", publicPem, "--key-id", "other-key",
  ])).code, 1);

  const collision = await runCli([
    "device-conformance", "build-release", "--database", database, "--trace-id", "trace-cli-1",
    "--release-id", "release-cli-collision", "--generated-at", "2026-12-27T12:01:00.000Z", "--output", database,
  ]);
  assert.equal(collision.code, 1);
  assert.equal(existsSync(database), true);
  assert.equal(isDeviceConformanceReleaseReportV1(JSON.parse(await readFile(release, "utf8"))), true);
});

test("device-conformance CLI rolls back the report when a later trace event is invalid", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-conformance-cli-rollback-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const database = join(root, "conformance.sqlite");
  const report = join(root, "report.json");
  const trace = join(root, "trace.json");
  const valid = verificationEvent()[0]!;
  const foreign = { ...valid, eventId: "event-cli-foreign", trace: { ...valid.trace, traceId: "foreign-trace" } };
  await writeFile(report, JSON.stringify(reportFor("pc")), "utf8");
  await writeFile(trace, JSON.stringify([valid, foreign]), "utf8");

  const result = await runCli(["device-conformance", "ingest-report", "--database", database, "--report", report, "--trace", trace]);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /trace event does not belong/u);

  const db = new DatabaseSync(database);
  try {
    const reports = db.prepare("SELECT COUNT(*) AS count FROM device_conformance_runtime_reports").get() as { count: number };
    const events = db.prepare("SELECT COUNT(*) AS count FROM device_trace_events").get() as { count: number };
    assert.equal(reports.count, 0);
    assert.equal(events.count, 0);
  } finally {
    db.close();
  }
});

const childProgram = `
  import { createInterface } from "node:readline";
  const input = createInterface({ input: process.stdin });
  input.once("line", line => {
    const request = JSON.parse(line);
    const valid = request.protocol === "ling.device.conformance.process.v1" && request.kind === "run_case"
      && request.case.state === "running" && request.case.trace.deviceId === "device-cli-1"
      && request.case.trace.adapterId === "cli-fixture" && process.argv[1] === "literal ; $HOME"
      && (request.case.kind !== "protocol_replay" || request.replay?.replayId === request.case.replayId);
    console.log(JSON.stringify({
      protocol: request.protocol, kind: "result", caseId: request.case.caseId,
      assertions: [{ assertionId: "child-ok", name: "child ok", passed: valid, evidenceRefs: ["child:evidence"] }],
      evidenceRefs: ["child:evidence"],
      traceEvents: [{ kind: "target_observation", summary: "child observed" }]
    }));
    input.close();
  });`;

function processArgs(root: string, runtime: string, program = childProgram) {
  return [
    "device-conformance", "run-process", "--database", join(root, "conformance.sqlite"),
    "--case", join(root, "case.json"), "--command", process.execPath,
    "--arg=--input-type=module", "--arg=-e", "--arg", program, "--arg", "literal ; $HOME",
    "--report-id", "report-" + runtime, "--generated-at", "2026-12-27T12:01:00.000Z",
    "--runtime-id", runtime, "--target-device-id", "device-cli-1",
    "--adapter-id", "cli-fixture", "--transport", "loopback",
  ];
}

test("run-process keeps PC and replay cases separate and builds a persisted release with ordered events", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-conformance-cli-process-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const planned = join(root, "case.json");
  const report = join(root, "reports", "pc.json");
  const trace = join(root, "trace.json");
  const replay = join(root, "replay.json");
  await writeFile(planned, JSON.stringify(plannedCase()), "utf8");
  const pc = await runCli([...processArgs(root, "pc"), "--output", report, "--trace-output", trace]);
  assert.equal(pc.code, 0, pc.stderr);
  assert.equal(JSON.parse(pc.stdout).kind, "process_conformance_completed");
  const pcReport: unknown = JSON.parse(await readFile(report, "utf8"));
  assert.ok(isDeviceConformanceReportV1(pcReport));
  assert.equal(pcReport.reportId, "report-pc");
  assert.equal(pcReport.runtimeId, "pc");
  assert.equal(pcReport.targetDeviceId, "device-cli-1");
  assert.equal(pcReport.cases[0]?.state, "passed");
  const pcEvents: unknown = JSON.parse(await readFile(trace, "utf8"));
  assert.ok(Array.isArray(pcEvents) && pcEvents.every(isDeviceTraceEventV1));
  assert.deepEqual(pcEvents.map(event => event.kind), ["runtime_call", "target_observation", "verification"]);

  const replayCase = { ...plannedCase(), caseId: "case-mobile", kind: "protocol_replay", protocol: "modbus-tcp", replayId: "capture" };
  await writeFile(planned, JSON.stringify(replayCase), "utf8");
  await writeFile(replay, JSON.stringify({
    schemaVersion: "1.0", replayId: replayCase.replayId, protocol: replayCase.protocol, targetDeviceId: "device-cli-1",
    capturedAt: "2026-12-27T12:00:00.000Z", trace: replayCase.trace, sourceRef: "fixture", redacted: true,
    frames: [{ direction: "request", sequence: 0, payload: "0103", payloadEncoding: "hex", digest: "a".repeat(64) }],
  }));
  const mobile = await runCli([...processArgs(root, "mobile"), "--replay", replay, "--trace-output", trace]);
  assert.equal(mobile.code, 0, mobile.stderr);
  const mobileReport: unknown = JSON.parse(mobile.stdout);
  assert.ok(isDeviceConformanceReportV1(mobileReport));
  assert.deepEqual(mobileReport.cases.map(item => item.caseId), ["case-mobile"]);
  const mobileEvents: unknown = JSON.parse(await readFile(trace, "utf8"));
  assert.ok(Array.isArray(mobileEvents) && mobileEvents.every(isDeviceTraceEventV1));
  assert.deepEqual(mobileEvents.map(event => event.sequence), [3, 4, 5]);
  const built = await runCli([
    "device-conformance", "build-release", "--database", join(root, "conformance.sqlite"),
    "--trace-id", replayCase.trace.traceId, "--release-id", "release-process", "--generated-at", "2026-12-27T12:02:00.000Z",
  ]);
  assert.equal(built.code, 0, built.stderr);
  const release: unknown = JSON.parse(built.stdout);
  assert.ok(isDeviceConformanceReleaseReportV1(release));
  assert.deepEqual(release.report.reports, [mobileReport, pcReport]);
  assert.deepEqual(release.traceEvents, [...pcEvents, ...mobileEvents]);
});

test("run-process preserves unknown and reconciliation evidence on timeout and exits unsuccessfully", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-conformance-cli-timeout-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const trace = join(root, "trace.json");
  await writeFile(join(root, "case.json"), JSON.stringify(plannedCase()));
  const result = await runCli([...processArgs(root, "pc", "setInterval(() => {}, 1000)"), "--timeout-ms", "200", "--trace-output", trace]);
  assert.equal(result.code, 1, result.stderr);
  const report: unknown = JSON.parse(result.stdout);
  assert.ok(isDeviceConformanceReportV1(report));
  assert.equal(report.outcome, "unknown");
  assert.match(report.cases[0]?.failureReason ?? "", /did not finish|exited without/u);
  const events: unknown = JSON.parse(await readFile(trace, "utf8"));
  assert.ok(Array.isArray(events) && events.every(isDeviceTraceEventV1));
  assert.deepEqual(events.map(event => event.kind), ["runtime_call", "reconciliation"]);
});

test("run-process rejects stale, conflicting or invalid evidence inputs before dispatch", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-device-conformance-cli-invalid-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const planned = join(root, "case.json");
  const database = join(root, "conformance.sqlite");
  const marker = join(root, "dispatched");
  const program = "import {writeFileSync} from 'node:fs'; writeFileSync(" + JSON.stringify(marker) + ", 'started');";
  const args = processArgs(root, "mobile", program);
  const original = plannedCase();
  const occupied = { ...reportFor("pc"), trace: { ...original.trace, runtimeId: "pc" } };
  await writeFile(join(root, "occupied.json"), JSON.stringify({
    ...occupied, cases: occupied.cases.map(item => ({ ...item, trace: occupied.trace })),
  }));
  const seeded = await runCli(["device-conformance", "ingest-report", "--database", database, "--report", join(root, "occupied.json")]);
  assert.equal(seeded.code, 0, seeded.stderr);
  const rejected = async (input: unknown, flags: string[], pattern: RegExp): Promise<void> => {
    await writeFile(planned, JSON.stringify(input));
    const result = await runCli([...args, ...flags]);
    assert.equal(result.code, 1, result.stderr);
    assert.match(result.stderr, pattern);
    assert.equal(result.stdout, "");
    assert.equal(existsSync(marker), false);
  };
  await rejected({ ...original, state: "running" }, [], /requires a planned case/u);
  await rejected({ ...original, trace: { ...original.trace, runtimeId: "other" } }, [], /identity/u);
  await rejected(original, ["--report-id", "report-pc"], /already exists/u);
  await rejected(original, ["--runtime-id", "pc"], /already exists/u);
  await rejected(original, ["--report-id", "x".repeat(129)], /metadata/u);
  await rejected(original, ["--generated-at", "invalid"], /metadata/u);
  await rejected(original, ["--output", database], /separate files/u);
});
