import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync, sign } from "node:crypto";
import type { LingServerResumeReceiptV1, LingServerResumeRequestV1, RemoteP256PublicJwkV1 } from "@ling-stack/contracts";

import {
  fingerprintPublicJwkSync,
  connectLingServerWebSocketV1,
  lingServerResumeReceiptSigningBytes,
  LingServerControlClientError,
  LingServerControlClientV1,
  type LingServerControlClientChannelV1,
} from "../dist/index.js";

class FakeChannel implements LingServerControlClientChannelV1 {
  readonly sent: unknown[] = [];
  private readonly responses: unknown[];
  constructor(responses: unknown[]) { this.responses = responses; }
  async send(message: unknown): Promise<void> { this.sent.push(message); }
  async receive(): Promise<unknown> { const response = this.responses.shift(); if (response === undefined) throw new Error("no fake response"); return response; }
  async close(): Promise<void> {}
}

const now = "2026-12-02T12:00:00.000Z";
const serverSignature = Buffer.alloc(64).toString("base64url");

for (const phase of ["before open", "opening", "resume"] as const) {
  test(`aborting a signaling client during ${phase} releases the socket without waiting for a timeout`, async () => {
    const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const jwk = keys.publicKey.export({ format: "jwk" }) as RemoteP256PublicJwkV1;
    const cancel = new AbortController();
    let opens = 0;
    let closes = 0;
    let sends = 0;
    if (phase === "before open") cancel.abort();
    const pending = connectLingServerWebSocketV1({
      pinnedIdentity: {
        version: 1, algorithm: "ES256", serverId: "server-1", origin: "https://control.example",
        publicKeyJwk: jwk, publicKeyFingerprint: fingerprintPublicJwkSync(jwk), identityEpoch: 1,
      },
      peerKind: "mobile", peerId: "mobile-1", peerEpoch: 1, signal: cancel.signal,
      signer: { async sign() { return serverSignature; } },
      createSocket() {
        opens++;
        const socket = Object.assign(new EventTarget(), {
          readyState: 1,
          send() { sends++; queueMicrotask(() => cancel.abort()); },
          close() { closes++; socket.dispatchEvent(new Event("close")); },
        });
        if (phase === "resume") queueMicrotask(() => socket.dispatchEvent(new Event("open")));
        return socket as unknown as WebSocket;
      },
    });
    if (phase === "opening") cancel.abort();
    await assert.rejects(pending, /abort|cancelled|channel failed/i);
    assert.equal(opens, phase === "before open" ? 0 : 1);
    assert.equal(closes, opens);
    assert.equal(sends, phase === "resume" ? 1 : 0);
  });
}

test("control client signs resume and validates signaling, presence, and relay responses", async () => {
  const channel = new FakeChannel([
    { type: "resume_receipt", receipt: { version: 1, serverId: "server-1", peerId: "pc-1", peerEpoch: 1, accepted: true, cursors: [], generatedAt: now, serverSignature } },
    { type: "signaling_session", session: { schemaVersion: "1.0", sessionId: "session-1", serverId: "server-1", routeId: "route-1", initiatorPeerId: "pc-1", initiatorPeerEpoch: 1, responderPeerId: "mobile-1", responderPeerEpoch: 1, state: "awaiting_offer", createdAt: now, expiresAt: "2026-12-02T12:05:00.000Z", revision: 1, lastSequence: 0, lastActivityAt: now } },
    { type: "presence", presence: { schemaVersion: "1.0", serverId: "server-1", peerId: "pc-1", peerEpoch: 1, state: "online", observedAt: now, expiresAt: "2026-12-02T12:01:00.000Z", connectionCount: 1, revision: 1 } },
    { type: "relay_channel", channel: { schemaVersion: "1.0", relayId: "relay-1", serverId: "server-1", routeId: "route-1", initiatorPeerId: "pc-1", initiatorPeerEpoch: 1, responderPeerId: "mobile-1", responderPeerEpoch: 1, state: "open", createdAt: now, expiresAt: "2026-12-02T12:05:00.000Z", revision: 1, lastServerSequence: 0, lastInitiatorSequence: 0, lastResponderSequence: 0 } },
    { type: "relay_page", page: { relayId: "relay-1", frames: [], nextServerSequence: 0, hasMore: false } },
  ]);
  const client = new LingServerControlClientV1({
    channel,
    serverId: "server-1",
    peerId: "pc-1",
    peerKind: "pc",
    peerEpoch: 1,
    signer: { async sign() { return "peer-signature"; } },
    now: () => now,
  });
  assert.equal((await client.resume()).accepted, true);
  assert.equal((await client.createSignalingSession({ routeId: "route-1", responderPeerId: "mobile-1", ttlMs: 60_000 })).sessionId, "session-1");
  assert.equal((await client.updatePresence({ state: "online", ttlMs: 60_000, connectionCount: 1 })).state, "online");
  assert.equal((await client.openRelay({ routeId: "route-1", responderPeerId: "mobile-1" })).relayId, "relay-1");
  assert.equal((await client.pollRelay("relay-1")).frames.length, 0);
  const resume = channel.sent[0] as { readonly type: string; readonly request: { readonly peerSignature: string } };
  assert.equal(resume.type, "resume");
  assert.equal(resume.request.peerSignature, "peer-signature");
  await client.close();
});

test("control client rejects an unexpected response type", async () => {
  const channel = new FakeChannel([{ type: "wrong" }]);
  const client = new LingServerControlClientV1({
    channel,
    serverId: "server-1",
    peerId: "pc-1",
    peerKind: "pc",
    peerEpoch: 1,
    signer: { async sign() { return "signature"; } },
    now: () => now,
  });
  await assert.rejects(() => client.resume(), (error: unknown) => error instanceof LingServerControlClientError && error.code === "invalid_response");
});

test("pinned resume requires a signed receipt for the current nonce, epoch and cursors", async (t) => {
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = keys.publicKey.export({ format: "jwk" }) as RemoteP256PublicJwkV1;
  const identity = {
    version: 1 as const, algorithm: "ES256" as const, serverId: "server-1", origin: "https://control.example",
    publicKeyJwk: jwk, publicKeyFingerprint: fingerprintPublicJwkSync(jwk), identityEpoch: 1,
  };
  const cases = ["current", "outdated", "missing", "different-epoch", "different-cursors"] as const;
  for (const kind of cases) {
    await t.test(kind, async () => {
      let request: LingServerResumeRequestV1;
      let previous: LingServerResumeReceiptV1 | undefined;
      let closed = false;
      const channel: LingServerControlClientChannelV1 = {
        async send(value) { request = (value as { request: LingServerResumeRequestV1 }).request; },
        async receive() {
          assert.equal(request.receiptBinding, "request_nonce");
          assert.equal(Buffer.from(request.requestNonce, "base64url").byteLength, 32);
          if (previous && kind === "outdated") return { type: "resume_receipt", receipt: previous };
          const unsigned: Omit<LingServerResumeReceiptV1, "serverSignature"> = {
            version: 1, serverId: identity.serverId, peerId: request.peerId, peerEpoch: kind === "different-epoch" ? 2 : 1,
            accepted: true, generatedAt: now, cursors: kind === "different-cursors" ? [] : request.cursors,
            ...(kind === "missing" ? {} : { requestNonce: request.requestNonce }),
          };
          previous = { ...unsigned, serverSignature: sign("sha256", lingServerResumeReceiptSigningBytes(unsigned),
            { key: keys.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url") };
          return { type: "resume_receipt", receipt: previous };
        },
        async close() { closed = true; },
      };
      const client = new LingServerControlClientV1({
        channel, pinnedIdentity: identity, serverId: identity.serverId, peerId: "pc-1", peerKind: "pc", peerEpoch: 1,
        signer: { async sign() { return serverSignature; } }, now: () => now,
      });
      const cursors = [{ streamId: "s1", snapshotId: "snap1", lastAckServerSeq: 5, hasMaterializedSnapshot: true as const }];
      if (kind === "current" || kind === "outdated") assert.equal((await client.resume(cursors)).accepted, true);
      if (kind !== "current") {
        await assert.rejects(client.resume(cursors), (error: unknown) =>
          error instanceof LingServerControlClientError && error.code === "invalid_response");
        assert.equal(closed, true);
      }
      await client.close();
    });
  }
});

test("control client rejects a relay page which skips unreturned frames", async () => {
  const channel = new FakeChannel([{ type: "relay_page", page: { relayId: "r", frames: [], nextServerSequence: 9, hasMore: false } }]);
  const client = new LingServerControlClientV1({
    channel, serverId: "server-1", peerId: "pc-1", peerKind: "pc", peerEpoch: 1, signer: { async sign() { return serverSignature; } },
  });
  await assert.rejects(client.pollRelay("r", 8), (error: unknown) =>
    error instanceof LingServerControlClientError && error.code === "invalid_response");
});

test("disconnect rejects the pending exchange and its queue without sending queued requests", async () => {
  let disconnect!: () => void;
  let receiving!: () => void;
  const started = new Promise<void>(resolve => { receiving = resolve; });
  let transmissions = 0;
  let closes = 0;
  const client = new LingServerControlClientV1({
    channel: {
      async send() { transmissions++; },
      async receive() {
        return new Promise((_resolve, reject) => {
          disconnect = () => reject(new Error("connection ended"));
          receiving();
        });
      },
      async close() { closes++; },
    },
    serverId: "server-1", peerId: "pc-1", peerKind: "pc", peerEpoch: 1, signer: { async sign() { return serverSignature; } },
  });
  const attempts = [client.pollRelay("r"), client.pollRelay("s")];
  const settled = Promise.allSettled(attempts);
  await started;
  disconnect();
  for (const result of await settled) {
    assert.equal(result.status, "rejected");
    assert.ok(result.reason instanceof LingServerControlClientError && result.reason.code === "closed");
  }
  assert.equal(transmissions, 1);
  assert.equal(closes, 1);
});
