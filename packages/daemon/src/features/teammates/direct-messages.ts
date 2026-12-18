import type { IncomingMessage, ServerResponse } from "node:http";
import type { TeammateDirectMessage } from "@ling-stack/contracts";
import {
  isLingAgentTeammateId,
  type AiTeammate,
  type AuthorizationMode,
  type PermissionConfirmation,
  type PermissionPreset,
  type RunStore,
  type SkillOptimizationMode,
  type TeammateDirectThread,
  type WorkspaceAccessMode,
} from "@ling-stack/core";
import type { ResolvedDaemonConfig } from "../../config.js";
import { HttpError } from "../../errors.js";
import type { RunStoreRegistry } from "../../runtime/store-registry.js";
import { readJsonBody, readOptionalIntegerQuery } from "../../shared/request.js";
import { writeJson } from "../../shared/response.js";
import { allowLocalWorkspaceRequest } from "../../shared/local-workspace-access.js";
import { replyVideoArtifacts } from "../runs/public-artifacts.js";
import { createSseRunExecutionSink } from "../runs/run-execution-sink.js";
import type { ActiveDirectReplyRegistry } from "./direct-reply-active-registry.js";
import { assertDirectFileRefsWithinWorkspace, type DirectWorkspaceReady } from "./direct-workspace.js";
import { parseTeammateDirectMessageRequest } from "./schemas.js";
import {
  flushLingAgentGovernanceNotificationDigests,
  flushTeammateDirectGovernanceNotifications,
} from "../governance-notifications/private-delivery.js";
import {
  enrichTeammateDirectMessageWithWebEvidence,
} from "../web/message-web-evidence.js";
import {
  buildConversationSupersessionProjection,
  filterSupersededTeammateDirectMessages,
  projectTeammateDirectMessageRevisionMetadata,
} from "../conversations/supersession-projection.js";
import { projectConversationActiveReplyTarget } from "../conversations/active-reply-target.js";
import { buildConversationGeneratedMediaProjection } from "../media/conversation-projection.js";
import { projectTeammateDirectMessageLifecycle } from "./direct-message-lifecycle.js";
import { buildTeammateDirectTranscript } from "./direct-transcript.js";
import { collectTeammateDirectRunIds, isTeammateDirectMessageInScope, resolveTeammateDirectRunOwner } from "./direct-run-owner.js";
import { acceptDirectSubmission, directSubmissionReplyId, readDirectSubmissionReply } from "./direct-submissions.js";

function projectDirectMessage(store: RunStore, message: TeammateDirectMessage): TeammateDirectMessage {
  const reply = enrichTeammateDirectMessageWithWebEvidence(store, projectTeammateDirectMessageLifecycle(store, message));
  if (!reply.linkedRunId || reply.authorType !== "ai-teammate" || reply.status !== "ready") return reply;
  const owner = resolveTeammateDirectRunOwner(store, reply.linkedRunId, {
    teammateId: reply.teammateId, directThreadId: reply.threadId, replyMessageId: reply.id,
  });
  return { ...reply, ...replyVideoArtifacts(store, owner?.run, reply.id, "teammate_direct_reply") };
}

export type CreateTeammateDirectAiReply = (input: {
  readonly store: RunStore;
  readonly teammate: AiTeammate;
  readonly thread: TeammateDirectThread;
  readonly sourceMessage: TeammateDirectMessage;
  readonly replyMessageId?: string;
  readonly providerPresetId?: string;
  readonly authorizationMode?: AuthorizationMode;
  readonly workspaceAccessMode?: WorkspaceAccessMode;
  readonly permissionPreset?: PermissionPreset;
  readonly permissionConfirmation?: PermissionConfirmation;
  readonly requestedSkillId?: string;
  readonly skillOptimizationMode?: SkillOptimizationMode;
  readonly workspace?: DirectWorkspaceReady;
  readonly signal?: AbortSignal;
  readonly onWorkUnitStarted?: (handle: {
    readonly workUnitId: string;
    readonly messageId: string;
    readonly teammateId: string;
    readonly threadId: string;
  }) => void;
  readonly stream?: {
    readonly onReady: (message: TeammateDirectMessage) => void;
    readonly onRunLinked?: (message: TeammateDirectMessage) => void;
    readonly onDelta: (message: TeammateDirectMessage, delta: string) => void;
    readonly onDone: (message: TeammateDirectMessage) => void;
    readonly onBlocked: (message: TeammateDirectMessage) => void;
  };
}) => Promise<TeammateDirectMessage>;

export async function handleTeammateDirectThread(
  request: IncomingMessage,
  response: ServerResponse,
  config: ResolvedDaemonConfig,
  storeRegistry: RunStoreRegistry,
  teammateId: string,
): Promise<void> {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${config.host}:${config.port}`}`);
  const cwd = url.searchParams.get("cwd");
  if (!cwd) {
    writeJson(response, 400, { error: "bad_request", message: "cwd query parameter is required" });
    return;
  }

  try {
    const store = storeRegistry.getStore(cwd);
    if (!store.getAiTeammate(teammateId)) {
      writeJson(response, 404, { error: "teammate_not_found", message: `AI teammate not found: ${teammateId}` });
      return;
    }

    if (request.method === "GET") {
      const thread = store.getOrCreateTeammateDirectThread(teammateId, new Date().toISOString());
      flushTeammateDirectGovernanceNotifications(store, {
        teammateId,
        threadId: thread.id,
        ignoreDeliverAfter: true,
      });
      if (isLingAgentTeammateId(teammateId)) {
        flushLingAgentGovernanceNotificationDigests(store, {
          teammateId,
          ignoreDeliverAfter: true,
        });
      }
      writeJson(response, 200, { cwd, teammateId, thread });
      return;
    }

    writeJson(response, 405, { error: "method_not_allowed", message: `${request.method} is not supported for teammate direct-thread` });
  } catch (error) {
    writeJson(response, error instanceof HttpError ? error.statusCode : 400, {
      error: error instanceof HttpError ? error.code : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function handleTeammateDirectMessagesCollection(
  request: IncomingMessage,
  response: ServerResponse,
  config: ResolvedDaemonConfig,
  storeRegistry: RunStoreRegistry,
  teammateId: string,
  createAiReply: CreateTeammateDirectAiReply,
): Promise<void> {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${config.host}:${config.port}`}`);
  const cwd = url.searchParams.get("cwd");
  if (!cwd) {
    writeJson(response, 400, { error: "bad_request", message: "cwd query parameter is required" });
    return;
  }

  if (request.method === "POST" && !allowLocalWorkspaceRequest({ request, response, storeRegistry, cwd })) return;

  try {
    const store = storeRegistry.getStore(cwd);
    const teammate = store.getAiTeammate(teammateId);
    if (!teammate) {
      writeJson(response, 404, { error: "teammate_not_found", message: `AI teammate not found: ${teammateId}` });
      return;
    }

    const submissionKey = url.searchParams.get("idempotencyKey");
    if (request.method === "GET" && submissionKey !== null) {
      if (!submissionKey.trim() || submissionKey.length > 200 || /[\r\n]/.test(submissionKey)) {
        throw new HttpError(400, "bad_request", "Invalid private submission identity");
      }
      const message = store.getTeammateDirectMessageByIdempotencyKey(teammateId, submissionKey);
      const aiReply = message ? readDirectSubmissionReply(store, message) : undefined;
      writeJson(response, 200, { cwd, teammateId, idempotencyKey: submissionKey,
        status: message ? "accepted" : "unknown", ...(message ? { message } : {}),
        ...(aiReply ? { aiReply: projectDirectMessage(store, aiReply) } : {}) });
      return;
    }
    const thread = store.getOrCreateTeammateDirectThread(teammateId, new Date().toISOString());
    if (request.method === "GET") {
      flushTeammateDirectGovernanceNotifications(store, {
        teammateId,
        threadId: thread.id,
        ignoreDeliverAfter: true,
      });
      if (isLingAgentTeammateId(teammateId)) {
        flushLingAgentGovernanceNotificationDigests(store, {
          teammateId,
          ignoreDeliverAfter: true,
        });
      }
      const result = store.readSnapshot(() => {
        const page = store.listTeammateDirectMessagesPage({
          teammateId,
          threadId: thread.id,
          beforeMessageId: url.searchParams.get("beforeMessageId") ?? undefined,
          limit: readOptionalIntegerQuery(url, "limit", 1),
        });
        const scopedMessages = page.messages.filter((message) => isTeammateDirectMessageInScope(message, { teammateId, directThreadId: thread.id }));
        const visibleMessages = url.searchParams.get("includeSuperseded") === "true"
          ? scopedMessages
          : filterSupersededTeammateDirectMessages(scopedMessages, buildConversationSupersessionProjection(store, {
              surfaces: ["teammate_direct"],
              ownerId: teammateId,
              laneId: thread.id,
            }));
        const messages = visibleMessages.map(message =>
          projectDirectMessage(store, projectTeammateDirectMessageRevisionMetadata(store, message)));
        const timeline = buildTeammateDirectTranscript(store, teammateId, {
          includeSuperseded: url.searchParams.get("includeSuperseded") === "true",
        });
        return {
          cwd,
          teammateId,
          thread,
          messages,
          timeline,
          runtimeMetrics: timeline?.runtimeMetrics,
          generatedMedia: buildConversationGeneratedMediaProjection({
            store,
            runIds: collectTeammateDirectRunIds(store, messages, { teammateId, directThreadId: thread.id }),
          }),
          hasMore: page.hasMore,
          nextBeforeMessageId: page.nextBeforeMessageId,
        };
      });
      writeJson(response, 200, result);
      return;
    }

    if (request.method === "POST") {
      const body = await readJsonBody(request, config.maxBodyBytes);
      const input = parseTeammateDirectMessageRequest(body);
      assertDirectFileRefsWithinWorkspace({
        thread,
        workspaceCwd: store.paths.cwd,
        workspacePaths: store.paths,
        fileRefs: input.fileRefs,
      });
      const now = new Date().toISOString();
      const { message, created } = acceptDirectSubmission(store, thread, input, now);
      const aiReply = !created ? readDirectSubmissionReply(store, message) : input.requestAiReply
        ? await createAiReply({
            store,
            teammate,
            thread,
            sourceMessage: message,
            replyMessageId: input.idempotencyKey === undefined ? undefined : directSubmissionReplyId(message.id),
            providerPresetId: input.providerPresetId,
            authorizationMode: input.authorizationMode,
            workspaceAccessMode: input.workspaceAccessMode,
            permissionPreset: input.permissionPreset,
            permissionConfirmation: input.permissionConfirmation,
            requestedSkillId: input.requestedSkillId,
            skillOptimizationMode: input.skillOptimizationMode,
            workspace: undefined,
          })
        : undefined;
      writeJson(response, created ? 201 : 200, aiReply ? { message, aiReply: projectDirectMessage(store, aiReply) } : { message });
      return;
    }

    writeJson(response, 405, { error: "method_not_allowed", message: `${request.method} is not supported for teammate direct-messages` });
  } catch (error) {
    writeJson(response, error instanceof HttpError ? error.statusCode : 400, {
      error: error instanceof HttpError ? error.code : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function handleTeammateDirectMessageStream(
  request: IncomingMessage,
  response: ServerResponse,
  config: ResolvedDaemonConfig,
  storeRegistry: RunStoreRegistry,
  teammateId: string,
  createAiReply: CreateTeammateDirectAiReply,
  activeDirectReplies?: ActiveDirectReplyRegistry,
): Promise<void> {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${config.host}:${config.port}`}`);
  const cwd = url.searchParams.get("cwd");
  if (!cwd) {
    writeJson(response, 400, { error: "bad_request", message: "cwd query parameter is required" });
    return;
  }

  if (!allowLocalWorkspaceRequest({ request, response, storeRegistry, cwd })) return;

  const transport = createSseRunExecutionSink(response);
  try {
    const store = storeRegistry.getStore(cwd);
    const teammate = store.getAiTeammate(teammateId);
    if (!teammate) {
      writeJson(response, 404, { error: "teammate_not_found", message: `AI teammate not found: ${teammateId}` });
      return;
    }
    if (request.method !== "POST") {
      writeJson(response, 405, { error: "method_not_allowed", message: `${request.method} is not supported for teammate direct message stream` });
      return;
    }

    const thread = store.getOrCreateTeammateDirectThread(teammate.id, new Date().toISOString());
    const body = await readJsonBody(request, config.maxBodyBytes);
    const messageInput = { ...parseTeammateDirectMessageRequest(body), requestAiReply: true };
    assertDirectFileRefsWithinWorkspace({
      thread,
      workspaceCwd: store.paths.cwd,
      workspacePaths: store.paths,
      fileRefs: messageInput.fileRefs,
    });
    const now = new Date().toISOString();
    const { message, created } = acceptDirectSubmission(store, thread, messageInput, now);
    if (!created) {
      transport.writeEvent("accepted", { message });
      transport.end();
      return;
    }
    const abortController = new AbortController();
    let registeredWorkUnitId: string | undefined;
    transport.onClose(() => {
      abortController.abort();
    });
    const safeWriteSse = (event: string, data: unknown): void => {
      transport.writeEvent(event, data);
    };
    safeWriteSse("accepted", { message });
    try {
      await createAiReply({
        store,
        teammate,
        thread,
        sourceMessage: message,
        replyMessageId: messageInput.idempotencyKey === undefined ? undefined : directSubmissionReplyId(message.id),
        providerPresetId: messageInput.providerPresetId,
        authorizationMode: messageInput.authorizationMode,
        workspaceAccessMode: messageInput.workspaceAccessMode,
        permissionPreset: messageInput.permissionPreset,
        permissionConfirmation: messageInput.permissionConfirmation,
        requestedSkillId: messageInput.requestedSkillId,
        skillOptimizationMode: messageInput.skillOptimizationMode,
        signal: abortController.signal,
        onWorkUnitStarted: (handle) => {
          registeredWorkUnitId = handle.workUnitId;
          activeDirectReplies?.register({ ...handle, abortController });
        },
        stream: {
          onReady: (aiReply) => safeWriteSse("ready", { message, aiReply: projectTeammateDirectMessageLifecycle(store, aiReply) }),
          onRunLinked: (aiReply) => {
            const activeReply = projectConversationActiveReplyTarget({
              store,
              runId: aiReply.linkedRunId,
              threadId: thread.id,
              teammateId: teammate.id,
            });
            safeWriteSse("run_linked", {
              messageId: aiReply.id,
              linkedRunId: aiReply.linkedRunId,
              ...(activeReply ? { activeReply } : {}),
            });
          },
          onDelta: (aiReply, delta) => safeWriteSse("delta", {
            messageId: aiReply.id,
            delta,
            body: aiReply.body,
            narrationSegments: aiReply.narrationSegments,
          }),
          onDone: (aiReply) => safeWriteSse("done", { message, aiReply: projectDirectMessage(store, aiReply) }),
          onBlocked: (aiReply) => {
            const enrichedReply = projectDirectMessage(store, aiReply);
            safeWriteSse(aiReply.status === "failed" ? "error" : "blocked", { message, aiReply: enrichedReply, error: aiReply.errorMessage });
          },
        },
      });
    } catch (error) {
      safeWriteSse("error", { message, error: error instanceof Error ? error.message : String(error) });
    } finally {
      if (registeredWorkUnitId) {
        activeDirectReplies?.delete(registeredWorkUnitId);
      }
      transport.end();
    }
  } catch (error) {
    transport.writeError(error instanceof HttpError ? error.statusCode : 400, {
      error: error instanceof HttpError ? error.code : "bad_request",
      message: error instanceof Error ? error.message : String(error),
    });
    transport.end();
  }
}
