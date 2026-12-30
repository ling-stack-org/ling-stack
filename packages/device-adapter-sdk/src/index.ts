import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import {
  isAdapterManifestV1,
  isCapabilityDescriptorV1,
  isDeviceActionRequestV1,
  isDeviceActionResultV1,
  isDeviceCapabilitySnapshotV1,
  isDeviceObservationV1,
  isDeviceProfileV1,
  isDeviceVerificationResultV1,
  isDeviceTargetRecoveryTimerLeaseV1,
  isDeviceTargetRecoveryTimerV1,
  type AdapterManifestV1,
  type CapabilityDescriptorV1,
  type DeviceActionRequestV1,
  type DeviceActionResultV1,
  type DeviceCapabilitySnapshotV1,
  type DeviceObservationV1,
  type DeviceProfileV1,
  type DeviceVerificationResultV1,
  type DeviceTargetRecoveryTimerLeaseV1,
  type DeviceTargetRecoveryTimerV1,
} from "@ling-stack/contracts";

export type {
  AdapterManifestV1,
  CapabilityDescriptorV1,
  DeviceActionRequestV1,
  DeviceActionResultV1,
  DeviceCapabilitySnapshotV1,
  DeviceObservationV1,
  DeviceProfileV1,
  DeviceVerificationResultV1,
  DeviceTargetRecoveryTimerLeaseV1,
  DeviceTargetRecoveryTimerV1,
} from "@ling-stack/contracts";

export const DEVICE_ADAPTER_PROTOCOL_V1 = "ling.device.adapter" as const;
export const DEVICE_ADAPTER_PROTOCOL_VERSION_V1 = 1 as const;
export const DEVICE_ADAPTER_DEFAULT_MAX_LINE_BYTES = 64 * 1024;
export const DEVICE_ADAPTER_DEFAULT_TIMEOUT_MS = 30_000;

export type ExternalDeviceAdapterOperationV1 =
  | "health"
  | "discover"
  | "getProfile"
  | "getCapabilities"
  | "observe"
  | "execute"
  | "verify"
  | "readbackAfterReconnect"
  | "armTargetRecoveryTimer"
  | "readTargetRecoveryTimer"
  | "cancel"
  | "disconnect";

export interface ExternalDeviceAdapterPayloadMapV1 {
  readonly health: Record<string, never>;
  readonly discover: { readonly connectionRef: string; readonly ownerId: string };
  readonly getProfile: { readonly deviceId: string };
  readonly getCapabilities: {
    readonly profile: DeviceProfileV1;
    readonly connectionRevision: string;
  };
  readonly observe: { readonly profile: DeviceProfileV1 };
  readonly execute: {
    readonly profile: DeviceProfileV1;
    readonly capability: CapabilityDescriptorV1;
    readonly request: DeviceActionRequestV1;
  };
  readonly verify: {
    readonly profile: DeviceProfileV1;
    readonly capability: CapabilityDescriptorV1;
    readonly request: DeviceActionRequestV1;
    readonly action: DeviceActionResultV1;
  };
  readonly readbackAfterReconnect: {
    readonly profile: DeviceProfileV1;
    readonly request: DeviceActionRequestV1;
  };
  readonly armTargetRecoveryTimer: {
    readonly profile: DeviceProfileV1;
    readonly capability: CapabilityDescriptorV1;
    readonly request: DeviceActionRequestV1;
    readonly timer: DeviceTargetRecoveryTimerV1;
    readonly requestDigest: string;
    readonly connectionRevision: string;
  };
  readonly readTargetRecoveryTimer: {
    readonly profile: DeviceProfileV1;
    readonly lease: DeviceTargetRecoveryTimerLeaseV1;
  };
  readonly cancel: { readonly requestId: string };
  readonly disconnect: Record<string, never>;
}

export interface ExternalDeviceAdapterResultMapV1 {
  readonly health: AdapterManifestV1;
  readonly discover: DeviceProfileV1;
  readonly getProfile: DeviceProfileV1;
  readonly getCapabilities: DeviceCapabilitySnapshotV1;
  readonly observe: DeviceObservationV1;
  readonly execute: DeviceActionResultV1;
  readonly verify: DeviceVerificationResultV1;
  readonly readbackAfterReconnect: { readonly observation: DeviceObservationV1; readonly matches: boolean };
  readonly armTargetRecoveryTimer: DeviceTargetRecoveryTimerLeaseV1;
  readonly readTargetRecoveryTimer: ExternalDeviceTargetRecoveryTimerObservationV1;
  readonly cancel: { readonly cancelled: boolean };
  readonly disconnect: { readonly disconnected: boolean };
}

export interface ExternalDeviceTargetRecoveryTimerObservationV1 {
  readonly status: "armed" | "fired";
  readonly evidenceRefs: readonly string[];
}

export type ExternalDeviceAdapterRequestV1<K extends ExternalDeviceAdapterOperationV1 = ExternalDeviceAdapterOperationV1> = {
  readonly protocol: typeof DEVICE_ADAPTER_PROTOCOL_V1;
  readonly protocolVersion: typeof DEVICE_ADAPTER_PROTOCOL_VERSION_V1;
  readonly requestId: string;
  readonly operation: K;
  readonly payload: ExternalDeviceAdapterPayloadMapV1[K];
};

export interface ExternalDeviceAdapterSuccessV1<K extends ExternalDeviceAdapterOperationV1 = ExternalDeviceAdapterOperationV1> {
  readonly protocol: typeof DEVICE_ADAPTER_PROTOCOL_V1;
  readonly protocolVersion: typeof DEVICE_ADAPTER_PROTOCOL_VERSION_V1;
  readonly requestId: string;
  readonly ok: true;
  readonly result: ExternalDeviceAdapterResultMapV1[K];
}

export interface ExternalDeviceAdapterFailureV1 {
  readonly protocol: typeof DEVICE_ADAPTER_PROTOCOL_V1;
  readonly protocolVersion: typeof DEVICE_ADAPTER_PROTOCOL_VERSION_V1;
  readonly requestId: string;
  readonly ok: false;
  readonly error: {
    readonly code: string;
    readonly message: string;
  };
}

export type ExternalDeviceAdapterResponseV1<K extends ExternalDeviceAdapterOperationV1 = ExternalDeviceAdapterOperationV1> =
  | ExternalDeviceAdapterSuccessV1<K>
  | ExternalDeviceAdapterFailureV1;

export interface ExternalDeviceAdapterProcessOptionsV1 {
  /** Executable path. It is passed to spawn with shell=false and never parsed as a shell command. */
  readonly command: string;
  readonly args?: readonly string[];
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly manifest: AdapterManifestV1;
  readonly timeoutMs?: number;
  readonly maxLineBytes?: number;
  readonly spawnProcess?: typeof spawn;
}

export class ExternalDeviceAdapterError extends Error {
  readonly code: "invalid_config" | "process_unavailable" | "protocol_error" | "timeout" | "aborted" | "duplicate_request" | "remote_error";
  readonly requestId?: string;

  constructor(
    code: ExternalDeviceAdapterError["code"],
    message: string,
    options?: { readonly cause?: unknown; readonly requestId?: string },
  ) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "ExternalDeviceAdapterError";
    this.code = code;
    this.requestId = options?.requestId;
  }
}

interface PendingRequest {
  readonly request: ExternalDeviceAdapterRequestV1;
  readonly resolve: (value: unknown) => void;
  readonly reject: (reason?: unknown) => void;
  readonly timer: ReturnType<typeof setTimeout>;
  readonly abortCleanup: () => void;
}

interface ProcessResponseRecord {
  readonly protocol?: unknown;
  readonly protocolVersion?: unknown;
  readonly requestId?: unknown;
  readonly ok?: unknown;
  readonly result?: unknown;
  readonly error?: unknown;
  readonly [key: string]: unknown;
}

/**
 * Process-isolated adapter bridge. The child speaks one request and one
 * response per JSONL line. This class deliberately owns no SQLite, UI, or
 * runner state, so an adapter can be shipped as a separate package/process.
 */
export class ExternalDeviceAdapterProcessBridge {
  readonly manifest: AdapterManifestV1;
  readonly #options: Required<Pick<ExternalDeviceAdapterProcessOptionsV1, "timeoutMs" | "maxLineBytes">> & ExternalDeviceAdapterProcessOptionsV1;
  readonly #spawnProcess: typeof spawn;
  readonly #pending = new Map<string, PendingRequest>();
  readonly #seenRequests = new Map<string, string>();
  #child?: ChildProcessWithoutNullStreams;
  #stdoutBuffer = Buffer.alloc(0);
  #state: "new" | "running" | "failed" | "closed" = "new";
  #failure?: ExternalDeviceAdapterError;

  constructor(options: ExternalDeviceAdapterProcessOptionsV1) {
    if (!options.command.trim() || options.command.includes("\0")) {
      throw new ExternalDeviceAdapterError("invalid_config", "adapter process command must be a non-empty executable path");
    }
    if (!isAdapterManifestV1(options.manifest)) {
      throw new ExternalDeviceAdapterError("invalid_config", "adapter process manifest is invalid");
    }
    const timeoutMs = options.timeoutMs ?? DEVICE_ADAPTER_DEFAULT_TIMEOUT_MS;
    const maxLineBytes = options.maxLineBytes ?? DEVICE_ADAPTER_DEFAULT_MAX_LINE_BYTES;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 300_000) {
      throw new ExternalDeviceAdapterError("invalid_config", "adapter process timeout must be between 100 and 300000 milliseconds");
    }
    if (!Number.isSafeInteger(maxLineBytes) || maxLineBytes < 1024 || maxLineBytes > 4 * 1024 * 1024) {
      throw new ExternalDeviceAdapterError("invalid_config", "adapter process line limit must be between 1024 and 4194304 bytes");
    }
    if (options.args?.some(arg => typeof arg !== "string" || arg.includes("\0"))) {
      throw new ExternalDeviceAdapterError("invalid_config", "adapter process args must be NUL-free strings");
    }
    this.manifest = options.manifest;
    this.#options = { ...options, timeoutMs, maxLineBytes };
    this.#spawnProcess = options.spawnProcess ?? spawn;
  }

  async health(signal?: AbortSignal): Promise<AdapterManifestV1> {
    const result = await this.dispatch(this.request("health", {}), signal);
    if (!isDeepStrictEqual(result, this.manifest)) {
      this.failProcess(new ExternalDeviceAdapterError("protocol_error", "adapter health manifest differs from the configured manifest"));
      throw this.#failure;
    }
    return result;
  }

  async discover(input: { readonly connectionRef: string; readonly ownerId: string; readonly signal?: AbortSignal }): Promise<DeviceProfileV1> {
    return this.dispatch(this.request("discover", { connectionRef: input.connectionRef, ownerId: input.ownerId }), input.signal) as Promise<DeviceProfileV1>;
  }

  async getProfile(input: { readonly deviceId: string; readonly signal?: AbortSignal }): Promise<DeviceProfileV1> {
    return this.dispatch(this.request("getProfile", { deviceId: input.deviceId }), input.signal) as Promise<DeviceProfileV1>;
  }

  async getCapabilities(input: { readonly profile: DeviceProfileV1; readonly connectionRevision: string; readonly signal?: AbortSignal }): Promise<DeviceCapabilitySnapshotV1> {
    return this.dispatch(this.request("getCapabilities", {
      profile: input.profile,
      connectionRevision: input.connectionRevision,
    }), input.signal) as Promise<DeviceCapabilitySnapshotV1>;
  }

  async observe(input: { readonly profile: DeviceProfileV1; readonly signal?: AbortSignal }): Promise<DeviceObservationV1> {
    return this.dispatch(this.request("observe", { profile: input.profile }), input.signal) as Promise<DeviceObservationV1>;
  }

  async execute(input: {
    readonly profile: DeviceProfileV1;
    readonly capability: CapabilityDescriptorV1;
    readonly request: DeviceActionRequestV1;
    readonly signal?: AbortSignal;
  }): Promise<DeviceActionResultV1> {
    return this.dispatch(this.request("execute", {
      profile: input.profile,
      capability: input.capability,
      request: input.request,
    }), input.signal) as Promise<DeviceActionResultV1>;
  }

  async verify(input: {
    readonly profile: DeviceProfileV1;
    readonly capability: CapabilityDescriptorV1;
    readonly request: DeviceActionRequestV1;
    readonly action: DeviceActionResultV1;
    readonly signal?: AbortSignal;
  }): Promise<DeviceVerificationResultV1> {
    return this.dispatch(this.request("verify", {
      profile: input.profile,
      capability: input.capability,
      request: input.request,
      action: input.action,
    }), input.signal) as Promise<DeviceVerificationResultV1>;
  }

  async readbackAfterReconnect(input: {
    readonly profile: DeviceProfileV1;
    readonly request: DeviceActionRequestV1;
    readonly signal: AbortSignal;
    readonly beforeSend: () => void;
  }): Promise<{ readonly observation: DeviceObservationV1; readonly matches: boolean }> {
    input.beforeSend();
    return this.dispatch(this.request("readbackAfterReconnect", {
      profile: input.profile,
      request: input.request,
    }), input.signal) as Promise<{ readonly observation: DeviceObservationV1; readonly matches: boolean }>;
  }

  async armTargetRecoveryTimer(input: {
    readonly profile: DeviceProfileV1;
    readonly capability: CapabilityDescriptorV1;
    readonly request: DeviceActionRequestV1;
    readonly timer: DeviceTargetRecoveryTimerV1;
    readonly requestDigest: string;
    readonly connectionRevision: string;
    readonly signal?: AbortSignal;
  }): Promise<DeviceTargetRecoveryTimerLeaseV1> {
    return this.dispatch(this.request("armTargetRecoveryTimer", {
      profile: input.profile,
      capability: input.capability,
      request: input.request,
      timer: input.timer,
      requestDigest: input.requestDigest,
      connectionRevision: input.connectionRevision,
    }), input.signal) as Promise<DeviceTargetRecoveryTimerLeaseV1>;
  }

  async readTargetRecoveryTimer(input: {
    readonly profile: DeviceProfileV1;
    readonly lease: DeviceTargetRecoveryTimerLeaseV1;
    readonly signal?: AbortSignal;
  }): Promise<ExternalDeviceTargetRecoveryTimerObservationV1> {
    return this.dispatch(this.request("readTargetRecoveryTimer", {
      profile: input.profile,
      lease: input.lease,
    }), input.signal) as Promise<ExternalDeviceTargetRecoveryTimerObservationV1>;
  }

  async cancel(requestId: string, signal?: AbortSignal): Promise<{ readonly cancelled: boolean }> {
    return this.dispatch(this.request("cancel", { requestId }), signal) as Promise<{ readonly cancelled: boolean }>;
  }

  async disconnect(signal?: AbortSignal): Promise<{ readonly disconnected: boolean }> {
    try {
      return await this.dispatch(this.request("disconnect", {}), signal) as { readonly disconnected: boolean };
    } finally {
      this.close();
    }
  }

  /** Send a typed request with a caller-supplied id for protocol-level integrations and tests. */
  dispatch<K extends ExternalDeviceAdapterOperationV1>(
    request: ExternalDeviceAdapterRequestV1<K>,
    signal?: AbortSignal,
  ): Promise<ExternalDeviceAdapterResultMapV1[K]> {
    let line: string;
    try { line = JSON.stringify(request); }
    catch (error) { throw new ExternalDeviceAdapterError("protocol_error", "adapter request is not JSON serializable", { cause: error }); }
    const candidateRequestId = isRecord(request) && typeof request.requestId === "string" ? request.requestId : undefined;
    const previous = candidateRequestId === undefined ? undefined : this.#seenRequests.get(candidateRequestId);
    if (previous !== undefined) {
      if (previous !== line) {
        throw new ExternalDeviceAdapterError("duplicate_request", "request id was reused with a different payload", { requestId: candidateRequestId });
      }
      throw new ExternalDeviceAdapterError("duplicate_request", "request id was already dispatched and cannot be replayed", { requestId: candidateRequestId });
    }
    this.assertRequest(request);
    if (signal?.aborted) {
      throw new ExternalDeviceAdapterError("aborted", "adapter request was cancelled before dispatch", { requestId: request.requestId });
    }
    if (Buffer.byteLength(line, "utf8") > this.#options.maxLineBytes) {
      throw new ExternalDeviceAdapterError("protocol_error", "adapter request exceeds the JSONL size limit", { requestId: request.requestId });
    }
    this.#seenRequests.set(request.requestId, line);
    const child = this.ensureChild();
    return new Promise<ExternalDeviceAdapterResultMapV1[K]>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.failProcess(new ExternalDeviceAdapterError("timeout", `adapter process timed out for ${request.requestId}`, { requestId: request.requestId }));
      }, this.#options.timeoutMs);
      const abort = (): void => {
        this.failProcess(new ExternalDeviceAdapterError("aborted", `adapter request was cancelled: ${request.requestId}`, { requestId: request.requestId }));
      };
      signal?.addEventListener("abort", abort, { once: true });
      this.#pending.set(request.requestId, {
        request,
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
        abortCleanup: () => signal?.removeEventListener("abort", abort),
      });
      try { child.stdin.write(`${line}\n`, "utf8"); }
      catch (error) { this.failProcess(new ExternalDeviceAdapterError("process_unavailable", "adapter process stdin failed", { cause: error, requestId: request.requestId })); }
    });
  }

  /** Stop the child and reject all pending operations. Reconnect is explicit. */
  close(): void {
    const error = new ExternalDeviceAdapterError("process_unavailable", "adapter process bridge is closed");
    this.#failure = error;
    this.#state = "closed";
    this.rejectPending(error);
    const child = this.#child;
    this.#child = undefined;
    this.#stdoutBuffer = Buffer.alloc(0);
    child?.kill();
  }

  /** Start a fresh child only after the previous process has been closed or failed. */
  reconnect(): void {
    if (this.#pending.size > 0) {
      throw new ExternalDeviceAdapterError("process_unavailable", "adapter process cannot reconnect while a request is pending");
    }
    this.close();
    this.#failure = undefined;
    this.#state = "new";
  }

  private request<K extends ExternalDeviceAdapterOperationV1>(operation: K, payload: ExternalDeviceAdapterPayloadMapV1[K]): ExternalDeviceAdapterRequestV1<K> {
    return {
      protocol: DEVICE_ADAPTER_PROTOCOL_V1,
      protocolVersion: DEVICE_ADAPTER_PROTOCOL_VERSION_V1,
      requestId: cryptoRandomUUID(),
      operation,
      payload,
    };
  }

  private ensureChild(): ChildProcessWithoutNullStreams {
    if (this.#child && this.#state === "running") return this.#child;
    if (this.#state === "failed" || this.#state === "closed") {
      throw this.#failure ?? new ExternalDeviceAdapterError("process_unavailable", "adapter process is unavailable");
    }
    let child: ChildProcessWithoutNullStreams;
    try {
      child = this.#spawnProcess(this.#options.command, [...(this.#options.args ?? [])], {
        cwd: this.#options.cwd,
        env: this.#options.env,
        shell: false,
        stdio: ["pipe", "pipe", "pipe"],
      });
    } catch (error) {
      const failure = new ExternalDeviceAdapterError("process_unavailable", "adapter process could not be started", { cause: error });
      this.failProcess(failure);
      throw failure;
    }
    this.#child = child;
    this.#state = "running";
    child.stderr.resume();
    child.stdout.on("data", (chunk: Buffer | string) => {
      if (this.#child === child) this.handleStdout(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    const onError = (error: Error): void => {
      if (this.#child === child) this.failProcess(new ExternalDeviceAdapterError("process_unavailable", "adapter process failed", { cause: error }));
    };
    child.once("error", onError);
    child.stdin.on("error", onError);
    child.once("close", (code, signal) => {
      if (this.#child !== child) return;
      this.#child = undefined;
      if (this.#state === "running") {
        this.failProcess(new ExternalDeviceAdapterError("process_unavailable", `adapter process exited before all receipts (code=${code ?? "none"}, signal=${signal ?? "none"})`));
      }
    });
    return child;
  }

  private handleStdout(chunk: Buffer): void {
    if (chunk.length + this.#stdoutBuffer.length > this.#options.maxLineBytes && !chunk.includes(0x0a)) {
      this.failProcess(new ExternalDeviceAdapterError("protocol_error", "adapter response exceeds the JSONL size limit"));
      return;
    }
    this.#stdoutBuffer = Buffer.concat([this.#stdoutBuffer, chunk]);
    while (true) {
      const newline = this.#stdoutBuffer.indexOf(0x0a);
      if (newline < 0) {
        if (this.#stdoutBuffer.length > this.#options.maxLineBytes) {
          this.failProcess(new ExternalDeviceAdapterError("protocol_error", "adapter response exceeds the JSONL size limit"));
        }
        return;
      }
      const lineBuffer = this.#stdoutBuffer.subarray(0, newline);
      this.#stdoutBuffer = this.#stdoutBuffer.subarray(newline + 1);
      if (lineBuffer.length > this.#options.maxLineBytes) {
        this.failProcess(new ExternalDeviceAdapterError("protocol_error", "adapter response exceeds the JSONL size limit"));
        return;
      }
      const line = lineBuffer.toString("utf8").replace(/\r$/u, "");
      if (line.length === 0) continue;
      this.handleLine(line);
      if (this.#state !== "running") return;
    }
  }

  private handleLine(line: string): void {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch (error) {
      this.failProcess(new ExternalDeviceAdapterError("protocol_error", "adapter emitted invalid JSON", { cause: error }));
      return;
    }
    if (!isRecord(value) || typeof value.requestId !== "string") {
      this.failProcess(new ExternalDeviceAdapterError("protocol_error", "adapter response has no request id"));
      return;
    }
    const pending = this.#pending.get(value.requestId);
    if (!pending) return;
    if (!isResponseEnvelope(value)) {
      this.failProcess(new ExternalDeviceAdapterError("protocol_error", `adapter response envelope is invalid for ${value.requestId}`, { requestId: value.requestId }));
      return;
    }
    if (value.ok === false) {
      this.#pending.delete(value.requestId);
      clearTimeout(pending.timer);
      pending.abortCleanup();
      pending.reject(new ExternalDeviceAdapterError("remote_error", value.error.message, { requestId: value.requestId }));
      return;
    }
    if (!isResultForOperation(pending.request.operation, value.result)) {
      this.failProcess(new ExternalDeviceAdapterError("protocol_error", `adapter result is invalid for ${pending.request.operation}`, { requestId: value.requestId }));
      return;
    }
    if (pending.request.operation === "health" && !isDeepStrictEqual(value.result, this.manifest)) {
      this.failProcess(new ExternalDeviceAdapterError("protocol_error", "adapter health manifest differs from the configured manifest", { requestId: value.requestId }));
      return;
    }
    this.#pending.delete(value.requestId);
    clearTimeout(pending.timer);
    pending.abortCleanup();
    pending.resolve(value.result);
  }

  private failProcess(error: ExternalDeviceAdapterError): void {
    if (this.#state === "failed" || this.#state === "closed") {
      this.rejectPending(error);
      return;
    }
    this.#failure = error;
    this.#state = "failed";
    this.rejectPending(error);
    const child = this.#child;
    this.#child = undefined;
    child?.kill();
  }

  private rejectPending(error: ExternalDeviceAdapterError): void {
    for (const [requestId, pending] of this.#pending) {
      clearTimeout(pending.timer);
      pending.abortCleanup();
      this.#pending.delete(requestId);
      pending.reject(error);
    }
  }

  private assertRequest(request: ExternalDeviceAdapterRequestV1): void {
    if (!isRecord(request)
      || request.protocol !== DEVICE_ADAPTER_PROTOCOL_V1
      || request.protocolVersion !== DEVICE_ADAPTER_PROTOCOL_VERSION_V1
      || typeof request.requestId !== "string" || request.requestId.length < 1 || request.requestId.length > 128
      || !isOperation(request.operation)
      || !isPayloadForOperation(request.operation, request.payload)) {
      throw new ExternalDeviceAdapterError("protocol_error", "adapter request envelope is invalid", { requestId: isRecord(request) && typeof request.requestId === "string" ? request.requestId : undefined });
    }
  }
}

export function spawnExternalDeviceAdapter(options: ExternalDeviceAdapterProcessOptionsV1): ExternalDeviceAdapterProcessBridge {
  return new ExternalDeviceAdapterProcessBridge(options);
}

function cryptoRandomUUID(): string {
  return randomUUID();
}

function isOperation(value: unknown): value is ExternalDeviceAdapterOperationV1 {
  return typeof value === "string" && [
    "health", "discover", "getProfile", "getCapabilities", "observe", "execute", "verify",
    "readbackAfterReconnect", "armTargetRecoveryTimer", "readTargetRecoveryTimer", "cancel", "disconnect",
  ].includes(value);
}

function isPayloadForOperation(operation: ExternalDeviceAdapterOperationV1, payload: unknown): boolean {
  if (!isRecord(payload)) return false;
  switch (operation) {
    case "health":
    case "disconnect":
      return Object.keys(payload).length === 0;
    case "discover":
      return hasOnlyKeys(payload, ["connectionRef", "ownerId"])
        && isNonEmptyString(payload.connectionRef) && isNonEmptyString(payload.ownerId);
    case "getProfile":
      return hasOnlyKeys(payload, ["deviceId"]) && isNonEmptyString(payload.deviceId);
    case "getCapabilities":
      return hasOnlyKeys(payload, ["profile", "connectionRevision"])
        && isDeviceProfileV1(payload.profile) && isNonEmptyString(payload.connectionRevision);
    case "observe":
      return hasOnlyKeys(payload, ["profile"]) && isDeviceProfileV1(payload.profile);
    case "execute":
      return hasOnlyKeys(payload, ["profile", "capability", "request"])
        && isDeviceProfileV1(payload.profile)
        && isCapabilityDescriptor(payload.capability)
        && isDeviceActionRequestV1(payload.request);
    case "verify":
      return hasOnlyKeys(payload, ["profile", "capability", "request", "action"])
        && isDeviceProfileV1(payload.profile)
        && isCapabilityDescriptor(payload.capability)
        && isDeviceActionRequestV1(payload.request)
        && isDeviceActionResultV1(payload.action);
    case "readbackAfterReconnect":
      return hasOnlyKeys(payload, ["profile", "request"])
        && isDeviceProfileV1(payload.profile) && isDeviceActionRequestV1(payload.request);
    case "armTargetRecoveryTimer":
      return hasOnlyKeys(payload, ["profile", "capability", "request", "timer", "requestDigest", "connectionRevision"])
        && isDeviceProfileV1(payload.profile)
        && isCapabilityDescriptor(payload.capability)
        && isDeviceActionRequestV1(payload.request)
        && isDeviceTargetRecoveryTimerV1(payload.timer)
        && isSha256(payload.requestDigest)
        && isNonEmptyString(payload.connectionRevision);
    case "readTargetRecoveryTimer":
      return hasOnlyKeys(payload, ["profile", "lease"])
        && isDeviceProfileV1(payload.profile)
        && isDeviceTargetRecoveryTimerLeaseV1(payload.lease);
    case "cancel":
      return hasOnlyKeys(payload, ["requestId"]) && isNonEmptyString(payload.requestId);
  }
}

function isResultForOperation(operation: ExternalDeviceAdapterOperationV1, result: unknown): result is ExternalDeviceAdapterResultMapV1[ExternalDeviceAdapterOperationV1] {
  switch (operation) {
    case "health": return isAdapterManifestV1(result);
    case "discover":
    case "getProfile": return isDeviceProfileV1(result);
    case "getCapabilities": return isDeviceCapabilitySnapshotV1(result);
    case "observe": return isDeviceObservationV1(result);
    case "execute": return isDeviceActionResultV1(result);
    case "verify": return isDeviceVerificationResultV1(result);
    case "readbackAfterReconnect": return isRecord(result)
      && hasOnlyKeys(result, ["observation", "matches"])
      && isDeviceObservationV1(result.observation) && typeof result.matches === "boolean";
    case "armTargetRecoveryTimer": return isDeviceTargetRecoveryTimerLeaseV1(result);
    case "readTargetRecoveryTimer": return isTargetRecoveryTimerObservation(result);
    case "cancel": return isRecord(result)
      && hasOnlyKeys(result, ["cancelled"]) && typeof result.cancelled === "boolean";
    case "disconnect": return isRecord(result)
      && hasOnlyKeys(result, ["disconnected"]) && typeof result.disconnected === "boolean";
  }
}

function isResponseEnvelope(value: Record<string, unknown>): value is ProcessResponseRecord & ExternalDeviceAdapterResponseV1 {
  if (!hasOnlyKeys(value, ["protocol", "protocolVersion", "requestId", "ok", "result", "error"])) return false;
  if (value.protocol !== DEVICE_ADAPTER_PROTOCOL_V1 || value.protocolVersion !== DEVICE_ADAPTER_PROTOCOL_VERSION_V1
    || typeof value.requestId !== "string" || typeof value.ok !== "boolean") return false;
  if (value.ok === true) return value.result !== undefined && value.error === undefined;
  return value.result === undefined && isRecord(value.error)
    && hasOnlyKeys(value.error, ["code", "message"])
    && typeof value.error.code === "string" && value.error.code.length > 0
    && typeof value.error.message === "string" && value.error.message.length <= 4096;
}

function isCapabilityDescriptor(value: unknown): value is CapabilityDescriptorV1 {
  return isCapabilityDescriptorV1(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const allowed = new Set(keys);
  return Object.keys(value).every(key => allowed.has(key));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 512;
}

function isSha256(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function isTargetRecoveryTimerObservation(value: unknown): value is ExternalDeviceTargetRecoveryTimerObservationV1 {
  return isRecord(value)
    && hasOnlyKeys(value, ["status", "evidenceRefs"])
    && (value.status === "armed" || value.status === "fired")
    && Array.isArray(value.evidenceRefs)
    && value.evidenceRefs.length > 0
    && new Set(value.evidenceRefs).size === value.evidenceRefs.length
    && value.evidenceRefs.every(isEvidenceRef);
}

function isEvidenceRef(value: unknown): value is string {
  return isNonEmptyString(value) && value.trim() === value;
}
