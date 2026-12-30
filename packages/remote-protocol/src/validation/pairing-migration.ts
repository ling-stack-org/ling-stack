import type {
  RemotePairingMigrationProposalV1,
  RemotePairingMigrationReceiptV1,
  RemoteRoutingProfileV1,
} from "@ling-stack/contracts";
import { RemoteProtocolError } from "../errors.js";
import {
  assertStrictKeys,
  expectHttpsOrigin,
  expectIdentifier,
  expectEs256Signature,
  expectRecord,
  expectRfc3339,
  expectSafeInteger,
  expectSha256,
} from "./primitives.js";

export function validateRemoteRoutingProfileV1(value: unknown): RemoteRoutingProfileV1 {
  const path = "$routingProfile";
  const record = expectRecord(value, path);
  assertStrictKeys(record, ["version", "revision", "gatewayOrigin", "gatewayId", "gatewayIdentityFingerprint", "updatedAt"], [], path);
  if (record.version !== 1) throw new RemoteProtocolError("invalid_field", "Unsupported routing profile version", `${path}.version`);
  return {
    version: 1,
    revision: expectSafeInteger(record.revision, `${path}.revision`, { minimum: 0 }),
    gatewayOrigin: expectHttpsOrigin(record.gatewayOrigin, `${path}.gatewayOrigin`),
    gatewayId: expectIdentifier(record.gatewayId, `${path}.gatewayId`),
    gatewayIdentityFingerprint: expectSha256(record.gatewayIdentityFingerprint, `${path}.gatewayIdentityFingerprint`),
    updatedAt: expectRfc3339(record.updatedAt, `${path}.updatedAt`),
  };
}

export function validateRemotePairingMigrationProposalV1(value: unknown): RemotePairingMigrationProposalV1 {
  const path = "$pairingMigrationProposal";
  const record = expectRecord(value, path);
  assertStrictKeys(record, [
    "version", "proposalId", "sourceGatewayOrigin", "sourceGatewayId", "sourceGatewayIdentityFingerprint",
    "targetGatewayOrigin", "targetGatewayId", "targetGatewayIdentityFingerprint", "deviceId", "deviceEpoch",
    "createdAt", "expiresAt", "gatewaySignature",
  ], ["retainedReceiptCursorDigest"], path);
  if (record.version !== 1) throw new RemoteProtocolError("invalid_field", "Unsupported pairing migration version", `${path}.version`);
  const createdAt = expectRfc3339(record.createdAt, `${path}.createdAt`);
  const expiresAt = expectRfc3339(record.expiresAt, `${path}.expiresAt`);
  if (Date.parse(expiresAt) <= Date.parse(createdAt)) throw new RemoteProtocolError("invalid_time", "Migration proposal expiry must be after creation", path);
  return {
    version: 1,
    proposalId: expectIdentifier(record.proposalId, `${path}.proposalId`),
    sourceGatewayOrigin: expectHttpsOrigin(record.sourceGatewayOrigin, `${path}.sourceGatewayOrigin`),
    sourceGatewayId: expectIdentifier(record.sourceGatewayId, `${path}.sourceGatewayId`),
    sourceGatewayIdentityFingerprint: expectSha256(record.sourceGatewayIdentityFingerprint, `${path}.sourceGatewayIdentityFingerprint`),
    targetGatewayOrigin: expectHttpsOrigin(record.targetGatewayOrigin, `${path}.targetGatewayOrigin`),
    targetGatewayId: expectIdentifier(record.targetGatewayId, `${path}.targetGatewayId`),
    targetGatewayIdentityFingerprint: expectSha256(record.targetGatewayIdentityFingerprint, `${path}.targetGatewayIdentityFingerprint`),
    deviceId: expectIdentifier(record.deviceId, `${path}.deviceId`),
    deviceEpoch: expectSafeInteger(record.deviceEpoch, `${path}.deviceEpoch`, { minimum: 1 }),
    ...(record.retainedReceiptCursorDigest === undefined ? {} : {
      retainedReceiptCursorDigest: expectSha256(record.retainedReceiptCursorDigest, `${path}.retainedReceiptCursorDigest`),
    }),
    createdAt,
    expiresAt,
    gatewaySignature: expectEs256Signature(record.gatewaySignature, `${path}.gatewaySignature`),
  };
}

export function validateRemotePairingMigrationReceiptV1(value: unknown): RemotePairingMigrationReceiptV1 {
  const path = "$pairingMigrationReceipt";
  const record = expectRecord(value, path);
  assertStrictKeys(record, [
    "version", "proposalId", "routingRevision", "sourceGatewayOrigin", "targetGatewayOrigin", "gatewayId",
    "gatewayIdentityFingerprint", "deviceId", "deviceEpoch", "committedAt", "gatewaySignature",
  ], ["retainedReceiptCursorDigest"], path);
  if (record.version !== 1) throw new RemoteProtocolError("invalid_field", "Unsupported pairing migration receipt version", `${path}.version`);
  return {
    version: 1,
    proposalId: expectIdentifier(record.proposalId, `${path}.proposalId`),
    routingRevision: expectSafeInteger(record.routingRevision, `${path}.routingRevision`, { minimum: 1 }),
    sourceGatewayOrigin: expectHttpsOrigin(record.sourceGatewayOrigin, `${path}.sourceGatewayOrigin`),
    targetGatewayOrigin: expectHttpsOrigin(record.targetGatewayOrigin, `${path}.targetGatewayOrigin`),
    gatewayId: expectIdentifier(record.gatewayId, `${path}.gatewayId`),
    gatewayIdentityFingerprint: expectSha256(record.gatewayIdentityFingerprint, `${path}.gatewayIdentityFingerprint`),
    deviceId: expectIdentifier(record.deviceId, `${path}.deviceId`),
    deviceEpoch: expectSafeInteger(record.deviceEpoch, `${path}.deviceEpoch`, { minimum: 1 }),
    ...(record.retainedReceiptCursorDigest === undefined ? {} : {
      retainedReceiptCursorDigest: expectSha256(record.retainedReceiptCursorDigest, `${path}.retainedReceiptCursorDigest`),
    }),
    committedAt: expectRfc3339(record.committedAt, `${path}.committedAt`),
    gatewaySignature: expectEs256Signature(record.gatewaySignature, `${path}.gatewaySignature`),
  };
}
