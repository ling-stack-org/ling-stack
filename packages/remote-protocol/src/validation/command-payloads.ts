import {
  CONVERSATION_VISUALIZATION_MAX_BYTES,
  REMOTE_PROTOCOL_LIMITS,
  REMOTE_VISUALIZATION_CHUNK_BYTES,
  isConversationVisualizationId,
  isPcMobileTaskBindingV1,
  type RemoteClientCommandPayloadMapV1,
  type RemoteClientCommandTypeV1,
  type RemoteStreamScopeV1,
} from "@ling-stack/contracts";

import { RemoteProtocolError } from "../errors.js";
import { validateRemoteArtifactSelectionV1 } from "./artifact-delivery.js";
import {
  validateRemoteResourceReceiptV1, validateRemoteResourceRelayBindingV1, validateRemoteResourceSelectionV1,
  validateResourceChunkOffset,
} from "./resource-delivery.js";
import { validateRemoteMobileDeviceEventV1 } from "./mobile-device-event.js";
import {
  assertStrictKeys,
  expectAvatarDataUrl,
  expectEnum,
  expectIdentifier,
  expectRecord,
  expectRfc3339,
  expectSafeInteger,
  expectString,
  validateResumeCursor,
} from "./primitives.js";

function validateStreamScope(value: unknown, path: string): RemoteStreamScopeV1 {
  const record = expectRecord(value, path);
  const kind = expectEnum(record.kind, ["workspace", "conversation"] as const, `${path}.kind`);
  if (kind === "workspace") {
    assertStrictKeys(record, ["kind", "workspaceId"], [], path);
    return {
      kind,
      workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
    };
  }
  assertStrictKeys(record, ["kind", "workspaceId", "conversationId"], [], path);
  return {
    kind,
    workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
    conversationId: expectIdentifier(record.conversationId, `${path}.conversationId`),
  };
}

function validateCommandRetryWindow(issuedAt: string, retryUntil: string, path: string): void {
  const issuedAtMs = Date.parse(issuedAt);
  const retryUntilMs = Date.parse(retryUntil);
  if (
    retryUntilMs <= issuedAtMs
    || retryUntilMs - issuedAtMs > REMOTE_PROTOCOL_LIMITS.maxCommandRetryWindowMs
  ) {
    throw new RemoteProtocolError("invalid_time", "Command retry window is outside the protocol limit", path);
  }
}

function expectHexDigest(value: unknown, path: string): string {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/u.test(value)) {
    throw new RemoteProtocolError("invalid_field", "Expected a lowercase SHA-256 hex digest", path);
  }
  return value;
}

export function validateClientPayload<TType extends RemoteClientCommandTypeV1>(
  type: TType,
  value: unknown,
  path: string,
): RemoteClientCommandPayloadMapV1[TType] {
  const record = expectRecord(value, path);
  let payload: RemoteClientCommandPayloadMapV1[RemoteClientCommandTypeV1];
  switch (type) {
    case "device.events.append":
      assertStrictKeys(record, ["commandId", "workspaceId", "event"], [], path);
      payload = {
        commandId: expectIdentifier(record.commandId, path + ".commandId"),
        workspaceId: expectIdentifier(record.workspaceId, path + ".workspaceId"),
        event: validateRemoteMobileDeviceEventV1(record.event, path + ".event"),
      };
      break;
    case "device.resource.prepare":
      assertStrictKeys(record, ["commandId", "workspaceId", "selection"], [], path);
      payload = {
        commandId: expectIdentifier(record.commandId, path + ".commandId"),
        workspaceId: expectIdentifier(record.workspaceId, path + ".workspaceId"),
        selection: validateRemoteResourceSelectionV1(record.selection, path + ".selection"),
      };
      break;
    case "device.resource.read_chunk": {
      assertStrictKeys(record, ["commandId", "workspaceId", "binding", "offset"], [], path);
      const binding = validateRemoteResourceRelayBindingV1(record.binding, path + ".binding");
      payload = {
        commandId: expectIdentifier(record.commandId, path + ".commandId"),
        workspaceId: expectIdentifier(record.workspaceId, path + ".workspaceId"),
        binding,
        offset: validateResourceChunkOffset(record.offset, binding.totalBytes, path + ".offset"),
      };
      break;
    }
    case "device.resource.complete":
      assertStrictKeys(record, ["commandId", "workspaceId", "receipt"], [], path);
      payload = {
        commandId: expectIdentifier(record.commandId, path + ".commandId"),
        workspaceId: expectIdentifier(record.workspaceId, path + ".workspaceId"),
        receipt: validateRemoteResourceReceiptV1(record.receipt, path + ".receipt"),
      };
      break;
    case "device.artifact.prepare":
      assertStrictKeys(record, ["commandId", "workspaceId", "selection"], [], path);
      payload = {
        commandId: expectIdentifier(record.commandId, path + ".commandId"),
        workspaceId: expectIdentifier(record.workspaceId, path + ".workspaceId"),
        selection: validateRemoteArtifactSelectionV1(record.selection, path + ".selection"),
      };
      break;
    case "device.owner_receipt.prepare":
      assertStrictKeys(record, ["commandId", "workspaceId", "task"], [], path);
      if (!isPcMobileTaskBindingV1(record.task)) throw new RemoteProtocolError("invalid_field", "Invalid owner receipt task binding", path + ".task");
      payload = { commandId: expectIdentifier(record.commandId, path + ".commandId"), workspaceId: expectIdentifier(record.workspaceId, path + ".workspaceId"), task: record.task };
      break;
    case "session.ping":
      assertStrictKeys(record, ["commandId", "nonce"], [], path);
      payload = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
        nonce: expectIdentifier(record.nonce, `${path}.nonce`),
      };
      break;
    case "security.unpair":
      assertStrictKeys(record, ["commandId"], [], path);
      payload = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
      };
      break;
    case "stream.subscribe":
      assertStrictKeys(record, ["commandId", "scope"], ["resume"], path);
      payload = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
        scope: validateStreamScope(record.scope, `${path}.scope`),
        ...(record.resume === undefined ? {} : { resume: validateResumeCursor(record.resume, `${path}.resume`) }),
      };
      break;
    case "stream.unsubscribe":
      assertStrictKeys(record, ["commandId", "streamId"], [], path);
      payload = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
        streamId: expectIdentifier(record.streamId, `${path}.streamId`),
      };
      break;
    case "stream.ack":
      assertStrictKeys(record, ["streamId", "ackServerSeq"], [], path);
      payload = {
        streamId: expectIdentifier(record.streamId, `${path}.streamId`),
        ackServerSeq: expectSafeInteger(record.ackServerSeq, `${path}.ackServerSeq`, { minimum: 0 }),
      };
      break;
    case "snapshot.request":
      assertStrictKeys(record, ["commandId", "scope"], [], path);
      payload = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
        scope: validateStreamScope(record.scope, `${path}.scope`),
      };
      break;
    case "conversation.list":
    case "connectivity.profile.read":
    case "profile.read":
      assertStrictKeys(record, ["commandId", "workspaceId"], [], path);
      payload = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
        workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
      };
      break;
    case "device.reads.review":
    case "device.list":
      assertStrictKeys(record, ["commandId", "workspaceId"], [], path);
      payload = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
        workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
      };
      break;
    case "device.capabilities":
      assertStrictKeys(record, ["commandId", "workspaceId", "deviceId"], [], path);
      payload = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
        workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
        deviceId: expectIdentifier(record.deviceId, `${path}.deviceId`),
      };
      break;
    case "device.task.status":
      assertStrictKeys(record, ["commandId", "workspaceId", "taskId"], [], path);
      payload = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
        workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
        taskId: expectIdentifier(record.taskId, `${path}.taskId`),
      };
      break;
    case "device.task.approve":
      assertStrictKeys(record, [
        "commandId", "workspaceId", "taskId", "actionId", "approvalId",
        "capabilitySnapshotId", "connectionRevision", "normalizedInputDigest", "approvalExpiresAt",
      ], [], path);
      payload = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
        workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
        taskId: expectIdentifier(record.taskId, `${path}.taskId`),
        actionId: expectIdentifier(record.actionId, `${path}.actionId`),
        approvalId: expectIdentifier(record.approvalId, `${path}.approvalId`),
        capabilitySnapshotId: expectIdentifier(record.capabilitySnapshotId, `${path}.capabilitySnapshotId`),
        connectionRevision: expectIdentifier(record.connectionRevision, `${path}.connectionRevision`),
        normalizedInputDigest: expectHexDigest(record.normalizedInputDigest, `${path}.normalizedInputDigest`),
        approvalExpiresAt: expectRfc3339(record.approvalExpiresAt, `${path}.approvalExpiresAt`),
      };
      break;
    case "device.task.revoke":
      assertStrictKeys(record, ["commandId", "workspaceId", "taskId"], ["actionId"], path);
      payload = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
        workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
        taskId: expectIdentifier(record.taskId, `${path}.taskId`),
        ...(record.actionId === undefined ? {} : { actionId: expectIdentifier(record.actionId, `${path}.actionId`) }),
      };
      break;
    case "conversation.open":
      assertStrictKeys(record, ["commandId", "workspaceId", "conversationId"], ["olderPageCursor"], path);
      payload = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
        workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
        conversationId: expectIdentifier(record.conversationId, `${path}.conversationId`),
        ...(record.olderPageCursor === undefined ? {} : {
          olderPageCursor: expectIdentifier(record.olderPageCursor, `${path}.olderPageCursor`),
        }),
      };
      break;
    case "conversation.visualization.read":
    case "conversation.visualization.read_chunk": {
      const chunked = type === "conversation.visualization.read_chunk";
      assertStrictKeys(record, ["commandId", "workspaceId", "conversationId", "messageId", "messageRevision", "artifactId",
        ...(chunked ? ["offset"] : [])], [], path);
      if (!isConversationVisualizationId(record.artifactId)) {
        throw new RemoteProtocolError("invalid_field", "Invalid visualization reference", `${path}.artifactId`);
      }
      const reference = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
        workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
        conversationId: expectIdentifier(record.conversationId, `${path}.conversationId`),
        messageId: expectIdentifier(record.messageId, `${path}.messageId`),
        messageRevision: expectSafeInteger(record.messageRevision, `${path}.messageRevision`, { minimum: 1 }),
        artifactId: record.artifactId,
      };
      if (chunked) {
        const offset = expectSafeInteger(record.offset, `${path}.offset`, { minimum: 0, maximum: CONVERSATION_VISUALIZATION_MAX_BYTES - 1 });
        if (offset % REMOTE_VISUALIZATION_CHUNK_BYTES !== 0) {
          throw new RemoteProtocolError("invalid_field", "Invalid visualization chunk offset", `${path}.offset`);
        }
        payload = { ...reference, offset };
      } else {
        payload = reference;
      }
      break;
    }
    case "conversation.send_text": {
      assertStrictKeys(
        record,
        ["commandId", "workspaceId", "conversationId", "body", "issuedAt", "retryUntil"],
        [],
        path,
      );
      const issuedAt = expectRfc3339(record.issuedAt, `${path}.issuedAt`);
      const retryUntil = expectRfc3339(record.retryUntil, `${path}.retryUntil`);
      validateCommandRetryWindow(issuedAt, retryUntil, `${path}.retryUntil`);
      payload = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
        workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
        conversationId: expectIdentifier(record.conversationId, `${path}.conversationId`),
        body: expectString(record.body, `${path}.body`, {
          minBytes: 1,
          maxBytes: REMOTE_PROTOCOL_LIMITS.maxTextBodyBytes,
        }),
        issuedAt,
        retryUntil,
      };
      break;
    }
    case "conversation.mark_read":
      assertStrictKeys(record, ["commandId", "workspaceId", "conversationId", "throughActivitySeq"], [], path);
      payload = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
        workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
        conversationId: expectIdentifier(record.conversationId, `${path}.conversationId`),
        throughActivitySeq: expectSafeInteger(record.throughActivitySeq, `${path}.throughActivitySeq`, { minimum: 0 }),
      };
      break;
    case "profile.update": {
      assertStrictKeys(record, ["commandId", "workspaceId"], ["displayName", "avatarDataUrl"], path);
      if (record.displayName === undefined && record.avatarDataUrl === undefined) {
        throw new RemoteProtocolError("invalid_field", "Profile update must include an editable field", path);
      }
      payload = {
        commandId: expectIdentifier(record.commandId, `${path}.commandId`),
        workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
        ...(record.displayName === undefined ? {} : {
          displayName: expectString(record.displayName, `${path}.displayName`, {
            minBytes: 1,
            maxBytes: REMOTE_PROTOCOL_LIMITS.maxDisplayNameBytes,
          }),
        }),
        ...(record.avatarDataUrl === undefined
          ? {}
          : { avatarDataUrl: record.avatarDataUrl === null ? null : expectAvatarDataUrl(record.avatarDataUrl, `${path}.avatarDataUrl`) }),
      };
      break;
    }
  }
  return payload as RemoteClientCommandPayloadMapV1[TType];
}
