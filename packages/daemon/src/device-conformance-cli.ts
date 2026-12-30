import { createPrivateKey, createPublicKey } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";

import {
  DeviceConformanceError,
  DeviceConformanceManager,
  DeviceConformanceProcessExecutorV1,
  DeviceConformanceRunner,
  SqliteDeviceConformanceStore,
  signDeviceConformanceReleaseV1,
  verifyDeviceConformanceReleaseV1,
} from "@ling-stack/core";
import {
  isDeviceConformanceCaseV1,
  isDeviceConformanceReportV1,
  isDeviceConformanceReleaseReportV1,
  isDeviceConformanceSignedReleaseArtifactV1,
  isDeviceProtocolReplayRecordV1,
  isDeviceTraceEventV1,
  type DeviceConformanceCaseV1,
  type DeviceTraceEventV1,
} from "@ling-stack/contracts";

const USAGE = `ling-stack-daemon device-conformance <command> [options]

commands:
  ingest-report --database FILE --report FILE [--trace FILE]
  build-release --database FILE --trace-id ID --release-id ID --generated-at ISO [--output FILE]
  sign-release --input FILE --key FILE --key-id ID --output FILE
  verify-release --input FILE --key FILE --key-id ID
  run-process --database FILE --case FILE --command FILE [--arg ARG ...]
    --report-id ID --generated-at ISO --runtime-id ID --target-device-id ID
    --adapter-id ID --transport NAME [--timeout-ms N] [--output FILE]
    [--trace-output FILE] [--replay FILE]

The report and trace inputs are redacted JSON records. Runtime reports are
validated before they are persisted. Release generation reads the persisted
runtime reports and trace events for one trace and emits a deterministic JSON
projection. The run-process command executes one planned case through a
JSONL child process without a shell. Repeat --arg for each child argument,
using --arg=-e for values beginning with a dash. The command writes the report
to stdout unless --output is given. A failed or unknown case still records
evidence and exits with status 1. Process execution alone does not establish
signed packaging, hardware or cross-network acceptance.`;

export async function runDeviceConformanceCli(): Promise<void> {
  const [command, ...args] = process.argv.slice(3);
  if (command === undefined || command === "--help" || command === "-h") {
    console.log(USAGE);
    return;
  }
  if (command === "run-process") {
    await runProcess(args);
    return;
  }
  const { values } = parseArgs({
    args,
    strict: true,
    options: {
      database: { type: "string" },
      report: { type: "string" },
      trace: { type: "string", multiple: true },
      "trace-id": { type: "string" },
      "release-id": { type: "string" },
      "generated-at": { type: "string" },
      output: { type: "string" },
      input: { type: "string" },
      key: { type: "string" },
      "key-id": { type: "string" },
    },
  });
  if (command === "ingest-report") {
    const database = requirePath(values.database, "database");
    const reportPath = requirePath(values.report, "report");
    const tracePaths = values.trace ?? [];
    await ingestReport(database, reportPath, tracePaths);
    return;
  }
  if (command === "build-release") {
    const database = requirePath(values.database, "database");
    const traceId = requireText(values["trace-id"], "trace-id");
    const releaseId = requireText(values["release-id"], "release-id");
    const generatedAt = requireText(values["generated-at"], "generated-at");
    await buildRelease(database, traceId, releaseId, generatedAt, values.output);
    return;
  }
  if (command === "sign-release") {
    const input = requirePath(values.input, "input");
    const key = requirePath(values.key, "key");
    const keyId = requireText(values["key-id"], "key-id");
    const output = requirePath(values.output, "output");
    checkOutputPaths([input, key], [output]);
    signRelease(input, key, keyId, output);
    return;
  }
  if (command === "verify-release") {
    const input = requirePath(values.input, "input");
    const key = requirePath(values.key, "key");
    const keyId = requireText(values["key-id"], "key-id");
    verifyRelease(input, key, keyId);
    return;
  }
  throw new Error(USAGE);
}

async function runProcess(args: readonly string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    strict: true,
    options: {
      database: { type: "string" },
      "generated-at": { type: "string" },
      output: { type: "string" },
      case: { type: "string" },
      command: { type: "string" },
      arg: { type: "string", multiple: true },
      "report-id": { type: "string" },
      "runtime-id": { type: "string" },
      "target-device-id": { type: "string" },
      "adapter-id": { type: "string" },
      transport: { type: "string" },
      "timeout-ms": { type: "string" },
      "trace-output": { type: "string" },
      replay: { type: "string" },
    },
  });
  const database = databaseLocation(requirePath(values.database, "database"));
  const casePath = requirePath(values.case, "case");
  const command = requirePath(values.command, "command");
  const runtimeId = requireText(values["runtime-id"], "runtime-id");
  const targetDeviceId = requireText(values["target-device-id"], "target-device-id");
  const adapterId = requireText(values["adapter-id"], "adapter-id");
  const planned = readJsonFile(casePath, isDeviceConformanceCaseV1, "conformance case");
  if (planned.state !== "planned" || planned.assertions.length > 0 || planned.startedAt !== undefined
    || planned.finishedAt !== undefined || planned.failureReason !== undefined) {
    throw new DeviceConformanceError("invalid_case", "run-process requires a planned case without execution results");
  }
  if ((planned.targetDeviceId !== undefined && planned.targetDeviceId !== targetDeviceId)
    || (planned.trace.deviceId !== undefined && planned.trace.deviceId !== targetDeviceId)
    || (planned.trace.runtimeId !== undefined && planned.trace.runtimeId !== runtimeId)
    || (planned.trace.adapterId !== undefined && planned.trace.adapterId !== adapterId)) {
    throw new DeviceConformanceError("invalid_case", "case identity does not match the requested runtime, target or adapter");
  }
  const trace = { ...planned.trace, runtimeId, deviceId: targetDeviceId, adapterId };
  const boundCase: DeviceConformanceCaseV1 = { ...planned, trace, targetDeviceId };
  const metadata = {
    reportId: requireText(values["report-id"], "report-id"),
    generatedAt: requireText(values["generated-at"], "generated-at"),
    trace, runtimeId, targetDeviceId, adapterId,
    transport: requireText(values.transport, "transport"),
  };
  // Check the report contract before allowing a child to touch a device.
  if (!isDeviceConformanceReportV1({ ...metadata, schemaVersion: "1.0", cases: [boundCase], outcome: "partial" })) {
    throw new DeviceConformanceError("invalid_report", "invalid runtime report metadata");
  }
  const replay = values.replay === undefined ? undefined : readJsonFile(values.replay, isDeviceProtocolReplayRecordV1, "protocol replay");
  const executor = new DeviceConformanceProcessExecutorV1({
    command,
    args: values.arg,
    timeoutMs: parseTimeout(values["timeout-ms"]),
  });
  const output = values.output;
  const traceOutput = values["trace-output"];
  checkOutputPaths([database, casePath, command, values.replay], [output, traceOutput]);
  const store = new SqliteDeviceConformanceStore({ databasePath: database });
  try {
    const existing = store.listRuntimeReports(trace.traceId);
    if (store.readRuntimeReport(metadata.reportId) || existing.some(item => item.runtimeId === runtimeId)) {
      throw new DeviceConformanceError("invalid_report", "report ID or runtime on this trace already exists");
    }
    if (existing.some(item => item.targetDeviceId !== targetDeviceId)) {
      throw new DeviceConformanceError("invalid_report", "trace already belongs to a different device");
    }
    const runner = new DeviceConformanceRunner({ store });
    const terminal = await runner.runCase({ case: boundCase, replay }, executor);
    // buildReport includes every case on its store's trace. Only this case belongs
    // to the current runtime, even when PC and Mobile share the SQLite trace.
    const projection = new DeviceConformanceManager();
    projection.recordCase(terminal);
    const report = runner.manager.recordRuntimeReport(projection.buildReport(metadata));
    const events = store.listTraceEvents(trace.traceId).filter(event => event.trace.runtimeId === runtimeId);
    if (traceOutput !== undefined) writeJsonOutput(traceOutput, events);
    if (output === undefined) {
      await new Promise<void>((done, reject) => {
        process.stdout.write(JSON.stringify(report, null, 2) + "\n", error => error ? reject(error) : done());
      });
    } else {
      writeJsonOutput(output, report);
      console.log(JSON.stringify({
        kind: "process_conformance_completed",
        reportId: report.reportId,
        caseId: terminal.caseId,
        state: terminal.state,
        outcome: report.outcome,
        traceEventCount: events.length,
        output: resolve(output),
        ...(traceOutput === undefined ? {} : { traceOutput: resolve(traceOutput) }),
      }));
    }
    if (report.outcome !== "passed") process.exitCode = 1;
  } finally {
    store.close();
  }
}

async function ingestReport(databasePath: string, reportPath: string, tracePaths: readonly string[]): Promise<void> {
  const report = readJsonFile(reportPath, isDeviceConformanceReportV1, "runtime report");
  const store = new SqliteDeviceConformanceStore({ databasePath: databaseLocation(databasePath) });
  try {
    const manager = new DeviceConformanceManager({ store });
    let traceEventCount = 0;
    store.transaction(() => {
      manager.recordRuntimeReport(report);
      for (const tracePath of tracePaths) {
        const events = readTraceEvents(tracePath);
        for (const event of events) {
          if (event.trace.traceId !== report.trace.traceId) {
            throw new DeviceConformanceError("invalid_report", "trace event does not belong to the runtime report trace");
          }
          if (event.trace.deviceId !== undefined && event.trace.deviceId !== report.targetDeviceId) {
            throw new DeviceConformanceError("invalid_report", "trace event target does not match the runtime report");
          }
          manager.recordTraceEvent(event);
          traceEventCount += 1;
        }
      }
    });
    console.log(JSON.stringify({
      kind: "runtime_report_ingested",
      reportId: report.reportId,
      traceId: report.trace.traceId,
      runtimeId: report.runtimeId,
      targetDeviceId: report.targetDeviceId,
      traceEventCount,
    }));
  } finally {
    store.close();
  }
}

async function buildRelease(
  databasePath: string,
  traceId: string,
  releaseId: string,
  generatedAt: string,
  outputPath: string | undefined,
): Promise<void> {
  checkOutputPaths([databasePath], [outputPath]);
  const store = new SqliteDeviceConformanceStore({ databasePath: databaseLocation(databasePath) });
  try {
    const manager = new DeviceConformanceManager({ store });
    const reports = manager.listRuntimeReports(traceId);
    if (reports.length === 0) throw new DeviceConformanceError("not_found", `no runtime reports exist for trace: ${traceId}`);
    const first = reports[0]!;
    const aggregate = manager.buildStoredCrossRuntimeReport({
      reportId: `${releaseId}:cross-runtime`,
      generatedAt,
      trace: first.trace,
      targetDeviceId: first.targetDeviceId,
    });
    const release = manager.buildReleaseReport({ releaseId, generatedAt, report: aggregate });
    if (outputPath === undefined) process.stdout.write(JSON.stringify(release, null, 2) + "\n");
    else {
      const destination = resolve(outputPath);
      writeJsonOutput(destination, release);
      console.log(JSON.stringify({ kind: "release_built", releaseId, traceId, output: destination }));
    }
  } finally {
    store.close();
  }
}

function signRelease(inputPath: string, privateKeyPath: string, keyId: string, outputPath: string): void {
  const release = readJsonFile(inputPath, isDeviceConformanceReleaseReportV1, "release report");
  const privateKey = readEd25519Key(privateKeyPath, "private");
  const artifact = signDeviceConformanceReleaseV1(release, keyId, privateKey);
  writeJsonOutput(outputPath, artifact);
  console.log(JSON.stringify({ kind: "release_signed", releaseId: release.releaseId, signerKeyId: keyId, output: resolve(outputPath) }));
}

function verifyRelease(inputPath: string, publicKeyPath: string, keyId: string): void {
  const artifact = readJsonFile(inputPath, isDeviceConformanceSignedReleaseArtifactV1, "signed release artifact");
  const publicKey = readEd25519Key(publicKeyPath, "public");
  const verified = artifact.signerKeyId === keyId
    && verifyDeviceConformanceReleaseV1(artifact, candidate => candidate === keyId ? publicKey : undefined);
  if (!verified) throw new Error("release_signature_invalid");
  console.log(JSON.stringify({ kind: "release_verified", releaseId: artifact.release.releaseId, signerKeyId: artifact.signerKeyId, verified: true }));
}

function readEd25519Key(path: string, kind: "private" | "public") {
  const source = readFileSync(resolve(path), "utf8");
  try {
    const key = kind === "private" ? createPrivateKey(source) : createPublicKey(source);
    if (key.asymmetricKeyType !== "ed25519") throw new Error("wrong key type");
    return key;
  } catch {
    throw new Error(`release_${kind}_key_invalid`);
  }
}

function readTraceEvents(path: string): readonly DeviceTraceEventV1[] {
  const value = readJsonFile(path, isTraceEventList, "trace events");
  return value;
}

function readJsonFile<T>(path: string | undefined, guard: (value: unknown) => value is T, label: string): T {
  const file = requirePath(path, label);
  const source = readFileSync(resolve(file), "utf8");
  if (Buffer.byteLength(source, "utf8") > 16 * 1024 * 1024) throw new Error(`${label}_too_large`);
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new Error(`${label}_invalid_json`);
  }
  if (!guard(value)) throw new Error(`${label}_invalid`);
  return value;
}

function isTraceEventList(value: unknown): value is readonly DeviceTraceEventV1[] {
  return Array.isArray(value) && value.length <= 4096 && value.every(isDeviceTraceEventV1);
}

function requirePath(value: string | undefined, label: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${label}_required`);
  return value;
}

function requireText(value: string | undefined, label: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 512 || value.trim() !== value) {
    throw new Error(`${label}_invalid`);
  }
  return value;
}

function databaseLocation(value: string): string {
  return value === ":memory:" ? value : resolve(value);
}

function parseTimeout(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/u.test(value)) throw new Error("timeout-ms_invalid");
  const timeout = Number(value);
  if (!Number.isSafeInteger(timeout)) throw new Error("timeout-ms_invalid");
  return timeout;
}

function checkOutputPaths(inputs: (string | undefined)[], outputs: (string | undefined)[]): void {
  const reserved = inputs.filter((path): path is string => path !== undefined).map(path => resolve(path));
  for (const output of outputs) {
    if (output === undefined) continue;
    const destination = resolve(requirePath(output, "output"));
    const file = statSync(destination, { throwIfNoEntry: false });
    if (reserved.includes(destination) || (file && (!file.isFile() || reserved.some(path => {
      const input = statSync(path, { throwIfNoEntry: false });
      return input?.dev === file.dev && input.ino === file.ino;
    })))) throw new Error("output paths must be separate files distinct from the database and inputs");
    reserved.push(destination);
  }
}

function writeJsonOutput(path: string, value: unknown): void {
  const destination = resolve(path);
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, JSON.stringify(value, null, 2) + "\n", "utf8");
}
