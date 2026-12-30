import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import {
  directWebRtcRouteMetadataDigestV1, lingServerPeerEnrollmentSigningBytes, turnWebRtcRouteMetadataDigestV1,
  validatePairedWebRtcProfileV1, verifyLingServerEs256,
  type LingServerControlClientV1, type PairedWebRtcRouteV1,
} from "@ling-stack/remote-protocol";
import { readPrivateDeviceFile } from "../device-support/private-device-file.js";
import type { RemotePairingAuthService } from "./pairing-auth-service.js";

type Config = ReturnType<typeof validatePairedWebRtcProfileV1>;
type Status = "stopped" | "waiting_for_pairing" | "configuration_error" | "connecting" | "listening" | "negotiating" | "retrying";
const require = createRequire(import.meta.url);

export function parsePairedWebRtcProfile(value: unknown): Config {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a paired WebRTC profile.");
  const fields = value as Record<string, unknown>;
  return validatePairedWebRtcProfileV1({ ...fields, stunUrls: fields.stunUrls === undefined ? [] : fields.stunUrls,
    turnUrls: fields.turnUrls === undefined ? [] : fields.turnUrls });
}

export function readPairedWebRtcProfile(path: string) {
  return parsePairedWebRtcProfile(JSON.parse(readPrivateDeviceFile(path, 64 * 1024)));
}

interface Listener {
  readonly lifetime: AbortController;
  readonly deviceId: string;
  readonly deviceEpoch: number;
  client?: LingServerControlClientV1;
}

export class PairedWebRtcResponder {
  private listener?: Listener;
  private state: Status = "stopped";
  private lastNegotiation?: "accepted" | "rejected" | "timed_out";
  private readonly createConnection: PairedWebRtcRouteV1["createConnection"];
  private readonly authorized: Promise<boolean>;
  private readonly directDigest: string;
  private readonly relayDigest?: string;
  private readonly config: Config;

  constructor(profile: unknown, private readonly auth: RemotePairingAuthService,
    private readonly accept: (options: PairedWebRtcRouteV1) => Promise<void>) {
    this.config = parsePairedWebRtcProfile(profile);
    const { server, pcEnrollment, mobileEnrollment, stunUrls, turnUrls } = this.config;
    this.directDigest = directWebRtcRouteMetadataDigestV1(stunUrls);
    if (turnUrls.length) this.relayDigest = turnWebRtcRouteMetadataDigestV1(turnUrls);
    const native = require("@roamhq/wrtc") as { RTCPeerConnection: new (configuration: RTCConfiguration) => RTCPeerConnection };
    this.createConnection = config => new native.RTCPeerConnection(config);
    this.authorized = Promise.all([pcEnrollment, mobileEnrollment].map(({ serverSignature, ...enrollment }) =>
      verifyLingServerEs256(server.publicKeyJwk, lingServerPeerEnrollmentSigningBytes(enrollment), serverSignature)
    )).then(signatures => signatures.every(Boolean));
  }

  status() { return { state: this.state, ...(this.lastNegotiation && { lastNegotiation: this.lastNegotiation }) }; }

  private currentPair() {
    const state = this.auth.state(), device = state.pairedDevice;
    if (!state.enabled || !device || this.auth.identity.publicKeyFingerprint !== this.config.pcEnrollment.publicKeyFingerprint
      || device.publicKeyFingerprint !== this.config.mobileEnrollment.publicKeyFingerprint || state.deviceEpoch !== device.deviceEpoch) return undefined;
    return device;
  }

  async profile(deviceId: string, deviceEpoch: number) {
    if (!await this.authorized) return undefined;
    const current = this.currentPair();
    if (current?.deviceId !== deviceId || current.deviceEpoch !== deviceEpoch) return undefined;
    return structuredClone(this.config);
  }

  refresh() {
    const pair = this.currentPair();
    if (pair && this.listener?.deviceId === pair.deviceId && this.listener.deviceEpoch === pair.deviceEpoch) return;
    this.stop();
    if (!pair) {
      this.state = "waiting_for_pairing";
      return;
    }
    const listener: Listener = { deviceId: pair.deviceId, deviceEpoch: pair.deviceEpoch, lifetime: new AbortController() };
    this.listener = listener;
    void this.run(listener).catch(() => {
      if (listener.lifetime.signal.aborted) return;
      this.stop();
      this.state = "configuration_error";
      process.emitWarning("Paired WebRTC listener could not continue.", { code: "LING_WEBRTC_LISTENER_FAILED" });
    });
  }

  stop() {
    const old = this.listener;
    this.listener = undefined;
    old?.lifetime.abort();
    if (old?.client) void old.client.close();
    this.state = "stopped";
    this.lastNegotiation = undefined;
  }

  private async run(listener: Listener) {
    const { server, pcEnrollment, mobileEnrollment, stunUrls, turnUrls } = this.config;
    const signal = listener.lifetime.signal;
    const valid = await this.authorized;
    if (signal.aborted) return;
    if (!valid) {
      this.state = "configuration_error";
      return;
    }
    let backoff = 500;
    const seen = new Map<string, number>();
    while (!signal.aborted) {
      this.state = "connecting";
      let client: LingServerControlClientV1 | undefined;
      try {
        client = await this.auth.connectOwnerReceiptControl({ pinnedIdentity: server, peerId: pcEnrollment.peerId,
          peerEpoch: pcEnrollment.peerEpoch, timeoutMs: 5000 });
        signal.throwIfAborted();
        listener.client = client;
        while (!signal.aborted) {
          this.state = "listening";
          const invitations = await client.listSignalingInvitations(mobileEnrollment.peerId, mobileEnrollment.peerEpoch);
          signal.throwIfAborted();
          backoff = 500;
          const now = Date.now();
          for (const [id, expires] of seen) if (expires <= now) seen.delete(id);
          for (const { session, lease } of invitations) {
            if (signal.aborted) return;
            const relayed = lease.kind === "turn_relay";
            const expected = relayed ? this.relayDigest : this.directDigest;
            if (session.state !== "answer_pending" || !expected || lease.routeMetadataDigest !== expected
              || seen.has(session.sessionId) || seen.size >= 256) continue;
            seen.set(session.sessionId, Math.min(Date.parse(lease.expiresAt), Date.parse(session.expiresAt)));
            this.state = "negotiating";
            const deadline = new AbortController();
            const timer = setTimeout(() => deadline.abort(), 20_000);
            timer.unref();
            try {
              await this.accept({ ...this.config, client, session, lease, signal: AbortSignal.any([signal, deadline.signal]),
                createConnection: this.createConnection, dataChannelLimitSentinel: 65535,
                stunUrls: relayed ? [] : stunUrls, turnUrls: relayed ? turnUrls : [] });
              this.lastNegotiation = "accepted";
            } catch {
              if (signal.aborted) return;
              this.lastNegotiation = deadline.signal.aborted ? "timed_out" : "rejected";
            } finally {
              clearTimeout(timer);
            }
          }
          await delay(500, undefined, { signal, ref: false });
        }
      } catch {
        if (signal.aborted) return;
        this.state = "retrying";
      } finally {
        listener.client = undefined;
        await client?.close();
      }
      await delay(backoff, undefined, { signal, ref: false });
      backoff = Math.min(15_000, backoff * 2);
    }
  }
}
