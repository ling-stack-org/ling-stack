import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  LingServerConnectivityError,
  LingServerConnectivityManager,
} from "../dist/ling-server-connectivity.js";
import { SqliteLingServerConnectivityStore } from "../dist/storage/sqlite/ling-server-connectivity-store.js";

const identity = {
  version: 1 as const,
  serverId: "server-1",
  origin: "https://ling-server.example.com",
  algorithm: "ES256" as const,
  publicKeyJwk: { kty: "EC" as const, crv: "P-256" as const, x: "x", y: "y" },
  publicKeyFingerprint: "fingerprint-1",
  identityEpoch: 2,
};

function fixture() {
  let now = "2026-11-29T12:00:00.000Z";
  const manager = new LingServerConnectivityManager({
    identity,
    now: () => now,
    signer: { sign: (kind, unsigned) => `${kind}:${JSON.stringify(unsigned)}` },
    relayCredentialIssuer: { issue: ({ routeId }) => `relay:${routeId}` },
  });
  const grant = (id: string) => ({
    version: 1 as const,
    grantId: id,
    serverId: identity.serverId,
    installationId: "installation-1",
    issuedAt: now,
    expiresAt: "2026-11-29T12:05:00.000Z",
    grantNonce: `nonce-${id}`,
    serverSignature: "server-signature",
  });
  return { manager, grant, setNow: (value: string) => { now = value; } };
}

test("Ling Server manager consumes grants once and binds route leases to the peer epoch", () => {
  const f = fixture();
  const enrollment = f.manager.enrollPeer({
    grant: f.grant("grant-1"), peerId: "peer-1", peerKind: "mobile",
    publicKeyJwk: identity.publicKeyJwk, publicKeyFingerprint: "peer-fingerprint",
  });
  assert.equal(enrollment.peerEpoch, 1);
  assert.equal(f.manager.listPeers().length, 1);
  const otherInstallation = { ...f.grant("grant-other"), installationId: "installation-2" };
  assert.throws(() => f.manager.enrollPeer({
    grant: otherInstallation, peerId: enrollment.peerId, peerKind: "pc",
    publicKeyJwk: identity.publicKeyJwk, publicKeyFingerprint: "second-key",
  }), (error: unknown) => error instanceof LingServerConnectivityError && error.code === "peer_already_enrolled");
  assert.deepEqual(f.manager.getPeer(enrollment.peerId), enrollment);
  assert.throws(() => f.manager.enrollPeer({
    grant: f.grant("grant-1"), peerId: "peer-2", peerKind: "pc",
    publicKeyJwk: identity.publicKeyJwk, publicKeyFingerprint: "peer-fingerprint-2",
  }), (error: unknown) => error instanceof LingServerConnectivityError && error.code === "grant_replayed");

  const direct = f.manager.issueRouteLease({ peerId: "peer-1", kind: "lan_direct", routeMetadataDigest: "digest-1", ttlMs: 60_000 });
  assert.equal(direct.peerEpoch, enrollment.peerEpoch);
  assert.equal("relayCredential" in direct, false);
  assert.equal(f.manager.requireActiveRoute(direct.routeId).routeId, direct.routeId);
  const relay = f.manager.issueRouteLease({ peerId: "peer-1", kind: "relay", routeMetadataDigest: "digest-2", ttlMs: 60_000 });
  assert.match(relay.relayCredential ?? "", /^relay:route_/u);
  f.setNow("2026-11-29T12:01:00.000Z");
  assert.throws(() => f.manager.requireActiveRoute(direct.routeId), (error: unknown) => error instanceof LingServerConnectivityError && error.code === "route_expired");
});

test("resume is idempotent by nonce and revocation fences routes and cursors", () => {
  const f = fixture();
  const enrollment = f.manager.enrollPeer({
    grant: f.grant("grant-1"), peerId: "peer-1", peerKind: "pc",
    publicKeyJwk: identity.publicKeyJwk, publicKeyFingerprint: "peer-fingerprint",
  });
  const request = {
    version: 1 as const, serverId: identity.serverId, peerId: enrollment.peerId,
    peerEpoch: enrollment.peerEpoch, cursors: [{ streamId: "stream-1", snapshotId: "snapshot-1", lastAckServerSeq: 4, hasMaterializedSnapshot: true as const }],
    requestedAt: "2026-11-29T12:00:01.000Z", requestNonce: "request-1", peerSignature: "peer-signature",
  };
  const first = f.manager.resume(request);
  assert.equal(f.manager.resume({ ...request }), first);
  assert.throws(() => f.manager.resume({ ...request, cursors: [{ ...request.cursors[0], lastAckServerSeq: 5 }] }), (error: unknown) => error instanceof LingServerConnectivityError && error.code === "resume_conflict");

  const revocation = f.manager.revokePeer(enrollment.peerId, "operator_requested");
  assert.equal(revocation.revocationEpoch, enrollment.peerEpoch + 1);
  assert.throws(() => f.manager.issueRouteLease({ peerId: enrollment.peerId, kind: "cross_network_direct", routeMetadataDigest: "digest-3", ttlMs: 60_000 }), (error: unknown) => error instanceof LingServerConnectivityError && error.code === "peer_revoked");
  assert.throws(() => f.manager.requireActiveRoute("route_missing"), (error: unknown) => error instanceof LingServerConnectivityError && error.code === "invalid_request");
  assert.throws(() => f.manager.resume({ ...request, requestNonce: "request-2" }), (error: unknown) => error instanceof LingServerConnectivityError && error.code === "peer_revoked");

  f.setNow("2026-11-29T12:01:00.000Z");
  const renewed = f.manager.enrollPeer({
    grant: f.grant("grant-2"), peerId: enrollment.peerId, peerKind: "pc",
    publicKeyJwk: identity.publicKeyJwk, publicKeyFingerprint: "peer-fingerprint",
  });
  assert.equal(renewed.peerEpoch, enrollment.peerEpoch + 1);
  assert.equal(f.manager.getRevocation(enrollment.peerId), undefined);
  assert.doesNotThrow(() => f.manager.issueRouteLease({
    peerId: renewed.peerId, kind: "lan_direct", routeMetadataDigest: "digest-renewed", ttlMs: 60_000,
  }));
});

test("peer revocation notifies registered listeners after durable state changes", () => {
  const f = fixture();
  const enrollment = f.manager.enrollPeer({
    grant: f.grant("grant-listener"), peerId: "peer-listener", peerKind: "pc",
    publicKeyJwk: identity.publicKeyJwk, publicKeyFingerprint: "peer-listener-fingerprint",
  });
  const events: string[] = [];
  const unsubscribe = f.manager.onPeerRevoked(revocation => {
    events.push(`${revocation.peerId}:${revocation.revocationEpoch}`);
    assert.equal(f.manager.getRevocation(revocation.peerId)?.revocationEpoch, revocation.revocationEpoch);
    assert.equal(f.manager.getPeer(revocation.peerId)?.peerEpoch, enrollment.peerEpoch);
  });
  try {
    const revocation = f.manager.revokePeer(enrollment.peerId, "operator_requested");
    assert.deepEqual(events, [`${enrollment.peerId}:${revocation.revocationEpoch}`]);
  } finally {
    unsubscribe();
  }
  f.manager.revokePeer(enrollment.peerId, "operator_requested");
  assert.deepEqual(events, [`${enrollment.peerId}:${enrollment.peerEpoch + 1}`]);
});

test("route and enrollment lifetimes stay within server limits", () => {
  const f = fixture();
  assert.throws(() => f.manager.enrollPeer({
    grant: { ...f.grant("grant-long"), expiresAt: "2026-11-29T13:00:00.000Z" }, peerId: "peer-1", peerKind: "mobile",
    publicKeyJwk: identity.publicKeyJwk, publicKeyFingerprint: "peer-fingerprint",
  }), (error: unknown) => error instanceof LingServerConnectivityError && error.code === "invalid_request");
  const enrollment = f.manager.enrollPeer({
    grant: f.grant("grant-1"), peerId: "peer-1", peerKind: "mobile",
    publicKeyJwk: identity.publicKeyJwk, publicKeyFingerprint: "peer-fingerprint",
  });
  assert.throws(() => f.manager.issueRouteLease({ peerId: enrollment.peerId, kind: "lan_direct", routeMetadataDigest: "digest", ttlMs: 10 * 60_000 + 1 }), (error: unknown) => error instanceof LingServerConnectivityError && error.code === "limit_exceeded");
});

test("sqlite server store reopens peer epoch, route lease, and resume replay state", () => {
  const directory = mkdtempSync(join(tmpdir(), "ling-server-connectivity-"));
  const databasePath = join(directory, "server.sqlite");
  try {
    const firstStore = new SqliteLingServerConnectivityStore({ databasePath });
    const first = new LingServerConnectivityManager({
      identity,
      store: firstStore,
      now: () => "2026-11-29T12:00:00.000Z",
      signer: { sign: (kind, unsigned) => `${kind}:${JSON.stringify(unsigned)}` },
      relayCredentialIssuer: { issue: ({ routeId }) => `relay:${routeId}` },
    });
    firstStore.database.exec(`CREATE TRIGGER fail_test_peer BEFORE INSERT ON ling_server_peers
      BEGIN SELECT RAISE(ABORT, 'injected peer write failure'); END`);
    const input = {
      grant: {
        version: 1 as const, grantId: "grant-durable", serverId: identity.serverId, installationId: "installation-1",
        issuedAt: "2026-11-29T12:00:00.000Z", expiresAt: "2026-11-29T12:05:00.000Z", grantNonce: "nonce-durable", serverSignature: "server-signature",
      },
      peerId: "peer-durable", peerKind: "mobile" as const, publicKeyJwk: identity.publicKeyJwk, publicKeyFingerprint: "peer-fingerprint",
    };
    assert.throws(() => first.enrollPeer(input), /injected peer write failure/);
    assert.equal(firstStore.hasUsedGrant(input.grant.grantId), false);
    firstStore.database.exec("DROP TRIGGER fail_test_peer");
    const enrollment = first.enrollPeer(input);
    const route = first.issueRouteLease({ peerId: enrollment.peerId, kind: "relay", routeMetadataDigest: "digest-durable", ttlMs: 60_000 });
    const request = {
      version: 1 as const, serverId: identity.serverId, peerId: enrollment.peerId, peerEpoch: enrollment.peerEpoch,
      cursors: [{ streamId: "stream-durable", snapshotId: "snapshot-durable", lastAckServerSeq: 2, hasMaterializedSnapshot: true as const }],
      requestedAt: "2026-11-29T12:00:00.000Z", requestNonce: "resume-durable", peerSignature: "peer-signature",
    };
    const receipt = first.resume(request);
    firstStore.close();

    const secondStore = new SqliteLingServerConnectivityStore({ databasePath });
    const second = new LingServerConnectivityManager({
      identity,
      store: secondStore,
      now: () => "2026-11-29T12:00:01.000Z",
      signer: { sign: (kind, unsigned) => `${kind}:${JSON.stringify(unsigned)}` },
      relayCredentialIssuer: { issue: ({ routeId }) => `relay:${routeId}` },
    });
    assert.equal(second.getPeer("peer-durable")?.peerEpoch, 1);
    assert.equal(second.getRoute(route.routeId)?.routeId, route.routeId);
    assert.deepEqual(second.resume(request), receipt);
    secondStore.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
