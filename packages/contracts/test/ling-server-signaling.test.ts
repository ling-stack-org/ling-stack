import assert from "node:assert/strict";
import test from "node:test";

import {
  isLingServerSignalingFrameV1,
  isLingServerSignalingFramePageV1,
  isLingServerSignalingPresenceV1,
  isLingServerSignalingSessionV1,
} from "../dist/index.js";

const at = "2026-11-30T12:00:00.000Z";

const session = {
  schemaVersion: "1.0" as const,
  sessionId: "signal-1",
  serverId: "server-1",
  routeId: "route-1",
  initiatorPeerId: "peer-mobile",
  initiatorPeerEpoch: 2,
  responderPeerId: "peer-pc",
  responderPeerEpoch: 3,
  state: "awaiting_offer" as const,
  createdAt: at,
  expiresAt: "2026-11-30T12:01:00.000Z",
  revision: 1,
  lastSequence: 0,
  lastActivityAt: at,
};

test("Ling Server signaling validators accept bounded session, frame and presence records", () => {
  assert.equal(isLingServerSignalingSessionV1(session), true);
  assert.equal(isLingServerSignalingFrameV1({
    schemaVersion: "1.0",
    sessionId: session.sessionId,
    serverId: session.serverId,
    fromPeerId: session.initiatorPeerId,
    fromPeerEpoch: session.initiatorPeerEpoch,
    toPeerId: session.responderPeerId,
    sequence: 1,
    nonce: "nonce-1",
    sentAt: at,
    kind: "offer",
    payload: { type: "offer", sdp: "v=0\r\n" },
  }), true);
  assert.equal(isLingServerSignalingFrameV1({
    schemaVersion: "1.0",
    sessionId: session.sessionId,
    serverId: session.serverId,
    fromPeerId: session.initiatorPeerId,
    fromPeerEpoch: session.initiatorPeerEpoch,
    toPeerId: session.responderPeerId,
    sequence: 2,
    nonce: "nonce-2",
    sentAt: at,
    kind: "ice_candidate",
    payload: { type: "ice_candidate", candidate: "candidate:1 1 UDP 1 192.0.2.1 5000 typ host", sdpMLineIndex: 0 },
  }), true);
  assert.equal(isLingServerSignalingPresenceV1({
    schemaVersion: "1.0",
    serverId: session.serverId,
    peerId: session.initiatorPeerId,
    peerEpoch: session.initiatorPeerEpoch,
    state: "online",
    observedAt: at,
    expiresAt: "2026-11-30T12:00:30.000Z",
    connectionCount: 1,
    revision: 1,
  }), true);
  assert.equal(isLingServerSignalingFramePageV1({
    sessionId: session.sessionId,
    frames: [],
    nextSequence: 0,
    hasMore: false,
  }), true);
});

test("Ling Server signaling validators reject cross-peer and payload mismatches", () => {
  assert.equal(isLingServerSignalingSessionV1({ ...session, responderPeerId: session.initiatorPeerId }), false);
  assert.equal(isLingServerSignalingFrameV1({
    schemaVersion: "1.0",
    sessionId: session.sessionId,
    serverId: session.serverId,
    fromPeerId: session.initiatorPeerId,
    fromPeerEpoch: session.initiatorPeerEpoch,
    toPeerId: session.responderPeerId,
    sequence: 1,
    nonce: "nonce-1",
    sentAt: at,
    kind: "answer",
    payload: { type: "offer", sdp: "v=0\r\n" },
  }), false);
  assert.equal(isLingServerSignalingFrameV1({
    schemaVersion: "1.0",
    sessionId: session.sessionId,
    serverId: session.serverId,
    fromPeerId: session.initiatorPeerId,
    fromPeerEpoch: session.initiatorPeerEpoch,
    toPeerId: session.responderPeerId,
    sequence: 1,
    nonce: "nonce-1",
    sentAt: at,
    kind: "ice_candidate",
    payload: { type: "ice_candidate", candidate: "c", unexpected: true },
  }), false);
  assert.equal(isLingServerSignalingFramePageV1({
    sessionId: session.sessionId,
    frames: [{ bad: true }],
    nextSequence: 0,
    hasMore: false,
  }), false);
});
