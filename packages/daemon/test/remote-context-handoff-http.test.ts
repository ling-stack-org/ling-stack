import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createSqliteRunStore } from "@ling-stack/core";
import type { DeviceContextRuntimeHandoffV1, RemoteP256PublicJwkV1 } from "@ling-stack/contracts";
import { fingerprintPublicJwkSync } from "@ling-stack/remote-protocol";
import { RemoteAccessController } from "../dist/features/remote-access/controller.js";
import { RemoteAccessStateStore } from "../dist/features/remote-access/state-store.js";
import { createRemoteGatewayIdentity } from "../dist/features/remote-access/pairing-auth-service.js";

const now = "2026-12-28T00:00:00.000Z";
const deviceId = "mobile-runtime-1";
const workspaceBindingId = "workspace-binding-1";

function handoff(sourceRuntimeId: string, targetRuntimeId: string): DeviceContextRuntimeHandoffV1 {
  const contextPack = {
    schemaVersion: "1.0" as const, id: "context-http-1", revision: "context-revision-1",
    goal: "read device", provider: "model" as const, targetDeviceIds: [deviceId],
    ownerBindings: [{ ownerKind: "mobile" as const, ownerId: deviceId, targetDeviceIds: [deviceId] }],
    relationships: [], capabilitySnapshots: [], facts: [], policyRefs: [], safetyRefs: [], evidenceRefs: [],
    budget: { maxTokens: 100, maxBytes: 1000, usedTokens: 1, usedBytes: 1 },
    builtAt: now, sourceDigest: "sha256:context-http",
  };
  const plan = {
    schemaVersion: "1.0" as const, planId: "plan-http-1", contextPackId: contextPack.id,
    provider: contextPack.provider, revision: contextPack.revision, state: "succeeded" as const,
    inputDigest: "sha256:plan-http", evidenceRefs: [], createdAt: now, updatedAt: now,
  };
  return {
    schemaVersion: "1.0", handoffId: "handoff-" + sourceRuntimeId + "-" + targetRuntimeId,
    sourceRuntimeId, targetRuntimeId, createdAt: now, expiresAt: "2026-12-28T00:05:00.000Z",
    contextPack, plan, payloadDigest: "sha256:" + "a".repeat(64),
  };
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const port = (address as AddressInfo).port;
  await new Promise<void>(resolve => server.close(() => resolve()));
  return port;
}

test("Remote Gateway context handoff uses paired session, workspace, target, and server-clock fences", async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-remote-context-handoff-http-"));
  let store: ReturnType<typeof createSqliteRunStore> | undefined;
  let controller: RemoteAccessController | undefined;
  t.after(async () => {
    try {
      await controller?.stop();
    } finally {
      controller?.close();
      store?.close();
      await rm(root, { recursive: true, force: true });
    }
  });
  const stateDir = join(root, "remote-state");
  const listenerPort = await freePort();
  store = createSqliteRunStore(root);
  const stateStore = new RemoteAccessStateStore({ stateDir, listenerPort, createIdentity: createRemoteGatewayIdentity, now: () => now });
  const publicKeyJwk = { kty: "EC", crv: "P-256", x: "A".repeat(43), y: "A".repeat(43) } as RemoteP256PublicJwkV1;
  stateStore.updateState(current => ({
    ...current, enabled: true, gatewayOrigin: "https://gateway.example", deviceEpoch: 1,
    workspaceBindingId, updatedAt: now,
    pairedDevice: {
      deviceId, displayName: "Context phone", platform: "android",
      publicKeyJwk, publicKeyFingerprint: fingerprintPublicJwkSync(publicKeyJwk), deviceEpoch: 1, pairedAt: now,
    },
  }));
  let importedRuntimeId = "";
  let importedNow = "";
  controller = new RemoteAccessController({
    store, stateDir, listenerPort, workspaceDisplayName: "Context workspace",
    managementCapability: "context-management-capability",
    managementAllowedOrigins: ["http://127.0.0.1"], now: () => now,
    contextHandoff: {
      export: (_planId, input) => handoff(input.sourceRuntimeId, input.targetRuntimeId),
      import: (envelope, runtimeId, importNow) => {
        importedRuntimeId = runtimeId;
        importedNow = importNow;
        return envelope.plan;
      },
    },
  });
  const auth = (controller as unknown as { auth: { identity: { gatewayId: string } } }).auth;
  await controller.startIfEnabled();
  const gatewayId = auth.identity.gatewayId;
  (controller as unknown as { activeSession: unknown }).activeSession = {
    sessionId: "session-1", deviceId,
    disconnect: () => {},
    permitsContextHandoff: (state: unknown) => {
      const current = state as { enabled: boolean; gatewayOrigin?: string; pairedDevice?: { deviceId: string; deviceEpoch: number }; deviceEpoch: number; workspaceBindingId: string; policyVersion: number };
      return current.enabled && !!current.gatewayOrigin && current.workspaceBindingId === workspaceBindingId
        && current.pairedDevice?.deviceId === deviceId && current.pairedDevice.deviceEpoch === current.deviceEpoch
        && current.policyVersion === 1;
    },
  };
  const origin = "http://127.0.0.1:" + controller.status().listener.port;
  const headers = {
    "Content-Type": "application/json", "X-Ling-Remote-Session": "session-1",
    "X-Ling-Remote-Device": deviceId, "X-Ling-Remote-Workspace": workspaceBindingId,
  };
  const post = async (path: string, body: unknown, extraHeaders: Record<string, string> = {}) => {
    const response = await fetch(origin + path, {
      method: "POST", headers: { ...headers, ...extraHeaders }, body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() as Record<string, unknown> };
  };

  const exported = await post("/v1/device-support/context/plans/plan-http-1/handoff", {
    handoffId: "handoff-export-1", sourceRuntimeId: gatewayId, targetRuntimeId: deviceId,
    createdAt: now, expiresAt: "2026-12-28T00:05:00.000Z",
  });
  assert.equal(exported.status, 201);
  assert.equal((exported.body.handoff as DeviceContextRuntimeHandoffV1).targetRuntimeId, deviceId);

  const wrongWorkspace = await post("/v1/device-support/context/plans/plan-http-1/handoff", {
    handoffId: "handoff-export-2", sourceRuntimeId: gatewayId, targetRuntimeId: deviceId,
    createdAt: now, expiresAt: "2026-12-28T00:05:00.000Z",
  }, { "X-Ling-Remote-Workspace": "workspace-other" });
  assert.equal(wrongWorkspace.status, 403);

  const future = await post("/v1/device-support/context/plans/plan-http-1/handoff", {
    handoffId: "handoff-export-3", sourceRuntimeId: gatewayId, targetRuntimeId: deviceId,
    createdAt: "2026-12-28T00:01:00.000Z", expiresAt: "2026-12-28T00:05:00.000Z",
  });
  assert.equal(future.status, 400);

  const imported = await post("/v1/device-support/context/handoff/import", {
    handoff: handoff(deviceId, gatewayId), runtimeId: gatewayId, now: "2020-01-01T00:00:00.000Z",
  });
  assert.equal(imported.status, 200);
  assert.equal(importedRuntimeId, gatewayId);
  assert.equal(importedNow, now);

  const wrongTarget = await post("/v1/device-support/context/handoff/import", {
    handoff: handoff(deviceId, "other-runtime"), runtimeId: "other-runtime", now,
  });
  assert.equal(wrongTarget.status, 403);
});
