import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface, type Interface } from "node:readline";
import { isDeepStrictEqual } from "node:util";

import {
  createEdgeRuntimeCaptureV1, isEdgeRuntimeCaptureRequestV1, isEdgeRuntimeOperationRequestV1,
  type EdgeRuntimeOperationRequestV1,
} from "@ling-stack/contracts";
import type { EdgeRuntimeBridgeCaptureExecutionV1, EdgeRuntimeBridgeExecutionV1, EdgeRuntimeBridgeExecutorV1 } from "./edge-runtime-executor.js";

export interface EdgeRuntimeProcessBridgeOptionsV1 {
  readonly command: string;
  readonly args?: readonly string[];
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly timeoutMs?: number;
  readonly spawnProcess?: typeof spawn;
}

export class EdgeRuntimeProcessBridgeError extends Error {
  readonly code: "invalid_config" | "process_failed" | "timeout" | "invalid_receipt";

  constructor(code: "invalid_config" | "process_failed" | "timeout" | "invalid_receipt", message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.name = "EdgeRuntimeProcessBridgeError";
  }
}

interface PendingRequest {
  readonly resolve: (value: EdgeRuntimeBridgeExecutionV1) => void;
  readonly reject: (reason?: unknown) => void;
  readonly cleanup: () => void;
}

interface PendingOperation {
  readonly input: EdgeRuntimeOperationRequestV1;
  readonly waiters: Set<PendingRequest>;
  cancelRequested: boolean;
}

/**
 * JSONL process boundary for a Linux or Edge target executor.
 *
 * The child receives one validated EdgeRuntimeOperationRequestV1 per line and
 * returns one bounded receipt per line. The parent retains the operation lease
 * semantics in EdgeRuntimeExecutor, so child exit or timeout remains uncertain.
 */
export class EdgeRuntimeProcessBridge implements EdgeRuntimeBridgeExecutorV1 {
  readonly #options: EdgeRuntimeProcessBridgeOptionsV1;
  readonly #spawnProcess: typeof spawn;
  readonly #pending = new Map<string, PendingOperation>();
  #child?: ChildProcessWithoutNullStreams;
  #readline?: Interface;
  #failure?: EdgeRuntimeProcessBridgeError;

  constructor(options: EdgeRuntimeProcessBridgeOptionsV1) {
    if (!options.command.trim()) throw new EdgeRuntimeProcessBridgeError("invalid_config", "edge process command is required");
    const timeoutMs = options.timeoutMs ?? 30_000;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 300_000) {
      throw new EdgeRuntimeProcessBridgeError("invalid_config", "edge process timeout must be between 100 and 300000 milliseconds");
    }
    this.#options = { ...options, timeoutMs };
    this.#spawnProcess = options.spawnProcess ?? spawn;
  }

  async execute(input: EdgeRuntimeOperationRequestV1, signal?: AbortSignal): Promise<EdgeRuntimeBridgeExecutionV1> {
    return this.send(input, signal);
  }

  async capture(input: EdgeRuntimeOperationRequestV1, signal?: AbortSignal): Promise<EdgeRuntimeBridgeCaptureExecutionV1> {
    if (input.kind !== "capture" || !isEdgeRuntimeCaptureRequestV1(input.payload) || !isEdgeRuntimeOperationRequestV1(input)) {
      throw new EdgeRuntimeProcessBridgeError("invalid_config", "edge process capture request is invalid");
    }
    const execution = await this.send(input, signal);
    return {
      ...execution,
      ...(execution.result === undefined ? {} : { capture: execution.result }),
    };
  }

  async cancel(input: EdgeRuntimeOperationRequestV1, signal?: AbortSignal): Promise<EdgeRuntimeBridgeExecutionV1> {
    return this.send(input, signal, true);
  }

  close(): void {
    this.failPending(new EdgeRuntimeProcessBridgeError("process_failed", "edge process bridge closed"));
    this.#readline?.close();
    this.#readline = undefined;
    this.#child?.kill();
    this.#child = undefined;
    this.#failure = undefined;
  }

  /**
   * Allow an owner that has recorded an uncertain receipt to start a fresh
   * child process. The previous in-flight operation must already have been
   * rejected, so reconnect never silently detaches a live waiter.
   */
  reconnect(): void {
    if (this.#pending.size > 0) {
      throw new EdgeRuntimeProcessBridgeError("process_failed", "edge process bridge cannot reconnect while an operation is in flight");
    }
    this.close();
  }

  private async send(input: EdgeRuntimeOperationRequestV1, signal?: AbortSignal, cancel = false): Promise<EdgeRuntimeBridgeExecutionV1> {
    if (signal?.aborted) throw new EdgeRuntimeProcessBridgeError("process_failed", "edge operation was cancelled before dispatch");
    const existing = this.#pending.get(input.operationId);
    if (existing && (!cancel || !isDeepStrictEqual(existing.input, input))) {
      throw new EdgeRuntimeProcessBridgeError("process_failed", `edge operation is already in flight: ${input.operationId}`);
    }
    const child = this.ensureChild();
    const operation = existing ?? { input, waiters: new Set<PendingRequest>(), cancelRequested: false };
    this.#pending.set(input.operationId, operation);
    return new Promise<EdgeRuntimeBridgeExecutionV1>((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new EdgeRuntimeProcessBridgeError("timeout", `edge process did not acknowledge ${input.operationId}`));
      }, this.#options.timeoutMs);
      const onAbort = (): void => {
        cleanup();
        reject(new EdgeRuntimeProcessBridgeError("process_failed", `edge operation was cancelled: ${input.operationId}`));
      };
      const cleanup = (): void => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        operation.waiters.delete(waiter);
        if (!operation.waiters.size) this.#pending.delete(input.operationId);
      };
      const waiter = { resolve, reject, cleanup };
      operation.waiters.add(waiter);
      signal?.addEventListener("abort", onAbort, { once: true });
      // V1 responses identify the operation, not the command. All callers share
      // its first receipt, including workers which send only the cancellation ACK.
      if (cancel && operation.cancelRequested) return;
      operation.cancelRequested = cancel;
      const request = cancel ? { ...input, kind: "cancel", payload: { operationId: input.operationId } } : input;
      try {
        child.stdin.write(`${JSON.stringify(request)}\n`, "utf8");
      } catch (error) {
        cleanup();
        reject(new EdgeRuntimeProcessBridgeError("process_failed", "edge process stdin failed", { cause: error }));
      }
    });
  }

  private ensureChild(): ChildProcessWithoutNullStreams {
    if (this.#failure) throw this.#failure;
    if (this.#child && !this.#child.killed) return this.#child;
    let child: ChildProcessWithoutNullStreams;
    try {
      child = this.#spawnProcess(this.#options.command, [...(this.#options.args ?? [])], {
        cwd: this.#options.cwd,
        env: this.#options.env,
        stdio: ["pipe", "pipe", "pipe"],
      });
    } catch (error) {
      throw new EdgeRuntimeProcessBridgeError("process_failed", "edge process could not be started", { cause: error });
    }
    this.#child = child;
    // The protocol is stdout-only. Drain stderr so a noisy native executor
    // cannot block its JSONL receipt channel on a full pipe.
    child.stderr.resume();
    this.#readline = createInterface({ input: child.stdout });
    this.#readline.on("line", line => {
      if (this.#child === child) this.handleLine(line);
    });
    const onError = (error: Error) => {
      if (this.#child === child) this.failProcess(error);
    };
    child.once("error", onError);
    child.stdin.on("error", onError);
    child.once("close", (code, signal) => {
      if (this.#child !== child) return;
      this.#child = undefined;
      this.#readline?.close();
      this.#readline = undefined;
      this.failProcess(new Error(`edge process exited before receipt (code=${code ?? "none"}, signal=${signal ?? "none"})`));
    });
    return child;
  }

  private handleLine(line: string): void {
    if (Buffer.byteLength(line, "utf8") > 64 * 1024) {
      this.failProcess(new EdgeRuntimeProcessBridgeError("invalid_receipt", "edge process receipt exceeds the JSONL size limit"));
      return;
    }
    let value: unknown;
    try { value = JSON.parse(line); }
    catch (error) {
      this.failProcess(new EdgeRuntimeProcessBridgeError("invalid_receipt", "edge process emitted invalid JSON", { cause: error }));
      return;
    }
    if (!isRecord(value) || typeof value.operationId !== "string") {
      this.failProcess(new EdgeRuntimeProcessBridgeError("invalid_receipt", "edge process receipt has no operation id"));
      return;
    }
    const operation = this.#pending.get(value.operationId);
    if (!operation) return;
    if (!isExecution(value, operation.input)) {
      this.rejectOperation(operation, new EdgeRuntimeProcessBridgeError("invalid_receipt", `edge process receipt is invalid: ${value.operationId}`));
      return;
    }
    const { operationId: _operationId, ...execution } = value;
    // A rejection while cancelling may refer to the stop request alone.
    const outcome = operation.cancelRequested && execution.status === "rejected"
      ? { ...execution, status: "uncertain" as const } : execution;
    for (const waiter of operation.waiters) {
      waiter.cleanup();
      waiter.resolve(outcome);
    }
  }

  private failProcess(cause: unknown): void {
    const failure = cause instanceof EdgeRuntimeProcessBridgeError
      ? cause
      : new EdgeRuntimeProcessBridgeError("process_failed", "edge process exited or failed", { cause });
    this.#failure = failure;
    this.failPending(failure);
  }

  private failPending(error: EdgeRuntimeProcessBridgeError): void {
    for (const operation of this.#pending.values()) this.rejectOperation(operation, error);
  }

  private rejectOperation(operation: PendingOperation, error: EdgeRuntimeProcessBridgeError): void {
    for (const waiter of operation.waiters) {
      waiter.cleanup();
      waiter.reject(error);
    }
  }
}

function isExecution(value: Record<string, unknown>, input: EdgeRuntimeOperationRequestV1): value is EdgeRuntimeBridgeExecutionV1 & { readonly operationId: string } {
  if (input.kind === "capture") {
    if (Object.keys(value).some(key => !["operationId", "status", "result", "errorCode", "redactedDetails"].includes(key))) return false;
    if (value.status === "completed") {
      if (value.errorCode !== undefined || !createEdgeRuntimeCaptureV1(input, value.result)) return false;
    } else if (value.result !== undefined) return false;
  }
  return (value.status === "completed" || value.status === "rejected" || value.status === "uncertain" || value.status === "cancelled")
    && (input.kind === "capture" || value.result === undefined || isJsonValue(value.result))
    && (value.errorCode === undefined || ["connection_failed", "device_offline", "service_unavailable", "target_changed"].includes(value.errorCode as string))
    && (value.redactedDetails === undefined || typeof value.redactedDetails === "string");
}

function isJsonValue(value: unknown): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (typeof value !== "object") return false;
  return Object.values(value as Record<string, unknown>).every(isJsonValue);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
