import assert from "node:assert/strict";
import { createHash, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import { connect as connectTls } from "node:tls";
import test from "node:test";
import { WebSocket } from "ws";
import {
  LingServerConnectivityManager,
  LingServerSignalingManager,
} from "@ling-stack/core";
import type {
  LingServerEnrollmentGrantV1,
  LingServerIdentityV1,
  RemoteP256PublicJwkV1,
} from "@ling-stack/contracts";
import {
  connectLingServerWebSocketV1,
  directWebRtcRouteMetadataDigestV1,
  fingerprintPublicJwkSync,
  lingServerPeerEnrollmentSigningBytes,
  lingServerPeerRevocationSigningBytes,
  lingServerResumeReceiptSigningBytes,
  lingServerRouteLeaseSigningBytes,
  openPairedWebRtcDataChannelV1,
  type PairedWebRtcRouteV1,
  type PcMobilePairAuthorityV1,
} from "@ling-stack/remote-protocol";
import { createRequire } from "node:module";
import { LingServerControlPlaneServer } from "../dist/features/ling-server/control-plane-server.js";
import { createA11EphemeralTlsFixture } from "./support/a11-ephemeral-tls-fixture.mjs";

const require = createRequire(import.meta.url);
const wrtc = require("@roamhq/wrtc") as {
  RTCPeerConnection: new (configuration: RTCConfiguration) => RTCPeerConnection;
};

function publicJwk(key: KeyObject): RemoteP256PublicJwkV1 {
  return key.export({ format: "jwk" }) as RemoteP256PublicJwkV1;
}

function signBase64(privateKey: KeyObject, bytes: Uint8Array): string {
  return sign("sha256", bytes, { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
}

function verifyBase64(publicKey: RemoteP256PublicJwkV1, bytes: Uint8Array, signature: string): boolean {
  return verify("sha256", bytes, {
    key: createPublicKey({ key: publicKey, format: "jwk" }),
    dsaEncoding: "ieee-p1363",
  }, Buffer.from(signature, "base64url"));
}

function grant(serverId: string, installationId: string, grantId: string, now: string): LingServerEnrollmentGrantV1 {
  return {
    version: 1,
    grantId,
    serverId,
    installationId,
    issuedAt: now,
    expiresAt: new Date(Date.parse(now) + 9 * 60_000).toISOString(),
    grantNonce: `${grantId}-nonce`,
    serverSignature: "unused-direct-manager-fixture",
  };
}

function waitMessage(channel: RTCDataChannel): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("native_webrtc_message_timeout")), 15_000);
    channel.addEventListener("message", event => {
      clearTimeout(timer);
      resolve(String(event.data));
    }, { once: true });
  });
}

test("Ling Server route lease and signaling carry native WebRTC bytes", async t => {
  const now = () => new Date().toISOString();
  const serverKeys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pcKeys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const mobileKeys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const serverPublicKeyJwk = publicJwk(serverKeys.publicKey);
  const pcPublicKeyJwk = publicJwk(pcKeys.publicKey);
  const mobilePublicKeyJwk = publicJwk(mobileKeys.publicKey);
  const serverIdentity: LingServerIdentityV1 = {
    version: 1,
    serverId: "native-webrtc-server",
    origin: "https://control.a11.test",
    algorithm: "ES256",
    publicKeyJwk: serverPublicKeyJwk,
    publicKeyFingerprint: fingerprintPublicJwkSync(serverPublicKeyJwk),
    identityEpoch: 1,
  };
  const manager = new LingServerConnectivityManager({
    identity: serverIdentity,
    now,
    signer: {
      sign(kind, unsigned) {
        const bytes = kind === "peer_enrollment"
          ? lingServerPeerEnrollmentSigningBytes(unsigned as never)
          : kind === "route_lease"
            ? lingServerRouteLeaseSigningBytes(unsigned as never)
            : kind === "peer_revocation"
              ? lingServerPeerRevocationSigningBytes(unsigned as never)
              : lingServerResumeReceiptSigningBytes(unsigned as never);
        return signBase64(serverKeys.privateKey, bytes);
      },
    },
  });
  const pcEnrollment = manager.enrollPeer({
    grant: grant(serverIdentity.serverId, "pc-installation", "pc-grant", now()),
    peerId: "native-pc",
    peerKind: "pc",
    publicKeyJwk: pcPublicKeyJwk,
    publicKeyFingerprint: fingerprintPublicJwkSync(pcPublicKeyJwk),
  });
  const mobileEnrollment = manager.enrollPeer({
    grant: grant(serverIdentity.serverId, "mobile-installation", "mobile-grant", now()),
    peerId: "native-mobile",
    peerKind: "mobile",
    publicKeyJwk: mobilePublicKeyJwk,
    publicKeyFingerprint: fingerprintPublicJwkSync(mobilePublicKeyJwk),
  });
  const tls = createA11EphemeralTlsFixture();
  const signaling = new LingServerSignalingManager({ serverId: serverIdentity.serverId, now });
  const listener = new LingServerControlPlaneServer({
    manager,
    signaling,
    tls: { key: tls.key.export({ format: "pem", type: "pkcs8" }), cert: tls.cert },
    host: "127.0.0.1",
  });
  const address = await listener.listen();
  t.after(async () => listener.close());
  const socket = (url: string) => new WebSocket(url, {
    createConnection: () => connectTls({
      host: address.host,
      port: address.port,
      servername: "control.a11.test",
      ca: tls.cert,
      rejectUnauthorized: true,
    }),
  }) as unknown as globalThis.WebSocket;
  const connect = (peerId: string, peerKind: "pc" | "mobile", privateKey: KeyObject, enrollment: typeof pcEnrollment) =>
    connectLingServerWebSocketV1({
      pinnedIdentity: serverIdentity,
      peerId,
      peerKind,
      peerEpoch: enrollment.peerEpoch,
      createSocket: socket,
      signer: { sign: async bytes => signBase64(privateKey, bytes) },
      now,
      timeoutMs: 5_000,
    });
  const pcClient = await connect(pcEnrollment.peerId, "pc", pcKeys.privateKey, pcEnrollment);
  const mobileClient = await connect(mobileEnrollment.peerId, "mobile", mobileKeys.privateKey, mobileEnrollment);
  t.after(async () => {
    await Promise.allSettled([pcClient.close(), mobileClient.close()]);
  });
  const routeMetadataDigest = directWebRtcRouteMetadataDigestV1([]);
  const lease = await pcClient.requestRouteLease({ kind: "lan_direct", routeMetadataDigest, ttlMs: 60_000 });
  const initialSession = await pcClient.createSignalingSession({ routeId: lease.routeId, responderPeerId: mobileEnrollment.peerId, ttlMs: 60_000 });
  const pair = (role: "pc" | "mobile"): PcMobilePairAuthorityV1 => {
    const privateKey = role === "pc" ? pcKeys.privateKey : mobileKeys.privateKey;
    const remotePublicKey = role === "pc" ? mobilePublicKeyJwk : pcPublicKeyJwk;
    return {
      role,
      read: () => ({
        gatewayOrigin: serverIdentity.origin,
        gatewayId: "native-webrtc-gateway",
        gatewayFingerprint: fingerprintPublicJwkSync(pcPublicKeyJwk),
        deviceId: "native-mobile-device",
        deviceEpoch: 1,
        deviceFingerprint: fingerprintPublicJwkSync(mobilePublicKeyJwk),
      }),
      sign: async bytes => signBase64(privateKey, bytes),
      verifyPeer: async (bytes, signature) => verifyBase64(remotePublicKey, bytes, signature),
    };
  };
  const pcRoute: PairedWebRtcRouteV1 = {
    client: pcClient,
    server: serverIdentity,
    pcEnrollment,
    mobileEnrollment,
    lease,
    session: initialSession,
    signal: new AbortController().signal,
    createConnection: (configuration: RTCConfiguration) => new wrtc.RTCPeerConnection(configuration),
    dataChannelLimitSentinel: 65535,
  };
  const pcOpened = openPairedWebRtcDataChannelV1(pcRoute, pair("pc"));
  await new Promise(resolve => setTimeout(resolve, 100));
  const mobileOpened = openPairedWebRtcDataChannelV1({
    ...pcRoute,
    client: mobileClient,
    session: { ...initialSession, state: "answer_pending", lastSequence: 1, revision: initialSession.revision + 1 },
  }, pair("mobile"));
  const [pc, mobile] = await Promise.all([pcOpened, mobileOpened]);
  assert.equal(pc.channel.readyState, "open");
  assert.equal(mobile.channel.readyState, "open");
  const forward = JSON.stringify({ schema: "ling.native.webrtc.route.v1", direction: "pc-to-mobile", bytes: "forward" });
  const reverse = JSON.stringify({ schema: "ling.native.webrtc.route.v1", direction: "mobile-to-pc", bytes: "reverse" });
  const mobileMessage = waitMessage(mobile.channel);
  pc.channel.send(forward);
  assert.equal(await mobileMessage, forward);
  const pcMessage = waitMessage(pc.channel);
  mobile.channel.send(reverse);
  assert.equal(await pcMessage, reverse);
  const artifact = {
    schema: "ling.native.webrtc.route-loopback.v1",
    routeKind: lease.kind,
    routeId: lease.routeId,
    sessionId: initialSession.sessionId,
    pcPeer: pcEnrollment.peerId,
    mobilePeer: mobileEnrollment.peerId,
    forwardSha256: createHash("sha256").update(forward).digest("hex"),
    reverseSha256: createHash("sha256").update(reverse).digest("hex"),
  };
  console.log(JSON.stringify(artifact));
  pc.close();
  mobile.close();
});
