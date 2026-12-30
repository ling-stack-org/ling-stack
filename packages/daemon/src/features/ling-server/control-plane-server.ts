import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createServer as createHttpsServer, type ServerOptions as HttpsServerOptions } from "node:https";
import type { Socket } from "node:net";
import type { AddressInfo } from "node:net";
import { TurnCredentialError, type loadTurnCredentialIssuer } from "./turn-credentials.js";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import {
  type LingServerConnectivityManager,
  LingServerConnectivityError,
  LingServerRelayAffinityError,
  type LingServerRelayAffinityV1,
  type LingServerRelayManager,
  LingServerRelayError,
  type LingServerSignalingManager,
} from "@ling-stack/core";
import type {
  LingServerEnrollmentGrantV1,
  LingServerPeerRevocationV1,
  LingServerRelayChannelV1,
  LingServerSignalingFrameV1,
} from "@ling-stack/contracts";
import { isLingServerSignalingFramePayloadV1, LING_SERVER_ROUTE_KINDS } from "@ling-stack/contracts";
import {
  assertLingServerEnrollmentProofMatchesGrant,
  decodeBase64Url,
  lingServerEnrollmentGrantSigningBytes,
  lingServerEnrollmentProofSigningBytes,
  lingServerResumeRequestSigningBytes,
  validateLingServerEnrollmentGrantV1,
  validateLingServerEnrollmentProofV1,
  validateLingServerResumeRequestV1,
  verifyLingServerEs256,
} from "@ling-stack/remote-protocol";

const CONTROL_PREFIX = "/v1";
const CONTROL_WEBSOCKET_PATH = "/v1/control";
const MAX_HTTP_BODY_BYTES = 64 * 1024;
const MAX_WEBSOCKET_FRAME_BYTES = 256 * 1024;
const AUTHENTICATION_TIMEOUT_MS = 10_000;
const RESUME_MAX_AGE_MS = 2 * 60_000;
const RESUME_CLOCK_SKEW_MS = 30_000;

export interface LingServerControlPlaneServerOptions {
  readonly manager: LingServerConnectivityManager;
  /** Optional typed SDP/ICE signaling state bound to the authenticated peer session. */
  readonly signaling?: LingServerSignalingManager;
  readonly issueTurnCredentials?: Awaited<ReturnType<typeof loadTurnCredentialIssuer>>;
  /** Optional authenticated opaque relay data path bound to route leases. */
  readonly relay?: LingServerRelayManager;
  /** Optional deterministic route affinity for a scaled relay worker. */
  readonly relayAffinity?: LingServerRelayAffinityV1;
  /** Use HTTPS/WSS when the self-hosted server is exposed beyond loopback. */
  readonly tls?: Pick<HttpsServerOptions, "key" | "cert" | "ca" | "requestCert" | "rejectUnauthorized">;
  readonly host?: string;
  readonly port?: number;
  readonly now?: () => string;
  /**
   * Optional browser-origin allowlist for deployments that expose the control
   * listener to a browser surface. Native clients may omit this option and use
   * the signed peer proof as their application authentication boundary.
   */
  readonly allowedOrigins?: readonly string[];
}

export interface LingServerControlPlaneAddress {
  readonly host: string;
  readonly port: number;
}

/**
 * Standalone Ling Server control listener. It is intentionally not registered
 * with the daemon's general HTTP router or its RPC WebSocket listener.
 */
export class LingServerControlPlaneServer {
  readonly #manager: LingServerConnectivityManager;
  readonly #signaling?: LingServerSignalingManager;
  readonly #relay?: LingServerRelayManager;
  readonly #relayAffinity?: LingServerRelayAffinityV1;
  readonly #issueTurnCredentials?: LingServerControlPlaneServerOptions["issueTurnCredentials"];
  readonly #host: string;
  readonly #port: number;
  readonly #now: () => string;
  readonly #allowedOrigins?: ReadonlySet<string>;
  readonly #server: Server;
  readonly #webSocketServer: WebSocketServer;
  readonly #peerSockets = new Map<string, Map<WebSocket, number>>();
  readonly #unsubscribeRevocation: () => void;
  readonly #unsubscribeRelayRoutes?: () => void;
  #listening = false;

  constructor(options: LingServerControlPlaneServerOptions) {
    this.#manager = options.manager;
    this.#signaling = options.signaling;
    this.#relay = options.relay;
    this.#relayAffinity = options.relayAffinity;
    this.#issueTurnCredentials = options.issueTurnCredentials;
    this.#host = options.host ?? "127.0.0.1";
    this.#port = options.port ?? 0;
    this.#now = options.now ?? (() => new Date().toISOString());
    if (this.#relay && this.#relayAffinity) {
      this.#unsubscribeRelayRoutes = this.#relayAffinity.observeActiveRoutes(() => this.#activeRelayRoutes());
    }
    this.#allowedOrigins = options.allowedOrigins === undefined
      ? undefined
      : new Set(options.allowedOrigins.map(normalizeOrigin));
    this.#unsubscribeRevocation = this.#manager.onPeerRevoked(revocation => {
      // The connectivity manager invokes listeners after the revocation and
      // peer tombstone are durable. Handle the event in the same turn so a
      // rapid re-enrollment cannot be mistaken for the revoked epoch.
      this.#handlePeerRevocation(revocation);
    });
    const requestHandler = (request: IncomingMessage, response: ServerResponse): void => {
      void this.#handleHttp(request, response).catch((error: unknown) => {
        if (!response.headersSent) {
          writeJson(response, 500, { error: "internal_error", message: error instanceof Error ? error.message : String(error) });
        } else {
          response.end();
        }
      });
    };
    this.#server = options.tls
      ? createHttpsServer(options.tls, requestHandler)
      : createServer(requestHandler);
    this.#webSocketServer = new WebSocketServer({ noServer: true, maxPayload: MAX_WEBSOCKET_FRAME_BYTES });
    this.#server.on("upgrade", (request, socket, head) => {
      const url = new URL(request.url ?? "/", `http://${request.headers.host ?? this.#host}`);
      if (url.pathname !== CONTROL_WEBSOCKET_PATH) {
        socket.destroy();
        return;
      }
      if (!this.isOriginAllowed(request.headers.origin)) {
        rejectUpgrade(socket as Socket);
        return;
      }
      this.#webSocketServer.handleUpgrade(request, socket as Socket, head, (webSocket) => {
        void this.#handleWebSocket(webSocket);
      });
    });
  }

  get server(): Server {
    return this.#server;
  }

  get address(): LingServerControlPlaneAddress | undefined {
    const address = this.#server.address() as AddressInfo | null;
    return address ? { host: address.address, port: address.port } : undefined;
  }

  async listen(): Promise<LingServerControlPlaneAddress> {
    if (this.#listening) {
      if (!this.address) throw new Error("Ling Server control listener has no address");
      return this.address;
    }
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error): void => {
        this.#server.off("listening", onListening);
        reject(error);
      };
      const onListening = (): void => {
        this.#server.off("error", onError);
        resolve();
      };
      this.#server.once("error", onError);
      this.#server.once("listening", onListening);
      this.#server.listen(this.#port, this.#host);
    });
    this.#listening = true;
    if (!this.address) throw new Error("Ling Server control listener did not expose an address");
    return this.address;
  }

  async close(): Promise<void> {
    this.#unsubscribeRevocation();
    this.#unsubscribeRelayRoutes?.();
    for (const client of this.#webSocketServer.clients) client.terminate();
    this.#peerSockets.clear();
    this.#webSocketServer.close();
    if (!this.#listening) return;
    await new Promise<void>((resolve) => {
      this.#server.close(() => resolve());
      this.#server.closeAllConnections();
    });
    this.#listening = false;
  }

  async #handleHttp(request: IncomingMessage, response: ServerResponse): Promise<void> {
    setSecurityHeaders(response);
    if (!this.isOriginAllowed(request.headers.origin)) {
      writeJson(response, 403, { error: "origin_forbidden", message: "Request origin is not allowed." });
      return;
    }
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? this.#host}`);
    if (request.method === "GET" && url.pathname === `${CONTROL_PREFIX}/health`) {
      writeJson(response, 200, { ok: true, protocolVersion: 1, serverId: this.#manager.identity.serverId });
      return;
    }
    if (request.method === "GET" && url.pathname === `${CONTROL_PREFIX}/identity`) {
      writeJson(response, 200, this.#manager.identity);
      return;
    }
    if (request.method === "POST" && url.pathname === `${CONTROL_PREFIX}/enrollment`) {
      await this.#handleEnrollment(request, response);
      return;
    }
    writeJson(response, 404, { error: "not_found", message: "Ling Server control route not found." });
  }

  private isOriginAllowed(origin: string | string[] | undefined): boolean {
    if (!this.#allowedOrigins) return true;
    return typeof origin === "string" && this.#allowedOrigins.has(origin);
  }

  async #handleEnrollment(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      const body = asRecord(await readJson(request));
      assertExactKeys(body, ["grant", "proof"]);
      const nowMs = Date.parse(this.#now());
      const grant = validateLingServerEnrollmentGrantV1(body.grant, { nowMs });
      const proof = validateLingServerEnrollmentProofV1(body.proof);
      if (grant.serverId !== this.#manager.identity.serverId) {
        throw new ControlPlaneRequestError(401, "grant_server_mismatch", "Enrollment grant is for another server.");
      }
      if (!await verifyLingServerEs256(
        this.#manager.identity.publicKeyJwk,
        lingServerEnrollmentGrantSigningBytes(withoutServerSignature(grant)),
        grant.serverSignature,
      )) {
        throw new ControlPlaneRequestError(401, "grant_signature_invalid", "Enrollment grant signature is invalid.");
      }
      assertLingServerEnrollmentProofMatchesGrant(proof, grant);
      if (!await verifyLingServerEs256(
        proof.publicKeyJwk,
        lingServerEnrollmentProofSigningBytes(withoutPeerSignature(proof)),
        proof.peerSignature,
      )) {
        throw new ControlPlaneRequestError(401, "proof_signature_invalid", "Enrollment proof signature is invalid.");
      }
      const enrollment = this.#manager.enrollPeer({
        grant,
        peerId: proof.peerId,
        peerKind: proof.peerKind,
        publicKeyJwk: proof.publicKeyJwk,
        publicKeyFingerprint: proof.publicKeyFingerprint,
      });
      writeJson(response, 201, enrollment);
    } catch (error) {
      writeControlError(response, error);
    }
  }

  async #handleWebSocket(webSocket: WebSocket): Promise<void> {
    let authenticatedPeerId: string | undefined;
    let authenticatedEpoch: number | undefined;
    let authenticating = false;
    const timeout = setTimeout(() => webSocket.close(1008, "Authentication proof required."), AUTHENTICATION_TIMEOUT_MS);
    timeout.unref();
    webSocket.on("message", (data: RawData, isBinary: boolean) => {
      void (async () => {
        if (isBinary) throw new ControlPlaneRequestError(400, "invalid_frame", "Control frames must be JSON text.");
        const frame = asRecord(parseJson(data.toString()));
        const type = frame.type;
        if (authenticatedPeerId === undefined) {
          if (type !== "resume") throw new ControlPlaneRequestError(401, "authentication_required", "Resume authentication is required.");
          if (authenticating) throw new ControlPlaneRequestError(409, "authentication_pending", "Authentication is already in progress.");
          authenticating = true;
          const request = validateLingServerResumeRequestV1(frame.request);
          assertResumeFresh(request.requestedAt, this.#now());
          const peer = this.#manager.getPeer(request.peerId);
          if (!peer || peer.peerId !== request.peerId || peer.peerEpoch !== request.peerEpoch) {
            throw new ControlPlaneRequestError(401, "authentication_failed", "Resume peer is not active.");
          }
          if (!await verifyLingServerEs256(peer.publicKeyJwk, lingServerResumeRequestSigningBytes(withoutPeerSignature(request)), request.peerSignature)) {
            throw new ControlPlaneRequestError(401, "proof_signature_invalid", "Resume proof signature is invalid.");
          }
          if (webSocket.readyState !== webSocket.OPEN) return;
          const receipt = this.#manager.resume(request);
          authenticatedPeerId = request.peerId;
          authenticatedEpoch = request.peerEpoch;
          this.#registerPeerSocket(authenticatedPeerId, authenticatedEpoch, webSocket);
          clearTimeout(timeout);
          sendJson(webSocket, { type: "resume_receipt", receipt });
          return;
        }
        if (requirePeerEpoch(authenticatedPeerId, this.#manager) !== authenticatedEpoch) {
          throw new ControlPlaneRequestError(401, "authentication_failed", "The control connection requires a current peer proof.");
        }
        if (type === "signaling_create") {
          this.#requireSignaling();
          const responderPeerId = requireText(frame.responderPeerId, "responderPeerId");
          const responder = this.#manager.getPeer(responderPeerId);
          if (!responder || this.#manager.getRevocation(responderPeerId)) {
            throw new ControlPlaneRequestError(409, "peer_unavailable", "Responder peer is not active.");
          }
          const routeId = requireText(frame.routeId, "routeId");
          const route = this.#manager.requireActiveRoute(routeId);
          if (route.peerId !== authenticatedPeerId) {
            throw new ControlPlaneRequestError(403, "route_peer_mismatch", "Route lease is not owned by the authenticated peer.");
          }
          const session = this.#signaling!.createSession({
            sessionId: typeof frame.sessionId === "string" ? frame.sessionId : undefined,
            serverId: this.#manager.identity.serverId,
            routeId,
            initiatorPeerId: authenticatedPeerId,
            initiatorPeerEpoch: requirePeerEpoch(authenticatedPeerId, this.#manager),
            responderPeerId,
            responderPeerEpoch: responder.peerEpoch,
            ttlMs: requirePositiveInteger(frame.ttlMs, "ttlMs"),
          });
          sendJson(webSocket, { type: "signaling_session", session });
          return;
        }
        if (type === "signaling_invitations") {
          assertExactKeys(frame, ["type", "initiatorPeerId", "initiatorPeerEpoch"]);
          const from = requireText(frame.initiatorPeerId, "initiatorPeerId");
          const epoch = requirePositiveInteger(frame.initiatorPeerEpoch, "initiatorPeerEpoch");
          const invitations = [];
          if (this.#manager.getPeer(from)?.peerEpoch === epoch && !this.#manager.getRevocation(from)) {
            const sessions = this.#requireSignaling().listPendingInvitations(from, epoch, authenticatedPeerId, authenticatedEpoch!);
            for (const session of sessions) {
              const lease = this.#manager.getRoute(session.routeId);
              if (lease && lease.kind !== "relay" && lease.relayCredential === undefined && lease.peerId === from
                && lease.peerEpoch === epoch && Date.parse(lease.expiresAt) > Date.parse(this.#now())) {
                invitations.push({ session, lease });
              }
            }
          }
          sendJson(webSocket, { type: "signaling_invitations", invitations });
          return;
        }
        if (type === "turn_credentials") {
          assertExactKeys(frame, ["type", "sessionId", "routeId"]);
          if (!this.#issueTurnCredentials) throw new ControlPlaneRequestError(404, "turn_unavailable", "TURN is not configured.");
          const { session, route } = this.#requireActiveSignalingSession(requireText(frame.sessionId, "sessionId"), authenticatedPeerId);
          if (route.routeId !== frame.routeId) throw new ControlPlaneRequestError(403, "route_mismatch", "TURN route differs from the session.");
          const grant = await this.#issueTurnCredentials(session, route, authenticatedPeerId, Date.parse(this.#now()));
          if (webSocket.readyState !== webSocket.OPEN) return;
          const active = this.#requireActiveSignalingSession(session.sessionId, authenticatedPeerId);
          if (active.route.routeId !== grant.routeId || grant.peerEpoch !== authenticatedEpoch || grant.expiresAtMs <= Date.parse(this.#now())) {
            throw new ControlPlaneRequestError(409, "route_expired", "TURN authorization has expired.");
          }
          sendJson(webSocket, { type: "turn_credentials", grant });
          return;
        }
        if (type === "signaling_frame") {
          this.#requireSignaling();
          const sessionId = requireText(frame.sessionId, "sessionId");
          const payload = frame.payload;
          if (!isLingServerSignalingFramePayloadV1(payload)) {
            throw new ControlPlaneRequestError(400, "invalid_signaling_frame", "Signaling payload is invalid.");
          }
          const kind = frame.kind;
          if (kind !== payload.type) {
            throw new ControlPlaneRequestError(400, "invalid_signaling_frame", "Signaling frame kind does not match its payload.");
          }
          this.#requireActiveSignalingSession(sessionId, authenticatedPeerId);
          const targetPeerId = requireText(frame.toPeerId, "toPeerId");
          const signalingFrame = this.#signaling!.publishFrame({
            sessionId,
            serverId: this.#manager.identity.serverId,
            fromPeerId: authenticatedPeerId,
            fromPeerEpoch: requirePeerEpoch(authenticatedPeerId, this.#manager),
            toPeerId: targetPeerId,
            nonce: requireText(frame.nonce, "nonce"),
            kind: kind as LingServerSignalingFrameV1["kind"],
            payload,
            sentAt: typeof frame.sentAt === "string" ? frame.sentAt : undefined,
          });
          sendJson(webSocket, { type: "signaling_frame", frame: signalingFrame });
          return;
        }
        if (type === "signaling_poll") {
          this.#requireSignaling();
          const sessionId = requireText(frame.sessionId, "sessionId");
          this.#requireActiveSignalingSession(sessionId, authenticatedPeerId);
          const afterSequence = frame.afterSequence === undefined ? 0 : requireNonNegativeInteger(frame.afterSequence, "afterSequence");
          const limit = frame.limit === undefined ? 100 : requirePositiveInteger(frame.limit, "limit");
          const page = this.#signaling!.readFrames(sessionId, afterSequence, limit);
          sendFramePage(webSocket, "signaling_page", page, "nextSequence", frame => frame.sequence);
          return;
        }
        if (type === "presence") {
          this.#requireSignaling();
          const peerEpoch = requirePeerEpoch(authenticatedPeerId, this.#manager);
          const state = frame.state;
          if (state !== "online" && state !== "draining" && state !== "offline") {
            throw new ControlPlaneRequestError(400, "invalid_presence", "Presence state is invalid.");
          }
          const presence = this.#signaling!.updatePresence({
            serverId: this.#manager.identity.serverId,
            peerId: authenticatedPeerId,
            peerEpoch,
            state,
            ttlMs: requirePositiveInteger(frame.ttlMs, "ttlMs"),
            connectionCount: requireNonNegativeInteger(frame.connectionCount, "connectionCount"),
            observedAt: typeof frame.observedAt === "string" ? frame.observedAt : undefined,
          });
          sendJson(webSocket, { type: "presence", presence });
          return;
        }
        if (type === "relay_open") {
          const relay = this.#requireRelay();
          const routeId = requireText(frame.routeId, "routeId");
          this.#relayAffinity?.assertCanOpen(routeId);
          const route = this.#manager.requireActiveRoute(routeId);
          if (route.kind !== "relay" || route.peerId !== authenticatedPeerId) {
            throw new ControlPlaneRequestError(403, "relay_route_mismatch", "Relay route is not owned by the authenticated peer.");
          }
          const responderPeerId = requireText(frame.responderPeerId, "responderPeerId");
          const responder = this.#manager.getPeer(responderPeerId);
          if (!responder || this.#manager.getRevocation(responderPeerId)) {
            throw new ControlPlaneRequestError(409, "peer_unavailable", "Responder peer is not active.");
          }
          const channel = relay.openChannel({
            relayId: typeof frame.relayId === "string" ? frame.relayId : undefined,
            serverId: this.#manager.identity.serverId,
            routeId,
            initiatorPeerId: authenticatedPeerId,
            initiatorPeerEpoch: requirePeerEpoch(authenticatedPeerId, this.#manager),
            responderPeerId,
            responderPeerEpoch: responder.peerEpoch,
            ttlMs: requirePositiveInteger(frame.ttlMs, "ttlMs"),
          });
          sendJson(webSocket, { type: "relay_channel", channel });
          this.#sendToPeer(responderPeerId, { type: "relay_invitation", channel });
          return;
        }
        if (type === "relay_send") {
          const relay = this.#requireRelay();
          const relayId = requireText(frame.relayId, "relayId");
          const channel = relay.getChannel(relayId);
          if (!channel) throw new ControlPlaneRequestError(404, "relay_channel_missing", "Relay channel is missing or expired.");
          const route = this.#manager.requireActiveRoute(channel.routeId);
          this.#relayAffinity?.assertCanUse(channel.routeId);
          if (route.kind !== "relay" || route.peerId !== channel.initiatorPeerId || route.peerEpoch !== channel.initiatorPeerEpoch) {
            throw new ControlPlaneRequestError(403, "relay_route_mismatch", "Relay route is no longer authorized.");
          }
          const frameInput = {
            relayId,
            serverId: this.#manager.identity.serverId,
            routeId: channel.routeId,
            fromPeerId: authenticatedPeerId,
            fromPeerEpoch: requirePeerEpoch(authenticatedPeerId, this.#manager),
            toPeerId: frame.toPeerId === undefined ? relayPeerOther(channel, authenticatedPeerId) : requireText(frame.toPeerId, "toPeerId"),
            senderSequence: requirePositiveInteger(frame.senderSequence, "senderSequence"),
            nonce: requireText(frame.nonce, "nonce"),
            payloadBase64Url: requireBase64Url(frame.payloadBase64Url, "payloadBase64Url"),
            ...(typeof frame.sentAt === "string" ? { sentAt: frame.sentAt } : {}),
          } as const;
          const forwarded = relay.sendFrame(frameInput);
          sendJson(webSocket, { type: "relay_sent", frame: forwarded });
          this.#sendToPeer(forwarded.toPeerId, { type: "relay_frame", frame: forwarded });
          return;
        }
        if (type === "relay_poll") {
          const relay = this.#requireRelay();
          const relayId = requireText(frame.relayId, "relayId");
          const channel = relay.getChannel(relayId);
          if (!channel || !isRelayParticipant(channel, authenticatedPeerId, requirePeerEpoch(authenticatedPeerId, this.#manager))) {
            throw new ControlPlaneRequestError(403, "relay_peer_mismatch", "Peer is not authorized for this relay channel.");
          }
          this.#requireActiveRelayRoute(channel);
          this.#relayAffinity?.assertCanUse(channel.routeId);
          const afterServerSequence = frame.afterServerSequence === undefined
            ? 0
            : requireNonNegativeInteger(frame.afterServerSequence, "afterServerSequence");
          const limit = frame.limit === undefined ? 100 : requirePositiveInteger(frame.limit, "limit");
          const page = relay.readFrames(relayId, afterServerSequence, limit);
          sendFramePage(webSocket, "relay_page", page, "nextServerSequence", frame => frame.serverSequence);
          return;
        }
        if (type === "relay_close") {
          const relay = this.#requireRelay();
          const relayId = requireText(frame.relayId, "relayId");
          const channel = relay.getChannel(relayId);
          if (!channel || !isRelayParticipant(channel, authenticatedPeerId, requirePeerEpoch(authenticatedPeerId, this.#manager))) {
            throw new ControlPlaneRequestError(403, "relay_peer_mismatch", "Peer is not authorized for this relay channel.");
          }
          this.#requireActiveRelayRoute(channel);
          this.#relayAffinity?.assertCanUse(channel.routeId);
          const closed = relay.closeChannel(relayId, authenticatedPeerId, requirePeerEpoch(authenticatedPeerId, this.#manager));
          sendJson(webSocket, { type: "relay_closed", channel: closed });
          this.#sendToPeer(relayPeerOther(closed, authenticatedPeerId), { type: "relay_closed", channel: closed });
          return;
        }
        if (type !== "route_lease") throw new ControlPlaneRequestError(400, "invalid_frame", "Unsupported control frame.");
        if (frame.peerId !== authenticatedPeerId) throw new ControlPlaneRequestError(403, "peer_mismatch", "Route peer does not match the authenticated session.");
        const kind = frame.kind;
        if (typeof kind !== "string" || !LING_SERVER_ROUTE_KINDS.includes(kind as typeof LING_SERVER_ROUTE_KINDS[number])) {
          throw new ControlPlaneRequestError(400, "invalid_route", "Route kind is unsupported.");
        }
        const routeKind = kind as typeof LING_SERVER_ROUTE_KINDS[number];
        if (routeKind === "relay" && this.#relayAffinity?.state === "draining") {
          throw new ControlPlaneRequestError(409, "worker_draining", "Relay worker is draining and cannot issue new relay leases.");
        }
        if (routeKind === "turn_relay" && !this.#issueTurnCredentials) {
          throw new ControlPlaneRequestError(404, "turn_unavailable", "TURN is not configured.");
        }
        const routeMetadataDigest = requireSha256(frame.routeMetadataDigest, "routeMetadataDigest");
        const ttlMs = frame.ttlMs;
        if (typeof ttlMs !== "number" || !Number.isSafeInteger(ttlMs) || ttlMs <= 0) throw new ControlPlaneRequestError(400, "invalid_route", "Route lease lifetime is invalid.");
        const lease = this.#manager.issueRouteLease({ peerId: authenticatedPeerId, kind: routeKind, routeMetadataDigest, ttlMs });
        sendJson(webSocket, { type: "route_lease", lease });
      })().catch((error: unknown) => {
        const failure = controlError(error);
        sendJson(webSocket, { type: "error", ...failure });
        if (authenticatedPeerId === undefined || (failure.status === 401 && failure.error === "authentication_failed")) {
          webSocket.close(1008, "Authentication failed.");
        }
      });
    });
    webSocket.once("close", () => {
      clearTimeout(timeout);
      if (authenticatedPeerId) this.#unregisterPeerSocket(authenticatedPeerId, webSocket);
    });
  }

  #requireActiveSignalingSession(sessionId: string, peerId: string) {
    const session = this.#requireSignaling().getSession(sessionId);
    if (!session || !isSignalingParticipant(session, peerId, requirePeerEpoch(peerId, this.#manager))) {
      throw new ControlPlaneRequestError(403, "signaling_peer_mismatch", "Peer is not authorized for this signaling session.");
    }
    if (["closed", "expired", "failed"].includes(session.state)) throw new ControlPlaneRequestError(409, "session_closed", "Signaling session has ended.");
    const route = this.#manager.requireActiveRoute(session.routeId);
    if (route.peerId !== session.initiatorPeerId || route.peerEpoch !== session.initiatorPeerEpoch
      || requirePeerEpoch(session.responderPeerId, this.#manager) !== session.responderPeerEpoch) {
      throw new ControlPlaneRequestError(403, "signaling_peer_mismatch", "Signaling participants changed after route issuance.");
    }
    return { session, route };
  }

  #requireSignaling(): LingServerSignalingManager {
    if (!this.#signaling) throw new ControlPlaneRequestError(404, "signaling_unavailable", "Ling Server signaling is not configured.");
    return this.#signaling;
  }

  #requireActiveRelayRoute(channel: LingServerRelayChannelV1): void {
    const route = this.#manager.requireActiveRoute(channel.routeId);
    if (route.kind !== "relay" || route.peerId !== channel.initiatorPeerId || route.peerEpoch !== channel.initiatorPeerEpoch) {
      throw new ControlPlaneRequestError(403, "relay_route_mismatch", "Relay route is no longer authorized.");
    }
  }

  #requireRelay(): LingServerRelayManager {
    if (!this.#relay) throw new ControlPlaneRequestError(404, "relay_unavailable", "Ling Server relay is not configured.");
    return this.#relay;
  }

  *#activeRelayRoutes(): Iterable<string> {
    // Expiry is lazy in the relay store. A snapshot must not need a poll or a close to observe it.
    const now = Date.parse(this.#now());
    for (const channel of this.#requireRelay().store.listChannels()) {
      if (channel.serverId !== this.#manager.identity.serverId || channel.state !== "open" || Date.parse(channel.expiresAt) <= now) continue;
      const route = this.#manager.getRoute(channel.routeId);
      if (route?.kind === "relay" && route.peerId === channel.initiatorPeerId && route.peerEpoch === channel.initiatorPeerEpoch
        && Date.parse(route.expiresAt) > now) yield channel.routeId;
    }
  }

  #handlePeerRevocation(revocation: LingServerPeerRevocationV1): void {
    const closedRelayChannels = this.#relay?.closeChannelsForPeer(revocation.peerId) ?? [];
    this.#signaling?.closeSessionsForPeer(revocation.peerId);
    const revokedEpoch = revocation.revocationEpoch - 1;
    for (const [peerId, sockets] of this.#peerSockets) {
      for (const [socket, epoch] of sockets) {
        if (peerId !== revocation.peerId || epoch !== revokedEpoch) continue;
        sendJson(socket, { type: "peer_revoked", peerId: revocation.peerId, revocation });
        socket.close(1008, "Peer authorization revoked.");
      }
    }
    for (const channel of closedRelayChannels) {
      const otherPeerId = channel.initiatorPeerId === revocation.peerId ? channel.responderPeerId : channel.initiatorPeerId;
      const otherPeerEpoch = channel.initiatorPeerId === revocation.peerId
        ? channel.responderPeerEpoch
        : channel.initiatorPeerEpoch;
      this.#sendToPeerEpoch(otherPeerId, otherPeerEpoch, { type: "relay_closed", channel });
    }
  }

  #registerPeerSocket(peerId: string, epoch: number, webSocket: WebSocket): void {
    const sockets = this.#peerSockets.get(peerId) ?? new Map<WebSocket, number>();
    sockets.set(webSocket, epoch);
    this.#peerSockets.set(peerId, sockets);
  }

  #unregisterPeerSocket(peerId: string, webSocket: WebSocket): void {
    const sockets = this.#peerSockets.get(peerId);
    if (!sockets) return;
    sockets.delete(webSocket);
    if (sockets.size === 0) this.#peerSockets.delete(peerId);
  }

  #sendToPeer(peerId: string, body: unknown): void {
    const peer = this.#manager.getPeer(peerId);
    const revoked = this.#manager.getRevocation(peerId);
    for (const [socket, epoch] of this.#peerSockets.get(peerId) ?? []) {
      if (!revoked && peer?.peerEpoch === epoch) sendJson(socket, body);
      else socket.close(1008, "Peer authorization changed.");
    }
  }

  #sendToPeerEpoch(peerId: string, peerEpoch: number, body: unknown): void {
    const peer = this.#manager.getPeer(peerId);
    const revoked = this.#manager.getRevocation(peerId);
    for (const [socket, epoch] of this.#peerSockets.get(peerId) ?? []) {
      if (!revoked && peer?.peerEpoch === peerEpoch && epoch === peerEpoch) sendJson(socket, body);
    }
  }
}

class ControlPlaneRequestError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = "ControlPlaneRequestError";
  }
}

function setSecurityHeaders(response: ServerResponse): void {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
}

function normalizeOrigin(origin: string): string {
  const parsed = new URL(origin);
  if (parsed.origin === "null" || parsed.pathname !== "/" || parsed.search !== "" || parsed.hash !== "") {
    throw new TypeError("Ling Server allowed origins must be absolute HTTP(S) origins.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new TypeError("Ling Server allowed origins must use HTTP or HTTPS.");
  }
  return parsed.origin;
}

function rejectUpgrade(socket: import("node:net").Socket): void {
  socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
  socket.destroy();
}

function writeJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(`${JSON.stringify(body)}\n`);
}

function writeControlError(response: ServerResponse, error: unknown): void {
  const mapped = controlError(error);
  writeJson(response, mapped.status, mapped);
}

function controlError(error: unknown): { readonly status: number; readonly error: string; readonly message: string } {
  if (error instanceof ControlPlaneRequestError || error instanceof TurnCredentialError) return { status: error.status, error: error.code, message: error.message };
  if (error instanceof LingServerConnectivityError) return { status: 409, error: error.code, message: error.message };
  if (error instanceof LingServerRelayAffinityError) return { status: 409, error: error.code, message: error.message };
  if (error instanceof LingServerRelayError) return { status: 409, error: error.code, message: error.message };
  return { status: 400, error: "bad_request", message: error instanceof Error ? error.message : String(error) };
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.byteLength;
    if (size > MAX_HTTP_BODY_BYTES) throw new ControlPlaneRequestError(413, "payload_too_large", "Request body exceeds the control-plane limit.");
    chunks.push(bytes);
  }
  if (size === 0) throw new ControlPlaneRequestError(400, "invalid_json", "Request body is required.");
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new ControlPlaneRequestError(400, "invalid_json", "Request body must be valid JSON.");
  }
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    throw new ControlPlaneRequestError(400, "invalid_json", "Control frame must be valid JSON.");
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ControlPlaneRequestError(400, "invalid_request", "Expected a JSON object.");
  }
  return value as Record<string, unknown>;
}

function assertExactKeys(record: Record<string, unknown>, keys: readonly string[]): void {
  const allowed = new Set(keys);
  if (Object.keys(record).some((key) => !allowed.has(key))) throw new ControlPlaneRequestError(400, "invalid_request", "Request contains an unknown field.");
  for (const key of keys) if (!(key in record)) throw new ControlPlaneRequestError(400, "invalid_request", `Request field ${key} is required.`);
}

function requireSha256(value: unknown, label: string): string {
  if (typeof value !== "string") throw new ControlPlaneRequestError(400, "invalid_route", `${label} is required.`);
  try {
    const bytes = decodeBase64Url(value);
    if (bytes.length !== 32) throw new Error("length");
  } catch {
    throw new ControlPlaneRequestError(400, "invalid_route", `${label} must be a SHA-256 base64url digest.`);
  }
  return value;
}

function requireBase64Url(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 180_000
    || value.length % 4 === 1 || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new ControlPlaneRequestError(400, "invalid_relay_frame", `${label} must be a non-empty base64url payload.`);
  }
  return value;
}

function requireText(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) {
    throw new ControlPlaneRequestError(400, "invalid_request", `${label} is required.`);
  }
  return value;
}

function requirePositiveInteger(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new ControlPlaneRequestError(400, "invalid_request", `${label} must be a positive integer.`);
  }
  return value;
}

function requireNonNegativeInteger(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new ControlPlaneRequestError(400, "invalid_request", `${label} must be a non-negative integer.`);
  }
  return value;
}

function requirePeerEpoch(peerId: string, manager: LingServerConnectivityManager): number {
  const peer = manager.getPeer(peerId);
  if (!peer || manager.getRevocation(peerId)) throw new ControlPlaneRequestError(401, "authentication_failed", "Authenticated peer is not active.");
  return peer.peerEpoch;
}

function isSignalingParticipant(
  session: { readonly initiatorPeerId: string; readonly initiatorPeerEpoch: number; readonly responderPeerId: string; readonly responderPeerEpoch: number },
  peerId: string,
  peerEpoch: number,
): boolean {
  return (session.initiatorPeerId === peerId && session.initiatorPeerEpoch === peerEpoch)
    || (session.responderPeerId === peerId && session.responderPeerEpoch === peerEpoch);
}

function isRelayParticipant(
  channel: { readonly initiatorPeerId: string; readonly initiatorPeerEpoch: number; readonly responderPeerId: string; readonly responderPeerEpoch: number },
  peerId: string,
  peerEpoch: number,
): boolean {
  return (channel.initiatorPeerId === peerId && channel.initiatorPeerEpoch === peerEpoch)
    || (channel.responderPeerId === peerId && channel.responderPeerEpoch === peerEpoch);
}

function relayPeerOther(
  channel: { readonly initiatorPeerId: string; readonly responderPeerId: string },
  peerId: string,
): string {
  if (channel.initiatorPeerId === peerId) return channel.responderPeerId;
  if (channel.responderPeerId === peerId) return channel.initiatorPeerId;
  throw new ControlPlaneRequestError(403, "relay_peer_mismatch", "Peer is not a relay participant.");
}

function assertResumeFresh(requestedAt: string, now: string): void {
  const requestedAtMs = Date.parse(requestedAt);
  const nowMs = Date.parse(now);
  if (!Number.isFinite(requestedAtMs) || !Number.isFinite(nowMs)
    || requestedAtMs > nowMs + RESUME_CLOCK_SKEW_MS
    || requestedAtMs < nowMs - RESUME_MAX_AGE_MS) {
    throw new ControlPlaneRequestError(401, "resume_expired", "Resume proof is outside the control-plane time window.");
  }
}

function withoutServerSignature(grant: LingServerEnrollmentGrantV1): Omit<LingServerEnrollmentGrantV1, "serverSignature"> {
  const { serverSignature: _signature, ...unsigned } = grant;
  return unsigned;
}

function withoutPeerSignature<T extends { readonly peerSignature: string }>(value: T): Omit<T, "peerSignature"> {
  const { peerSignature: _signature, ...unsigned } = value;
  return unsigned;
}

function sendFramePage<T>(
  socket: WebSocket, type: "signaling_page" | "relay_page", page: { readonly frames: readonly T[]; readonly hasMore: boolean },
  cursorKey: "nextSequence" | "nextServerSequence", sequence: (frame: T) => number,
): void {
  let bytes = Buffer.byteLength(JSON.stringify({ type, page: { ...page, frames: [] } }));
  for (const [index, frame] of page.frames.entries()) {
    bytes += Buffer.byteLength(JSON.stringify(frame)) + (index === 0 ? 0 : 1);
    if (bytes > MAX_WEBSOCKET_FRAME_BYTES) {
      if (index === 0) throw new ControlPlaneRequestError(413, "frame_too_large", "Frame exceeds the control channel byte limit.");
      sendJson(socket, {
        type, page: { ...page, frames: page.frames.slice(0, index), [cursorKey]: sequence(page.frames[index - 1]!), hasMore: true },
      });
      return;
    }
  }
  sendJson(socket, { type, page });
}

function sendJson(webSocket: WebSocket, body: unknown): void {
  if (webSocket.readyState === webSocket.OPEN) webSocket.send(JSON.stringify(body));
}
