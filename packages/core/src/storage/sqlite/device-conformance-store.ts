import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import {
  isDeviceConformanceCaseV1,
  isDeviceConformanceCrossRuntimeReportV1,
  isDeviceConformanceReportV1,
  isDeviceProtocolReplayRecordV1,
  isDeviceTraceEventV1,
  type DeviceConformanceCaseV1,
  type DeviceConformanceCrossRuntimeReportV1,
  type DeviceConformanceReportV1,
  type DeviceProtocolReplayRecordV1,
  type DeviceTraceEventV1,
} from "@ling-stack/contracts";

import {
  isDeviceDispatchObservation,
  type DeviceConformanceStore,
  type DeviceDispatchObservation,
} from "../../device-conformance.js";

export interface SqliteDeviceConformanceStoreOptions {
  readonly databasePath?: string;
  readonly database?: DatabaseSync;
}

export class SqliteDeviceConformanceStoreError extends Error {
  constructor(readonly code: "invalid_record" | "invalid_storage", message: string) {
    super(message);
    this.name = "SqliteDeviceConformanceStoreError";
  }
}

type Row = Record<string, SQLOutputValue>;

/** Durable backing for replay records, conformance cases, and dispatch fences. */
export class SqliteDeviceConformanceStore implements DeviceConformanceStore {
  readonly database: DatabaseSync;

  constructor(options: SqliteDeviceConformanceStoreOptions = {}) {
    if (options.database) {
      this.database = options.database;
    } else {
      const databasePath = options.databasePath ?? ":memory:";
      if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true });
      this.database = new DatabaseSync(databasePath);
    }
    this.database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS device_conformance_replays (
        replay_id TEXT PRIMARY KEY NOT NULL,
        target_device_id TEXT NOT NULL,
        captured_at TEXT NOT NULL,
        replay_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS device_conformance_cases (
        case_id TEXT PRIMARY KEY NOT NULL,
        trace_id TEXT NOT NULL,
        state TEXT NOT NULL,
        case_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_device_conformance_cases_trace ON device_conformance_cases(trace_id, case_id);
      CREATE TABLE IF NOT EXISTS device_conformance_dispatches (
        dispatch_id TEXT PRIMARY KEY NOT NULL,
        operation_digest TEXT NOT NULL,
        outcome TEXT NOT NULL,
        observation_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS device_trace_events (
        event_id TEXT PRIMARY KEY NOT NULL,
        trace_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        occurred_at TEXT NOT NULL,
        event_json TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_device_trace_events_sequence
        ON device_trace_events(trace_id, sequence);
      CREATE INDEX IF NOT EXISTS idx_device_trace_events_trace
        ON device_trace_events(trace_id, sequence, event_id);
      CREATE TABLE IF NOT EXISTS device_conformance_cross_runtime_reports (
        report_id TEXT PRIMARY KEY NOT NULL,
        trace_id TEXT NOT NULL,
        target_device_id TEXT NOT NULL,
        generated_at TEXT NOT NULL,
        report_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_device_conformance_cross_runtime_reports_trace
        ON device_conformance_cross_runtime_reports(trace_id, generated_at, report_id);
      CREATE TABLE IF NOT EXISTS device_conformance_runtime_reports (
        report_id TEXT PRIMARY KEY NOT NULL,
        trace_id TEXT NOT NULL,
        runtime_id TEXT NOT NULL,
        target_device_id TEXT NOT NULL,
        generated_at TEXT NOT NULL,
        report_json TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_device_conformance_runtime_reports_runtime_trace
        ON device_conformance_runtime_reports(trace_id, runtime_id);
      CREATE INDEX IF NOT EXISTS idx_device_conformance_runtime_reports_trace
        ON device_conformance_runtime_reports(trace_id, runtime_id, report_id);
    `);
  }

  readReplay(replayId: string): DeviceProtocolReplayRecordV1 | undefined {
    const row = this.database.prepare("SELECT replay_json FROM device_conformance_replays WHERE replay_id=?").get(replayId) as Row | undefined;
    return row ? parseReplay(row.replay_json) : undefined;
  }

  writeReplay(replay: DeviceProtocolReplayRecordV1): void {
    assertReplay(replay);
    this.database.prepare(`
      INSERT INTO device_conformance_replays(replay_id,target_device_id,captured_at,replay_json)
      VALUES(?,?,?,?)
      ON CONFLICT(replay_id) DO UPDATE SET
        target_device_id=excluded.target_device_id,
        captured_at=excluded.captured_at,
        replay_json=excluded.replay_json
    `).run(replay.replayId, replay.targetDeviceId, replay.capturedAt, JSON.stringify(replay));
  }

  readCase(caseId: string): DeviceConformanceCaseV1 | undefined {
    const row = this.database.prepare("SELECT case_json FROM device_conformance_cases WHERE case_id=?").get(caseId) as Row | undefined;
    return row ? parseCase(row.case_json) : undefined;
  }

  writeCase(conformanceCase: DeviceConformanceCaseV1): void {
    assertCase(conformanceCase);
    this.database.prepare(`
      INSERT INTO device_conformance_cases(case_id,trace_id,state,case_json)
      VALUES(?,?,?,?)
      ON CONFLICT(case_id) DO UPDATE SET
        trace_id=excluded.trace_id,
        state=excluded.state,
        case_json=excluded.case_json
    `).run(conformanceCase.caseId, conformanceCase.trace.traceId, conformanceCase.state, JSON.stringify(conformanceCase));
  }

  listCases(traceId: string): readonly DeviceConformanceCaseV1[] {
    return (this.database.prepare("SELECT case_json FROM device_conformance_cases WHERE trace_id=? ORDER BY case_id").all(traceId) as Row[])
      .map(row => parseCase(row.case_json));
  }

  readDispatch(dispatchId: string): DeviceDispatchObservation | undefined {
    const row = this.database.prepare("SELECT observation_json FROM device_conformance_dispatches WHERE dispatch_id=?").get(dispatchId) as Row | undefined;
    return row ? parseDispatch(row.observation_json) : undefined;
  }

  writeDispatch(observation: DeviceDispatchObservation): void {
    assertDispatch(observation);
    this.database.prepare(`
      INSERT INTO device_conformance_dispatches(dispatch_id,operation_digest,outcome,observation_json)
      VALUES(?,?,?,?)
      ON CONFLICT(dispatch_id) DO UPDATE SET
        operation_digest=excluded.operation_digest,
        outcome=excluded.outcome,
        observation_json=excluded.observation_json
    `).run(observation.dispatchId, observation.operationDigest, observation.outcome, JSON.stringify(observation));
  }

  readTraceEvent(eventId: string): DeviceTraceEventV1 | undefined {
    const row = this.database.prepare("SELECT event_json FROM device_trace_events WHERE event_id=?").get(eventId) as Row | undefined;
    return row ? parseTraceEvent(row.event_json) : undefined;
  }

  writeTraceEvent(event: DeviceTraceEventV1): void {
    assertTraceEvent(event);
    this.database.prepare(`
      INSERT INTO device_trace_events(event_id,trace_id,sequence,occurred_at,event_json)
      VALUES(?,?,?,?,?)
      ON CONFLICT(event_id) DO UPDATE SET
        trace_id=excluded.trace_id,
        sequence=excluded.sequence,
        occurred_at=excluded.occurred_at,
        event_json=excluded.event_json
    `).run(event.eventId, event.trace.traceId, event.sequence, event.occurredAt, JSON.stringify(event));
  }

  listTraceEvents(traceId: string): readonly DeviceTraceEventV1[] {
    return (this.database.prepare("SELECT event_json FROM device_trace_events WHERE trace_id=? ORDER BY sequence,event_id").all(traceId) as Row[])
      .map(row => parseTraceEvent(row.event_json));
  }

  readCrossRuntimeReport(reportId: string): DeviceConformanceCrossRuntimeReportV1 | undefined {
    const row = this.database.prepare("SELECT report_json FROM device_conformance_cross_runtime_reports WHERE report_id=?").get(reportId) as Row | undefined;
    return row ? parseCrossRuntimeReport(row.report_json) : undefined;
  }

  writeCrossRuntimeReport(report: DeviceConformanceCrossRuntimeReportV1): void {
    assertCrossRuntimeReport(report);
    this.database.prepare(`
      INSERT INTO device_conformance_cross_runtime_reports(report_id,trace_id,target_device_id,generated_at,report_json)
      VALUES(?,?,?,?,?)
      ON CONFLICT(report_id) DO UPDATE SET
        trace_id=excluded.trace_id,
        target_device_id=excluded.target_device_id,
        generated_at=excluded.generated_at,
        report_json=excluded.report_json
    `).run(report.reportId, report.trace.traceId, report.targetDeviceId, report.generatedAt, JSON.stringify(report));
  }

  listCrossRuntimeReports(traceId: string): readonly DeviceConformanceCrossRuntimeReportV1[] {
    return (this.database.prepare("SELECT report_json FROM device_conformance_cross_runtime_reports WHERE trace_id=? ORDER BY generated_at,report_id").all(traceId) as Row[])
      .map(row => parseCrossRuntimeReport(row.report_json));
  }

  readRuntimeReport(reportId: string): DeviceConformanceReportV1 | undefined {
    const row = this.database.prepare("SELECT report_json FROM device_conformance_runtime_reports WHERE report_id=?").get(reportId) as Row | undefined;
    return row ? parseRuntimeReport(row.report_json) : undefined;
  }

  writeRuntimeReport(report: DeviceConformanceReportV1): void {
    assertRuntimeReport(report);
    this.database.prepare(`
      INSERT INTO device_conformance_runtime_reports(report_id,trace_id,runtime_id,target_device_id,generated_at,report_json)
      VALUES(?,?,?,?,?,?)
      ON CONFLICT(report_id) DO UPDATE SET
        trace_id=excluded.trace_id,
        runtime_id=excluded.runtime_id,
        target_device_id=excluded.target_device_id,
        generated_at=excluded.generated_at,
        report_json=excluded.report_json
    `).run(report.reportId, report.trace.traceId, report.runtimeId, report.targetDeviceId, report.generatedAt, JSON.stringify(report));
  }

  listRuntimeReports(traceId: string): readonly DeviceConformanceReportV1[] {
    return (this.database.prepare("SELECT report_json FROM device_conformance_runtime_reports WHERE trace_id=? ORDER BY runtime_id,report_id").all(traceId) as Row[])
      .map(row => parseRuntimeReport(row.report_json));
  }

  transaction<T>(operation: () => T): T {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      try { this.database.exec("ROLLBACK"); } catch { /* Preserve the original conformance error. */ }
      throw error;
    }
  }

  close(): void {
    this.database.close();
  }
}

function assertReplay(value: DeviceProtocolReplayRecordV1): void {
  if (!isDeviceProtocolReplayRecordV1(value)) throw new SqliteDeviceConformanceStoreError("invalid_record", "protocol replay is invalid");
}

function assertCase(value: DeviceConformanceCaseV1): void {
  if (!isDeviceConformanceCaseV1(value)) throw new SqliteDeviceConformanceStoreError("invalid_record", "conformance case is invalid");
}

function assertDispatch(value: DeviceDispatchObservation): void {
  if (!isDeviceDispatchObservation(value)) throw new SqliteDeviceConformanceStoreError("invalid_record", "dispatch observation is invalid");
}

function assertTraceEvent(value: DeviceTraceEventV1): void {
  if (!isDeviceTraceEventV1(value)) throw new SqliteDeviceConformanceStoreError("invalid_record", "device trace event is invalid");
  if (value.redacted !== true) throw new SqliteDeviceConformanceStoreError("invalid_record", "device trace event must be redacted");
}

function assertCrossRuntimeReport(value: DeviceConformanceCrossRuntimeReportV1): void {
  if (!isDeviceConformanceCrossRuntimeReportV1(value)) throw new SqliteDeviceConformanceStoreError("invalid_record", "cross-runtime conformance report is invalid");
}

function assertRuntimeReport(value: DeviceConformanceReportV1): void {
  if (!isDeviceConformanceReportV1(value)) throw new SqliteDeviceConformanceStoreError("invalid_record", "runtime conformance report is invalid");
}

function parseReplay(raw: SQLOutputValue): DeviceProtocolReplayRecordV1 {
  const value = parseJson(raw, "protocol replay");
  assertReplay(value as DeviceProtocolReplayRecordV1);
  return value as DeviceProtocolReplayRecordV1;
}

function parseCase(raw: SQLOutputValue): DeviceConformanceCaseV1 {
  const value = parseJson(raw, "conformance case");
  assertCase(value as DeviceConformanceCaseV1);
  return value as DeviceConformanceCaseV1;
}

function parseDispatch(raw: SQLOutputValue): DeviceDispatchObservation {
  const value = parseJson(raw, "dispatch observation");
  assertDispatch(value as DeviceDispatchObservation);
  return value as DeviceDispatchObservation;
}

function parseTraceEvent(raw: SQLOutputValue): DeviceTraceEventV1 {
  const value = parseJson(raw, "device trace event");
  assertTraceEvent(value as DeviceTraceEventV1);
  return value as DeviceTraceEventV1;
}

function parseCrossRuntimeReport(raw: SQLOutputValue): DeviceConformanceCrossRuntimeReportV1 {
  const value = parseJson(raw, "cross-runtime conformance report");
  assertCrossRuntimeReport(value as DeviceConformanceCrossRuntimeReportV1);
  return value as DeviceConformanceCrossRuntimeReportV1;
}

function parseRuntimeReport(raw: SQLOutputValue): DeviceConformanceReportV1 {
  const value = parseJson(raw, "runtime conformance report");
  assertRuntimeReport(value as DeviceConformanceReportV1);
  return value as DeviceConformanceReportV1;
}

function parseJson(raw: SQLOutputValue, label: string): unknown {
  if (typeof raw !== "string") throw new SqliteDeviceConformanceStoreError("invalid_storage", `stored ${label} is not JSON`);
  try {
    return JSON.parse(raw);
  } catch {
    throw new SqliteDeviceConformanceStoreError("invalid_storage", `stored ${label} contains invalid JSON`);
  }
}
