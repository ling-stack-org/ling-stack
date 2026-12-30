import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

import {
  InMemoryLingServerRelayStore,
  LingServerRelayError,
  LingServerRelayManager,
} from "../dist/ling-server-relay.js";
import { SqliteLingServerRelayStore } from "../dist/storage/sqlite/ling-server-relay-store.js";

const now = { value: "2026-11-30T12:00:00.000Z" };
const createManager = () => new LingServerRelayManager({
  serverId: "server-1",
  now: () => now.value,
  relayIdFactory: () => "relay-1",
  authorizer: {
    authorizePeer(peerId, epoch) {
      if ((peerId === "pc-1" && epoch !== 1) || (peerId === "mobile-1" && epoch !== 2)) throw new LingServerRelayError("peer_epoch_mismatch", "stale peer");
    },
    authorizeRoute(routeId, peerId, epoch) {
      if (routeId !== "route-1" || peerId !== "pc-1" || epoch !== 1) throw new LingServerRelayError("route_mismatch", "route is not active");
    },
  },
});

test("relay manager forwards opaque frames with sender and server sequence fences", () => {
  const manager = createManager();
  const channel = manager.openChannel({
    serverId: "server-1", routeId: "route-1", initiatorPeerId: "pc-1", initiatorPeerEpoch: 1,
    responderPeerId: "mobile-1", responderPeerEpoch: 2, ttlMs: 60_000,
  });
  assert.equal(channel.relayId, "relay-1");
  const first = manager.sendFrame({
    relayId: channel.relayId, serverId: "server-1", routeId: "route-1", fromPeerId: "pc-1", fromPeerEpoch: 1,
    toPeerId: "mobile-1", senderSequence: 1, nonce: "n1", payloadBase64Url: "AQID",
  });
  assert.equal(first.serverSequence, 1);
  assert.equal(manager.sendFrame({
    relayId: channel.relayId, serverId: "server-1", routeId: "route-1", fromPeerId: "pc-1", fromPeerEpoch: 1,
    toPeerId: "mobile-1", senderSequence: 1, nonce: "n1", payloadBase64Url: "AQID",
  }), first);
  const second = manager.sendFrame({
    relayId: channel.relayId, serverId: "server-1", routeId: "route-1", fromPeerId: "mobile-1", fromPeerEpoch: 2,
    toPeerId: "pc-1", senderSequence: 1, nonce: "n2", payloadBase64Url: "BAUG",
  });
  assert.equal(second.serverSequence, 2);
  assert.deepEqual(manager.readFrames(channel.relayId, 0, 10).frames.map(frame => frame.payloadBase64Url), ["AQID", "BAUG"]);
});

test("relay manager rejects replay conflicts, sequence gaps and stale route or peer epochs", () => {
  const manager = createManager();
  const channel = manager.openChannel({
    serverId: "server-1", routeId: "route-1", initiatorPeerId: "pc-1", initiatorPeerEpoch: 1,
    responderPeerId: "mobile-1", responderPeerEpoch: 2, ttlMs: 60_000,
  });
  manager.sendFrame({
    relayId: channel.relayId, serverId: "server-1", routeId: "route-1", fromPeerId: "pc-1", fromPeerEpoch: 1,
    toPeerId: "mobile-1", senderSequence: 1, nonce: "n1", payloadBase64Url: "AQID",
  });
  assert.throws(() => manager.sendFrame({
    relayId: channel.relayId, serverId: "server-1", routeId: "route-1", fromPeerId: "pc-1", fromPeerEpoch: 1,
    toPeerId: "mobile-1", senderSequence: 2, nonce: "n1", payloadBase64Url: "BAUG",
  }), (error: unknown) => error instanceof LingServerRelayError && error.code === "replay_conflict");
  assert.throws(() => manager.sendFrame({
    relayId: channel.relayId, serverId: "server-1", routeId: "route-1", fromPeerId: "pc-1", fromPeerEpoch: 1,
    toPeerId: "mobile-1", senderSequence: 3, nonce: "n3", payloadBase64Url: "AQID",
  }), (error: unknown) => error instanceof LingServerRelayError && error.code === "sequence_conflict");
  assert.throws(() => manager.sendFrame({
    relayId: channel.relayId, serverId: "server-1", routeId: "route-1", fromPeerId: "mobile-1", fromPeerEpoch: 3,
    toPeerId: "pc-1", senderSequence: 1, nonce: "n4", payloadBase64Url: "AQID",
  }), (error: unknown) => error instanceof LingServerRelayError && error.code === "peer_epoch_mismatch");
});

test("relay manager expires channels and fences further reads and sends", () => {
  const store = new InMemoryLingServerRelayStore();
  const manager = new LingServerRelayManager({
    serverId: "server-1", store, now: () => now.value, relayIdFactory: () => "relay-expire",
  });
  const channel = manager.openChannel({
    serverId: "server-1", routeId: "route-1", initiatorPeerId: "pc-1", initiatorPeerEpoch: 1,
    responderPeerId: "mobile-1", responderPeerEpoch: 2, ttlMs: 1,
  });
  now.value = "2026-11-30T12:00:00.002Z";
  assert.equal(manager.expireChannels(), 1);
  assert.throws(() => manager.readFrames(channel.relayId), (error: unknown) => error instanceof LingServerRelayError && error.code === "channel_expired");
});

test("relay manager closes every open channel involving a revoked peer", () => {
  const manager = createManager();
  const first = manager.openChannel({
    serverId: "server-1", routeId: "route-1", initiatorPeerId: "pc-1", initiatorPeerEpoch: 1,
    responderPeerId: "mobile-1", responderPeerEpoch: 2, ttlMs: 60_000,
  });
  const second = manager.openChannel({
    serverId: "server-1", routeId: "route-1", relayId: "relay-2", initiatorPeerId: "pc-1", initiatorPeerEpoch: 1,
    responderPeerId: "mobile-1", responderPeerEpoch: 2, ttlMs: 60_000,
  });
  const closed = manager.closeChannelsForPeer("mobile-1");
  assert.deepEqual(closed.map(channel => channel.relayId), [first.relayId, second.relayId]);
  assert.ok(closed.every(channel => channel.state === "closed"));
  assert.ok(closed.every(channel => channel.revision === 2));
  assert.throws(() => manager.readFrames(first.relayId), (error: unknown) => error instanceof LingServerRelayError && error.code === "channel_missing");
});

test("sqlite relay store preserves channels and opaque frames across manager recreation", () => {
  const database = new DatabaseSync(":memory:");
  const firstStore = new SqliteLingServerRelayStore({ database });
  const first = new LingServerRelayManager({ serverId: "server-1", store: firstStore, relayIdFactory: () => "relay-persisted" });
  const channel = first.openChannel({
    serverId: "server-1", routeId: "route-1", initiatorPeerId: "pc-1", initiatorPeerEpoch: 1,
    responderPeerId: "mobile-1", responderPeerEpoch: 2, ttlMs: 60_000,
  });
  const frame = first.sendFrame({
    relayId: channel.relayId, serverId: "server-1", routeId: "route-1", fromPeerId: "pc-1", fromPeerEpoch: 1,
    toPeerId: "mobile-1", senderSequence: 1, nonce: "persisted-nonce", payloadBase64Url: "AQID",
  });

  const reopened = new LingServerRelayManager({
    serverId: "server-1", store: new SqliteLingServerRelayStore({ database }),
  });
  assert.deepEqual(reopened.getChannel(channel.relayId), { ...channel, revision: 2, lastServerSequence: 1, lastInitiatorSequence: 1 });
  assert.deepEqual(reopened.readFrames(channel.relayId, 0, 10).frames, [frame]);
  assert.equal(reopened.sendFrame({
    relayId: channel.relayId, serverId: "server-1", routeId: "route-1", fromPeerId: "mobile-1", fromPeerEpoch: 2,
    toPeerId: "pc-1", senderSequence: 1, nonce: "persisted-response", payloadBase64Url: "BAUG",
  }).serverSequence, 2);
  database.close();
});
