import { EventEmitter } from "node:events";
import { REMOTE_PROTOCOL_LIMITS, type RemoteAuthChallengeV1 } from "@ling-stack/contracts";
import type { openPairedWebRtcDataChannelV1 } from "@ling-stack/remote-protocol";
import type { AuthenticatedRemoteSession, RemotePairingAuthService } from "./pairing-auth-service.js";
import type { RemoteGatewaySessionSocket } from "./session.js";

type DirectRoute = Awaited<ReturnType<typeof openPairedWebRtcDataChannelV1>>;

class GatewayDataSocket extends EventEmitter implements RemoteGatewaySessionSocket {
  constructor(private readonly route: DirectRoute) {
    super();
    const channel = route.channel;
    channel.addEventListener("message", event => {
      if (typeof event.data !== "string" || event.data.length > REMOTE_PROTOCOL_LIMITS.maxFrameBytes
        || Buffer.byteLength(event.data) > REMOTE_PROTOCOL_LIMITS.maxFrameBytes) {
        this.close();
        return;
      }
      this.emit("message", event.data, false);
    });
    channel.addEventListener("close", () => this.emit("close"), { once: true });
    channel.addEventListener("error", () => this.close(), { once: true });
  }

  get readyState() { return this.route.channel.readyState === "open" ? 1 : 3; }
  get bufferedAmount() { return this.route.channel.bufferedAmount; }
  send(data: string) { this.route.channel.send(data); }
  close() { this.route.close(); }
}

function isHello(message: Record<string, unknown>, binding: string): message is {
  type: "session.challenge"; deviceId: string; routeBinding: string; features: string[];
} {
  return Object.keys(message).length === 4 && message.type === "session.challenge"
    && message.routeBinding === binding && typeof message.deviceId === "string" && message.deviceId.length <= 256
    && Array.isArray(message.features) && message.features.length <= 16
    && message.features.every(v => typeof v === "string" && v.length <= 128);
}

export async function authenticateWebRtcGateway(
  route: DirectRoute, auth: RemotePairingAuthService,
  activate: (socket: RemoteGatewaySessionSocket, session: AuthenticatedRemoteSession) => void,
): Promise<void> {
  const socket = new GatewayDataSocket(route);
  let challenge: RemoteAuthChallengeV1 | undefined;
  await new Promise<void>((resolve, reject) => {
    let pending = true;
    let verifying = false;
    const timer = setTimeout(() => fail(new Error("WebRTC Gateway authentication timed out.")), 10_000);
    timer.unref();
    function cleanup() {
      pending = false;
      clearTimeout(timer);
      socket.off("message", received);
      socket.off("close", closed);
    }
    function fail(error: unknown) {
      if (!pending) return;
      cleanup();
      route.close();
      reject(error);
    }
    function closed() { fail(new Error("The WebRTC route closed during Gateway authentication.")); }
    async function authenticate(data: string) {
      const message: unknown = JSON.parse(data);
      if (typeof message !== "object" || !message || Array.isArray(message)) throw new Error("Invalid WebRTC Gateway authentication frame.");
      const fields = message as Record<string, unknown>;
      if (verifying) throw new Error("Unexpected frame during WebRTC proof verification.");
      if (isHello(fields, route.routeBinding)) {
        // Ordered hello retries can precede the proof while one endpoint is still opening its channel.
        if (!challenge) {
          challenge = auth.createAuthChallenge(fields.deviceId, fields.features, route.routeBinding);
          socket.send(JSON.stringify(challenge));
        }
        return;
      }
      if (!challenge || fields.challengeId !== challenge.challengeId) throw new Error("Expected proof for this WebRTC Gateway challenge.");
      verifying = true;
      const authenticated = await auth.verifyAuthProof(message, route.routeBinding);
      if (!pending || socket.readyState !== 1) return;
      activate(socket, authenticated);
      cleanup();
      resolve();
    }
    function received(data: string) { void authenticate(data).catch(fail); }
    socket.on("message", received);
    socket.on("close", closed);
    if (socket.readyState !== 1) closed();
  });
}
