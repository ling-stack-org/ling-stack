import {
  isDeveloperArtifactPinV1,
  isDeveloperTargetPinV1,
  type DeveloperArtifactPinV1,
  type DeveloperTargetPinV1,
} from "./developer-device-session.js";

export const DEVELOPER_SESSION_HOST_PROTOCOL_V1 = "ling-developer-session-host/v1" as const;
export const DEVELOPER_SESSION_HOST_MAX_FRAME_BYTES = 128 * 1024;
export type DeveloperSessionHostOperationV1 = "authorize_project" | "approve_artifact";
export type DeveloperSessionHostProjectKindV1 = "android-adb" | "ios-simulator";

export interface DeveloperSessionHostProjectV1 {
  readonly kind: DeveloperSessionHostProjectKindV1;
  readonly sessionId: string;
  readonly ownerId: string;
  readonly workspaceId: string;
  readonly target: DeveloperTargetPinV1;
  readonly expiresAt: string;
  readonly expectedTestValue: string;
  readonly packageIdentity: string;
  readonly artifactPath?: string;
  readonly projectDirectory?: string;
  readonly launchActivity?: string;
  readonly sourceSha256?: string;
}

export interface DeveloperSessionHostAvailabilityV1 {
  readonly protocol: typeof DEVELOPER_SESSION_HOST_PROTOCOL_V1;
  readonly desktopInstanceId: string;
  readonly generation: number;
  readonly checkedAt: string;
}

export interface DeveloperSessionHostCommandV1 {
  readonly protocol: typeof DEVELOPER_SESSION_HOST_PROTOCOL_V1;
  readonly id: string;
  readonly operation: DeveloperSessionHostOperationV1;
  readonly project: DeveloperSessionHostProjectV1;
  readonly artifact?: DeveloperArtifactPinV1;
  readonly deadlineAt: string;
}

export type DeveloperSessionHostResultV1 =
  | { readonly protocol: typeof DEVELOPER_SESSION_HOST_PROTOCOL_V1; readonly id: string; readonly ok: true; readonly approved: boolean }
  | { readonly protocol: typeof DEVELOPER_SESSION_HOST_PROTOCOL_V1; readonly id: string; readonly ok: false; readonly error: { readonly code: string; readonly message: string } };

export function parseDeveloperSessionHostAvailabilityV1(value: unknown): DeveloperSessionHostAvailabilityV1 {
  if (!record(value) || value.protocol !== DEVELOPER_SESSION_HOST_PROTOCOL_V1
    || !identifier(value.desktopInstanceId) || !positiveInteger(value.generation) || !timestamp(value.checkedAt)) {
    throw new Error("developer_session_host_availability_invalid");
  }
  return value as unknown as DeveloperSessionHostAvailabilityV1;
}

export function parseDeveloperSessionHostCommandV1(value: unknown): DeveloperSessionHostCommandV1 {
  if (!record(value) || value.protocol !== DEVELOPER_SESSION_HOST_PROTOCOL_V1 || !identifier(value.id)
    || (value.operation !== "authorize_project" && value.operation !== "approve_artifact")
    || !isProject(value.project) || (value.artifact !== undefined && !isDeveloperArtifactPinV1(value.artifact))
    || !timestamp(value.deadlineAt)) throw new Error("developer_session_host_command_invalid");
  if (value.operation === "approve_artifact" && value.artifact === undefined) throw new Error("developer_session_host_command_invalid");
  return value as unknown as DeveloperSessionHostCommandV1;
}

export function parseDeveloperSessionHostResultV1(value: unknown): DeveloperSessionHostResultV1 {
  if (!record(value) || value.protocol !== DEVELOPER_SESSION_HOST_PROTOCOL_V1 || !identifier(value.id) || typeof value.ok !== "boolean") {
    throw new Error("developer_session_host_result_invalid");
  }
  if (value.ok) {
    if (typeof value.approved !== "boolean") throw new Error("developer_session_host_result_invalid");
    return value as unknown as DeveloperSessionHostResultV1;
  }
  if (!record(value.error) || !errorCode(value.error.code) || typeof value.error.message !== "string"
    || value.error.message.length < 1 || value.error.message.length > 512) throw new Error("developer_session_host_result_invalid");
  return value as unknown as DeveloperSessionHostResultV1;
}

function isProject(value: unknown): value is DeveloperSessionHostProjectV1 {
  if (!record(value) || !hasOnly(value, ["kind", "sessionId", "ownerId", "workspaceId", "target", "expiresAt", "expectedTestValue", "packageIdentity", "artifactPath", "projectDirectory", "launchActivity", "sourceSha256"])) return false;
  return (value.kind === "android-adb" || value.kind === "ios-simulator") && identifier(value.sessionId)
    && identifier(value.ownerId) && identifier(value.workspaceId) && isDeveloperTargetPinV1(value.target)
    && timestamp(value.expiresAt) && identifier(value.expectedTestValue) && identifier(value.packageIdentity)
    && optionalAbsolutePath(value.artifactPath) && optionalAbsolutePath(value.projectDirectory)
    && optionalText(value.launchActivity) && (value.sourceSha256 === undefined || /^[a-f0-9]{64}$/iu.test(String(value.sourceSha256)));
}
function optionalAbsolutePath(value: unknown): value is string | undefined {
  return value === undefined || (typeof value === "string" && value.length <= 8192 && (value.startsWith("/") || /^[A-Za-z]:[\\/]/u.test(value)) && !/[\u0000-\u001f\u007f]/u.test(value));
}
function optionalText(value: unknown): value is string | undefined { return value === undefined || identifier(value); }
function hasOnly(value: Record<string, unknown>, keys: readonly string[]): boolean { return Object.keys(value).every(key => keys.includes(key)); }
function identifier(value: unknown): value is string { return typeof value === "string" && value.length > 0 && value.length <= 8192 && !/[\u0000-\u001f\u007f]/u.test(value); }
function positiveInteger(value: unknown): value is number { return Number.isSafeInteger(value) && Number(value) > 0; }
function timestamp(value: unknown): value is string { return typeof value === "string" && Number.isFinite(Date.parse(value)); }
function errorCode(value: unknown): value is string { return typeof value === "string" && /^[a-z0-9_:-]{1,96}$/iu.test(value); }
function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
