import assert from "node:assert/strict";
import test from "node:test";

import {
  DEVICE_CONTRACT_MAJOR_V1,
  isAdapterManifestV1,
  isDeviceActionRequestV1,
  isDeviceCapabilitySnapshotV1,
  isDeviceIdentityV1,
} from "../dist/device.js";
import { isDeviceRecoveryPlanV1 } from "../dist/device-recovery.js";

const identity = {
  id: "device-linux-1",
  ownerScope: "workspace-1",
  displayName: "Linaro board",
  kind: "linux",
  lifecycleStatus: "healthy",
  profileRevision: "profile-1",
} as const;

const capability = {
  id: "linux.inspect.network",
  schemaVersion: "1.0",
  semanticVerb: "inspect.network",
  inputSchema: { type: "object" },
  outputSchema: { type: "object" },
  sideEffect: "read_only",
  approvalClass: "allow",
  requiredPermissions: ["ssh"],
  prerequisites: [],
  timeoutMs: 10_000,
  responseBytesLimit: 64 * 1024,
  idempotency: "request",
  supportedDeviceKinds: ["linux"],
  supportedTransports: ["ssh"],
  displayMetadata: { label: "Inspect network", category: "diagnostics" },
} as const;

const transportDeployment = {
  transport: "ssh",
  mode: "none",
  pairing: "credential_reference",
  removal: "revoke_credentials",
} as const;

test("device contracts accept a complete identity and snapshot", () => {
  assert.equal(isDeviceIdentityV1(identity), true);
  assert.equal(isDeviceCapabilitySnapshotV1({
    snapshotId: "snapshot-1",
    deviceId: identity.id,
    adapterId: "linux-ssh",
    adapterVersion: "1.0.0",
    contractMajor: DEVICE_CONTRACT_MAJOR_V1,
    connectionRevision: "connection-1",
    capabilities: [capability],
    observedAt: "2026-11-21T00:00:00.000Z",
    freshnessUntil: "2026-11-21T00:05:00.000Z",
  }), true);
});

test("strict device validators reject unknown fields and incompatible versions", () => {
  assert.equal(isDeviceIdentityV1({ ...identity, unexpected: true }), false);
  assert.equal(isDeviceCapabilitySnapshotV1({
    snapshotId: "snapshot-1",
    deviceId: identity.id,
    adapterId: "linux-ssh",
    adapterVersion: "1.0.0",
    contractMajor: 2,
    connectionRevision: "connection-1",
    capabilities: [capability],
    observedAt: "2026-11-21T00:00:00.000Z",
    freshnessUntil: "2026-11-21T00:05:00.000Z",
  }), false);
});

test("adapter manifest and idempotent action request validate together", () => {
  assert.equal(isAdapterManifestV1({
    adapterId: "linux-ssh",
    adapterVersion: "1.0.0",
    contractMajor: DEVICE_CONTRACT_MAJOR_V1,
    supportedDeviceKinds: ["linux"],
    supportedTransports: ["ssh"],
    transportDeployments: [transportDeployment],
    requiredRuntime: "pc",
    authenticationMethods: ["ssh_key"],
    capabilities: [capability],
    removalBehavior: "revoke_and_disconnect",
  }), true);
  assert.equal(isDeviceActionRequestV1({
    actionId: "action-1",
    taskId: "task-1",
    targetDeviceId: identity.id,
    capabilityId: capability.id,
    capabilitySchemaVersion: capability.schemaVersion,
    capabilitySnapshotId: "snapshot-1",
    normalizedInput: { includeDns: true },
    idempotencyKey: "task-1-action-1",
  }), true);
});

test("display metadata is additive while unknown wire fields remain rejected", () => {
  assert.equal(isAdapterManifestV1({
    adapterId: "linux-ssh",
    adapterVersion: "1.0.0",
    contractMajor: DEVICE_CONTRACT_MAJOR_V1,
    supportedDeviceKinds: ["linux"],
    supportedTransports: ["ssh"],
    transportDeployments: [transportDeployment],
    requiredRuntime: "pc",
    authenticationMethods: ["ssh_key"],
    capabilities: [capability],
    removalBehavior: "revoke_and_disconnect",
    displayMetadata: { label: "Linux SSH" },
  }), true);
  assert.equal(isAdapterManifestV1({
    adapterId: "linux-ssh",
    adapterVersion: "1.0.0",
    contractMajor: DEVICE_CONTRACT_MAJOR_V1,
    supportedDeviceKinds: ["linux"],
    supportedTransports: ["ssh"],
    transportDeployments: [transportDeployment],
    requiredRuntime: "pc",
    authenticationMethods: ["ssh_key"],
    capabilities: [capability],
    removalBehavior: "revoke_and_disconnect",
    displayMetadata: { unexpected: true },
  }), false);
});

test("recovery plans bind rollback actions to a verification capability and bounded deadline", () => {
  const plan = {
    schemaVersion: "1.0",
    strategy: "rollback_and_verify",
    verificationCapabilityId: "linux.inspect.network",
    baselineObservationIds: ["observation-before-write"],
    maxAttempts: 2,
    deadlineAt: "2026-11-21T00:05:00.000Z",
    recoveryCapabilityId: "linux.rollback.network",
    context: { baseline: "network" },
  } as const;
  assert.equal(isDeviceRecoveryPlanV1(plan), true);
  assert.equal(isDeviceRecoveryPlanV1({ ...plan, baselineObservationIds: [] }), false);
  assert.equal(isDeviceRecoveryPlanV1({ ...plan, recoveryCapabilityId: undefined }), false);
  assert.equal(isDeviceRecoveryPlanV1({ ...plan, maxAttempts: 6 }), false);
  assert.equal(isDeviceActionRequestV1({
    actionId: "action-with-recovery",
    taskId: "task-1",
    targetDeviceId: identity.id,
    capabilityId: capability.id,
    capabilitySchemaVersion: capability.schemaVersion,
    capabilitySnapshotId: "snapshot-1",
    normalizedInput: { includeDns: true },
    idempotencyKey: "task-1-action-with-recovery",
    recoveryPlan: { ...plan, strategy: "reconnect_and_verify", recoveryCapabilityId: undefined },
  }), true);
});
