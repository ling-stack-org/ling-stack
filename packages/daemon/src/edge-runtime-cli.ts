import { closeSync, constants, mkdirSync, openSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { dirname, isAbsolute, resolve } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";

import {
  EdgeRuntimeError,
  EdgeRuntimeExecutor,
  EdgeRuntimeExecutorError,
  EdgeRuntimeManager,
  EdgeRuntimeProcessBridge,
  SqliteEdgeRuntimeStore,
} from "@ling-stack/core";
import {
  isEdgeBridgeBindingV1,
  isEdgeRuntimeEnrollmentGrantV1,
  isEdgeRuntimeIdentityV1,
  isEdgeRuntimeKeyProofV1,
  type EdgeRuntimeOperationRequestV1,
  type EdgeRuntimeEnrollmentGrantV1,
  type EdgeRuntimeIdentityV1,
  type EdgeRuntimeKeyProofV1,
  type EdgeBridgeBindingV1,
} from "@ling-stack/contracts";
import { createEdgeEventPeerSync, DeviceEventPeerSenderError } from "./features/device-support/device-event-peer-sender.js";
import { recordEdgeCrashRecoveryReport, recordEdgeRestartReport } from "./features/device-support/edge-restart-report.js";

const USAGE = `ling-stack-daemon edge-runtime run --config FILE [--native-package]

The config file declares one enrolled runtime, its bridge binding, and an explicit
child process command. Commands are newline-delimited JSON on stdin.
The native launcher uses --native-package to report the installed package version.
Set eventPeerConfig to the absolute path of an owner-only device-event-peer sender
config to enable explicit one-page event sync from this runtime's private SQLite
journal. Keep the same separate outbox for retries after a lost acknowledgement.

stdin commands:
  {"kind":"status"}
  {"kind":"heartbeat"}
  {"kind":"reconnect"}
  {"kind":"sync_events"}
  {"kind":"restart_report","operationId":"..."}
  {"kind":"crash_recovery_report","operationId":"..."}
  {"kind":"dispatch","bindingId":"...","deviceId":"...","connectionRevision":"...","operationKind":"discover","idempotencyKey":"..."}
  {"kind":"dispatch","bindingId":"...","connectionRevision":"...","operationKind":"observe","idempotencyKey":"..."}
  {"kind":"capture","bindingId":"...","connectionRevision":"...","captureId":"...","protocol":"..."}
  {"kind":"cancel","operationId":"..."}
  {"kind":"stop"}

Discovery accepts no payload. The child probes its configured target and returns
an EdgeTargetDiscoveryV1 result bound to the request lease and runtime epoch.
Use a new operation ID to refresh the capability snapshot after reconnect or expiry.
After a controlled stop and restart, restart_report checks the earlier bridge receipt
against this process and binding. It records a redacted conformance report in the
Edge database for device-conformance build-release without repeating the operation.

This runner is a local process boundary. It does not enroll hardware or provide a
network relay. The child command is started without a shell by the typed process bridge.`;

const CONFIG_SCHEMA_VERSION = "1.0" as const;
const COMMAND_KINDS = ["status", "heartbeat", "reconnect", "sync_events", "restart_report", "crash_recovery_report", "dispatch", "capture", "cancel", "stop"] as const;
const DISPATCH_KINDS = ["discover", "observe", "execute", "verify", "disconnect"] as const;
type DispatchKind = (typeof DISPATCH_KINDS)[number];

interface EdgeRuntimeRunnerConfigV1 {
  readonly schemaVersion: typeof CONFIG_SCHEMA_VERSION;
  readonly databasePath: string;
  readonly eventPeerConfig?: string;
  readonly requireCryptographicProof?: boolean;
  readonly identity: EdgeRuntimeIdentityV1;
  readonly grant: EdgeRuntimeEnrollmentGrantV1;
  readonly proof: EdgeRuntimeKeyProofV1;
  readonly bindings: readonly EdgeBridgeBindingV1[];
  readonly child: {
    readonly command: string;
    readonly args?: readonly string[];
    readonly cwd?: string;
    readonly env?: Readonly<Record<string, string>>;
    readonly timeoutMs?: number;
  };
}

interface StatusCommand { readonly kind: "status" }
interface HeartbeatCommand { readonly kind: "heartbeat" }
interface ReconnectCommand { readonly kind: "reconnect" }
interface SyncEventsCommand { readonly kind: "sync_events" }
interface RestartReportCommand { readonly kind: "restart_report"; readonly operationId: string }
interface CrashRecoveryReportCommand { readonly kind: "crash_recovery_report"; readonly operationId: string }
interface StopCommand { readonly kind: "stop" }
interface DispatchCommand {
  readonly kind: "dispatch";
  readonly operationId?: string;
  readonly bindingId: string;
  readonly deviceId?: string;
  readonly connectionRevision: string;
  readonly operationKind: DispatchKind;
  readonly idempotencyKey: string;
  readonly payload?: unknown;
}
interface CancelCommand { readonly kind: "cancel"; readonly operationId: string }
interface CaptureCommand {
  readonly kind: "capture";
  readonly operationId?: string;
  readonly captureId: string;
  readonly protocol: string;
  readonly bindingId: string;
  readonly deviceId?: string;
  readonly connectionRevision: string;
  readonly maxFrames?: number;
  readonly maxBytes?: number;
}
type RunnerCommand = StatusCommand | HeartbeatCommand | ReconnectCommand | SyncEventsCommand | RestartReportCommand | CrashRecoveryReportCommand | DispatchCommand | CaptureCommand | CancelCommand | StopCommand;

export async function runEdgeRuntimeCli(): Promise<void> {
  const [command, ...args] = process.argv.slice(3);
  if (command === "--help" || command === "-h" || command === undefined) {
    console.log(USAGE);
    return;
  }
  if (command !== "run") throw new Error(USAGE);
  const { values } = parseArgs({ args, strict: true, options: {
    config: { type: "string" }, "native-package": { type: "boolean" },
  } });
  const configPath = values.config;
  if (typeof configPath !== "string" || !configPath.trim()) throw new Error("edge_runtime_config_required");
  await runEdgeRuntimeProcess(configPath, values["native-package"] === true);
}

function installedRuntimeVersion(): string {
  const pkg: unknown = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  if (!isRecord(pkg) || pkg.name !== "@ling-stack/daemon" || typeof pkg.version !== "string"
    || !pkg.version.trim() || pkg.version.length > 64) throw new Error("edge_runtime_package_version_invalid");
  return pkg.version;
}

async function runEdgeRuntimeProcess(configPath: string, nativePackage: boolean): Promise<void> {
  const config = readConfig(configPath);
  // Enrollment is shared across revisions. A package rollback must report its own installed bytes.
  const identity = nativePackage ? { ...config.identity, runtimeVersion: installedRuntimeVersion() } : config.identity;
  const databasePath = config.databasePath === ":memory:"
    ? ":memory:"
    : resolve(dirname(resolve(configPath)), config.databasePath);
  if (config.eventPeerConfig) {
    // SQLite normally creates files with the process umask. Shared journals require owner-only access.
    mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 });
    closeSync(openSync(databasePath, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600));
  }
  const store = new SqliteEdgeRuntimeStore({ databasePath });
  const manager = new EdgeRuntimeManager({
    store,
    requireCryptographicProof: config.requireCryptographicProof
      ?? process.env.LING_STACK_EDGE_RUNTIME_REQUIRE_CRYPTO === "1",
  });
  const bridge = new EdgeRuntimeProcessBridge({
    command: config.child.command,
    ...(config.child.args === undefined ? {} : { args: config.child.args }),
    ...(config.child.cwd === undefined ? {} : { cwd: resolve(dirname(resolve(configPath)), config.child.cwd) }),
    env: { ...process.env, ...(config.child.env ?? {}) },
    ...(config.child.timeoutMs === undefined ? {} : { timeoutMs: config.child.timeoutMs }),
  });
  const executor = new EdgeRuntimeExecutor({
    manager,
    runtimeId: config.identity.runtimeId,
    pid: process.pid,
    bridge,
  });

  try {
    const syncEvents = config.eventPeerConfig ? createEdgeEventPeerSync(config.eventPeerConfig, store.database, executor) : undefined;
    manager.enroll(identity, config.grant, config.proof);
    for (const binding of config.bindings) manager.bind(config.identity.runtimeId, binding);
    const started = executor.start();
    writeOutput({ kind: "started", process: started });
    await serveCommands(executor, manager, config.bindings, syncEvents);
  } finally {
    bridge.close();
    if (executor.processIdentity.status !== "stopped") {
      writeOutput({ kind: "stopped", process: executor.stop() });
    }
    store.close();
  }
}

async function serveCommands(
  executor: EdgeRuntimeExecutor,
  manager: EdgeRuntimeManager,
  bindings: readonly EdgeBridgeBindingV1[],
  syncEvents: ReturnType<typeof createEdgeEventPeerSync> | undefined,
): Promise<void> {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const pending = new Set<Promise<void>>();
  let stopRequested = false;
  const onSignal = (): void => {
    stopRequested = true;
    input.close();
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  const enqueue = (task: Promise<void>): void => {
    pending.add(task);
    void task.finally(() => pending.delete(task));
  };
  try {
    input.on("line", line => {
      if (stopRequested) return;
      enqueue(handleCommand(line, executor, manager, bindings, syncEvents, () => { stopRequested = true; input.close(); }));
    });
    await new Promise<void>(resolveInput => input.once("close", resolveInput));
    await Promise.all([...pending]);
  } finally {
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
  }
}

async function handleCommand(
  line: string,
  executor: EdgeRuntimeExecutor,
  manager: EdgeRuntimeManager,
  bindings: readonly EdgeBridgeBindingV1[],
  syncEvents: ReturnType<typeof createEdgeEventPeerSync> | undefined,
  requestStop: () => void,
): Promise<void> {
  try {
    const command = parseCommand(line);
    if (command.kind === "status") {
      const record = manager.get(executor.runtimeId);
      writeOutput({ kind: "status", runtime: record === undefined ? undefined : projectRuntime(record) });
      return;
    }
    if (command.kind === "heartbeat") {
      writeOutput({ kind: "heartbeat", process: executor.heartbeat() });
      return;
    }
    if (command.kind === "reconnect") {
      writeOutput({ kind: "reconnect", process: executor.reconnect() });
      return;
    }
    if (command.kind === "sync_events") {
      if (!syncEvents) throw new Error("edge_runtime_event_peer_not_configured");
      writeOutput({ kind: "sync_events", result: await syncEvents() });
      return;
    }
    if (command.kind === "restart_report") {
      writeOutput({ kind: command.kind, report: recordEdgeRestartReport(executor, bindings, command.operationId) });
      return;
    }
    if (command.kind === "crash_recovery_report") {
      writeOutput({ kind: command.kind, report: recordEdgeCrashRecoveryReport(executor, bindings, command.operationId) });
      return;
    }
    if (command.kind === "cancel") {
      writeOutput({ kind: "cancel", result: await executor.cancel(command.operationId) });
      return;
    }
    if (command.kind === "dispatch") {
      // A previous process may have enrolled additional bindings in the same database.
      const pin = bindings.find(binding => binding.bindingId === command.bindingId);
      const current = manager.get(executor.runtimeId)?.bindings.find(binding => binding.bindingId === command.bindingId);
      if (!pin?.active || !isDeepStrictEqual(pin, current)) {
        throw new EdgeRuntimeExecutorError("target_changed", "edge binding is not selected by this runner");
      }
      const result = await executor.dispatch({
        ...(command.operationId === undefined ? {} : { operationId: command.operationId }),
        bindingId: command.bindingId,
        deviceId: command.deviceId ?? pin.deviceId,
        connectionRevision: command.connectionRevision,
        kind: command.operationKind,
        idempotencyKey: command.idempotencyKey,
        ...(command.payload === undefined ? {} : { payload: command.payload as EdgeRuntimeOperationRequestV1["payload"] }),
      });
      writeOutput({ kind: "dispatch", result });
      return;
    }
    if (command.kind === "capture") {
      const pin = bindings.find(binding => binding.bindingId === command.bindingId);
      const current = manager.get(executor.runtimeId)?.bindings.find(binding => binding.bindingId === command.bindingId);
      if (!pin?.active || !isDeepStrictEqual(pin, current)) {
        throw new EdgeRuntimeExecutorError("target_changed", "edge binding is not selected by this runner");
      }
      const capture = await executor.capture(command);
      writeOutput({ kind: "capture", capture });
      return;
    }
    requestStop();
  } catch (error) {
    if (error instanceof DeviceEventPeerSenderError) {
      writeOutput({ kind: "error", error: error.code, message: "Edge event sync failed" });
      return;
    }
    writeOutput({ kind: "error", error: safeErrorCode(error), message: error instanceof Error ? error.message : String(error) });
  }
}

function readConfig(path: string): EdgeRuntimeRunnerConfigV1 {
  let value: unknown;
  try {
    const source = readFileSync(path, "utf8");
    if (Buffer.byteLength(source, "utf8") > 64 * 1024) throw new Error("edge_runtime_config_too_large");
    value = JSON.parse(source);
  } catch (error) {
    throw new Error(`edge_runtime_config_invalid: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isRecord(value) || !hasOnlyKeys(value, ["schemaVersion", "databasePath", "eventPeerConfig", "requireCryptographicProof", "identity", "grant", "proof", "bindings", "child"])) {
    throw new Error("edge_runtime_config_invalid");
  }
  const identity = value.identity;
  const grant = value.grant;
  const proof = value.proof;
  const bindings = value.bindings;
  if (value.schemaVersion !== CONFIG_SCHEMA_VERSION
    || !isBoundedString(value.databasePath, 4096)
    || (value.eventPeerConfig !== undefined && (!isBoundedString(value.eventPeerConfig, 4096)
      || !isAbsolute(value.eventPeerConfig) || value.eventPeerConfig.includes("\0") || value.databasePath === ":memory:"))
    || (value.requireCryptographicProof !== undefined && typeof value.requireCryptographicProof !== "boolean")
    || !isEdgeRuntimeIdentityV1(identity)
    || !isEdgeRuntimeEnrollmentGrantV1(grant)
    || !isEdgeRuntimeKeyProofV1(proof)
    || !Array.isArray(bindings) || bindings.length === 0 || bindings.length > 256
    || !bindings.every(isEdgeBridgeBindingV1) || new Set(bindings.map(binding => binding.bindingId)).size !== bindings.length
    || !isRunnerChild(value.child)) throw new Error("edge_runtime_config_invalid");
  if (identity.runtimeId !== grant.runtimeId || identity.ownerScope !== grant.ownerScope
    || identity.runtimeId !== proof.runtimeId || identity.publicKeyFingerprint !== proof.publicKeyFingerprint
    || bindings.some(binding => binding.runtimeId !== identity.runtimeId)) {
    throw new Error("edge_runtime_config_identity_mismatch");
  }
  return {
    schemaVersion: value.schemaVersion,
    databasePath: value.databasePath,
    ...(value.eventPeerConfig === undefined ? {} : { eventPeerConfig: value.eventPeerConfig }),
    ...(value.requireCryptographicProof === undefined ? {} : { requireCryptographicProof: value.requireCryptographicProof }),
    identity,
    grant,
    proof,
    bindings,
    child: value.child,
  };
}

function isRunnerChild(value: unknown): value is EdgeRuntimeRunnerConfigV1["child"] {
  const timeoutMs = isRecord(value) ? value.timeoutMs : undefined;
  if (!isRecord(value) || !hasOnlyKeys(value, ["command", "args", "cwd", "env", "timeoutMs"])
    || !isBoundedString(value.command, 4096)
    || (value.args !== undefined && (!Array.isArray(value.args) || value.args.length > 64 || !value.args.every(item => isBoundedString(item, 4096))))
    || (value.cwd !== undefined && !isBoundedString(value.cwd, 4096))
    || (value.env !== undefined && (!isRecord(value.env) || Object.keys(value.env).length > 64
      || Object.entries(value.env).some(([key, item]) => !isBoundedString(key, 256) || !isBoundedString(item, 4096))))
    || (timeoutMs !== undefined && (typeof timeoutMs !== "number" || !Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 300_000))) return false;
  return true;
}

function parseCommand(line: string): RunnerCommand {
  if (Buffer.byteLength(line, "utf8") > 64 * 1024) throw new Error("edge_runtime_command_too_large");
  let value: unknown;
  try { value = JSON.parse(line); } catch { throw new Error("edge_runtime_command_invalid_json"); }
  if (!isRecord(value) || typeof value.kind !== "string" || !COMMAND_KINDS.includes(value.kind as (typeof COMMAND_KINDS)[number])) {
    throw new Error("edge_runtime_command_invalid");
  }
  if (value.kind === "status" || value.kind === "heartbeat" || value.kind === "reconnect" || value.kind === "sync_events" || value.kind === "stop") {
    if (!hasOnlyKeys(value, ["kind"])) throw new Error("edge_runtime_command_unknown_field");
    return { kind: value.kind };
  }
  if (value.kind === "cancel" || value.kind === "restart_report" || value.kind === "crash_recovery_report") {
    if (!hasOnlyKeys(value, ["kind", "operationId"]) || !isBoundedString(value.operationId, 128)) throw new Error("edge_runtime_" + value.kind + "_invalid");
    return { kind: value.kind, operationId: value.operationId };
  }
  if (value.kind === "capture") {
    if (!hasOnlyKeys(value, ["kind", "operationId", "captureId", "protocol", "bindingId", "deviceId", "connectionRevision", "maxFrames", "maxBytes"])
      || (value.operationId !== undefined && !isBoundedString(value.operationId, 128))
      || !isBoundedString(value.captureId, 128) || !isBoundedString(value.protocol, 128)
      || !isBoundedString(value.bindingId, 512)
      || (value.deviceId !== undefined && !isBoundedString(value.deviceId, 512))
      || !isBoundedString(value.connectionRevision, 128)
      || (value.maxFrames !== undefined && (typeof value.maxFrames !== "number" || !Number.isSafeInteger(value.maxFrames) || value.maxFrames < 1 || value.maxFrames > 10_000))
      || (value.maxBytes !== undefined && (typeof value.maxBytes !== "number" || !Number.isSafeInteger(value.maxBytes) || value.maxBytes < 1 || value.maxBytes > 2 * 1024 * 1024))) {
      throw new Error("edge_runtime_capture_invalid");
    }
    return {
      kind: "capture", ...(value.operationId === undefined ? {} : { operationId: value.operationId }),
      captureId: value.captureId, protocol: value.protocol, bindingId: value.bindingId,
      ...(value.deviceId === undefined ? {} : { deviceId: value.deviceId }), connectionRevision: value.connectionRevision,
      ...(typeof value.maxFrames !== "number" ? {} : { maxFrames: value.maxFrames }), ...(typeof value.maxBytes !== "number" ? {} : { maxBytes: value.maxBytes }),
    };
  }
  if (!hasOnlyKeys(value, ["kind", "operationId", "bindingId", "deviceId", "connectionRevision", "operationKind", "idempotencyKey", "payload"])
    || (value.operationId !== undefined && !isBoundedString(value.operationId, 128))
    || !isBoundedString(value.bindingId, 512)
    || (value.deviceId !== undefined && !isBoundedString(value.deviceId, 512))
    || !isBoundedString(value.connectionRevision, 128)
    || typeof value.operationKind !== "string" || !DISPATCH_KINDS.includes(value.operationKind as DispatchKind)
    || !isBoundedString(value.idempotencyKey, 256)
    || (value.payload !== undefined && !isJsonValue(value.payload))) throw new Error("edge_runtime_dispatch_invalid");
  return {
    kind: "dispatch",
    ...(value.operationId === undefined ? {} : { operationId: value.operationId }),
    bindingId: value.bindingId,
    ...(value.deviceId === undefined ? {} : { deviceId: value.deviceId }),
    connectionRevision: value.connectionRevision,
    operationKind: value.operationKind as DispatchKind,
    idempotencyKey: value.idempotencyKey,
    ...(value.payload === undefined ? {} : { payload: value.payload }),
  };
}

function writeOutput(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

function projectRuntime(record: ReturnType<EdgeRuntimeManager["get"]>): unknown {
  if (!record) return undefined;
  return {
    ...record,
    bindings: record.bindings.map(({ channelRef: _channelRef, ...binding }) => binding),
  };
}

function safeErrorCode(error: unknown): string {
  if (error instanceof EdgeRuntimeExecutorError || error instanceof EdgeRuntimeError) return error.code;
  if (error instanceof Error && error.message.length <= 128 && /^[a-z0-9_:-]+$/u.test(error.message)) return error.message;
  return "edge_runtime_command_failed";
}

function isBoundedString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = new Set(allowed);
  return Object.keys(value).every(key => keys.has(key));
}

function isJsonValue(value: unknown): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (!isRecord(value)) return false;
  return Object.values(value).every(isJsonValue);
}
