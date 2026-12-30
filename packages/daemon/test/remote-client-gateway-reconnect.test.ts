import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { WebSocket } from "ws";

import type {
  DeviceCapabilitySnapshotV1,
  DeviceProfileV1,
  DeviceTaskV1,
  RemoteP256PublicJwkV1,
} from "@ling-stack/contracts";
import {
  createSqliteRunStore, DEFAULT_WORKSPACE_ID, DeviceCapabilityBroker, SqliteDeviceSupportStore, SqliteModbusTcpTargetCatalog,
} from "@ling-stack/core";
import {
  RemotePairingClient,
  RemoteSessionClient,
  type RemoteBindingStore,
  type RemoteCacheStore,
  type RemoteCacheEnvelopeV1,
  type RemoteDeviceKeyAdapter,
  type RemoteHttpClient,
  type RemoteBindingV1,
  type RemoteClientState,
  type RemoteWebSocketLike,
} from "../../remote-client/dist/index.js";
import { ModbusRegisterReadTasks } from "../dist/features/device-support/modbus-register-read-tasks.js";
import { RemoteAccessController } from "../dist/features/remote-access/controller.js";
import { SqliteDeviceTaskFacade } from "../dist/features/remote-access/sqlite-device-task-facade.js";

const now = "2026-12-20T10:00:00.000Z";
const WORKSPACE_ID = DEFAULT_WORKSPACE_ID;
const RECONNECT_TASK_ID = "task-reconnect-1";

function reservePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as AddressInfo).port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function requestJson<T>(origin: string, path: string, init: RequestInit): Promise<{ readonly status: number; readonly body: T }> {
  const response = await fetch(new URL(path, origin), init);
  const body = await response.json() as T;
  if (!response.ok) throw new Error(`${response.status}: ${JSON.stringify(body)}`);
  return { status: response.status, body };
}

function initializeDeviceStore(databasePath: string): { readonly store: SqliteDeviceSupportStore } {
  const taskId = RECONNECT_TASK_ID;
  const deviceId = "pc-reconnect-1";
  const store = new SqliteDeviceSupportStore({ databasePath });
  const profile: DeviceProfileV1 = {
    device: { id: deviceId, ownerScope: WORKSPACE_ID, displayName: "Loopback PC", kind: "pc", lifecycleStatus: "healthy",
      profileRevision: "profile-1", runtimeOwnerId: "daemon-1", lastSeenAt: now },
    adapterId: "loopback", adapterVersion: "1.0.0", transports: ["local_process"], connectionRefs: ["local://loopback"],
    transportDeployments: [{ transport: "local_process", mode: "target_executor", pairing: "os_permission", removal: "remove_target_executor" }],
    profileRevision: "profile-1", source: "adapter",
  };
  store.registerDevice(profile, now);
  const capabilities: DeviceCapabilitySnapshotV1 = {
    deviceId, snapshotId: "capability-1", adapterId: "loopback", adapterVersion: "1.0.0", contractMajor: 1,
    connectionRevision: "connection-1", capabilities: [], observedAt: now, freshnessUntil: "2026-12-20T11:00:00.000Z",
  };
  store.saveCapabilitySnapshot(capabilities, now);
  const task: DeviceTaskV1 = {
    id: taskId, ownerKind: "daemon", ownerId: "daemon-1", targetDeviceIds: [deviceId], status: "awaiting_approval",
    capabilitySnapshotIds: [capabilities.snapshotId], createdAt: now, updatedAt: now,
  };
  store.createTask(task, now);
  return { store };
}

function createKeyAdapter() {
  const keyPair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const publicJwk = keyPair.publicKey.export({ format: "jwk" }) as RemoteP256PublicJwkV1;
  let keyId = "";
  const keys: RemoteDeviceKeyAdapter = {
    async generateOrLoad(requestedKeyId) {
      keyId = requestedKeyId;
      return { keyId, publicJwk, hardwareBacked: false, privateKeyExportable: false };
    },
    async sign(requestedKeyId, bytes) {
      assert.equal(requestedKeyId, keyId);
      return sign("sha256", bytes, { key: keyPair.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
    },
    async verify(jwk, bytes, signature) {
      const key = createPublicKey({ format: "jwk", key: jwk as JsonWebKey });
      return verify("sha256", bytes, { key, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
    },
    async delete() {},
  };
  return { keys };
}

function createCacheStore(): RemoteCacheStore<RemoteClientState> & { readonly values: Map<string, RemoteCacheEnvelopeV1<RemoteClientState>> } {
  const values = new Map<string, RemoteCacheEnvelopeV1<RemoteClientState>>();
  return {
    values,
    async read(bindingId) { return values.get(bindingId); },
    async write(bindingId, cache) { values.set(bindingId, cache); },
    async remove(bindingId) { values.delete(bindingId); },
  };
}

async function waitForRemoteState(
  client: RemoteSessionClient,
  predicate: (state: RemoteClientState) => boolean,
  message: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let unsubscribe: (() => void) | undefined;
    let settled = false;
    const timeout = setTimeout(() => {
      settled = true;
      unsubscribe?.();
      reject(new Error(message));
    }, 10_000);
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      unsubscribe?.();
      resolve();
    };
    unsubscribe = client.subscribe(state => {
      if (predicate(state)) finish();
    });
    if (settled) unsubscribe();
  });
}

test("Remote Client keeps a task snapshot offline and refreshes it after loopback HTTP+WebSocket Gateway reconnect", async t => {
  const dir = mkdtempSync(join(tmpdir(), "ling-remote-reconnect-"));
  const runStore = createSqliteRunStore(dir);
  const listenerPort = await reservePort();
  const managementPort = await reservePort();
  const gatewayOrigin = "https://gateway-reconnect.example";
  const managementOrigin = `http://127.0.0.1:${managementPort}`;
  const remoteOrigin = `http://127.0.0.1:${listenerPort}`;
  const managementCapability = "reconnect-management-capability";
  const taskId = RECONNECT_TASK_ID;
  const deviceDatabasePath = join(dir, "device-support.sqlite");
  let deviceStore = initializeDeviceStore(deviceDatabasePath).store;
  let controller: RemoteAccessController;
  let registerReads: ModbusRegisterReadTasks;
  let catalog: SqliteModbusTcpTargetCatalog;
  let brokerTime = now;
  function createController() {
    catalog = new SqliteModbusTcpTargetCatalog({ database: deviceStore.database });
    registerReads = new ModbusRegisterReadTasks(
      new DeviceCapabilityBroker({ store: deviceStore, now: () => brokerTime }), catalog, () => controller.registerReadPeer(),
    );
    return new RemoteAccessController({
      store: runStore, stateDir: dir, listenerPort, workspaceDisplayName: "Reconnect fixture",
      managementCapability, managementAllowedOrigins: ["http://127.0.0.1"], registerReads,
      deviceTasks: new SqliteDeviceTaskFacade({ store: deviceStore, now: () => now }), now: () => now,
    });
  }
  controller = createController();
  const managementServer: Server = createServer((request, response) => {
    void controller.handleManagementRequest(request, response);
  });
  await new Promise<void>((resolve, reject) => {
    managementServer.once("error", reject);
    managementServer.listen(managementPort, "127.0.0.1", () => resolve());
  });
  const managementRequest = async <T>(path: string, body?: unknown) => await requestJson<T>(managementOrigin, path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Origin: "http://127.0.0.1",
      "X-Ling-Mobile-Management-Capability": managementCapability,
      ...(body === undefined ? {} : { "X-Ling-CSRF-Token": controller.csrfToken, "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  let binding: RemoteBindingV1 | undefined;
  const bindingStore: RemoteBindingStore = {
    async read() { return binding; },
    async write(next) { binding = next; },
    async remove() { binding = undefined; },
  };
  const cacheStore = createCacheStore();
  const keyAdapter = createKeyAdapter();
  const entropy = {
    randomBytes: (length: number) => new Uint8Array(length).fill(9),
    randomId: (() => { let sequence = 0; return (prefix: string) => `${prefix}_${++sequence}`; })(),
  };
  const http: RemoteHttpClient = {
    getJson: async <T>(_origin: string, path: string) => await requestJson<T>(remoteOrigin, path, { method: "GET" }),
    postJson: async <T>(_origin: string, path: string, body: unknown) => await requestJson<T>(remoteOrigin, path, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }),
  };
  const pairing = new RemotePairingClient({ http, keys: keyAdapter.keys, entropy, bindingStore, clock: { now: () => now } });
  let client: RemoteSessionClient | undefined;
  try {
    await managementRequest("/v1/mobile-access/enable", { gatewayOrigin });
    const pairingStart = await managementRequest<{ readonly encodedQr: string }>("/v1/mobile-access/pairing/start", {});
    const pending = await pairing.begin(pairingStart.body.encodedQr, { displayName: "Reconnect phone", platform: "android", deviceId: "device-reconnect-1" });
    assert.equal(binding, undefined);
    await managementRequest("/v1/mobile-access/pairing/confirm", {});
    binding = await pairing.submit(pending.pending);
    assert.ok(binding);
    const outboundFrames: Array<{ readonly type?: string; readonly payload?: Record<string, unknown> }> = [];
    const createSocket = (): RemoteWebSocketLike => {
      const socket = new WebSocket(`${remoteOrigin.replace(/^http:/, "ws:")}/v1/session`);
      const native = socket as unknown as RemoteWebSocketLike;
      return {
        get readyState() { return socket.readyState; },
        send(data: string) {
          const frame = JSON.parse(data) as { readonly type?: string; readonly payload?: Record<string, unknown> };
          outboundFrames.push(frame);
          socket.send(data);
        },
        close(code?: number, reason?: string) { socket.close(code, reason); },
        addEventListener(type, listener) {
          (native as unknown as { addEventListener(type: string, listener: unknown): void }).addEventListener(type, listener);
        },
      };
    };

    client = new RemoteSessionClient({
      binding,
      bindingStore,
      cacheStore,
      http,
      keys: keyAdapter.keys,
      entropy,
      clock: { now: () => now },
      autoReconnect: true,
      requestDeviceRegisterReadReviews: true,
      webSocketFactory: createSocket,
    });
    await client.connect();
    const first = await client.readDeviceTask(taskId);
    assert.equal(first.status, "awaiting_approval");
    assert.equal(outboundFrames.filter(frame => frame.type === "device.task.status").length, 1);
    assert.equal(client.state.deviceTasks[taskId]?.status, "awaiting_approval");
    assert.equal(cacheStore.values.size, 1);

    await controller.stop();
    await waitForRemoteState(client, state => state.connection === "reconnecting", "remote client did not enter reconnecting state");
    assert.equal(client.state.deviceTasks[taskId]?.status, "awaiting_approval");
    controller.close();
    deviceStore.close();
    deviceStore = new SqliteDeviceSupportStore({ databasePath: deviceDatabasePath });
    deviceStore.transitionTask(taskId, "executing", {}, "2026-12-20T10:01:00.000Z");
    deviceStore.transitionTask(taskId, "succeeded", {}, "2026-12-20T10:01:01.000Z");
    controller = createController();
    await controller.startIfEnabled();

    await waitForRemoteState(client, state => state.connection === "connected" && state.deviceTasks[taskId]?.status === "succeeded",
      "remote client did not refresh task after reconnect");
    assert.equal(outboundFrames.filter(frame => frame.type === "device.task.status").length, 2);
    assert.equal(outboundFrames.filter(frame => frame.type === "device.task.approve" || frame.type === "device.task.revoke").length, 0);
    assert.equal(client.state.deviceTasks[taskId]?.status, "succeeded");
    const activeBinding = binding;
    assert.ok(activeBinding?.workspaceBindingId);
    const workspaceBindingId = activeBinding.workspaceBindingId;
    await new Promise<void>((resolve, reject) => {
      let pollTimer: ReturnType<typeof setTimeout> | undefined;
      const timeout = setTimeout(() => {
        if (pollTimer !== undefined) clearTimeout(pollTimer);
        reject(new Error("remote client did not persist refreshed task cache"));
      }, 2_000);
      const check = () => {
        if (cacheStore.values.get(workspaceBindingId)?.state.deviceTasks[taskId]?.status === "succeeded") {
          clearTimeout(timeout);
          if (pollTimer !== undefined) clearTimeout(pollTimer);
          resolve();
          return;
        }
        pollTimer = setTimeout(check, 10);
      };
      check();
    });
    assert.equal(cacheStore.values.get(workspaceBindingId)?.state.deviceTasks[taskId]?.status, "succeeded");

    const phone = client;
    await t.test("the paired client can inspect and cancel a stale register read but cannot approve it", async () => {
      const profile = { schemaVersion: "1.0", host: "127.0.0.1", port: 5000, unitId: 7,
        profileRevision: "p1", connectionRevision: "c1" } as const;
      const read = { requestId: "original", expectedConnectionRevision: "c1", capabilityId: "modbus.read_input_registers",
        address: 12, quantity: 1, approval: "paired", shareReading: false } as const;
      catalog.registerTarget("bench", profile, now);
      await registerReads.create("bench", read);
      const [original] = await phone.listRegisterReadReviews();
      assert.ok(original?.approval);
      assert.equal(original.endpointLabel, "127.0.0.1:5000");
      catalog.replaceTarget("bench", { ...profile, port: 6100, unitId: 4, connectionRevision: "c2" }, "c1", now);
      await assert.rejects(phone.approveRegisterRead(original), /binding_changed/);
      assert.equal(deviceStore.getActiveAttempt(original.taskId)?.request.approval, undefined);
      const [stale] = await phone.listRegisterReadReviews();
      assert.equal(stale?.taskId, original.taskId);
      assert.equal(stale.unitId, 7);
      assert.equal(stale.endpointLabel, undefined);
      assert.equal(stale.approval, undefined);
      await phone.revokeRegisterRead(stale);
      assert.equal((await phone.readDeviceTask(original.taskId)).status, "cancelled");

      const current = { ...read, expectedConnectionRevision: "c2" };
      const prepare = async (requestId: string) => (await registerReads.create("bench", { ...current, requestId })).task.taskId;
      const validId = await prepare("valid");
      const revokedId = await prepare("revoked");
      const expiredId = await prepare("expired");
      const rows = await phone.listRegisterReadReviews();
      const valid = rows.find(row => row.taskId === validId);
      const expired = rows.find(row => row.taskId === expiredId);
      const revoked = rows.find(row => row.taskId === revokedId);
      assert.ok(valid?.approval && expired?.approval && revoked?.approval);
      assert.equal(valid.endpointLabel, "127.0.0.1:6100");
      assert.equal(valid.unitId, 4);
      await phone.approveRegisterRead(valid);
      assert.ok(deviceStore.getActiveAttempt(valid.taskId)?.request.approval);
      // The client and Gateway still see a live command while the broker's review window has elapsed.
      brokerTime = expired.expiresAt;
      await assert.rejects(phone.approveRegisterRead(expired), /command_expired/);
      assert.equal(deviceStore.getActiveAttempt(expired.taskId)?.request.approval, undefined);
      brokerTime = now;
      catalog.revokeTarget("bench", "c2", now);
      await assert.rejects(phone.approveRegisterRead(revoked), /binding_changed/);
      assert.equal(deviceStore.getActiveAttempt(revoked.taskId)?.request.approval, undefined);
      const history = await phone.listRegisterReadReviews();
      assert.equal(history.length, 4);
      assert.ok(history.every(row => row.endpointLabel === undefined && row.approval === undefined));
    });
  } finally {
    client?.disconnect();
    await controller.stop().catch(() => undefined);
    controller.close();
    await new Promise<void>(resolve => managementServer.close(() => resolve()));
    deviceStore.close();
    runStore.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
