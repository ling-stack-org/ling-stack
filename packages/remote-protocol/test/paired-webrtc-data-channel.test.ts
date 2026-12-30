import assert from "node:assert/strict";
import test from "node:test";
import {
  directWebRtcRouteMetadataDigestV1, GATEWAY_WEBRTC_LABEL, GATEWAY_WEBRTC_PROTOCOL,
  LingServerControlClientV1, openPairedWebRtcDataChannelV1,
  type PairedWebRtcRouteV1, type PcMobilePairAuthorityV1,
} from "../dist/index.js";
import { fixture } from "./canonical-signing-fixture.ts";

const sdp = "m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=fingerprint:sha-256 " + "AB:".repeat(31) + "AB\r\n";
const serverSignature = fixture.authProof.signatureBase64Url;
const nativeLimits = { maxPacketLifeTime: 65535, maxRetransmits: 65535 };

function responder(overrides: Partial<RTCDataChannel> = {}) {
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 30_000).toISOString();
  const signal = new AbortController();
  const counts = { close: 0, onClose: 0, incomingClosed: 0, appliedOffer: 0 };
  const channel = Object.assign(new EventTarget(), {
    label: GATEWAY_WEBRTC_LABEL, protocol: GATEWAY_WEBRTC_PROTOCOL, ordered: true,
    readyState: "open", maxPacketLifeTime: null, maxRetransmits: null,
    close() { counts.incomingClosed++; },
  }, overrides);
  const connection = {
    iceGatheringState: "complete", localDescription: { type: "answer", sdp },
    ondatachannel: undefined as ((event: { channel: typeof channel }) => void) | undefined,
    async setRemoteDescription() { counts.appliedOffer++; },
    async createAnswer() { return this.localDescription; },
    async setLocalDescription() { this.ondatachannel?.({ channel }); },
    close() { counts.close++; channel.dispatchEvent(new Event("close")); },
  };
  const server = {
    version: 1, serverId: "server", identityEpoch: 1, origin: "https://server.example", algorithm: "ES256",
    publicKeyJwk: fixture.gatewayIdentity.publicKeyJwk, publicKeyFingerprint: fixture.gatewayIdentity.fingerprint,
  } as const;
  const pcEnrollment = {
    version: 1, serverId: "server", peerId: "pc", peerEpoch: 2, peerKind: "pc", installationId: "pc-install",
    enrolledAt: now, serverIdentityEpoch: 1, serverSignature,
    publicKeyJwk: fixture.gatewayIdentity.publicKeyJwk, publicKeyFingerprint: fixture.gatewayIdentity.fingerprint,
  } as const;
  const mobileEnrollment = {
    ...pcEnrollment, peerKind: "mobile", peerId: "mobile", installationId: "mobile-install",
    publicKeyJwk: fixture.deviceIdentity.publicKeyJwk, publicKeyFingerprint: fixture.deviceIdentity.fingerprint,
  } as const;
  const pair: PcMobilePairAuthorityV1 = {
    role: "pc", read: () => ({
      gatewayOrigin: "https://gateway.example", gatewayId: "gateway", gatewayFingerprint: pcEnrollment.publicKeyFingerprint,
      deviceId: "phone", deviceEpoch: 1, deviceFingerprint: mobileEnrollment.publicKeyFingerprint,
    }),
    sign: async () => serverSignature, verifyPeer: async () => true,
  };
  const frame = { schemaVersion: "1.0", sessionId: "session", serverId: "server", fromPeerEpoch: 2 };
  const offer = { ...frame, fromPeerId: "mobile", toPeerId: "pc", sequence: 1, sentAt: now, nonce: "nonce",
    kind: "offer", payload: { type: "offer", sdp, peerSignature: serverSignature } };
  let response: unknown;
  const client = new LingServerControlClientV1({
    serverId: "server", peerId: "pc", peerEpoch: 2, peerKind: "pc", signer: pair,
    channel: {
      async send(message) {
        const { type, ...data } = message as Record<string, unknown>;
        response = type === "signaling_poll"
          ? { type: "signaling_page", page: { sessionId: frame.sessionId, frames: [offer], nextSequence: 1, hasMore: false } }
          : { type: "signaling_frame", frame: { ...frame, ...data, fromPeerId: "pc", sequence: 2 } };
      },
      async receive() { return response; },
      async close() {},
    },
  });
  const route: PairedWebRtcRouteV1 = {
    server, pcEnrollment, mobileEnrollment, client, signal: signal.signal,
    lease: { version: 1, serverId: "server", routeId: "route", kind: "lan_direct", peerId: "mobile", peerEpoch: 2,
      issuedAt: now, expiresAt, serverSignature, routeMetadataDigest: directWebRtcRouteMetadataDigestV1([]) },
    session: { schemaVersion: "1.0", serverId: "server", sessionId: "session", routeId: "route", initiatorPeerId: "mobile",
      initiatorPeerEpoch: 2, responderPeerId: "pc", responderPeerEpoch: 2, state: "answer_pending",
      lastSequence: 1, revision: 2, createdAt: now, lastActivityAt: now, expiresAt },
    crypto: { randomBytes: n => new Uint8Array(n), verify: async () => true },
    createConnection(configuration) {
      assert.deepEqual(configuration, { iceServers: [], iceTransportPolicy: "all" });
      return connection as unknown as RTCPeerConnection;
    },
    onClose: () => { counts.onClose++; },
  };
  return { route, pair, counts, channel, signal };
}

test("a LAN responder accepts the browser and opt-in native reliable encodings and closes each route once", async () => {
  for (const native of [false, true]) {
    const { route, pair, counts, signal, channel } = responder(native ? nativeLimits : {});
    const opened = await openPairedWebRtcDataChannelV1({ ...route, dataChannelLimitSentinel: native ? 65535 : undefined }, pair);
    assert.equal(opened.channel, channel);
    assert.match(opened.routeBinding, /^[A-Za-z0-9_-]{43}$/);
    if (native) signal.abort();
    else channel.dispatchEvent(new Event("close"));
    opened.close();
    signal.abort();
    assert.deepEqual(counts, { appliedOffer: 1, close: 1, onClose: 1, incomingClosed: 0 });
  }
});

test("only the selected reliable ordered Gateway channel can carry a session", async () => {
  for (const properties of [
    nativeLimits, { maxPacketLifeTime: 65535 }, { maxRetransmits: 65535 }, { ...nativeLimits, maxRetransmits: 0 },
    { ...nativeLimits, maxPacketLifeTime: 65534 }, { ordered: false }, { label: "another" }, { protocol: "" },
  ]) {
    const { route, pair, counts } = responder(properties);
    await assert.rejects(openPairedWebRtcDataChannelV1({
      ...route, dataChannelLimitSentinel: properties === nativeLimits ? undefined : 65535,
    }, pair), /route closed/);
    assert.deepEqual(counts, { appliedOffer: 1, close: 1, onClose: 1, incomingClosed: 1 });
  }
});

test("a rejected offer signature never reaches the native peer connection", async () => {
  const { route, pair, counts } = responder();
  await assert.rejects(openPairedWebRtcDataChannelV1({ ...route }, { ...pair, verifyPeer: async () => false }), /signature/);
  assert.deepEqual(counts, { appliedOffer: 0, close: 1, onClose: 1, incomingClosed: 0 });
});
