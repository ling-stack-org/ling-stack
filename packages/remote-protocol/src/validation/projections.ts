import {
  COMPUTER_ACTION_ERRORS,
  REMOTE_CONVERSATION_KINDS_V1,
  REMOTE_PROTOCOL_LIMITS,
  type ComputerActionEvidence,
  type ComputerTreeDiff,
  type RemoteComputerUseSessionV1,
  type RemoteComputerUseSnapshotV1,
  type RemoteConversationDeltaV1,
  type RemoteConversationIdentityV1,
  type RemoteConversationListSnapshotV1,
  type RemoteConversationMessageV1,
  type RemoteConversationReadStateV1,
  type RemoteConversationSnapshotV1,
  type RemoteConversationSummaryV1,
  type RemoteUserProfileV1,
  type RemoteWorkspaceSummaryV1,
} from "@ling-stack/contracts";

import { RemoteProtocolError } from "../errors.js";
import {
  assertStrictKeys,
  expectArray,
  expectAvatarDataUrl,
  expectBoolean,
  expectEnum,
  expectIdentifier,
  expectLiteral,
  expectRecord,
  expectRfc3339,
  expectSafeInteger,
  expectString,
} from "./primitives.js";

const IDENTITY_KINDS = ["channel", "ling", "teammate"] as const;
const CONVERSATION_STATUSES = ["active", "archived"] as const;
const MESSAGE_ROLES = ["local_user", "assistant", "teammate", "system"] as const;
const MESSAGE_STATUSES = ["pending", "streaming", "ready", "blocked", "failed"] as const;
const COMPUTER_USE_STATUSES = ["starting", "running", "waiting_for_approval", "paused", "stopping", "succeeded", "failed", "cancelled"] as const;
const COMPUTER_USE_TARGET_KINDS = ["application", "window", "display", "browser"] as const;

function expectComputerOpaqueIdentifier(value: unknown, path: string): string {
  const identifier = expectString(value, path, {
    minBytes: 1,
    maxBytes: REMOTE_PROTOCOL_LIMITS.maxIdentifierBytes,
  });
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/u.test(identifier)) {
    throw new RemoteProtocolError("invalid_field", "Expected an opaque Computer Use identifier", path);
  }
  return identifier;
}

function validateComputerTreeDiff(value: unknown, path: string): ComputerTreeDiff {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["added", "removed", "changed", "truncated"], [], path);
  const parseIndexes = (candidate: unknown, field: string): readonly number[] => {
    const indexes = expectArray(candidate, `${path}.${field}`, (item, itemPath) => expectSafeInteger(item, itemPath, {
      minimum: 0,
    }), { maxItems: REMOTE_PROTOCOL_LIMITS.maxComputerUseDiffIndexes });
    if (new Set(indexes).size !== indexes.length) {
      throw new RemoteProtocolError("invalid_field", "Tree diff indexes cannot contain duplicates", `${path}.${field}`);
    }
    return indexes;
  };
  const added = parseIndexes(record.added, "added");
  const removed = parseIndexes(record.removed, "removed");
  const changed = parseIndexes(record.changed, "changed");
  if (new Set([...added, ...removed, ...changed]).size !== added.length + removed.length + changed.length) {
    throw new RemoteProtocolError("invalid_field", "Tree diff indexes cannot overlap", path);
  }
  return { added, removed, changed, truncated: expectBoolean(record.truncated, `${path}.truncated`) };
}

function validateComputerUseReceipt(value: unknown, path: string): ComputerActionEvidence {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["schemaVersion", "actionId", "auditId", "accepted", "verification"], ["delivery", "error", "treeDiff"], path);
  const schemaVersion = expectLiteral(record.schemaVersion, 1, `${path}.schemaVersion`);
  const accepted = expectBoolean(record.accepted, `${path}.accepted`);
  const verification = expectEnum(record.verification, ["verified", "unverified", "value_mismatch", "rejected"] as const, `${path}.verification`);
  const delivery = record.delivery === undefined ? undefined : expectEnum(record.delivery, ["foreground", "background"] as const, `${path}.delivery`);
  const treeDiff = record.treeDiff === undefined ? undefined : validateComputerTreeDiff(record.treeDiff, `${path}.treeDiff`);
  if (!accepted) {
    const error = record.error === undefined ? undefined : expectRecord(record.error, `${path}.error`);
    if (verification !== "rejected" || delivery !== undefined || !error) {
      throw new RemoteProtocolError("invalid_field", "Rejected receipt has an invalid shape", path);
    }
    assertStrictKeys(error, ["code"], [], `${path}.error`);
    return {
      schemaVersion,
      actionId: expectComputerOpaqueIdentifier(record.actionId, `${path}.actionId`),
      auditId: expectComputerOpaqueIdentifier(record.auditId, `${path}.auditId`),
      accepted,
      verification,
      ...(treeDiff ? { treeDiff } : {}),
      error: { code: expectEnum(error.code, COMPUTER_ACTION_ERRORS, `${path}.error.code`) },
    };
  }
  if (verification === "rejected" || record.error !== undefined) {
    throw new RemoteProtocolError("invalid_field", "Accepted receipt has an invalid shape", path);
  }
  return {
    schemaVersion,
    actionId: expectComputerOpaqueIdentifier(record.actionId, `${path}.actionId`),
    auditId: expectComputerOpaqueIdentifier(record.auditId, `${path}.auditId`),
    accepted,
    verification,
    ...(delivery ? { delivery } : {}),
    ...(treeDiff ? { treeDiff } : {}),
  };
}

export function validateComputerUseSnapshot(value: unknown, path: string): RemoteComputerUseSnapshotV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["workspaceId", "workspaceBindingId", "sessions", "generatedAt"], [], path);
  const workspaceId = expectIdentifier(record.workspaceId, `${path}.workspaceId`);
  const sessions = expectArray(record.sessions, `${path}.sessions`, (item, itemPath): RemoteComputerUseSessionV1 => {
    const session = expectRecord(item, itemPath);
    assertStrictKeys(session, ["workspaceId", "sessionId", "status", "target", "revision", "updatedAt"],
      ["latestReceipt", "treeDiff", "approvalRequired"], itemPath);
    const target = expectRecord(session.target, `${itemPath}.target`);
    assertStrictKeys(target, ["kind", "displayName"], [], `${itemPath}.target`);
    const result: RemoteComputerUseSessionV1 = {
      workspaceId: expectIdentifier(session.workspaceId, `${itemPath}.workspaceId`),
      sessionId: expectComputerOpaqueIdentifier(session.sessionId, `${itemPath}.sessionId`),
      status: expectEnum(session.status, COMPUTER_USE_STATUSES, `${itemPath}.status`),
      target: {
        kind: expectEnum(target.kind, COMPUTER_USE_TARGET_KINDS, `${itemPath}.target.kind`),
        displayName: expectString(target.displayName, `${itemPath}.target.displayName`, {
          minBytes: 1,
          maxBytes: REMOTE_PROTOCOL_LIMITS.maxDisplayNameBytes,
        }),
      },
      revision: expectSafeInteger(session.revision, `${itemPath}.revision`, { minimum: 0 }),
      ...(session.latestReceipt === undefined ? {} : { latestReceipt: validateComputerUseReceipt(session.latestReceipt, `${itemPath}.latestReceipt`) }),
      ...(session.treeDiff === undefined ? {} : { treeDiff: validateComputerTreeDiff(session.treeDiff, `${itemPath}.treeDiff`) }),
      ...(session.approvalRequired === undefined ? {} : (() => {
        const approval = expectRecord(session.approvalRequired, `${itemPath}.approvalRequired`);
        assertStrictKeys(approval, ["summary"], [], `${itemPath}.approvalRequired`);
        return { approvalRequired: { summary: expectString(approval.summary, `${itemPath}.approvalRequired.summary`, {
          minBytes: 1,
          maxBytes: REMOTE_PROTOCOL_LIMITS.maxSafeMessageBytes,
        }) } };
      })()),
      updatedAt: expectRfc3339(session.updatedAt, `${itemPath}.updatedAt`),
    };
    if (result.workspaceId !== workspaceId) {
      throw new RemoteProtocolError("invalid_field", "Computer Use session is outside the snapshot workspace", itemPath);
    }
    return result;
  }, { maxItems: REMOTE_PROTOCOL_LIMITS.maxComputerUseSessionsPerSnapshot });
  const sessionIds = new Set<string>();
  for (const [index, session] of sessions.entries()) {
    if (sessionIds.has(session.sessionId)) {
      throw new RemoteProtocolError("invalid_field", "Computer Use snapshot contains a duplicate session", `${path}.sessions[${index}]`);
    }
    sessionIds.add(session.sessionId);
  }
  return {
    workspaceId,
    workspaceBindingId: expectIdentifier(record.workspaceBindingId, `${path}.workspaceBindingId`),
    sessions,
    generatedAt: expectRfc3339(record.generatedAt, `${path}.generatedAt`),
  };
}

export function validateWorkspaceSummary(value: unknown, path: string): RemoteWorkspaceSummaryV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["workspaceId", "workspaceBindingId", "displayName", "policyVersion"], [], path);
  return {
    workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
    workspaceBindingId: expectIdentifier(record.workspaceBindingId, `${path}.workspaceBindingId`),
    displayName: expectString(record.displayName, `${path}.displayName`, {
      minBytes: 1,
      maxBytes: REMOTE_PROTOCOL_LIMITS.maxDisplayNameBytes,
    }),
    policyVersion: expectSafeInteger(record.policyVersion, `${path}.policyVersion`, { minimum: 1 }),
  };
}

function validateConversationIdentity(value: unknown, path: string): RemoteConversationIdentityV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["kind", "label"], ["subtitle", "avatarDataUrl"], path);
  return {
    kind: expectEnum(record.kind, IDENTITY_KINDS, `${path}.kind`),
    label: expectString(record.label, `${path}.label`, {
      minBytes: 1,
      maxBytes: REMOTE_PROTOCOL_LIMITS.maxDisplayNameBytes,
    }),
    ...(record.subtitle === undefined ? {} : {
      subtitle: expectString(record.subtitle, `${path}.subtitle`, {
        maxBytes: REMOTE_PROTOCOL_LIMITS.maxDisplayNameBytes,
      }),
    }),
    ...(record.avatarDataUrl === undefined ? {} : {
      avatarDataUrl: expectAvatarDataUrl(record.avatarDataUrl, `${path}.avatarDataUrl`),
    }),
  };
}

export function validateConversationSummary(value: unknown, path: string): RemoteConversationSummaryV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(
    record,
    [
      "workspaceId",
      "conversationId",
      "kind",
      "title",
      "identity",
      "status",
      "activitySeq",
      "unreadCount",
      "mentioned",
      "updatedAt",
    ],
    ["subtitle", "memberCount", "latestPreview", "latestMessageAt"],
    path,
  );
  return {
    workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
    conversationId: expectIdentifier(record.conversationId, `${path}.conversationId`),
    kind: expectEnum(record.kind, REMOTE_CONVERSATION_KINDS_V1, `${path}.kind`),
    title: expectString(record.title, `${path}.title`, {
      minBytes: 1,
      maxBytes: REMOTE_PROTOCOL_LIMITS.maxDisplayNameBytes,
    }),
    ...(record.subtitle === undefined ? {} : {
      subtitle: expectString(record.subtitle, `${path}.subtitle`, {
        maxBytes: REMOTE_PROTOCOL_LIMITS.maxDisplayNameBytes,
      }),
    }),
    identity: validateConversationIdentity(record.identity, `${path}.identity`),
    status: expectEnum(record.status, CONVERSATION_STATUSES, `${path}.status`),
    ...(record.memberCount === undefined ? {} : {
      memberCount: expectSafeInteger(record.memberCount, `${path}.memberCount`, { minimum: 0 }),
    }),
    ...(record.latestPreview === undefined ? {} : {
      latestPreview: expectString(record.latestPreview, `${path}.latestPreview`, {
        maxBytes: REMOTE_PROTOCOL_LIMITS.maxSafeMessageBytes,
      }),
    }),
    ...(record.latestMessageAt === undefined ? {} : {
      latestMessageAt: expectRfc3339(record.latestMessageAt, `${path}.latestMessageAt`),
    }),
    activitySeq: expectSafeInteger(record.activitySeq, `${path}.activitySeq`, { minimum: 0 }),
    unreadCount: expectSafeInteger(record.unreadCount, `${path}.unreadCount`, { minimum: 0 }),
    mentioned: expectBoolean(record.mentioned, `${path}.mentioned`),
    updatedAt: expectRfc3339(record.updatedAt, `${path}.updatedAt`),
  };
}

export function validateConversationMessage(value: unknown, path: string): RemoteConversationMessageV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(
    record,
    [
      "messageId",
      "workspaceId",
      "conversationId",
      "role",
      "authorLabel",
      "body",
      "status",
      "revision",
      "activitySeq",
      "createdAt",
      "updatedAt",
    ],
    ["authorId", "authorAvatarDataUrl"],
    path,
  );
  return {
    messageId: expectIdentifier(record.messageId, `${path}.messageId`),
    workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
    conversationId: expectIdentifier(record.conversationId, `${path}.conversationId`),
    role: expectEnum(record.role, MESSAGE_ROLES, `${path}.role`),
    ...(record.authorId === undefined ? {} : { authorId: expectIdentifier(record.authorId, `${path}.authorId`) }),
    authorLabel: expectString(record.authorLabel, `${path}.authorLabel`, {
      minBytes: 1,
      maxBytes: REMOTE_PROTOCOL_LIMITS.maxDisplayNameBytes,
    }),
    ...(record.authorAvatarDataUrl === undefined ? {} : {
      authorAvatarDataUrl: expectAvatarDataUrl(record.authorAvatarDataUrl, `${path}.authorAvatarDataUrl`),
    }),
    body: expectString(record.body, `${path}.body`, { maxBytes: REMOTE_PROTOCOL_LIMITS.maxTextBodyBytes }),
    status: expectEnum(record.status, MESSAGE_STATUSES, `${path}.status`),
    revision: expectSafeInteger(record.revision, `${path}.revision`, { minimum: 0 }),
    activitySeq: expectSafeInteger(record.activitySeq, `${path}.activitySeq`, { minimum: 0 }),
    createdAt: expectRfc3339(record.createdAt, `${path}.createdAt`),
    updatedAt: expectRfc3339(record.updatedAt, `${path}.updatedAt`),
  };
}

export function validateConversationReadState(value: unknown, path: string): RemoteConversationReadStateV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(
    record,
    ["workspaceId", "conversationId", "readThroughActivitySeq", "unreadCount", "mentioned", "updatedAt"],
    [],
    path,
  );
  return {
    workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
    conversationId: expectIdentifier(record.conversationId, `${path}.conversationId`),
    readThroughActivitySeq: expectSafeInteger(record.readThroughActivitySeq, `${path}.readThroughActivitySeq`, { minimum: 0 }),
    unreadCount: expectSafeInteger(record.unreadCount, `${path}.unreadCount`, { minimum: 0 }),
    mentioned: expectBoolean(record.mentioned, `${path}.mentioned`),
    updatedAt: expectRfc3339(record.updatedAt, `${path}.updatedAt`),
  };
}

export function validateConversationListSnapshot(value: unknown, path: string): RemoteConversationListSnapshotV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["workspaceId", "workspaceBindingId", "conversations", "generatedAt"], [], path);
  const workspaceId = expectIdentifier(record.workspaceId, `${path}.workspaceId`);
  const conversations = expectArray(record.conversations, `${path}.conversations`, validateConversationSummary, {
    maxItems: REMOTE_PROTOCOL_LIMITS.maxConversationsPerSnapshot,
  });
  const conversationIds = new Set<string>();
  conversations.forEach((conversation, index) => {
    if (conversation.workspaceId !== workspaceId) {
      throw new RemoteProtocolError("invalid_field", "Conversation is outside the snapshot workspace", `${path}.conversations[${index}]`);
    }
    if (conversationIds.has(conversation.conversationId)) {
      throw new RemoteProtocolError("invalid_field", "Conversation list contains a duplicate", `${path}.conversations[${index}].conversationId`);
    }
    conversationIds.add(conversation.conversationId);
  });
  return {
    workspaceId,
    workspaceBindingId: expectIdentifier(record.workspaceBindingId, `${path}.workspaceBindingId`),
    conversations,
    generatedAt: expectRfc3339(record.generatedAt, `${path}.generatedAt`),
  };
}

export function validateConversationSnapshot(value: unknown, path: string): RemoteConversationSnapshotV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(
    record,
    ["snapshotId", "barrierSeq", "workspace", "conversation", "readState", "messages", "hasMoreOlder", "generatedAt"],
    ["olderPageCursor"],
    path,
  );
  const snapshot: RemoteConversationSnapshotV1 = {
    snapshotId: expectIdentifier(record.snapshotId, `${path}.snapshotId`),
    barrierSeq: expectSafeInteger(record.barrierSeq, `${path}.barrierSeq`, { minimum: 0 }),
    workspace: validateWorkspaceSummary(record.workspace, `${path}.workspace`),
    conversation: validateConversationSummary(record.conversation, `${path}.conversation`),
    readState: validateConversationReadState(record.readState, `${path}.readState`),
    messages: expectArray(record.messages, `${path}.messages`, validateConversationMessage, {
      maxItems: REMOTE_PROTOCOL_LIMITS.maxMessagesPerSnapshot,
    }),
    hasMoreOlder: expectBoolean(record.hasMoreOlder, `${path}.hasMoreOlder`),
    ...(record.olderPageCursor === undefined ? {} : {
      olderPageCursor: expectIdentifier(record.olderPageCursor, `${path}.olderPageCursor`),
    }),
    generatedAt: expectRfc3339(record.generatedAt, `${path}.generatedAt`),
  };
  const { workspaceId } = snapshot.workspace;
  const { conversationId } = snapshot.conversation;
  if (
    snapshot.conversation.workspaceId !== workspaceId
    || snapshot.readState.workspaceId !== workspaceId
    || snapshot.readState.conversationId !== conversationId
  ) {
    throw new RemoteProtocolError("invalid_field", "Snapshot workspace or conversation bindings differ", path);
  }
  const messageIds = new Set<string>();
  for (const [index, message] of snapshot.messages.entries()) {
    if (message.workspaceId !== workspaceId || message.conversationId !== conversationId) {
      throw new RemoteProtocolError("invalid_field", "Snapshot message is outside the selected conversation", `${path}.messages[${index}]`);
    }
    if (messageIds.has(message.messageId)) {
      throw new RemoteProtocolError("invalid_field", "Snapshot contains a duplicate message", `${path}.messages[${index}].messageId`);
    }
    messageIds.add(message.messageId);
  }
  return snapshot;
}

export function validateConversationDelta(value: unknown, path: string): RemoteConversationDeltaV1 {
  const record = expectRecord(value, path);
  const operation = expectEnum(record.operation, [
    "conversation_upsert",
    "conversation_remove",
    "message_upsert",
    "message_remove",
    "read_state",
  ] as const, `${path}.operation`);
  switch (operation) {
    case "conversation_upsert":
      assertStrictKeys(record, ["operation", "conversation"], [], path);
      return { operation, conversation: validateConversationSummary(record.conversation, `${path}.conversation`) };
    case "conversation_remove":
      assertStrictKeys(record, ["operation", "workspaceId", "conversationId", "activitySeq"], [], path);
      return {
        operation,
        workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
        conversationId: expectIdentifier(record.conversationId, `${path}.conversationId`),
        activitySeq: expectSafeInteger(record.activitySeq, `${path}.activitySeq`, { minimum: 0 }),
      };
    case "message_upsert": {
      assertStrictKeys(record, ["operation", "workspaceId", "conversationId", "message"], [], path);
      const workspaceId = expectIdentifier(record.workspaceId, `${path}.workspaceId`);
      const conversationId = expectIdentifier(record.conversationId, `${path}.conversationId`);
      const message = validateConversationMessage(record.message, `${path}.message`);
      if (message.workspaceId !== workspaceId || message.conversationId !== conversationId) {
        throw new RemoteProtocolError("invalid_field", "Delta message binding differs", `${path}.message`);
      }
      return { operation, workspaceId, conversationId, message };
    }
    case "message_remove":
      assertStrictKeys(record, ["operation", "workspaceId", "conversationId", "messageId", "revision", "activitySeq"], [], path);
      return {
        operation,
        workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
        conversationId: expectIdentifier(record.conversationId, `${path}.conversationId`),
        messageId: expectIdentifier(record.messageId, `${path}.messageId`),
        revision: expectSafeInteger(record.revision, `${path}.revision`, { minimum: 0 }),
        activitySeq: expectSafeInteger(record.activitySeq, `${path}.activitySeq`, { minimum: 0 }),
      };
    case "read_state":
      assertStrictKeys(record, ["operation", "readState"], [], path);
      return { operation, readState: validateConversationReadState(record.readState, `${path}.readState`) };
  }
}

export function validateUserProfile(value: unknown, path: string): RemoteUserProfileV1 {
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["workspaceId", "displayName", "revision", "updatedAt"], ["handle", "avatarDataUrl"], path);
  return {
    workspaceId: expectIdentifier(record.workspaceId, `${path}.workspaceId`),
    displayName: expectString(record.displayName, `${path}.displayName`, {
      minBytes: 1,
      maxBytes: REMOTE_PROTOCOL_LIMITS.maxDisplayNameBytes,
    }),
    ...(record.handle === undefined ? {} : {
      handle: expectString(record.handle, `${path}.handle`, { maxBytes: REMOTE_PROTOCOL_LIMITS.maxDisplayNameBytes }),
    }),
    ...(record.avatarDataUrl === undefined ? {} : {
      avatarDataUrl: expectAvatarDataUrl(record.avatarDataUrl, `${path}.avatarDataUrl`),
    }),
    revision: expectSafeInteger(record.revision, `${path}.revision`, { minimum: 0 }),
    updatedAt: expectRfc3339(record.updatedAt, `${path}.updatedAt`),
  };
}
