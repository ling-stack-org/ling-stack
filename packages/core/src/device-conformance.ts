import {
  isDeviceConformanceCaseV1,
  isDeviceConformanceCrossRuntimeReportV1,
  isDeviceConformanceReleaseReportV1,
  isDeviceConformanceReportV1,
  isDeviceProtocolReplayRecordV1,
  isDeviceTraceEventV1,
  deriveDeviceConformanceOutcomeV1,
  type DeviceConformanceCaseV1,
  type DeviceConformanceCrossRuntimeReportV1,
  type DeviceConformanceReleaseReportV1,
  type DeviceConformanceReportV1,
  type DeviceProtocolReplayRecordV1,
  type DeviceTraceEventV1,
} from "@ling-stack/contracts";

export type DeviceConformanceErrorCode = "invalid_case" | "invalid_report" | "invalid_replay" | "invalid_dispatch" | "duplicate_dispatch" | "reconciliation_required" | "invalid_trace_event" | "trace_sequence_conflict" | "not_found";
export class DeviceConformanceError extends Error {
  constructor(readonly code: DeviceConformanceErrorCode, message: string) { super(message); this.name = "DeviceConformanceError"; }
}

export type DeviceDispatchObservation = { readonly dispatchId: string; readonly operationDigest: string; readonly outcome: "accepted" | "unknown" | "verified" | "failed"; readonly evidenceRefs: readonly string[] };
export type DeviceDispatchDecision = { readonly status: "accepted" | "duplicate" | "reconcile_required"; readonly observation: DeviceDispatchObservation };

export const isDeviceDispatchObservation = (value: DeviceDispatchObservation): boolean =>
  typeof value.dispatchId === "string" && value.dispatchId.length > 0
  && typeof value.operationDigest === "string" && value.operationDigest.length > 0
  && ["accepted", "unknown", "verified", "failed"].includes(value.outcome)
  && Array.isArray(value.evidenceRefs) && value.evidenceRefs.every(item => typeof item === "string" && item.length > 0);

export interface DeviceConformanceStore {
  readReplay(replayId: string): DeviceProtocolReplayRecordV1 | undefined;
  writeReplay(replay: DeviceProtocolReplayRecordV1): void;
  readCase(caseId: string): DeviceConformanceCaseV1 | undefined;
  writeCase(conformanceCase: DeviceConformanceCaseV1): void;
  listCases(traceId: string): readonly DeviceConformanceCaseV1[];
  readDispatch(dispatchId: string): DeviceDispatchObservation | undefined;
  writeDispatch(observation: DeviceDispatchObservation): void;
  readTraceEvent(eventId: string): DeviceTraceEventV1 | undefined;
  writeTraceEvent(event: DeviceTraceEventV1): void;
  listTraceEvents(traceId: string): readonly DeviceTraceEventV1[];
  readCrossRuntimeReport(reportId: string): DeviceConformanceCrossRuntimeReportV1 | undefined;
  writeCrossRuntimeReport(report: DeviceConformanceCrossRuntimeReportV1): void;
  listCrossRuntimeReports(traceId: string): readonly DeviceConformanceCrossRuntimeReportV1[];
  readRuntimeReport(reportId: string): DeviceConformanceReportV1 | undefined;
  writeRuntimeReport(report: DeviceConformanceReportV1): void;
  listRuntimeReports(traceId: string): readonly DeviceConformanceReportV1[];
  /** Commit a group of synchronous conformance writes atomically when supported. */
  transaction?<T>(operation: () => T): T;
}

export class InMemoryDeviceConformanceStore implements DeviceConformanceStore {
  readonly #cases = new Map<string, DeviceConformanceCaseV1>();
  readonly #replays = new Map<string, DeviceProtocolReplayRecordV1>();
  readonly #dispatches = new Map<string, DeviceDispatchObservation>();
  readonly #traceEvents = new Map<string, DeviceTraceEventV1>();
  readonly #crossRuntimeReports = new Map<string, DeviceConformanceCrossRuntimeReportV1>();
  readonly #runtimeReports = new Map<string, DeviceConformanceReportV1>();

  readReplay(replayId: string): DeviceProtocolReplayRecordV1 | undefined { return this.#replays.get(replayId); }
  writeReplay(replay: DeviceProtocolReplayRecordV1): void { this.#replays.set(replay.replayId, replay); }
  readCase(caseId: string): DeviceConformanceCaseV1 | undefined { return this.#cases.get(caseId); }
  writeCase(conformanceCase: DeviceConformanceCaseV1): void { this.#cases.set(conformanceCase.caseId, conformanceCase); }
  listCases(traceId: string): readonly DeviceConformanceCaseV1[] { return [...this.#cases.values()].filter(item => item.trace.traceId === traceId); }
  readDispatch(dispatchId: string): DeviceDispatchObservation | undefined { return this.#dispatches.get(dispatchId); }
  writeDispatch(observation: DeviceDispatchObservation): void { this.#dispatches.set(observation.dispatchId, observation); }
  readTraceEvent(eventId: string): DeviceTraceEventV1 | undefined { return this.#traceEvents.get(eventId); }
  writeTraceEvent(event: DeviceTraceEventV1): void { this.#traceEvents.set(event.eventId, event); }
  listTraceEvents(traceId: string): readonly DeviceTraceEventV1[] {
    return [...this.#traceEvents.values()]
      .filter(event => event.trace.traceId === traceId)
      .sort((left, right) => left.sequence - right.sequence || left.eventId.localeCompare(right.eventId));
  }

  readCrossRuntimeReport(reportId: string): DeviceConformanceCrossRuntimeReportV1 | undefined {
    return this.#crossRuntimeReports.get(reportId);
  }

  writeCrossRuntimeReport(report: DeviceConformanceCrossRuntimeReportV1): void {
    this.#crossRuntimeReports.set(report.reportId, report);
  }

  listCrossRuntimeReports(traceId: string): readonly DeviceConformanceCrossRuntimeReportV1[] {
    return [...this.#crossRuntimeReports.values()]
      .filter(report => report.trace.traceId === traceId)
      .sort((left, right) => left.generatedAt.localeCompare(right.generatedAt) || left.reportId.localeCompare(right.reportId));
  }

  readRuntimeReport(reportId: string): DeviceConformanceReportV1 | undefined { return this.#runtimeReports.get(reportId); }
  writeRuntimeReport(report: DeviceConformanceReportV1): void { this.#runtimeReports.set(report.reportId, report); }
  listRuntimeReports(traceId: string): readonly DeviceConformanceReportV1[] {
    return [...this.#runtimeReports.values()]
      .filter(report => report.trace.traceId === traceId)
      .sort((left, right) => left.runtimeId.localeCompare(right.runtimeId) || left.reportId.localeCompare(right.reportId));
  }
}

export interface DeviceConformanceManagerOptions {
  readonly store?: DeviceConformanceStore;
}

export class DeviceConformanceManager {
  readonly store: DeviceConformanceStore;

  constructor(options: DeviceConformanceManagerOptions = {}) {
    this.store = options.store ?? new InMemoryDeviceConformanceStore();
  }

  recordReplay(replay: DeviceProtocolReplayRecordV1): DeviceProtocolReplayRecordV1 {
    if (!isDeviceProtocolReplayRecordV1(replay)) throw new DeviceConformanceError("invalid_replay", "protocol replay is invalid");
    const existing = this.store.readReplay(replay.replayId);
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(replay)) throw new DeviceConformanceError("invalid_replay", `replay already exists: ${replay.replayId}`);
      return existing;
    }
    this.store.writeReplay(replay);
    return replay;
  }

  recordCase(conformanceCase: DeviceConformanceCaseV1): DeviceConformanceCaseV1 {
    if (!isDeviceConformanceCaseV1(conformanceCase)) throw new DeviceConformanceError("invalid_case", "conformance case is invalid");
    const existing = this.store.readCase(conformanceCase.caseId);
    if (existing && JSON.stringify(existing) !== JSON.stringify(conformanceCase)) throw new DeviceConformanceError("invalid_case", `case already exists: ${conformanceCase.caseId}`);
    this.store.writeCase(conformanceCase);
    return conformanceCase;
  }

  /** Apply one durable case lifecycle transition without allowing identity drift. */
  updateCase(conformanceCase: DeviceConformanceCaseV1): DeviceConformanceCaseV1 {
    if (!isDeviceConformanceCaseV1(conformanceCase)) throw new DeviceConformanceError("invalid_case", "conformance case is invalid");
    const existing = this.store.readCase(conformanceCase.caseId);
    if (!existing) throw new DeviceConformanceError("not_found", `conformance case is not registered: ${conformanceCase.caseId}`);
    if (existing.trace.traceId !== conformanceCase.trace.traceId || existing.kind !== conformanceCase.kind
      || existing.targetDeviceId !== conformanceCase.targetDeviceId || existing.replayId !== conformanceCase.replayId) {
      throw new DeviceConformanceError("invalid_case", `case identity changed: ${conformanceCase.caseId}`);
    }
    if (!isCaseTransitionAllowed(existing.state, conformanceCase.state)) {
      throw new DeviceConformanceError("invalid_case", `invalid conformance case transition: ${existing.state} -> ${conformanceCase.state}`);
    }
    this.store.writeCase(conformanceCase);
    return conformanceCase;
  }

  observeDispatch(observation: DeviceDispatchObservation): DeviceDispatchDecision {
    if (!isDeviceDispatchObservation(observation)) throw new DeviceConformanceError("invalid_dispatch", "dispatch observation is invalid");
    const prior = this.store.readDispatch(observation.dispatchId);
    if (!prior) { this.store.writeDispatch(observation); return { status: "accepted", observation }; }
    if (prior.operationDigest !== observation.operationDigest) return { status: "reconcile_required", observation: prior };
    if (prior.outcome === "unknown" && observation.outcome !== "unknown") { this.store.writeDispatch(observation); return { status: "accepted", observation }; }
    return { status: "duplicate", observation: prior };
  }

  recordTraceEvent(event: DeviceTraceEventV1): DeviceTraceEventV1 {
    if (!isDeviceTraceEventV1(event)) throw new DeviceConformanceError("invalid_trace_event", "device trace event is invalid");
    const existing = this.store.readTraceEvent(event.eventId);
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(event)) throw new DeviceConformanceError("invalid_trace_event", `trace event already exists: ${event.eventId}`);
      return existing;
    }
    const prior = this.store.listTraceEvents(event.trace.traceId).at(-1);
    if (!prior && event.sequence !== 0) {
      throw new DeviceConformanceError("trace_sequence_conflict", `trace sequence is not monotonic or contiguous for ${event.trace.traceId}`);
    }
    if (prior && event.sequence !== prior.sequence + 1) {
      throw new DeviceConformanceError("trace_sequence_conflict", `trace sequence is not monotonic or contiguous for ${event.trace.traceId}`);
    }
    this.store.writeTraceEvent(event);
    return event;
  }

  listTraceEvents(traceId: string): readonly DeviceTraceEventV1[] {
    return this.store.listTraceEvents(traceId);
  }

  getCase(caseId: string): DeviceConformanceCaseV1 {
    const item = this.store.readCase(caseId);
    if (!item) throw new DeviceConformanceError("not_found", `conformance case is not registered: ${caseId}`);
    return item;
  }

  buildReport(input: Omit<DeviceConformanceReportV1, "schemaVersion" | "cases" | "outcome">): DeviceConformanceReportV1 {
    const cases = [...this.store.listCases(input.trace.traceId)].sort((left, right) => left.caseId.localeCompare(right.caseId));
    const outcome = deriveDeviceConformanceOutcomeV1(cases);
    const report = { schemaVersion: "1.0" as const, ...input, cases, outcome };
    if (!isDeviceConformanceReportV1(report)) throw new DeviceConformanceError("invalid_report", "conformance report is invalid");
    return report;
  }

  recordCrossRuntimeReport(report: DeviceConformanceCrossRuntimeReportV1): DeviceConformanceCrossRuntimeReportV1 {
    if (!isDeviceConformanceCrossRuntimeReportV1(report)) {
      throw new DeviceConformanceError("invalid_report", "cross-runtime conformance report is invalid");
    }
    const existing = this.store.readCrossRuntimeReport(report.reportId);
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(report)) {
        throw new DeviceConformanceError("invalid_report", `cross-runtime report already exists: ${report.reportId}`);
      }
      return existing;
    }
    this.store.writeCrossRuntimeReport(report);
    return report;
  }

  /** Persist one native runtime report after validating its trace and target identity. */
  recordRuntimeReport(report: DeviceConformanceReportV1): DeviceConformanceReportV1 {
    if (!isDeviceConformanceReportV1(report)) throw new DeviceConformanceError("invalid_report", "runtime conformance report is invalid");
    if ((report.trace.runtimeId !== undefined && report.trace.runtimeId !== report.runtimeId)
      || (report.trace.deviceId !== undefined && report.trace.deviceId !== report.targetDeviceId)) {
      throw new DeviceConformanceError("invalid_report", "runtime report trace identity does not match its runtime or target");
    }
    const existing = this.store.readRuntimeReport(report.reportId);
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(report)) throw new DeviceConformanceError("invalid_report", `runtime report already exists: ${report.reportId}`);
      return existing;
    }
    this.store.writeRuntimeReport(report);
    return report;
  }

  listRuntimeReports(traceId: string): readonly DeviceConformanceReportV1[] {
    return this.store.listRuntimeReports(traceId);
  }

  /** Aggregate the reports projected by native runtimes, preserving each runtime report. */
  buildStoredCrossRuntimeReport(input: Omit<DeviceConformanceCrossRuntimeReportInputV1, "reports">): DeviceConformanceCrossRuntimeReportV1 {
    return this.buildAndRecordCrossRuntimeReport({ ...input, reports: this.store.listRuntimeReports(input.trace.traceId) });
  }

  /** Build a deterministic redacted release artifact from the persisted trace. */
  buildReleaseReport(input: DeviceConformanceReleaseReportManagerInputV1): DeviceConformanceReleaseReportV1 {
    return buildDeviceConformanceReleaseReport({
      releaseId: input.releaseId,
      generatedAt: input.generatedAt,
      report: input.report,
      traceEvents: this.store.listTraceEvents(input.report.trace.traceId),
    });
  }

  buildAndRecordCrossRuntimeReport(input: DeviceConformanceCrossRuntimeReportInputV1): DeviceConformanceCrossRuntimeReportV1 {
    return this.recordCrossRuntimeReport(buildDeviceConformanceCrossRuntimeReport(input));
  }

  listCrossRuntimeReports(traceId: string): readonly DeviceConformanceCrossRuntimeReportV1[] {
    return this.store.listCrossRuntimeReports(traceId);
  }
}

export type DeviceConformanceCrossRuntimeReportInputV1 = Omit<DeviceConformanceCrossRuntimeReportV1, "schemaVersion" | "reports" | "outcome"> & {
  readonly reports: readonly DeviceConformanceReportV1[];
};

/**
 * Aggregate independent runtime reports for one trace without flattening away
 * their runtime ownership. Sorting makes the serialized summary reproducible
 * when PC, Mobile, and Edge finish in different orders.
 */
export function buildDeviceConformanceCrossRuntimeReport(
  input: DeviceConformanceCrossRuntimeReportInputV1,
): DeviceConformanceCrossRuntimeReportV1 {
  if (!Array.isArray(input.reports) || input.reports.length === 0 || !input.reports.every(isDeviceConformanceReportV1)) {
    throw new DeviceConformanceError("invalid_report", "cross-runtime conformance reports are invalid or do not share a trace and target");
  }

  const reports = [...input.reports].sort((left, right) => left.runtimeId.localeCompare(right.runtimeId) || left.reportId.localeCompare(right.reportId));
  const outcome = reports.some(report => report.outcome === "unknown") ? "unknown"
    : reports.some(report => report.outcome === "failed") ? "failed"
      : reports.some(report => report.outcome === "partial") ? "partial" : "passed";
  const aggregate = { schemaVersion: "1.0" as const, reportId: input.reportId, generatedAt: input.generatedAt,
    trace: input.trace, targetDeviceId: input.targetDeviceId, reports, outcome };
  if (!isDeviceConformanceCrossRuntimeReportV1(aggregate)) {
    throw new DeviceConformanceError("invalid_report", "cross-runtime conformance report is invalid");
  }
  return aggregate;
}

export type DeviceConformanceReleaseReportInputV1 = Pick<DeviceConformanceReleaseReportV1, "releaseId" | "generatedAt"> & {
  readonly report: DeviceConformanceCrossRuntimeReportV1;
  readonly traceEvents: readonly DeviceTraceEventV1[];
};

export type DeviceConformanceReleaseReportManagerInputV1 = Pick<DeviceConformanceReleaseReportV1, "releaseId" | "generatedAt"> & {
  readonly report: DeviceConformanceCrossRuntimeReportV1;
};

/**
 * Build a release artifact without changing the runtime-owned reports or trace
 * records. Sorting is part of the serialization boundary, so independent
 * runtimes can finish in different orders and still produce the same artifact.
 */
export function buildDeviceConformanceReleaseReport(
  input: DeviceConformanceReleaseReportInputV1,
): DeviceConformanceReleaseReportV1 {
  if (!isDeviceConformanceCrossRuntimeReportV1(input.report) || !Array.isArray(input.traceEvents)) {
    throw new DeviceConformanceError("invalid_report", "release conformance input is invalid");
  }
  const traceEvents = [...input.traceEvents].sort((left, right) => left.sequence - right.sequence || left.eventId.localeCompare(right.eventId));
  const release = {
    schemaVersion: "1.0" as const,
    releaseId: input.releaseId,
    generatedAt: input.generatedAt,
    trace: input.report.trace,
    targetDeviceId: input.report.targetDeviceId,
    report: input.report,
    traceEvents,
    outcome: input.report.outcome,
  };
  if (!isDeviceConformanceReleaseReportV1(release)) {
    throw new DeviceConformanceError("invalid_report", "release conformance report is invalid");
  }
  return release;
}

function isCaseTransitionAllowed(from: DeviceConformanceCaseV1["state"], to: DeviceConformanceCaseV1["state"]): boolean {
  if (from === to) return true;
  if (from === "planned") return to === "running";
  if (from === "running") return to === "passed" || to === "failed" || to === "unknown";
  return false;
}
