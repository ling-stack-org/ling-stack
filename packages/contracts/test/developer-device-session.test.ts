import test from "node:test";
import assert from "node:assert/strict";
import { isDeveloperDeviceExecutorLeaseV1, isDeveloperDeviceSessionV1, isDeveloperTargetPinV1, isDeveloperArtifactPinV1 } from "../dist/developer-device-session.js";

const target = { deviceId: "head-unit-1", kind: "head_unit", connectionRevision: "conn-1", profileRevision: "profile-1", authorizationRevision: "auth-1", transports: ["adb"] as const };
const artifact = { artifactId: "app-1", contentSha256: "a".repeat(64), createdAt: "2026-11-29T00:00:00.000Z" };

test("developer sessions accept explicit IP transports without admitting an unspecified network path", () => {
  assert.equal(isDeveloperTargetPinV1({ ...target, transports: ["tcp", "udp"] }), true);
  assert.equal(isDeveloperTargetPinV1({ ...target, transports: ["udp", "network"] }), false);
  assert.equal(isDeveloperTargetPinV1({ ...target, transports: [] }), false);
});

test("developer session validates target pin and artifact digest", () => {
  assert.equal(isDeveloperTargetPinV1(target), true);
  assert.equal(isDeveloperArtifactPinV1(artifact), true);
  assert.equal(isDeveloperArtifactPinV1({ ...artifact, contentSha256: "bad" }), false);
  assert.equal(isDeveloperDeviceSessionV1({ schemaVersion: "1.0", sessionId: "s", ownerId: "u", workspaceId: "w", mode: "developer", state: "authorized", target, effectiveCapabilities: ["adb:install"], tools: [], jobs: [], createdAt: "2026-11-29T00:00:00.000Z", updatedAt: "2026-11-29T00:00:00.000Z" }), true);
});

test("developer executor leases require a forward validity window", () => {
  const lease = {
    schemaVersion: "1.0", leaseId: "lease-1", sessionId: "s", jobId: "j", executorId: "executor-1",
    processNonce: "nonce-1", targetDeviceId: target.deviceId, connectionRevision: target.connectionRevision,
    issuedAt: "2026-11-29T00:00:00.000Z", expiresAt: "2026-11-29T00:05:00.000Z",
  };
  assert.equal(isDeveloperDeviceExecutorLeaseV1(lease), true);
  assert.equal(isDeveloperDeviceExecutorLeaseV1({ ...lease, expiresAt: lease.issuedAt }), false);
  assert.equal(isDeveloperDeviceExecutorLeaseV1({ ...lease, issuedAt: "invalid" }), false);
});
