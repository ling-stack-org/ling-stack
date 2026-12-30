import type {
  MobileDeviceExecutionRecordV1,
  PcMobileCollaborationMessageV1,
  PcMobileCollaborationV1,
  PcMobileReceiptV1,
  PcMobileTaskBindingV1,
} from "@ling-stack/contracts";
import { isPcMobileCollaborationV1, isPcMobileReceiptV1 } from "@ling-stack/contracts";

export class MobileDeviceCollaborationProjectionError extends Error {
  readonly code: "invalid_collaboration" | "missing_attempt" | "target_changed" | "invalid_receipt";

  constructor(code: "invalid_collaboration" | "missing_attempt" | "target_changed" | "invalid_receipt", message: string) {
    super(message);
    this.code = code;
    this.name = "MobileDeviceCollaborationProjectionError";
  }
}

export function matchesMobileTaskAuthorization(record: MobileDeviceExecutionRecordV1, task: PcMobileTaskBindingV1): boolean {
  return record.taskId === task.taskId && record.ownerId === task.mobileOwnerId
    && record.targetDeviceId === task.targetDeviceId && record.binding.connectionRevision === task.targetConnectionRevision
    && record.binding.targetAuthorizationRevision === task.mobileAuthorizationRevision
    && record.foreground === "active" && record.osPermission === "granted" && record.targetAuthorization === "granted";
}

/** Projects the phone-owned execution journal into the signed PC-Mobile message contract. */
export function projectMobileExecutionReceiptV1(input: {
  readonly record: MobileDeviceExecutionRecordV1;
  readonly collaboration: PcMobileCollaborationV1;
}): PcMobileReceiptV1 | undefined {
  const { record, collaboration } = input;
  if (!isPcMobileCollaborationV1(collaboration)) {
    throw new MobileDeviceCollaborationProjectionError("invalid_collaboration", "PC-Mobile collaboration is invalid");
  }
  if (collaboration.mobileId !== record.ownerId || !matchesMobileTaskAuthorization(record, collaboration.task)) {
    throw new MobileDeviceCollaborationProjectionError("target_changed", "Mobile execution does not match the collaboration target");
  }
  const attempt = record.currentAttempt;
  if (!attempt) return undefined;
  const receipt = record.lastReceipt;
  const verification = record.lastVerification;
  const status = verification?.status === "verified" || record.taskStatus === "succeeded"
    ? "succeeded"
    : verification?.status === "failed" || record.taskStatus === "failed"
      ? "failed"
      : record.taskStatus === "unknown" || attempt.status === "unknown" || receipt?.status === "uncertain"
        ? "unknown"
        : "accepted";
  const projected: PcMobileReceiptV1 = {
    taskId: record.taskId,
    attemptId: attempt.attemptId,
    actionId: attempt.actionId,
    status,
    mobileJournalRevision: record.journal.at(-1)?.sequence ?? 0,
    observedAt: record.updatedAt,
    ...(verification?.status === "verified" ? { verificationRef: verification.observationIds[0] } : {}),
    ...(receipt?.errorCode ? { errorCode: receipt.errorCode } : {}),
  };
  if (!isPcMobileReceiptV1(projected)) {
    throw new MobileDeviceCollaborationProjectionError("invalid_receipt", "Projected Mobile receipt is invalid");
  }
  return projected;
}

export function projectMobileExecutionReceiptMessageV1(input: {
  readonly record: MobileDeviceExecutionRecordV1;
  readonly collaboration: PcMobileCollaborationV1;
  readonly messageId: string;
  readonly sequence: number;
  readonly createdAt: string;
}): PcMobileCollaborationMessageV1 | undefined {
  const receipt = projectMobileExecutionReceiptV1(input);
  if (!receipt) return undefined;
  const message: PcMobileCollaborationMessageV1 = {
    schemaVersion: "1.0",
    messageId: input.messageId,
    kind: "receipt",
    collaborationId: input.collaboration.collaborationId,
    senderId: input.record.ownerId,
    sequence: input.sequence,
    task: input.collaboration.task,
    payload: receipt,
    createdAt: input.createdAt,
  };
  return message;
}
