import type {
  RemoteAccessPolicySummaryV1,
  RemoteCommandFailedV1,
  RemoteConversationDeltaV1,
  RemoteConversationListSnapshotV1,
  RemoteConversationMessageV1,
  RemoteConversationReadStateV1,
  RemoteConversationSnapshotV1,
  RemoteConversationSummaryV1,
  RemoteDeviceTaskSnapshotV1,
  RemoteRegisterReadReviewV1,
  RemoteUserProfileV1,
  RemoteWorkspaceSummaryV1,
} from "@ling-stack/contracts";

export type RemoteConnectionStatus = "disconnected" | "connecting" | "connected" | "reconnecting" | "revoked";

const MAX_DEVICE_TASK_HISTORY = 64;

/** Offline rows are informational. Authorization and shared values stay in the live session. */
export type RemoteRegisterReadSummary = Pick<RemoteRegisterReadReviewV1,
  "taskId" | "targetLabel" | "unitId" | "functionCode" | "address" | "quantity" | "status">;

export interface RemotePendingSend {
  readonly commandId: string;
  readonly conversationId: string;
  readonly body: string;
  readonly issuedAt: string;
  readonly retryUntil: string;
  readonly status: "sending" | "accepted" | "completed" | "failed";
  readonly messageId?: string;
  readonly error?: RemoteCommandFailedV1["error"];
}

export interface RemoteConversationDetailState {
  readonly snapshotId?: string;
  readonly barrierSeq: number;
  readonly summary?: RemoteConversationSummaryV1;
  readonly readState?: RemoteConversationReadStateV1;
  readonly messages: readonly RemoteConversationMessageV1[];
  readonly hasMoreOlder: boolean;
  readonly olderPageCursor?: string;
}

export interface RemoteClientState {
  readonly connection: RemoteConnectionStatus;
  readonly conversationListCurrent?: boolean;
  readonly policy?: RemoteAccessPolicySummaryV1;
  readonly workspace?: RemoteWorkspaceSummaryV1;
  readonly workspaceBindingId?: string;
  readonly conversations: Readonly<Record<string, RemoteConversationSummaryV1>>;
  readonly details: Readonly<Record<string, RemoteConversationDetailState>>;
  readonly profile?: RemoteUserProfileV1;
  readonly pendingSends: Readonly<Record<string, RemotePendingSend>>;
  /** Last authoritative task projections, retained while the Gateway is offline. */
  readonly deviceTasks: Readonly<Record<string, RemoteDeviceTaskSnapshotV1>>;
  /** Task identities to re-read after a session is authenticated again. */
  readonly deviceTaskIds: readonly string[];
  readonly registerReadHistory?: {
    readonly syncedAt: string;
    readonly rows: readonly RemoteRegisterReadSummary[];
  };
  readonly lastError?: string;
}

export type RemoteStateAction =
  | { readonly type: "connection"; readonly status: RemoteConnectionStatus; readonly error?: string }
  | { readonly type: "session_ready"; readonly policy: RemoteAccessPolicySummaryV1; readonly registerReviews?: boolean }
  | { readonly type: "workspace"; readonly workspace: RemoteWorkspaceSummaryV1 }
  | { readonly type: "conversation_list"; readonly snapshot: RemoteConversationListSnapshotV1 }
  | { readonly type: "conversation_snapshot"; readonly snapshot: RemoteConversationSnapshotV1; readonly appendOlder: boolean }
  | { readonly type: "conversation_delta"; readonly delta: RemoteConversationDeltaV1 }
  | { readonly type: "profile"; readonly profile: RemoteUserProfileV1 }
  | { readonly type: "device_task_snapshot"; readonly snapshot: RemoteDeviceTaskSnapshotV1 }
  | { readonly type: "register_read_history"; readonly reads: readonly RemoteRegisterReadReviewV1[]; readonly syncedAt: string }
  | { readonly type: "send_started"; readonly send: RemotePendingSend }
  | { readonly type: "send_accepted"; readonly commandId: string }
  | { readonly type: "send_completed"; readonly commandId: string; readonly messageId: string }
  | { readonly type: "send_failed"; readonly commandId: string; readonly error: RemoteCommandFailedV1["error"] }
  | { readonly type: "clear_workspace"; readonly workspaceBindingId?: string };

export function createInitialRemoteClientState(): RemoteClientState {
  return {
    connection: "disconnected",
    conversations: {},
    details: {},
    pendingSends: {},
    deviceTasks: {},
    deviceTaskIds: [],
  };
}

export function reduceRemoteClientState(state: RemoteClientState, action: RemoteStateAction): RemoteClientState {
  switch (action.type) {
    case "connection":
      return { ...state, connection: action.status, conversationListCurrent: false, lastError: action.error };
    case "session_ready": {
      const canRead = action.policy.capabilities.includes("device.read")
        && state.workspaceBindingId === action.policy.workspaceBindingId
        && state.policy?.workspaceId === action.policy.workspaceId;
      return {
        ...state,
        deviceTasks: canRead ? state.deviceTasks : {},
        deviceTaskIds: canRead ? state.deviceTaskIds : [],
        registerReadHistory: canRead && action.registerReviews && action.policy.capabilities.includes("device.approve")
          ? state.registerReadHistory : undefined,
        connection: "connected",
        conversationListCurrent: false,
        policy: action.policy,
        workspaceBindingId: action.policy.workspaceBindingId,
        lastError: undefined,
      };
    }
    case "workspace":
      return { ...state, workspace: action.workspace, workspaceBindingId: action.workspace.workspaceBindingId };
    case "conversation_list":
      return {
        ...state,
        workspaceBindingId: action.snapshot.workspaceBindingId,
        conversationListCurrent: true,
        conversations: Object.fromEntries(action.snapshot.conversations.map((conversation) => [conversation.conversationId, conversation])),
      };
    case "conversation_snapshot":
      return applyConversationSnapshot(state, action.snapshot, action.appendOlder);
    case "conversation_delta":
      return applyConversationDelta(state, action.delta);
    case "profile":
      return { ...state, profile: action.profile };
    case "device_task_snapshot":
      return applyDeviceTaskState(state, action.snapshot);
    case "register_read_history":
      return {
        ...state,
        registerReadHistory: {
          syncedAt: action.syncedAt,
          rows: action.reads.map(({ taskId, targetLabel, unitId, functionCode, address, quantity, status }) =>
            ({ taskId, targetLabel, unitId, functionCode, address, quantity, status })),
        },
      };
    case "send_started":
      return { ...state, pendingSends: { ...state.pendingSends, [action.send.commandId]: action.send } };
    case "send_accepted": {
      const pending = state.pendingSends[action.commandId];
      return pending
        ? { ...state, pendingSends: { ...state.pendingSends, [action.commandId]: { ...pending, status: "accepted", error: undefined } } }
        : state;
    }
    case "send_completed": {
      const pending = state.pendingSends[action.commandId];
      return pending
        ? { ...state, pendingSends: { ...state.pendingSends, [action.commandId]: { ...pending, status: "completed", messageId: action.messageId, error: undefined } } }
        : state;
    }
    case "send_failed": {
      const pending = state.pendingSends[action.commandId];
      return pending
        ? { ...state, pendingSends: { ...state.pendingSends, [action.commandId]: { ...pending, status: "failed", error: action.error } } }
        : state;
    }
    case "clear_workspace":
      return {
        ...createInitialRemoteClientState(),
        connection: state.connection,
        workspaceBindingId: action.workspaceBindingId,
      };
  }
}

/** Normalizes cache data from clients written before task projections were persisted. */
export function normalizeRemoteDeviceTaskState(
  deviceTasks: Readonly<Record<string, RemoteDeviceTaskSnapshotV1>> | undefined,
  deviceTaskIds: readonly string[] | undefined,
): Pick<RemoteClientState, "deviceTasks" | "deviceTaskIds"> {
  const tasks = deviceTasks ?? {};
  const ids = deviceTaskIds ?? Object.keys(tasks);
  const retainedIds = [...new Set(ids)].filter(id => Object.hasOwn(tasks, id) && tasks[id]?.taskId === id)
    .slice(-MAX_DEVICE_TASK_HISTORY);
  return {
    deviceTasks: Object.fromEntries(retainedIds.map(id => [id, tasks[id]])),
    deviceTaskIds: retainedIds,
  };
}

function applyDeviceTaskState(
  state: RemoteClientState,
  snapshot: RemoteDeviceTaskSnapshotV1,
): RemoteClientState {
  const { taskId } = snapshot;
  const current = state.deviceTasks[taskId];
  if (current && Date.parse(snapshot.updatedAt) < Date.parse(current.updatedAt)) return state;
  const ids = [...state.deviceTaskIds.filter(id => id !== taskId), taskId];
  return {
    ...state,
    ...normalizeRemoteDeviceTaskState({ ...state.deviceTasks, [taskId]: snapshot }, ids),
  };
}

function applyConversationSnapshot(
  state: RemoteClientState,
  snapshot: RemoteConversationSnapshotV1,
  appendOlder: boolean,
): RemoteClientState {
  const existing = state.details[snapshot.conversation.conversationId];
  const messages = appendOlder && existing
    ? mergeMessages(snapshot.messages, existing.messages)
    : [...snapshot.messages].sort(compareMessages);
  return {
    ...state,
    workspace: snapshot.workspace,
    workspaceBindingId: snapshot.workspace.workspaceBindingId,
    conversations: {
      ...state.conversations,
      [snapshot.conversation.conversationId]: snapshot.conversation,
    },
    details: {
      ...state.details,
      [snapshot.conversation.conversationId]: {
        snapshotId: snapshot.snapshotId,
        barrierSeq: snapshot.barrierSeq,
        summary: snapshot.conversation,
        readState: snapshot.readState,
        messages,
        hasMoreOlder: snapshot.hasMoreOlder,
        olderPageCursor: snapshot.olderPageCursor,
      },
    },
    pendingSends: removeProjectedSends(state.pendingSends, messages),
  };
}

function applyConversationDelta(state: RemoteClientState, delta: RemoteConversationDeltaV1): RemoteClientState {
  if (delta.operation === "conversation_upsert") {
    return {
      ...state,
      conversations: { ...state.conversations, [delta.conversation.conversationId]: delta.conversation },
    };
  }
  if (delta.operation === "conversation_remove") {
    return {
      ...state,
      conversations: omitKey(state.conversations, delta.conversationId),
      details: omitKey(state.details, delta.conversationId),
    };
  }
  if (delta.operation === "read_state") {
    const detail = state.details[delta.readState.conversationId];
    const summary = state.conversations[delta.readState.conversationId];
    return {
      ...state,
      conversations: summary ? {
        ...state.conversations,
        [summary.conversationId]: { ...summary, unreadCount: delta.readState.unreadCount, mentioned: delta.readState.mentioned },
      } : state.conversations,
      details: detail ? {
        ...state.details,
        [delta.readState.conversationId]: { ...detail, readState: delta.readState },
      } : state.details,
    };
  }
  const detail = state.details[delta.conversationId];
  if (!detail) {
    return delta.operation === "message_upsert"
      ? { ...state, pendingSends: removeProjectedSends(state.pendingSends, [delta.message]) }
      : state;
  }
  if (delta.operation === "message_upsert") {
    const messages = mergeMessages(detail.messages, [delta.message]);
    return {
      ...state,
      details: {
        ...state.details,
        [delta.conversationId]: { ...detail, barrierSeq: Math.max(detail.barrierSeq, delta.message.activitySeq), messages },
      },
      pendingSends: removeProjectedSends(state.pendingSends, [delta.message]),
    };
  }
  return {
    ...state,
    details: {
      ...state.details,
      [delta.conversationId]: {
        ...detail,
        barrierSeq: Math.max(detail.barrierSeq, delta.activitySeq),
        messages: detail.messages.filter((message) => message.messageId !== delta.messageId || message.revision > delta.revision),
      },
    },
  };
}

function removeProjectedSends(
  pendingSends: Readonly<Record<string, RemotePendingSend>>,
  messages: readonly RemoteConversationMessageV1[],
): Record<string, RemotePendingSend> {
  const projectedIds = new Set(messages.map((message) => message.messageId));
  return Object.fromEntries(Object.entries(pendingSends).filter(([, send]) => !send.messageId || !projectedIds.has(send.messageId)));
}

function mergeMessages(
  left: readonly RemoteConversationMessageV1[],
  right: readonly RemoteConversationMessageV1[],
): RemoteConversationMessageV1[] {
  const byId = new Map(left.map((message) => [message.messageId, message]));
  for (const message of right) {
    const current = byId.get(message.messageId);
    if (!current || message.revision >= current.revision) {
      byId.set(message.messageId, message);
    }
  }
  return [...byId.values()].sort(compareMessages);
}

function compareMessages(left: RemoteConversationMessageV1, right: RemoteConversationMessageV1): number {
  return left.createdAt.localeCompare(right.createdAt)
    || left.activitySeq - right.activitySeq
    || left.messageId.localeCompare(right.messageId);
}

function omitKey<T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> {
  const next = { ...record };
  delete next[key];
  return next;
}
