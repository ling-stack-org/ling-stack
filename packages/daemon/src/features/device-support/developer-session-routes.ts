import type { IncomingMessage, ServerResponse } from "node:http";
import { isDeepStrictEqual } from "node:util";

import {
  createDefaultHardwareProtocolProfileRegistry,
  DeveloperAndroidAdbError,
  DeveloperDeviceSessionError,
  DeveloperDeviceSessionManager,
  DeveloperIosSimulatorError,
  hardwareProtocolProfileMatches,
  type DeveloperAndroidAdbProject,
  type DeveloperIosSimulatorProject,
} from "@ling-stack/core";
import {
  DEVELOPER_JOB_KINDS_V1,
  DEVELOPER_JOB_ERROR_CODES_V1,
  DEVELOPER_SESSION_MODES_V1,
  isDeveloperArtifactPinV1,
  isDeveloperTargetPinV1,
  isDeveloperToolBindingV1,
  type DeveloperArtifactPinV1,
  type DeveloperDeviceSessionV1,
  type DeveloperJobKindV1,
  type DeveloperJobRecordV1,
  type DeveloperSessionModeV1,
  type DeveloperTargetPinV1,
  type DeveloperToolBindingV1,
} from "@ling-stack/contracts";

import { HttpError } from "../../errors.js";
import { handleScopedHardwareProtocolUdpRoute } from "./hardware-protocol-udp-routes.js";
import type { HardwareProtocolUdpRuntime, HardwareProtocolUdpRuntimeTargetV1 } from "./hardware-protocol-udp-runtime.js";
import { handleScopedModbusTcpRoute } from "./modbus-tcp-routes.js";
import { ModbusTcpRuntimeError, type ModbusTcpRuntime, type ModbusTcpSessionScopeV1 } from "./modbus-tcp-runtime.js";
import { readJsonBody } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";
import { desktopBridgeTokenStatus } from "../computer-use/desktop-bridge-auth.js";

const ROUTE_PREFIX = "/device-support/developer-sessions";
const MAX_BODY_BYTES = 256 * 1024;
const udpProfiles = createDefaultHardwareProtocolProfileRegistry();

/** Native developer-session executors are supplied by the trusted Daemon embedding. */
export interface DeveloperSessionNativeExecutorRegistry {
  readonly androidAdb?: (
    manager: DeveloperDeviceSessionManager,
    project: DeveloperAndroidAdbProject,
  ) => Promise<DeveloperDeviceSessionV1>;
  readonly iosSimulator?: (
    manager: DeveloperDeviceSessionManager,
    project: DeveloperIosSimulatorProject,
  ) => Promise<DeveloperDeviceSessionV1>;
}

/** Durable developer-session routes. Native tools remain injected capabilities. */
export async function handleDeveloperSessionRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  manager: DeveloperDeviceSessionManager,
  modbusTcpRuntime?: ModbusTcpRuntime,
  hardwareProtocolUdpRuntime?: HardwareProtocolUdpRuntime,
  nativeExecutors?: DeveloperSessionNativeExecutorRegistry,
  desktopBridgeToken?: string,
): Promise<boolean> {
  if (url.pathname !== ROUTE_PREFIX && !url.pathname.startsWith(`${ROUTE_PREFIX}/`)) return false;
  let nativeDispatch = false;
  try {
    const segments = decodeSegments(url.pathname);
    if (!segments || segments[0] !== "device-support" || segments[1] !== "developer-sessions") return false;
    const owner = readOwnerScope(url);
    if (isScopedWorkbenchPath(segments)) {
      const requireSession = () => {
        const session = assertOwner(manager, segments[2]!, owner);
        assertProtocolWorkbenchSession(session);
        if (session.target.deviceId !== segments[6]) throw new HttpError(409, "target_changed", "The workbench target does not match the developer session pin.");
        return session;
      };
      const session = requireSession();
      if (segments[4] === "hardware-udp") {
        if (!hardwareProtocolUdpRuntime) throw new HttpError(503, "workbench_unavailable", "The UDP workbench is unavailable.");
        return handleScopedHardwareProtocolUdpRoute(request, response, segments.slice(7), hardwareProtocolUdpRuntime, {
          session,
          authorize: target => assertUdpWorkbenchTarget(requireSession(), session.target, target),
        });
      }
      const modbusScope: ModbusTcpSessionScopeV1 = {
        session,
        authorize: target => {
          try {
            assertModbusWorkbenchTarget(requireSession(), session.target, target);
          } catch (error) {
            if (error instanceof HttpError) {
              const code = error.code === "target_changed" ? "target_revision_conflict"
                : error.code === "protocol_capability_denied" ? "protocol_capability_denied" : "authorization_expired";
              throw new ModbusTcpRuntimeError(code, error.message);
            }
            throw error;
          }
        },
      };
      if (!modbusTcpRuntime) throw new HttpError(503, "workbench_unavailable", "The Modbus TCP workbench is unavailable.");
      return handleScopedModbusTcpRoute(request, response, segments.slice(7), modbusTcpRuntime, modbusScope);
    }
    if (segments.length === 2 && request.method === "GET") {
      writeJson(response, 200, { sessions: manager.list(owner) });
      return true;
    }
    if (segments.length === 2 && request.method === "POST") {
      const session = manager.open(parseOpenInput(await readJsonBody(request, MAX_BODY_BYTES), owner));
      writeJson(response, 201, { session });
      return true;
    }
    if (segments.length === 3 && request.method === "GET") {
      const session = assertOwner(manager, segments[2]!, owner);
      writeJson(response, 200, { session });
      return true;
    }
    if (segments.length === 5 && segments[3] === "native" && request.method === "POST") {
      if (desktopBridgeToken !== undefined && desktopBridgeTokenStatus(request, desktopBridgeToken) !== "accepted") {
        throw new HttpError(403, "desktop_bridge_forbidden", "Native developer-session execution requires the trusted Desktop bridge.");
      }
      const sessionId = segments[2]!;
      const session = assertOwner(manager, sessionId, owner);
      const action = segments[4];
      const body = parseRecord(await readJsonBody(request, MAX_BODY_BYTES));
      if (action === "android-adb") {
        if (!nativeExecutors?.androidAdb) throw new HttpError(503, "native_executor_unavailable", "The Android ADB developer-session executor is unavailable.");
        const project = parseAndroidAdbProject(body, sessionId, owner);
        assertNativeExecutionSession(session, project.target);
        if (project.target.kind !== "android" || project.target.transports.length !== 1 || project.target.transports[0] !== "adb") {
          throw new HttpError(409, "target_changed", "The Android ADB executor requires an Android target pinned to ADB.");
        }
        nativeDispatch = true;
        writeJson(response, 200, { session: await nativeExecutors.androidAdb(manager, project) });
        return true;
      }
      if (action === "ios-simulator") {
        if (!nativeExecutors?.iosSimulator) throw new HttpError(503, "native_executor_unavailable", "The iOS Simulator developer-session executor is unavailable.");
        const project = parseIosSimulatorProject(body, sessionId, owner);
        assertNativeExecutionSession(session, project.target);
        if (project.target.kind !== "other" || project.target.transports.length !== 1 || project.target.transports[0] !== "local_process") {
          throw new HttpError(409, "target_changed", "The iOS Simulator executor requires a simulator target pinned to local_process.");
        }
        nativeDispatch = true;
        writeJson(response, 200, { session: await nativeExecutors.iosSimulator(manager, project) });
        return true;
      }
      writeJson(response, 404, { error: "not_found", message: `No native developer-session executor named ${action}` });
      return true;
    }
    if (segments.length === 4 && segments[2] !== "jobs" && request.method === "POST") {
      const sessionId = segments[2]!;
      assertOwner(manager, sessionId, owner);
      const action = segments[3];
      const body = parseRecord(await readJsonBody(request, MAX_BODY_BYTES));
      const now = readTimestamp(body.now);
      if (action === "authorize") writeJson(response, 200, { session: manager.authorize(sessionId, now) });
      else if (action === "suspend") writeJson(response, 200, { session: manager.suspend(sessionId, now) });
      else if (action === "revoke") writeJson(response, 200, { session: manager.revoke(sessionId, now) });
      else if (action === "jobs") {
        const jobId = readText(body.jobId, "jobId");
        const kind = readChoice(body.kind, DEVELOPER_JOB_KINDS_V1, "kind");
        const artifact = body.artifact === undefined ? undefined : parseArtifact(body.artifact);
        writeJson(response, 201, { job: manager.startJob(sessionId, jobId, kind, now, artifact) });
      } else {
        writeJson(response, 404, { error: "not_found", message: `No developer session action for ${request.method} ${url.pathname}` });
      }
      return true;
    }
    if (segments.length === 4 && segments[2] === "jobs" && request.method === "POST") {
      const job = managerJob(manager, segments[3]!);
      assertOwner(manager, job.sessionId, owner);
      const body = parseRecord(await readJsonBody(request, MAX_BODY_BYTES));
      const now = readTimestamp(body.now);
      const action = body.action;
      if (action === "complete") {
        const state = readChoice(body.state, ["succeeded", "failed", "unknown", "cancelled"] as const, "state");
        const outputRefs = body.outputRefs === undefined ? [] : readStringArray(body.outputRefs, "outputRefs");
        const errorCode = body.errorCode === undefined ? undefined : readChoice(body.errorCode, DEVELOPER_JOB_ERROR_CODES_V1, "errorCode");
        writeJson(response, 200, { job: manager.completeJob(segments[3]!, state, now, outputRefs, errorCode) });
      } else if (action === "reconnect") {
        if (!isDeveloperTargetPinV1(body.target)) throw new HttpError(400, "invalid_target", "target pin is invalid");
        writeJson(response, 200, { job: manager.reconnectJob(segments[3]!, body.target, now) });
      } else {
        writeJson(response, 400, { error: "invalid_action", message: "action must be complete or reconnect" });
      }
      return true;
    }
    writeJson(response, 404, { error: "not_found", message: `No developer session route for ${request.method} ${url.pathname}` });
    return true;
  } catch (error) {
    const nativeError = error instanceof DeveloperAndroidAdbError || error instanceof DeveloperIosSimulatorError ? error : undefined;
    const statusCode = error instanceof HttpError
      ? error.statusCode
      : error instanceof DeveloperDeviceSessionError
        ? developerSessionErrorStatus(error.code)
        : nativeError
          ? developerNativeErrorStatus(nativeError.code)
        : nativeDispatch ? 500 : 400;
    writeJson(response, statusCode, {
      error: error instanceof HttpError ? error.code
        : error instanceof DeveloperDeviceSessionError ? error.code
          : nativeError ? nativeError.code : nativeDispatch ? "native_executor_failed" : "bad_request",
      // Host callbacks, filesystem errors and native tool diagnostics can include private paths or device output.
      message: nativeDispatch ? "The native developer workflow did not complete."
        : error instanceof Error ? error.message : String(error),
    });
    return true;
  }
}

function parseAndroidAdbProject(
  body: Record<string, unknown>,
  sessionId: string,
  owner: { readonly ownerId: string; readonly workspaceId: string },
): DeveloperAndroidAdbProject {
  assertProjectScope(body, sessionId, owner);
  if (!isDeveloperTargetPinV1(body.target)) throw new HttpError(400, "invalid_target", "target pin is invalid");
  return {
    sessionId,
    ownerId: owner.ownerId,
    workspaceId: owner.workspaceId,
    artifactPath: readAbsolutePath(body.artifactPath, "artifactPath"),
    packageIdentity: readText(body.packageIdentity, "packageIdentity"),
    launchActivity: readText(body.launchActivity, "launchActivity"),
    target: body.target,
    expiresAt: readTimestamp(body.expiresAt),
    expectedTestValue: readText(body.expectedTestValue, "expectedTestValue"),
  };
}

function assertNativeExecutionSession(session: DeveloperDeviceSessionV1, target: DeveloperTargetPinV1): void {
  if (session.mode !== "developer" || (session.state !== "authorized" && session.state !== "running")) {
    throw new HttpError(403, "developer_session_required", "Native developer-session execution requires an authorized developer session.");
  }
  if (!isDeepStrictEqual(session.target, target)) {
    throw new HttpError(409, "target_changed", "The native developer-session target does not match the pinned session target.");
  }
}

function parseIosSimulatorProject(
  body: Record<string, unknown>,
  sessionId: string,
  owner: { readonly ownerId: string; readonly workspaceId: string },
): DeveloperIosSimulatorProject {
  assertProjectScope(body, sessionId, owner);
  if (!isDeveloperTargetPinV1(body.target)) throw new HttpError(400, "invalid_target", "target pin is invalid");
  const sourceSha256 = readText(body.sourceSha256, "sourceSha256");
  if (!/^[0-9a-f]{64}$/iu.test(sourceSha256)) throw new HttpError(400, "invalid_sourceSha256", "sourceSha256 must be a SHA-256 digest");
  return {
    sessionId,
    ownerId: owner.ownerId,
    workspaceId: owner.workspaceId,
    projectDirectory: readAbsolutePath(body.projectDirectory, "projectDirectory"),
    sourceSha256,
    packageIdentity: readText(body.packageIdentity, "packageIdentity"),
    target: body.target,
    expiresAt: readTimestamp(body.expiresAt),
    expectedTestValue: readText(body.expectedTestValue, "expectedTestValue"),
  };
}

function assertProjectScope(
  body: Record<string, unknown>,
  sessionId: string,
  owner: { readonly ownerId: string; readonly workspaceId: string },
): void {
  if (body.sessionId !== undefined && body.sessionId !== sessionId) throw new HttpError(403, "owner_scope_mismatch", "project session does not match the route session");
  if (body.ownerId !== undefined && body.ownerId !== owner.ownerId) throw new HttpError(403, "owner_scope_mismatch", "project owner does not match the route owner");
  if (body.workspaceId !== undefined && body.workspaceId !== owner.workspaceId) throw new HttpError(403, "owner_scope_mismatch", "project workspace does not match the route workspace");
}

function readAbsolutePath(value: unknown, field: string): string {
  const text = readText(value, field);
  if (!text.startsWith("/")) throw new HttpError(400, `invalid_${field}`, `${field} must be an absolute path`);
  return text;
}

function isScopedWorkbenchPath(segments: readonly string[]): boolean {
  return segments.length >= 8
    && segments[0] === "device-support"
    && segments[1] === "developer-sessions"
    && segments[3] === "workbench"
    && (segments[4] === "modbus-tcp" || segments[4] === "hardware-udp")
    && segments[5] === "targets";
}

function assertProtocolWorkbenchSession(session: DeveloperDeviceSessionV1): void {
  if (session.mode !== "developer") throw new HttpError(403, "developer_session_required", "The protocol workbench requires a developer session.");
  if (session.state !== "authorized" && session.state !== "running" && session.state !== "reconnecting") {
    throw new HttpError(409, "developer_session_not_authorized", "The developer session is not authorized for protocol workbench access.");
  }
}

function assertUdpWorkbenchTarget(
  session: DeveloperDeviceSessionV1,
  pin: DeveloperTargetPinV1,
  target: HardwareProtocolUdpRuntimeTargetV1,
): void {
  if (!isDeepStrictEqual(session.target, pin) || pin.deviceId !== target.targetId
    || target.profile.connectionRevision !== pin.connectionRevision
    || target.profile.profileRevision !== pin.profileRevision) {
    throw new HttpError(409, "target_changed", "The UDP target or authorization revision changed.");
  }
  const profile = udpProfiles.get(target.protocol === "bacnet-ip" ? "bacnet-ip-read-property" : "coap-resource-get");
  if (!session.target.transports.includes("udp") || !profile || !hardwareProtocolProfileMatches(profile, { deviceKind: pin.kind })
    || !profile.capabilityIds.every(capability => session.effectiveCapabilities.includes(capability))) {
    throw new HttpError(403, "protocol_capability_denied", "This session does not authorize the selected UDP profile.");
  }
}

function assertModbusWorkbenchTarget(
  session: DeveloperDeviceSessionV1,
  pin: DeveloperTargetPinV1,
  target: import("./modbus-tcp-runtime.js").ModbusTcpRuntimeTargetV1,
): void {
  if (!isDeepStrictEqual(session.target, pin) || pin.deviceId !== target.targetId
    || target.profile.connectionRevision !== pin.connectionRevision
    || target.profile.profileRevision !== pin.profileRevision) {
    throw new HttpError(409, "target_changed", "The Modbus TCP target or authorization revision changed.");
  }
  if (!session.effectiveCapabilities.includes("protocol:modbus_tcp")) {
    throw new HttpError(403, "protocol_capability_denied", "The developer session lacks the protocol:modbus_tcp capability.");
  }
}

function readOwnerScope(url: URL): { readonly ownerId: string; readonly workspaceId: string } {
  const ownerId = url.searchParams.get("ownerId");
  const workspaceId = url.searchParams.get("workspaceId");
  if (!ownerId || !workspaceId || ownerId.length > 512 || workspaceId.length > 512) {
    throw new HttpError(400, "invalid_owner_scope", "ownerId and workspaceId query parameters are required");
  }
  return { ownerId, workspaceId };
}

function assertOwner(manager: DeveloperDeviceSessionManager, sessionId: string, owner: { readonly ownerId: string; readonly workspaceId: string }): DeveloperDeviceSessionV1 {
  const session = manager.get(sessionId, { refresh: true });
  if (session.ownerId !== owner.ownerId || session.workspaceId !== owner.workspaceId) {
    throw new HttpError(403, "owner_scope_mismatch", "developer session belongs to another owner scope");
  }
  return session;
}

function managerJob(manager: DeveloperDeviceSessionManager, jobId: string): DeveloperJobRecordV1 {
  for (const session of manager.list()) {
    const job = session.jobs.find(item => item.jobId === jobId);
    if (job) return job;
  }
  throw new DeveloperDeviceSessionError("missing_job", `Unknown developer job: ${jobId}`);
}

function parseOpenInput(value: unknown, owner: { readonly ownerId: string; readonly workspaceId: string }) {
  const body = parseRecord(value);
  if (body.ownerId !== owner.ownerId || body.workspaceId !== owner.workspaceId) throw new HttpError(403, "owner_scope_mismatch", "session owner does not match owner scope");
  if (!isDeveloperTargetPinV1(body.target)) throw new HttpError(400, "invalid_target", "target pin is invalid");
  if (!isChoice(body.mode, DEVELOPER_SESSION_MODES_V1)) throw new HttpError(400, "invalid_mode", "session mode is invalid");
  if (!Array.isArray(body.effectiveCapabilities) || !body.effectiveCapabilities.every(item => typeof item === "string" && item.length > 0)) throw new HttpError(400, "invalid_capabilities", "effectiveCapabilities is invalid");
  if (body.tools !== undefined && (!Array.isArray(body.tools) || !body.tools.every(isDeveloperToolBindingV1))) throw new HttpError(400, "invalid_tools", "tools are invalid");
  return {
    sessionId: readText(body.sessionId, "sessionId"), ownerId: owner.ownerId, workspaceId: owner.workspaceId,
    mode: body.mode as DeveloperSessionModeV1, target: body.target as DeveloperTargetPinV1,
    effectiveCapabilities: body.effectiveCapabilities as string[], tools: body.tools as DeveloperToolBindingV1[] | undefined,
    now: readTimestamp(body.now),
  };
}

function parseArtifact(value: unknown): DeveloperArtifactPinV1 {
  if (!isDeveloperArtifactPinV1(value)) throw new HttpError(400, "invalid_artifact", "artifact pin is invalid");
  return value;
}

function parseRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new HttpError(400, "invalid_request", "request must be an object");
  return value as Record<string, unknown>;
}

function readText(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) throw new HttpError(400, `invalid_${field}`, `${field} is invalid`);
  return value;
}

function readTimestamp(value: unknown): string {
  const text = readText(value, "now");
  if (!Number.isFinite(Date.parse(text))) throw new HttpError(400, "invalid_now", "now must be an ISO timestamp");
  return text;
}

function readStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || !value.every(item => typeof item === "string" && item.length > 0 && item.length <= 512)) throw new HttpError(400, `invalid_${field}`, `${field} is invalid`);
  return value;
}

function readChoice<T extends string>(value: unknown, choices: readonly T[], field: string): T {
  if (typeof value !== "string" || !choices.includes(value as T)) throw new HttpError(400, `invalid_${field}`, `${field} is invalid`);
  return value as T;
}

function isChoice<T extends string>(value: unknown, choices: readonly T[]): value is T {
  return typeof value === "string" && choices.includes(value as T);
}

function developerSessionErrorStatus(code: DeveloperDeviceSessionError["code"]): number {
  if (code === "missing_session" || code === "missing_job") return 404;
  if (code === "duplicate_session" || code === "target_changed" || code === "authorization_expired" || code === "invalid_transition") return 409;
  if (code === "executor_unavailable") return 503;
  return 400;
}

function developerNativeErrorStatus(code: string): number {
  if (code === "authorization_expired") return 403;
  if (code === "tool_unavailable") return 503;
  if (["target_changed", "artifact_mismatch", "unknown_outcome", "test_failed", "build_failed"].includes(code)) return 409;
  return 400;
}

function decodeSegments(pathname: string): string[] | undefined {
  try { return pathname.split("/").filter(Boolean).map(decodeURIComponent); } catch { return undefined; }
}
