import { randomUUID } from "node:crypto";
import {
  CONVERSATION_VISUALIZATION_MAX_BYTES,
  CONVERSATION_VISUALIZATION_MAX_PER_RUN,
  REMOTE_PROTOCOL_VERSION,
  REMOTE_DEVICE_REGISTER_READ_REVIEW_FEATURE,
  REMOTE_MOBILE_DEVICE_EVENTS_FEATURE,
  REMOTE_OWNER_RECEIPT_DELIVERY_FEATURE,
  REMOTE_ARTIFACT_DELIVERY_FEATURE, type RemoteArtifactPreparationV1, type RemoteArtifactSelectionV1,
  REMOTE_RESOURCE_DELIVERY_FEATURE, type RemoteResourcePreparationV1, type RemoteResourceSelectionV1,
  type RemoteResourceRelayBindingV1, type RemoteResourceReceiptV1, type RemoteResourceChunkV1,
  REMOTE_WEBRTC_PROFILE_FEATURE,
  type RemoteWebRtcProfileV1,
  type RemoteMobileDeviceEventV1,
  type RemoteOwnerReceiptPreparationV1, type PcMobileTaskBindingV1,
  REMOTE_PROTOCOL_LIMITS,
  REMOTE_RESOURCE_CHUNK_BYTES,
  REMOTE_RESOURCE_MAX_BYTES,
  REMOTE_VISUALIZATION_CHUNK_BYTES,
  REMOTE_VISUALIZATION_CHUNKS_FEATURE,
  REMOTE_VISUALIZATION_FEATURE,
  type RemoteAccessPolicySummaryV1,
  type RemoteClientFrameV1,
  type RemoteCommandCompletedV1,
  type RemoteCommandFailedV1,
  type RemoteCommandResultMapV1,
  type RemoteConversationDeltaV1,
  type RemoteLifecycleCommandTypeV1,
  type RemoteServerEventPayloadMapV1,
  type RemoteServerEventTypeV1,
  type RemoteServerFrameV1,
  type RemoteStreamScopeV1,
} from "@ling-stack/contracts";
import {
  validateRemoteArtifactPreparationV1, remoteArtifactGrantV1,
  matchesOwnerReceiptSelectionV1, validateRemoteOwnerReceiptPreparationV1,
  commandHashBytes,
  commandHashInput,
  encodeBase64Url,
  evaluateClientSequenceV1,
  evaluateCumulativeAckV1,
  isRemoteProtocolError,
  parseRemoteClientFrameV1,
  sha256,
} from "@ling-stack/remote-protocol";
import type { RemoteConversationFacade, RemoteProjectedEvent } from "./conversation-facade.js";
import type { ModbusRegisterReadTasks, RegisterReadPeer } from "../device-support/modbus-register-read-tasks.js";
import type { RemoteDeviceTaskFacade } from "./device-task-facade.js";
import { RemoteAccessError } from "./errors.js";
import type { AuthenticatedRemoteSession } from "./pairing-auth-service.js";
import type { RemoteAccessPersistentState } from "./state-store.js";
import type { MobileDeviceEventAppendResult, MobileDeviceEventPeer } from "./mobile-device-event-inbox.js";
import type { RemoteResourceCompletionV1, RemoteResourceDeliveryScopeV1 } from "./resource-delivery.js";

const MAX_BUFFERED_BYTES = 1024 * 1024;
const MAX_COMMANDS_PER_MINUTE = 120;
const MAX_VISUALIZATION_CHUNKS_PER_MINUTE = Math.ceil(CONVERSATION_VISUALIZATION_MAX_BYTES / REMOTE_VISUALIZATION_CHUNK_BYTES)
  * CONVERSATION_VISUALIZATION_MAX_PER_RUN;
const MAX_RESOURCE_CHUNKS_PER_MINUTE = Math.ceil(REMOTE_RESOURCE_MAX_BYTES / REMOTE_RESOURCE_CHUNK_BYTES);
const MAX_CHUNK_SESSION_FRAMES_PER_MINUTE = 3 * MAX_COMMANDS_PER_MINUTE
  + 2 * Math.max(MAX_VISUALIZATION_CHUNKS_PER_MINUTE, MAX_RESOURCE_CHUNKS_PER_MINUTE);

const commandFeatures: Partial<Record<RemoteLifecycleCommandTypeV1, NonNullable<AuthenticatedRemoteSession["negotiatedFeatures"]>[number]>> = {
  "device.reads.review": REMOTE_DEVICE_REGISTER_READ_REVIEW_FEATURE,
  "device.artifact.prepare": REMOTE_ARTIFACT_DELIVERY_FEATURE,
  "device.resource.prepare": REMOTE_RESOURCE_DELIVERY_FEATURE,
  "device.resource.read_chunk": REMOTE_RESOURCE_DELIVERY_FEATURE,
  "device.resource.complete": REMOTE_RESOURCE_DELIVERY_FEATURE,
  "device.owner_receipt.prepare": REMOTE_OWNER_RECEIPT_DELIVERY_FEATURE,
  "device.events.append": REMOTE_MOBILE_DEVICE_EVENTS_FEATURE,
  "connectivity.profile.read": REMOTE_WEBRTC_PROFILE_FEATURE,
  "conversation.visualization.read": REMOTE_VISUALIZATION_FEATURE,
  "conversation.visualization.read_chunk": REMOTE_VISUALIZATION_CHUNKS_FEATURE,
};

interface RemoteStreamState {
  readonly id: string;
  readonly scope: RemoteStreamScopeV1;
  snapshotId: string;
  serverSeq: number;
  ackServerSeq: number;
}

export interface RemoteGatewaySessionSocket {
  readonly readyState: number;
  readonly bufferedAmount: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(type: "message", listener: (data: { toString(): string }, binary: boolean) => void): unknown;
  on(type: "close" | "error", listener: () => void): unknown;
}

export interface RemoteGatewaySessionOptions {
  readonly socket: RemoteGatewaySessionSocket;
  readonly authenticated: AuthenticatedRemoteSession;
  readonly gatewayId: string;
  readonly facade: RemoteConversationFacade;
  readonly deviceTasks?: RemoteDeviceTaskFacade;
  readonly webRtcProfile?: () => Promise<RemoteWebRtcProfileV1 | undefined>;
  readonly prepareArtifactDelivery?: (selection: RemoteArtifactSelectionV1) => Promise<RemoteArtifactPreparationV1>;
  readonly prepareResourceDelivery?: (selection: RemoteResourceSelectionV1, scope: RemoteResourceDeliveryScopeV1) => Promise<RemoteResourcePreparationV1>;
  readonly readResourceChunk?: (binding: RemoteResourceRelayBindingV1, offset: number, scope: RemoteResourceDeliveryScopeV1) => Promise<RemoteResourceChunkV1>;
  readonly completeResourceDelivery?: (receipt: RemoteResourceReceiptV1, scope: RemoteResourceDeliveryScopeV1) => Promise<RemoteResourceCompletionV1>;
  readonly prepareOwnerReceiptDelivery?: (task: PcMobileTaskBindingV1) => Promise<RemoteOwnerReceiptPreparationV1>;
  readonly appendMobileDeviceEvent?: (peer: MobileDeviceEventPeer, event: RemoteMobileDeviceEventV1) => MobileDeviceEventAppendResult;
  readonly mobileDeviceEventPeer?: () => MobileDeviceEventPeer | undefined;
  readonly registerReads?: Pick<ModbusRegisterReadTasks, "listReviews" | "permitsPeer" | "approvalError">;
  readonly policy: RemoteAccessPolicySummaryV1;
  readonly now?: () => string;
  readonly onMutation?: () => void;
  readonly onSelfUnpair?: () => void;
  readonly onClosed?: (session: RemoteGatewaySession) => void;
}

export class RemoteGatewaySession {
  readonly sessionId: string;
  readonly deviceId: string;
  private readonly now: () => string;
  private readonly controlStream: RemoteStreamState;
  private readonly supportsVisualizationChunks: boolean;
  private readonly supportsResourceChunks: boolean;
  private readonly streams = new Map<string, RemoteStreamState>();
  private lastClientSeq = 0;
  private rateWindowStartedAt = 0;
  private frameCount = 0;
  private commandCount = 0;
  private visualizationChunkCount = 0;
  private resourceChunkCount = 0;
  private closed = false;
  private messageQueue = Promise.resolve();

  constructor(private readonly options: RemoteGatewaySessionOptions) {
    this.sessionId = options.authenticated.sessionId;
    this.deviceId = options.authenticated.device.deviceId;
    this.now = options.now ?? (() => new Date().toISOString());
    this.supportsVisualizationChunks = options.authenticated.negotiatedFeatures?.includes(REMOTE_VISUALIZATION_CHUNKS_FEATURE) === true;
    this.supportsResourceChunks = options.authenticated.negotiatedFeatures?.includes(REMOTE_RESOURCE_DELIVERY_FEATURE) === true;
    this.controlStream = {
      id: `control_${this.sessionId}`,
      scope: { kind: "workspace", workspaceId: options.policy.workspaceId },
      snapshotId: `control_snapshot_${this.sessionId}`,
      serverSeq: 0,
      ackServerSeq: 0,
    };
    this.streams.set(this.controlStream.id, this.controlStream);
    options.socket.on("message", (data, isBinary) => {
      if (isBinary) {
        this.closePolicyViolation("Binary frames are not supported.");
        return;
      }
      this.messageQueue = this.messageQueue
        .then(async () => await this.handleRawFrame(data.toString()))
        .catch(() => this.closePolicyViolation("Remote command processing failed."));
    });
    options.socket.on("close", () => {
      if (!this.closed) {
        this.closed = true;
        options.onClosed?.(this);
      }
    });
    options.socket.on("error", () => {
      this.close(1011, "Remote session transport failed.");
    });
    this.sendEvent("session.ready", {
      deviceId: this.deviceId,
      protocolVersion: REMOTE_PROTOCOL_VERSION,
      policy: options.policy,
      connectedAt: options.authenticated.authenticatedAt,
    }, this.controlStream);
  }

  permitsContextHandoff(state: RemoteAccessPersistentState): boolean {
    const { authenticated, policy, socket } = this.options;
    return !this.closed && socket.readyState === 1 && state.enabled && !!state.gatewayOrigin
      && state.pairedDevice?.deviceId === this.deviceId && state.deviceEpoch === authenticated.device.deviceEpoch
      && state.pairedDevice.publicKeyFingerprint === authenticated.device.publicKeyFingerprint
      && state.workspaceBindingId === policy.workspaceBindingId && state.policyVersion === policy.policyVersion
      && policy.capabilities.includes("device.read");
  }

  publish(event: RemoteProjectedEvent): void {
    if (this.closed) {
      return;
    }
    for (const stream of this.streams.values()) {
      if (stream === this.controlStream) {
        continue;
      }
      if (event.type === "profile.snapshot") {
        if (stream.scope.kind === "workspace") {
          this.sendEvent(event.type, event.payload, stream);
        }
        continue;
      }
      const conversationId = deltaConversationId(event.payload);
      if (
        stream.scope.kind === "workspace"
        || (stream.scope.kind === "conversation" && stream.scope.conversationId === conversationId)
      ) {
        this.sendEvent(event.type, event.payload, stream);
      }
    }
  }

  disconnect(reason: string): void {
    this.close(1001, reason);
  }

  revoke(reason: "revoked" | "replaced" | "disabled" | "identity_reset"): void {
    if (this.closed) {
      return;
    }
    this.sendEvent("security.revoked", { reason, revokedAt: this.now() }, this.controlStream);
    this.close(4001, reason);
  }

  private async handleRawFrame(raw: string): Promise<void> {
    if (this.closed) {
      return;
    }
    this.consumeFrameBudget();
    let frame: RemoteClientFrameV1;
    try {
      frame = parseRemoteClientFrameV1(raw, { nowMs: Date.parse(this.now()) });
    } catch (error) {
      this.closePolicyViolation(isRemoteProtocolError(error) ? `${error.code}: ${error.message}` : "Invalid remote frame.");
      return;
    }
    if (frame.gatewayId !== this.options.gatewayId || frame.sessionId !== this.sessionId) {
      this.closePolicyViolation("Frame authority does not match this session.");
      return;
    }
    const sequenceDecision = evaluateClientSequenceV1(this.lastClientSeq, frame.clientSeq);
    if (sequenceDecision.kind !== "accept") {
      this.closePolicyViolation(`Client sequence invalid; expected ${sequenceDecision.expected}.`);
      return;
    }
    this.lastClientSeq = sequenceDecision.next;
    if (frame.type === "stream.ack") {
      this.handleAck(frame.payload.streamId, frame.payload.ackServerSeq);
      return;
    }
    const requiredFeature = commandFeatures[frame.type];
    if (requiredFeature && !this.options.authenticated.negotiatedFeatures?.includes(requiredFeature)) {
      this.closePolicyViolation("The command feature was not negotiated.");
      return;
    }
    const commandType = frame.type as RemoteLifecycleCommandTypeV1;
    try {
      this.assertCapability(frame.type);
      if (frame.type.startsWith("device.") && "workspaceId" in frame.payload && frame.payload.workspaceId !== this.options.policy.workspaceId) {
        throw new RemoteAccessError("workspace_not_allowed", "The device workspace is unavailable to this session.");
      }
      if ("taskId" in frame.payload && frame.type.startsWith("device.task.")
        && this.options.registerReads && !this.options.registerReads.permitsPeer(frame.payload.taskId, this.registerPeer(), frame.type === "device.task.status")) {
        throw new RemoteAccessError("workspace_not_allowed", "The task is unavailable to this paired device.");
      }
      this.consumeCommandBudget(commandType);
      this.sendEvent("command.accepted", {
        commandId: frame.payload.commandId,
        commandType,
        acceptedAt: this.now(),
      }, this.controlStream, frame.messageId);
      await this.executeCommand(frame as Exclude<RemoteClientFrameV1, { readonly type: "stream.ack" }>);
    } catch (error) {
      const remoteError = toRemoteError(error);
      this.sendCommandFailed(commandType, frame.payload.commandId, remoteError, frame.messageId);
    }
  }

  private async executeCommand(frame: Exclude<RemoteClientFrameV1, { readonly type: "stream.ack" }>): Promise<void> {
    const payload = frame.payload;
    switch (frame.type) {
      case "session.ping":
        this.complete(frame, { kind: "pong", nonce: frame.payload.nonce });
        return;
      case "stream.subscribe": {
        this.assertScope(frame.payload.scope);
        const stream = this.createStream(frame.payload.scope);
        this.complete(frame, { kind: "subscribed", snapshotRequired: true });
        this.sendSnapshot(stream);
        return;
      }
      case "stream.unsubscribe": {
        if (frame.payload.streamId === this.controlStream.id || !this.streams.has(frame.payload.streamId)) {
          throw new RemoteAccessError("resync_required", "The requested stream is not active.", true);
        }
        this.complete(frame, { kind: "unsubscribed" });
        this.streams.delete(frame.payload.streamId);
        return;
      }
      case "snapshot.request": {
        this.assertScope(frame.payload.scope);
        const stream = this.findOrCreateStream(frame.payload.scope);
        this.complete(frame, { kind: "snapshot_requested" });
        this.sendSnapshot(stream);
        return;
      }
      case "conversation.list": {
        const snapshot = this.options.facade.listConversations(frame.payload.workspaceId);
        this.complete(frame, { kind: "conversation_list_requested" });
        this.sendEvent("conversation.list_snapshot", snapshot, this.workspaceStream(), frame.messageId);
        return;
      }
      case "conversation.open": {
        const snapshot = this.options.facade.openConversation(
          frame.payload.workspaceId,
          frame.payload.conversationId,
          frame.payload.olderPageCursor,
        );
        this.complete(frame, { kind: "conversation_opened", conversationId: frame.payload.conversationId });
        this.sendEvent("conversation.snapshot", snapshot, this.conversationStream(frame.payload.workspaceId, frame.payload.conversationId), frame.messageId);
        return;
      }
      case "conversation.visualization.read": {
        const document = this.options.facade.readVisualization(frame.payload);
        this.complete(frame, { kind: "conversation_visualization", document });
        return;
      }
      case "conversation.visualization.read_chunk": {
        const document = this.options.facade.readVisualizationChunk(frame.payload);
        this.complete(frame, { kind: "conversation_visualization_chunk", document });
        return;
      }
      case "conversation.send_text": {
        const bodyHash = encodeBase64Url(sha256(commandHashBytes(commandHashInput(
          this.options.gatewayId,
          this.options.authenticated.device.deviceEpoch,
          frame.payload,
          this.options.policy.policyVersion,
        ))));
        const result = this.options.facade.sendText(frame.payload, { deviceId: this.deviceId, bodyHash });
        this.complete(frame, result);
        this.options.onMutation?.();
        return;
      }
      case "conversation.mark_read": {
        const result = this.options.facade.markRead(frame.payload);
        this.complete(frame, result);
        this.options.onMutation?.();
        return;
      }
      case "profile.read": {
        const profile = this.options.facade.readProfile(frame.payload.workspaceId);
        this.complete(frame, { kind: "profile_read_requested" });
        this.sendEvent("profile.snapshot", profile, this.workspaceStream(), frame.messageId);
        return;
      }
      case "profile.update": {
        const profile = this.options.facade.updateProfile(frame.payload);
        this.complete(frame, { kind: "profile_updated", revision: profile.revision });
        this.sendEvent("profile.snapshot", profile, this.workspaceStream(), frame.messageId);
        this.options.onMutation?.();
        return;
      }
      case "security.unpair":
        this.complete(frame, { kind: "device_unpaired" });
        this.options.onSelfUnpair?.();
        return;
      case "connectivity.profile.read": {
        const profile = await this.options.webRtcProfile?.();
        if (!this.closed) this.complete(frame, { kind: "webrtc_profile", profile: profile ?? null });
        return;
      }
      case "device.artifact.prepare": {
        const { selection } = frame.payload;
        if (!this.options.prepareArtifactDelivery || selection.task.workspaceBindingId !== this.options.policy.workspaceBindingId) {
          throw new RemoteAccessError("binding_changed", "The artifact workspace or device is unavailable.");
        }
        const preparation = validateRemoteArtifactPreparationV1(await this.options.prepareArtifactDelivery(selection));
        remoteArtifactGrantV1(preparation, selection);
        if (!this.closed) this.complete(frame, { kind: "device_artifact_preparation", preparation });
        return;
      }
      case "device.resource.prepare": {
        if (!this.options.prepareResourceDelivery || frame.payload.workspaceId !== this.options.policy.workspaceId) {
          throw new RemoteAccessError("binding_changed", "The resource workspace or device is unavailable.");
        }
        const preparation = await this.options.prepareResourceDelivery(frame.payload.selection, this.resourceScope());
        if (!this.closed) this.complete(frame, { kind: "device_resource_preparation", preparation });
        return;
      }
      case "device.resource.read_chunk": {
        if (!this.options.readResourceChunk || frame.payload.workspaceId !== this.options.policy.workspaceId) {
          throw new RemoteAccessError("binding_changed", "The resource workspace or device is unavailable.");
        }
        const chunk = await this.options.readResourceChunk(frame.payload.binding, frame.payload.offset, this.resourceScope());
        if (!this.closed) this.complete(frame, { kind: "device_resource_chunk", chunk });
        return;
      }
      case "device.resource.complete": {
        if (!this.options.completeResourceDelivery || frame.payload.workspaceId !== this.options.policy.workspaceId) {
          throw new RemoteAccessError("binding_changed", "The resource workspace or device is unavailable.");
        }
        const result = await this.options.completeResourceDelivery(frame.payload.receipt, this.resourceScope());
        if (!this.closed) this.complete(frame, { kind: "device_resource_ack", ...result });
        return;
      }
      case "device.owner_receipt.prepare": {
        if (!this.options.prepareOwnerReceiptDelivery) throw new RemoteAccessError("pc_unavailable", "Owner receipt delivery is unavailable.");
        const task = frame.payload.task;
        if ((task.workspaceBindingId !== undefined || task.mobileAuthorizationRevision !== undefined)
          && task.workspaceBindingId !== this.options.policy.workspaceBindingId) {
          throw new RemoteAccessError("binding_changed", "The owner receipt workspace changed.");
        }
        const preparation = validateRemoteOwnerReceiptPreparationV1(await this.options.prepareOwnerReceiptDelivery(frame.payload.task));
        if (!matchesOwnerReceiptSelectionV1(preparation.collaboration.task, frame.payload.task)) {
          throw new RemoteAccessError("binding_changed", "The owner receipt target changed.");
        }
        if (!this.closed) this.complete(frame, { kind: "device_owner_receipt_preparation", preparation });
        return;
      }
      case "device.events.append": {
        const peer = this.options.mobileDeviceEventPeer?.();
        if (!peer || !this.options.appendMobileDeviceEvent) {
          throw new RemoteAccessError("pc_unavailable", "Mobile device event delivery is unavailable.");
        }
        const result = this.options.appendMobileDeviceEvent(peer, frame.payload.event);
        this.complete(frame, { kind: "device_event_ack", status: result.status, event: result.event });
        return;
      }
      case "device.reads.review": {
        if (!this.options.registerReads) throw new RemoteAccessError("pc_unavailable", "Register read review is unavailable.");
        this.complete(frame, { kind: "device_register_read_review", reads: this.options.registerReads.listReviews(this.registerPeer()) });
        return;
      }
      case "device.list": {
        const deviceTasks = this.requireDeviceTasks();
        const snapshot = deviceTasks.listDevices(frame.payload);
        this.complete(frame, { kind: "device_list_requested" });
        this.sendEvent("device.list_snapshot", snapshot, this.workspaceStream(), frame.messageId);
        return;
      }
      case "device.capabilities": {
        const deviceTasks = this.requireDeviceTasks();
        const snapshot = deviceTasks.getCapabilities(frame.payload);
        this.complete(frame, { kind: "device_capabilities_requested", deviceId: frame.payload.deviceId });
        this.sendEvent("device.capabilities_snapshot", snapshot, this.workspaceStream(), frame.messageId);
        return;
      }
      case "device.task.status": {
        const deviceTasks = this.requireDeviceTasks();
        const snapshot = deviceTasks.getTaskStatus(frame.payload);
        this.complete(frame, { kind: "device_task_status_requested", taskId: frame.payload.taskId });
        this.sendEvent("device.task_snapshot", snapshot, this.workspaceStream(), frame.messageId);
        return;
      }
      case "device.task.approve": {
        const deviceTasks = this.requireDeviceTasks();
        this.assertApprovalWindow(frame.payload.approvalExpiresAt, frame.expiresAt);
        const error = this.options.registerReads?.approvalError(frame.payload);
        if (error) throw new RemoteAccessError(error, "The register read no longer matches a current review.");
        const snapshot = deviceTasks.approveTask(frame.payload);
        this.complete(frame, {
          kind: "device_task_approval_requested",
          taskId: frame.payload.taskId,
          actionId: frame.payload.actionId,
        });
        this.sendEvent("device.task_snapshot", snapshot, this.workspaceStream(), frame.messageId);
        return;
      }
      case "device.task.revoke": {
        const deviceTasks = this.requireDeviceTasks();
        const snapshot = deviceTasks.revokeTask(frame.payload);
        this.complete(frame, {
          kind: "device_task_revocation_requested",
          taskId: frame.payload.taskId,
          ...(frame.payload.actionId === undefined ? {} : { actionId: frame.payload.actionId }),
        });
        this.sendEvent("device.task_snapshot", snapshot, this.workspaceStream(), frame.messageId);
        return;
      }
      default:
        throw new RemoteAccessError("protocol_incompatible", `Unsupported command: ${(payload as { commandId: string }).commandId}`);
    }
  }

  private complete(
    frame: Exclude<RemoteClientFrameV1, { readonly type: "stream.ack" }>,
    result: RemoteCommandResultMapV1[RemoteLifecycleCommandTypeV1],
  ): void {
    const completed: RemoteCommandCompletedV1 = {
      commandId: frame.payload.commandId,
      commandType: frame.type,
      result,
      completedAt: this.now(),
    } as RemoteCommandCompletedV1;
    this.sendEvent("command.completed", completed, this.controlStream, frame.messageId);
  }

  private sendCommandFailed(
    commandType: RemoteLifecycleCommandTypeV1,
    commandId: string,
    error: { readonly code: RemoteCommandFailedV1["error"]["code"]; readonly message: string; readonly retryable: boolean },
    requestId: string,
  ): void {
    const failed = {
      commandId,
      commandType,
      error,
      failedAt: this.now(),
    } as RemoteCommandFailedV1;
    this.sendEvent("command.failed", failed, this.controlStream, requestId);
  }

  private sendSnapshot(stream: RemoteStreamState): void {
    stream.snapshotId = `snapshot_${randomUUID()}`;
    if (stream.scope.kind === "workspace") {
      this.sendEvent("workspace.summary", this.options.facade.workspaceSummary(), stream);
      this.sendEvent("conversation.list_snapshot", this.options.facade.listConversations(stream.scope.workspaceId), stream);
      this.sendEvent("profile.snapshot", this.options.facade.readProfile(stream.scope.workspaceId), stream);
    } else {
      this.sendEvent("conversation.snapshot", this.options.facade.openConversation(
        stream.scope.workspaceId,
        stream.scope.conversationId,
      ), stream);
    }
  }

  private assertCapability(commandType: RemoteLifecycleCommandTypeV1): void {
    const required = commandCapability(commandType);
    if (required && !this.options.policy.capabilities.includes(required)) {
      throw new RemoteAccessError("capability_not_allowed", `Remote capability is not allowed: ${required}`);
    }
    if (commandType === "device.reads.review" && !this.options.policy.capabilities.includes("device.read")) {
      throw new RemoteAccessError("capability_not_allowed", "Device read access is required.");
    }
  }

  private registerPeer(): RegisterReadPeer {
    return { workspaceId: this.options.policy.workspaceId, workspaceBindingId: this.options.policy.workspaceBindingId,
      deviceId: this.deviceId, deviceEpoch: this.options.authenticated.device.deviceEpoch };
  }

  private resourceScope(): RemoteResourceDeliveryScopeV1 {
    return {
      sessionId: this.sessionId,
      deviceId: this.deviceId,
      deviceEpoch: this.options.authenticated.device.deviceEpoch,
      workspaceBindingId: this.options.policy.workspaceBindingId,
    };
  }

  private requireDeviceTasks(): RemoteDeviceTaskFacade {
    if (!this.options.deviceTasks) {
      throw new RemoteAccessError("pc_unavailable", "Device task execution is not available on this Gateway.", true);
    }
    return this.options.deviceTasks;
  }

  private assertApprovalWindow(approvalExpiresAt: string, commandExpiresAt: string): void {
    const now = Date.parse(this.now());
    const approvalExpiry = Date.parse(approvalExpiresAt);
    const commandExpiry = Date.parse(commandExpiresAt);
    if (!Number.isFinite(approvalExpiry) || approvalExpiry <= now || approvalExpiry > commandExpiry) {
      throw new RemoteAccessError("command_expired", "Device approval expiry must be within the authenticated command window.");
    }
  }

  private sendEvent<TType extends RemoteServerEventTypeV1>(
    type: TType,
    payload: RemoteServerEventPayloadMapV1[TType],
    stream: RemoteStreamState,
    requestId?: string,
  ): void {
    if (this.closed || this.options.socket.readyState !== 1) {
      return;
    }
    if (this.options.socket.bufferedAmount > MAX_BUFFERED_BYTES) {
      this.close(1013, "Remote client is too slow; resync required.");
      return;
    }
    const occurredAt = this.now();
    stream.serverSeq += 1;
    const frame: RemoteServerFrameV1 = {
      version: REMOTE_PROTOCOL_VERSION,
      type,
      messageId: `server_message_${randomUUID()}`,
      gatewayId: this.options.gatewayId,
      sessionId: this.sessionId,
      sentAt: occurredAt,
      ...(requestId ? { requestId } : {}),
      payload,
      streamId: stream.id,
      eventId: `event_${randomUUID()}`,
      serverSeq: stream.serverSeq,
      occurredAt,
    } as RemoteServerFrameV1;
    const encoded = JSON.stringify(frame);
    const commandType = type === "command.completed" ? (payload as RemoteCommandCompletedV1).commandType : undefined;
    if ((commandType === "conversation.visualization.read" || commandType === "conversation.visualization.read_chunk")
      && Buffer.byteLength(encoded) > REMOTE_PROTOCOL_LIMITS.maxFrameBytes) {
      stream.serverSeq -= 1;
      throw new RemoteAccessError("payload_too_large", "Visualization exceeds the remote frame limit.");
    }
    this.options.socket.send(encoded);
  }

  private handleAck(streamId: string, ackServerSeq: number): void {
    const stream = this.streams.get(streamId);
    if (!stream) {
      this.closePolicyViolation("Acknowledged stream is not active.");
      return;
    }
    const decision = evaluateCumulativeAckV1(stream.ackServerSeq, stream.serverSeq, ackServerSeq);
    if (decision.kind === "advance") {
      stream.ackServerSeq = decision.next;
      return;
    }
    if (decision.kind !== "duplicate") {
      this.closePolicyViolation("Stream acknowledgement is invalid.");
    }
  }

  private assertScope(scope: RemoteStreamScopeV1): void {
    if (scope.kind === "workspace") {
      this.options.facade.listConversations(scope.workspaceId);
    } else {
      this.options.facade.openConversation(scope.workspaceId, scope.conversationId);
    }
  }

  private createStream(scope: RemoteStreamScopeV1): RemoteStreamState {
    const existing = this.findStream(scope);
    if (existing) {
      return existing;
    }
    const stream: RemoteStreamState = {
      id: `stream_${randomUUID()}`,
      scope,
      snapshotId: `snapshot_${randomUUID()}`,
      serverSeq: 0,
      ackServerSeq: 0,
    };
    this.streams.set(stream.id, stream);
    return stream;
  }

  private findOrCreateStream(scope: RemoteStreamScopeV1): RemoteStreamState {
    return this.findStream(scope) ?? this.createStream(scope);
  }

  private findStream(scope: RemoteStreamScopeV1): RemoteStreamState | undefined {
    return [...this.streams.values()].find((stream) => sameScope(stream.scope, scope));
  }

  private workspaceStream(): RemoteStreamState {
    return [...this.streams.values()].find((stream) => stream !== this.controlStream && stream.scope.kind === "workspace")
      ?? this.controlStream;
  }

  private conversationStream(workspaceId: string, conversationId: string): RemoteStreamState {
    return this.findOrCreateStream({ kind: "conversation", workspaceId, conversationId });
  }

  private consumeFrameBudget(): void {
    const nowMs = Date.parse(this.now());
    if (nowMs - this.rateWindowStartedAt >= 60_000) {
      this.rateWindowStartedAt = nowMs;
      this.frameCount = 0;
      this.commandCount = 0;
      this.visualizationChunkCount = 0;
      this.resourceChunkCount = 0;
    }
    const limit = this.supportsVisualizationChunks || this.supportsResourceChunks
      ? MAX_CHUNK_SESSION_FRAMES_PER_MINUTE
      : MAX_COMMANDS_PER_MINUTE;
    if (++this.frameCount > limit) {
      throw new RemoteAccessError("rate_limited", "Remote frame rate exceeded.", true);
    }
  }

  private consumeCommandBudget(commandType: RemoteLifecycleCommandTypeV1): void {
    if (commandType === "conversation.visualization.read_chunk") {
      if (!this.supportsVisualizationChunks) return;
      if (++this.visualizationChunkCount > MAX_VISUALIZATION_CHUNKS_PER_MINUTE) {
        throw new RemoteAccessError("rate_limited", "Visualization read rate exceeded. Try again in a minute.", true);
      }
    } else if (commandType === "device.resource.read_chunk") {
      if (!this.supportsResourceChunks) return;
      if (++this.resourceChunkCount > MAX_RESOURCE_CHUNKS_PER_MINUTE) {
        throw new RemoteAccessError("rate_limited", "Resource read rate exceeded. Try again in a minute.", true);
      }
    } else if (++this.commandCount > MAX_COMMANDS_PER_MINUTE) {
      throw new RemoteAccessError("rate_limited", "Remote command rate exceeded.", true);
    }
  }

  private closePolicyViolation(reason: string): void {
    this.close(1008, reason.slice(0, 120));
  }

  private close(code: number, reason: string): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.options.socket.close(code, reason.slice(0, 120));
    this.options.onClosed?.(this);
  }
}

function commandCapability(
  commandType: RemoteLifecycleCommandTypeV1,
): RemoteAccessPolicySummaryV1["capabilities"][number] | undefined {
  if (commandType === "conversation.list" || commandType === "conversation.open" || commandType === "conversation.visualization.read"
    || commandType === "conversation.visualization.read_chunk" || commandType === "snapshot.request" || commandType === "stream.subscribe") {
    return "conversation.read";
  }
  if (commandType === "conversation.send_text") {
    return "conversation.send_text";
  }
  if (commandType === "conversation.mark_read") {
    return "conversation.mark_read";
  }
  if (commandType === "profile.read" || commandType === "connectivity.profile.read") {
    return "profile.read";
  }
  if (commandType === "profile.update") {
    return "profile.update";
  }
  if (commandType === "security.unpair") {
    return "security.unpair";
  }
  if (commandType === "device.resource.read_chunk" || commandType === "device.artifact.prepare" || commandType === "device.owner_receipt.prepare" || commandType === "device.list" || commandType === "device.capabilities" || commandType === "device.task.status") {
    return "device.read";
  }
  if (commandType === "device.resource.prepare" || commandType === "device.resource.complete") {
    return "device.approve";
  }
  if (commandType === "device.events.append") {
    return "device.events.append";
  }
  if (commandType === "device.task.approve" || commandType === "device.reads.review") {
    return "device.approve";
  }
  if (commandType === "device.task.revoke") {
    return "device.revoke";
  }
  return undefined;
}

function sameScope(left: RemoteStreamScopeV1, right: RemoteStreamScopeV1): boolean {
  return left.kind === right.kind
    && left.workspaceId === right.workspaceId
    && (left.kind === "workspace" || (right.kind === "conversation" && left.conversationId === right.conversationId));
}

function deltaConversationId(delta: RemoteConversationDeltaV1): string {
  if (delta.operation === "conversation_upsert") {
    return delta.conversation.conversationId;
  }
  if (delta.operation === "read_state") {
    return delta.readState.conversationId;
  }
  return delta.conversationId;
}

function toRemoteError(error: unknown): RemoteCommandFailedV1["error"] {
  if (error instanceof RemoteAccessError) {
    return { code: error.code, message: error.message, retryable: error.retryable };
  }
  return { code: "pc_unavailable", message: error instanceof Error ? error.message : String(error), retryable: false };
}
