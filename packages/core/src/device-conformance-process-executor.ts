import { isUtf8 } from "node:buffer";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

import {
  DEVICE_TRACE_EVENT_KINDS_V1,
  isDeviceConformanceAssertionV1,
  isDeviceConformanceCaseV1,
  isDeviceConformanceFaultPlanV1,
  isDeviceProtocolReplayRecordV1,
  type DeviceConformanceAssertionV1,
  type DeviceConformanceFaultPlanV1,
  type DeviceProtocolReplayRecordV1,
} from "@ling-stack/contracts";

import { DeviceConformanceFaultError } from "./device-conformance-faults.js";
import type {
  DeviceConformanceCaseExecutionInputV1,
  DeviceConformanceCaseExecutionResultV1,
  DeviceConformanceCaseExecutorV1,
  DeviceConformanceTraceInputV1,
} from "./device-conformance-runner.js";

const PROCESS_PROTOCOL = "ling.device.conformance.process.v1" as const;
// The CLI can supply a 16 MiB case and a 16 MiB replay plus the fault plan and envelope.
const MAX_REQUEST_BYTES = 32 * 1024 * 1024 + 64 * 1024;
const MAX_RESULT_BYTES = 256 * 1024;

export interface DeviceConformanceProcessExecutorOptionsV1 {
  readonly command: string;
  readonly args?: readonly string[];
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly timeoutMs?: number;
  readonly spawnProcess?: typeof spawn;
}

export interface DeviceConformanceProcessRequestV1 {
  readonly protocol: typeof PROCESS_PROTOCOL;
  readonly kind: "run_case";
  readonly case: DeviceConformanceCaseExecutionInputV1["case"];
  readonly replay?: DeviceProtocolReplayRecordV1;
  readonly faultPlan?: DeviceConformanceFaultPlanV1;
}

export class DeviceConformanceProcessExecutorError extends Error {
  readonly code: "invalid_config" | "process_failed" | "timeout" | "invalid_result";

  constructor(
    code: "invalid_config" | "process_failed" | "timeout" | "invalid_result",
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.code = code;
    this.name = "DeviceConformanceProcessExecutorError";
  }
}

/**
 * Executes a conformance case in an explicitly spawned JSONL child process.
 * The child owns device-specific work and returns only redacted assertions,
 * evidence references, and trace projections. The parent owns the process
 * boundary, timeout, and deterministic fault checkpoints.
 */
export class DeviceConformanceProcessExecutorV1 implements DeviceConformanceCaseExecutorV1 {
  readonly #options: DeviceConformanceProcessExecutorOptionsV1;
  readonly #spawnProcess: typeof spawn;

  constructor(options: DeviceConformanceProcessExecutorOptionsV1) {
    if (typeof options.command !== "string" || options.command.trim() === "") {
      throw new DeviceConformanceProcessExecutorError("invalid_config", "conformance process command is required");
    }
    const timeoutMs = options.timeoutMs ?? 30_000;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 300_000) {
      throw new DeviceConformanceProcessExecutorError("invalid_config", "conformance process timeout must be between 100 and 300000 milliseconds");
    }
    this.#options = { ...options, timeoutMs };
    this.#spawnProcess = options.spawnProcess ?? spawn;
  }

  async execute(input: DeviceConformanceCaseExecutionInputV1): Promise<DeviceConformanceCaseExecutionResultV1> {
    if (!isDeviceConformanceCaseV1(input.case)) {
      throw new DeviceConformanceProcessExecutorError("invalid_config", "conformance process case is invalid");
    }
    if (input.replay !== undefined && !isDeviceProtocolReplayRecordV1(input.replay)) {
      throw new DeviceConformanceProcessExecutorError("invalid_config", "conformance process replay is invalid");
    }
    if (input.faultPlan !== undefined && !isDeviceConformanceFaultPlanV1(input.faultPlan)) {
      throw new DeviceConformanceProcessExecutorError("invalid_config", "conformance process fault plan is invalid");
    }
    const request: DeviceConformanceProcessRequestV1 = {
      protocol: PROCESS_PROTOCOL,
      kind: "run_case",
      case: input.case,
      ...(input.replay === undefined ? {} : { replay: input.replay }),
      ...(input.faultPlan === undefined ? {} : { faultPlan: input.faultPlan }),
    };
    const line = JSON.stringify(request);
    if (Buffer.byteLength(line) > MAX_REQUEST_BYTES) {
      throw new DeviceConformanceProcessExecutorError("invalid_config", "conformance process request exceeds the JSONL size limit");
    }
    input.faultController.checkpoint("before_dispatch");

    let child: ChildProcessWithoutNullStreams;
    try {
      child = this.#spawnProcess(this.#options.command, [...(this.#options.args ?? [])], {
        cwd: this.#options.cwd,
        env: this.#options.env,
        stdio: ["pipe", "pipe", "pipe"],
      });
    } catch (error) {
      throw new DeviceConformanceProcessExecutorError("process_failed", "conformance process could not be started", { cause: error });
    }

    const output = await new Promise<Buffer>((resolve, reject) => {
      let failure: Error | undefined;
      const chunks: Buffer[] = [];
      let bytes = 0;
      let lineEnded = false;
      const timer = setTimeout(() => {
        fail(new DeviceConformanceProcessExecutorError("timeout", `conformance process did not finish ${input.case.caseId}`));
      }, this.#options.timeoutMs);

      // A child that ignores SIGTERM or leaves inherited pipes open must not
      // keep the runner alive after a timeout or an injected interruption.
      const fail = (error: unknown): void => {
        if (failure) return;
        failure = error instanceof DeviceConformanceProcessExecutorError || error instanceof DeviceConformanceFaultError
          ? error
          : new DeviceConformanceProcessExecutorError("process_failed", "conformance process exited or failed", { cause: error });
        if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
        child.stdin.destroy();
        child.stdout.destroy();
        child.stderr.destroy();
      };

      child.on("error", fail);
      child.stdin.on("error", fail);
      child.stdout.on("error", fail);
      child.stderr.on("error", fail);
      child.stderr.resume();
      child.stdout.on("data", (chunk: Buffer) => {
        if (failure) return;
        const newline = chunk.indexOf(0x0a);
        if (lineEnded || (newline !== -1 && newline !== chunk.length - 1)) {
          fail(new DeviceConformanceProcessExecutorError("invalid_result", "conformance process emitted multiple JSONL records"));
          return;
        }
        lineEnded = newline !== -1;
        const data = lineEnded ? chunk.subarray(0, newline) : chunk;
        if (data.length === 0) return;
        bytes += data.length;
        // Account for a CRLF terminator even if its bytes arrive separately.
        if (bytes > MAX_RESULT_BYTES && !(bytes === MAX_RESULT_BYTES + 1 && data.at(-1) === 0x0d)) {
          fail(new DeviceConformanceProcessExecutorError("invalid_result", "conformance process result exceeds the JSONL size limit"));
          return;
        }
        chunks.push(data);
      });
      // Only a clean exit with all pipes closed confirms the single result.
      child.once("close", (code, signal) => {
        clearTimeout(timer);
        if (failure) reject(failure);
        else if (code !== 0 || signal !== null || !child.stdin.writableFinished || bytes === 0) {
          reject(new DeviceConformanceProcessExecutorError(
            "process_failed",
            `conformance process failed or exited without a result (code=${code ?? "none"}, signal=${signal ?? "none"})`,
          ));
        } else resolve(Buffer.concat(chunks, bytes));
      });

      try {
        child.stdin.end(`${line}\n`, "utf8");
        input.faultController.checkpoint("after_dispatch");
      } catch (error) {
        fail(error);
      }
    });
    if (!isUtf8(output)) {
      throw new DeviceConformanceProcessExecutorError("invalid_result", "conformance process emitted invalid UTF-8");
    }
    const result = parseResult(output.toString("utf8"), input.case.caseId);
    input.faultController.checkpoint("before_verification");
    input.faultController.checkpoint("after_verification");
    return result;
  }
}

function parseResult(line: string, caseId: string): DeviceConformanceCaseExecutionResultV1 {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch (error) {
    throw new DeviceConformanceProcessExecutorError("invalid_result", "conformance process emitted invalid JSON", { cause: error });
  }
  if (!isRecord(value) || value.protocol !== PROCESS_PROTOCOL || value.kind !== "result"
    || value.caseId !== caseId || !Array.isArray(value.assertions)
    || value.assertions.length === 0 || value.assertions.length > 512 || !value.assertions.every(isDeviceConformanceAssertionV1)
    || !isStringArray(value.evidenceRefs)
    || (value.traceEvents !== undefined && (!Array.isArray(value.traceEvents) || !value.traceEvents.every(isTraceInput)))
    || (value.failureReason !== undefined && (!isBoundedString(value.failureReason, 2048) || value.assertions.every(item => item.passed)))) {
    throw new DeviceConformanceProcessExecutorError("invalid_result", "conformance process result is invalid");
  }
  return {
    assertions: value.assertions as readonly DeviceConformanceAssertionV1[],
    evidenceRefs: value.evidenceRefs,
    ...(value.traceEvents === undefined ? {} : { traceEvents: value.traceEvents as readonly DeviceConformanceTraceInputV1[] }),
    ...(value.failureReason === undefined ? {} : { failureReason: value.failureReason }),
  };
}

function isTraceInput(value: unknown): value is DeviceConformanceTraceInputV1 {
  if (!isRecord(value) || !isChoice(value.kind, DEVICE_TRACE_EVENT_KINDS_V1) || !isBoundedString(value.summary, 2048)) return false;
  return (value.refs === undefined || isStringArray(value.refs))
    && (value.attributes === undefined || (isRecord(value.attributes) && isJsonValue(value.attributes)));
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.length <= 256 && value.every(item => isBoundedString(item, 512));
}

function isBoundedString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

function isChoice<T extends string>(value: unknown, choices: readonly T[]): value is T {
  return typeof value === "string" && choices.includes(value as T);
}

function isJsonValue(value: unknown): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  return isRecord(value) && Object.values(value).every(isJsonValue);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
