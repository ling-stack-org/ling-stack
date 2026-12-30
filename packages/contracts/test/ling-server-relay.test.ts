import assert from "node:assert/strict";
import test from "node:test";

import {
  isLingServerRelayChannelV1,
  isLingServerRelayFramePageV1,
  isLingServerRelayFrameV1,
} from "../src/ling-server-relay.ts";

const channel = {
  schemaVersion: "1.0" as const,
  relayId: "relay-1",
  serverId: "server-1",
  routeId: "route-1",
  initiatorPeerId: "pc-1",
  initiatorPeerEpoch: 1,
  responderPeerId: "mobile-1",
  responderPeerEpoch: 2,
  state: "open" as const,
  createdAt: "2026-11-30T12:00:00.000Z",
  expiresAt: "2026-11-30T12:05:00.000Z",
  revision: 1,
  lastServerSequence: 0,
  lastInitiatorSequence: 0,
  lastResponderSequence: 0,
};

const frame = {
  schemaVersion: "1.0" as const,
  relayId: "relay-1",
  serverId: "server-1",
  routeId: "route-1",
  fromPeerId: "pc-1",
  fromPeerEpoch: 1,
  toPeerId: "mobile-1",
  senderSequence: 1,
  serverSequence: 1,
  nonce: "nonce-1",
  sentAt: "2026-11-30T12:00:01.000Z",
  payloadBase64Url: "AQID-_8",
};

test("relay contracts accept an opaque channel, frame and page", () => {
  assert.equal(isLingServerRelayChannelV1(channel), true);
  assert.equal(isLingServerRelayFrameV1(frame), true);
  assert.equal(isLingServerRelayFramePageV1({
    relayId: channel.relayId,
    frames: [frame],
    nextServerSequence: 1,
    hasMore: false,
  }), true);
});

test("relay contracts reject malformed payloads and cross-peer channel state", () => {
  assert.equal(isLingServerRelayFrameV1({ ...frame, payloadBase64Url: "not base64!" }), false);
  assert.equal(isLingServerRelayFrameV1({ ...frame, serverSequence: 0 }), false);
  assert.equal(isLingServerRelayChannelV1({ ...channel, responderPeerId: channel.initiatorPeerId }), false);
  assert.equal(isLingServerRelayFramePageV1({
    relayId: channel.relayId,
    frames: [{ ...frame, unexpected: true }],
    nextServerSequence: 1,
    hasMore: false,
  }), false);
});
