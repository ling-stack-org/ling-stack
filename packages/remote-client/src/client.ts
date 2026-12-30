import {
  REMOTE_PROTOCOL_VERSION,
  REMOTE_DEVICE_REGISTER_READ_REVIEW_FEATURE,
  REMOTE_OWNER_RECEIPT_DELIVERY_FEATURE,
  REMOTE_ARTIFACT_DELIVERY_FEATURE, type RemoteArtifactSelectionV1,
  REMOTE_RESOURCE_DELIVERY_FEATURE, REMOTE_RESOURCE_CHUNK_BYTES, type RemoteResourceSelectionV1,
  type RemoteResourceReceiptV1, type DeviceResourceDeliveryRecordV1,
  isDeviceContextPlanJournalV1,
  isDeviceContextRuntimeHandoffV1,
  type DeviceContextPlanJournalV1,
  type DeviceContextRuntimeHandoffV1,
  REMOTE_MOBILE_DEVICE_EVENTS_FEATURE,
  REMOTE_WEBRTC_PROFILE_FEATURE,
  isPcMobileTaskBindingV1, type PcMobileTaskBindingV1, type RemoteOwnerReceiptPreparationV1,
  REMOTE_VISUALIZATION_CHUNKS_FEATURE,
  REMOTE_VISUALIZATION_CHUNK_BYTES,
  REMOTE_VISUALIZATION_FEATURE,
  type ConversationVisualization,
  type RemoteAuthChallengeV1,
  type RemoteAuthProofV1,
  type RemoteDeviceTaskSnapshotV1,
  type RemoteMobileDeviceEventV1,
  type RemoteClientCommandPayloadMapV1,
  type RemoteClientCommandTypeV1,
  type RemoteClientFrameV1,
  type RemoteCommandFailedV1,
  type RemoteCommandResultMapV1,
  type RemoteConversationOpenCommandV1,
  type RemoteMarkConversationReadCommandV1,
  type RemoteProfileUpdateCommandV1,
  type RemoteResumeCursorV1,
  type RemoteRegisterReadReviewV1,
  type RemoteSendTextCommandV1,
  type RemoteServerFrameV1,
  type RemoteVisualizationChunk,
} from "@ling-stack/contracts";
import {
  validateRemoteArtifactSelectionV1, remoteArtifactGrantV1,
  canonicalizeJson, decodeRemoteResourceChunkV1, verifyRemoteResourceBytesV1, validateRemoteResourceSelectionV1,
  matchesOwnerReceiptSelectionV1,
  connectPairedOwnerReceiptRelayV1,
  openPairedWebRtcDataChannelV1,
  type PairedWebRtcRouteV1,
  type PcMobilePairAuthorityV1,
  connectLingServerWebSocketV1,
  fingerprintPublicJwkSync,
  type PcMobilePairedReceiptRelayOptionsV1,
  type PcMobileReceiptCryptoV1,
  authChallengeSigningBytes,
  authChallengeSigningInput,
  authProofSigningBytes,
  authProofSigningInput,
  encodeBase64Url,
  decodeBase64Url,
  decodeUtf8Strict,
  isRemoteProtocolError,
  parseRemoteServerFrameV1,
  sha256,
  validateRemoteAuthChallengeV1,
  validateRemoteMobileDeviceEventV1,
} from "@ling-stack/remote-protocol";
import { receivePairedArtifact, type RemoteArtifactReceiverFactoryV1 } from "./artifact-delivery.js";
import { runtimeHandoffPayloadDigest } from "./device-context-handoff.js";
import {
  createInitialRemoteClientState,
  normalizeRemoteDeviceTaskState,
  reduceRemoteClientState,
  type RemoteClientState,
  type RemotePendingSend,
  type RemoteStateAction,
} from "./state.js";
import {
  RemoteHttpTransportError,
  remoteWebSocketUrl,
  type RemoteBindingStore,
  type RemoteBindingV1,
  type RemoteCacheStore,
  type RemoteClock,
  type RemoteDeviceKeyAdapter,
  type RemoteEntropy,
  type RemoteHttpClient,
  type RemoteWebSocketFactory,
  type RemoteWebSocketLike,
  type RemoteConnectionDiagnosticV1,
} from "./types.js";

import { exchangeWebRtcHandshake, webRtcSessionSocket, WebRtcTransportError } from "./webrtc-session.js";

type CommandType = Exclude<RemoteClientCommandTypeV1, "stream.ack">;

// Gateway counts every client frame, including stream acknowledgements. A
// successful task status refresh uses one command frame plus three ACK frames.
// Keep enough headroom for the initial subscription and operator traffic.
const REMOTE_GATEWAY_FRAME_LIMIT_PER_MINUTE = 120;
const DEVICE_TASK_STATUS_CLIENT_FRAMES = 4;
const DEVICE_TASK_RESYNC_RESERVED_FRAMES = 56;
const MAX_DEVICE_TASK_RESYNC_BATCH = Math.floor(
  (REMOTE_GATEWAY_FRAME_LIMIT_PER_MINUTE - DEVICE_TASK_RESYNC_RESERVED_FRAMES) / DEVICE_TASK_STATUS_CLIENT_FRAMES,
);
const DEVICE_TASK_RESYNC_INTERVAL_MS = 60_000;

export type RemoteWebRtcRouteFactory = (signal: AbortSignal) => Promise<PairedWebRtcRouteV1 | undefined>;

interface GatewayAuthentication {
  readonly proof: RemoteAuthProofV1;
  readonly features: readonly string[];
}

export interface RemoteCommandHandle<TResult> {
  readonly commandId: string;
  readonly completion: Promise<TResult>;
}

export interface RemoteContextHandoffExportInput {
  readonly handoffId: string;
  readonly sourceRuntimeId: string;
  readonly targetRuntimeId: string;
  readonly createdAt: string;
  readonly expiresAt: string;
}

export interface RemoteResourceChannelV1 {
  activate(input: { readonly delivery: DeviceResourceDeliveryRecordV1; readonly artifactBytes: Uint8Array }): void | Promise<void>;
  verify(input: { readonly delivery: DeviceResourceDeliveryRecordV1; readonly artifactBytes: Uint8Array }): Promise<{
    readonly verified: true;
    readonly runtimeId: string;
    readonly runtimeKind: string;
    readonly resourceId: string;
    readonly revision: string;
    readonly artifactDigest: string;
  }>;
  rollback(input: { readonly delivery: DeviceResourceDeliveryRecordV1; readonly artifactBytes: Uint8Array }): void | Promise<void>;
  abortActivation?(input: { readonly delivery: DeviceResourceDeliveryRecordV1; readonly artifactBytes: Uint8Array }): void | Promise<void>;
}

interface PendingCommand<TResult = unknown> {
  readonly commandId: string;
  messageId: string;
  readonly type: CommandType;
  readonly payload: RemoteClientCommandPayloadMapV1[CommandType];
  readonly resolve: (result: TResult) => void;
  readonly reject: (error: Error) => void;
}

export interface RemoteSessionClientOptions {
  readonly binding: RemoteBindingV1;
  readonly bindingStore: RemoteBindingStore;
  readonly cacheStore: RemoteCacheStore<RemoteClientState>;
  readonly http: RemoteHttpClient;
  readonly keys: RemoteDeviceKeyAdapter;
  readonly entropy: RemoteEntropy;
  readonly clock: RemoteClock;
  readonly webSocketFactory: RemoteWebSocketFactory;
  readonly autoReconnect?: boolean;
  /** Issues a fresh direct route for each connection attempt, including reconnects. */
  readonly pairedWebRtcRoute?: () => Promise<PairedWebRtcRouteV1 | undefined>;
  /** Issues ordered WebRTC route candidates for each connection attempt. */
  readonly pairedWebRtcRoutes?: () => Promise<readonly PairedWebRtcRouteV1[]>;
  /** Issues lazy ordered WebRTC route candidates for each connection attempt. */
  readonly pairedWebRtcRouteCandidates?: (client: RemoteSessionClient, signal: AbortSignal) => Promise<readonly RemoteWebRtcRouteFactory[]>;
  readonly receiptCrypto?: PcMobileReceiptCryptoV1;
  readonly requestConversationVisualizations?: boolean;
  readonly requestDeviceRegisterReadReviews?: boolean;
  readonly requestOwnerReceiptDelivery?: boolean;
  readonly requestArtifactDelivery?: boolean;
  readonly requestResourceDelivery?: boolean;
  readonly artifactControlSocket?: (url: string) => WebSocket;
  readonly requestMobileDeviceEvents?: boolean;
  readonly requestWebRtcProfile?: boolean;
  /** Receives redacted route, handshake, cursor-resume, and revocation diagnostics. */
  readonly onDiagnostics?: (event: RemoteConnectionDiagnosticV1) => void;
}

export class RemoteSessionClient {
  private binding: RemoteBindingV1;
  private readonly receiptLifetime = new AbortController();
  private stateValue = createInitialRemoteClientState();
  private readonly listeners = new Set<(state: RemoteClientState) => void>();
  private readonly taskReads = new Map<string, {
    taskId: string;
    resolve: (snapshot: RemoteDeviceTaskSnapshotV1) => void;
    reject: (error: Error) => void;
  }>();
  private readonly commands = new Map<string, PendingCommand>();
  private readonly outboundByMessage = new Map<string, PendingCommand>();
  private readonly streamSequences = new Map<string, number>();
  private readonly streamSnapshots = new Map<string, string>();
  private socket?: RemoteWebSocketLike;
  private connectionLifetime = new AbortController();
  private upgrading?: Promise<boolean>;
  private usingWebRtc = false;
  private connectPromise?: Promise<void>;
  private frameQueue = Promise.resolve();
  private bindingMutation = Promise.resolve();
  private clientSeq = 0;
  private reconnectAttempts = 0;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private listTimer?: ReturnType<typeof setTimeout>;
  private authAbort?: AbortController;
  private deviceTaskResyncTimer?: ReturnType<typeof setTimeout>;
  private deviceTaskResyncIds: string[] = [];
  private intentionalClose = false;
  private connectionGeneration = 0;
  private registerReadReviewNegotiated = false;
  private ownerReceiptNegotiated = false;
  private artifactNegotiated = false;
  private resourceNegotiated = false;
  private mobileDeviceEventsNegotiated = false;
  private webRtcProfileNegotiated = false;
  private reviewedReads = new WeakMap<RemoteRegisterReadReviewV1, string>();
  private visualizationNegotiated = false;
  private visualizationChunksNegotiated = false;
  private readyResolve?: () => void;
  private readyReject?: (error: Error) => void;
  private replayPendingCommandsOnNextSession = false;

  constructor(private readonly options: RemoteSessionClientOptions) {
    this.binding = options.binding;
  }

  private reportDiagnostic(input: Omit<RemoteConnectionDiagnosticV1, "at" | "generation">): void {
    this.options.onDiagnostics?.({ ...input, at: this.options.clock.now(), generation: this.connectionGeneration });
  }

  /** Authenticates an enrolled mobile peer with the device key from its active Gateway binding. */
  async connectOwnerReceiptControl(options: Omit<Parameters<typeof connectLingServerWebSocketV1>[0], "peerKind" | "signer" | "peerCrypto">) {
    const stored = await this.receiptBinding();
    const signal = options.signal ? AbortSignal.any([options.signal, this.receiptLifetime.signal]) : this.receiptLifetime.signal;
    const client = await connectLingServerWebSocketV1({
      ...options, signal, peerKind: "mobile", peerCrypto: {
        randomBytes: length => this.options.entropy.randomBytes(length),
        verify: (publicKey, bytes, signature) => this.options.keys.verify(publicKey, bytes, signature),
      }, signer: { sign: bytes => this.options.keys.sign(stored.deviceKeyId, bytes) },
    });
    if (signal.aborted) {
      await client.close();
      throw new Error("Receipt pairing was revoked during authentication");
    }
    return client;
  }

  async connectPairedWebRtc(options: PairedWebRtcRouteV1) {
    let closing: Promise<void> | undefined;
    const release = () => {
      if (closing) return;
      closing = options.client.close();
      options.onClose?.();
    };
    try {
      return await openPairedWebRtcDataChannelV1({ ...options, onClose: release, crypto: {
        randomBytes: length => this.options.entropy.randomBytes(length),
        verify: (key, bytes, signature) => this.options.keys.verify(key, bytes, signature),
      } }, await this.pairAuthority());
    } catch (error) {
      release();
      await closing;
      throw error;
    }
  }

  async readPairedWebRtcProfile() {
    if (!this.webRtcProfileNegotiated) return undefined;
    const sessionId = this.requireSessionId();
    const { completion } = await this.sendCommand("connectivity.profile.read", {
      commandId: await this.options.entropy.randomId("rtc_profile"), workspaceId: this.requireWorkspaceId(),
    }, { sessionId, timeoutMs: 10_000 });
    const { profile } = await completion;
    if (sessionId !== this.requireSessionId()) throw new Error("remote_session_changed");
    if (profile) {
      const current = await this.pairAuthority();
      const binding = current.read();
      if (!binding || binding.gatewayFingerprint !== profile.pcEnrollment.publicKeyFingerprint
        || binding.deviceFingerprint !== profile.mobileEnrollment.publicKeyFingerprint) throw new Error("WebRTC profile differs from this pairing.");
    }
    return profile;
  }

  async connectOwnerReceiptRelay(options: PcMobilePairedReceiptRelayOptionsV1) {
    return connectPairedOwnerReceiptRelayV1({ ...options, crypto: options.crypto ?? this.options.receiptCrypto }, await this.pairAuthority());
  }

  private async pairAuthority(): Promise<PcMobilePairAuthorityV1> {
    const binding = await this.receiptBinding();
    const key = await this.options.keys.generateOrLoad(binding.deviceKeyId);
    if (key.privateKeyExportable !== false || key.keyId !== binding.deviceKeyId) throw new Error("Paired Mobile signing key is unavailable");
    const deviceFingerprint = fingerprintPublicJwkSync(key.publicJwk);
    return {
      role: "mobile",
      revocation: this.receiptLifetime.signal,
      read: () => {
        const current = this.binding;
        if (current.status !== "active" || current.deviceKeyId !== binding.deviceKeyId || current.deviceId !== binding.deviceId
          || current.deviceEpoch !== binding.deviceEpoch || current.gatewayId !== binding.gatewayId) return undefined;
        return {
          gatewayOrigin: current.gatewayOrigin, gatewayId: current.gatewayId, gatewayFingerprint: current.gatewayIdentityFingerprint,
          deviceId: current.deviceId, deviceFingerprint, deviceEpoch: current.deviceEpoch,
        };
      },
      sign: bytes => this.options.keys.sign(binding.deviceKeyId, bytes),
      verifyPeer: (bytes, signature) => this.options.keys.verify(binding.gatewayIdentityPublicKeyJwk, bytes, signature),
    };
  }

  private async receiptBinding(): Promise<RemoteBindingV1> {
    const stored = await this.options.bindingStore.read();
    const binding = this.binding;
    if (!stored || stored.status !== "active" || binding.status !== "active" || stored.gatewayId !== binding.gatewayId
      || stored.gatewayIdentityFingerprint !== binding.gatewayIdentityFingerprint || stored.gatewayOrigin !== binding.gatewayOrigin
      || stored.deviceId !== binding.deviceId || stored.deviceKeyId !== binding.deviceKeyId || stored.deviceEpoch !== binding.deviceEpoch) {
      throw new Error("Active receipt pairing is unavailable");
    }
    return binding;
  }

  get state(): RemoteClientState {
    return this.stateValue;
  }

  subscribe(listener: (state: RemoteClientState) => void): () => void {
    this.listeners.add(listener);
    listener(this.stateValue);
    return () => this.listeners.delete(listener);
  }

  async restoreCachedState(): Promise<void> {
    const generation = this.connectionGeneration;
    if (this.state.connection !== "disconnected") return;
    const cache = await this.readBoundCache();
    if (!cache || generation !== this.connectionGeneration) return;
    this.stateValue = {
      ...cache.state,
      connection: "disconnected",
      conversationListCurrent: false,
      lastError: undefined,
    };
    this.emit();
  }

  /** Export a persisted redacted context plan through the authenticated Gateway session. */
  async exportContextHandoff(planId: string, input: RemoteContextHandoffExportInput): Promise<DeviceContextRuntimeHandoffV1> {
    const sessionId = this.requireContextHandoffSession();
    const binding = this.binding;
    const { handoffId, sourceRuntimeId, targetRuntimeId, createdAt, expiresAt } = input;
    if (sourceRuntimeId !== binding.gatewayId || targetRuntimeId !== binding.deviceId
      || !planId.trim() || planId === "." || planId === ".." || !handoffId.trim()
      || !contextHandoffLive(input, this.options.clock.now())) throw new Error("invalid_context_handoff");
    const response = await this.options.http.postJson<{ readonly handoff?: unknown }>(
      binding.gatewayOrigin,
      `/v1/device-support/context/plans/${encodeURIComponent(planId)}/handoff`,
      input,
      { headers: this.contextHandoffHeaders(sessionId) },
    );
    if (binding !== this.binding || sessionId !== this.requireContextHandoffSession()) throw new Error("remote_session_changed");
    const handoff = response.body?.handoff;
    if (response.status !== 201 || !isDeviceContextRuntimeHandoffV1(handoff)
      || handoff.sourceRuntimeId !== sourceRuntimeId || handoff.targetRuntimeId !== targetRuntimeId
      || handoff.handoffId !== handoffId || handoff.plan.planId !== planId
      || handoff.createdAt !== createdAt || handoff.expiresAt !== expiresAt
      || !contextHandoffLive(handoff, this.options.clock.now()) || !matchesContextPayload(handoff, binding.deviceId)) {
      throw new Error("invalid_context_handoff_response");
    }
    return handoff;
  }

  /** Import a redacted context plan into the current Daemon owner. */
  async importContextHandoff(
    handoff: DeviceContextRuntimeHandoffV1,
    runtimeId: string,
    now: string,
  ): Promise<DeviceContextPlanJournalV1> {
    const sessionId = this.requireContextHandoffSession();
    const binding = this.binding;
    // The local queue may supply its device ID, but the envelope must already address the Gateway.
    if ((runtimeId !== binding.deviceId && runtimeId !== binding.gatewayId)
      || !Number.isFinite(Date.parse(now))
      || !isDeviceContextRuntimeHandoffV1(handoff)
      || handoff.sourceRuntimeId !== binding.deviceId || handoff.targetRuntimeId !== binding.gatewayId
      || !contextHandoffLive(handoff, this.options.clock.now()) || !matchesContextPayload(handoff, binding.deviceId)) {
      throw new Error("invalid_context_handoff");
    }
    const expectedPlan = canonicalizeJson(handoff.plan);
    const response = await this.options.http.postJson<{ readonly plan?: unknown }>(
      binding.gatewayOrigin,
      "/v1/device-support/context/handoff/import",
      { handoff, runtimeId: binding.gatewayId, now },
      { headers: this.contextHandoffHeaders(sessionId) },
    );
    if (binding !== this.binding || sessionId !== this.requireContextHandoffSession()) throw new Error("remote_session_changed");
    const plan = response.body?.plan;
    if (response.status !== 200 || !isDeviceContextPlanJournalV1(plan) || canonicalizeJson(plan) !== expectedPlan) {
      throw new Error("invalid_context_plan_response");
    }
    return plan;
  }

  private async readBoundCache() {
    const binding = this.binding;
    const { workspaceBindingId } = binding;
    if (!workspaceBindingId || binding.status !== "active") return;
    const cache = await this.options.cacheStore.read(workspaceBindingId);
    if (binding !== this.binding || cache?.workspaceBindingId !== workspaceBindingId) return;
    const { pairing, state } = cache;
    if (pairing && (pairing.gatewayId !== binding.gatewayId || pairing.gatewayIdentityFingerprint !== binding.gatewayIdentityFingerprint
      || pairing.deviceId !== binding.deviceId || pairing.deviceEpoch !== binding.deviceEpoch
      || (pairing.routingRevision ?? 0) !== (binding.routingRevision ?? 0))) return;
    // A pre-upgrade cache has no pairing stamp. Only its conversation state is reusable.
    const read = pairing && state.workspaceBindingId === workspaceBindingId && state.policy?.workspaceBindingId === workspaceBindingId
      && state.policy.capabilities.includes("device.read");
    return {
      ...cache,
      state: {
        ...state,
        ...normalizeRemoteDeviceTaskState(read ? state.deviceTasks : undefined, read ? state.deviceTaskIds : undefined),
        registerReadHistory: read && this.options.requestDeviceRegisterReadReviews && state.policy?.capabilities.includes("device.approve")
          ? state.registerReadHistory : undefined,
      },
    };
  }

  async connect(): Promise<void> {
    if (this.binding.status !== "active") {
      throw new Error("remote_binding_revoked");
    }
    if (this.stateValue.connection === "connected") {
      return;
    }
    if (!this.connectPromise) {
      this.clearReconnectTimer();
      const generation = ++this.connectionGeneration;
      const tracked = this.openAuthenticatedSession(generation).finally(() => {
        if (this.connectPromise === tracked) {
          this.connectPromise = undefined;
        }
      });
      this.connectPromise = tracked;
    }
    return await this.connectPromise;
  }

  disconnect(): void {
    this.invalidateConnection(1000, "client_disconnect");
    this.dispatch({ type: "connection", status: "disconnected" });
  }

  /** Keep the current Gateway session usable while a fresh route proves its identity. */
  async refreshWebRtcRoute(): Promise<boolean> {
    if (this.usingWebRtc || !this.options.pairedWebRtcRouteCandidates || this.state.connection !== "connected") return false;
    if (!this.upgrading) {
      const generation = this.connectionGeneration;
      const attempt = this.tryWebRtc(generation).finally(() => {
        if (this.upgrading !== attempt) return;
        this.upgrading = undefined;
        if (!this.socket && this.state.connection === "reconnecting" && this.isConnectionActive(generation)) this.scheduleReconnect();
      });
      this.upgrading = attempt;
    }
    return this.upgrading;
  }

  async openConversation(conversationId: string, olderPageCursor?: string): Promise<RemoteCommandHandle<RemoteCommandResultMapV1["conversation.open"]>> {
    const workspaceId = this.requireWorkspaceId();
    return await this.sendCommand("conversation.open", {
      commandId: await this.options.entropy.randomId("open"),
      workspaceId,
      conversationId,
      ...(olderPageCursor ? { olderPageCursor } : {}),
    });
  }

  async readDeviceTask(taskId: string): Promise<RemoteDeviceTaskSnapshotV1> {
    this.deviceTaskResyncIds = this.deviceTaskResyncIds.filter(id => id !== taskId);
    const sessionId = this.requireSessionId();
    const workspaceId = this.requireWorkspaceId();
    if (!this.state.policy?.capabilities.includes("device.read")) throw new Error("device_read_unavailable");
    const [commandId, messageId] = await Promise.all([
      this.options.entropy.randomId("task_status"), this.options.entropy.randomId("message"),
    ]);
    const snapshot = new Promise<RemoteDeviceTaskSnapshotV1>((resolve, reject) => {
      this.taskReads.set(messageId, { taskId, resolve, reject });
    });
    const timer = setTimeout(() => this.taskReads.get(messageId)?.reject(new Error("device_task_snapshot_timeout")), 15_000);
    try {
      const completion = this.sendCommand("device.task.status", { commandId, workspaceId, taskId },
        { sessionId, messageId, timeoutMs: 15_000 }).then(handle => handle.completion);
      const [record, result] = await Promise.all([snapshot, completion]);
      if (result.taskId !== taskId || this.requireSessionId() !== sessionId) throw new Error("device_task_binding_changed");
      this.dispatch({ type: "device_task_snapshot", snapshot: record });
      await this.persistCache();
      return record;
    } finally {
      clearTimeout(timer);
      this.taskReads.delete(messageId);
    }
  }

  get supportsArtifactDelivery(): boolean {
    return this.state.connection === "connected" && this.artifactNegotiated && this.state.policy?.capabilities.includes("device.read") === true;
  }

  get supportsResourceDelivery(): boolean {
    const capabilities = this.state.policy?.capabilities;
    return this.state.connection === "connected" && this.resourceNegotiated
      && capabilities?.includes("device.read") === true && capabilities.includes("device.approve");
  }

  async deliverResource(selection: RemoteResourceSelectionV1, channel: RemoteResourceChannelV1, cancellation?: AbortSignal) {
    const reviewed = validateRemoteResourceSelectionV1(selection);
    const sessionId = this.requireSessionId();
    const workspaceId = this.requireWorkspaceId();
    const lifetime = this.connectionLifetime.signal;
    const current = () => !lifetime.aborted && this.supportsResourceDelivery && this.currentSessionId === sessionId
      && this.state.workspaceBindingId === reviewed.workspaceBindingId && this.binding.deviceId === reviewed.binding.runtimeId;
    if (!current() || cancellation?.aborted) throw new Error("resource_delivery_unavailable");

    // Allocate both IDs before the final route check so a command cannot be sent across an asynchronous cancellation.
    const ids = async (prefix: string) => {
      const [commandId, messageId] = await Promise.all([this.options.entropy.randomId(prefix), this.options.entropy.randomId("message")]);
      return { commandId, bounds: { messageId, sessionId, timeoutMs: 15_000 } };
    };
    const prepare = await ids("resource_prepare");
    if (!current() || cancellation?.aborted) throw new Error("resource_route_changed");
    const { completion } = await this.sendCommand("device.resource.prepare", {
      commandId: prepare.commandId, workspaceId, selection: reviewed,
    }, prepare.bounds);
    const { binding, delivery } = (await completion).preparation;
    if (canonicalizeJson(binding.selection) !== canonicalizeJson(reviewed)) throw new Error("resource_selection_mismatch");
    const deadline = Date.parse(binding.expiresAt);
    const live = () => current() && Date.parse(this.options.clock.now()) < deadline;
    const check = () => { if (!live() || cancellation?.aborted) throw new Error("resource_route_changed"); };
    const complete = await ids("resource_complete");
    const report = async (verified: boolean) => {
      const receipt: RemoteResourceReceiptV1 = { binding, verified };
      const handle = await this.sendCommand("device.resource.complete", { commandId: complete.commandId, workspaceId, receipt }, complete.bounds);
      return await handle.completion;
    };

    let abort: (() => Promise<void>) | undefined;
    try {
      check();
      const bytes = new Uint8Array(binding.totalBytes);
      const input = { delivery, artifactBytes: bytes };
      for (let offset = 0; offset < bytes.byteLength; offset += REMOTE_RESOURCE_CHUNK_BYTES) {
        const read = await ids("resource_chunk");
        check();
        const handle = await this.sendCommand("device.resource.read_chunk", {
          commandId: read.commandId, workspaceId, binding, offset,
        }, read.bounds);
        const { chunk } = await handle.completion;
        check();
        bytes.set(decodeRemoteResourceChunkV1(chunk, binding, offset), offset);
      }
      verifyRemoteResourceBytesV1(binding, bytes);
      check();
      if (reviewed.action === "activate") {
        abort = async () => channel.abortActivation?.(input);
        await channel.activate(input);
        check();
        const result = await channel.verify(input);
        if (!result.verified || result.runtimeId !== reviewed.binding.runtimeId || result.runtimeKind !== reviewed.binding.runtimeKind
          || result.resourceId !== reviewed.resourceId || result.revision !== reviewed.revision || result.artifactDigest !== reviewed.artifactDigest) {
          throw new Error("resource_readback_binding_mismatch");
        }
      } else {
        await channel.rollback(input);
      }
      check();
    } catch (error) {
      const cleanupErrors: unknown[] = [];
      if (abort) await attemptCleanup(abort, cleanupErrors);
      if (live()) await attemptCleanup(async () => { await report(false); }, cleanupErrors);
      if (cleanupErrors.length) throw new AggregateError([error, ...cleanupErrors], "resource_cleanup_failed", { cause: error });
      throw error;
    }

    // A positive receipt may already be committed when its acknowledgement is lost. Never replay or negate it.
    const ack = await report(true);
    const state = reviewed.action === "activate" ? "active" : "rolled_back";
    if (!current()) throw new Error("resource_route_changed");
    if (ack.operationId !== binding.operationId || ack.deliveryId !== reviewed.deliveryId || ack.state !== state) {
      throw new Error("resource_completion_mismatch");
    }
    return { deliveryId: ack.deliveryId, operationId: ack.operationId, state: ack.state };
  }

  async receiveArtifact(input: RemoteArtifactSelectionV1, receiver: RemoteArtifactReceiverFactoryV1, cancellation?: AbortSignal) {
    const reviewed = validateRemoteArtifactSelectionV1(input);
    const selection = { ...reviewed, task: { ...reviewed.task,
      ...(reviewed.task.projectAction && { projectAction: { ...reviewed.task.projectAction } }) }, artifact: { ...reviewed.artifact } };
    const workspace = selection.task.workspaceBindingId;
    const sessionId = this.requireSessionId();
    const signal = cancellation ? AbortSignal.any([this.connectionLifetime.signal, cancellation]) : this.connectionLifetime.signal;
    const current = () => !signal.aborted && this.supportsArtifactDelivery && this.state.workspaceBindingId === workspace
      && this.currentSessionId === sessionId;
    if (!current()) throw new Error("artifact_delivery_unavailable");
    const { completion } = await this.sendCommand("device.artifact.prepare", {
      commandId: await this.options.entropy.randomId("artifact_prepare"), workspaceId: this.requireWorkspaceId(), selection,
    }, { sessionId, timeoutMs: 15_000 });
    const { preparation } = await completion;
    remoteArtifactGrantV1(preparation, selection);
    if (!current() || Date.parse(preparation.offer.expiresAt) <= Date.parse(this.options.clock.now())) throw new Error("artifact_route_changed");
    const pair = await this.pairAuthority();
    const client = await this.connectOwnerReceiptControl({
      pinnedIdentity: preparation.server, ...preparation.mobile,
      createSocket: this.options.artifactControlSocket, now: () => this.options.clock.now(),
    });
    try {
      return await receivePairedArtifact({ preparation, selection, client, pair, signal, current, receiver,
        crypto: this.options.receiptCrypto, entropy: this.options.entropy, clock: this.options.clock });
    } catch (error) {
      // Closing the relay promptly invalidates the PC grant even when local target readback fails.
      await client.closeRelay(preparation.relay.relayId).catch(() => undefined);
      throw error;
    } finally {
      await client.close();
    }
  }

  get supportsOwnerReceiptDelivery(): boolean {
    return this.state.connection === "connected" && this.ownerReceiptNegotiated && this.state.policy?.capabilities.includes("device.read") === true;
  }

  async prepareOwnerReceiptDelivery(task: PcMobileTaskBindingV1): Promise<RemoteOwnerReceiptPreparationV1> {
    if (!this.supportsOwnerReceiptDelivery || !isPcMobileTaskBindingV1(task)) throw new Error("owner_receipt_unavailable");
    const sessionId = this.requireSessionId();
    const workspaceBindingId = this.state.workspaceBindingId ?? this.state.policy?.workspaceBindingId;
    if (!workspaceBindingId) throw new Error("owner_receipt_workspace_unavailable");
    if (task.workspaceBindingId !== undefined && task.workspaceBindingId !== workspaceBindingId) throw new Error("owner_receipt_binding_changed");
    const selection = { ...task, workspaceBindingId, ...(task.projectAction && { projectAction: { ...task.projectAction } }) };
    const { completion } = await this.sendCommand("device.owner_receipt.prepare", {
      commandId: await this.options.entropy.randomId("receipt_prepare"), workspaceId: this.requireWorkspaceId(), task: selection,
    }, { sessionId, timeoutMs: 15_000 });
    const { preparation } = await completion;
    if (sessionId !== this.requireSessionId()) throw new Error("remote_session_changed");
    if (!matchesOwnerReceiptSelectionV1(preparation.collaboration.task, selection)) throw new Error("owner_receipt_binding_changed");
    if (preparation.status === "ready" && Date.parse(preparation.relay.expiresAt) <= Date.parse(this.options.clock.now())) {
      throw new Error("owner_receipt_route_expired");
    }
    return preparation;
  }

  get supportsMobileDeviceEvents(): boolean {
    return this.state.connection === "connected" && this.mobileDeviceEventsNegotiated
      && this.state.policy?.capabilities.includes("device.events.append") === true;
  }

  get mobileDeviceEventSessionId(): string | undefined {
    return this.supportsMobileDeviceEvents ? this.currentSessionId : undefined;
  }

  async appendMobileDeviceEvent(event: RemoteMobileDeviceEventV1, signal?: AbortSignal): Promise<"appended" | "duplicate"> {
    if (signal?.aborted) throw new Error("mobile_device_events_aborted");
    const sessionId = this.mobileDeviceEventSessionId;
    if (!sessionId) throw new Error("mobile_device_events_unavailable");
    const workspaceId = this.requireWorkspaceId();
    const normalized = validateRemoteMobileDeviceEventV1(event);
    // Generate both IDs before the final permission check so sendCommand can send synchronously.
    const [commandId, messageId] = await Promise.all([
      this.options.entropy.randomId("device_event"), this.options.entropy.randomId("message"),
    ]);
    if (signal?.aborted) throw new Error("mobile_device_events_aborted");
    if (sessionId !== this.mobileDeviceEventSessionId || workspaceId !== this.requireWorkspaceId()) throw new Error("remote_session_changed");
    const { completion } = await this.sendCommand("device.events.append", {
      commandId, workspaceId, event: normalized,
    }, { sessionId, messageId, timeoutMs: 15_000 });
    // A frame already on the wire may still commit. Drop only the matching waiter.
    const cancel = () => {
      const pending = this.commands.get(commandId);
      if (pending?.messageId !== messageId) return;
      this.commands.delete(commandId);
      this.outboundByMessage.delete(messageId);
      pending.reject(new Error("mobile_device_events_aborted"));
    };
    signal?.addEventListener("abort", cancel);
    if (signal?.aborted) cancel();
    try {
      const result = await completion;
      if (signal?.aborted) throw new Error("mobile_device_events_aborted");
      if (sessionId !== this.mobileDeviceEventSessionId || JSON.stringify(result.event) !== JSON.stringify(normalized)) {
        throw new Error("mobile_device_event_binding_changed");
      }
      return result.status;
    } finally {
      signal?.removeEventListener("abort", cancel);
    }
  }

  get supportsDeviceRegisterReadReviews(): boolean {
    const capabilities = this.state.policy?.capabilities;
    return this.state.connection === "connected" && this.registerReadReviewNegotiated
      && capabilities?.includes("device.read") === true && capabilities.includes("device.approve");
  }

  get registerReadReviewSessionId(): string | undefined {
    return this.supportsDeviceRegisterReadReviews ? this.currentSessionId : undefined;
  }

  async listRegisterReadReviews(): Promise<readonly RemoteRegisterReadReviewV1[]> {
    if (!this.supportsDeviceRegisterReadReviews) throw new Error("device_review_unavailable");
    const sessionId = this.requireSessionId();
    const { completion } = await this.sendCommand("device.reads.review", {
      commandId: await this.options.entropy.randomId("read_review"), workspaceId: this.requireWorkspaceId(),
    }, { sessionId, timeoutMs: 15_000 });
    const { reads } = await completion;
    if (sessionId !== this.requireSessionId()) throw new Error("remote_session_changed");
    this.dispatch({ type: "register_read_history", reads, syncedAt: this.options.clock.now() });
    this.reviewedReads = new WeakMap(reads.map(row => [row, sessionId]));
    return reads;
  }

  async approveRegisterRead(row: RemoteRegisterReadReviewV1): Promise<void> {
    const sessionId = this.requireReviewSession(row);
    const now = Date.parse(this.options.clock.now());
    if (row.status !== "awaiting_approval" || !row.approval || Date.parse(row.expiresAt) <= now) throw new Error("device_approval_unavailable");
    this.reviewedReads.delete(row);
    const commandId = await this.options.entropy.randomId("approve_read");
    const { completion } = await this.sendCommand("device.task.approve", {
      commandId, workspaceId: this.requireWorkspaceId(), taskId: row.taskId, actionId: row.actionId, approvalId: commandId,
      ...row.approval, approvalExpiresAt: new Date(Math.min(now + 15_000, Date.parse(row.expiresAt))).toISOString(),
    }, { sessionId, timeoutMs: 15_000 });
    await completion;
  }

  async revokeRegisterRead(row: RemoteRegisterReadReviewV1): Promise<void> {
    const sessionId = this.requireReviewSession(row);
    if (!this.state.policy?.capabilities.includes("device.revoke")) throw new Error("device_revocation_unavailable");
    this.reviewedReads.delete(row);
    const { completion } = await this.sendCommand("device.task.revoke", {
      commandId: await this.options.entropy.randomId("revoke_read"), workspaceId: this.requireWorkspaceId(),
      taskId: row.taskId, actionId: row.actionId,
    }, { sessionId, timeoutMs: 15_000 });
    await completion;
  }

  private requireReviewSession(row: RemoteRegisterReadReviewV1): string {
    const sessionId = this.requireSessionId();
    if (!this.supportsDeviceRegisterReadReviews || this.reviewedReads.get(row) !== sessionId) throw new Error("device_review_unavailable");
    return sessionId;
  }

  get supportsConversationVisualizations(): boolean {
    return this.visualizationNegotiated && this.stateValue.connection === "connected";
  }

  async readConversationVisualization(conversationId: string, messageId: string, messageRevision: number,
    artifactId: string, signal?: AbortSignal): Promise<ConversationVisualization> {
    if (!this.supportsConversationVisualizations) throw new Error("remote_visualization_unavailable");
    const workspaceId = this.requireWorkspaceId();
    const generation = this.connectionGeneration;
    const sessionId = this.requireSessionId();
    const bindingId = this.stateValue.policy?.workspaceBindingId;
    const chunked = this.visualizationChunksNegotiated;
    const bounds = { sessionId, timeoutMs: 15_000 };
    const assertCurrentRead = (): void => {
      if (signal?.aborted) throw new Error("remote_visualization_cancelled");
      this.assertConnectionActive(generation);
      if (this.currentSessionId !== sessionId || !this.supportsConversationVisualizations
        || this.stateValue.policy?.workspaceBindingId !== bindingId) throw new Error("remote_visualization_unavailable");
    };
    const read = async (offset: number): Promise<RemoteVisualizationChunk> => {
      assertCurrentRead();
      const commandId = await this.options.entropy.randomId("visualization");
      assertCurrentRead();
      const command = { commandId, workspaceId, conversationId, messageId, messageRevision, artifactId };
      const result = chunked
        ? await (await this.sendCommand("conversation.visualization.read_chunk", { ...command, offset }, bounds)).completion
        : await (await this.sendCommand("conversation.visualization.read", command, bounds)).completion;
      assertCurrentRead();
      return result.kind === "conversation_visualization_chunk" ? result.document : { ...result.document, offset: 0 };
    };
    const first = await read(0);
    const { offset: _offset, htmlBase64Url: _data, ...document } = first;
    const bytes = new Uint8Array(document.sizeBytes);
    for (let offset = 0; offset < bytes.length; offset += REMOTE_VISUALIZATION_CHUNK_BYTES) {
      const chunk = offset === 0 ? first : await read(offset);
      const data = decodeBase64Url(chunk.htmlBase64Url);
      if (chunk.artifactId !== artifactId || chunk.offset !== offset
        || chunk.sizeBytes !== document.sizeBytes || chunk.sha256 !== document.sha256
        || data.length !== Math.min(REMOTE_VISUALIZATION_CHUNK_BYTES, bytes.length - offset)) {
        throw new Error("remote_visualization_integrity_mismatch");
      }
      bytes.set(data, offset);
    }
    const hash = Array.from(sha256(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
    if (document.sha256 !== hash) {
      throw new Error("remote_visualization_integrity_mismatch");
    }
    return { ...document, html: decodeUtf8Strict(bytes) };
  }

  async sendText(
    conversationId: string,
    body: string,
    retry?: Pick<RemotePendingSend, "commandId" | "issuedAt" | "retryUntil">,
  ): Promise<RemoteCommandHandle<RemoteCommandResultMapV1["conversation.send_text"]>> {
    const now = this.options.clock.now();
    const payload: RemoteSendTextCommandV1 = {
      commandId: retry?.commandId ?? await this.options.entropy.randomId("send"),
      workspaceId: this.requireWorkspaceId(),
      conversationId,
      body: body.trim(),
      issuedAt: retry?.issuedAt ?? now,
      retryUntil: retry?.retryUntil ?? new Date(Date.parse(now) + 24 * 60 * 60_000).toISOString(),
    };
    if (!payload.body) {
      throw new Error("remote_message_empty");
    }
    this.dispatch({
      type: "send_started",
      send: {
        commandId: payload.commandId,
        conversationId,
        body: payload.body,
        issuedAt: payload.issuedAt,
        retryUntil: payload.retryUntil,
        status: "sending",
      },
    });
    try {
      return await this.sendCommand("conversation.send_text", payload);
    } catch (error) {
      this.dispatch({
        type: "send_failed",
        commandId: payload.commandId,
        error: {
          code: "pc_unavailable",
          message: error instanceof Error ? error.message : String(error),
          retryable: true,
        },
      });
      throw error;
    }
  }

  async retrySend(commandId: string): Promise<RemoteCommandHandle<RemoteCommandResultMapV1["conversation.send_text"]>> {
    const pending = this.stateValue.pendingSends[commandId];
    if (!pending || pending.status !== "failed") {
      throw new Error("remote_retry_command_not_failed");
    }
    if (Date.parse(pending.retryUntil) < Date.parse(this.options.clock.now())) {
      throw new Error("remote_retry_window_expired");
    }
    return await this.sendText(pending.conversationId, pending.body, pending);
  }

  async markRead(conversationId: string, throughActivitySeq: number): Promise<RemoteCommandHandle<RemoteCommandResultMapV1["conversation.mark_read"]>> {
    const payload: RemoteMarkConversationReadCommandV1 = {
      commandId: await this.options.entropy.randomId("read"),
      workspaceId: this.requireWorkspaceId(),
      conversationId,
      throughActivitySeq,
    };
    return await this.sendCommand("conversation.mark_read", payload);
  }

  async updateProfile(input: Omit<RemoteProfileUpdateCommandV1, "commandId" | "workspaceId">): Promise<RemoteCommandHandle<RemoteCommandResultMapV1["profile.update"]>> {
    return await this.sendCommand("profile.update", {
      commandId: await this.options.entropy.randomId("profile"),
      workspaceId: this.requireWorkspaceId(),
      ...input,
    });
  }

  async requestFullResync(): Promise<void> {
    const handle = await this.sendCommand("snapshot.request", {
      commandId: await this.options.entropy.randomId("snapshot"),
      scope: { kind: "workspace", workspaceId: this.requireWorkspaceId() },
    });
    void handle.completion.catch(() => undefined);
    this.scheduleDeviceTaskResync();
  }

  async unpair(): Promise<void> {
    let remoteError: unknown;
    try {
      if (this.stateValue.connection === "connected") {
        const handle = await this.sendCommand("security.unpair", {
          commandId: await this.options.entropy.randomId("unpair"),
        });
        await handle.completion;
      }
    } catch (error) {
      remoteError = error;
    }
    try {
      await this.revokeLocal("revoked");
    } catch (cleanupError) {
      throw cleanupError;
    }
    if (remoteError) {
      throw remoteError;
    }
  }

  async revokeLocal(reason: "revoked" | "replaced" | "disabled" | "identity_reset" = "revoked"): Promise<void> {
    const activeBinding = this.binding;
    const transport = this.usingWebRtc ? "webrtc" : "wss";
    this.reportDiagnostic({
      phase: "revoked",
      status: "started",
      transport,
    });
    const revoked: RemoteBindingV1 = { ...activeBinding, status: "revoked" };
    this.binding = revoked;
    this.receiptLifetime.abort();
    this.invalidateConnection(4001, reason);
    const cleanupErrors: unknown[] = [];
    await attemptCleanup(() => this.runBindingMutation(() => this.options.bindingStore.write(revoked)), cleanupErrors);
    if (activeBinding.workspaceBindingId) {
      await attemptCleanup(() => this.options.cacheStore.remove(activeBinding.workspaceBindingId!), cleanupErrors);
    }
    await attemptCleanup(() => this.options.keys.delete(activeBinding.deviceKeyId), cleanupErrors);
    await attemptCleanup(() => this.runBindingMutation(() => this.options.bindingStore.remove()), cleanupErrors);
    this.dispatch({ type: "clear_workspace" });
    this.dispatch({ type: "connection", status: "revoked" });
    if (cleanupErrors.length > 0) {
      this.reportDiagnostic({
        phase: "revoked",
        status: "failed",
        transport,
        error: "remote_local_revoke_incomplete",
      });
      throw new Error("remote_local_revoke_incomplete");
    }
    this.reportDiagnostic({
      phase: "revoked",
      status: "succeeded",
      transport,
    });
  }

  private async openAuthenticatedSession(generation: number): Promise<void> {
    this.assertConnectionGeneration(generation);
    this.intentionalClose = false;
    this.dispatch({
      type: "connection",
      status: this.reconnectAttempts > 0 ? "reconnecting" : "connecting",
    });
    this.registerReadReviewNegotiated = false;
    this.ownerReceiptNegotiated = false;
    this.artifactNegotiated = false;
    this.resourceNegotiated = false;
    this.mobileDeviceEventsNegotiated = false;
    this.webRtcProfileNegotiated = false;
    this.visualizationNegotiated = false;
    this.visualizationChunksNegotiated = false;
    if ((this.options.pairedWebRtcRoute || this.options.pairedWebRtcRoutes || this.options.pairedWebRtcRouteCandidates)
      && await this.tryWebRtc(generation)) return;
    this.assertConnectionActive(generation);
    this.reportDiagnostic({ phase: "connecting", status: "started", transport: "wss" });
    const controller = new AbortController();
    this.authAbort = controller;
    const deadline = setTimeout(() => controller.abort(), 10_000);
    let authenticated: GatewayAuthentication;
    let socket: RemoteWebSocketLike;
    try {
      const cancelled = new Promise<never>((_, reject) => {
        controller.signal.addEventListener("abort", () => {
          reject(new Error(this.isConnectionActive(generation) ? "remote_auth_timeout" : "remote_connection_invalidated"));
        }, { once: true });
      });
      authenticated = await Promise.race([this.createAuthProof(generation, controller.signal), cancelled]);
      this.assertConnectionActive(generation);
      this.reportDiagnostic({ phase: "candidate", status: "succeeded", transport: "wss" });
      socket = this.options.webSocketFactory(remoteWebSocketUrl(this.binding.gatewayOrigin));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.reportDiagnostic({ phase: "unavailable", status: "failed", transport: "wss", error: message });
      if (this.isConnectionActive(generation)) {
        const transportRetry = error instanceof RemoteHttpTransportError && this.options.autoReconnect !== false;
        this.dispatch({ type: "connection", status: transportRetry ? "reconnecting" : "disconnected", error: message });
        if (transportRetry || message === "remote_auth_timeout"
          || (error instanceof TypeError && /^(network request failed|failed to fetch|fetch failed|load failed|network request timed out)$/iu.test(message))) {
          this.scheduleReconnect();
        }
      }
      throw error;
    } finally {
      clearTimeout(deadline);
      if (this.authAbort === controller) this.authAbort = undefined;
    }
    if (!this.isConnectionActive(generation)) {
      socket.close(1000, "stale_connection");
      throw new Error("remote_connection_invalidated");
    }
    await this.startGatewaySession(generation, socket, authenticated);
  }

  private async tryWebRtc(generation: number): Promise<boolean> {
    const { pairedWebRtcRoute, pairedWebRtcRoutes, pairedWebRtcRouteCandidates } = this.options;
    this.reportDiagnostic({ phase: "connecting", status: "started", transport: "webrtc" });
    const lifetime = this.connectionLifetime.signal;
    const unused = new Set<PairedWebRtcRouteV1>();
    let factories: readonly RemoteWebRtcRouteFactory[];
    try {
      if (pairedWebRtcRouteCandidates) {
        factories = await pairedWebRtcRouteCandidates(this, lifetime);
      } else {
        const routes = pairedWebRtcRoutes ? await pairedWebRtcRoutes() : [await pairedWebRtcRoute!()];
        for (const route of routes) if (route) unused.add(route);
        factories = [...unused].map(route => async () => route);
      }
    } catch (error) {
      this.reportDiagnostic({
        phase: "candidate",
        status: "failed",
        transport: "webrtc",
        error: error instanceof Error ? error.message : String(error),
      });
      this.assertConnectionActive(generation);
      return false;
    }
    try {
      for (const create of factories) {
        this.assertConnectionActive(generation);
        const candidate = await create(lifetime).catch(error => {
          this.reportDiagnostic({ phase: "candidate", status: "failed", transport: "webrtc", error: error instanceof Error ? error.message : String(error) });
          return undefined;
        });
        if (!candidate) continue;
        this.reportDiagnostic({ phase: "candidate", status: "started", transport: "webrtc", routeKind: candidate.lease.kind });
        unused.add(candidate);
        this.assertConnectionActive(generation);
        unused.delete(candidate);
        if (await this.probeWebRtc(generation, candidate, lifetime)) return true;
      }
      this.assertConnectionActive(generation);
      return false;
    } finally {
      await Promise.all([...unused].map(route => route.client.close()));
    }
  }

  private async probeWebRtc(generation: number, candidate: PairedWebRtcRouteV1, lifetime: AbortSignal): Promise<boolean> {
    const signal = candidate.signal === lifetime ? lifetime : AbortSignal.any([candidate.signal, lifetime]);
    const route = await this.connectPairedWebRtc({ ...candidate, signal }).catch(error => {
      this.reportDiagnostic({ phase: "handshake", status: "failed", transport: "webrtc", routeKind: candidate.lease.kind, error: error instanceof Error ? error.message : String(error) });
      return undefined;
    });
    if (!route) return false;
    let adopted = false;
    try {
      this.assertConnectionActive(generation);
      this.reportDiagnostic({ phase: "handshake", status: "started", transport: "webrtc", routeKind: candidate.lease.kind });
      const hello = JSON.stringify({
        type: "session.challenge", deviceId: this.binding.deviceId, features: this.requestedFeatures(), routeBinding: route.routeBinding,
      });
      const challenge = await exchangeWebRtcHandshake<unknown>(route, signal, hello, "challenge", data => JSON.parse(data));
      this.assertConnectionActive(generation);
      const authentication = await this.createAuthProof(generation, signal, { challenge, routeBinding: route.routeBinding });
      this.assertConnectionActive(generation);
      const { proof } = authentication;
      return await exchangeWebRtcHandshake(route, signal, JSON.stringify(proof), "ready", async data => {
        this.assertConnectionActive(generation);
        const ready = parseRemoteServerFrameV1(data);
        if (ready.type !== "session.ready" || ready.serverSeq !== 1 || ready.gatewayId !== this.binding.gatewayId
          || ready.sessionId !== proof.candidateSessionId || ready.payload.deviceId !== this.binding.deviceId) {
          throw new Error("remote_session_identity_mismatch");
        }
        if (signal.aborted || route.channel.readyState !== "open") return false;
        adopted = true;
        this.reportDiagnostic({ phase: "handshake", status: "succeeded", transport: "webrtc", routeKind: candidate.lease.kind });
        await this.startGatewaySession(generation, webRtcSessionSocket(route), authentication, ready);
        return true;
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.reportDiagnostic({ phase: "handshake", status: "failed", transport: "webrtc", routeKind: candidate.lease.kind, error: message });
      if (!adopted && error instanceof WebRtcTransportError) return false;
      if (!adopted && !this.socket && !this.upgrading && this.isConnectionActive(generation)) {
        this.dispatch({ type: "connection", status: "disconnected", error: message });
      }
      throw error;
    } finally {
      if (!adopted) route.close();
    }
  }

  private async startGatewaySession(
    generation: number, socket: RemoteWebSocketLike, authentication: GatewayAuthentication, firstFrame?: RemoteServerFrameV1,
  ): Promise<void> {
    this.assertConnectionActive(generation);
    const previous = this.socket;
    this.socket = socket;
    this.usingWebRtc = firstFrame !== undefined;
    this.currentSessionId = undefined;
    this.clientSeq = 0;
    this.streamSequences.clear();
    this.streamSnapshots.clear();
    if (previous) {
      clearTimeout(this.listTimer);
      previous.close(1000, "route_changed");
      // Keep durable command identities across a live route migration. The
      // owner can safely resend the same command id after the new session is
      // authenticated, and the Gateway returns the committed receipt instead
      // of applying a duplicate action.
      this.replayPendingCommandsOnNextSession = this.commands.size > 0;
    }
    const { proof, features } = authentication;
    this.setNegotiatedFeatures(features);
    const ready = new Promise<void>((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });
    const receive = (frame: RemoteServerFrameV1) => {
      if (frame.gatewayId !== this.binding.gatewayId) throw new Error("remote_gateway_pin_mismatch");
      if (frame.sessionId !== proof.candidateSessionId) throw new Error("remote_session_identity_mismatch");
      if (!this.currentSessionId) {
        if (frame.type !== "session.ready") throw new Error("remote_session_ready_required");
        if (frame.payload.deviceId !== this.binding.deviceId) throw new Error("remote_session_identity_mismatch");
        this.currentSessionId = frame.sessionId;
      }
      // A transport can deliver the final security frame and close in the same turn.
      // Invalidate authority synchronously, even if a previous cache write is pending.
      if (frame.type === "security.revoked") {
        void this.revokeLocal(frame.payload.reason).catch(error => this.failSession(error, generation, socket));
        return;
      }
      this.frameQueue = this.frameQueue
        .then(() => this.handleFrame(frame, generation, socket))
        .catch(error => this.failSession(error, generation, socket));
    };
    socket.addEventListener("message", event => {
      if (!this.isCurrentSocket(generation, socket)) return;
      try {
        if (typeof event.data !== "string") throw new Error("remote_binary_frame_not_supported");
        receive(parseRemoteServerFrameV1(event.data));
      } catch (error) {
        this.failSession(error, generation, socket);
      }
    });
    socket.addEventListener("error", () => this.failSession(new Error("remote_socket_error"), generation, socket));
    socket.addEventListener("close", event => this.handleClose(event.code, event.reason, generation, socket));
    const timeout = setTimeout(() => this.failSession(new Error("remote_session_ready_timeout"), generation, socket), 10_000);
    try {
      if (firstFrame !== undefined) {
        receive(firstFrame);
      } else {
        socket.addEventListener("open", () => {
          if (this.isCurrentSocket(generation, socket)) socket.send(JSON.stringify(proof));
        });
      }
      await ready;
      this.assertCurrentSocket(generation, socket);
    } finally {
      clearTimeout(timeout);
      if (this.connectionGeneration === generation) {
        this.readyResolve = undefined;
        this.readyReject = undefined;
      }
    }
  }

  private requestedFeatures() {
    return [
      ...(this.options.requestConversationVisualizations ? [REMOTE_VISUALIZATION_FEATURE, REMOTE_VISUALIZATION_CHUNKS_FEATURE] : []),
      ...(this.options.requestDeviceRegisterReadReviews ? [REMOTE_DEVICE_REGISTER_READ_REVIEW_FEATURE] : []),
      ...(this.options.requestOwnerReceiptDelivery ? [REMOTE_OWNER_RECEIPT_DELIVERY_FEATURE] : []),
      ...(this.options.requestArtifactDelivery ? [REMOTE_ARTIFACT_DELIVERY_FEATURE] : []),
      ...(this.options.requestResourceDelivery ? [REMOTE_RESOURCE_DELIVERY_FEATURE] : []),
      ...(this.options.requestMobileDeviceEvents ? [REMOTE_MOBILE_DEVICE_EVENTS_FEATURE] : []),
      ...(this.options.requestWebRtcProfile ? [REMOTE_WEBRTC_PROFILE_FEATURE] : []),
    ];
  }

  private async createAuthProof(generation: number, signal: AbortSignal, direct?: { challenge: unknown; routeBinding: string }): Promise<GatewayAuthentication> {
    const binding = this.binding;
    let body = direct?.challenge;
    if (!direct) {
      const features = this.requestedFeatures();
      const path = "/v1/auth/challenge" + (features.length ? "?" + features.map(feature => "feature=" + feature).join("&") : "");
      const response = await this.options.http.postJson<unknown>(binding.gatewayOrigin, path, { deviceId: binding.deviceId }, signal);
      body = response.body;
    }
    if (signal.aborted) throw new Error("remote_connection_invalidated");
    this.assertConnectionActive(generation);
    const challenge: RemoteAuthChallengeV1 = validateRemoteAuthChallengeV1(body, {
      nowMs: Date.parse(this.options.clock.now()),
    });
    if (
      challenge.routeBinding !== direct?.routeBinding
      || challenge.gatewayId !== binding.gatewayId
      || challenge.deviceEpoch !== binding.deviceEpoch
      || !challenge.supportedProtocolVersions.includes(REMOTE_PROTOCOL_VERSION)
    ) {
      throw new Error("remote_auth_challenge_identity_mismatch");
    }
    const { gatewaySignature: _gatewaySignature, ...unsignedChallenge } = challenge;
    const challengeValid = await this.options.keys.verify(
      binding.gatewayIdentityPublicKeyJwk,
      authChallengeSigningBytes(authChallengeSigningInput(binding.gatewayOrigin, unsignedChallenge)),
      challenge.gatewaySignature,
    );
    this.assertConnectionActive(generation);
    if (!challengeValid) {
      throw new Error("remote_auth_gateway_signature_invalid");
    }
    const transport = direct ? "webrtc" : "wss";
    this.reportDiagnostic({ phase: "resume", status: "started", transport });
    let resume: readonly RemoteResumeCursorV1[];
    try {
      resume = await this.readResumeCursors();
    } catch (error) {
      this.reportDiagnostic({
        phase: "resume",
        status: "failed",
        transport,
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
    this.reportDiagnostic({ phase: "resume", status: "succeeded", transport, resumeCursorCount: resume.length });
    this.assertConnectionActive(generation);
    const clientNonce = encodeBase64Url(await this.options.entropy.randomBytes(32));
    this.assertConnectionActive(generation);
    const unsignedProof: Omit<RemoteAuthProofV1, "signature"> = {
      version: REMOTE_PROTOCOL_VERSION,
      gatewayId: binding.gatewayId,
      challengeId: challenge.challengeId,
      candidateSessionId: challenge.candidateSessionId,
      deviceId: binding.deviceId,
      deviceEpoch: binding.deviceEpoch,
      clientNonce,
      protocolVersion: REMOTE_PROTOCOL_VERSION,
      resume,
    };
    const signingInput = await authProofSigningInput(
      binding.gatewayOrigin,
      unsignedChallenge,
      unsignedProof,
      sha256,
    );
    this.assertConnectionActive(generation);
    const signature = await this.options.keys.sign(binding.deviceKeyId, authProofSigningBytes(signingInput));
    this.assertConnectionActive(generation);
    return { proof: { ...unsignedProof, signature }, features: challenge.negotiatedFeatures ?? [] };
  }

  private setNegotiatedFeatures(features: readonly string[]): void {
    this.webRtcProfileNegotiated = this.options.requestWebRtcProfile === true
      && features.includes(REMOTE_WEBRTC_PROFILE_FEATURE);
    this.artifactNegotiated = this.options.requestArtifactDelivery === true && features.includes(REMOTE_ARTIFACT_DELIVERY_FEATURE);
    this.resourceNegotiated = this.options.requestResourceDelivery === true && features.includes(REMOTE_RESOURCE_DELIVERY_FEATURE);
    this.ownerReceiptNegotiated = this.options.requestOwnerReceiptDelivery === true
      && features.includes(REMOTE_OWNER_RECEIPT_DELIVERY_FEATURE);
    this.mobileDeviceEventsNegotiated = this.options.requestMobileDeviceEvents === true
      && features.includes(REMOTE_MOBILE_DEVICE_EVENTS_FEATURE);
    this.registerReadReviewNegotiated = this.options.requestDeviceRegisterReadReviews === true
      && features.includes(REMOTE_DEVICE_REGISTER_READ_REVIEW_FEATURE);
    this.visualizationNegotiated = this.options.requestConversationVisualizations === true
      && features.includes(REMOTE_VISUALIZATION_FEATURE);
    this.visualizationChunksNegotiated = this.visualizationNegotiated
      && features.includes(REMOTE_VISUALIZATION_CHUNKS_FEATURE);
  }

  private async handleFrame(frame: RemoteServerFrameV1, generation: number, socket: RemoteWebSocketLike): Promise<void> {
    this.assertCurrentSocket(generation, socket);
    const previousSeq = this.streamSequences.get(frame.streamId) ?? 0;
    if (frame.serverSeq <= previousSeq) {
      await this.sendAck(frame.streamId, previousSeq);
      this.assertCurrentSocket(generation, socket);
      return;
    }
    if (frame.serverSeq !== previousSeq + 1) {
      this.streamSequences.set(frame.streamId, frame.serverSeq);
      await this.requestFullResync();
      this.assertCurrentSocket(generation, socket);
      return;
    }
    this.streamSequences.set(frame.streamId, frame.serverSeq);
    const chunkRead = (frame.type === "command.accepted" || frame.type === "command.completed" || frame.type === "command.failed")
      && (frame.payload.commandType === "conversation.visualization.read_chunk" || frame.payload.commandType === "device.resource.read_chunk");
    if (chunkRead && frame.type === "command.accepted") {
      // The terminal chunk event acknowledges both frames cumulatively.
      return;
    }
    await this.applyFrame(frame, generation, socket);
    this.assertCurrentSocket(generation, socket);
    await this.sendAck(frame.streamId, frame.serverSeq);
    this.assertCurrentSocket(generation, socket);
    if (chunkRead) return;
    await this.persistCache();
    this.assertCurrentSocket(generation, socket);
  }

  private async applyFrame(frame: RemoteServerFrameV1, generation: number, socket: RemoteWebSocketLike): Promise<void> {
    switch (frame.type) {
      case "session.ready": {
        if (frame.sessionId === "" || frame.payload.deviceId !== this.binding.deviceId) {
          throw new Error("remote_session_identity_mismatch");
        }
        await this.activateWorkspaceBinding(frame.payload.policy.workspaceBindingId, generation, socket);
        this.reportDiagnostic({
          phase: "selected",
          status: "succeeded",
          transport: this.usingWebRtc ? "webrtc" : "wss",
        });
        this.reviewedReads = new WeakMap();
        this.dispatch({ type: "session_ready", policy: frame.payload.policy, registerReviews: this.registerReadReviewNegotiated });
        if (this.replayPendingCommandsOnNextSession) {
          this.replayPendingCommandsOnNextSession = false;
          await this.replayPendingCommands();
        }
        this.readyResolve?.();
        this.listTimer = setTimeout(() => this.failSession(new Error("remote_list_timeout"), generation, socket), 10_000);
        const handle = await this.sendCommand("stream.subscribe", {
          commandId: await this.options.entropy.randomId("subscribe"),
          scope: { kind: "workspace", workspaceId: frame.payload.policy.workspaceId },
        });
        void handle.completion.catch((error) => this.failSession(error, generation, socket));
        this.scheduleDeviceTaskResync();
        return;
      }
      case "workspace.summary":
        this.dispatch({ type: "workspace", workspace: frame.payload });
        return;
      case "conversation.list_snapshot":
        clearTimeout(this.listTimer);
        this.reconnectAttempts = 0;
        this.dispatch({ type: "conversation_list", snapshot: frame.payload });
        return;
      case "conversation.snapshot": {
        this.streamSnapshots.set(frame.streamId, frame.payload.snapshotId);
        const outbound = frame.requestId ? this.outboundByMessage.get(frame.requestId) : undefined;
        const appendOlder = outbound?.type === "conversation.open"
          && Boolean((outbound.payload as RemoteConversationOpenCommandV1).olderPageCursor);
        this.dispatch({ type: "conversation_snapshot", snapshot: frame.payload, appendOlder });
        if (frame.requestId) {
          this.outboundByMessage.delete(frame.requestId);
        }
        return;
      }
      case "conversation.delta":
        this.dispatch({ type: "conversation_delta", delta: frame.payload });
        return;
      case "device.task_snapshot": {
        const read = frame.requestId && this.taskReads.get(frame.requestId);
        if (!read) return;
        if (read.taskId !== frame.payload.taskId) {
          read.reject(new Error("device_task_binding_changed"));
          return;
        }
        read.resolve(frame.payload);
        return;
      }
      case "profile.snapshot":
        this.dispatch({ type: "profile", profile: frame.payload });
        return;
      case "command.accepted":
        if (frame.payload.commandType === "conversation.send_text") {
          this.dispatch({ type: "send_accepted", commandId: frame.payload.commandId });
        }
        return;
      case "command.completed":
        this.completeCommand(frame.payload.commandId, frame.payload.result, frame.payload.commandType, frame.requestId);
        if (frame.payload.commandType === "conversation.send_text") {
          this.dispatch({
            type: "send_completed",
            commandId: frame.payload.commandId,
            messageId: frame.payload.result.messageId,
          });
        }
        return;
      case "command.failed":
        this.failCommand(frame.payload, frame.requestId);
        return;
      case "stream.resync_required":
        await this.requestFullResync();
        return;
      case "workspace.binding_changed": {
        const previous = this.binding.workspaceBindingId;
        if (previous !== frame.payload.previousWorkspaceBindingId) return;
        this.dispatch({ type: "clear_workspace" });
        this.handleClose(4000, "workspace_binding_changed", generation, socket);
        socket.close(4000, "workspace_binding_changed");
        await this.runBindingMutation(() => this.options.cacheStore.remove(previous));
        return;
      }
    }
  }

  private async sendCommand<T extends CommandType>(
    type: T,
    payload: RemoteClientCommandPayloadMapV1[T],
    bounds?: { readonly sessionId: string; readonly timeoutMs: number; readonly messageId?: string },
  ): Promise<RemoteCommandHandle<RemoteCommandResultMapV1[T]>> {
    this.requireConnectedSocket();
    const messageId = bounds?.messageId ?? await this.options.entropy.randomId("message");
    this.requireConnectedSocket();
    if (bounds && bounds.sessionId !== this.requireSessionId()) throw new Error("remote_session_changed");
    const completion = new Promise<RemoteCommandResultMapV1[T]>((resolve, reject) => {
      const timer = bounds ? setTimeout(() => {
        this.commands.delete(payload.commandId);
        this.outboundByMessage.delete(messageId);
        reject(new Error(isVisualizationCommand(type) ? "remote_visualization_timeout" : "remote_command_timeout"));
      }, bounds.timeoutMs) : undefined;
      function settle(): void {
        if (timer !== undefined) clearTimeout(timer);
      }
      const pending: PendingCommand<RemoteCommandResultMapV1[T]> = {
        commandId: payload.commandId,
        messageId,
        type,
        payload: payload as RemoteClientCommandPayloadMapV1[CommandType],
        resolve: result => { settle(); resolve(result); },
        reject: error => { settle(); reject(error); },
      };
      this.commands.set(payload.commandId, pending as PendingCommand);
      this.outboundByMessage.set(messageId, pending as PendingCommand);
    });
    this.sendFrame(type, payload, messageId);
    return { commandId: payload.commandId, completion };
  }

  private async sendAck(streamId: string, ackServerSeq: number): Promise<void> {
    this.sendFrame("stream.ack", { streamId, ackServerSeq }, await this.options.entropy.randomId("ack"));
  }

  private sendFrame<T extends RemoteClientCommandTypeV1>(
    type: T,
    payload: RemoteClientCommandPayloadMapV1[T],
    messageId: string,
  ): void {
    const socket = this.requireConnectedSocket();
    const sentAt = this.options.clock.now();
    this.clientSeq += 1;
    const frame: RemoteClientFrameV1 = {
      version: REMOTE_PROTOCOL_VERSION,
      type,
      messageId,
      gatewayId: this.binding.gatewayId,
      sessionId: this.requireSessionId(),
      sentAt,
      payload,
      clientSeq: this.clientSeq,
      expiresAt: new Date(Date.parse(sentAt) + 30_000).toISOString(),
    } as RemoteClientFrameV1;
    socket.send(JSON.stringify(frame));
  }

  private completeCommand(commandId: string, result: unknown, type: CommandType, requestId?: string): void {
    const pending = this.commands.get(commandId);
    if (!pending) {
      return;
    }
    const correlated = requiresRequestId(pending.type);
    if (correlated && (pending.type !== type || pending.messageId !== requestId)) return;
    this.commands.delete(commandId);
    if (correlated) this.outboundByMessage.delete(pending.messageId);
    pending.resolve(result);
  }

  private failCommand(failed: RemoteCommandFailedV1, requestId?: string): void {
    const pending = this.commands.get(failed.commandId);
    if (pending) {
      const correlated = requiresRequestId(pending.type);
      if (correlated && (pending.type !== failed.commandType || pending.messageId !== requestId)) return;
      this.commands.delete(failed.commandId);
      if (correlated) this.outboundByMessage.delete(pending.messageId);
      pending.reject(new Error(`${failed.error.code}: ${failed.error.message}`));
    }
    if (failed.commandType === "conversation.send_text") {
      this.dispatch({ type: "send_failed", commandId: failed.commandId, error: failed.error });
    }
  }

  private async activateWorkspaceBinding(
    workspaceBindingId: string,
    generation: number,
    socket: RemoteWebSocketLike,
  ): Promise<void> {
    const previous = this.binding.workspaceBindingId;
    if (previous && previous !== workspaceBindingId) {
      await this.runBindingMutation(() => this.options.cacheStore.remove(previous));
      this.assertCurrentSocket(generation, socket);
      this.dispatch({ type: "clear_workspace", workspaceBindingId });
    }
    const nextBinding = { ...this.binding, workspaceBindingId };
    this.assertCurrentSocket(generation, socket);
    await this.runBindingMutation(() => this.options.bindingStore.write(nextBinding));
    if (!this.isCurrentSocket(generation, socket)) {
      throw new Error("remote_connection_invalidated");
    }
    this.binding = nextBinding;
    const cache = await this.readBoundCache();
    this.assertCurrentSocket(generation, socket);
    if (cache) {
      this.stateValue = { ...cache.state, connection: "connecting", conversationListCurrent: false, lastError: undefined };
    }
  }

  private scheduleDeviceTaskResync(): void {
    if (!this.stateValue.policy?.capabilities.includes("device.read")) {
      this.clearDeviceTaskResync();
      return;
    }
    if (this.deviceTaskResyncTimer || this.deviceTaskResyncIds.length > 0) return;
    const pending = new Set([...this.taskReads.values()].map(read => read.taskId));
    this.deviceTaskResyncIds = this.stateValue.deviceTaskIds.filter(id => {
      const snapshot = this.stateValue.deviceTasks[id];
      return !pending.has(id) && (!snapshot || !isTerminalDeviceTaskStatus(snapshot.status));
    });
    this.runNextDeviceTaskResyncBatch();
  }

  private runNextDeviceTaskResyncBatch(): void {
    if (this.stateValue.connection !== "connected" || !this.stateValue.policy?.capabilities.includes("device.read")) {
      this.clearDeviceTaskResync();
      return;
    }
    const batch = this.deviceTaskResyncIds.splice(0, MAX_DEVICE_TASK_RESYNC_BATCH);
    if (batch.length === 0) return;
    const pending = new Set([...this.taskReads.values()].map(read => read.taskId));
    const refresh = batch.filter(taskId => !pending.has(taskId)).map(taskId => this.readDeviceTask(taskId));
    void Promise.allSettled(refresh).then(() => {
      if (this.stateValue.connection !== "connected" || !this.stateValue.policy?.capabilities.includes("device.read")) {
        this.clearDeviceTaskResync();
        return;
      }
      if (this.deviceTaskResyncIds.length === 0) return;
      this.deviceTaskResyncTimer = setTimeout(() => {
        this.deviceTaskResyncTimer = undefined;
        this.runNextDeviceTaskResyncBatch();
      }, DEVICE_TASK_RESYNC_INTERVAL_MS);
    });
  }

  private clearDeviceTaskResync(): void {
    this.deviceTaskResyncIds = [];
    if (this.deviceTaskResyncTimer) {
      clearTimeout(this.deviceTaskResyncTimer);
      this.deviceTaskResyncTimer = undefined;
    }
  }

  private async persistCache(): Promise<void> {
    const workspaceBindingId = this.binding.workspaceBindingId;
    if (!workspaceBindingId || this.binding.status !== "active") {
      return;
    }
    const { gatewayId, gatewayIdentityFingerprint, deviceId, deviceEpoch, routingRevision } = this.binding;
    const cache = {
      version: 1 as const,
      workspaceBindingId,
      pairing: { gatewayId, gatewayIdentityFingerprint, deviceId, deviceEpoch, routingRevision: routingRevision ?? 0 },
      state: this.stateValue,
      resume: this.resumeCursors(),
      updatedAt: this.options.clock.now(),
    };
    await this.runBindingMutation(() => this.options.cacheStore.write(workspaceBindingId, cache));
  }

  private async readResumeCursors(): Promise<readonly RemoteResumeCursorV1[]> {
    if (!this.binding.workspaceBindingId) {
      return [];
    }
    return (await this.readBoundCache())?.resume ?? [];
  }

  private resumeCursors(): readonly RemoteResumeCursorV1[] {
    return [...this.streamSnapshots.entries()].flatMap(([streamId, snapshotId]) => {
      const lastAckServerSeq = this.streamSequences.get(streamId);
      return lastAckServerSeq === undefined ? [] : [{ streamId, snapshotId, lastAckServerSeq, hasMaterializedSnapshot: true as const }];
    });
  }

  private dispatch(action: RemoteStateAction): void {
    this.stateValue = reduceRemoteClientState(this.stateValue, action);
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.stateValue);
    }
  }

  private requireWorkspaceId(): string {
    const workspaceId = this.stateValue.policy?.workspaceId;
    if (!workspaceId) {
      throw new Error("remote_session_not_ready");
    }
    return workspaceId;
  }

  private requireSessionId(): string {
    const socketSession = this.stateValue.connection === "connected" ? this.currentSessionId : undefined;
    if (!socketSession) {
      throw new Error("remote_session_not_ready");
    }
    return socketSession;
  }

  private currentSessionId?: string;

  private requireConnectedSocket(): RemoteWebSocketLike {
    if (!this.socket || this.socket.readyState !== 1) {
      throw new Error("remote_socket_not_connected");
    }
    return this.socket;
  }

  private requireContextHandoffSession(): string {
    if (this.binding.status !== "active" || this.stateValue.connection !== "connected"
      || !this.stateValue.policy?.capabilities.includes("device.read")
      || this.stateValue.policy.workspaceBindingId !== this.binding.workspaceBindingId
      || this.stateValue.workspaceBindingId !== this.binding.workspaceBindingId) {
      throw new Error("context_handoff_unavailable");
    }
    return this.requireSessionId();
  }

  private contextHandoffHeaders(sessionId: string): Readonly<Record<string, string>> {
    const workspaceBindingId = this.stateValue.workspaceBindingId ?? this.binding.workspaceBindingId;
    if (!workspaceBindingId) throw new Error("context_handoff_unavailable");
    return {
      "X-Ling-Remote-Session": sessionId,
      "X-Ling-Remote-Device": this.binding.deviceId,
      "X-Ling-Remote-Workspace": workspaceBindingId,
    };
  }

  private failSession(error: unknown, generation: number, socket: RemoteWebSocketLike): void {
    if (!this.isCurrentSocket(generation, socket)) {
      return;
    }
    const normalized = error instanceof Error ? error : new Error(String(error));
    const retryable = !isRemoteProtocolError(error)
      && !/^remote_(gateway_pin_mismatch|session_identity_mismatch|session_ready_required|binary_frame_not_supported)$/u.test(normalized.message);
    this.handleClose(4000, normalized.message, generation, socket, retryable);
    socket.close(4000, "session_failed");
  }

  private handleClose(code: number | undefined, reason: string | undefined, generation: number, socket: RemoteWebSocketLike, retryable = true): void {
    if (!this.isCurrentSocket(generation, socket)) {
      return;
    }
    const closeMessage = reason || `remote_socket_closed_${code ?? 0}`;
    clearTimeout(this.listTimer);
    this.readyReject?.(new Error(closeMessage));
    this.socket = undefined;
    this.currentSessionId = undefined;
    this.clearDeviceTaskResync();
    this.rejectPendingCommands(closeMessage);
    this.reportDiagnostic({
      phase: "closed",
      status: "succeeded",
      transport: this.usingWebRtc ? "webrtc" : "wss",
      error: closeMessage,
    });
    this.usingWebRtc = false;
    if (this.intentionalClose || this.binding.status !== "active") {
      return;
    }
    this.dispatch({ type: "connection", status: retryable ? "reconnecting" : "disconnected", error: closeMessage });
    if (retryable && !this.upgrading) this.scheduleReconnect();
  }

  private rejectPendingCommands(message: string): void {
    this.replayPendingCommandsOnNextSession = false;
    for (const pending of this.commands.values()) {
      pending.reject(new Error(message));
      if (pending.type === "conversation.send_text") {
        this.dispatch({
          type: "send_failed",
          commandId: pending.commandId,
          error: { code: "pc_unavailable", message, retryable: true },
        });
      }
    }
    for (const read of this.taskReads.values()) read.reject(new Error(message));
    this.taskReads.clear();
    this.commands.clear();
    this.outboundByMessage.clear();
  }

  private async replayPendingCommands(): Promise<void> {
    const pendingCommands = [...this.commands.values()];
    for (const pending of pendingCommands) {
      if (this.commands.get(pending.commandId) !== pending) continue;
      // A new session always creates its own subscription. Replaying the old
      // internal subscription would create a second live stream and leave its
      // old promise without a useful owner.
      if (pending.type === "stream.subscribe") {
        this.commands.delete(pending.commandId);
        this.outboundByMessage.delete(pending.messageId);
        pending.reject(new Error("remote_session_changed"));
        continue;
      }
      if (!isSafeToReplayAcrossRoute(pending.type)) {
        this.commands.delete(pending.commandId);
        this.outboundByMessage.delete(pending.messageId);
        pending.reject(new Error("remote_command_reconciliation_required"));
        continue;
      }
      const previousMessageId = pending.messageId;
      const messageId = await this.options.entropy.randomId("route_replay");
      this.outboundByMessage.delete(previousMessageId);
      pending.messageId = messageId;
      this.outboundByMessage.set(messageId, pending);
      this.sendFrame(pending.type, pending.payload, messageId);
    }
  }

  private scheduleReconnect(): void {
    if (this.options.autoReconnect === false || this.reconnectTimer || this.intentionalClose || this.binding.status !== "active") {
      return;
    }
    const delay = Math.min(1_000 * 2 ** this.reconnectAttempts, 15_000);
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      // Transport failures schedule their own retry. An invalid identity must stop here.
      void this.connect().catch(() => undefined);
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
  }

  private async runBindingMutation<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.bindingMutation.then(operation, operation);
    this.bindingMutation = result.then(() => undefined, () => undefined);
    return await result;
  }

  private invalidateConnection(code: number, reason: string): void {
    this.connectionGeneration += 1;
    this.upgrading = undefined;
    const transport = this.usingWebRtc ? "webrtc" : "wss";
    this.connectionLifetime.abort();
    this.connectionLifetime = new AbortController();
    this.intentionalClose = true;
    this.authAbort?.abort();
    clearTimeout(this.listTimer);
    this.clearReconnectTimer();
    this.readyReject?.(new Error("remote_connection_invalidated"));
    this.readyResolve = undefined;
    this.readyReject = undefined;
    const socket = this.socket;
    this.socket = undefined;
    this.currentSessionId = undefined;
    this.clearDeviceTaskResync();
    this.connectPromise = undefined;
    this.rejectPendingCommands(reason);
    if (socket) {
      this.reportDiagnostic({ phase: "closed", status: "succeeded", transport, error: reason });
    }
    this.usingWebRtc = false;
    socket?.close(code, reason);
  }

  private isConnectionActive(generation: number): boolean {
    return this.connectionGeneration === generation
      && this.binding.status === "active"
      && !this.intentionalClose;
  }

  private isCurrentSocket(generation: number, socket: RemoteWebSocketLike): boolean {
    return this.isConnectionActive(generation) && this.socket === socket;
  }

  private assertCurrentSocket(generation: number, socket: RemoteWebSocketLike): void {
    if (!this.isCurrentSocket(generation, socket)) {
      throw new Error("remote_connection_invalidated");
    }
  }

  private assertConnectionGeneration(generation: number): void {
    if (this.connectionGeneration !== generation || this.binding.status !== "active") {
      throw new Error("remote_connection_invalidated");
    }
  }

  private assertConnectionActive(generation: number): void {
    if (!this.isConnectionActive(generation)) {
      throw new Error("remote_connection_invalidated");
    }
  }
}

/**
 * Reads and commands with durable idempotency may be retried after a live route
 * switch. A mutation without a persisted command receipt must be reconciled by
 * its owner instead of being sent twice on an uncertain transport.
 */
function contextHandoffLive(input: RemoteContextHandoffExportInput, now: string): boolean {
  const time = Date.parse(now);
  return Date.parse(input.createdAt) <= time && time < Date.parse(input.expiresAt);
}

function matchesContextPayload(handoff: DeviceContextRuntimeHandoffV1, deviceId: string): boolean {
  const { payloadDigest, ...unsigned } = handoff;
  const { contextPack, proposal } = handoff;
  const targets = new Set(contextPack.targetDeviceIds);
  return !contextPack.ownerBindings?.some(owner => owner.ownerKind === "mobile" && owner.ownerId !== deviceId)
    && !contextPack.relationships.some(link => !targets.has(link.sourceDeviceId) || !targets.has(link.targetDeviceId))
    && !proposal?.nodes.some(node => (node.targetDeviceId && !targets.has(node.targetDeviceId))
      || (node.ownerKind === "mobile" && node.ownerId !== deviceId))
    && payloadDigest === runtimeHandoffPayloadDigest(unsigned);
}

function isSafeToReplayAcrossRoute(type: CommandType): boolean {
  switch (type) {
    case "snapshot.request":
    case "conversation.open":
    case "conversation.list":
    case "conversation.visualization.read":
    case "conversation.visualization.read_chunk":
    case "conversation.send_text":
    case "conversation.mark_read":
    case "profile.read":
    case "device.owner_receipt.prepare":
    case "device.events.append":
    case "device.reads.review":
    case "device.list":
    case "device.capabilities":
    case "device.task.status":
    case "connectivity.profile.read":
      return true;
    default:
      return false;
  }
}

function requiresRequestId(type: CommandType): boolean {
  return isVisualizationCommand(type) || type === "device.resource.prepare" || type === "device.resource.read_chunk"
    || type === "device.resource.complete" || type === "connectivity.profile.read" || type === "device.task.status" || type === "device.artifact.prepare" || type === "device.owner_receipt.prepare" || type === "device.events.append" || type === "device.reads.review" || type === "device.task.approve" || type === "device.task.revoke";
}

function isVisualizationCommand(type: CommandType): boolean {
  return type === "conversation.visualization.read" || type === "conversation.visualization.read_chunk";
}

function isTerminalDeviceTaskStatus(status: RemoteDeviceTaskSnapshotV1["status"]): boolean {
  return status === "succeeded" || status === "failed" || status === "cancelled";
}

async function attemptCleanup(operation: () => Promise<void>, errors: unknown[]): Promise<void> {
  try {
    await operation();
  } catch (error) {
    errors.push(error);
  }
}
