import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  InMemoryLingServerSignalingStore,
  LingServerSignalingError,
  LingServerSignalingManager,
  type LingServerSignalingStoreV1,
} from "../dist/ling-server-signaling.js";
import { SqliteLingServerSignalingStore } from "../dist/storage/sqlite/ling-server-signaling-store.js";

const serverId = "server-1";

function fixture(store: LingServerSignalingStoreV1 = new InMemoryLingServerSignalingStore()) {
  let now = "2026-11-30T12:00:00.000Z";
  const manager = new LingServerSignalingManager({ serverId, store, now: () => now, sessionIdFactory: () => "signal-1" });
  const session = manager.createSession({
    sessionId: "signal-1", serverId, routeId: "route-1", initiatorPeerId: "mobile", initiatorPeerEpoch: 2,
    responderPeerId: "pc", responderPeerEpoch: 3, ttlMs: 60_000,
  });
  return { manager, session, setNow: (value: string) => { now = value; } };
}

test("signaling manager binds offer/answer to peer epochs and deduplicates frame nonces", () => {
  const f = fixture();
  const offerInput = {
    sessionId: f.session.sessionId, serverId, fromPeerId: "mobile", fromPeerEpoch: 2, toPeerId: "pc", nonce: "offer-1",
    kind: "offer" as const, payload: { type: "offer" as const, sdp: "v=0\r\n" },
  };
  const offer = f.manager.publishFrame(offerInput);
  assert.equal(offer.sequence, 1);
  assert.equal(f.manager.getSession("signal-1")?.state, "answer_pending");
  assert.deepEqual(f.manager.publishFrame({ ...offerInput }), offer);
  assert.throws(() => f.manager.publishFrame({ ...offerInput, payload: { type: "offer", sdp: "v=0\r\nv=1\r\n" } }), (error: unknown) => error instanceof LingServerSignalingError && error.code === "replay_conflict");
  assert.throws(() => f.manager.publishFrame({ ...offerInput, nonce: "offer-2", fromPeerEpoch: 1 }), (error: unknown) => error instanceof LingServerSignalingError && error.code === "peer_epoch_mismatch");

  const answer = f.manager.publishFrame({
    sessionId: f.session.sessionId, serverId, fromPeerId: "pc", fromPeerEpoch: 3, toPeerId: "mobile", nonce: "answer-1",
    kind: "answer", payload: { type: "answer", sdp: "v=0\r\n" },
  });
  assert.equal(answer.sequence, 2);
  assert.equal(f.manager.getSession("signal-1")?.state, "connected");
  assert.equal(f.manager.readFrames("signal-1").frames.length, 2);
});

test("signaling manager fences state transitions, expiry and stale presence", () => {
  const f = fixture();
  assert.throws(() => f.manager.publishFrame({
    sessionId: f.session.sessionId, serverId, fromPeerId: "pc", fromPeerEpoch: 3, toPeerId: "mobile", nonce: "answer-before-offer",
    kind: "answer", payload: { type: "answer", sdp: "v=0\r\n" },
  }), (error: unknown) => error instanceof LingServerSignalingError && error.code === "invalid_state");
  const presence = f.manager.updatePresence({ serverId, peerId: "mobile", peerEpoch: 2, state: "online", ttlMs: 30_000, connectionCount: 1 });
  assert.equal(presence.revision, 1);
  assert.throws(() => f.manager.updatePresence({ serverId, peerId: "mobile", peerEpoch: 2, state: "online", ttlMs: 30_000, connectionCount: 1, observedAt: "2026-11-30T11:59:00.000Z" }), (error: unknown) => error instanceof LingServerSignalingError && error.code === "presence_stale");
  f.setNow("2026-11-30T12:02:00.000Z");
  assert.throws(() => f.manager.publishFrame({
    sessionId: f.session.sessionId, serverId, fromPeerId: "mobile", fromPeerEpoch: 2, toPeerId: "pc", nonce: "late",
    kind: "offer", payload: { type: "offer", sdp: "v=0\r\n" },
  }), (error: unknown) => error instanceof LingServerSignalingError && error.code === "session_expired");
  assert.equal(f.manager.getSession("signal-1")?.state, "expired");
  assert.equal(f.manager.getPresence("mobile")?.state, "offline");
});

test("signaling manager closes every active session involving a revoked peer", () => {
  const f = fixture();
  const second = f.manager.createSession({
    sessionId: "signal-2", serverId, routeId: "route-2", initiatorPeerId: "other", initiatorPeerEpoch: 1,
    responderPeerId: "mobile", responderPeerEpoch: 2, ttlMs: 60_000,
  });
  const closed = f.manager.closeSessionsForPeer("mobile");
  assert.deepEqual(closed.map(session => session.sessionId), [f.session.sessionId, second.sessionId]);
  assert.ok(closed.every(session => session.state === "closed"));
  assert.ok(closed.every(session => session.revision === 2));
  assert.deepEqual(f.manager.closeSessionsForPeer("mobile"), []);
});

test("sqlite signaling store reopens sessions, frames and presence", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-server-signaling-"));
  const databasePath = join(directory, "signaling.sqlite");
  try {
    const firstStore = new SqliteLingServerSignalingStore({ databasePath });
    const first = fixture(firstStore);
    const frame = first.manager.publishFrame({
      sessionId: first.session.sessionId, serverId, fromPeerId: "mobile", fromPeerEpoch: 2, toPeerId: "pc", nonce: "offer-durable",
      kind: "offer", payload: { type: "offer", sdp: "v=0\r\n" },
    });
    first.manager.updatePresence({ serverId, peerId: "pc", peerEpoch: 3, state: "online", ttlMs: 30_000, connectionCount: 1 });
    firstStore.close();

    const secondStore = new SqliteLingServerSignalingStore({ databasePath });
    const second = new LingServerSignalingManager({ serverId, store: secondStore, now: () => "2026-11-30T12:00:01.000Z" });
    assert.equal(second.getSession("signal-1")?.lastSequence, 1);
    assert.deepEqual(second.readFrames("signal-1").frames[0], frame);
    assert.equal(second.getPresence("pc")?.state, "online");
    assert.deepEqual(second.publishFrame({
      sessionId: "signal-1", serverId, fromPeerId: "mobile", fromPeerEpoch: 2, toPeerId: "pc", nonce: "offer-durable",
      kind: "offer", payload: { type: "offer", sdp: "v=0\r\n" },
    }), frame);
    secondStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
