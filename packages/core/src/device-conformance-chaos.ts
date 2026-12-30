import {
  type DeviceConformanceCaseKindV1,
  type DeviceConformanceCaseV1,
  type DeviceConformanceReportV1,
  type DeviceTraceCorrelationV1,
} from "@ling-stack/contracts";

import {
  DeviceConformanceRunner,
  type DeviceConformanceCaseExecutorV1,
  type DeviceConformanceRunInputV1,
} from "./device-conformance-runner.js";

/**
 * The deterministic interruption matrix used by simulator and native chaos
 * executors. It creates redacted planned cases only. The executor still owns
 * the socket/process/resource operation and must release its own handles when
 * the fault controller fires.
 */
export interface DeviceConformanceChaosPlanV1 {
  readonly trace: DeviceTraceCorrelationV1;
  readonly targetDeviceId: string;
  readonly protocol?: string;
  readonly dispatchId?: string;
  readonly operationDigest?: string;
  readonly casePrefix?: string;
}

export interface DeviceConformanceChaosRunInputV1 {
  readonly report: Omit<DeviceConformanceReportV1, "schemaVersion" | "cases" | "outcome">;
  readonly plan: DeviceConformanceChaosPlanV1;
}

export class DeviceConformanceChaosRunner {
  readonly #runner: DeviceConformanceRunner;

  constructor(options: { readonly runner?: DeviceConformanceRunner } = {}) {
    this.#runner = options.runner ?? new DeviceConformanceRunner();
  }

  get runner(): DeviceConformanceRunner { return this.#runner; }

  createCases(plan: DeviceConformanceChaosPlanV1): readonly DeviceConformanceCaseV1[] {
    validatePlan(plan);
    const prefix = plan.casePrefix?.trim() || "device-chaos";
    return [
      createFaultCase({ plan, prefix, suffix: "network-interruption", kind: "network_interruption", fault: "connection_drop", phase: "after_dispatch" }),
      createFaultCase({ plan, prefix, suffix: "process-restart", kind: "process_restart", fault: "process_exit", phase: "after_dispatch" }),
      createFaultCase({ plan, prefix, suffix: "resource-rollback", kind: "resource_rollback", fault: "activation_failure", phase: "after_verification" }),
      {
        schemaVersion: "1.0",
        caseId: `${prefix}:duplicate-dispatch`,
        kind: "duplicate_dispatch",
        state: "planned",
        trace: plan.trace,
        targetDeviceId: plan.targetDeviceId,
        ...(plan.protocol === undefined ? {} : { protocol: plan.protocol }),
        ...(plan.dispatchId === undefined ? {} : { dispatchId: plan.dispatchId }),
        ...(plan.operationDigest === undefined ? {} : { operationDigest: plan.operationDigest }),
        assertions: [],
        evidenceRefs: [],
      },
    ];
  }

  async run(
    input: DeviceConformanceChaosRunInputV1,
    executor: DeviceConformanceCaseExecutorV1,
  ): Promise<DeviceConformanceReportV1> {
    const cases = this.createCases(input.plan);
    const inputs: readonly DeviceConformanceRunInputV1[] = cases.map((item) => ({ case: item }));
    return this.#runner.runAll(inputs, executor, input.report);
  }
}

function createFaultCase(input: {
  readonly plan: DeviceConformanceChaosPlanV1;
  readonly prefix: string;
  readonly suffix: string;
  readonly kind: Extract<DeviceConformanceCaseKindV1, "network_interruption" | "process_restart" | "resource_rollback">;
  readonly fault: "connection_drop" | "process_exit" | "activation_failure";
  readonly phase: "before_dispatch" | "after_dispatch" | "before_verification" | "after_verification";
}): DeviceConformanceCaseV1 {
  return {
    schemaVersion: "1.0",
    caseId: `${input.prefix}:${input.suffix}`,
    kind: input.kind,
    state: "planned",
    trace: input.plan.trace,
    targetDeviceId: input.plan.targetDeviceId,
    ...(input.plan.protocol === undefined ? {} : { protocol: input.plan.protocol }),
    ...(input.plan.dispatchId === undefined ? {} : { dispatchId: input.plan.dispatchId }),
    ...(input.plan.operationDigest === undefined ? {} : { operationDigest: input.plan.operationDigest }),
    faultPlan: {
      schemaVersion: "1.0",
      faultId: `${input.prefix}:${input.suffix}:fault`,
      phase: input.phase,
      fault: input.fault,
    },
    assertions: [],
    evidenceRefs: [],
  };
}

function validatePlan(plan: DeviceConformanceChaosPlanV1): void {
  if (!plan || typeof plan !== "object" || !plan.trace || typeof plan.trace.traceId !== "string" || !plan.trace.traceId.trim()) {
    throw new TypeError("device chaos trace is required");
  }
  if (!plan.targetDeviceId.trim()) throw new TypeError("device chaos target is required");
  if (plan.casePrefix !== undefined && (!plan.casePrefix.trim() || plan.casePrefix.length > 96)) {
    throw new TypeError("device chaos case prefix is invalid");
  }
}
