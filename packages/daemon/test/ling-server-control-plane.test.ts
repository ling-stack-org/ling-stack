import assert from "node:assert/strict";
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, randomUUID, sign, verify, webcrypto } from "node:crypto";
import test from "node:test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { connect as connectTls } from "node:tls";
import { WebSocket } from "ws";
import {
  createSqliteRunStore, LingServerConnectivityManager,
  PcMobileCollaborationManager, PcMobileSignedTransportManager, PcMobileSignedTransportRuntime,
  pcMobileSignedTransportSigningBytesV1, SqlitePcMobileCollaborationStore, SqlitePcMobileSignedTransportStore,
  LingServerRelayManager,
  LingServerSignalingManager,
} from "@ling-stack/core";
import type {
  LingServerEnrollmentGrantV1,
  LingServerEnrollmentProofV1,
  LingServerIdentityV1,
  LingServerResumeRequestV1,
  RemoteP256PublicJwkV1,
} from "@ling-stack/contracts";
import {
  connectLingServerWebSocketV1,
  PcMobileOwnerReceiptRelay,
  fingerprintPublicJwkSync,
  LingServerControlClientError,
  type LingServerRelayEventV1,
  lingServerEnrollmentGrantSigningBytes,
  lingServerEnrollmentProofSigningBytes,
  lingServerPeerEnrollmentSigningBytes,
  lingServerPeerRevocationSigningBytes,
  lingServerResumeRequestSigningBytes,
  lingServerResumeReceiptSigningBytes,
  lingServerRouteLeaseSigningBytes,
  turnWebRtcRouteMetadataDigestV1,
} from "@ling-stack/remote-protocol";
import { RemotePairingClient, RemoteSessionClient, type RemoteBindingV1, type RemoteDeviceKeyAdapter, type RemoteHttpClient, type RemoteSessionClientOptions } from "../../remote-client/dist/index.js";
import { RemotePairingAuthService, createRemoteGatewayIdentity } from "../dist/features/remote-access/pairing-auth-service.js";
import { RemoteAccessController } from "../dist/features/remote-access/controller.js";
import { RemoteAccessStateStore } from "../dist/features/remote-access/state-store.js";
import { LingServerControlPlaneServer } from "../dist/features/ling-server/control-plane-server.js";
import { loadTurnCredentialIssuer } from "../dist/features/ling-server/turn-credentials.js";

import { receiveMobileArtifact } from "../../../apps/mobile/src/remote/mobile-artifact-delivery.ts";
import { AsyncStorageMobileArtifactStagingStorage, MobileArtifactStagingManagerV1 } from "../../../apps/mobile/src/device/mobile-artifact-staging.ts";
import { createA11EphemeralTlsFixture } from "./support/a11-ephemeral-tls-fixture.mjs";

const now = "2026-11-29T15:00:00.000Z";

function createFixture(origin = "https://ling-server.example.com", nowProvider: () => string = () => now) {
  const serverKeys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const peerKeys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const serverPublicKeyJwk = serverKeys.publicKey.export({ format: "jwk" }) as RemoteP256PublicJwkV1;
  const peerPublicKeyJwk = peerKeys.publicKey.export({ format: "jwk" }) as RemoteP256PublicJwkV1;
  const identity: LingServerIdentityV1 = {
    version: 1,
    serverId: "server-1",
    origin,
    algorithm: "ES256",
    publicKeyJwk: serverPublicKeyJwk,
    publicKeyFingerprint: fingerprintPublicJwkSync(serverPublicKeyJwk),
    identityEpoch: 1,
  };
  const signServer = (kind: string, unsigned: Readonly<Record<string, unknown>>): string => {
    const bytes = kind === "peer_enrollment"
      ? lingServerPeerEnrollmentSigningBytes(unsigned as never)
      : kind === "route_lease"
        ? lingServerRouteLeaseSigningBytes(unsigned as never)
        : kind === "peer_revocation"
          ? lingServerPeerRevocationSigningBytes(unsigned as never)
          : lingServerResumeReceiptSigningBytes(unsigned as never);
    return sign("sha256", bytes, { key: serverKeys.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
  };
  const manager = new LingServerConnectivityManager({
    identity,
    now: nowProvider,
    signer: { sign: signServer },
    relayCredentialIssuer: { issue: ({ routeId }) => `relay:${routeId}` },
  });
  const grantUnsigned = {
    version: 1 as const,
    grantId: "grant-1",
    serverId: identity.serverId,
    installationId: "installation-1",
    issuedAt: now,
    expiresAt: "2026-11-29T15:05:00.000Z",
    grantNonce: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  };
  const grant: LingServerEnrollmentGrantV1 = {
    ...grantUnsigned,
    serverSignature: sign("sha256", lingServerEnrollmentGrantSigningBytes(grantUnsigned), {
      key: serverKeys.privateKey,
      dsaEncoding: "ieee-p1363",
    }).toString("base64url"),
  };
  const proofUnsigned = {
    version: 1 as const,
    grantId: grant.grantId,
    serverId: grant.serverId,
    installationId: grant.installationId,
    peerId: "peer-1",
    peerKind: "pc" as const,
    publicKeyJwk: peerPublicKeyJwk,
    publicKeyFingerprint: fingerprintPublicJwkSync(peerPublicKeyJwk),
    requestedAt: now,
    requestNonce: "AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI",
  };
  const proof: LingServerEnrollmentProofV1 = {
    ...proofUnsigned,
    peerSignature: sign("sha256", lingServerEnrollmentProofSigningBytes(proofUnsigned), {
      key: peerKeys.privateKey,
      dsaEncoding: "ieee-p1363",
    }).toString("base64url"),
  };
  return { manager, grant, proof, peerKeys };
}

function nextMessage(socket: WebSocket): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    socket.once("message", (data, isBinary) => {
      if (isBinary) {
        reject(new Error("expected text frame"));
        return;
      }
      resolve(JSON.parse(data.toString()) as Record<string, unknown>);
    });
    socket.once("error", reject);
  });
}

test("Ling Server control listener verifies enrollment proof and authorizes route leases over a loopback WebSocket", async () => {
  const fixture = createFixture();
  const listener = new LingServerControlPlaneServer({ manager: fixture.manager, now: () => now });
  const address = await listener.listen();
  const baseUrl = `http://${address.host}:${address.port}`;
  try {
    const forged = await fetch(`${baseUrl}/v1/enrollment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant: { ...fixture.grant, serverSignature: "A".repeat(86) }, proof: fixture.proof }),
    });
    assert.equal(forged.status, 401);
    assert.equal(fixture.manager.getPeer("peer-1"), undefined);

    const forgedProof = await fetch(`${baseUrl}/v1/enrollment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant: fixture.grant, proof: { ...fixture.proof, peerSignature: "A".repeat(86) } }),
    });
    assert.equal(forgedProof.status, 401);

    const unknownField = await fetch(`${baseUrl}/v1/enrollment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant: fixture.grant, proof: fixture.proof, unknown: true }),
    });
    assert.equal(unknownField.status, 400);

    const expiredGrant = await fetch(`${baseUrl}/v1/enrollment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant: { ...fixture.grant, expiresAt: "2026-11-29T14:59:00.000Z" }, proof: fixture.proof }),
    });
    assert.equal(expiredGrant.status, 400);

    const enrolled = await fetch(`${baseUrl}/v1/enrollment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant: fixture.grant, proof: fixture.proof }),
    });
    assert.equal(enrolled.status, 201);
    assert.equal((await enrolled.json()).peerEpoch, 1);

    const socket = new WebSocket(`${baseUrl.replace("http:", "ws:")}/v1/control`);
    await new Promise<void>((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    });
    const resumeUnsigned: Omit<LingServerResumeRequestV1, "peerSignature"> = {
      version: 1,
      serverId: fixture.grant.serverId,
      peerId: fixture.proof.peerId!,
      peerEpoch: 1,
      cursors: [],
      requestedAt: now,
      requestNonce: "AwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwM",
    };
    const resume: LingServerResumeRequestV1 = {
      ...resumeUnsigned,
      peerSignature: sign("sha256", lingServerResumeRequestSigningBytes(resumeUnsigned), {
        key: fixture.peerKeys.privateKey,
        dsaEncoding: "ieee-p1363",
      }).toString("base64url"),
    };
    socket.send(JSON.stringify({ type: "resume", request: resume }));
    const resumed = await nextMessage(socket);
    assert.equal(resumed.type, "resume_receipt");
    const digest = Buffer.alloc(32, 7).toString("base64url");
    socket.send(JSON.stringify({ type: "route_lease", peerId: "peer-1", kind: "relay", routeMetadataDigest: digest, ttlMs: 60_000 }));
    const leased = await nextMessage(socket);
    assert.equal(leased.type, "route_lease");
    assert.equal((leased.lease as { peerEpoch: number }).peerEpoch, 1);
    socket.close();

    const staleTimeUnsigned = { ...resumeUnsigned, requestedAt: "2026-11-29T14:00:00.000Z", requestNonce: "BAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQ" };
    const staleTimeRequest = {
      ...staleTimeUnsigned,
      peerSignature: sign("sha256", lingServerResumeRequestSigningBytes(staleTimeUnsigned), {
        key: fixture.peerKeys.privateKey,
        dsaEncoding: "ieee-p1363",
      }).toString("base64url"),
    };
    const staleTimeSocket = new WebSocket(`${baseUrl.replace("http:", "ws:")}/v1/control`);
    await new Promise<void>((resolve, reject) => {
      staleTimeSocket.once("open", resolve);
      staleTimeSocket.once("error", reject);
    });
    staleTimeSocket.send(JSON.stringify({ type: "resume", request: staleTimeRequest }));
    const staleTime = await nextMessage(staleTimeSocket);
    assert.equal(staleTime.type, "error");
    staleTimeSocket.close();

    const staleSocket = new WebSocket(`${baseUrl.replace("http:", "ws:")}/v1/control`);
    await new Promise<void>((resolve, reject) => {
      staleSocket.once("open", resolve);
      staleSocket.once("error", reject);
    });
    staleSocket.send(JSON.stringify({ type: "resume", request: { ...resume, peerEpoch: 2 } }));
    const stale = await nextMessage(staleSocket);
    assert.equal(stale.type, "error");
    staleSocket.close();

    fixture.manager.revokePeer("peer-1", "operator_requested");
    const revokedSocket = new WebSocket(`${baseUrl.replace("http:", "ws:")}/v1/control`);
    await new Promise<void>((resolve, reject) => {
      revokedSocket.once("open", resolve);
      revokedSocket.once("error", reject);
    });
    revokedSocket.send(JSON.stringify({ type: "resume", request: resume }));
    const revoked = await nextMessage(revokedSocket);
    assert.equal(revoked.type, "error");
    revokedSocket.close();
  } finally {
    await listener.close();
  }
});

test("Ling Server control listener applies the configured HTTP and WebSocket origin boundary", async () => {
  const fixture = createFixture();
  const listener = new LingServerControlPlaneServer({
    manager: fixture.manager,
    now: () => now,
    allowedOrigins: ["https://allowed.example"],
  });
  const address = await listener.listen();
  const baseUrl = `http://${address.host}:${address.port}`;
  try {
    const blocked = await fetch(`${baseUrl}/v1/health`, { headers: { Origin: "https://blocked.example" } });
    assert.equal(blocked.status, 403);
    const missing = await fetch(`${baseUrl}/v1/health`);
    assert.equal(missing.status, 403);
    const allowed = await fetch(`${baseUrl}/v1/health`, { headers: { Origin: "https://allowed.example" } });
    assert.equal(allowed.status, 200);

    const socket = new WebSocket(`${baseUrl.replace("http:", "ws:")}/v1/control`, {
      headers: { Origin: "https://blocked.example" },
    });
    const failure = await new Promise<string>((resolve) => {
      socket.once("error", error => resolve(error instanceof Error ? error.message : String(error)));
      socket.once("close", (code, reason) => resolve(`${code}:${reason.toString()}`));
    });
    assert.ok(failure.length > 0);
  } finally {
    await listener.close();
  }
});

test("Ling Server control listener exposes authenticated SDP/ICE signaling and presence frames", async () => {
  const fixture = createFixture();
  fixture.manager.enrollPeer({
    grant: { ...fixture.grant, grantId: "grant-2", grantNonce: "grant-2-nonce" },
    peerId: "peer-2",
    peerKind: "mobile",
    publicKeyJwk: fixture.proof.publicKeyJwk,
    publicKeyFingerprint: fixture.proof.publicKeyFingerprint,
  });
  const signaling = new LingServerSignalingManager({ serverId: fixture.manager.identity.serverId, now: () => now });
  const listener = new LingServerControlPlaneServer({ manager: fixture.manager, signaling, now: () => now });
  const address = await listener.listen();
  const baseUrl = `http://${address.host}:${address.port}`;
  try {
    const enrolled = await fetch(`${baseUrl}/v1/enrollment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant: fixture.grant, proof: fixture.proof }),
    });
    assert.equal(enrolled.status, 201);
    const socket = new WebSocket(`${baseUrl.replace("http:", "ws:")}/v1/control`);
    await new Promise<void>((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    });
    const resumeUnsigned: Omit<LingServerResumeRequestV1, "peerSignature"> = {
      version: 1,
      serverId: fixture.grant.serverId,
      peerId: fixture.proof.peerId!,
      peerEpoch: 1,
      cursors: [],
      requestedAt: now,
      requestNonce: "CwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc",
    };
    const resume: LingServerResumeRequestV1 = {
      ...resumeUnsigned,
      peerSignature: sign("sha256", lingServerResumeRequestSigningBytes(resumeUnsigned), {
        key: fixture.peerKeys.privateKey,
        dsaEncoding: "ieee-p1363",
      }).toString("base64url"),
    };
    socket.send(JSON.stringify({ type: "resume", request: resume }));
    assert.equal((await nextMessage(socket)).type, "resume_receipt");
    const digest = Buffer.alloc(32, 8).toString("base64url");
    socket.send(JSON.stringify({ type: "route_lease", peerId: "peer-1", kind: "cross_network_direct", routeMetadataDigest: digest, ttlMs: 60_000 }));
    const leaseMessage = await nextMessage(socket);
    assert.equal(leaseMessage.type, "route_lease");
    const routeId = (leaseMessage.lease as { routeId: string }).routeId;

    socket.send(JSON.stringify({ type: "signaling_create", routeId, responderPeerId: "peer-2", ttlMs: 60_000 }));
    const sessionMessage = await nextMessage(socket);
    assert.equal(sessionMessage.type, "signaling_session");
    const sessionId = (sessionMessage.session as { sessionId: string }).sessionId;

    socket.send(JSON.stringify({
      type: "signaling_frame", sessionId, toPeerId: "peer-2", nonce: "offer-1", kind: "offer",
      payload: { type: "offer", sdp: "v=0\\r\\n" },
    }));
    const frameMessage = await nextMessage(socket);
    assert.equal(frameMessage.type, "signaling_frame");
    assert.equal((frameMessage.frame as { sequence: number }).sequence, 1);

    socket.send(JSON.stringify({ type: "signaling_poll", sessionId, afterSequence: 0, limit: 10 }));
    const pageMessage = await nextMessage(socket);
    assert.equal(pageMessage.type, "signaling_page");
    assert.equal((pageMessage.page as { frames: readonly unknown[] }).frames.length, 1);

    socket.send(JSON.stringify({ type: "presence", state: "online", ttlMs: 30_000, connectionCount: 1 }));
    const presenceMessage = await nextMessage(socket);
    assert.equal(presenceMessage.type, "presence");
    assert.equal((presenceMessage.presence as { peerId: string }).peerId, "peer-1");
    socket.close();
  } finally {
    await listener.close();
  }
});

async function createWssFixture(
  nowProvider: () => string = () => now,
  issueTurnCredentials?: Awaited<ReturnType<typeof loadTurnCredentialIssuer>>,
) {
  const hostname = "control.a11.test";
  const fixture = createFixture(`https://${hostname}`, nowProvider);
  const { grant, proof, manager } = fixture;
  const peer = manager.enrollPeer({
    grant, peerId: proof.peerId!, peerKind: proof.peerKind,
    publicKeyJwk: proof.publicKeyJwk, publicKeyFingerprint: proof.publicKeyFingerprint,
  });
  const tls = createA11EphemeralTlsFixture();
  const listener = new LingServerControlPlaneServer({
    manager, now: nowProvider, issueTurnCredentials,
    signaling: new LingServerSignalingManager({ serverId: manager.identity.serverId, now: nowProvider }),
    relay: new LingServerRelayManager({ serverId: manager.identity.serverId, now: nowProvider }),
    tls: { key: tls.key.export({ format: "pem", type: "pkcs8" }), cert: tls.cert },
  });
  const { host, port } = await listener.listen();
  const socketFactory = (ca: string) => (url: string) => {
    assert.equal(url, `wss://${hostname}/v1/control`);
    return new WebSocket(url, {
      createConnection: () => connectTls({ host, port, servername: hostname, ca, rejectUnauthorized: true }),
    }) as unknown as globalThis.WebSocket;
  };
  const options = {
    pinnedIdentity: manager.identity, peerId: peer.peerId, peerKind: peer.peerKind, peerEpoch: peer.peerEpoch,
    signer: { async sign(bytes: Uint8Array) {
      return sign("sha256", bytes, { key: fixture.peerKeys.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
    } },
    now: nowProvider, timeoutMs: 3000, createSocket: socketFactory(tls.cert),
  };
  const registerMobile = (peerId: string) => {
    const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const publicKeyJwk = keys.publicKey.export({ format: "jwk" }) as RemoteP256PublicJwkV1;
    manager.enrollPeer({
      grant: { ...grant, grantId: `grant-${peerId}`, installationId: `installation-${peerId}` },
      peerId, peerKind: "mobile", publicKeyJwk, publicKeyFingerprint: fingerprintPublicJwkSync(publicKeyJwk),
    });
    const mobileOptions = {
      ...options, peerId, peerKind: "mobile" as const, signer: { async sign(bytes: Uint8Array) {
        return sign("sha256", bytes, { key: keys.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
      } },
    };
    return { keys, options: mobileOptions };
  };
  return { options, manager, peer, grant, pcKeys: fixture.peerKeys, registerMobile, listener, socketFactory };
}

test("pinned WSS authenticates both identities before processing concurrent peer requests", async () => {
  const { options, manager, peer, registerMobile, listener, socketFactory } = await createWssFixture();
  try {
    await assert.rejects(connectLingServerWebSocketV1({
      ...options, createSocket: socketFactory(createA11EphemeralTlsFixture().cert),
    }), /connection failed/);
    const alternateIdentity = createFixture(manager.identity.origin).manager.identity;
    await assert.rejects(connectLingServerWebSocketV1({ ...options, pinnedIdentity: alternateIdentity }),
      (error: unknown) => error instanceof LingServerControlClientError && error.code === "invalid_response");
    const pcEvents: LingServerRelayEventV1[] = [];
    const mobileEvents: LingServerRelayEventV1[] = [];
    const connectPeer = (peerId: string, events?: LingServerRelayEventV1[]) =>
      connectLingServerWebSocketV1({ ...registerMobile(peerId).options, onRelayEvent: event => events?.push(event) });
    const client = await connectLingServerWebSocketV1({ ...options, onRelayEvent: event => pcEvents.push(event) });
    try {
      const [online, draining] = await Promise.all([
        client.updatePresence({ state: "online", ttlMs: 30_000, connectionCount: 1 }),
        client.updatePresence({ state: "draining", ttlMs: 30_000, connectionCount: 2 }),
      ]);
      assert.deepEqual([online.state, online.connectionCount, draining.state, draining.connectionCount],
        ["online", 1, "draining", 2]);
      assert.ok(draining.revision > online.revision);
      const mobile = await connectPeer("mobile-2", mobileEvents);
      try {
        const routeMetadataDigest = Buffer.alloc(32, 1).toString("base64url");
        const { routeId } = await client.requestRouteLease({ kind: "relay", routeMetadataDigest, ttlMs: 60_000 });
        const direct = await client.requestRouteLease({ kind: "cross_network_direct", routeMetadataDigest, ttlMs: 60_000 });
        const { sessionId } = await client.createSignalingSession({
          routeId: direct.routeId, responderPeerId: "mobile-2", ttlMs: 60_000,
        });
        const offer = await client.sendSignalingFrame({
          sessionId, toPeerId: "mobile-2", nonce: "offer-1", kind: "offer", payload: { type: "offer", sdp: "v=0\r\n" },
        });
        assert.deepEqual((await mobile.pollSignaling(sessionId)).frames, [offer]);
        const { relayId } = await client.openRelay({ routeId, responderPeerId: "mobile-2" });
        const pcFrame = await client.sendRelay({ relayId, nonce: "pc-1", senderSequence: 1, payloadBase64Url: "AQID" });
        const [mobileFrame, page] = await Promise.all([
          mobile.sendRelay({ relayId, toPeerId: peer.peerId, nonce: "mobile-1", senderSequence: 1, payloadBase64Url: "BAUG" }),
          mobile.pollRelay(relayId),
        ]);
        assert.deepEqual(page.frames, [pcFrame, mobileFrame]);
        assert.equal(page.nextServerSequence, 2);
        assert.deepEqual(mobileEvents.map(event => event.type), ["relay_invitation", "relay_frame"]);
        const third = await connectPeer("mobile-3");
        try {
          await assert.rejects(third.sendRelay({ relayId, nonce: "third-1", senderSequence: 1, payloadBase64Url: "AQID" }),
            (error: unknown) => error instanceof LingServerControlClientError && error.code === "server_error");
        } finally {
          await third.close();
        }
        assert.deepEqual((await client.pollRelay(relayId, 1)).frames, [mobileFrame]);
        assert.deepEqual(pcEvents, [{ type: "relay_frame", frame: mobileFrame }]);
        const largePayload = Buffer.alloc(128 * 1024, 3).toString("base64url");
        await client.sendRelay({ relayId, nonce: "large-1", senderSequence: 2, payloadBase64Url: largePayload });
        await client.sendRelay({ relayId, nonce: "large-2", senderSequence: 3, payloadBase64Url: largePayload });
        const first = await mobile.pollRelay(relayId, 2);
        const second = await mobile.pollRelay(relayId, first.nextServerSequence);
        assert.deepEqual([first.frames.map(frame => frame.nonce), first.nextServerSequence, first.hasMore], [["large-1"], 3, true]);
        assert.deepEqual([second.frames.map(frame => frame.nonce), second.nextServerSequence, second.hasMore], [["large-2"], 4, false]);
        assert.equal(second.frames[0]?.payloadBase64Url, largePayload);
        const closed = await mobile.closeRelay(relayId);
        await client.updatePresence({ state: "online", ttlMs: 30_000, connectionCount: 1 });
        assert.deepEqual(pcEvents.at(-1), { type: "relay_closed", channel: closed });
      } finally {
        await mobile.close();
      }
    } finally {
      await client.close();
    }
  } finally {
    await listener.close();
  }
});

test("TURN grants authenticate the coturn username and expire before a delayed reply", { skip: !process.getuid }, async t => {
  const root = mkdtempSync(join(tmpdir(), "ling-turn-"));
  const db = new DatabaseSync(":memory:");
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }); });
  let current = now;
  let delayReply = false;
  let issue: Awaited<ReturnType<typeof loadTurnCredentialIssuer>>;
  const f = await createWssFixture(() => current, async (...args) => {
    const grant = await issue(...args);
    if (delayReply) current = new Date(grant.expiresAtMs).toISOString();
    return grant;
  });
  t.after(() => f.listener.close());
  const mobile = f.registerMobile("turn-phone");
  const pair = { server: f.manager.identity, pcEnrollment: f.peer, mobileEnrollment: f.manager.getPeer(mobile.options.peerId) };
  const urls = ["turns:relay.example:443?transport=tcp"];
  const config = join(root, "turn.json");
  const secretFile = join(root, "secret");
  const pairFile = join(root, "pair.json");
  const secret = randomBytes(32).toString("base64url");
  writeFileSync(secretFile, secret, { mode: 0o600 });
  writeFileSync(pairFile, JSON.stringify(pair), { mode: 0o600 });
  writeFileSync(config, JSON.stringify({ secretFile, urls, pairFiles: [pairFile], maxActiveRoutesPerPeer: 1 }), { mode: 0o600 });
  issue = await loadTurnCredentialIssuer(config, f.manager, db);
  const pc = await connectLingServerWebSocketV1(f.options);
  const phone = await connectLingServerWebSocketV1(mobile.options);
  try {
    const { routeId } = await pc.requestRouteLease({
      kind: "turn_relay", routeMetadataDigest: turnWebRtcRouteMetadataDigestV1(urls), ttlMs: 60_000,
    });
    const { sessionId } = await pc.createSignalingSession({ routeId, responderPeerId: mobile.options.peerId, ttlMs: 30_000 });
    const first = await pc.requestTurnCredentials(sessionId, routeId);
    assert.deepEqual(first.urls, urls);
    assert.equal(first.expiresAtMs, Date.parse(now) + 30_000);
    const verifier = await webcrypto.subtle.importKey("raw", Buffer.from(secret), { name: "HMAC", hash: "SHA-1" }, false, ["verify"]);
    assert.ok(await webcrypto.subtle.verify("HMAC", verifier, Buffer.from(first.credential, "base64"), Buffer.from(first.username)));
    assert.deepEqual(await pc.requestTurnCredentials(sessionId, routeId), first);
    assert.notEqual((await phone.requestTurnCredentials(sessionId, routeId)).username, first.username);
    delayReply = true;
    await assert.rejects(pc.requestTurnCredentials(sessionId, routeId), (error: unknown) =>
      error instanceof LingServerControlClientError && error.code === "server_error");
  } finally {
    await phone.close();
    await pc.close();
  }
});

test("relay polling and close require the active route lease", async () => {
  let current = now;
  const { options, registerMobile, listener } = await createWssFixture(() => current);
  const mobile = registerMobile("route-fence-mobile");
  const pc = await connectLingServerWebSocketV1(options);
  const phone = await connectLingServerWebSocketV1(mobile.options);
  try {
    const routeMetadataDigest = Buffer.alloc(32, 9).toString("base64url");
    const lease = await pc.requestRouteLease({ kind: "relay", routeMetadataDigest, ttlMs: 100 });
    const channel = await pc.openRelay({ routeId: lease.routeId, responderPeerId: mobile.options.peerId });
    await pc.sendRelay({ relayId: channel.relayId, nonce: "route-fence-frame", senderSequence: 1, payloadBase64Url: "AQID" });
    current = "2026-11-29T15:00:01.000Z";
    await assert.rejects(phone.pollRelay(channel.relayId), (error: unknown) =>
      error instanceof LingServerControlClientError && error.code === "server_error");
    await assert.rejects(phone.closeRelay(channel.relayId), (error: unknown) =>
      error instanceof LingServerControlClientError && error.code === "server_error");
  } finally {
    await phone.close();
    await pc.close();
    await listener.close();
  }
});

test("a peer revocation interrupts pending WSS calls without becoming an RPC reply or a relay event", async t => {
  const { options, manager, peer, listener } = await createWssFixture();
  t.after(() => listener.close());
  const client = await connectLingServerWebSocketV1(options);
  const notices: Error[] = [];
  const events: unknown[] = [];
  client.onRelayEvent(event => events.push(event), error => notices.push(error));
  manager.revokePeer(peer.peerId, "operator_requested");
  const results = await Promise.allSettled([client.pollRelay("pending"), client.pollRelay("queued")]);
  for (const result of results) {
    assert.equal(result.status, "rejected");
    assert.ok(result.reason instanceof LingServerControlClientError && result.reason.code === "closed");
  }
  assert.equal(notices.length, 1);
  assert.ok(notices[0] instanceof LingServerControlClientError && notices[0].code === "closed");
  assert.match(notices[0].message, /revocation notice/);
  assert.deepEqual(events, []);
});

test("an authenticated socket closes after its peer is revoked", async () => {
  const { options, manager, peer, pcKeys, listener } = await createWssFixture();
  const socket = options.createSocket!("wss://control.a11.test/v1/control") as unknown as WebSocket;
  socket.on("error", () => {});
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    });
    const resumeUnsigned: Omit<LingServerResumeRequestV1, "peerSignature"> = {
      version: 1,
      serverId: manager.identity.serverId,
      peerId: peer.peerId,
      peerEpoch: peer.peerEpoch,
      cursors: [],
      requestedAt: now,
      requestNonce: "DQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0NDQ0",
    };
    const resume = {
      ...resumeUnsigned,
      peerSignature: sign("sha256", lingServerResumeRequestSigningBytes(resumeUnsigned), {
        key: pcKeys.privateKey,
        dsaEncoding: "ieee-p1363",
      }).toString("base64url"),
    };
    socket.send(JSON.stringify({ type: "resume", request: resume }));
    assert.equal((await nextMessage(socket)).type, "resume_receipt");
    manager.revokePeer(peer.peerId, "operator_requested");
    const closed = new Promise<number>((resolve) => socket.once("close", code => resolve(code)));
    socket.send(JSON.stringify({ type: "presence", state: "online", ttlMs: 30_000, connectionCount: 1 }));
    assert.equal(await closed, 1008);
  } finally {
    socket.close();
    await listener.close();
  }
});

async function pairedReceiptEndpoints(dir: string, pair: { readonly publicKey: import("node:crypto").KeyObject; readonly privateKey: import("node:crypto").KeyObject }, listenerPort = 54321) {
  const identity = () => new RemotePairingAuthService({
    stateStore: new RemoteAccessStateStore({ stateDir: dir, listenerPort, createIdentity: createRemoteGatewayIdentity, now: () => now }),
    now: () => now,
  });
  const pc = identity();
  pc.enable("https://paired-gateway.example");
  const { encodedQr, qr } = pc.beginPairing();
  const deviceKey: RemoteDeviceKeyAdapter = {
    async generateOrLoad(keyId) { return { keyId, publicJwk: pair.publicKey.export({ format: "jwk" }) as RemoteP256PublicJwkV1, hardwareBacked: false, privateKeyExportable: false }; },
    async sign(_id, bytes) { return sign("sha256", bytes, { key: pair.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url"); },
    async verify(jwk, bytes, signature) {
      const key = createPublicKey({ format: "jwk", key: jwk as JsonWebKey });
      return verify("sha256", bytes, { key, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
    },
    async delete() {},
  };
  const path = join(dir, "binding.json");
  const bindingStore = {
    async read(): Promise<RemoteBindingV1 | undefined> { return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined; },
    async write(binding: RemoteBindingV1) { writeFileSync(path, JSON.stringify(binding), { mode: 0o600 }); },
    async remove() { rmSync(path, { force: true }); },
  };
  const http: RemoteHttpClient = {
    async getJson<T>() { return { status: 200, body: { gatewayId: pc.identity.gatewayId, gatewayIdentityFingerprint: pc.identity.publicKeyFingerprint } as T }; },
    async postJson<T>(_origin: string, path: string, body: unknown) {
      if (path === "/v1/pairing/challenge") return { status: 200, body: pc.createPairingChallenge(qr.pairingId) as T };
      assert.equal(path, "/v1/pairing/proof");
      return { status: 200, body: pc.submitPairingProof(body) as T };
    },
  };
  const common = { http, bindingStore, keys: deviceKey, entropy: { randomBytes, randomId: () => "paired-phone" }, clock: { now: () => now } };
  const setup = new RemotePairingClient(common);
  const { pending } = await setup.begin(encodedQr, { displayName: "Test phone" });
  pc.confirmPendingPairing();
  assert.ok(await setup.submit(pending));
  return {
    pc: identity,
    async phone(alterSigner = false, connection?: Pick<RemoteSessionClientOptions, "http" | "webSocketFactory" | "artifactControlSocket">) {
      const binding = await bindingStore.read();
      assert.ok(binding);
      return new RemoteSessionClient({
        ...common, binding, keys: alterSigner ? { ...deviceKey, async sign() { return Buffer.alloc(64).toString("base64url"); } } : deviceKey,
        webSocketFactory: () => { throw new Error("Remote session socket is unused in this receipt test"); },
        ...connection, autoReconnect: false, requestOwnerReceiptDelivery: !!connection, requestArtifactDelivery: !!connection?.artifactControlSocket,
        entropy: { randomBytes, randomId: prefix => prefix + "_" + randomUUID() },
        cacheStore: { async read() { return undefined; }, async write() {}, async remove() {} },
      });
    },
  };
}

test("an encrypted Mobile receipt survives a lost PC acknowledgment and reopening both SQLite stores over WSS", async () => {
  const f = await createWssFixture();
  const mobile = f.registerMobile("receipt-mobile");
  const dir = mkdtempSync(join(tmpdir(), "ling-owner-receipt-"));
  const task = { taskId: "owner-private-task", mobileOwnerId: mobile.options.peerId, targetDeviceId: "device-1",
    targetConnectionRevision: "connection-1", mobileJournalRevision: 0 };
  const grant = {
    collaborationId: "owner-collaboration", pcId: f.peer.peerId, pcEpoch: f.peer.peerEpoch,
    mobileId: mobile.options.peerId, mobileEpoch: 1, serverId: f.manager.identity.serverId, key: randomBytes(32),
  };
  const keys = new Map([[grant.pcId, f.pcKeys], [grant.mobileId, mobile.keys]]);
  const openOwner = (kind: "pc" | "mobile") => {
    const id = kind === "pc" ? grant.pcId : grant.mobileId;
    const path = join(dir, kind + ".db");
    const records = new SqlitePcMobileCollaborationStore({ databasePath: path });
    const transportStore = new SqlitePcMobileSignedTransportStore({ databasePath: path });
    const collaboration = new PcMobileCollaborationManager({ persistence: records });
    if (!records.get(grant.collaborationId)) collaboration.create(grant.collaborationId, grant.pcId, grant.mobileId, task, now);
    const resolvePeerEpoch = (peerId: string) => keys.has(peerId) ? 1 : undefined;
    const transport = new PcMobileSignedTransportManager({
      store: transportStore, resolvePeerEpoch,
      verifier: { verify(unsigned, signature) {
        const key = keys.get(unsigned.senderId);
        return !!key && verify("sha256", pcMobileSignedTransportSigningBytesV1(unsigned),
          { key: key.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
      } },
    });
    const runtime = new PcMobileSignedTransportRuntime({
      peer: { kind, id, epoch: 1 }, transport, collaboration, outbox: transportStore, resolvePeerEpoch, now: () => now,
      signer: { sign(unsigned) {
        return sign("sha256", pcMobileSignedTransportSigningBytesV1(unsigned),
          { key: keys.get(id)!.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
      } },
    });
    return { runtime, records, transportStore, close() { runtime.disconnect(); records.close(); transportStore.close(); } };
  };
  const wrongKey = randomBytes(32);
  let firstRevision: number | undefined;
  try {
    const pairing = await pairedReceiptEndpoints(dir, mobile.keys);
    for (const stage of ["wrong-key", "lost-ack", "reconnected"]) {
      const pc = openOwner("pc");
      const phone = openOwner("mobile");
      const pcSocket = await connectLingServerWebSocketV1(f.options);
      const phonePair = await pairing.phone();
      const phoneSocket = await phonePair.connectOwnerReceiptControl({
        pinnedIdentity: f.manager.identity, peerId: grant.mobileId, peerEpoch: grant.mobileEpoch,
        createSocket: mobile.options.createSocket, timeoutMs: 3000, now: () => now,
      });
      try {
        const { routeId } = await pcSocket.requestRouteLease({
          kind: "relay", routeMetadataDigest: Buffer.alloc(32, 5).toString("base64url"), ttlMs: 60_000,
        });
        const relay = await pcSocket.openRelay({ routeId, responderPeerId: grant.mobileId });
        assert.throws(() => new PcMobileOwnerReceiptRelay({ client: phoneSocket, relay, getGrant: () => undefined }), /key is unavailable/);
        assert.throws(() => new PcMobileOwnerReceiptRelay({ client: phoneSocket, relay, getGrant: () => ({ ...grant, pcEpoch: 2 }) }), /does not match/);
        const { key: _fixtureKey, ...authorization } = grant;
        const pcFailures: Error[] = [];
        const params = { relay, authorization: () => authorization, timeoutMs: stage === "reconnected" ? 3000 : 1000 };
        const pcPair = pairing.pc();
        const [pcAdapter, phoneAdapter] = stage === "wrong-key" ? [
          new PcMobileOwnerReceiptRelay({ client: pcSocket, relay, getGrant: () => ({ ...grant, key: wrongKey }), onFailure: error => pcFailures.push(error) }),
          new PcMobileOwnerReceiptRelay({ client: phoneSocket, relay, getGrant: () => grant, timeoutMs: 800 }),
        ] : await Promise.all([
          pcPair.connectOwnerReceiptRelay({ ...params, client: pcSocket }),
          phonePair.connectOwnerReceiptRelay({ ...params, client: phoneSocket }),
        ]);
        if (stage === "wrong-key") {
          await pc.runtime.connect(pcAdapter);
          await phone.runtime.connect(phoneAdapter);
          await assert.rejects(phone.runtime.sendMessage({
            schemaVersion: "1.0", collaborationId: grant.collaborationId, messageId: "receipt-1", kind: "receipt", task,
            transportId: "receipt-envelope-1", nonce: "owner-nonce-1", payload: { taskId: task.taskId,
              attemptId: "private-attempt", actionId: "action-1", status: "succeeded", mobileJournalRevision: 7, observedAt: now },
          }), /delivery failed/);
          assert.match(pcFailures[0]?.message ?? "", /authentication failed/);
          assert.equal(pc.records.get(grant.collaborationId)?.lastReceipt, undefined);
          assert.equal(phone.runtime.pending(grant.collaborationId), 1);
        } else if (stage === "lost-ack") {
          pcAdapter.onEnvelope(envelope => {
            const applied = pc.runtime.receive(envelope);
            void pcSocket.close();
            return applied;
          });
          await assert.rejects(phone.runtime.connect(phoneAdapter), /delivery failed/);
          assert.equal(phone.runtime.pending(grant.collaborationId), 1);
          const stored = pc.records.getVersioned(grant.collaborationId)!;
          assert.equal(stored.record.lastReceipt?.attemptId, "private-attempt");
          firstRevision = stored.revision;
        } else {
          assert.equal(phone.runtime.pending(grant.collaborationId), 1);
          await pc.runtime.connect(pcAdapter);
          assert.equal(await phone.runtime.connect(phoneAdapter), 1);
          assert.equal(phone.runtime.pending(grant.collaborationId), 0);
          assert.equal(pc.records.getVersioned(grant.collaborationId)?.revision, firstRevision);
        }
        const frames = (await phoneSocket.pollRelay(relay.relayId)).frames.map(frame => Buffer.from(frame.payloadBase64Url, "base64url"));
        const encrypted = frames.filter(payload => payload[0] === 1);
        assert.equal(frames.length - encrypted.length, stage === "wrong-key" ? 0 : 3);
        assert.equal(encrypted.length, stage === "reconnected" ? 2 : 1);
        for (const payload of frames) {
          assert.equal(payload.includes(Buffer.from(task.taskId)), false);
          assert.equal(payload.includes(Buffer.from("private-attempt")), false);
        }
        if (stage === "reconnected") {
          const different = await pcSocket.openRelay({ routeId, responderPeerId: grant.mobileId });
          const impostor = await pairing.phone(true);
          const results = await Promise.allSettled([
            pcPair.connectOwnerReceiptRelay({ ...params, client: pcSocket, relay: different, timeoutMs: 1200 }),
            impostor.connectOwnerReceiptRelay({ ...params, client: phoneSocket, relay: different, timeoutMs: 1200 }),
          ]);
          assert.equal(results[0].status, "rejected");
          assert.match(String(results[0].reason), /signature/);
          assert.equal(results[1].status, "rejected");
          pcPair.revokeDevice();
          await assert.rejects(pcPair.connectOwnerReceiptRelay({ ...params, client: pcSocket, relay: different }), /not authorized/);
          await assert.rejects(phone.runtime.sendMessage({
            schemaVersion: "1.0", collaborationId: grant.collaborationId, messageId: "after-revocation", kind: "receipt", task,
            payload: { taskId: task.taskId, attemptId: "post-revoke-attempt", actionId: "action-2", status: "succeeded", mobileJournalRevision: 8, observedAt: now },
          }), /delivery failed/);
          assert.equal(phone.runtime.pending(grant.collaborationId), 1);
          assert.equal(pc.records.getVersioned(grant.collaborationId)?.revision, firstRevision);
        }
      } finally {
        pc.close(); phone.close();
        await Promise.all([pcSocket.close(), phoneSocket.close()]);
      }
    }
  } finally {
    await f.listener.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the paired Gateway prepares a receipt route only after local PC approval and can revoke it after restart", async t => {
  const f = await createWssFixture();
  const mobile = f.registerMobile("journal-owner");
  const dir = mkdtempSync(join(tmpdir(), "ling-gateway-receipts-"));
  const runs = createSqliteRunStore(dir);
  const adminOrigin = "http://localhost";
  const capability = "unit-test-management-capability";
  const portReservation = createServer();
  await new Promise<void>(resolve => portReservation.listen(0, "127.0.0.1", resolve));
  const listenerPort = (portReservation.address() as AddressInfo).port;
  await new Promise<void>(resolve => portReservation.close(() => resolve()));
  const pairing = await pairedReceiptEndpoints(dir, mobile.keys, listenerPort);
  const gateway = pairing.pc().identity;
  const pcEnrollment = f.manager.enrollPeer({
    grant: { ...f.grant, grantId: "gateway-grant", installationId: "gateway-installation" },
    peerId: "enrolled-pc", peerKind: "pc", publicKeyJwk: gateway.publicKeyJwk, publicKeyFingerprint: gateway.publicKeyFingerprint,
  });
  const config = { server: f.manager.identity, pcEnrollment, mobileEnrollment: f.manager.getPeer(mobile.options.peerId)! };
  let controlConnections = 0;
  const unused = () => { throw new Error("Device execution is outside remote owner receipt sharing"); };
  const controller = () => new RemoteAccessController({ store: runs, stateDir: dir, listenerPort, workspaceDisplayName: "Receipt test",
    managementCapability: capability, managementAllowedOrigins: [adminOrigin], now: () => now,
    deviceTasks: { listDevices: unused, getCapabilities: unused, getTaskStatus: unused, approveTask: unused, revokeTask: unused },
    ownerReceiptSocket: url => { controlConnections++; return f.options.createSocket(url); },
  });
  let pc = controller();
  const management = createServer((request, response) => { void pc.handleManagementRequest(request, response); });
  await new Promise<void>(resolve => management.listen(0, "127.0.0.1", resolve));
  const managementOrigin = "http://127.0.0.1:" + (management.address() as AddressInfo).port;
  const remoteOrigin = "http://127.0.0.1:" + listenerPort;
  const admin = (path = "", body?: unknown, csrf = pc.csrfToken) => fetch(managementOrigin + "/v1/mobile-access/receipt-sharing" + path, {
    method: body === undefined ? "GET" : "POST", headers: { Origin: adminOrigin, "X-Ling-Mobile-Management-Capability": capability,
      "X-Ling-CSRF-Token": csrf, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const request = async <T>(path: string, body?: unknown) => {
    const response = await fetch(remoteOrigin + path, { method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() as T };
  };
  const phoneClient = () => pairing.phone(false, { http: {
    getJson: (_origin, path) => request(path), postJson: (_origin, path, body) => request(path, body),
  }, artifactControlSocket: f.options.createSocket, webSocketFactory: () => new WebSocket("ws://127.0.0.1:" + listenerPort + "/v1/session") });
  let phone = await phoneClient();
  const task = { taskId: "verified-read", mobileOwnerId: mobile.options.peerId, targetDeviceId: "mobile-device",
    targetConnectionRevision: "conn-1", mobileJournalRevision: 3 };
  try {
    await pc.startIfEnabled();
    await phone.connect();
    const pending = await phone.prepareOwnerReceiptDelivery(task);
    assert.equal(pending.status, "pending");
    const { collaborationId } = pending.collaboration;
    assert.equal((await admin("/approve", { collaborationId })).status, 400);
    assert.equal((await admin("/server", config, "invalid-csrf")).status, 403);
    assert.equal((await admin("/server", { ...config, pcEnrollment: f.peer })).status, 400);
    assert.equal((await admin("/server", { ...config, mobileEnrollment: { ...config.mobileEnrollment, peerEpoch: 4 } })).status, 400);
    assert.equal((await admin("/server", config)).status, 200);
    assert.equal((await admin("/approve", { collaborationId })).status, 200);
    await assert.rejects(phone.prepareOwnerReceiptDelivery({ ...task, targetConnectionRevision: "conn-2" }));
    assert.equal(controlConnections, 0);
    const disconnected = new Promise<void>(done => {
      const unsubscribe = phone.subscribe(state => {
        if (state.connection === "reconnecting") { unsubscribe(); done(); }
      });
    });
    await pc.stop();
    await disconnected;
    const previous = new DatabaseSync(join(dir, "owner-receipts.sqlite"));
    previous.exec("ALTER TABLE owner_receipt_grants DROP COLUMN generation");
    previous.close();
    pc = controller();
    await pc.startIfEnabled();
    await phone.connect();
    const prepared = await phone.prepareOwnerReceiptDelivery({ ...task, mobileJournalRevision: 7 });
    assert.equal(prepared.status, "ready");
    if (prepared.status !== "ready") throw new Error("Approved relay missing");
    const receiptTask = prepared.collaboration.task;
    assert.equal(prepared.collaboration.collaborationId, collaborationId);
    assert.equal(prepared.pc.peerId, pcEnrollment.peerId);
    const bytes = randomBytes(130 * 1024 + 7);
    const contentSha256 = createHash("sha256").update(bytes).digest("hex");
    const reviewedArtifact = { task: receiptTask, sizeBytes: bytes.length, artifact: {
      artifactId: "package-1", packageIdentity: "org.ling.test", contentSha256, createdAt: now,
    } };
    // A receipt grant must not authorize any file, including one for the exact same task.
    await assert.rejects(phone.receiveArtifact(reviewedArtifact, () => { throw new Error("Unexpected artifact route"); }),
      /No matching artifact approval/);
    assert.equal(controlConnections, 1);
    const socket = await phone.connectOwnerReceiptControl({ pinnedIdentity: prepared.server, ...prepared.mobile,
      createSocket: f.options.createSocket, now: () => now });
    try {
      const adapter = await phone.connectOwnerReceiptRelay({ client: socket, relay: prepared.relay, authorization: () => ({
        serverId: prepared.server.serverId, collaborationId, pcId: prepared.pc.peerId, pcEpoch: prepared.pc.peerEpoch,
        mobileId: prepared.mobile.peerId, mobileEpoch: prepared.mobile.peerEpoch,
      }) });
      adapter.onEnvelope(() => { throw new Error("Unexpected envelope for the Mobile owner"); });
      const transport = new PcMobileSignedTransportManager({ verifier: { verify: () => false }, resolvePeerEpoch: () => 1 });
      const envelope = transport.createEnvelope({ collaborationId, transportId: "owner-receipt", nonce: "owner-nonce", sequence: 1,
        senderId: prepared.mobile.peerId, senderKind: "mobile", senderEpoch: prepared.mobile.peerEpoch,
        recipientId: prepared.pc.peerId, recipientKind: "pc", recipientEpoch: prepared.pc.peerEpoch, task: receiptTask,
        message: { schemaVersion: "1.0", collaborationId, task: receiptTask, messageId: "receipt-message", senderId: prepared.mobile.peerId,
          kind: "receipt", createdAt: now, sequence: 1, payload: { taskId: task.taskId, attemptId: "mobile-attempt", actionId: "read-1",
            status: "succeeded", mobileJournalRevision: 7, observedAt: now } },
        signer: { sign: unsigned => sign("sha256", pcMobileSignedTransportSigningBytesV1(unsigned),
          { key: mobile.keys.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url") },
      });
      await adapter.send(envelope);
      assert.equal((await (await admin()).json()).requests[0].collaboration.lastReceipt.attemptId, "mobile-attempt");
      assert.equal((await admin("/revoke", { collaborationId })).status, 200);
      await assert.rejects(adapter.send(envelope));
      const denied = await phone.prepareOwnerReceiptDelivery({ ...task, mobileJournalRevision: 7 });
      assert.equal(denied.status, "denied");
      assert.equal("lastReceipt" in denied.collaboration, false);
      adapter.close();
    } finally { await socket.close(); }
    await t.test("a reviewed artifact uses a one-use relay with independent Mobile and PC target readbacks", { timeout: 15_000 }, async () => {
      const selection = reviewedArtifact;
      const storage = new AsyncStorageMobileArtifactStagingStorage({
        async getItem(key) { const path = join(dir, key); return existsSync(path) ? readFileSync(path, "utf8") : null; },
        async setItem(key, value) { writeFileSync(join(dir, key), value); },
      });
      const verified = new Array<string>();
      const target = (role: string) => ({
        verify({ artifactBytes }: { artifactBytes: Uint8Array }) {
          assert.deepEqual(Buffer.from(artifactBytes), bytes);
          verified.push(role);
          return { verified: true as const, artifactId: selection.artifact.artifactId, targetDeviceId: task.targetDeviceId,
            targetConnectionRevision: task.targetConnectionRevision, contentSha256, verificationRef: role + "-readback" };
        },
      });
      const receive = (reviewed = selection) => receiveMobileArtifact(phone, storage, {
        selection: reviewed, verifier: target("mobile"), signal: AbortSignal.timeout(10_000),
      });
      assert.equal(phone.supportsArtifactDelivery, true);
      await assert.rejects(receive());
      const input = { selection, bytes, targetChannel: target("pc") };
      assert.throws(() => pc.offerArtifact({ ...input, bytes: Buffer.alloc(bytes.length) }), /digest/);
      const cancelled = pc.offerArtifact(input);
      cancelled.cancel();
      await assert.rejects(cancelled.completion, /cancelled/);
      await assert.rejects(receive());
      const delivery = pc.offerArtifact(input);
      await assert.rejects(receive({ ...selection, task: { ...receiptTask, workspaceBindingId: "other" } }), /artifact_delivery_unavailable/);
      await assert.rejects(
        receive({ ...selection, task: { ...receiptTask, mobileOwnerId: "another-mobile" } }),
        /No matching artifact approval/,
      );
      await assert.rejects(
        receive({ ...selection, task: { ...receiptTask, targetDeviceId: "another-device" } }),
        /No matching artifact approval/,
      );
      await assert.rejects(receive({ ...selection, task: { ...receiptTask, mobileJournalRevision: 8 } }));
      await assert.rejects(receive({ ...selection, task: { ...receiptTask, targetConnectionRevision: "changed" } }));
      await assert.rejects(receive({ ...selection, artifact: { ...selection.artifact, packageIdentity: "other" } }));
      assert.deepEqual(verified, []);
      const [sent, received] = await Promise.all([delivery.completion, receive()]);
      assert.equal(sent.state, "verified");
      assert.equal(sent.verificationRef, "pc-readback");
      assert.equal(received.verificationRef, "mobile-readback");
      assert.equal(sent.transferId, received.transferId);
      assert.deepEqual(verified, ["mobile", "pc"]);
      assert.deepEqual(Buffer.from(await new MobileArtifactStagingManagerV1({ storage }).readBytes(sent.transferId)), bytes);
      const db = new DatabaseSync(join(dir, "owner-receipts.sqlite"), { readOnly: true });
      try {
        const row = db.prepare("SELECT artifact_bytes FROM pc_mobile_artifact_transfers WHERE transfer_id=?").get(sent.transferId);
        assert.deepEqual(Buffer.from(row!.artifact_bytes as Uint8Array), bytes);
      } finally { db.close(); }
      await assert.rejects(receive());
      const aborted = pc.offerArtifact(input);
      const revoke = new AbortController();
      const aborting = receiveMobileArtifact(phone, storage, { selection, signal: revoke.signal, verifier: {
        verify({ artifactBytes }) {
          revoke.abort();
          return target("aborted").verify({ artifactBytes });
        },
      } });
      await Promise.all([assert.rejects(aborting), assert.rejects(aborted.completion)]);
      assert.deepEqual(verified, ["mobile", "pc", "aborted"]);
      const badReadback = pc.offerArtifact(input);
      const rejected = receiveMobileArtifact(phone, storage, { selection, verifier: {
        verify({ artifactBytes }) { return { ...target("mismatch").verify({ artifactBytes }), contentSha256: "a".repeat(64) }; },
      } });
      await Promise.all([assert.rejects(rejected, /verification/), assert.rejects(badReadback.completion)]);
      assert.deepEqual(verified, ["mobile", "pc", "aborted", "mismatch"]);
      assert.equal((await (await admin()).json()).requests[0].status, "denied");
    });
    phone.disconnect();
    await pc.stop();
    pc = controller();
    const rows = (await (await admin()).json()).requests;
    assert.equal(rows[0].status, "denied");
    assert.equal(rows[0].collaboration.lastReceipt.mobileJournalRevision, 7);
    assert.equal((await admin("/approve", { collaborationId })).status, 200);
    const moved = { ...config, server: { ...config.server, origin: "https://alternate.a11.test" } };
    const selection = await (await admin("/server", moved)).json();
    assert.equal(selection.requests[0].status, "pending");
    assert.equal(selection.requests[0].collaboration.collaborationId, collaborationId);
    assert.equal(selection.requests[0].collaboration.lastReceipt.mobileJournalRevision, 7);
    assert.equal(controlConnections, 4);
  } finally {
    phone.disconnect();
    await pc.stop();
    await new Promise<void>(resolve => management.close(() => resolve()));
    await f.listener.close();
    runs.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
