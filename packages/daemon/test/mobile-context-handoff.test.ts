import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { WebSocket } from "ws";

import { createSqliteRunStore, DeviceContextManager } from "@ling-stack/core";
import { fingerprintPublicJwkSync, validateRemoteP256PublicJwkV1 } from "@ling-stack/remote-protocol";
import {
  createFetchRemoteHttpClient,
  RemoteSessionClient,
  type RemoteBindingV1,
  type RemoteWebSocketLike,
} from "../../remote-client/dist/index.js";
import { createMobileContextHandoff } from "../../../apps/mobile/src/remote/mobile-context-handoff.ts";
import { SqliteDeviceContextStore } from "../../core/dist/storage/sqlite/device-context-store.js";
import { RemoteAccessController } from "../dist/features/remote-access/controller.js";
import { createRemoteGatewayIdentity } from "../dist/features/remote-access/pairing-auth-service.js";
import { RemoteAccessStateStore } from "../dist/features/remote-access/state-store.js";

const gatewayOrigin = "https://mobile-context-handoff-fixture.invalid";
const managementOrigin = "http://localhost";
const managementCapability = "mobile-context-handoff-test-capability";
const now = new Date(Date.now() - 1_000).toISOString();
const expiresAt = new Date(Date.parse(now) + 5 * 60_000).toISOString();
async function freePort(): Promise<number> {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const port = address.port;
  server.close();
  await once(server, "close");
  return port;
}

test("Mobile context handoff uses a real paired session, survives lost ACK retry, and keeps offline pending", { timeout: 15_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), "ling-mobile-context-handoff-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const stateDir = join(root, "gateway-state");
  const listenerPort = await freePort();
  const runStore = createSqliteRunStore(root);
  const contextPath = join(root, "context.sqlite");
  let contextStore = new SqliteDeviceContextStore({ databasePath: contextPath });
  let contextManager = new DeviceContextManager({ store: contextStore });
  const gatewayState = new RemoteAccessStateStore({ stateDir, listenerPort, createIdentity: createRemoteGatewayIdentity, now: () => now });
  const devicePair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const devicePublicKey = validateRemoteP256PublicJwkV1(devicePair.publicKey.export({ format: "jwk" }));
  const deviceId = "mobile-context-handoff-device";
  gatewayState.updateState(current => ({
    ...current,
    enabled: true,
    gatewayOrigin,
    deviceEpoch: 1,
    pairedDevice: {
      deviceId,
      displayName: "Context handoff fixture phone",
      platform: "android",
      publicKeyJwk: devicePublicKey,
      publicKeyFingerprint: fingerprintPublicJwkSync(devicePublicKey),
      deviceEpoch: 1,
      pairedAt: now,
    },
  }));
  let exportCalls = 0;
  let importCalls = 0;
  const controller = new RemoteAccessController({
    store: runStore,
    stateDir,
    listenerPort,
    workspaceDisplayName: "Context handoff fixture",
    managementCapability,
    managementAllowedOrigins: [managementOrigin],
    // The facade is only used to advertise the authenticated device.read policy.
    deviceTasks: { listDevices: () => ({ workspaceId: "default", devices: [] }) } as never,
    now: () => now,
    contextHandoff: {
      export: (planId, input) => {
        exportCalls += 1;
        return contextManager.exportRuntimeHandoff({ ...input, planId });
      },
      import: (handoff, runtimeId, importNow) => {
        importCalls += 1;
        return contextManager.importRuntimeHandoff(handoff, runtimeId, importNow);
      },
    },
  });
  await controller.startIfEnabled();
  t.after(async () => {
    await controller.stop();
    controller.close();
    contextStore.close();
    runStore.close();
  });

  const pack = contextManager.build({
    id: "context-handoff-pack",
    revision: "r1",
    goal: "read the selected device",
    provider: "model",
    targetDeviceIds: ["target-device"],
    ownerBindings: [{ ownerKind: "mobile", ownerId: deviceId, targetDeviceIds: ["target-device"] }],
    relationships: [],
    capabilitySnapshots: [],
    observations: [],
    policyRefs: [],
    safetyRefs: [],
    evidenceRefs: [],
    budget: { maxTokens: 2_000, maxBytes: 20_000 },
    builtAt: now,
    sourceDigest: `sha256:${"1".repeat(64)}`,
  }, now);
  const plan = contextManager.recordPlan({
    schemaVersion: "1.0",
    planId: "context-handoff-plan",
    contextPackId: pack.id,
    provider: pack.provider,
    revision: pack.revision,
    state: "succeeded",
    inputDigest: `sha256:${"2".repeat(64)}`,
    evidenceRefs: [],
    createdAt: now,
    updatedAt: now,
  });

  const identity = gatewayState.readOrCreateIdentity();
  const state = gatewayState.readState();
  const binding: RemoteBindingV1 = {
    version: 1,
    status: "active",
    gatewayId: identity.gatewayId,
    gatewayOrigin,
    gatewayIdentityPublicKeyJwk: identity.publicKeyJwk,
    gatewayIdentityFingerprint: identity.publicKeyFingerprint,
    deviceId,
    deviceKeyId: "mobile-context-handoff-key",
    deviceEpoch: 1,
    pairedAt: now,
    workspaceBindingId: state.workspaceBindingId,
  };
  const bindingStore = {
    read: async () => binding,
    write: async () => undefined,
    remove: async () => undefined,
  };
  let dropNextImportAcknowledgement = false;
  const baseHttp = createFetchRemoteHttpClient(async (input, init) => {
    const requested = new URL(input.toString());
    if (requested.origin === gatewayOrigin) {
      requested.protocol = "http:";
      requested.hostname = "127.0.0.1";
      requested.port = String(listenerPort);
    }
    return await fetch(requested, init);
  });
  const http = {
    getJson: baseHttp.getJson,
    async postJson<T>(origin: string, path: string, body: unknown, options?: { readonly headers?: Readonly<Record<string, string>> }) {
      const response = await baseHttp.postJson<T>(origin, path, body, options);
      if (path === "/v1/device-support/context/handoff/import" && dropNextImportAcknowledgement) {
        dropNextImportAcknowledgement = false;
        throw new Error("simulated_lost_acknowledgement");
      }
      return response;
    },
  };
  const webSocketFactory = (url: string): RemoteWebSocketLike => {
    const requested = new URL(url);
    if (requested.hostname === new URL(gatewayOrigin).hostname) {
      requested.protocol = "ws:";
      requested.hostname = "127.0.0.1";
      requested.port = String(listenerPort);
    }
    const socket = new WebSocket(requested);
    return {
      get readyState() { return socket.readyState; },
      send: data => socket.send(data),
      close: (code, reason) => socket.close(code, reason),
      addEventListener(type, listener) {
        if (type === "open") {
          socket.once("open", listener);
        } else if (type === "message") {
          socket.on("message", (data, isBinary) => {
            listener({ data: isBinary ? data.toString() : data.toString() });
          });
        } else if (type === "error") {
          socket.once("error", listener);
        } else {
          socket.once("close", (code, reason) => {
            (listener as unknown as (event: { readonly code: number; readonly reason: string }) => void)({
              code, reason: reason.toString(),
            });
          });
        }
      },
    } satisfies RemoteWebSocketLike;
  };
  const client = new RemoteSessionClient({
    binding,
    bindingStore,
    cacheStore: { read: async () => undefined, write: async () => undefined, remove: async () => undefined },
    http,
    keys: {
      generateOrLoad: async keyId => ({ keyId, publicJwk: devicePublicKey, hardwareBacked: false, privateKeyExportable: false }),
      sign: async (_keyId, bytes) => sign("sha256", bytes, { key: devicePair.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url"),
      verify: async (jwk, bytes, signature) => verify("sha256", bytes, {
        key: createPublicKey({ format: "jwk", key: jwk as JsonWebKey }), dsaEncoding: "ieee-p1363",
      }, Buffer.from(signature, "base64url")),
      delete: async () => undefined,
    },
    entropy: { randomBytes, randomId: prefix => `${prefix}_${randomBytes(8).toString("hex")}` },
    clock: { now: () => now },
    autoReconnect: false,
    webSocketFactory,
  });
  t.after(() => client.disconnect());
  await client.connect();

  const values = new Map<string, string>();
  const storage = {
    getAllKeys: async () => [...values.keys()],
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => { values.set(key, value); },
    removeItem: async (key: string) => { values.delete(key); },
  };
  const handoff = createMobileContextHandoff({
    binding,
    client,
    readBinding: async () => binding,
    isCurrent: () => true,
    storage,
    now: () => now,
  });
  const exported = await handoff.export(plan.planId, {
    handoffId: "mobile-context-handoff-1",
    sourceRuntimeId: binding.gatewayId,
    targetRuntimeId: binding.deviceId,
    createdAt: now,
    expiresAt,
  });
  assert.equal(exported.sourceRuntimeId, binding.gatewayId);
  assert.equal(exported.targetRuntimeId, deviceId);
  assert.equal(exportCalls, 1);
  await handoff.stage(exported);
  assert.equal((await handoff.pending())?.handoffId, exported.handoffId);

  // The phone is offline. The helper retains its pending envelope and does not import.
  client.disconnect();
  await assert.rejects(handoff.consume(), /context_handoff_unavailable|remote_socket_not_connected|remote_socket_closed/u);
  assert.equal((await handoff.pending())?.handoffId, exported.handoffId);

  // Reconnect through a fresh P-256 WebSocket session before consuming offline state.
  await client.connect();
  dropNextImportAcknowledgement = true;
  await assert.rejects(handoff.consume(), /simulated_lost_acknowledgement/u);
  assert.equal((await handoff.pending())?.handoffId, exported.handoffId);
  const imported = await handoff.consume();
  assert.deepEqual(imported, plan);
  assert.equal(await handoff.pending(), undefined);
  assert.equal(importCalls, 2);

  // Reopen the actual SQLite owner and prove the same handoff remains idempotent.
  contextStore.close();
  contextStore = new SqliteDeviceContextStore({ databasePath: contextPath });
  contextManager = new DeviceContextManager({ store: contextStore });
  await handoff.stage(exported);
  assert.deepEqual(await handoff.consume(), plan);
  assert.equal(contextStore.readPlan(plan.planId)?.planId, plan.planId);
});
