import {
  CONVERSATION_VISUALIZATION_MAX_BYTES,
  CONVERSATION_VISUALIZATION_MAX_HEIGHT,
  isConversationVisualizationId,
  REMOTE_ERROR_CODES_V1,
  REMOTE_LIFECYCLE_COMMAND_TYPES_V1,
  REMOTE_PROTOCOL_LIMITS,
  REMOTE_VISUALIZATION_CHUNK_BYTES,
  REMOTE_VISUALIZATION_V1_MAX_HEIGHT,
  DEVICE_ERROR_CODES_V1,
  DEVICE_KINDS_V1,
  DEVICE_LIFECYCLE_STATUSES_V1,
  DEVICE_OBSERVATION_QUALITIES_V1,
  DEVICE_TASK_STATUSES_V1,
  DEVICE_TRANSPORTS_V1,
  isCapabilityDescriptorV1,
  type RemoteCommandAcceptedV1,
  type RemoteCommandCompletedV1,
  type RemoteCommandFailedV1,
  type RemoteCommandResultV1,
  type RemoteErrorV1,
  type RemoteLifecycleCommandTypeV1,
  type RemoteSecurityRevokedV1,
  type RemoteServerEventPayloadMapV1,
  type RemoteServerEventTypeV1,
  type RemoteSessionReadyV1,
  type RemoteStreamResyncRequiredV1,
  type RemoteWorkspaceBindingChangedV1,
  type RemoteDeviceCapabilitiesSnapshotV1,
  type RemoteDeviceListSnapshotV1,
  type RemoteRegisterReadReviewV1,
  type RemoteDeviceTaskSnapshotV1,
} from "@ling-stack/contracts";

import { RemoteProtocolError } from "../errors.js";
import { validateRemoteMobileDeviceEventV1 } from "./mobile-device-event.js";
import { validatePairedWebRtcProfileV1 } from "../ling-server-ice.js";
import { validateRemoteArtifactPreparationV1 } from "./artifact-delivery.js";
import { validateRemoteResourceChunkV1, validateRemoteResourcePreparationV1 } from "./resource-delivery.js";
import { validateRemoteOwnerReceiptPreparationV1 } from "./owner-receipt.js";
import { validatePolicySummary } from "./policy.js";
import {
  validateConversationDelta,
  validateConversationListSnapshot,
  validateConversationSnapshot,
  validateUserProfile,
  validateWorkspaceSummary,
} from "./projections.js";
import {
  assertStrictKeys,
  expectBoolean,
  expectEnum,
  expectIdentifier,
  expectLiteral,
  expectRecord,
  expectRfc3339,
  expectSafeInteger,
  expectString,
  expectArray,
} from "./primitives.js";

function validateCommandResult(value: unknown, path: string): RemoteCommandResultV1 {
  const record = expectRecord(value, path);
  const kind = expectEnum(record.kind, [
    "pong",
    "subscribed",
    "unsubscribed",
    "snapshot_requested",
    "conversation_list_requested",
    "conversation_opened",
    "conversation_visualization",
    "conversation_visualization_chunk",
    "message_created",
    "conversation_marked_read",
    "profile_read_requested",
    "profile_updated",
    "device_unpaired",
    "device_list_requested",
    "device_register_read_review",
    "device_event_ack",
    "device_owner_receipt_preparation",
    "device_artifact_preparation",
    "device_resource_preparation",
    "device_resource_chunk",
    "device_resource_ack",
    "webrtc_profile",
    "device_capabilities_requested",
    "device_task_status_requested",
    "device_task_approval_requested",
    "device_task_revocation_requested",
  ] as const, `${path}.kind`);
  switch (kind) {
    case "pong":
      assertStrictKeys(record, ["kind", "nonce"], [], path);
      return { kind, nonce: expectIdentifier(record.nonce, `${path}.nonce`) };
    case "subscribed":
      assertStrictKeys(record, ["kind", "snapshotRequired"], [], path);
      return { kind, snapshotRequired: expectBoolean(record.snapshotRequired, `${path}.snapshotRequired`) };
    case "unsubscribed":
    case "snapshot_requested":
    case "conversation_list_requested":
    case "profile_read_requested":
    case "device_unpaired":
    case "device_list_requested":
      assertStrictKeys(record, ["kind"], [], path);
      return { kind };
    case "webrtc_profile":
      assertStrictKeys(record, ["kind", "profile"], [], path);
      return { kind, profile: record.profile === null ? null : validatePairedWebRtcProfileV1(record.profile) };
    case "device_event_ack":
      assertStrictKeys(record, ["kind", "status", "event"], [], path);
      return {
        kind,
        status: expectEnum(record.status, ["appended", "duplicate"], path + ".status"),
        event: validateRemoteMobileDeviceEventV1(record.event, path + ".event"),
      };
    case "device_resource_preparation":
      assertStrictKeys(record, ["kind", "preparation"], [], path);
      return { kind, preparation: validateRemoteResourcePreparationV1(record.preparation, path + ".preparation") };
    case "device_resource_chunk":
      assertStrictKeys(record, ["kind", "chunk"], [], path);
      return { kind, chunk: validateRemoteResourceChunkV1(record.chunk, path + ".chunk") };
    case "device_resource_ack":
      assertStrictKeys(record, ["kind", "operationId", "deliveryId", "state"], [], path);
      return {
        kind,
        operationId: expectIdentifier(record.operationId, path + ".operationId"),
        deliveryId: expectIdentifier(record.deliveryId, path + ".deliveryId"),
        state: expectEnum(record.state, ["active", "failed", "rolled_back"], path + ".state"),
      };
    case "device_artifact_preparation":
      assertStrictKeys(record, ["kind", "preparation"], [], path);
      return { kind, preparation: validateRemoteArtifactPreparationV1(record.preparation, path + ".preparation") };
    case "device_owner_receipt_preparation":
      assertStrictKeys(record, ["kind", "preparation"], [], path);
      return { kind, preparation: validateRemoteOwnerReceiptPreparationV1(record.preparation, path + ".preparation") };
    case "device_register_read_review":
      assertStrictKeys(record, ["kind", "reads"], [], path);
      return { kind, reads: expectArray(record.reads, path + ".reads", validateRegisterReadReview, { maxItems: 64 }) };
    case "device_capabilities_requested":
      assertStrictKeys(record, ["kind", "deviceId"], [], path);
      return { kind, deviceId: expectIdentifier(record.deviceId, `${path}.deviceId`) };
    case "device_task_status_requested":
      assertStrictKeys(record, ["kind", "taskId"], [], path);
      return { kind, taskId: expectIdentifier(record.taskId, `${path}.taskId`) };
    case "device_task_approval_requested":
      assertStrictKeys(record, ["kind", "taskId", "actionId"], [], path);
      return {
        kind,
        taskId: expectIdentifier(record.taskId, `${path}.taskId`),
        actionId: expectIdentifier(record.actionId, `${path}.actionId`),
      };
    case "device_task_revocation_requested":
      assertStrictKeys(record, ["kind", "taskId"], ["actionId"], path);
      return {
        kind,
        taskId: expectIdentifier(record.taskId, `${path}.taskId`),
        ...(record.actionId === undefined ? {} : { actionId: expectIdentifier(record.actionId, `${path}.actionId`) }),
      };
    case "conversation_opened":
      assertStrictKeys(record, ["kind", "conversationId"], [], path);
      return { kind, conversationId: expectIdentifier(record.conversationId, `${path}.conversationId`) };
    case "conversation_visualization":
    case "conversation_visualization_chunk": {
      const chunked = kind === "conversation_visualization_chunk";
      assertStrictKeys(record, ["kind", "document"], [], path);
      const docPath = `${path}.document`;
      const doc = expectRecord(record.document, docPath);
      assertStrictKeys(doc, ["artifactId", "title", "summary", "layout", "interaction", "preferredHeight", "sha256", "sizeBytes", "htmlBase64Url",
        ...(chunked ? ["offset"] : [])], [], docPath);
      const sizeBytes = expectSafeInteger(doc.sizeBytes, `${docPath}.sizeBytes`, {
        minimum: 1, maximum: chunked ? CONVERSATION_VISUALIZATION_MAX_BYTES : REMOTE_VISUALIZATION_CHUNK_BYTES,
      });
      const offset = chunked ? expectSafeInteger(doc.offset, `${docPath}.offset`, { minimum: 0, maximum: sizeBytes - 1 }) : 0;
      if (offset % REMOTE_VISUALIZATION_CHUNK_BYTES !== 0) {
        throw new RemoteProtocolError("invalid_field", "Invalid visualization chunk offset", `${docPath}.offset`);
      }
      const base64Length = Math.ceil(Math.min(sizeBytes - offset, REMOTE_VISUALIZATION_CHUNK_BYTES) * 4 / 3);
      if (!isConversationVisualizationId(doc.artifactId) || typeof doc.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(doc.sha256)
        || typeof doc.htmlBase64Url !== "string" || doc.htmlBase64Url.length !== base64Length || !/^[A-Za-z0-9_-]+$/u.test(doc.htmlBase64Url)) {
        throw new RemoteProtocolError("invalid_field", "Invalid visualization content encoding", docPath);
      }
      const document = {
        artifactId: doc.artifactId, sha256: doc.sha256, sizeBytes, htmlBase64Url: doc.htmlBase64Url,
        title: expectString(doc.title, `${docPath}.title`, { minBytes: 1, maxBytes: 240 }),
        summary: expectString(doc.summary, `${docPath}.summary`, { minBytes: 1, maxBytes: 768 }),
        layout: expectEnum(doc.layout, ["standard", "wide"] as const, `${docPath}.layout`),
        interaction: expectEnum(doc.interaction, ["native", "script"] as const, `${docPath}.interaction`),
        preferredHeight: expectSafeInteger(doc.preferredHeight, `${docPath}.preferredHeight`, {
          minimum: 160, maximum: chunked ? CONVERSATION_VISUALIZATION_MAX_HEIGHT : REMOTE_VISUALIZATION_V1_MAX_HEIGHT,
        }),
      };
      return chunked ? { kind, document: { ...document, offset } } : { kind, document };
    }
    case "message_created":
      assertStrictKeys(record, ["kind", "conversationId", "messageId"], [], path);
      return {
        kind,
        conversationId: expectIdentifier(record.conversationId, `${path}.conversationId`),
        messageId: expectIdentifier(record.messageId, `${path}.messageId`),
      };
    case "conversation_marked_read":
      assertStrictKeys(record, ["kind", "conversationId", "readThroughActivitySeq"], [], path);
      return {
        kind,
        conversationId: expectIdentifier(record.conversationId, `${path}.conversationId`),
        readThroughActivitySeq: expectSafeInteger(record.readThroughActivitySeq, `${path}.readThroughActivitySeq`, { minimum: 0 }),
      };
    case "profile_updated":
      assertStrictKeys(record, ["kind", "revision"], [], path);
      return { kind, revision: expectSafeInteger(record.revision, `${path}.revision`, { minimum: 0 }) };
  }
}

function validateRemoteError(value: unknown, path: string): RemoteErrorV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["code", "message", "retryable"], [], path);
  return {
    code: expectEnum(record.code, REMOTE_ERROR_CODES_V1, `${path}.code`),
    message: expectString(record.message, `${path}.message`, {
      minBytes: 1,
      maxBytes: REMOTE_PROTOCOL_LIMITS.maxSafeMessageBytes,
    }),
    retryable: expectBoolean(record.retryable, `${path}.retryable`),
  };
}

function validateSessionReady(value: unknown, path: string): RemoteSessionReadyV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["deviceId", "protocolVersion", "policy", "connectedAt"], [], path);
  return {
    deviceId: expectIdentifier(record.deviceId, `${path}.deviceId`),
    protocolVersion: expectLiteral(record.protocolVersion, 1, `${path}.protocolVersion`),
    policy: validatePolicySummary(record.policy, `${path}.policy`),
    connectedAt: expectRfc3339(record.connectedAt, `${path}.connectedAt`),
  };
}

function validateCommandAccepted(value: unknown, path: string): RemoteCommandAcceptedV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["commandId", "commandType", "acceptedAt"], [], path);
  return {
    commandId: expectIdentifier(record.commandId, `${path}.commandId`),
    commandType: expectEnum(record.commandType, REMOTE_LIFECYCLE_COMMAND_TYPES_V1, `${path}.commandType`),
    acceptedAt: expectRfc3339(record.acceptedAt, `${path}.acceptedAt`),
  };
}

const EXPECTED_RESULT_KINDS: Record<RemoteLifecycleCommandTypeV1, RemoteCommandResultV1["kind"]> = {
  "session.ping": "pong",
  "stream.subscribe": "subscribed",
  "stream.unsubscribe": "unsubscribed",
  "snapshot.request": "snapshot_requested",
  "conversation.list": "conversation_list_requested",
  "conversation.open": "conversation_opened",
  "conversation.visualization.read": "conversation_visualization",
  "conversation.visualization.read_chunk": "conversation_visualization_chunk",
  "conversation.send_text": "message_created",
  "conversation.mark_read": "conversation_marked_read",
  "profile.read": "profile_read_requested",
  "profile.update": "profile_updated",
  "security.unpair": "device_unpaired",
  "device.list": "device_list_requested",
  "device.reads.review": "device_register_read_review",
  "device.events.append": "device_event_ack",
  "device.artifact.prepare": "device_artifact_preparation",
  "device.resource.prepare": "device_resource_preparation",
  "device.resource.read_chunk": "device_resource_chunk",
  "device.resource.complete": "device_resource_ack",
  "device.owner_receipt.prepare": "device_owner_receipt_preparation",
  "connectivity.profile.read": "webrtc_profile",
  "device.capabilities": "device_capabilities_requested",
  "device.task.status": "device_task_status_requested",
  "device.task.approve": "device_task_approval_requested",
  "device.task.revoke": "device_task_revocation_requested",
};

function validateCommandCompleted(value: unknown, path: string): RemoteCommandCompletedV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["commandId", "commandType", "result", "completedAt"], [], path);
  const commandType = expectEnum(record.commandType, REMOTE_LIFECYCLE_COMMAND_TYPES_V1, `${path}.commandType`);
  const result = validateCommandResult(record.result, `${path}.result`);
  if (result.kind !== EXPECTED_RESULT_KINDS[commandType]) {
    throw new RemoteProtocolError("invalid_field", "Command result does not match command type", `${path}.result.kind`);
  }
  return {
    commandId: expectIdentifier(record.commandId, `${path}.commandId`),
    commandType,
    result,
    completedAt: expectRfc3339(record.completedAt, `${path}.completedAt`),
  } as RemoteCommandCompletedV1;
}

function validateCommandFailed(value: unknown, path: string): RemoteCommandFailedV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["commandId", "commandType", "error", "failedAt"], [], path);
  return {
    commandId: expectIdentifier(record.commandId, `${path}.commandId`),
    commandType: expectEnum(record.commandType, REMOTE_LIFECYCLE_COMMAND_TYPES_V1, `${path}.commandType`),
    error: validateRemoteError(record.error, `${path}.error`),
    failedAt: expectRfc3339(record.failedAt, `${path}.failedAt`),
  } as RemoteCommandFailedV1;
}

function validateResyncRequired(value: unknown, path: string): RemoteStreamResyncRequiredV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["reason", "requiredAt"], [], path);
  return {
    reason: expectEnum(record.reason, [
      "cursor_missing",
      "cursor_stale",
      "sequence_gap",
      "buffer_overflow",
      "generation_changed",
    ] as const, `${path}.reason`),
    requiredAt: expectRfc3339(record.requiredAt, `${path}.requiredAt`),
  };
}

function validateSecurityRevoked(value: unknown, path: string): RemoteSecurityRevokedV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["reason", "revokedAt"], [], path);
  return {
    reason: expectEnum(record.reason, ["revoked", "replaced", "disabled", "identity_reset"] as const, `${path}.reason`),
    revokedAt: expectRfc3339(record.revokedAt, `${path}.revokedAt`),
  };
}

function validateBindingChanged(value: unknown, path: string): RemoteWorkspaceBindingChangedV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["previousWorkspaceBindingId", "changedAt"], ["nextWorkspaceBindingId"], path);
  return {
    previousWorkspaceBindingId: expectIdentifier(record.previousWorkspaceBindingId, `${path}.previousWorkspaceBindingId`),
    ...(record.nextWorkspaceBindingId === undefined ? {} : {
      nextWorkspaceBindingId: expectIdentifier(record.nextWorkspaceBindingId, `${path}.nextWorkspaceBindingId`),
    }),
    changedAt: expectRfc3339(record.changedAt, `${path}.changedAt`),
  };
}

function isJsonValue(value: unknown): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (typeof value !== "object") return false;
  return Object.values(value as Record<string, unknown>).every(isJsonValue);
}

function validateDeviceSummary(value: unknown, path: string): RemoteDeviceListSnapshotV1["devices"][number] {
  const record = expectRecord(value, path);
  assertStrictKeys(record, [
    "deviceId", "displayName", "kind", "lifecycleStatus", "adapterId", "adapterVersion",
    "transports", "profileRevision",
  ], ["lastSeenAt"], path);
  const transports = expectArray(record.transports, `${path}.transports`, (item, itemPath) =>
    expectEnum(item, DEVICE_TRANSPORTS_V1, itemPath), { minItems: 1, maxItems: DEVICE_TRANSPORTS_V1.length });
  return {
    deviceId: expectIdentifier(record.deviceId, `${path}.deviceId`),
    displayName: expectString(record.displayName, `${path}.displayName`, { minBytes: 1, maxBytes: 320 }),
    kind: expectEnum(record.kind, DEVICE_KINDS_V1, `${path}.kind`),
    lifecycleStatus: expectEnum(record.lifecycleStatus, DEVICE_LIFECYCLE_STATUSES_V1, `${path}.lifecycleStatus`),
    adapterId: expectIdentifier(record.adapterId, `${path}.adapterId`),
    adapterVersion: expectIdentifier(record.adapterVersion, `${path}.adapterVersion`),
    transports,
    profileRevision: expectIdentifier(record.profileRevision, `${path}.profileRevision`),
    ...(record.lastSeenAt === undefined ? {} : { lastSeenAt: expectRfc3339(record.lastSeenAt, `${path}.lastSeenAt`) }),
  };
}

function validateDeviceListSnapshot(value: unknown, path: string): RemoteDeviceListSnapshotV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["workspaceId", "devices", "generatedAt"], [], path);
  return {
    workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
    devices: expectArray(record.devices, `${path}.devices`, validateDeviceSummary, {
      maxItems: 500,
    }),
    generatedAt: expectRfc3339(record.generatedAt, `${path}.generatedAt`),
  };
}

function validateDeviceCapabilitiesSnapshot(value: unknown, path: string): RemoteDeviceCapabilitiesSnapshotV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, [
    "deviceId", "snapshotId", "adapterId", "adapterVersion", "connectionRevision",
    "capabilities", "observedAt", "freshnessUntil",
  ], [], path);
  const capabilities = expectArray(record.capabilities, `${path}.capabilities`, (item, itemPath) => {
    if (!isCapabilityDescriptorV1(item)) {
      throw new RemoteProtocolError("invalid_field", "Invalid device capability descriptor", itemPath);
    }
    return item;
  }, { maxItems: 256 });
  const observedAt = expectRfc3339(record.observedAt, `${path}.observedAt`);
  const freshnessUntil = expectRfc3339(record.freshnessUntil, `${path}.freshnessUntil`);
  if (Date.parse(freshnessUntil) < Date.parse(observedAt)) {
    throw new RemoteProtocolError("invalid_time", "Capability freshness precedes observation", `${path}.freshnessUntil`);
  }
  return {
    deviceId: expectIdentifier(record.deviceId, `${path}.deviceId`),
    snapshotId: expectIdentifier(record.snapshotId, `${path}.snapshotId`),
    adapterId: expectIdentifier(record.adapterId, `${path}.adapterId`),
    adapterVersion: expectIdentifier(record.adapterVersion, `${path}.adapterVersion`),
    connectionRevision: expectIdentifier(record.connectionRevision, `${path}.connectionRevision`),
    capabilities,
    observedAt,
    freshnessUntil,
  };
}

function validateDeviceObservation(value: unknown, path: string): RemoteDeviceTaskSnapshotV1["observations"][number] {
  const record = expectRecord(value, path);
  assertStrictKeys(record, [
    "id", "subjectId", "source", "observedAt", "receivedAt", "freshnessUntil",
    "quality", "provenance", "redactionClass",
  ], ["value"], path);
  const provenance = expectArray(record.provenance, `${path}.provenance`, (item, itemPath) =>
    expectIdentifier(item, itemPath), { maxItems: 32 });
  const redactionClass = expectEnum(record.redactionClass, ["public", "sensitive", "secret_adjacent"] as const, `${path}.redactionClass`);
  if (record.value !== undefined && !isJsonValue(record.value)) {
    throw new RemoteProtocolError("invalid_field", "Observation value is not JSON", `${path}.value`);
  }
  if (record.value !== undefined && redactionClass !== "public") {
    throw new RemoteProtocolError("invalid_field", "Sensitive observations cannot carry a remote value", `${path}.value`);
  }
  const observedAt = expectRfc3339(record.observedAt, `${path}.observedAt`);
  const receivedAt = expectRfc3339(record.receivedAt, `${path}.receivedAt`);
  const freshnessUntil = expectRfc3339(record.freshnessUntil, `${path}.freshnessUntil`);
  if (Date.parse(receivedAt) < Date.parse(observedAt) || Date.parse(freshnessUntil) < Date.parse(observedAt)) {
    throw new RemoteProtocolError("invalid_time", "Observation timestamps are inconsistent", path);
  }
  return {
    id: expectIdentifier(record.id, `${path}.id`),
    subjectId: expectIdentifier(record.subjectId, `${path}.subjectId`),
    source: expectIdentifier(record.source, `${path}.source`),
    ...(record.value === undefined ? {} : { value: record.value as RemoteDeviceTaskSnapshotV1["observations"][number]["value"] }),
    observedAt,
    receivedAt,
    freshnessUntil,
    quality: expectEnum(record.quality, DEVICE_OBSERVATION_QUALITIES_V1, `${path}.quality`),
    provenance,
    redactionClass,
  };
}

function validateDeviceAttempt(value: unknown, path: string): RemoteDeviceTaskSnapshotV1["attempts"][number] {
  const record = expectRecord(value, path);
  assertStrictKeys(record, [
    "attemptId", "actionId", "targetDeviceId", "ownerKind", "ownerId", "dispatchIntentAt",
    "status", "observationIds",
  ], ["receiptStatus", "errorCode", "verificationStatus"], path);
  const observationIds = expectArray(record.observationIds, `${path}.observationIds`, (item, itemPath) =>
    expectIdentifier(item, itemPath), { maxItems: 256 });
  return {
    attemptId: expectIdentifier(record.attemptId, `${path}.attemptId`),
    actionId: expectIdentifier(record.actionId, `${path}.actionId`),
    targetDeviceId: expectIdentifier(record.targetDeviceId, `${path}.targetDeviceId`),
    ownerKind: expectEnum(record.ownerKind, ["daemon", "mobile", "edge"] as const, `${path}.ownerKind`),
    ownerId: expectIdentifier(record.ownerId, `${path}.ownerId`),
    dispatchIntentAt: expectRfc3339(record.dispatchIntentAt, `${path}.dispatchIntentAt`),
    status: expectEnum(record.status, ["prepared", "dispatched", "completed", "failed", "unknown", "cancelled"] as const, `${path}.status`),
    ...(record.receiptStatus === undefined ? {} : { receiptStatus: expectEnum(record.receiptStatus, ["accepted", "completed", "rejected", "uncertain"] as const, `${path}.receiptStatus`) }),
    ...(record.errorCode === undefined ? {} : { errorCode: expectEnum(record.errorCode, DEVICE_ERROR_CODES_V1, `${path}.errorCode`) }),
    ...(record.verificationStatus === undefined ? {} : { verificationStatus: expectEnum(record.verificationStatus, ["verified", "failed", "not_evaluable"] as const, `${path}.verificationStatus`) }),
    observationIds,
  };
}

function validateRegisterReadReview(value: unknown, path: string): RemoteRegisterReadReviewV1 {
  const r = expectRecord(value, path);
  assertStrictKeys(r, ["taskId", "actionId", "targetLabel", "unitId", "functionCode", "address", "quantity", "shareReading", "status", "expiresAt"], ["approval", "values", "endpointLabel", "impact", "verification", "recovery"], path);
  const code = expectSafeInteger(r.functionCode, path + ".functionCode", { minimum: 3, maximum: 4 });
  const address = expectSafeInteger(r.address, path + ".address", { minimum: 0, maximum: 65535 });
  const quantity = expectSafeInteger(r.quantity, path + ".quantity", { minimum: 1, maximum: Math.min(125, 65536 - address) });
  const shareReading = expectBoolean(r.shareReading, path + ".shareReading");
  const status = expectEnum(r.status, DEVICE_TASK_STATUSES_V1, path + ".status");
  const approval = r.approval === undefined ? undefined : expectRecord(r.approval, path + ".approval");
  if (approval) {
    assertStrictKeys(approval, ["capabilitySnapshotId", "connectionRevision", "normalizedInputDigest"], [], path + ".approval");
    if (status !== "awaiting_approval" || typeof approval.normalizedInputDigest !== "string" || !/^[a-f0-9]{64}$/.test(approval.normalizedInputDigest)) {
      throw new RemoteProtocolError("invalid_field", "Invalid register read approval reference", path);
    }
  }
  if (r.values !== undefined && (!shareReading || status !== "succeeded")) throw new RemoteProtocolError("invalid_field", "Register values are valid only for a completed shared read", path);
  return {
    taskId: expectIdentifier(r.taskId, path + ".taskId"), actionId: expectIdentifier(r.actionId, path + ".actionId"),
    targetLabel: expectString(r.targetLabel, path + ".targetLabel", { minBytes: 1, maxBytes: 512 }),
    ...(r.endpointLabel === undefined ? {} : { endpointLabel: expectString(r.endpointLabel, path + ".endpointLabel", { minBytes: 1, maxBytes: 512 }) }),
    ...(r.impact === undefined ? {} : { impact: expectEnum(r.impact, ["read_only", "reversible", "mutating", "irreversible", "critical"] as const, path + ".impact") }),
    ...(r.verification === undefined ? {} : { verification: expectString(r.verification, path + ".verification", { minBytes: 1, maxBytes: 512 }) }),
    ...(r.recovery === undefined ? {} : { recovery: expectString(r.recovery, path + ".recovery", { minBytes: 1, maxBytes: 512 }) }),
    unitId: expectSafeInteger(r.unitId, path + ".unitId", { minimum: 0, maximum: 255 }), functionCode: code as 3 | 4,
    address, quantity, shareReading, status, expiresAt: expectRfc3339(r.expiresAt, path + ".expiresAt"),
    ...(approval && { approval: {
      capabilitySnapshotId: expectIdentifier(approval.capabilitySnapshotId, path + ".approval.capabilitySnapshotId"),
      connectionRevision: expectIdentifier(approval.connectionRevision, path + ".approval.connectionRevision"),
      normalizedInputDigest: approval.normalizedInputDigest as string,
    } }),
    ...(r.values !== undefined && { values: expectArray(r.values, path + ".values",
      (v, p) => expectSafeInteger(v, p, { minimum: 0, maximum: 65535 }), { minItems: quantity, maxItems: quantity }) }),
  };
}

function validateDeviceTaskSnapshot(value: unknown, path: string): RemoteDeviceTaskSnapshotV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, [
    "taskId", "ownerKind", "ownerId", "targetDeviceIds", "status", "capabilitySnapshotIds",
    "createdAt", "updatedAt", "attempts", "observations", "generatedAt",
  ], ["currentActionId", "lastVerificationId"], path);
  const targetDeviceIds = expectArray(record.targetDeviceIds, `${path}.targetDeviceIds`, (item, itemPath) =>
    expectIdentifier(item, itemPath), { minItems: 1, maxItems: 64 });
  const capabilitySnapshotIds = expectArray(record.capabilitySnapshotIds, `${path}.capabilitySnapshotIds`, (item, itemPath) =>
    expectIdentifier(item, itemPath), { minItems: 1, maxItems: 256 });
  return {
    taskId: expectIdentifier(record.taskId, `${path}.taskId`),
    ownerKind: expectEnum(record.ownerKind, ["daemon", "mobile", "edge"] as const, `${path}.ownerKind`),
    ownerId: expectIdentifier(record.ownerId, `${path}.ownerId`),
    targetDeviceIds,
    status: expectEnum(record.status, DEVICE_TASK_STATUSES_V1, `${path}.status`),
    capabilitySnapshotIds,
    createdAt: expectRfc3339(record.createdAt, `${path}.createdAt`),
    updatedAt: expectRfc3339(record.updatedAt, `${path}.updatedAt`),
    ...(record.currentActionId === undefined ? {} : { currentActionId: expectIdentifier(record.currentActionId, `${path}.currentActionId`) }),
    ...(record.lastVerificationId === undefined ? {} : { lastVerificationId: expectIdentifier(record.lastVerificationId, `${path}.lastVerificationId`) }),
    attempts: expectArray(record.attempts, `${path}.attempts`, validateDeviceAttempt, { maxItems: 256 }),
    observations: expectArray(record.observations, `${path}.observations`, validateDeviceObservation, { maxItems: 1_000 }),
    generatedAt: expectRfc3339(record.generatedAt, `${path}.generatedAt`),
  };
}

export function validateServerPayload<TType extends RemoteServerEventTypeV1>(
  type: TType,
  value: unknown,
  path: string,
): RemoteServerEventPayloadMapV1[TType] {
  let payload: RemoteServerEventPayloadMapV1[RemoteServerEventTypeV1];
  switch (type) {
    case "session.ready":
      payload = validateSessionReady(value, path);
      break;
    case "workspace.summary":
      payload = validateWorkspaceSummary(value, path);
      break;
    case "conversation.list_snapshot":
      payload = validateConversationListSnapshot(value, path);
      break;
    case "conversation.snapshot":
      payload = validateConversationSnapshot(value, path);
      break;
    case "conversation.delta":
      payload = validateConversationDelta(value, path);
      break;
    case "profile.snapshot":
      payload = validateUserProfile(value, path);
      break;
    case "command.accepted":
      payload = validateCommandAccepted(value, path);
      break;
    case "command.completed":
      payload = validateCommandCompleted(value, path);
      break;
    case "command.failed":
      payload = validateCommandFailed(value, path);
      break;
    case "stream.resync_required":
      payload = validateResyncRequired(value, path);
      break;
    case "security.revoked":
      payload = validateSecurityRevoked(value, path);
      break;
    case "workspace.binding_changed":
      payload = validateBindingChanged(value, path);
      break;
    case "device.list_snapshot":
      payload = validateDeviceListSnapshot(value, path);
      break;
    case "device.capabilities_snapshot":
      payload = validateDeviceCapabilitiesSnapshot(value, path);
      break;
    case "device.task_snapshot":
      payload = validateDeviceTaskSnapshot(value, path);
      break;
  }
  return payload as RemoteServerEventPayloadMapV1[TType];
}
