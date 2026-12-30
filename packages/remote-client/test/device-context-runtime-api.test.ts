import assert from "node:assert/strict";
import test from "node:test";
import { createInitialRemoteClientState, RemoteSessionClient, runtimeHandoffPayloadDigest } from "../dist/index.js";
import type { DeviceContextRuntimeHandoffV1 } from "@ling-stack/contracts";
import type { RemoteBindingV1, RemoteClientState, RemoteHttpRequestOptions } from "../dist/index.js";

const now = "2026-12-27T10:01:00.000Z";

const gatewayId = "gateway-1";
const deviceId = "mobile-1";
const input = {
  handoffId: "handoff-api-1", sourceRuntimeId: gatewayId, targetRuntimeId: deviceId,
  createdAt: "2026-12-27T10:00:00.000Z", expiresAt: "2026-12-27T10:05:00.000Z",
};
const upload = { sourceRuntimeId: deviceId, targetRuntimeId: gatewayId };
const headers = {
  "X-Ling-Remote-Session": "session-1",
  "X-Ling-Remote-Device": deviceId,
  "X-Ling-Remote-Workspace": "workspace-1",
};

function handoff(overrides: Partial<Omit<DeviceContextRuntimeHandoffV1, "payloadDigest">> = {}): DeviceContextRuntimeHandoffV1 {
  const unsigned = {
    schemaVersion: "1.0" as const,
    ...input,
    contextPack: {
      schemaVersion: "1.0" as const, id: "context-api-1", revision: "r1", goal: "read device", provider: "model" as const,
      targetDeviceIds: ["device-1"], ownerBindings: [{ ownerKind: "mobile" as const, ownerId: "mobile-1", targetDeviceIds: ["device-1"] }],
      relationships: [], capabilitySnapshots: [], facts: [], policyRefs: [], safetyRefs: [], evidenceRefs: [],
      budget: { maxTokens: 100, maxBytes: 1000, usedTokens: 1, usedBytes: 1 }, builtAt: "2026-12-27T10:00:00.000Z", sourceDigest: "sha256:" + "1".repeat(64),
    },
    plan: {
      schemaVersion: "1.0" as const, planId: "plan-api-1", contextPackId: "context-api-1", provider: "model" as const, revision: "r1",
      state: "succeeded" as const, inputDigest: "sha256:" + "2".repeat(64), evidenceRefs: [], createdAt: "2026-12-27T10:00:00.000Z", updatedAt: "2026-12-27T10:00:00.000Z",
    },
    ...overrides,
  };
  return { ...unsigned, payloadDigest: runtimeHandoffPayloadDigest(unsigned) };
}

function client(
  postJson: (origin: string, path: string, body: unknown, options?: RemoteHttpRequestOptions) => Promise<{ status: number; body: unknown }>,
  clock = () => now,
): RemoteSessionClient {
  const binding: RemoteBindingV1 = {
    version: 1, status: "active", gatewayId, gatewayOrigin: "https://pc.example",
    gatewayIdentityPublicKeyJwk: { kty: "EC", crv: "P-256", x: "x", y: "y" }, gatewayIdentityFingerprint: "gateway-fp",
    deviceId, deviceKeyId: "key-1", deviceEpoch: 1, pairedAt: now, workspaceBindingId: "workspace-1",
  };
  const stateValue: RemoteClientState = {
    ...createInitialRemoteClientState(), connection: "connected", workspaceBindingId: "workspace-1",
    policy: {
      version: 1, policyVersion: 1, workspaceId: "default", workspaceBindingId: "workspace-1",
      conversationAccess: { mode: "all_in_workspace", kinds: ["channel"] }, capabilities: ["device.read"],
    },
  };
  return Object.assign(Object.create(RemoteSessionClient.prototype), {
    binding, stateValue, currentSessionId: "session-1", options: { http: { postJson }, clock: { now: clock } },
  });
}

test("context export requests the selected Gateway plan with device and workspace authorization", async () => {
  const value = client(async (origin, path, body, options) => {
    assert.equal(origin, "https://pc.example");
    assert.equal(path, "/v1/device-support/context/plans/plan-api-1/handoff");
    assert.deepEqual(body, input);
    assert.deepEqual(options?.headers, headers);
    return { status: 201, body: { handoff: handoff() } };
  });
  assert.deepEqual(await value.exportContextHandoff("plan-api-1", input), handoff());
  Object.assign(value, { binding: { status: "revoked" } });
  await assert.rejects(value.exportContextHandoff("plan-api-1", input), /context_handoff_unavailable/u);
});

test("context import acknowledges the exact Mobile plan at the Gateway with either runtime alias", async () => {
  const envelope = handoff(upload);
  const value = client(async (origin, path, body, options) => {
    assert.equal(origin, "https://pc.example");
    assert.equal(path, "/v1/device-support/context/handoff/import");
    assert.deepEqual(options?.headers, headers);
    assert.deepEqual(body, { handoff: envelope, runtimeId: gatewayId, now });
    const { planId, ...rest } = envelope.plan;
    return { status: 200, body: { plan: { ...rest, planId } } };
  });
  for (const runtimeId of [deviceId, gatewayId]) {
    assert.deepEqual(await value.importContextHandoff(envelope, runtimeId, now), envelope.plan);
  }
});

test("context requests reject reversed, foreign, tampered and expired envelopes before sending", async () => {
  const value = client(async () => assert.fail("invalid context handoff reached HTTP"));
  for (const change of [upload, { sourceRuntimeId: "pc-1" }, { targetRuntimeId: "other-phone" }, { expiresAt: now }]) {
    await assert.rejects(value.exportContextHandoff("plan-api-1", { ...input, ...change }), /invalid_context_handoff/u);
  }
  const outbound = handoff(upload);
  const foreign = { ownerKind: "mobile" as const, ownerId: "other-phone", targetDeviceIds: ["device-1"] };
  for (const envelope of [
    handoff(), handoff({ ...upload, sourceRuntimeId: "other-phone" }), handoff({ ...upload, targetRuntimeId: "pc-1" }),
    { ...outbound, plan: { ...outbound.plan, evidenceRefs: ["unbound"] } },
    handoff({ ...upload, contextPack: { ...outbound.contextPack, ownerBindings: [foreign] } }),
    handoff({ ...upload, expiresAt: now }), handoff({ ...upload, createdAt: "2026-12-27T10:02:00.000Z" }),
  ]) {
    await assert.rejects(value.importContextHandoff(envelope, deviceId, input.createdAt), /invalid_context_handoff/u);
  }
  await assert.rejects(value.importContextHandoff(outbound, "foreign-runtime", now), /invalid_context_handoff/u);
});

test("context export rejects response drift even with a recomputed digest", async () => {
  const expected = handoff();
  for (const envelope of [
    handoff(upload), handoff({ sourceRuntimeId: "other-gateway" }), handoff({ targetRuntimeId: "other-phone" }),
    handoff({ handoffId: "other-handoff" }), handoff({ plan: { ...expected.plan, planId: "other-plan" } }),
    handoff({ createdAt: now }), handoff({ expiresAt: "2026-12-27T11:05:00.000Z" }),
    { ...expected, payloadDigest: "sha256:" + "0".repeat(64) },
  ]) {
    const value = client(async () => ({ status: 201, body: { handoff: envelope } }));
    await assert.rejects(value.exportContextHandoff("plan-api-1", input), /invalid_context_handoff_response/u);
  }
  let clock = now;
  const delayed = client(async () => {
    clock = input.expiresAt;
    return { status: 201, body: { handoff: expected } };
  }, () => clock);
  await assert.rejects(delayed.exportContextHandoff("plan-api-1", input), /invalid_context_handoff_response/u);
});

test("context import rejects a different journal or an uncommitted acknowledgement", async () => {
  const envelope = handoff(upload);
  for (const change of [{ planId: "other-plan" }, { evidenceRefs: ["other"] }, { inputDigest: "sha256:other" }]) {
    const value = client(async () => ({ status: 200, body: { plan: { ...envelope.plan, ...change } } }));
    await assert.rejects(value.importContextHandoff(envelope, deviceId, now), /invalid_context_plan_response/u);
  }
  const accepted = client(async () => ({ status: 202, body: { plan: envelope.plan } }));
  await assert.rejects(accepted.importContextHandoff(envelope, gatewayId, now), /invalid_context_plan_response/u);
});

test("context handoff rejects a route changed during the HTTP request", async () => {
  const value = client(async () => {
    Object.assign(value, { currentSessionId: "session-2" });
    return { status: 200, body: { plan: handoff(upload).plan } };
  });
  await assert.rejects(value.importContextHandoff(handoff(upload), deviceId, now), /remote_session_changed/u);
});
