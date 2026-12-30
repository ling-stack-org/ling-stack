import {
  isDeviceConformanceCaseV1,
  isDeviceProtocolReplayRecordV1,
  type DeviceConformanceAssertionV1,
  type DeviceConformanceCaseV1,
  type DeviceConformanceCaseKindV1,
  type DeviceConformanceReportV1,
  type DeviceConformanceFaultPlanV1,
  type DeviceProtocolReplayRecordV1,
  type DeviceTraceEventKindV1,
} from "@ling-stack/contracts";

import {
  DeviceConformanceError,
  DeviceConformanceManager,
  type DeviceConformanceStore,
} from "./device-conformance.js";
import { DeviceConformanceFaultController, DeviceConformanceFaultError } from "./device-conformance-faults.js";

export interface DeviceConformanceCaseExecutionInputV1 {
  readonly case: DeviceConformanceCaseV1;
  readonly replay?: DeviceProtocolReplayRecordV1;
  readonly faultPlan?: DeviceConformanceFaultPlanV1;
  readonly faultController: DeviceConformanceFaultController;
}

export interface DeviceConformanceCaseExecutionResultV1 {
  readonly assertions: readonly DeviceConformanceAssertionV1[];
  readonly evidenceRefs: readonly string[];
  readonly traceEvents?: readonly DeviceConformanceTraceInputV1[];
  readonly failureReason?: string;
}

export interface DeviceConformanceTraceInputV1 {
  readonly kind: DeviceTraceEventKindV1;
  readonly summary: string;
  readonly refs?: readonly string[];
  readonly attributes?: Readonly<Record<string, import("@ling-stack/contracts").JsonValue>>;
}

export interface DeviceConformanceCaseExecutorV1 {
  execute(input: DeviceConformanceCaseExecutionInputV1): Promise<DeviceConformanceCaseExecutionResultV1>;
}

export interface DeviceConformanceRunnerOptionsV1 {
  readonly now?: () => string;
  readonly manager?: DeviceConformanceManager;
  readonly store?: DeviceConformanceStore;
}

export interface DeviceConformanceRunInputV1 {
  readonly case: DeviceConformanceCaseV1;
  readonly replay?: DeviceProtocolReplayRecordV1;
}

/**
 * Runs one or more deterministic device conformance cases through the durable
 * redacted trace and case contracts. The executor owns the native, simulator,
 * replay, or hardware-in-loop operation; this runner owns lifecycle and
 * reproducible evidence boundaries.
 */
export class DeviceConformanceRunner {
  readonly #now: () => string;
  readonly manager: DeviceConformanceManager;

  constructor(options: DeviceConformanceRunnerOptionsV1 = {}) {
    this.#now = options.now ?? (() => new Date().toISOString());
    this.manager = options.manager ?? new DeviceConformanceManager({ store: options.store });
  }

  async runCase(input: DeviceConformanceRunInputV1, executor: DeviceConformanceCaseExecutorV1): Promise<DeviceConformanceCaseV1> {
    const planned = input.case;
    if (!isDeviceConformanceCaseV1(planned) || planned.state !== "planned") {
      throw new DeviceConformanceError("invalid_case", "conformance runner requires a planned case");
    }
    if (planned.kind === "protocol_replay" && !input.replay) {
      throw new DeviceConformanceError("invalid_replay", "protocol replay case requires a replay record");
    }
    if (input.replay && !isDeviceProtocolReplayRecordV1(input.replay)) {
      throw new DeviceConformanceError("invalid_replay", "protocol replay record is invalid");
    }
    if (input.replay && input.replay.replayId !== planned.replayId) {
      throw new DeviceConformanceError("invalid_replay", "replay record does not match the case");
    }
    if (input.replay && (input.replay.trace.traceId !== planned.trace.traceId
      || (planned.targetDeviceId !== undefined && input.replay.targetDeviceId !== planned.targetDeviceId)
      || (planned.protocol !== undefined && input.replay.protocol !== planned.protocol))) {
      throw new DeviceConformanceError("invalid_replay", "replay record trace, target, or protocol does not match the case");
    }
    if (input.replay) this.manager.recordReplay(input.replay);
    this.manager.recordCase(planned);
    const startedAt = this.#now();
    const running: DeviceConformanceCaseV1 = { ...planned, state: "running", startedAt };
    this.manager.updateCase(running);
    this.appendTrace(running, "runtime_call", `conformance case started: ${running.kind}`, [running.caseId]);

    try {
      const faultController = new DeviceConformanceFaultController(running.faultPlan);
      const result = await executor.execute({
        case: running,
        replay: input.replay,
        faultPlan: running.faultPlan,
        faultController,
      });
      validateExecutionResult(result, running.kind);
      const assertions = [...result.assertions];
      const passed = assertions.length > 0 && assertions.every(assertion => assertion.passed);
      const finishedAt = this.#now();
      const terminal: DeviceConformanceCaseV1 = {
        ...running,
        state: passed ? "passed" : "failed",
        assertions,
        evidenceRefs: uniqueRefs([...running.evidenceRefs, ...result.evidenceRefs]),
        finishedAt,
        ...(passed || result.failureReason === undefined ? {} : { failureReason: result.failureReason }),
      };
      for (const event of result.traceEvents ?? []) {
        this.appendTrace(terminal, event.kind, event.summary, event.refs ?? [], event.attributes ?? {});
      }
      this.appendTrace(terminal, "verification", `conformance case ${terminal.state}: ${terminal.caseId}`, terminal.evidenceRefs);
      this.manager.updateCase(terminal);
      return terminal;
    } catch (error) {
      const failedAt = this.#now();
      const terminal: DeviceConformanceCaseV1 = {
        ...running,
        state: "unknown",
        finishedAt: failedAt,
        failureReason: boundedReason(error),
      };
      if (error instanceof DeviceConformanceFaultError) {
        this.appendTrace(terminal, "runtime_call", `conformance fault injected: ${error.plan.fault}`, [error.plan.faultId], {
          faultId: error.plan.faultId,
          fault: error.plan.fault,
          phase: error.plan.phase,
        });
      }
      this.appendTrace(terminal, "reconciliation", `conformance case requires reconciliation: ${terminal.caseId}`, terminal.evidenceRefs, {
        outcome: "unknown",
      });
      this.manager.updateCase(terminal);
      return terminal;
    }
  }

  async runAll(
    inputs: readonly DeviceConformanceRunInputV1[],
    executor: DeviceConformanceCaseExecutorV1,
    report: Omit<DeviceConformanceReportV1, "schemaVersion" | "cases" | "outcome">,
  ): Promise<DeviceConformanceReportV1> {
    for (const input of inputs) await this.runCase(input, executor);
    return this.manager.buildReport(report);
  }

  private appendTrace(
    conformanceCase: DeviceConformanceCaseV1,
    kind: DeviceTraceEventKindV1,
    summary: string,
    refs: readonly string[],
    attributes: Readonly<Record<string, import("@ling-stack/contracts").JsonValue>> = {},
  ): void {
    const previous = this.manager.listTraceEvents(conformanceCase.trace.traceId);
    this.manager.recordTraceEvent({
      schemaVersion: "1.0",
      eventId: `${conformanceCase.caseId}:trace:${previous.length + 1}`,
      trace: conformanceCase.trace,
      sequence: previous.length,
      kind,
      occurredAt: this.#now(),
      summary,
      refs: uniqueRefs(refs),
      attributes,
      redacted: true,
    });
  }
}

function validateExecutionResult(result: DeviceConformanceCaseExecutionResultV1, kind: DeviceConformanceCaseKindV1): void {
  if (!result || !Array.isArray(result.assertions) || result.assertions.length === 0) {
    throw new DeviceConformanceError("invalid_case", `executor returned no assertions for ${kind}`);
  }
  if (!result.assertions.every(assertion => typeof assertion === "object" && assertion !== null)) {
    throw new DeviceConformanceError("invalid_case", "executor assertions are invalid");
  }
  if (!Array.isArray(result.evidenceRefs) || result.evidenceRefs.some(ref => typeof ref !== "string" || ref.length === 0)) {
    throw new DeviceConformanceError("invalid_case", "executor evidence references are invalid");
  }
}

function uniqueRefs(refs: readonly string[]): string[] {
  return [...new Set(refs)].filter(ref => ref.length > 0 && ref.length <= 512);
}

function boundedReason(error: unknown): string {
  const reason = error instanceof Error ? error.message : String(error);
  return reason.length > 2048 ? reason.slice(0, 2048) : reason;
}
