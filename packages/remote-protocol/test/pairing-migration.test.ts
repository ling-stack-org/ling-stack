import assert from "node:assert/strict";
import test from "node:test";
import {
  pairingMigrationProposalSigningBytes,
  pairingMigrationReceiptSigningBytes,
  validateRemotePairingMigrationProposalV1,
  validateRemotePairingMigrationReceiptV1,
  validateRemoteRoutingProfileV1,
} from "../dist/index.js";
import { fixture } from "./canonical-signing-fixture.ts";

const fingerprint = fixture.gatewayIdentity.fingerprint;
const digest = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const signature = fixture.authProof.signatureBase64Url;

test("pairing migration contracts validate strict route identity and retained cursor digest", () => {
  const proposal = {
    version: 1 as const,
    proposalId: "pairing_migration_1",
    sourceGatewayOrigin: "https://old.example",
    sourceGatewayId: "gateway-1",
    sourceGatewayIdentityFingerprint: fingerprint,
    targetGatewayOrigin: "https://new.example",
    targetGatewayId: "gateway-1",
    targetGatewayIdentityFingerprint: fingerprint,
    deviceId: "iphone-1",
    deviceEpoch: 2,
    retainedReceiptCursorDigest: digest,
    createdAt: "2026-07-19T10:00:00.000Z",
    expiresAt: "2026-07-19T10:05:00.000Z",
    gatewaySignature: signature,
  };
  assert.deepEqual(validateRemotePairingMigrationProposalV1(proposal), proposal);
  assert.throws(() => validateRemotePairingMigrationProposalV1({ ...proposal, extra: true }), /unknown field/);
  const { gatewaySignature: _proposalSignature, ...unsignedProposal } = proposal;
  assert.ok(pairingMigrationProposalSigningBytes(unsignedProposal).byteLength > 0);

  const profile = {
    version: 1 as const,
    revision: 3,
    gatewayOrigin: "https://new.example",
    gatewayId: "gateway-1",
    gatewayIdentityFingerprint: fingerprint,
    updatedAt: "2026-07-19T10:01:00.000Z",
  };
  assert.deepEqual(validateRemoteRoutingProfileV1(profile), profile);

  const receipt = {
    version: 1 as const,
    proposalId: proposal.proposalId,
    routingRevision: 3,
    sourceGatewayOrigin: proposal.sourceGatewayOrigin,
    targetGatewayOrigin: proposal.targetGatewayOrigin,
    gatewayId: proposal.targetGatewayId,
    gatewayIdentityFingerprint: fingerprint,
    deviceId: proposal.deviceId,
    deviceEpoch: proposal.deviceEpoch,
    retainedReceiptCursorDigest: digest,
    committedAt: "2026-07-19T10:01:00.000Z",
    gatewaySignature: signature,
  };
  assert.deepEqual(validateRemotePairingMigrationReceiptV1(receipt), receipt);
  const { gatewaySignature: _receiptSignature, ...unsignedReceipt } = receipt;
  assert.ok(pairingMigrationReceiptSigningBytes(unsignedReceipt).byteLength > 0);
});
