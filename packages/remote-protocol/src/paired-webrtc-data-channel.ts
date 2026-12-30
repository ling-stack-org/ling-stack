import {
  isLingServerSignalingSessionV1,
  type LingServerIdentityV1,
  type LingServerPeerEnrollmentV1,
  type LingServerRouteLeaseV1,
  type LingServerSignalingFrameV1,
  type LingServerSignalingSessionV1,
} from "@ling-stack/contracts";
import { canonicalizeJson, domainSeparatedCanonicalBytes, encodeBase64Url } from "./canonical.js";
import type { LingServerControlClientV1, LingServerPeerCryptoV1 } from "./ling-server-control-client.js";
import type { PcMobilePairAuthorityV1 } from "./pc-mobile-pair-authority.js";
import { lingServerPeerEnrollmentSigningBytes, lingServerRouteLeaseSigningBytes, verifyLingServerEs256 } from "./server-connectivity-signing.js";
import { sha256 } from "./sha256.js";
import { validateReceiptSharingConfiguration } from "./validation/owner-receipt.js";
import { validateLingServerRouteLeaseV1 } from "./validation/server-connectivity.js";

import {
  directWebRtcRouteMetadataDigestV1, turnWebRtcRouteMetadataDigestV1,
  GATEWAY_WEBRTC_LABEL as channelLabel, GATEWAY_WEBRTC_PROTOCOL as protocol,
} from "./ling-server-ice.js";
type Description = { readonly type: "offer" | "answer"; readonly sdp: string };

export interface PairedWebRtcRouteV1 {
  readonly client: LingServerControlClientV1;
  readonly server: LingServerIdentityV1;
  readonly pcEnrollment: LingServerPeerEnrollmentV1;
  readonly mobileEnrollment: LingServerPeerEnrollmentV1;
  readonly lease: LingServerRouteLeaseV1;
  readonly session: LingServerSignalingSessionV1;
  readonly signal: AbortSignal;
  readonly stunUrls?: readonly string[];
  readonly turnUrls?: readonly string[];
  readonly createConnection: (configuration: RTCConfiguration) => RTCPeerConnection;
  /** Native bindings that map absent SCTP limits to unsigned -1 instead of null. */
  readonly dataChannelLimitSentinel?: 65535;
  readonly crypto?: LingServerPeerCryptoV1;
  /** Closes an auxiliary signaling transport owned by the route caller. */
  readonly onClose?: () => void;
}

function digest(sdp: string): string {
  return encodeBase64Url(sha256(new TextEncoder().encode(sdp)));
}

function validateDataDescription(description: Description): void {
  const lines = description.sdp.split(/\r?\n/);
  const media = lines.filter(line => line.startsWith("m="));
  if (media.length !== 1 || !/^m=application [0-9]+ UDP\/DTLS\/SCTP webrtc-datachannel$/.test(media[0]!)
    || !lines.some(line => /^a=fingerprint:sha-256 (?:[\dA-F]{2}:){31}[\dA-F]{2}$/i.test(line))) {
    throw new Error("Expected a single DTLS/SCTP data channel with its certificate fingerprint.");
  }
}

/** Opens the transport on which the caller must perform the Remote Gateway application handshake. */
export async function openPairedWebRtcDataChannelV1(options: PairedWebRtcRouteV1, pair: PcMobilePairAuthorityV1) {
  const { client, signal } = options;
  const { server, pcEnrollment: pc, mobileEnrollment: mobile } = validateReceiptSharingConfiguration({
    server: options.server, pcEnrollment: options.pcEnrollment, mobileEnrollment: options.mobileEnrollment,
  });
  const stunUrls = [...(options.stunUrls ?? [])];
  const turnUrls = [...(options.turnUrls ?? [])];
  if (stunUrls.length && turnUrls.length) throw new Error("Direct discovery and forced TURN use separate route leases.");
  const relayed = turnUrls.length > 0;
  const routeMetadataDigest = relayed ? turnWebRtcRouteMetadataDigestV1(turnUrls) : directWebRtcRouteMetadataDigestV1(stunUrls);
  const session = { ...options.session };
  const lease = validateLingServerRouteLeaseV1(options.lease, { maxClockSkewMs: 0 });
  const local = pair.role === "pc" ? pc : mobile;
  const remote = pair.role === "pc" ? mobile : pc;
  const initiator = session.initiatorPeerId === local.peerId;
  const first = initiator ? local : remote;
  const second = initiator ? remote : local;
  const initial = session.state === "awaiting_offer" && session.lastSequence === 0;
  const offered = !initiator && session.state === "answer_pending" && session.lastSequence === 1;
  if (!isLingServerSignalingSessionV1(session) || !(initial || offered)
    || session.serverId !== server.serverId || lease.serverId !== server.serverId || client.serverId !== server.serverId
    || client.peerId !== local.peerId || client.peerEpoch !== local.peerEpoch || (relayed ? lease.kind !== "turn_relay" : !["lan_direct", "cross_network_direct"].includes(lease.kind)) || lease.routeMetadataDigest !== routeMetadataDigest
    || session.routeId !== lease.routeId || first.peerId !== lease.peerId || first.peerEpoch !== lease.peerEpoch
    || session.initiatorPeerId !== first.peerId || session.initiatorPeerEpoch !== first.peerEpoch
    || session.responderPeerId !== second.peerId || session.responderPeerEpoch !== second.peerEpoch) {
    throw new Error("The WebRTC route differs from its enrolled peers or signaling session.");
  }
  const pairing = pair.read();
  if (!pairing || pairing.gatewayFingerprint !== pc.publicKeyFingerprint || pairing.deviceFingerprint !== mobile.publicKeyFingerprint) {
    throw new Error("WebRTC route keys differ from the active Gateway pairing.");
  }
  const binding = canonicalizeJson(pairing);
  const expiresAt = Math.min(Date.parse(lease.expiresAt), Date.parse(session.expiresAt));
  const check = () => {
    signal.throwIfAborted();
    pair.revocation?.throwIfAborted();
    const current = pair.read();
    if (!current || canonicalizeJson(current) !== binding || Date.now() >= expiresAt) throw new Error("The paired route is no longer current.");
  };
  const peerCrypto = options.crypto ?? {
    randomBytes: (length: number) => crypto.getRandomValues(new Uint8Array(length)),
    verify: verifyLingServerEs256,
  };
  check();
  const { serverSignature, ...unsignedLease } = lease;
  for (const { serverSignature: signature, ...enrollment } of [pc, mobile]) {
    if (!await peerCrypto.verify(server.publicKeyJwk, lingServerPeerEnrollmentSigningBytes(enrollment), signature)) {
      throw new Error("WebRTC peer enrollment signature is invalid.");
    }
  }
  if (!await peerCrypto.verify(server.publicKeyJwk, lingServerRouteLeaseSigningBytes(unsignedLease), serverSignature)) {
    throw new Error("WebRTC route lease signature is invalid.");
  }
  check();

  // ICE candidates are collected into the signed SDP. Each ICE generation uses a distinct route and session.
  const scope = {
    protocol, serverId: server.serverId, serverEpoch: server.identityEpoch, serverFingerprint: server.publicKeyFingerprint,
    pairing, route: unsignedLease, sessionId: session.sessionId, sessionExpiresAt: session.expiresAt,
    pc: [pc.peerId, pc.peerEpoch], mobile: [mobile.peerId, mobile.peerEpoch], initiator: first.peerId,
  };
  const transcript = (description: Description, nonce: string, sentAt: string, offerDigest: string | null) =>
    domainSeparatedCanonicalBytes("ling-paired-webrtc-description-v1", {
      ...scope, type: description.type, nonce, sentAt, offerDigest, sdpDigest: digest(description.sdp),
    });
  let configuration: RTCConfiguration = { iceServers: stunUrls.length ? [{ urls: stunUrls }] : [], iceTransportPolicy: "all" };
  if (relayed) {
    const grant = await client.requestTurnCredentials(session.sessionId, lease.routeId);
    check();
    if (turnWebRtcRouteMetadataDigestV1(grant.urls) !== routeMetadataDigest
      || grant.expiresAtMs > expiresAt || grant.expiresAtMs <= Date.now()) {
      throw new Error("TURN endpoint credentials differ from the selected route.");
    }
    configuration = { iceServers: [{ urls: [...grant.urls], username: grant.username, credential: grant.credential }], iceTransportPolicy: "relay" };
  }
  const connection = options.createConnection(configuration);
  const until = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const close = () => {
    if (until.signal.aborted) return;
    clearTimeout(timer);
    signal.removeEventListener("abort", close);
    pair.revocation?.removeEventListener("abort", close);
    until.abort(new Error("WebRTC route closed or expired."));
    connection.close();
    options.onClose?.();
  };
  timer = setTimeout(close, Math.max(0, expiresAt - Date.now()));
  signal.addEventListener("abort", close, { once: true });
  pair.revocation?.addEventListener("abort", close, { once: true });
  const negotiation = async () => {
    let channel: RTCDataChannel | undefined;
    const channelOptions = { ordered: true, protocol };
    if (initiator) channel = connection.createDataChannel(channelLabel, channelOptions);
    else connection.ondatachannel = event => {
      const incoming = event.channel;
      const reliable = (incoming.maxPacketLifeTime === null && incoming.maxRetransmits === null)
        || (options.dataChannelLimitSentinel === 65535
          && incoming.maxPacketLifeTime === 65535 && incoming.maxRetransmits === 65535);
      if (channel || incoming.label !== channelLabel || incoming.protocol !== protocol || !incoming.ordered
        || !reliable) {
        incoming.close();
        close();
        return;
      }
      channel = incoming;
    };
    const current = () => { until.signal.throwIfAborted(); check(); };
    const poll = async () => {
      current();
      if (connection.connectionState === "failed" || connection.connectionState === "closed") throw new Error("WebRTC connection failed.");
      await new Promise<void>(resolve => setTimeout(resolve, 40));
      current();
    };
    async function publish(type: Description["type"], offerDigest: string | null) {
      current();
      const generated = type === "offer" ? await connection.createOffer() : await connection.createAnswer();
      current();
      await connection.setLocalDescription(generated);
      while (connection.iceGatheringState !== "complete") await poll();
      const description = connection.localDescription;
      if (!description || description.type !== type) throw new Error("WebRTC local description is unavailable.");
      const data = { type, sdp: description.sdp };
      validateDataDescription(data);
      const entropy = await peerCrypto.randomBytes(32);
      if (entropy.length !== 32) throw new Error("Invalid WebRTC nonce source.");
      const nonce = encodeBase64Url(entropy);
      const sentAt = new Date().toISOString();
      current();
      const peerSignature = await pair.sign(transcript(data, nonce, sentAt, offerDigest));
      current();
      const frame = await client.sendSignalingFrame({ sessionId: session.sessionId, toPeerId: remote.peerId, nonce, sentAt,
        kind: type, payload: { ...data, peerSignature } });
      if (frame.sequence !== (type === "offer" ? 1 : 2) || frame.sentAt !== sentAt) throw new Error("Unexpected WebRTC signaling acknowledgement.");
      return digest(data.sdp);
    }
    async function receive(type: Description["type"], offerDigest: string | null) {
      const expected = type === "offer" ? 1 : 2;
      let frame: LingServerSignalingFrameV1 | undefined;
      while (!frame) {
        current();
        const page = await client.pollSignaling(session.sessionId, expected - 1, 1);
        frame = page.frames[0];
        if (!frame) await poll();
      }
      current();
      const data = frame.payload;
      if (frame.sequence !== expected || frame.fromPeerId !== remote.peerId || frame.fromPeerEpoch !== remote.peerEpoch
        || frame.toPeerId !== local.peerId || data.type !== type || !data.peerSignature) {
        throw new Error("Expected a signed description from the selected WebRTC peer.");
      }
      validateDataDescription(data);
      if (!await pair.verifyPeer(transcript(data, frame.nonce, frame.sentAt, offerDigest), data.peerSignature)) {
        throw new Error("WebRTC peer description signature is invalid.");
      }
      current();
      await connection.setRemoteDescription({ type, sdp: data.sdp });
      return digest(data.sdp);
    }
    const offerDigest = initiator ? await publish("offer", null) : await receive("offer", null);
    const answerDigest = initiator ? await receive("answer", offerDigest) : await publish("answer", offerDigest);
    const routeBinding = encodeBase64Url(sha256(domainSeparatedCanonicalBytes("ling-webrtc-gateway-route-v1", {
      ...scope, offerDigest, answerDigest,
    })));
    while (channel?.readyState !== "open") await poll();
    current();
    channel.addEventListener("close", close, { once: true });
    return { channel, routeBinding, close };
  };
  try {
    return await Promise.race([negotiation(), new Promise<never>((_, reject) => {
      until.signal.addEventListener("abort", () => reject(until.signal.reason), { once: true });
    })]);
  } catch (error) {
    close();
    throw error;
  }
}
