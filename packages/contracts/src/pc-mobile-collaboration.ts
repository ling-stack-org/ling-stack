import { isDeveloperArtifactPinV1, type DeveloperArtifactPinV1 } from "./developer-device-session.js";
import type { DeviceTaskStatusV1, JsonValue } from "./device.js";

export const PC_MOBILE_COLLABORATION_SCHEMA_VERSION_V1 = "1.0" as const;
export const PC_MOBILE_MESSAGE_KINDS_V1 = ["proposal", "artifact_offer", "artifact_accept", "artifact_chunk", "artifact_complete", "receipt", "snapshot_request", "snapshot"] as const;
export type PcMobileMessageKindV1 = (typeof PC_MOBILE_MESSAGE_KINDS_V1)[number];
export const PC_MOBILE_COLLABORATION_STATES_V1 = ["offered", "accepted", "running", "reconciling", "completed", "rejected", "unknown"] as const;
export type PcMobileCollaborationStateV1 = (typeof PC_MOBILE_COLLABORATION_STATES_V1)[number];
export const PC_MOBILE_ARTIFACT_TRANSFER_STATES_V1 = ["offered", "accepted", "receiving", "verified", "failed"] as const;
export type PcMobileArtifactTransferStateV1 = (typeof PC_MOBILE_ARTIFACT_TRANSFER_STATES_V1)[number];
export const PC_MOBILE_ARTIFACT_CHUNK_MAX_BYTES_V1 = 64 * 1024;
export const PC_MOBILE_PROJECT_ACTION_KINDS_V1 = ["build", "test", "artifact_prepare", "vendor_maintenance"] as const;
export type PcMobileProjectActionKindV1 = (typeof PC_MOBILE_PROJECT_ACTION_KINDS_V1)[number];

/** Explicit PC-owned project context carried alongside a phone-owned device task. */
export interface PcMobileProjectActionBindingV1 {
  readonly actionId: string;
  readonly workspaceId: string;
  readonly kind: PcMobileProjectActionKindV1;
}

export interface PcMobileTaskBindingV1 {
  readonly taskId: string;
  readonly mobileOwnerId: string;
  /** Stable workspace binding that authorized the PC-Mobile collaboration. */
  readonly workspaceBindingId?: string;
  readonly targetDeviceId: string;
  readonly targetConnectionRevision: string;
  readonly mobileJournalRevision: number;
  /** Present when the collaboration includes a PC project action. */
  readonly projectAction?: PcMobileProjectActionBindingV1;
  /** Revision of the phone's local target authorization used for this action. */
  readonly mobileAuthorizationRevision?: string;
}

/** A collaboration pins the initial journal revision. Later receipt revisions live in the payload. */
export function samePcMobileTaskBindingV1(left: PcMobileTaskBindingV1, right: PcMobileTaskBindingV1): boolean {
  return left.taskId === right.taskId && left.mobileOwnerId === right.mobileOwnerId
    && left.workspaceBindingId === right.workspaceBindingId && left.targetDeviceId === right.targetDeviceId
    && left.targetConnectionRevision === right.targetConnectionRevision && left.mobileJournalRevision === right.mobileJournalRevision
    && left.mobileAuthorizationRevision === right.mobileAuthorizationRevision
    && left.projectAction?.actionId === right.projectAction?.actionId
    && left.projectAction?.workspaceId === right.projectAction?.workspaceId
    && left.projectAction?.kind === right.projectAction?.kind;
}

export interface PcMobileArtifactOfferV1 {
  readonly artifact: DeveloperArtifactPinV1;
  readonly sourceWorkspaceId: string;
  readonly transferId: string;
  readonly expiresAt: string;
  /** Required for the bounded byte transfer path. Omitted on legacy metadata-only offers. */
  readonly sizeBytes?: number;
}
export interface PcMobileArtifactAcceptV1 {
  readonly transferId: string;
  readonly artifactId: string;
  readonly sourceWorkspaceId: string;
  readonly targetDeviceId: string;
  readonly targetConnectionRevision: string;
  readonly acceptedAt: string;
}
export interface PcMobileArtifactChunkV1 {
  readonly transferId: string;
  readonly artifactId: string;
  readonly sourceWorkspaceId: string;
  readonly targetDeviceId: string;
  readonly targetConnectionRevision: string;
  readonly offset: number;
  readonly bytesBase64: string;
}
export interface PcMobileArtifactCompleteV1 {
  readonly transferId: string;
  readonly artifactId: string;
  readonly sourceWorkspaceId: string;
  readonly targetDeviceId: string;
  readonly targetConnectionRevision: string;
  readonly sizeBytes: number;
  readonly contentSha256: string;
  readonly verification: "verified";
  readonly verifiedAt: string;
  readonly verificationRef?: string;
}
export interface PcMobileArtifactTransferV1 {
  readonly transferId: string;
  readonly artifactId: string;
  readonly contentSha256: string;
  readonly sourceWorkspaceId: string;
  readonly targetDeviceId: string;
  readonly targetConnectionRevision: string;
  readonly totalBytes: number;
  readonly receivedBytes: number;
  readonly state: PcMobileArtifactTransferStateV1;
  readonly updatedAt: string;
  readonly verificationRef?: string;
}
export interface PcMobileReceiptV1 { readonly taskId: string; readonly attemptId: string; readonly actionId: string; readonly status: "accepted" | "succeeded" | "failed" | "unknown"; readonly mobileJournalRevision: number; readonly observedAt: string; readonly verificationRef?: string; readonly errorCode?: string; }
export interface PcMobileCollaborationMessageV1 {
  readonly schemaVersion: typeof PC_MOBILE_COLLABORATION_SCHEMA_VERSION_V1;
  readonly messageId: string;
  readonly kind: PcMobileMessageKindV1;
  readonly collaborationId: string;
  readonly senderId: string;
  readonly sequence: number;
  readonly task: PcMobileTaskBindingV1;
  readonly payload?: PcMobileArtifactOfferV1 | PcMobileArtifactAcceptV1 | PcMobileArtifactChunkV1 | PcMobileArtifactCompleteV1 | PcMobileReceiptV1 | { readonly reason?: string; readonly snapshotRevision?: number } | { readonly status: DeviceTaskStatusV1; readonly revision: number; readonly values?: Readonly<Record<string, JsonValue>> };
  readonly createdAt: string;
}
export interface PcMobileCollaborationV1 {
  readonly schemaVersion: typeof PC_MOBILE_COLLABORATION_SCHEMA_VERSION_V1;
  readonly collaborationId: string;
  readonly state: PcMobileCollaborationStateV1;
  readonly task: PcMobileTaskBindingV1;
  readonly pcId: string;
  readonly mobileId: string;
  readonly lastMobileRevision: number;
  readonly lastPcSequence: number;
  /** Optional sender-specific Mobile sequence for records created before bidirectional artifact messages. */
  readonly lastMobileSequence?: number;
  readonly pendingArtifact?: PcMobileArtifactOfferV1;
  readonly artifactTransfer?: PcMobileArtifactTransferV1;
  readonly lastReceipt?: PcMobileReceiptV1;
  readonly updatedAt: string;
}
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown, max = 512): value is string => typeof value === "string" && value.length > 0 && value.length <= max;
const isTimestamp = (value: unknown): value is string => isText(value, 80) && Number.isFinite(Date.parse(value));
const isInteger = (value: unknown, min = 0): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= min;
const isChoice = <T extends string>(value: unknown, choices: readonly T[]): value is T => typeof value === "string" && choices.includes(value as T);
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).every(key => keys.includes(key));
const isCanonicalBase64 = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length % 4 === 0
  && /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value);
const base64ByteLength = (value: string): number => {
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return value.length / 4 * 3 - padding;
};
const isJsonValue = (value: unknown): value is JsonValue => {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (!isRecord(value)) return false;
  return Object.values(value).every(isJsonValue);
};
const isProjectActionBinding = (value: unknown): value is PcMobileProjectActionBindingV1 =>
  isRecord(value) && hasOnly(value, ["actionId", "workspaceId", "kind"])
  && isText(value.actionId) && isText(value.workspaceId)
  && isChoice(value.kind, PC_MOBILE_PROJECT_ACTION_KINDS_V1);
const isControlPayload = (value: unknown): value is { readonly reason?: string; readonly snapshotRevision?: number } =>
  isRecord(value) && hasOnly(value, ["reason", "snapshotRevision"])
  && (value.reason === undefined || isText(value.reason, 1024))
  && (value.snapshotRevision === undefined || isInteger(value.snapshotRevision));
const isSnapshotPayload = (value: unknown): value is { readonly status: DeviceTaskStatusV1; readonly revision: number; readonly values?: Readonly<Record<string, JsonValue>> } =>
  isRecord(value) && hasOnly(value, ["status", "revision", "values"])
  && isChoice(value.status, ["created", "target_resolved", "capabilities_loaded", "planning", "awaiting_approval", "executing", "verifying", "succeeded", "partial", "failed", "cancelled", "unknown"] as const)
  && isInteger(value.revision)
  && (value.values === undefined || (isRecord(value.values) && Object.values(value.values).every(isJsonValue)));
export function isPcMobileArtifactOfferV1(value: unknown): value is PcMobileArtifactOfferV1 {
  return isRecord(value) && hasOnly(value, ["artifact", "sourceWorkspaceId", "transferId", "expiresAt", "sizeBytes"])
    && isDeveloperArtifactPinV1(value.artifact) && isText(value.sourceWorkspaceId) && isText(value.transferId) && isTimestamp(value.expiresAt)
    && (value.sizeBytes === undefined || (isInteger(value.sizeBytes) && value.sizeBytes <= 128 * 1024 * 1024));
}
const isArtifactBinding = <T extends object>(value: unknown, keys: readonly string[]): value is T & {
  readonly transferId: string; readonly artifactId: string; readonly sourceWorkspaceId: string;
  readonly targetDeviceId: string; readonly targetConnectionRevision: string;
} => isRecord(value) && hasOnly(value, keys) && isText(value.transferId) && isText(value.artifactId)
  && isText(value.sourceWorkspaceId) && isText(value.targetDeviceId) && isText(value.targetConnectionRevision, 128);
export function isPcMobileArtifactAcceptV1(value: unknown): value is PcMobileArtifactAcceptV1 {
  return isArtifactBinding<PcMobileArtifactAcceptV1>(value, ["transferId", "artifactId", "sourceWorkspaceId", "targetDeviceId", "targetConnectionRevision", "acceptedAt"])
    && isTimestamp(value.acceptedAt);
}
export function isPcMobileArtifactChunkV1(value: unknown): value is PcMobileArtifactChunkV1 {
  return isArtifactBinding<PcMobileArtifactChunkV1>(value, ["transferId", "artifactId", "sourceWorkspaceId", "targetDeviceId", "targetConnectionRevision", "offset", "bytesBase64"])
    && isInteger(value.offset) && isCanonicalBase64(value.bytesBase64)
    && base64ByteLength(value.bytesBase64) > 0 && base64ByteLength(value.bytesBase64) <= PC_MOBILE_ARTIFACT_CHUNK_MAX_BYTES_V1;
}
export function isPcMobileArtifactCompleteV1(value: unknown): value is PcMobileArtifactCompleteV1 {
  return isArtifactBinding<PcMobileArtifactCompleteV1>(value, ["transferId", "artifactId", "sourceWorkspaceId", "targetDeviceId", "targetConnectionRevision", "sizeBytes", "contentSha256", "verification", "verifiedAt", "verificationRef"])
    && isInteger(value.sizeBytes) && /^[a-f0-9]{64}$/u.test(value.contentSha256)
    && value.verification === "verified" && isTimestamp(value.verifiedAt)
    && (value.verificationRef === undefined || isText(value.verificationRef));
}
export function isPcMobileArtifactTransferV1(value: unknown): value is PcMobileArtifactTransferV1 {
  return isRecord(value) && hasOnly(value, ["transferId", "artifactId", "contentSha256", "sourceWorkspaceId", "targetDeviceId", "targetConnectionRevision", "totalBytes", "receivedBytes", "state", "updatedAt", "verificationRef"])
    && isText(value.transferId) && isText(value.artifactId) && /^[a-f0-9]{64}$/u.test(String(value.contentSha256)) && isText(value.sourceWorkspaceId) && isText(value.targetDeviceId)
    && isText(value.targetConnectionRevision, 128) && isInteger(value.totalBytes) && value.totalBytes <= 128 * 1024 * 1024
    && isInteger(value.receivedBytes) && value.receivedBytes <= value.totalBytes && isChoice(value.state, PC_MOBILE_ARTIFACT_TRANSFER_STATES_V1)
    && isTimestamp(value.updatedAt) && (value.verificationRef === undefined || isText(value.verificationRef));
}
export function isPcMobileTaskBindingV1(value: unknown): value is PcMobileTaskBindingV1 {
  return isRecord(value) && hasOnly(value, ["taskId", "mobileOwnerId", "workspaceBindingId", "targetDeviceId", "targetConnectionRevision", "mobileJournalRevision", "projectAction", "mobileAuthorizationRevision"])
    && isText(value.taskId) && isText(value.mobileOwnerId)
    && (value.workspaceBindingId === undefined || isText(value.workspaceBindingId))
    && isText(value.targetDeviceId) && isText(value.targetConnectionRevision) && isInteger(value.mobileJournalRevision)
    && (value.projectAction === undefined || isProjectActionBinding(value.projectAction))
    && (value.mobileAuthorizationRevision === undefined || isText(value.mobileAuthorizationRevision))
    && (value.projectAction === undefined || (value.workspaceBindingId !== undefined
      && value.projectAction.workspaceId === value.workspaceBindingId
      && value.mobileAuthorizationRevision !== undefined));
}
export function isPcMobileReceiptV1(value: unknown): value is PcMobileReceiptV1 { return isRecord(value) && hasOnly(value, ["taskId", "attemptId", "actionId", "status", "mobileJournalRevision", "observedAt", "verificationRef", "errorCode"]) && isText(value.taskId) && isText(value.attemptId) && isText(value.actionId) && isChoice(value.status, ["accepted", "succeeded", "failed", "unknown"] as const) && isInteger(value.mobileJournalRevision) && isTimestamp(value.observedAt) && (value.verificationRef === undefined || isText(value.verificationRef)) && (value.errorCode === undefined || isText(value.errorCode, 128)); }
export function isPcMobileCollaborationMessageV1(value: unknown): value is PcMobileCollaborationMessageV1 {
  if (!isRecord(value) || !hasOnly(value, ["schemaVersion", "messageId", "kind", "collaborationId", "senderId", "sequence", "task", "payload", "createdAt"])) return false;
  if (value.schemaVersion !== PC_MOBILE_COLLABORATION_SCHEMA_VERSION_V1 || !isText(value.messageId) || !isChoice(value.kind, PC_MOBILE_MESSAGE_KINDS_V1)
    || !isText(value.collaborationId) || !isText(value.senderId) || !isInteger(value.sequence, 1) || !isPcMobileTaskBindingV1(value.task) || !isTimestamp(value.createdAt)) return false;
  if (value.payload === undefined) return value.kind === "proposal" || value.kind === "snapshot_request";
  if (value.kind === "artifact_offer") return isPcMobileArtifactOfferV1(value.payload);
  if (value.kind === "artifact_accept") return isPcMobileArtifactAcceptV1(value.payload);
  if (value.kind === "artifact_chunk") return isPcMobileArtifactChunkV1(value.payload);
  if (value.kind === "artifact_complete") return isPcMobileArtifactCompleteV1(value.payload);
  if (value.kind === "receipt") return isPcMobileReceiptV1(value.payload);
  if (value.kind === "snapshot") return isSnapshotPayload(value.payload);
  return isControlPayload(value.payload);
}
export function isPcMobileCollaborationV1(value: unknown): value is PcMobileCollaborationV1 { return isRecord(value) && hasOnly(value, ["schemaVersion", "collaborationId", "state", "task", "pcId", "mobileId", "lastMobileRevision", "lastPcSequence", "lastMobileSequence", "pendingArtifact", "artifactTransfer", "lastReceipt", "updatedAt"]) && value.schemaVersion === PC_MOBILE_COLLABORATION_SCHEMA_VERSION_V1 && isText(value.collaborationId) && isChoice(value.state, PC_MOBILE_COLLABORATION_STATES_V1) && isPcMobileTaskBindingV1(value.task) && isText(value.pcId) && isText(value.mobileId) && isInteger(value.lastMobileRevision) && isInteger(value.lastPcSequence) && (value.lastMobileSequence === undefined || isInteger(value.lastMobileSequence)) && (value.pendingArtifact === undefined || isPcMobileArtifactOfferV1(value.pendingArtifact)) && (value.artifactTransfer === undefined || isPcMobileArtifactTransferV1(value.artifactTransfer)) && (value.lastReceipt === undefined || isPcMobileReceiptV1(value.lastReceipt)) && isTimestamp(value.updatedAt); }
