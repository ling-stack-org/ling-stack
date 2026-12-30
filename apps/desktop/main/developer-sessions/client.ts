import {
  DEVELOPER_JOB_KINDS_V1,
  DEVELOPER_SESSION_MODES_V1,
  isDeveloperArtifactPinV1,
  isDeveloperDeviceSessionV1,
  isDeveloperJobRecordV1,
  isDeveloperTargetPinV1,
  isDeveloperToolBindingV1,
  type DeveloperDeviceSessionV1,
  type DeveloperJobRecordV1,
} from "@ling-stack/contracts";
import type {
  DesktopDeveloperSessionAction,
  DesktopDeveloperSessionCapabilities,
  DesktopDeveloperSessionCreateInput,
  DesktopDeveloperSessionScope,
  DesktopDeveloperSessionNativeRequest,
} from "../../shared/developer-session-capabilities.js";

const MAX_TEXT = 512;
const DEFAULT_REQUEST_TIMEOUT_MS = 5_000;
export const NATIVE_REQUEST_TIMEOUT_MS = 180_000;

export interface DesktopDeveloperSessionClientOptions {
  readonly daemonBaseUrl: string;
  readonly authToken?: string;
  readonly desktopBridgeToken?: string;
  readonly ownerId: string;
  readonly workspaceId: string;
  readonly desktopInstanceId: string;
  readonly fetch?: typeof globalThis.fetch;
}

export class DesktopDeveloperSessionClient implements DesktopDeveloperSessionCapabilities {
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly baseUrl: string;

  constructor(private readonly options: DesktopDeveloperSessionClientOptions) {
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.baseUrl = options.daemonBaseUrl;
    for (const value of [options.ownerId, options.workspaceId, options.desktopInstanceId]) {
      if (!isText(value)) throw new Error("developer_session_scope_invalid");
    }
  }

  async scope(): Promise<DesktopDeveloperSessionScope> {
    return {
      ownerId: this.options.ownerId,
      workspaceId: this.options.workspaceId,
      desktopInstanceId: this.options.desktopInstanceId,
    };
  }

  async list(): Promise<readonly DeveloperDeviceSessionV1[]> {
    const value = await this.request("GET", "", undefined) as { readonly sessions?: unknown };
    if (!Array.isArray(value.sessions) || !value.sessions.every(isDeveloperDeviceSessionV1)) {
      throw new Error("developer_session_response_invalid");
    }
    return value.sessions;
  }

  async create(input: DesktopDeveloperSessionCreateInput): Promise<DeveloperDeviceSessionV1> {
    if (!isText(input.sessionId) || !DEVELOPER_SESSION_MODES_V1.includes(input.mode)
      || !isDeveloperTargetPinV1(input.target)
      || !Array.isArray(input.effectiveCapabilities)
      || !input.effectiveCapabilities.every(isText)
      || input.tools !== undefined && (!Array.isArray(input.tools) || !input.tools.every(isDeveloperToolBindingV1))) {
      throw new Error("developer_session_create_invalid");
    }
    const value = await this.request("POST", "", {
      sessionId: input.sessionId,
      ownerId: this.options.ownerId,
      workspaceId: this.options.workspaceId,
      mode: input.mode,
      target: input.target,
      effectiveCapabilities: input.effectiveCapabilities,
      ...(input.tools ? { tools: input.tools } : {}),
      now: new Date().toISOString(),
    }) as { readonly session?: unknown };
    if (!isDeveloperDeviceSessionV1(value.session)) throw new Error("developer_session_response_invalid");
    return value.session;
  }

  async act(action: DesktopDeveloperSessionAction): Promise<DeveloperDeviceSessionV1 | DeveloperJobRecordV1> {
    if (!isActionValid(action)) throw new Error("developer_session_action_invalid");
    let path: string;
    let body: Record<string, unknown> = { now: new Date().toISOString() };
    let resultKey: "session" | "job" = "session";
    if (action.action === "authorize" || action.action === "suspend" || action.action === "revoke") {
      path = `/${encodeURIComponent(action.sessionId)}/${action.action}`;
    } else if (action.action === "start-job") {
      path = `/${encodeURIComponent(action.sessionId)}/jobs`;
      body = { ...body, jobId: action.jobId, kind: action.kind, ...(action.artifact ? { artifact: action.artifact } : {}) };
      resultKey = "job";
    } else if (action.action === "complete-job") {
      path = `/jobs/${encodeURIComponent(action.jobId)}`;
      body = { ...body, action: "complete", state: action.state, ...(action.outputRefs ? { outputRefs: action.outputRefs } : {}), ...(action.errorCode ? { errorCode: action.errorCode } : {}) };
      resultKey = "job";
    } else if (action.action === "reconnect-job") {
      path = `/jobs/${encodeURIComponent(action.jobId)}`;
      body = { ...body, action: "reconnect", target: action.target };
      resultKey = "job";
    } else {
      throw new Error("developer_session_action_invalid");
    }
    const value = await this.request("POST", path, body) as Record<string, unknown>;
    if (resultKey === "session" && !isDeveloperDeviceSessionV1(value.session)) throw new Error("developer_session_response_invalid");
    if (resultKey === "job" && !isDeveloperJobRecordV1(value.job)) throw new Error("developer_session_response_invalid");
    return value[resultKey] as DeveloperDeviceSessionV1 | DeveloperJobRecordV1;
  }

  async runNative(request: DesktopDeveloperSessionNativeRequest): Promise<DeveloperDeviceSessionV1> {
    if (!isText(request.sessionId) || (request.kind !== "android-adb" && request.kind !== "ios-simulator")
      || !isText(request.packageIdentity) || !isText(request.expiresAt) || !isText(request.expectedTestValue)) {
      throw new Error("developer_session_native_request_invalid");
    }
    const path = `/${encodeURIComponent(request.sessionId)}/native/${request.kind}`;
    const body = {
      sessionId: request.sessionId,
      ownerId: this.options.ownerId,
      workspaceId: this.options.workspaceId,
      target: request.target,
      expiresAt: request.expiresAt,
      expectedTestValue: request.expectedTestValue,
      packageIdentity: request.packageIdentity,
      ...(request.artifactPath ? { artifactPath: request.artifactPath } : {}),
      ...(request.projectDirectory ? { projectDirectory: request.projectDirectory } : {}),
      ...(request.launchActivity ? { launchActivity: request.launchActivity } : {}),
      ...(request.sourceSha256 ? { sourceSha256: request.sourceSha256 } : {}),
    };
    const value = await this.request("POST", path, body) as { readonly session?: unknown };
    if (!isDeveloperDeviceSessionV1(value.session)) throw new Error("developer_session_response_invalid");
    return value.session;
  }

  private async request(method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> {
    const url = new URL(`/device-support/developer-sessions${path}`, this.baseUrl);
    url.searchParams.set("ownerId", this.options.ownerId);
    url.searchParams.set("workspaceId", this.options.workspaceId);
    const response = await this.fetchImpl(url, {
      method,
      headers: {
        ...(this.options.authToken ? { Authorization: `Bearer ${this.options.authToken}` } : {}),
        ...(path.includes("/native/") && this.options.desktopBridgeToken ? { "X-Ling-Desktop-Bridge-Token": this.options.desktopBridgeToken } : {}),
        ...(method === "POST" ? { "content-type": "application/json" } : {}),
      },
      ...(method === "POST" ? { body: JSON.stringify(body ?? {}) } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(path.includes("/native/") ? NATIVE_REQUEST_TIMEOUT_MS : DEFAULT_REQUEST_TIMEOUT_MS),
    });
    const text = await response.text();
    let value: unknown = {};
    if (text) {
      try { value = JSON.parse(text) as unknown; } catch { throw new Error("developer_session_response_invalid"); }
    }
    if (!response.ok) {
      const message = value && typeof value === "object" && !Array.isArray(value) && typeof (value as { message?: unknown }).message === "string"
        ? (value as { message: string }).message : `developer_session_http_${response.status}`;
      throw new Error(message.slice(0, 2048));
    }
    return value;
  }
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_TEXT;
}

function isActionValid(action: DesktopDeveloperSessionAction): boolean {
  if (!action || typeof action !== "object") return false;
  if (action.action === "authorize" || action.action === "suspend" || action.action === "revoke") return isText(action.sessionId);
  if (action.action === "start-job") return isText(action.sessionId) && isText(action.jobId) && DEVELOPER_JOB_KINDS_V1.includes(action.kind)
    && (action.artifact === undefined || isDeveloperArtifactPinV1(action.artifact));
  if (action.action === "complete-job") return isText(action.jobId) && ["succeeded", "failed", "unknown", "cancelled"].includes(action.state)
    && (action.outputRefs === undefined || Array.isArray(action.outputRefs) && action.outputRefs.every(isText));
  if (action.action === "reconnect-job") return isText(action.jobId) && isDeveloperTargetPinV1(action.target);
  return false;
}
