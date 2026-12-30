import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import test from "node:test";
import { WebSocket } from "ws";
import { LingServerConnectivityManager, LingServerRelayAffinityV1, LingServerRelayError, LingServerRelayManager } from "@ling-stack/core";
import type { LingServerIdentityV1, LingServerResumeRequestV1, RemoteP256PublicJwkV1 } from "@ling-stack/contracts";
import {
  fingerprintPublicJwkSync,
  lingServerEnrollmentGrantSigningBytes,
  lingServerPeerEnrollmentSigningBytes,
  lingServerResumeRequestSigningBytes,
  lingServerRouteLeaseSigningBytes,
} from "@ling-stack/remote-protocol";
import { LingServerControlPlaneServer } from "../dist/features/ling-server/control-plane-server.js";

const now = "2026-11-30T12:00:00.000Z";

function createFixture(clock = () => now) {
  const serverKeys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const serverPublicKeyJwk = serverKeys.publicKey.export({ format: "jwk" }) as RemoteP256PublicJwkV1;
  const identity: LingServerIdentityV1 = {
    version: 1, serverId: "server-relay", origin: "https://relay.example", algorithm: "ES256",
    publicKeyJwk: serverPublicKeyJwk, publicKeyFingerprint: fingerprintPublicJwkSync(serverPublicKeyJwk), identityEpoch: 1,
  };
  const signServer = (kind: string, unsigned: Readonly<Record<string, unknown>>): string => {
    const bytes = kind === "peer_enrollment"
      ? lingServerPeerEnrollmentSigningBytes(unsigned as never)
      : kind === "route_lease"
        ? lingServerRouteLeaseSigningBytes(unsigned as never)
        : lingServerEnrollmentGrantSigningBytes(unsigned as never);
    return sign("sha256", bytes, { key: serverKeys.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
  };
  const manager = new LingServerConnectivityManager({
    identity, now: clock, signer: { sign: signServer }, relayCredentialIssuer: { issue: ({ routeId }) => `relay:${routeId}` },
  });
  const peers = ["pc-1", "mobile-1", "other-1"].map((peerId, index) => {
    const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const publicKeyJwk = keys.publicKey.export({ format: "jwk" }) as RemoteP256PublicJwkV1;
    const grantUnsigned = {
      version: 1 as const, grantId: `grant-${peerId}`, serverId: identity.serverId, installationId: `installation-${peerId}`,
      issuedAt: now, expiresAt: "2026-11-30T12:05:00.000Z", grantNonce: Buffer.alloc(32, index + 1).toString("base64url"),
    };
    const grant = {
      ...grantUnsigned,
      serverSignature: sign("sha256", lingServerEnrollmentGrantSigningBytes(grantUnsigned), { key: serverKeys.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url"),
    } as const;
    const proofUnsigned = {
      version: 1 as const, grantId: grant.grantId, serverId: identity.serverId, installationId: grant.installationId,
      peerId, peerKind: index === 0 ? "pc" as const : "mobile" as const, publicKeyJwk,
      publicKeyFingerprint: fingerprintPublicJwkSync(publicKeyJwk), requestedAt: now, requestNonce: Buffer.alloc(32, index + 3).toString("base64url"),
    };
    manager.enrollPeer({ grant, peerId, peerKind: proofUnsigned.peerKind, publicKeyJwk, publicKeyFingerprint: proofUnsigned.publicKeyFingerprint });
    return { peerId, keys, peerEpoch: 1, proofUnsigned };
  });
  const relay = new LingServerRelayManager({
    serverId: identity.serverId,
    now: clock,
    authorizer: {
      authorizePeer(peerId, epoch) {
        const peer = manager.getPeer(peerId);
        if (!peer || peer.peerEpoch !== epoch || manager.getRevocation(peerId)) throw new LingServerRelayError("peer_epoch_mismatch", "peer is not active");
      },
      authorizeRoute(routeId, peerId, epoch) {
        const route = manager.requireActiveRoute(routeId);
        if (route.kind !== "relay" || route.peerId !== peerId || route.peerEpoch !== epoch) throw new LingServerRelayError("route_mismatch", "route is not active");
      },
    },
  });
  return { manager, relay, peers, identity, serverKeys };
}

function nextMessage(socket: WebSocket): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for WebSocket message"));
    }, 3_000);
    const cleanup = () => {
      clearTimeout(timeout);
      socket.off("message", onMessage);
      socket.off("error", onError);
      socket.off("close", onClose);
    };
    const onMessage = (data: WebSocket.RawData, isBinary: boolean) => {
      cleanup();
      if (isBinary) { reject(new Error("expected text frame")); return; }
      resolve(JSON.parse(data.toString()) as Record<string, unknown>);
    };
    const onError = (error: Error) => { cleanup(); reject(error); };
    const onClose = () => { cleanup(); reject(new Error("WebSocket closed before message")); };
    socket.once("message", onMessage);
    socket.once("error", onError);
    socket.once("close", onClose);
  });
}

type ConnectPeer = Pick<ReturnType<typeof createFixture>["peers"][number], "peerId" | "keys" | "peerEpoch">;

async function connect(baseUrl: string, peer: ConnectPeer, nonce: string): Promise<WebSocket> {
  const socket = new WebSocket(`${baseUrl.replace("http:", "ws:")}/v1/control`);
  await new Promise<void>((resolve, reject) => { socket.once("open", resolve); socket.once("error", reject); });
  const requestUnsigned: Omit<LingServerResumeRequestV1, "peerSignature"> = {
    version: 1, serverId: "server-relay", peerId: peer.peerId, peerEpoch: peer.peerEpoch, cursors: [], requestedAt: now,
    requestNonce: Buffer.alloc(32, nonce === "pc-resume" ? 5 : 6).toString("base64url"),
  };
  const request: LingServerResumeRequestV1 = {
    ...requestUnsigned,
    peerSignature: sign("sha256", lingServerResumeRequestSigningBytes(requestUnsigned), { key: peer.keys.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url"),
  };
  socket.send(JSON.stringify({ type: "resume", request }));
  const response = await nextMessage(socket);
  assert.equal(response.type, "resume_receipt", JSON.stringify(response));
  return socket;
}

test("Ling Server control relay forwards opaque frames and fences route or epoch changes", async () => {
  const fixture = createFixture();
  const route = fixture.manager.issueRouteLease({ peerId: "pc-1", kind: "relay", routeMetadataDigest: Buffer.alloc(32, 3).toString("base64url"), ttlMs: 60_000 });
  const listener = new LingServerControlPlaneServer({ manager: fixture.manager, relay: fixture.relay, now: () => now });
  const address = await listener.listen();
  const baseUrl = `http://${address.host}:${address.port}`;
  const pc = await connect(baseUrl, fixture.peers[0]!, "pc-resume");
  const mobile = await connect(baseUrl, fixture.peers[1]!, "mobile-resume");
  const other = await connect(baseUrl, fixture.peers[2]!, "other-resume");
  try {
    pc.send(JSON.stringify({ type: "relay_open", routeId: route.routeId, responderPeerId: "mobile-1", ttlMs: 60_000 }));
    const channelMessage = await nextMessage(pc);
    assert.equal(channelMessage.type, "relay_channel");
    const invitation = await nextMessage(mobile);
    assert.equal(invitation.type, "relay_invitation");
    const relayId = (channelMessage.channel as { relayId: string }).relayId;
    pc.send(JSON.stringify({ type: "relay_send", relayId, toPeerId: "mobile-1", senderSequence: 1, nonce: "pc-1", payloadBase64Url: "AQID" }));
    const sent = await nextMessage(pc);
    const forwarded = await nextMessage(mobile);
    assert.equal(sent.type, "relay_sent");
    assert.equal(forwarded.type, "relay_frame");
    assert.equal((forwarded.frame as { payloadBase64Url: string }).payloadBase64Url, "AQID");
    mobile.send(JSON.stringify({ type: "relay_send", relayId, toPeerId: "pc-1", senderSequence: 1, nonce: "mobile-1", payloadBase64Url: "BAUG" }));
    assert.equal((await nextMessage(mobile)).type, "relay_sent");
    assert.equal((await nextMessage(pc)).type, "relay_frame");
    mobile.send(JSON.stringify({ type: "relay_poll", relayId, afterServerSequence: 0, limit: 10 }));
    const page = await nextMessage(mobile);
    assert.equal(page.type, "relay_page");
    assert.equal((page.page as { frames: readonly unknown[] }).frames.length, 2);
    const pcRevokedPromise = nextMessage(pc);
    const relayClosedPromise = nextMessage(mobile);
    const otherResponsePromise = nextMessage(other);
    other.send(JSON.stringify({
      type: "route_lease", peerId: "other-1", kind: "relay",
      routeMetadataDigest: Buffer.alloc(32, 7).toString("base64url"), ttlMs: 60_000,
    }));
    fixture.manager.revokePeer("pc-1", "operator_requested");
    const revoked = await pcRevokedPromise;
    assert.equal(revoked.type, "peer_revoked");
    assert.equal((revoked.revocation as { peerId: string }).peerId, "pc-1");
    const relayClosed = await relayClosedPromise;
    assert.equal(relayClosed.type, "relay_closed");
    assert.equal((relayClosed.channel as { state: string }).state, "closed");
    const otherResponse = await otherResponsePromise;
    assert.equal(otherResponse.type, "route_lease");
    assert.equal((otherResponse.lease as { peerId: string }).peerId, "other-1");
    mobile.send(JSON.stringify({ type: "relay_poll", relayId, afterServerSequence: 0, limit: 10 }));
    const rejected = await nextMessage(mobile);
    assert.equal(rejected.type, "error");
  } finally {
    pc.close();
    mobile.close();
    other.close();
    await listener.close();
  }
});

test("relay drain counts only this worker's live channels until the channel or route expires", async () => {
  let time = Date.parse(now);
  const clock = () => new Date(time).toISOString();
  const { manager, relay, identity, peers } = createFixture(clock);
  const { routeId } = manager.issueRouteLease({
    peerId: "pc-1", kind: "relay", routeMetadataDigest: Buffer.alloc(32, 3).toString("base64url"), ttlMs: 10_000,
  });
  const options = { serverId: identity.serverId, workerIds: ["worker-a", "worker-b"], now: clock };
  const owner = new LingServerRelayAffinityV1({ ...options, workerId: "worker-a" }).ownerFor(routeId);
  const relayAffinity = new LingServerRelayAffinityV1({ ...options, workerId: owner });
  const other = new LingServerRelayAffinityV1({ ...options, workerId: owner === "worker-a" ? "worker-b" : "worker-a" });
  const listener = new LingServerControlPlaneServer({ manager, relay, relayAffinity, now: clock });
  const address = await listener.listen();
  const pc = await connect(`http://${address.host}:${address.port}`, peers[0]!, "pc-resume");
  const open = (ttlMs: number) => {
    pc.send(JSON.stringify({ type: "relay_open", routeId, responderPeerId: "mobile-1", ttlMs }));
    return nextMessage(pc);
  };
  try {
    assert.equal((await open(1_000)).type, "relay_channel");
    assert.equal((await open(20_000)).type, "relay_channel");
    assert.equal(relayAffinity.beginDrain(30_000).activeRouteCount, 2);
    const rejected = await open(1_000);
    assert.equal(rejected.status, 409);
    assert.equal(rejected.error, "worker_draining");
    time += 1_000;
    assert.equal(relayAffinity.snapshot().activeRouteCount, 1);
    assert.equal(relay.expireChannels(), 1);
    assert.equal(relayAffinity.snapshot().activeRouteCount, 1);
  } finally {
    pc.close();
    await listener.close();
  }

  const restored = new LingServerRelayAffinityV1({ ...options, workerId: owner });
  for (const worker of [other, restored]) {
    const reopened = new LingServerControlPlaneServer({ manager, relay, relayAffinity: worker, now: clock });
    try {
      assert.equal(worker.snapshot().activeRouteCount, worker === other ? 0 : 1);
      if (worker === restored) {
        time += 9_000;
        assert.equal(worker.snapshot().activeRouteCount, 0);
      }
    } finally {
      await reopened.close();
    }
  }
});

test("relay drain blocks new relay leases and opens while preserving an active channel", async () => {
  const fixture = createFixture();
  const route = fixture.manager.issueRouteLease({
    peerId: "pc-1", kind: "relay", routeMetadataDigest: Buffer.alloc(32, 8).toString("base64url"), ttlMs: 60_000,
  });
  const relayAffinity = new LingServerRelayAffinityV1({ serverId: fixture.identity.serverId, workerId: "worker-a", workerIds: ["worker-a"] });
  const listener = new LingServerControlPlaneServer({ manager: fixture.manager, relay: fixture.relay, relayAffinity, now: () => now });
  const address = await listener.listen();
  const pc = await connect(`http://${address.host}:${address.port}`, fixture.peers[0]!, "pc-resume");
  const mobile = await connect(`http://${address.host}:${address.port}`, fixture.peers[1]!, "mobile-resume");
  try {
    const invitation = nextMessage(mobile);
    pc.send(JSON.stringify({ type: "relay_open", routeId: route.routeId, responderPeerId: "mobile-1", ttlMs: 60_000 }));
    const opened = await nextMessage(pc);
    assert.equal(opened.type, "relay_channel");
    const relayId = (opened.channel as { relayId: string }).relayId;
    assert.equal((await invitation).type, "relay_invitation");
    const drain = relayAffinity.beginDrain(5_000);
    assert.equal(drain.state, "draining");
    assert.equal(drain.activeRouteCount, 1);

    pc.send(JSON.stringify({ type: "route_lease", peerId: "pc-1", kind: "relay",
      routeMetadataDigest: Buffer.alloc(32, 9).toString("base64url"), ttlMs: 60_000 }));
    const leaseRejected = await nextMessage(pc);
    assert.equal(leaseRejected.type, "error");
    assert.equal(leaseRejected.status, 409);
    assert.equal(leaseRejected.error, "worker_draining");
    pc.send(JSON.stringify({ type: "route_lease", peerId: "pc-1", kind: "lan_direct",
      routeMetadataDigest: Buffer.alloc(32, 10).toString("base64url"), ttlMs: 60_000 }));
    assert.equal((await nextMessage(pc)).type, "route_lease");

    pc.send(JSON.stringify({ type: "relay_open", routeId: route.routeId, responderPeerId: "mobile-1", ttlMs: 60_000 }));
    const openRejected = await nextMessage(pc);
    assert.equal(openRejected.type, "error");
    assert.equal(openRejected.status, 409);
    assert.equal(openRejected.error, "worker_draining");

    const forwarded = nextMessage(mobile);
    pc.send(JSON.stringify({ type: "relay_send", relayId, toPeerId: "mobile-1", senderSequence: 1,
      nonce: "drain-frame", payloadBase64Url: "AQID" }));
    assert.equal((await nextMessage(pc)).type, "relay_sent");
    assert.equal((await forwarded).type, "relay_frame");
    mobile.send(JSON.stringify({ type: "relay_close", relayId }));
    assert.equal((await nextMessage(mobile)).type, "relay_closed");
    assert.equal(relayAffinity.snapshot().activeRouteCount, 0);
  } finally {
    pc.close();
    mobile.close();
    await listener.close();
  }
});

test("Ling Server control listener accepts the HTTPS/WSS server boundary", async () => {
  const fixture = createFixture();
  const listener = new LingServerControlPlaneServer({
    manager: fixture.manager,
    now: () => now,
    // The smoke test verifies HTTPS server construction and lifecycle. A real
    // deployment supplies its certificate and key through external secret storage.
    tls: { key: "", cert: "" },
  });
  assert.equal(typeof (listener.server as unknown as { setSecureContext?: unknown }).setSecureContext, "function");
  const address = await listener.listen();
  assert.ok(address.port > 0);
  await listener.close();
});

test("peer revocation does not close a synchronously re-enrolled peer epoch", async () => {
  const fixture = createFixture();
  const listener = new LingServerControlPlaneServer({ manager: fixture.manager, relay: fixture.relay, now: () => now });
  const address = await listener.listen();
  const baseUrl = `http://${address.host}:${address.port}`;
  const oldPeer = await connect(baseUrl, fixture.peers[0]!, "pc-resume");
  try {
    fixture.manager.revokePeer("pc-1", "operator_requested");

    const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const publicKeyJwk = keys.publicKey.export({ format: "jwk" }) as RemoteP256PublicJwkV1;
    const grantUnsigned = {
      version: 1 as const,
      grantId: "grant-pc-1-reenrolled",
      serverId: fixture.identity.serverId,
      installationId: "installation-pc-1-reenrolled",
      issuedAt: now,
      expiresAt: "2026-11-30T12:05:00.000Z",
      grantNonce: Buffer.alloc(32, 11).toString("base64url"),
    };
    const grant = {
      ...grantUnsigned,
      serverSignature: sign("sha256", lingServerEnrollmentGrantSigningBytes(grantUnsigned), {
        key: fixture.serverKeys.privateKey, dsaEncoding: "ieee-p1363",
      }).toString("base64url"),
    } as const;
    fixture.manager.enrollPeer({
      grant,
      peerId: "pc-1",
      peerKind: "pc",
      publicKeyJwk,
      publicKeyFingerprint: fingerprintPublicJwkSync(publicKeyJwk),
    });
    const reEnrolled = { peerId: "pc-1", keys, peerEpoch: 2 };
    const currentPeer = await connect(baseUrl, reEnrolled, "pc-reenroll");
    try {
      currentPeer.send(JSON.stringify({
        type: "route_lease",
        peerId: "pc-1",
        kind: "relay",
        routeMetadataDigest: Buffer.alloc(32, 12).toString("base64url"),
        ttlMs: 60_000,
      }));
      const response = await nextMessage(currentPeer);
      assert.equal(response.type, "route_lease");
      assert.equal((response.lease as { peerEpoch: number }).peerEpoch, 2);
    } finally {
      currentPeer.close();
    }
  } finally {
    oldPeer.close();
    await listener.close();
  }
});
