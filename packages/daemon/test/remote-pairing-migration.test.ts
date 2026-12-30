import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { decodeBase64Url, fingerprintPublicJwkSync, pairingMigrationProposalSigningBytes, pairingMigrationReceiptSigningBytes } from "@ling-stack/remote-protocol";
import { RemotePairingAuthService, createRemoteGatewayIdentity } from "../dist/features/remote-access/pairing-auth-service.js";
import { RemoteAccessStateStore } from "../dist/features/remote-access/state-store.js";

test("pairing migration commits an identity-pinned routing profile and survives reopen", () => {
  const stateDir = mkdtempSync(join(tmpdir(), "ling-pairing-migration-"));
  try {
    const now = () => "2026-07-19T10:00:00.000Z";
    const store = new RemoteAccessStateStore({ stateDir, listenerPort: 4411, createIdentity: createRemoteGatewayIdentity, now });
    const identity = store.readOrCreateIdentity();
    const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const publicKeyJwk = publicKey.export({ format: "jwk" }) as { kty: "EC"; crv: "P-256"; x: string; y: string };
    const deviceFingerprint = fingerprintPublicJwkSync(publicKeyJwk);
    store.updateState((current) => ({
      ...current,
      enabled: true,
      gatewayOrigin: "https://old.example",
      deviceEpoch: 2,
      retainedReceiptCursorDigest: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      pairedDevice: {
        deviceId: "iphone-1", displayName: "Test", platform: "ios", publicKeyJwk,
        publicKeyFingerprint: deviceFingerprint, deviceEpoch: 2, pairedAt: now(),
      },
    }));
    const service = new RemotePairingAuthService({ stateStore: store, now });
    const proposal = service.createPairingMigrationProposal({
      targetGatewayOrigin: "https://new.example",
      targetGatewayId: identity.gatewayId,
      targetGatewayIdentityFingerprint: identity.publicKeyFingerprint,
      deviceEpoch: 2,
      retainedReceiptCursorDigest: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    });
    assert.equal(proposal.sourceGatewayOrigin, "https://old.example");
    assert.notEqual(proposal.gatewaySignature, "");
    const { gatewaySignature: _proposalSignature, ...unsignedProposal } = proposal;
    assert.equal(verify("sha256", pairingMigrationProposalSigningBytes(unsignedProposal), {
      key: createPublicKey({ key: identity.publicKeyJwk, format: "jwk" }), dsaEncoding: "ieee-p1363",
    }, decodeBase64Url(proposal.gatewaySignature)), true);
    const reopenedService = new RemotePairingAuthService({
      stateStore: new RemoteAccessStateStore({ stateDir, listenerPort: 4411, createIdentity: createRemoteGatewayIdentity, now }),
      now,
    });
    const receipt = reopenedService.confirmPairingMigration(proposal.proposalId);
    assert.equal(receipt.targetGatewayOrigin, "https://new.example");
    assert.equal(receipt.routingRevision, 1);
    assert.notEqual(receipt.gatewaySignature, "");
    const { gatewaySignature: _receiptSignature, ...unsignedReceipt } = receipt;
    assert.equal(verify("sha256", pairingMigrationReceiptSigningBytes(unsignedReceipt), {
      key: createPublicKey({ key: identity.publicKeyJwk, format: "jwk" }), dsaEncoding: "ieee-p1363",
    }, decodeBase64Url(receipt.gatewaySignature)), true);

    const reopened = new RemoteAccessStateStore({ stateDir, listenerPort: 4411, createIdentity: createRemoteGatewayIdentity, now });
    const state = reopened.readState();
    assert.equal(state.gatewayOrigin, "https://new.example");
    assert.equal(state.routingProfile?.revision, 1);
    assert.equal(state.routingProfile?.gatewayIdentityFingerprint, identity.publicKeyFingerprint);
    const committed = readFileSync(reopened.statePath);
    const retry = new RemotePairingAuthService({
      stateStore: reopened, now: () => "2026-07-19T10:10:00.000Z",
    });
    assert.deepEqual(retry.confirmPairingMigration(proposal.proposalId), receipt);
    assert.deepEqual(readFileSync(reopened.statePath), committed);
    assert.throws(() => retry.confirmPairingMigration("unknown-proposal"), /proposal is missing/);
    retry.revokeDevice();
    assert.throws(() => retry.confirmPairingMigration(proposal.proposalId), /proposal is missing/);
    assert.equal(reopened.readState().routingProfile, undefined);
    assert.equal(reopened.readState().retainedReceiptCursorDigest, undefined);
  } finally {
    rmSync(stateDir, { recursive: true, force: true });
  }
});

test("migration uses only the current signed proposal, refreshes the route once and retires superseded receipts", t => {
  const stateDir = mkdtempSync(join(tmpdir(), "ling-pairing-migration-"));
  t.after(() => rmSync(stateDir, { recursive: true, force: true }));
  let time = "2026-07-19T10:00:00.000Z";
  const now = () => time;
  const store = new RemoteAccessStateStore({ stateDir, listenerPort: 4411, createIdentity: createRemoteGatewayIdentity, now });
  const identity = store.readOrCreateIdentity();
  store.updateState(current => ({ ...current, enabled: true, gatewayOrigin: "https://old.example", deviceEpoch: 1,
    pairedDevice: { deviceId: "iphone-1", displayName: "Test", platform: "ios", publicKeyJwk: identity.publicKeyJwk,
      publicKeyFingerprint: identity.publicKeyFingerprint, deviceEpoch: 1, pairedAt: now() } }));
  const changes: string[] = [];
  const service = new RemotePairingAuthService({ stateStore: store, now, onSecurityStateChanged: reason => changes.push(reason) });
  const propose = (targetGatewayOrigin: string) => service.createPairingMigrationProposal({
    targetGatewayOrigin, targetGatewayId: identity.gatewayId, targetGatewayIdentityFingerprint: identity.publicKeyFingerprint, deviceEpoch: 1,
  });
  const withdrawn = propose("https://new.example");
  store.updateState(current => ({ ...current, pendingPairingMigration: undefined }));
  assert.throws(() => service.confirmPairingMigration(withdrawn.proposalId), /proposal is missing/);
  const changed = propose("https://new.example");
  store.updateState(current => ({
    ...current, pendingPairingMigration: { ...changed, targetGatewayOrigin: "https://other.example" },
  }));
  assert.throws(() => service.confirmPairingMigration(changed.proposalId), /signature/);
  const expired = propose("https://new.example");
  time = expired.expiresAt;
  assert.throws(() => service.confirmPairingMigration(expired.proposalId), /expired/);
  assert.deepEqual(changes, []);
  assert.equal(store.readState().gatewayOrigin, "https://old.example");

  const first = propose("https://new.example");
  const receipt = service.confirmPairingMigration(first.proposalId);
  const second = propose("https://old.example");
  assert.deepEqual(service.confirmPairingMigration(first.proposalId), receipt);
  assert.deepEqual(changes, ["migrated"]);
  assert.equal(service.confirmPairingMigration(second.proposalId).routingRevision, 2);
  assert.throws(() => service.confirmPairingMigration(first.proposalId), /proposal is missing/);
  assert.deepEqual(changes, ["migrated", "migrated"]);
  service.disable();
  assert.throws(() => service.confirmPairingMigration(second.proposalId), /disabled/);
  assert.equal(store.readState().routingProfile, undefined);
  service.enable("https://re-enabled.example");
  assert.equal(store.readState().gatewayOrigin, "https://re-enabled.example");
});

test("pairing migration rejects key and epoch drift before commit", () => {
  const stateDir = mkdtempSync(join(tmpdir(), "ling-pairing-migration-"));
  try {
    const now = () => "2026-07-19T10:00:00.000Z";
    const store = new RemoteAccessStateStore({ stateDir, listenerPort: 4411, createIdentity: createRemoteGatewayIdentity, now });
    const identity = store.readOrCreateIdentity();
    store.updateState((current) => ({ ...current, enabled: true, gatewayOrigin: "https://old.example", deviceEpoch: 1,
      pairedDevice: { deviceId: "iphone-1", displayName: "Test", platform: "ios", publicKeyJwk: identity.publicKeyJwk,
        publicKeyFingerprint: identity.publicKeyFingerprint, deviceEpoch: 1, pairedAt: now() } }));
    const service = new RemotePairingAuthService({ stateStore: store, now });
    assert.throws(() => service.createPairingMigrationProposal({ targetGatewayOrigin: "https://new.example",
      targetGatewayId: identity.gatewayId, targetGatewayIdentityFingerprint: "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE",
      deviceEpoch: 1 }), /identity does not match/);
    assert.throws(() => service.createPairingMigrationProposal({ targetGatewayOrigin: "https://new.example",
      targetGatewayId: identity.gatewayId, targetGatewayIdentityFingerprint: identity.publicKeyFingerprint,
      deviceEpoch: 2 }), /epoch is stale/);
  } finally {
    rmSync(stateDir, { recursive: true, force: true });
  }
});
