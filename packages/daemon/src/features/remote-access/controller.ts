import type { PairedWebRtcRouteV1, PcMobilePairedReceiptRelayOptionsV1 } from "@ling-stack/remote-protocol";
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { WebSocketServer } from "ws";
import {
  DEFAULT_WORKSPACE_ID,
  DeviceCredentialDeliveryError,
  type DeviceCredentialDeliveryBindingV1,
  type DeviceCredentialDeliveryManager,
  type RunStore,
  type DeviceContextRuntimeHandoffInputV1,
} from "@ling-stack/core";
import {
  REMOTE_PROTOCOL_LIMITS,
  REMOTE_DEVICE_REGISTER_READ_REVIEW_FEATURE,
  REMOTE_OWNER_RECEIPT_DELIVERY_FEATURE,
  REMOTE_ARTIFACT_DELIVERY_FEATURE,
  isDeviceContextRuntimeHandoffV1,
  type RemoteCapabilityV1,
  type RemoteRoutingProfileV1,
  type DeviceContextRuntimeHandoffV1,
  type DeviceContextPlanJournalV1,
} from "@ling-stack/contracts";
import type { ModbusRegisterReadTasks, RegisterReadPeer } from "../device-support/modbus-register-read-tasks.js";
import type { RemoteReplyDispatcher } from "./dispatch-worker.js";
import { RemoteDispatchWorker } from "./dispatch-worker.js";
import { RemoteConversationFacade } from "./conversation-facade.js";
import type { RemoteDeviceTaskFacade } from "./device-task-facade.js";
import type { PairedArtifactOffer } from "./artifact-delivery.js";
import type { RemoteResourceDeliveryCoordinator } from "./resource-delivery.js";
import { OwnerReceiptCoordinator } from "./owner-receipt-coordinator.js";
import { RemoteAccessError } from "./errors.js";
import {
  createRemoteGatewayIdentity,
  RemotePairingAuthService,
  type AuthenticatedRemoteSession,
} from "./pairing-auth-service.js";
import { RemoteProjectionOutboxWorker } from "./projection-outbox-worker.js";
import { RemoteGatewaySession, type RemoteGatewaySessionSocket } from "./session.js";
import { authenticateWebRtcGateway } from "./webrtc-session.js";
import { PairedWebRtcResponder } from "./webrtc-responder.js";
import { RemoteAccessStateStore } from "./state-store.js";
import {
  MobileDeviceEventInboxError,
  SqliteMobileDeviceEventInbox,
  type MobileDeviceEventPeer,
  type MobileDeviceEventScope,
} from "./mobile-device-event-inbox.js";

const LOOPBACK_HOST = "127.0.0.1";
const MANAGEMENT_PREFIX = "/v1/mobile-access";

/** Per-lease bearer lookup used by the Gateway's restricted credential route. */
export interface RemoteCredentialDeliveryRuntimeV1 {
  getAuthenticated(leaseId: string, credential: string): DeviceCredentialDeliveryBindingV1 | undefined;
}

export interface RemoteAccessControllerOptions {
  readonly store: RunStore;
  readonly stateDir: string;
  readonly listenerPort: number;
  readonly workspaceDisplayName: string;
  readonly managementCapability: string;
  readonly managementAllowedOrigins: readonly string[];
  readonly dispatcher?: RemoteReplyDispatcher;
  readonly deviceTasks?: RemoteDeviceTaskFacade;
  readonly registerReads?: ModbusRegisterReadTasks;
  readonly pairedWebRtcProfile?: unknown;
  readonly ownerReceiptSocket?: (url: string) => WebSocket;
  readonly mobileDeviceEvents?: SqliteMobileDeviceEventInbox;
  readonly deviceCredentialDelivery?: {
    readonly manager: DeviceCredentialDeliveryManager;
    readonly runtime: RemoteCredentialDeliveryRuntimeV1;
  };
  readonly resourceDelivery?: RemoteResourceDeliveryCoordinator;
  readonly contextHandoff?: {
    export(planId: string, input: DeviceContextRuntimeHandoffInputV1): DeviceContextRuntimeHandoffV1;
    import(handoff: DeviceContextRuntimeHandoffV1, runtimeId: string, now: string): DeviceContextPlanJournalV1;
  };
  readonly now?: () => string;
}

export interface RemoteAccessStatus {
  readonly enabled: boolean;
  readonly listener: { readonly host: "127.0.0.1"; readonly port: number; readonly listening: boolean };
  readonly gatewayOrigin?: string;
  readonly gatewayId: string;
  readonly gatewayIdentityFingerprint: string;
  readonly pairedDevice?: {
    readonly deviceId: string;
    readonly displayName: string;
    readonly platform: "ios" | "android";
    readonly pairedAt: string;
  };
  readonly pairing: ReturnType<RemotePairingAuthService["pairingStatus"]>;
  readonly policyVersion: number;
  readonly workspaceBindingId: string;
  readonly routingProfile?: RemoteRoutingProfileV1;
  readonly sendEnabled: boolean;
}

export class RemoteAccessController {
  readonly csrfToken: string;
  private readonly now: () => string;
  private readonly stateStore: RemoteAccessStateStore;
  private readonly auth: RemotePairingAuthService;
  private readonly webRtc?: PairedWebRtcResponder;
  private readonly receipts: OwnerReceiptCoordinator;
  private readonly mobileDeviceEvents: SqliteMobileDeviceEventInbox;
  private readonly ownsMobileDeviceEvents: boolean;
  private mobileDeviceEventsClosed = false;
  private remoteServer?: Server;
  private webSocketServer?: WebSocketServer;
  private activeSession?: RemoteGatewaySession;
  private directLifetime = new AbortController();
  private pollTimer?: NodeJS.Timeout;
  private drainPromise?: Promise<void>;

  constructor(private readonly options: RemoteAccessControllerOptions) {
    if (!options.managementCapability.trim()) {
      throw new Error("Remote Access management capability is required");
    }
    if (options.managementAllowedOrigins.length === 0) {
      throw new Error("Remote Access requires at least one management Origin");
    }
    this.now = options.now ?? (() => new Date().toISOString());
    this.ownsMobileDeviceEvents = options.mobileDeviceEvents === undefined;
    this.mobileDeviceEvents = options.mobileDeviceEvents
      ?? new SqliteMobileDeviceEventInbox(join(options.stateDir, "mobile-device-events.sqlite"));
    this.csrfToken = createHash("sha256").update(`ling-mobile-csrf-v1:${options.managementCapability}`).digest("base64url");
    this.stateStore = new RemoteAccessStateStore({
      stateDir: options.stateDir,
      listenerPort: options.listenerPort,
      createIdentity: createRemoteGatewayIdentity,
      now: this.now,
    });
    this.auth = new RemotePairingAuthService({
      stateStore: this.stateStore,
      now: this.now,
      onSecurityStateChanged: (reason) => {
        try {
          if (reason === "disabled" || reason === "revoked") {
            this.mobileDeviceEvents.clear();
            this.activeSession?.revoke(reason);
          } else if (reason === "migrated") {
            this.activeSession?.disconnect("Gateway route changed");
          }
        } finally {
          this.receipts.close();
          this.webRtc?.refresh();
        }
      },
    });
    if (options.pairedWebRtcProfile !== undefined) {
      this.webRtc = new PairedWebRtcResponder(options.pairedWebRtcProfile, this.auth, route => this.acceptPairedWebRtcSession(route));
    }
    this.receipts = new OwnerReceiptCoordinator(this.auth, options.stateDir, this.now, options.ownerReceiptSocket);
  }

  /** Only a local caller with the reviewed bytes and a target readback adapter can grant a transfer. */
  offerArtifact(input: PairedArtifactOffer) {
    if (!this.options.deviceTasks) throw new Error("Device support is unavailable");
    return this.receipts.offerArtifact(input);
  }

  connectOwnerReceiptRelay(options: PcMobilePairedReceiptRelayOptionsV1) {
    return this.auth.connectOwnerReceiptRelay(options);
  }

  async getPairedWebRtcProfile(deviceId: string, deviceEpoch: number) {
    return this.webRtc?.profile(deviceId, deviceEpoch);
  }

  async acceptPairedWebRtcSession(options: PairedWebRtcRouteV1): Promise<void> {
    const signal = AbortSignal.any([options.signal, this.directLifetime.signal]);
    const route = await this.auth.connectPairedWebRtc({ ...options, signal });
    await authenticateWebRtcGateway(route, this.auth, (socket, authenticated) => this.activateSession(socket, authenticated));
  }

  async startIfEnabled(): Promise<void> {
    if (this.stateStore.hasState() && this.auth.state().enabled) {
      await this.startListener();
    }
  }

  async stop(): Promise<void> {
    this.webRtc?.stop();
    this.directLifetime.abort();
    this.directLifetime = new AbortController();
    this.receipts.close();
    this.mobileDeviceEvents.clear();
    this.stopPolling();
    this.activeSession?.disconnect("Gateway listener stopped");
    this.activeSession = undefined;
    const server = this.remoteServer;
    const webSocketServer = this.webSocketServer;
    this.remoteServer = undefined;
    this.webSocketServer = undefined;
    webSocketServer?.close();
    if (!server) {
      return;
    }
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }

  /** Release controller-owned durable resources after the daemon will not restart this controller. */
  close(): void {
    if (this.mobileDeviceEventsClosed) return;
    this.mobileDeviceEventsClosed = true;
    if (this.ownsMobileDeviceEvents) this.mobileDeviceEvents.close();
  }

  registerReadPeer(): RegisterReadPeer | undefined {
    if (!this.stateStore.hasState()) return;
    const state = this.auth.state();
    const device = state.pairedDevice;
    if (state.enabled && device) return { workspaceId: DEFAULT_WORKSPACE_ID, workspaceBindingId: state.workspaceBindingId,
      deviceId: device.deviceId, deviceEpoch: device.deviceEpoch };
  }

  status(): RemoteAccessStatus {
    const state = this.auth.state();
    const address = this.remoteServer?.address() as AddressInfo | null | undefined;
    return {
      enabled: state.enabled,
      listener: {
        host: LOOPBACK_HOST,
        port: address?.port ?? state.listenerPort,
        listening: Boolean(address),
      },
      ...(state.gatewayOrigin ? { gatewayOrigin: state.gatewayOrigin } : {}),
      gatewayId: this.auth.identity.gatewayId,
      gatewayIdentityFingerprint: this.auth.identity.publicKeyFingerprint,
      ...(state.pairedDevice ? {
        pairedDevice: {
          deviceId: state.pairedDevice.deviceId,
          displayName: state.pairedDevice.displayName,
          platform: state.pairedDevice.platform,
          pairedAt: state.pairedDevice.pairedAt,
        },
      } : {}),
      pairing: this.auth.pairingStatus(),
      policyVersion: state.policyVersion,
      workspaceBindingId: state.workspaceBindingId,
      ...(state.routingProfile ? { routingProfile: state.routingProfile } : {}),
      sendEnabled: Boolean(this.options.dispatcher),
    };
  }

  async handleManagementRequest(request: IncomingMessage, response: ServerResponse): Promise<boolean> {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "127.0.0.1"}`);
    if (!url.pathname.startsWith(MANAGEMENT_PREFIX)) {
      return false;
    }
    const origin = request.headers.origin;
    if (!origin || !this.options.managementAllowedOrigins.includes(origin)) {
      writeManagementJson(response, 403, { error: "origin_not_allowed", message: "A trusted management Origin is required." });
      return true;
    }
    setManagementCors(response, origin);
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return true;
    }
    if (!safeHeaderEquals(request.headers["x-ling-mobile-management-capability"], this.options.managementCapability)) {
      writeManagementJson(response, 401, { error: "capability_required", message: "Mobile Access management capability is invalid." }, origin);
      return true;
    }
    if (request.method !== "GET" && !safeHeaderEquals(request.headers["x-ling-csrf-token"], this.csrfToken)) {
      writeManagementJson(response, 403, { error: "csrf_invalid", message: "Mobile Access CSRF token is invalid." }, origin);
      return true;
    }
    try {
      const receiptPrefix = MANAGEMENT_PREFIX + "/receipt-sharing";
      if (url.pathname === MANAGEMENT_PREFIX + "/webrtc" && request.method === "GET") {
        writeManagementJson(response, 200, this.webRtc?.status() ?? { state: "disabled" }, origin);
        return true;
      }
      if (url.pathname === receiptPrefix && request.method === "GET") {
        writeManagementJson(response, 200, this.receipts.list(), origin);
        return true;
      }
      if (url.pathname === receiptPrefix + "/server" && request.method === "POST") {
        writeManagementJson(response, 200, await this.receipts.select(requireRecord(await readJson(request))), origin);
        return true;
      }
      if ((url.pathname === receiptPrefix + "/approve" || url.pathname === receiptPrefix + "/revoke") && request.method === "POST") {
        const body = requireRecord(await readJson(request));
        writeManagementJson(response, 200, this.receipts.decide(requireString(body.collaborationId, "collaborationId"), url.pathname.endsWith("/approve")), origin);
        return true;
      }
      const eventPrefix = MANAGEMENT_PREFIX + "/device-events";
      if (url.pathname === eventPrefix + "/authorize" && request.method === "POST") {
        const peer = this.mobileDeviceEventPeer();
        if (!peer) throw new RemoteAccessError("device_revoked", "No active paired Mobile device is available.");
        const scope = this.mobileDeviceEventScope(peer, requireRecord(await readJson(request)));
        this.mobileDeviceEvents.authorize(scope);
        writeManagementJson(response, 200, { scope }, origin);
        return true;
      }
      if (url.pathname === eventPrefix + "/revoke" && request.method === "POST") {
        const peer = this.mobileDeviceEventPeer();
        if (!peer) throw new RemoteAccessError("device_revoked", "No active paired Mobile device is available.");
        const scope = this.mobileDeviceEventScope(peer, requireRecord(await readJson(request)));
        this.mobileDeviceEvents.revoke(scope);
        writeManagementJson(response, 200, { scope }, origin);
        return true;
      }
      if (url.pathname === eventPrefix && request.method === "GET") {
        const peer = this.mobileDeviceEventPeer();
        writeManagementJson(response, 200, { scopes: peer ? this.mobileDeviceEvents.list(peer) : [] }, origin);
        return true;
      }
      if (url.pathname === `${MANAGEMENT_PREFIX}/status` && request.method === "GET") {
        writeManagementJson(response, 200, this.status(), origin);
        return true;
      }
      if (url.pathname === `${MANAGEMENT_PREFIX}/enable` && request.method === "POST") {
        const body = requireRecord(await readJson(request));
        const gatewayOrigin = requireString(body.gatewayOrigin, "gatewayOrigin");
        this.auth.enable(gatewayOrigin);
        await this.startListener();
        writeManagementJson(response, 200, this.status(), origin);
        return true;
      }
      if (url.pathname === `${MANAGEMENT_PREFIX}/disable` && request.method === "POST") {
        this.auth.disable();
        await this.stop();
        writeManagementJson(response, 200, this.status(), origin);
        return true;
      }
      if (url.pathname === `${MANAGEMENT_PREFIX}/pairing/start` && request.method === "POST") {
        const pairing = this.auth.beginPairing();
        writeManagementJson(response, 200, { ...pairing, status: this.status() }, origin);
        return true;
      }
      if (url.pathname === `${MANAGEMENT_PREFIX}/pairing/confirm` && request.method === "POST") {
        this.auth.confirmPendingPairing();
        writeManagementJson(response, 200, this.status(), origin);
        return true;
      }
      if (url.pathname === `${MANAGEMENT_PREFIX}/pairing/reject` && request.method === "POST") {
        this.auth.rejectPendingPairing();
        writeManagementJson(response, 200, this.status(), origin);
        return true;
      }
      if (url.pathname === `${MANAGEMENT_PREFIX}/pairing/migration/propose` && request.method === "POST") {
        const body = requireRecord(await readJson(request));
        const proposal = this.auth.createPairingMigrationProposal({
          targetGatewayOrigin: requireString(body.targetGatewayOrigin, "targetGatewayOrigin"),
          targetGatewayId: requireString(body.targetGatewayId, "targetGatewayId"),
          targetGatewayIdentityFingerprint: requireString(body.targetGatewayIdentityFingerprint, "targetGatewayIdentityFingerprint"),
          deviceEpoch: requireInteger(body.deviceEpoch, "deviceEpoch", 1),
          ...(body.retainedReceiptCursorDigest === undefined
            ? {} : { retainedReceiptCursorDigest: requireString(body.retainedReceiptCursorDigest, "retainedReceiptCursorDigest") }),
        });
        writeManagementJson(response, 200, { proposal }, origin);
        return true;
      }
      if (url.pathname === `${MANAGEMENT_PREFIX}/pairing/migration/confirm` && request.method === "POST") {
        const body = requireRecord(await readJson(request));
        const receipt = this.auth.confirmPairingMigration(requireString(body.proposalId, "proposalId"));
        writeManagementJson(response, 200, { receipt, status: this.status() }, origin);
        return true;
      }
      if (url.pathname === `${MANAGEMENT_PREFIX}/revoke` && request.method === "POST") {
        this.auth.revokeDevice();
        writeManagementJson(response, 200, this.status(), origin);
        return true;
      }
      writeManagementJson(response, 404, { error: "not_found", message: "Mobile Access management route not found." }, origin);
      return true;
    } catch (error) {
      const statusCode = error instanceof RemoteAccessError ? 409 : 400;
      writeManagementJson(response, statusCode, {
        error: error instanceof RemoteAccessError ? error.code : "bad_request",
        message: error instanceof Error ? error.message : String(error),
      }, origin);
      return true;
    }
  }

  private activateSession(socket: RemoteGatewaySessionSocket, authenticated: AuthenticatedRemoteSession): void {
    const paired = this.registerReadPeer();
    if (socket.readyState !== 1 || !paired || paired.deviceId !== authenticated.device.deviceId
      || paired.deviceEpoch !== authenticated.device.deviceEpoch) {
      throw new Error("The Gateway route or device pairing changed during authentication.");
    }
    this.activeSession?.disconnect("A new authenticated session connected");
    const currentState = this.auth.state();
    const capabilities = this.capabilities();
    const facade = new RemoteConversationFacade({
      store: this.options.store,
      workspaceId: DEFAULT_WORKSPACE_ID,
      workspaceBindingId: currentState.workspaceBindingId,
      workspaceDisplayName: this.options.workspaceDisplayName,
      conversationAccess: currentState.conversationAccess,
      policyVersion: currentState.policyVersion,
      now: this.now,
    });
    const session = new RemoteGatewaySession({
      socket,
      authenticated,
      gatewayId: this.auth.identity.gatewayId,
      facade,
      deviceTasks: this.options.deviceTasks,
      registerReads: this.options.registerReads,
      webRtcProfile: () => this.getPairedWebRtcProfile(authenticated.device.deviceId, authenticated.device.deviceEpoch),
      prepareArtifactDelivery: this.options.deviceTasks ? selection => this.receipts.prepareArtifact({
        deviceId: authenticated.device.deviceId, deviceEpoch: authenticated.device.deviceEpoch, workspaceBindingId: currentState.workspaceBindingId,
      }, selection) : undefined,
      prepareResourceDelivery: this.options.resourceDelivery
        ? (selection, scope) => Promise.resolve(this.options.resourceDelivery!.prepare(selection, scope))
        : undefined,
      readResourceChunk: this.options.resourceDelivery
        ? (binding, offset, scope) => Promise.resolve(this.options.resourceDelivery!.readChunk(binding, offset, scope))
        : undefined,
      completeResourceDelivery: this.options.resourceDelivery
        ? (receipt, scope) => this.options.resourceDelivery!.complete(receipt, scope)
        : undefined,
      prepareOwnerReceiptDelivery: this.options.deviceTasks ? task => this.receipts.prepare({
        deviceId: authenticated.device.deviceId, deviceEpoch: authenticated.device.deviceEpoch, workspaceBindingId: currentState.workspaceBindingId,
      }, task) : undefined,
      mobileDeviceEventPeer: () => this.mobileDeviceEventPeer(),
      appendMobileDeviceEvent: (peer, event) => {
        const current = this.mobileDeviceEventPeer();
        if (!current || current.gatewayId !== peer.gatewayId || current.deviceId !== peer.deviceId
          || current.deviceEpoch !== peer.deviceEpoch || current.workspaceBindingId !== peer.workspaceBindingId) {
          throw new MobileDeviceEventInboxError("authorization_required", "The paired Mobile device changed during event delivery");
        }
        return this.mobileDeviceEvents.append(current, event);
      },
      policy: facade.policySummary(capabilities),
      now: this.now,
      onMutation: () => this.scheduleDrain(),
      onSelfUnpair: () => {
        setTimeout(() => this.auth.revokeDevice(), 0).unref();
      },
      onClosed: (closed) => {
        this.options.resourceDelivery?.revokeSession(closed.sessionId);
        if (this.activeSession === closed) {
          this.activeSession = undefined;
        }
      },
    });
    this.activeSession = session;
    this.startPolling();
    this.scheduleDrain();
  }

  private async startListener(): Promise<void> {
    if (this.remoteServer?.listening) {
      return;
    }
    const state = this.auth.state();
    if (!state.enabled || !state.gatewayOrigin) {
      throw new Error("Remote Access must be enabled before starting the listener");
    }
    const server = createServer((request, response) => {
      void this.handleRemoteHttp(request, response).catch((error) => {
        if (!response.headersSent) {
          writeRemoteJson(response, 500, { error: "internal_error", message: error instanceof Error ? error.message : String(error) });
        } else {
          response.end();
        }
      });
    });
    const webSocketServer = new WebSocketServer({ noServer: true, maxPayload: REMOTE_PROTOCOL_LIMITS.maxFrameBytes });
    server.on("upgrade", (request, socket, head) => {
      const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "127.0.0.1"}`);
      if (url.pathname !== "/v1/session") {
        socket.destroy();
        return;
      }
      webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
        const authenticationTimeout = setTimeout(() => webSocket.close(1008, "Authentication proof required."), 10_000);
        authenticationTimeout.unref();
        webSocket.once("message", (data, isBinary) => {
          clearTimeout(authenticationTimeout);
          if (isBinary) {
            webSocket.close(1008, "Authentication proof must be JSON.");
            return;
          }
          let proof: unknown;
          try {
            proof = JSON.parse(data.toString()) as unknown;
          } catch {
            webSocket.close(1008, "Authentication proof is invalid JSON.");
            return;
          }
          void this.auth.verifyAuthProof(proof).then((authenticated) => {
            this.activateSession(webSocket, authenticated);
          }).catch((error) => {
            webSocket.close(1008, error instanceof Error ? error.message.slice(0, 120) : "Authentication failed.");
          });
        });
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(state.listenerPort, LOOPBACK_HOST, () => {
        server.off("error", reject);
        resolve();
      });
    });
    this.remoteServer = server;
    this.webSocketServer = webSocketServer;
    this.webRtc?.refresh();
    this.startPolling();
  }

  private async handleRemoteHttp(request: IncomingMessage, response: ServerResponse): Promise<void> {
    setRemoteSecurityHeaders(response);
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "127.0.0.1"}`);
    if (request.method === "GET" && url.pathname === "/v1/health") {
      writeRemoteJson(response, 200, {
        ok: true,
        gatewayId: this.auth.identity.gatewayId,
        gatewayIdentityFingerprint: this.auth.identity.publicKeyFingerprint,
        protocolVersions: [1],
      });
      return;
    }
    const credentialDeliveryRoute = parseCredentialDeliveryResolvePath(url.pathname);
    if (credentialDeliveryRoute) {
      if (request.method !== "POST") {
        writeRemoteJson(response, 405, { error: "method_not_allowed", message: "Credential delivery resolve requires POST." });
        return;
      }
      try {
        const delivery = this.options.deviceCredentialDelivery;
        const state = this.auth.state();
        if (!delivery || !state.enabled || !state.gatewayOrigin) {
          writeRemoteJson(response, 503, { error: "credential_delivery_unavailable", message: "Credential delivery is not configured" });
          return;
        }
        const credential = bearerCredential(request.headers.authorization);
        const binding = delivery.runtime.getAuthenticated(credentialDeliveryRoute.leaseId, credential);
        if (!binding) {
          writeRemoteJson(response, 403, { error: "credential_delivery_forbidden", message: "Credential delivery credential is invalid or expired" });
          return;
        }
        const lease = delivery.manager.get(credentialDeliveryRoute.leaseId);
        if (lease.targetDeviceId !== credentialDeliveryRoute.deviceId
          || !sameCredentialDeliveryBinding(lease, binding)) {
          writeRemoteJson(response, 403, { error: "binding_conflict", message: "Credential delivery binding does not match the authenticated runtime" });
          return;
        }
        const resolved = delivery.manager.resolve(lease.leaseId, binding);
        writeRemoteJson(response, 200, { lease: resolved.lease, resolution: resolved.resolution });
      } catch (error) {
        writeRemoteJson(response, credentialDeliveryErrorStatus(error), {
          error: error instanceof DeviceCredentialDeliveryError ? error.code : "bad_request",
          message: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }
    const contextHandoffRoute = parseContextHandoffPath(url.pathname);
    if (contextHandoffRoute) {
      if (request.method !== "POST") {
        writeRemoteJson(response, 405, { error: "method_not_allowed", message: "Context handoff requires POST." });
        return;
      }
      try {
        const session = this.activeSession;
        const authorized = () => {
          if (!session || session !== this.activeSession) return false;
          const state = this.auth.state();
          return safeHeaderEquals(request.headers["x-ling-remote-session"], session.sessionId)
            && request.headers["x-ling-remote-device"] === session.deviceId
            && request.headers["x-ling-remote-workspace"] === state.workspaceBindingId
            && session.permitsContextHandoff(state);
        };
        const forbidden = () => {
          writeRemoteJson(response, 403, { error: "context_handoff_forbidden", message: "An active paired session is required." });
        };
        if (!session || !authorized()) return forbidden();
        if (!this.options.contextHandoff) {
          writeRemoteJson(response, 503, { error: "context_handoff_unavailable", message: "Context handoff is not configured." });
          return;
        }
        const body = requireRecord(await readJson(request));
        // Reading a streamed body can span a session replacement or revocation.
        if (!authorized()) return forbidden();
        const gatewayId = this.auth.identity.gatewayId;
        const now = this.now();
        if (contextHandoffRoute.kind === "export") {
          const input = parseContextHandoffExportInput(body, contextHandoffRoute.planId);
          if (input.sourceRuntimeId !== gatewayId || input.targetRuntimeId !== session.deviceId) return forbidden();
          if (!(Date.parse(input.createdAt) <= Date.parse(now) && Date.parse(now) < Date.parse(input.expiresAt))) {
            throw new Error("Context handoff is outside its validity window.");
          }
          const handoff = this.options.contextHandoff.export(contextHandoffRoute.planId, input);
          if (!this.permitsContextTargets(handoff, session.deviceId)) return forbidden();
          writeRemoteJson(response, 201, { handoff });
        } else {
          const handoff = body.handoff;
          if (Object.keys(body).some(key => !["handoff", "runtimeId", "now"].includes(key))
            || !isDeviceContextRuntimeHandoffV1(handoff) || typeof body.now !== "string") throw new Error("handoff is invalid");
          if (handoff.targetRuntimeId !== body.runtimeId || !this.permitsContextTargets(handoff, session.deviceId)
            || handoff.sourceRuntimeId !== session.deviceId || body.runtimeId !== gatewayId) return forbidden();
          writeRemoteJson(response, 200, { plan: this.options.contextHandoff.import(handoff, body.runtimeId, now) });
        }
      } catch (error) {
        writeRemoteJson(response, 400, { error: "bad_request", message: error instanceof Error ? error.message : String(error) });
      }
      return;
    }
    if (request.method !== "POST") {
      writeRemoteJson(response, 405, { error: "method_not_allowed", message: "Remote Gateway accepts POST for this route." });
      return;
    }
    try {
      const body = await readJson(request);
      if (url.pathname === "/v1/pairing/challenge") {
        const input = requireRecord(body);
        writeRemoteJson(response, 200, this.auth.createPairingChallenge(requireString(input.pairingId, "pairingId")));
        return;
      }
      if (url.pathname === "/v1/pairing/proof") {
        const result = this.auth.submitPairingProof(body);
        writeRemoteJson(response, result.status === "accepted" ? 200 : 202, result);
        return;
      }
      if (url.pathname === "/v1/auth/challenge") {
        const input = requireRecord(body);
        const features = url.searchParams.getAll("feature").filter(feature =>
          (feature !== REMOTE_DEVICE_REGISTER_READ_REVIEW_FEATURE || this.options.registerReads)
          && (feature !== REMOTE_ARTIFACT_DELIVERY_FEATURE || this.options.deviceTasks)
          && (feature !== REMOTE_OWNER_RECEIPT_DELIVERY_FEATURE || this.options.deviceTasks));
        writeRemoteJson(response, 200, this.auth.createAuthChallenge(requireString(input.deviceId, "deviceId"), features));
        return;
      }
      writeRemoteJson(response, 404, { error: "not_found", message: "Remote Gateway route not found." });
    } catch (error) {
      writeRemoteJson(response, error instanceof RemoteAccessError ? 403 : 400, {
        error: error instanceof RemoteAccessError ? error.code : "bad_request",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private permitsContextTargets(handoff: DeviceContextRuntimeHandoffV1, deviceId: string): boolean {
    const pack = handoff.contextPack;
    const targets = new Set(pack.targetDeviceIds);
    if (pack.relationships.some(link => !targets.has(link.sourceDeviceId) || !targets.has(link.targetDeviceId))
      || handoff.proposal?.nodes.some(node => (node.targetDeviceId && !targets.has(node.targetDeviceId))
        || (node.ownerKind === "mobile" && node.ownerId !== deviceId))) return false;
    const mobileTargets = new Set<string>();
    for (const binding of pack.ownerBindings ?? []) {
      if (binding.ownerKind !== "mobile") continue;
      if (binding.ownerId !== deviceId) return false;
      for (const target of binding.targetDeviceIds) mobileTargets.add(target);
    }
    const workspaceTargets = pack.targetDeviceIds.filter(id => !mobileTargets.has(id));
    if (workspaceTargets.length === 0) return true;
    const listing = this.options.deviceTasks?.listDevices({ commandId: handoff.handoffId, workspaceId: DEFAULT_WORKSPACE_ID });
    return listing?.workspaceId === DEFAULT_WORKSPACE_ID
      && workspaceTargets.every(id => listing.devices.some(device => device.deviceId === id));
  }

  private capabilities(): readonly RemoteCapabilityV1[] {
    return [
      "conversation.read",
      ...(this.options.dispatcher ? ["conversation.send_text" as const] : []),
      "conversation.mark_read",
      "profile.read",
      "profile.update",
      "security.unpair",
      ...((this.options.deviceTasks || this.options.resourceDelivery) ? ["device.read", "device.approve", "device.revoke"] as const : []),
      "device.events.append" as const,
    ];
  }

  mobileDeviceEventPeer(): MobileDeviceEventPeer | undefined {
    const state = this.auth.state();
    const device = state.pairedDevice;
    if (!state.enabled || !state.gatewayOrigin || !device || device.deviceEpoch !== state.deviceEpoch) return undefined;
    return {
      gatewayId: this.auth.identity.gatewayId,
      deviceId: device.deviceId,
      deviceEpoch: state.deviceEpoch,
      workspaceBindingId: state.workspaceBindingId,
    };
  }

  private mobileDeviceEventScope(peer: MobileDeviceEventPeer, body: Record<string, unknown>): MobileDeviceEventScope {
    const keys = ["ownerId", "taskId", "targetDeviceId", "connectionRevision", "generation"];
    if (Object.keys(body).some(key => !keys.includes(key))) throw new Error("Only the selected Mobile task event scope may be authorized");
    const { ownerId, taskId, targetDeviceId, connectionRevision, generation } = body;
    return {
      ...peer,
      ownerId: requireString(ownerId, "ownerId"),
      taskId: requireString(taskId, "taskId"),
      targetDeviceId: requireString(targetDeviceId, "targetDeviceId"),
      connectionRevision: requireString(connectionRevision, "connectionRevision"),
      generation: requireInteger(generation, "generation", 1),
    };
  }

  private startPolling(): void {
    if (this.pollTimer) {
      return;
    }
    this.pollTimer = setInterval(() => this.scheduleDrain(), 250);
    this.pollTimer.unref();
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
  }

  private scheduleDrain(): void {
    if (this.drainPromise) {
      return;
    }
    this.drainPromise = this.drain().finally(() => {
      this.drainPromise = undefined;
    });
  }

  private async drain(): Promise<void> {
    if (this.options.dispatcher) {
      const dispatchWorker = new RemoteDispatchWorker({
        store: this.options.store,
        dispatcher: this.options.dispatcher,
        workerId: `remote_gateway_${process.pid}`,
        now: this.now,
      });
      await dispatchWorker.drainBatch();
    }
    if (this.activeSession) {
      const facade = new RemoteConversationFacade({
        store: this.options.store,
        workspaceId: DEFAULT_WORKSPACE_ID,
        workspaceBindingId: this.auth.state().workspaceBindingId,
        workspaceDisplayName: this.options.workspaceDisplayName,
        conversationAccess: this.auth.state().conversationAccess,
        policyVersion: this.auth.state().policyVersion,
        now: this.now,
      });
      const worker = new RemoteProjectionOutboxWorker(this.options.store, facade, {
        publish: (event) => this.activeSession?.publish(event),
      }, this.now);
      await worker.drainUntilIdle();
    }
  }
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.length;
    if (total > REMOTE_PROTOCOL_LIMITS.maxFrameBytes) {
      throw new Error("Remote request is too large");
    }
    chunks.push(bytes);
  }
  if (chunks.length === 0) {
    return {};
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}

function writeRemoteJson(response: ServerResponse, statusCode: number, body: unknown): void {
  setRemoteSecurityHeaders(response);
  response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  response.end(`${JSON.stringify(body)}\n`);
}

function setRemoteSecurityHeaders(response: ServerResponse): void {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Security-Policy", "default-src 'none'");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
}

function writeManagementJson(response: ServerResponse, statusCode: number, body: unknown, origin?: string): void {
  if (origin) {
    setManagementCors(response, origin);
  }
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  response.end(`${JSON.stringify(body)}\n`);
}

function setManagementCors(response: ServerResponse, origin: string): void {
  response.setHeader("Access-Control-Allow-Origin", origin);
  response.setHeader("Vary", "Origin");
  response.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  response.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type,X-Ling-Mobile-Management-Capability,X-Ling-CSRF-Token",
  );
}

function safeHeaderEquals(value: string | string[] | undefined, expected: string): boolean {
  if (typeof value !== "string") {
    return false;
  }
  const left = Buffer.from(value);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function parseCredentialDeliveryResolvePath(pathname: string): { readonly deviceId: string; readonly leaseId: string } | undefined {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length !== 6 || segments[0] !== "device-support" || segments[1] !== "lifecycle"
    || segments[3] !== "credential-delivery" || segments[5] !== "resolve") return undefined;
  try {
    return { deviceId: decodeURIComponent(segments[2]!), leaseId: decodeURIComponent(segments[4]!) };
  } catch {
    return undefined;
  }
}

function parseContextHandoffPath(pathname: string): { readonly kind: "export"; readonly planId: string } | { readonly kind: "import" } | undefined {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 6 && segments[0] === "v1" && segments[1] === "device-support" && segments[2] === "context"
    && segments[3] === "plans" && segments[4] && segments[5] === "handoff") {
    try {
      return { kind: "export", planId: decodeURIComponent(segments[4]!) };
    } catch {
      return undefined;
    }
  }
  if (pathname === "/v1/device-support/context/handoff/import") return { kind: "import" };
  return undefined;
}

function parseContextHandoffExportInput(body: Record<string, unknown>, planId: string): DeviceContextRuntimeHandoffInputV1 {
  if (Object.keys(body).some(key => !["handoffId", "sourceRuntimeId", "targetRuntimeId", "createdAt", "expiresAt"].includes(key))) {
    throw new Error("context handoff input contains unknown fields");
  }
  return {
    handoffId: requireString(body.handoffId, "handoffId"), sourceRuntimeId: requireString(body.sourceRuntimeId, "sourceRuntimeId"),
    targetRuntimeId: requireString(body.targetRuntimeId, "targetRuntimeId"), createdAt: requireString(body.createdAt, "createdAt"),
    expiresAt: requireString(body.expiresAt, "expiresAt"), planId,
  };
}

function bearerCredential(value: string | string[] | undefined): string {
  if (typeof value !== "string" || !value.startsWith("Bearer ")) return "";
  return value.slice("Bearer ".length).trim();
}

function sameCredentialDeliveryBinding(
  lease: Pick<DeviceCredentialDeliveryBindingV1, "actionId" | "recipientOwnerKind" | "recipientOwnerId" | "routeRevision">,
  binding: DeviceCredentialDeliveryBindingV1,
): boolean {
  return lease.actionId === binding.actionId
    && lease.recipientOwnerKind === binding.recipientOwnerKind
    && lease.recipientOwnerId === binding.recipientOwnerId
    && lease.routeRevision === binding.routeRevision;
}

function credentialDeliveryErrorStatus(error: unknown): number {
  if (!(error instanceof DeviceCredentialDeliveryError)) return 400;
  switch (error.code) {
    case "not_found": return 404;
    case "owner_scope_mismatch":
    case "binding_conflict": return 403;
    case "state_conflict":
    case "expired":
    case "credential_changed": return 409;
    default: return 400;
  }
}

function requireRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Request body must be an object");
  }
  return value as Record<string, unknown>;
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${field} is required`);
  }
  return value;
}

function requireInteger(value: unknown, field: string, minimum: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum) {
    throw new Error(`${field} must be an integer of at least ${minimum}`);
  }
  return value as number;
}
