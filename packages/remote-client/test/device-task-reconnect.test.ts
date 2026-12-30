import assert from "node:assert/strict";
import test from "node:test";

import { createFetchRemoteHttpClient, RemoteHttpTransportError, RemoteSessionClient } from "../dist/index.js";
import { REMOTE_DEVICE_REGISTER_READ_REVIEW_FEATURE } from "@ling-stack/contracts";
import type {
  RemoteBindingV1,
  RemoteCacheEnvelopeV1,
  RemoteClientState,
  RemoteSocketCloseEvent,
  RemoteSocketMessageEvent,
  RemoteWebSocketLike,
} from "../dist/index.js";
import type { RemoteCapabilityV1, RemoteDeviceTaskSnapshotV1 } from "@ling-stack/contracts";
import { fixture } from "./canonical-signing-fixture.ts";

const now = "2026-07-31T10:00:00.000Z";

class FakeSocket implements RemoteWebSocketLike {
  readyState = 0;
  readonly sent: Array<Record<string, unknown>> = [];
  private readonly listeners = { open: [] as Array<() => void>, message: [] as Array<(event: RemoteSocketMessageEvent) => void>,
    close: [] as Array<(event: RemoteSocketCloseEvent) => void>, error: [] as Array<() => void> };

  addEventListener(type: "open" | "message" | "close" | "error", listener: (() => void) | ((event: RemoteSocketMessageEvent) => void) | ((event: RemoteSocketCloseEvent) => void)): void {
    if (type === "open") this.listeners.open.push(listener as () => void);
    if (type === "message") this.listeners.message.push(listener as (event: RemoteSocketMessageEvent) => void);
    if (type === "close") this.listeners.close.push(listener as (event: RemoteSocketCloseEvent) => void);
    if (type === "error") this.listeners.error.push(listener as () => void);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  open(): void {
    this.readyState = 1;
    for (const listener of this.listeners.open) listener();
  }

  message(frame: unknown): void {
    for (const listener of this.listeners.message) listener({ data: JSON.stringify(frame) });
  }

  close(code?: number, reason?: string): void {
    this.readyState = 3;
    for (const listener of this.listeners.close) listener({ code, reason });
  }
}

const taskSnapshot = (status: RemoteDeviceTaskSnapshotV1["status"], updatedAt: string): RemoteDeviceTaskSnapshotV1 => ({
  taskId: "task-1",
  ownerKind: "daemon",
  ownerId: "daemon-1",
  targetDeviceIds: ["pc-1"],
  status,
  capabilitySnapshotIds: ["capability-1"],
  createdAt: now,
  updatedAt,
  attempts: [],
  observations: [],
  generatedAt: updatedAt,
});

function readyFrame(sessionId: string, policyCapabilities: readonly RemoteCapabilityV1[] = ["conversation.read", "device.read"]) {
  return {
    version: 1,
    type: "session.ready" as const,
    messageId: `ready-${sessionId}`,
    gatewayId: "gateway-fixture-1",
    sessionId,
    sentAt: now,
    payload: {
      deviceId: "device-fixture-1",
      protocolVersion: 1,
      policy: {
        version: 1,
        workspaceId: "default",
        workspaceBindingId: "workspace-binding-1",
        policyVersion: 1,
        conversationAccess: { mode: "all_in_workspace" as const, kinds: ["channel" as const] },
        capabilities: [...policyCapabilities],
      },
      connectedAt: now,
    },
    streamId: "control-stream-1",
    eventId: `ready-event-${sessionId}`,
    serverSeq: 1,
    occurredAt: now,
  };
}

function taskReply(socket: FakeSocket, sessionId: string, frame: Record<string, unknown>, snapshot: RemoteDeviceTaskSnapshotV1, sequence: number): void {
  const payload = frame.payload as { commandId: string };
  const messageId = frame.messageId as string;
  const base = readyFrame(sessionId);
  socket.message({ ...base, type: "command.completed", messageId: `completed-${sequence}`, eventId: `completed-${sequence}`,
    serverSeq: sequence, requestId: messageId,
    payload: { commandId: payload.commandId, commandType: "device.task.status", completedAt: now,
      result: { kind: "device_task_status_requested", taskId: snapshot.taskId } } });
  socket.message({ ...base, type: "device.task_snapshot", messageId: `snapshot-${sequence}`, eventId: `snapshot-${sequence}`,
    serverSeq: sequence + 1, requestId: messageId, payload: snapshot });
}

interface Harness {
  readonly client: RemoteSessionClient;
  readonly sockets: readonly [FakeSocket, FakeSocket];
  readonly getCache: () => RemoteCacheEnvelopeV1<RemoteClientState> | undefined;
}

function createHarness(seed?: {
  readonly cache?: RemoteCacheEnvelopeV1<RemoteClientState>;
  readonly workspaceBindingId?: string;
  readonly routingRevision?: number;
  readonly autoReconnect?: boolean;
  readonly reviews?: boolean;
  readonly firstChallenge?: () => Promise<never>;
}): Harness {
  const sockets: [FakeSocket, FakeSocket] = [new FakeSocket(), new FakeSocket()];
  let socketIndex = 0;
  let challengeIndex = 0;
  let binding: RemoteBindingV1 | undefined = {
    version: 1,
    status: "active",
    gatewayId: "gateway-fixture-1",
    gatewayOrigin: "https://ling-pc.example.ts.net",
    gatewayIdentityPublicKeyJwk: fixture.gatewayIdentity.publicKeyJwk,
    gatewayIdentityFingerprint: fixture.gatewayIdentity.fingerprint,
    deviceId: "device-fixture-1",
    deviceKeyId: "ling.remote.device.gateway-fixture-1",
    deviceEpoch: 7,
    routingRevision: seed?.routingRevision ?? 0,
    pairedAt: now,
    ...(seed?.workspaceBindingId ? { workspaceBindingId: seed.workspaceBindingId } : {}),
  };
  let cache: RemoteCacheEnvelopeV1<RemoteClientState> | undefined = seed?.cache;
  let entropySequence = 0;
  const client = new RemoteSessionClient({
    binding,
    autoReconnect: seed?.autoReconnect ?? false,
    requestDeviceRegisterReadReviews: seed?.reviews,
    clock: { now: () => now },
    entropy: { randomBytes: length => new Uint8Array(length).fill(2), randomId: prefix => `${prefix}_${++entropySequence}` },
    keys: {
      generateOrLoad: async () => { throw new Error("not_used"); },
      sign: async () => fixture.authProof.signatureBase64Url,
      verify: async () => true,
      delete: async () => undefined,
    },
    bindingStore: {
      read: async () => binding,
      write: async next => { binding = next; },
      remove: async () => { binding = undefined; },
    },
    cacheStore: {
      read: async () => cache,
      write: async (_workspaceBindingId, next) => { cache = next; },
      remove: async () => { cache = undefined; },
    },
    http: {
      getJson: async () => { throw new Error("not_used"); },
      postJson: async <T>() => {
        const sessionId = `session-fixture-${++challengeIndex}`;
        if (challengeIndex === 1 && seed?.firstChallenge) return seed.firstChallenge();
        return { status: 200, body: {
          version: 1,
          gatewayId: "gateway-fixture-1",
          challengeId: `challenge-${challengeIndex}`,
          serverNonce: fixture.authChallenge.input.serverNonce,
          candidateSessionId: sessionId,
          deviceEpoch: 7,
          issuedAt: now,
          expiresAt: "2026-07-31T10:00:30.000Z",
          supportedProtocolVersions: [1],
          ...(seed?.reviews && { negotiatedFeatures: [REMOTE_DEVICE_REGISTER_READ_REVIEW_FEATURE] }),
          gatewaySignature: fixture.authChallenge.signatureBase64Url,
        } as T };
      },
    },
    webSocketFactory: () => {
      const socket = sockets[socketIndex++];
      queueMicrotask(() => socket.open());
      return socket;
    },
  });
  return { client, sockets, getCache: () => cache };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 1));
  }
  throw new Error("condition_not_met");
}

async function flushUntil(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise<void>(resolve => setImmediate(resolve));
  }
  throw new Error("condition_not_met");
}

async function connectWithReady(client: RemoteSessionClient, socket: FakeSocket, sessionId: string, capabilities?: readonly RemoteCapabilityV1[]): Promise<void> {
  const connecting = client.connect();
  await waitFor(() => socket.sent.length > 0);
  socket.message(readyFrame(sessionId, capabilities));
  await connecting;
}

test("retains the last task projection offline and refreshes the same task after reconnect", async () => {
  const { client, sockets } = createHarness();
  await connectWithReady(client, sockets[0], "session-fixture-1");
  const firstRead = client.readDeviceTask("task-1");
  await waitFor(() => sockets[0].sent.some(frame => frame.type === "device.task.status"));
  const firstCommand = sockets[0].sent.find(frame => frame.type === "device.task.status")!;
  taskReply(sockets[0], "session-fixture-1", firstCommand, taskSnapshot("executing", now), 2);
  assert.equal((await firstRead).status, "executing");
  await waitFor(() => client.state.deviceTasks["task-1"]?.status === "executing");

  sockets[0].close(1006, "offline");
  assert.equal(client.state.connection, "reconnecting");
  assert.equal(client.state.deviceTasks["task-1"]?.status, "executing");

  await connectWithReady(client, sockets[1], "session-fixture-2");
  await waitFor(() => sockets[1].sent.filter(frame => frame.type === "device.task.status").length === 1);
  const refreshedCommand = sockets[1].sent.find(frame => frame.type === "device.task.status")!;
  taskReply(sockets[1], "session-fixture-2", refreshedCommand, taskSnapshot("succeeded", "2026-07-31T10:00:05.000Z"), 2);
  await waitFor(() => client.state.deviceTasks["task-1"]?.status === "succeeded");
  assert.equal(client.state.deviceTaskIds.includes("task-1"), true);
  client.disconnect();
});

test("reopens the cached task projection without treating it as connected", async () => {
  const harness = createHarness();
  await connectWithReady(harness.client, harness.sockets[0], "session-fixture-1");
  const read = harness.client.readDeviceTask("task-1");
  await waitFor(() => harness.sockets[0].sent.some(frame => frame.type === "device.task.status"));
  const command = harness.sockets[0].sent.find(frame => frame.type === "device.task.status")!;
  taskReply(harness.sockets[0], "session-fixture-1", command, taskSnapshot("succeeded", now), 2);
  await read;
  await waitFor(() => harness.getCache()?.state.deviceTasks["task-1"]?.status === "succeeded");
  const cache = harness.getCache()!;
  assert.equal(cache.state.deviceTasks["task-1"]?.status, "succeeded");
  assert.deepEqual(cache.state.deviceTaskIds, ["task-1"]);

  const reopened = createHarness({ cache, workspaceBindingId: "workspace-binding-1" });
  await reopened.client.restoreCachedState();
  assert.equal(reopened.client.state.connection, "disconnected");
  assert.equal(reopened.client.state.deviceTasks["task-1"]?.status, "succeeded");
  harness.client.disconnect();
  reopened.client.disconnect();
});

test("cache pairing routing revision fences migrated routes and accepts the current revision", async () => {
  const cache = await savedTask();
  assert.equal(cache.pairing?.routingRevision, 0);

  const migratedBinding = createHarness({ cache, workspaceBindingId: "workspace-binding-1", routingRevision: 1 });
  await migratedBinding.client.restoreCachedState();
  assert.deepEqual(migratedBinding.client.state.deviceTasks, {});
  migratedBinding.client.disconnect();

  const currentCache = { ...cache, pairing: { ...cache.pairing!, routingRevision: 1 } };
  const currentBinding = createHarness({ cache: currentCache, workspaceBindingId: "workspace-binding-1", routingRevision: 1 });
  await currentBinding.client.restoreCachedState();
  assert.equal(currentBinding.client.state.deviceTasks["task-1"]?.status, "executing");
  currentBinding.client.disconnect();

  const legacyCache = { ...cache, pairing: { ...cache.pairing!, routingRevision: undefined } };
  const legacyBinding = createHarness({ cache: legacyCache, workspaceBindingId: "workspace-binding-1" });
  await legacyBinding.client.restoreCachedState();
  assert.equal(legacyBinding.client.state.deviceTasks["task-1"]?.status, "executing");
  legacyBinding.client.disconnect();
});

test("does not cache an unsolicited or task-mismatched snapshot", async () => {
  const { client, sockets } = createHarness();
  await connectWithReady(client, sockets[0], "session-fixture-1");
  const base = readyFrame("session-fixture-1");
  sockets[0].message({ ...base, type: "device.task_snapshot", messageId: "unsolicited", eventId: "unsolicited",
    serverSeq: 2, requestId: "unknown-request", payload: taskSnapshot("succeeded", now) });
  await waitFor(() => sockets[0].sent.some(frame => frame.type === "stream.ack" && frame.payload && (frame.payload as { ackServerSeq?: number }).ackServerSeq === 2));
  assert.equal(client.state.deviceTasks["task-1"], undefined);

  const read = client.readDeviceTask("task-1");
  await waitFor(() => sockets[0].sent.some(frame => frame.type === "device.task.status"));
  const command = sockets[0].sent.find(frame => frame.type === "device.task.status")!;
  sockets[0].message({ ...base, type: "device.task_snapshot", messageId: "mismatched", eventId: "mismatched",
    serverSeq: 3, requestId: command.messageId, payload: { ...taskSnapshot("succeeded", now), taskId: "task-2" } });
  sockets[0].message({ ...base, type: "command.failed", messageId: "failed", eventId: "failed", serverSeq: 4, requestId: command.messageId,
    payload: { commandId: (command.payload as { commandId: string }).commandId, commandType: "device.task.status", failedAt: now,
      error: { code: "pc_unavailable", message: "offline", retryable: true } } });
  await assert.rejects(read, /device_task_binding_changed|pc_unavailable/u);
  assert.equal(client.state.deviceTasks["task-1"], undefined);
  client.disconnect();
});

async function savedTask() {
  const harness = createHarness();
  const { client, sockets: [socket] } = harness;
  await connectWithReady(client, socket, "session-fixture-1");
  const read = client.readDeviceTask("task-1");
  const command = () => socket.sent.find(frame => frame.type === "device.task.status");
  await waitFor(() => !!command());
  taskReply(socket, "session-fixture-1", command()!, taskSnapshot("executing", now), 2);
  await read;
  client.disconnect();
  const cache = harness.getCache()!;
  assert.ok(cache.pairing);
  return cache;
}

test("a cold start retries a network failure before the first socket and resyncs a saved task", async t => {
  const cache = await savedTask();
  const offline = createFetchRemoteHttpClient(async () => { throw new TypeError("network down"); });
  const { client, sockets: [socket] } = createHarness({
    cache, workspaceBindingId: cache.workspaceBindingId, autoReconnect: true,
    firstChallenge: async () => {
      await offline.postJson("https://pc.example", "/v1/auth/challenge", {});
      throw new Error("unexpected response");
    },
  });
  t.after(() => client.disconnect());
  await client.restoreCachedState();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await assert.rejects(client.connect(), RemoteHttpTransportError);
  assert.equal(client.state.connection, "reconnecting");
  assert.equal(client.state.deviceTasks["task-1"].status, "executing");
  t.mock.timers.tick(1_000);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(socket.sent[0].candidateSessionId, "session-fixture-2");
  socket.message(readyFrame("session-fixture-2"));
  await new Promise<void>(resolve => setImmediate(resolve));
  const commands = socket.sent.filter(frame => frame.type === "device.task.status");
  assert.equal(commands.length, 1);
  taskReply(socket, "session-fixture-2", commands[0], taskSnapshot("succeeded", now), 2);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(client.state.connection, "connected");
  assert.equal(client.state.deviceTasks["task-1"].status, "succeeded");
});

test("an HTTP denial and a disabled reconnect never schedule another challenge", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const autoReconnect of [true, false]) {
    const { client, sockets } = createHarness({ autoReconnect, firstChallenge: async () => {
      const http = createFetchRemoteHttpClient(async () => {
        if (!autoReconnect) throw new TypeError("offline");
        return Response.json({ message: "device denied" }, { status: 403 });
      });
      await http.postJson("https://pc.example", "/v1/auth/challenge", {});
      throw new Error("unexpected response");
    } });
    await assert.rejects(client.connect(), autoReconnect ? /device denied/ : /offline/);
    t.mock.timers.tick(30_000);
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(client.state.connection, "disconnected");
    assert.equal(sockets[0].sent.length, 0);
    client.disconnect();
  }
});

test("legacy caches and mismatched peer identities cannot seed a new session with old tasks", async () => {
  const saved = await savedTask();
  const { deviceTasks, deviceTaskIds, ...legacy } = saved.state;
  const peer = saved.pairing!;
  for (const cache of [
    { ...saved, pairing: undefined, state: legacy as RemoteClientState },
    { ...saved, pairing: undefined },
    { ...saved, pairing: { ...peer, deviceEpoch: peer.deviceEpoch + 1 } },
    { ...saved, pairing: { ...peer, deviceId: "another-device" } },
    { ...saved, pairing: { ...peer, gatewayIdentityFingerprint: "changed" } },
  ]) {
    const { client, sockets: [socket] } = createHarness({ cache, workspaceBindingId: cache.workspaceBindingId });
    await client.restoreCachedState();
    assert.deepEqual(client.state.deviceTasks, {});
    assert.deepEqual(client.state.deviceTaskIds, []);
    await connectWithReady(client, socket, "session-fixture-1");
    await waitFor(() => socket.sent.some(frame => frame.type === "stream.ack"));
    assert.deepEqual(client.state.deviceTasks, {});
    assert.ok(!socket.sent.some(frame => frame.type === "device.task.status"));
    client.disconnect();
  }
});

test("a restricted policy purges tasks before exposing connected state", async () => {
  const cache = await savedTask();
  const { client, sockets: [socket], getCache } = createHarness({ cache, workspaceBindingId: cache.workspaceBindingId });
  await client.restoreCachedState();
  const connected: string[][] = [];
  client.subscribe(state => { if (state.connection === "connected") connected.push(Object.keys(state.deviceTasks)); });
  await connectWithReady(client, socket, "session-fixture-1", ["conversation.read"]);
  await waitFor(() => getCache()?.state.deviceTaskIds.length === 0);
  assert.deepEqual(connected, [[]]);
  assert.ok(!socket.sent.some(frame => frame.type === "device.task.status"));
  client.disconnect();
});

test("a refused refresh preserves the last status and an explicit resync reads the same task", async () => {
  const cache = await savedTask();
  const { client, sockets: [socket], getCache } = createHarness({ cache, workspaceBindingId: cache.workspaceBindingId });
  const id = "session-fixture-1";
  await connectWithReady(client, socket, id);
  const commands = () => socket.sent.filter(frame => frame.type === "device.task.status");
  await waitFor(() => commands().length === 1);
  const sent = commands()[0];
  socket.message({ ...readyFrame(id), type: "command.failed", messageId: "failed", eventId: "failed", serverSeq: 2,
    requestId: sent.messageId, payload: { commandId: (sent.payload as { commandId: string }).commandId,
      commandType: "device.task.status", failedAt: now, error: { code: "pc_unavailable", message: "busy", retryable: true } } });
  await waitFor(() => socket.sent.some(frame => frame.type === "stream.ack" && (frame.payload as { ackServerSeq: number }).ackServerSeq === 2));
  assert.equal(client.state.connection, "connected");
  assert.equal(client.state.deviceTasks["task-1"].status, "executing");
  await client.requestFullResync();
  await waitFor(() => commands().length === 2);
  taskReply(socket, id, commands()[1], taskSnapshot("unknown", "2026-07-31T10:00:01.000Z"), 3);
  await waitFor(() => client.state.deviceTasks["task-1"].status === "unknown");
  client.disconnect();
});

test("caps a 64-task active resync batch below the Gateway frame budget", async () => {
  const saved = await savedTask();
  const taskIds = Array.from({ length: 64 }, (_, index) => `task-${index}`);
  const tasks = Object.fromEntries(taskIds.map((taskId, index) => [
    taskId,
    { ...taskSnapshot("executing", new Date(Date.parse(now) + index * 1_000).toISOString()), taskId },
  ]));
  const cache = {
    ...saved,
    state: { ...saved.state, deviceTasks: tasks, deviceTaskIds: taskIds },
  };
  const { client, sockets: [socket], getCache } = createHarness({ cache, workspaceBindingId: cache.workspaceBindingId });
  await client.restoreCachedState();
  await connectWithReady(client, socket, "session-fixture-1");
  await waitFor(() => socket.sent.filter(frame => frame.type === "device.task.status").length === 16);
  assert.equal(socket.sent.filter(frame => frame.type === "device.task.status").length, 16);
  client.disconnect();
});

test("paginates all 64 active task refreshes across the Gateway minute window", async t => {
  const saved = await savedTask();
  const taskIds = Array.from({ length: 64 }, (_, index) => `task-${index}`);
  const tasks = Object.fromEntries(taskIds.map((taskId, index) => [
    taskId,
    { ...taskSnapshot("executing", new Date(Date.parse(now) - index * 1_000).toISOString()), taskId },
  ]));
  const cache = { ...saved, state: { ...saved.state, deviceTasks: tasks, deviceTaskIds: taskIds } };
  const { client, sockets: [socket], getCache } = createHarness({ cache, workspaceBindingId: cache.workspaceBindingId });
  t.after(() => client.disconnect());
  await client.restoreCachedState();
  await connectWithReady(client, socket, "session-fixture-1");
  await waitFor(() => socket.sent.filter(frame => frame.type === "device.task.status").length === 16);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let sequence = 2;
  const replyBatch = async (batchIndex: number): Promise<void> => {
    const commands = socket.sent.filter(frame => frame.type === "device.task.status").slice(batchIndex * 16, (batchIndex + 1) * 16);
    assert.equal(commands.length, 16);
    const ackBefore = socket.sent.filter(frame => frame.type === "stream.ack").length;
    const lastTaskId = (commands.at(-1)!.payload as { taskId: string }).taskId;
    for (const command of commands) {
      const taskId = (command.payload as { taskId: string }).taskId;
      taskReply(socket, "session-fixture-1", command, { ...taskSnapshot("executing", now), taskId }, sequence);
      sequence += 2;
    }
    await flushUntil(() => socket.sent.filter(frame => frame.type === "stream.ack").length >= ackBefore + 32);
    await flushUntil(() => getCache()?.state.deviceTasks[lastTaskId]?.updatedAt === now);
  };
  for (let batch = 0; batch < 4; batch += 1) {
    await replyBatch(batch);
    if (batch < 3) {
      t.mock.timers.tick(60_000);
      await flushUntil(() => socket.sent.filter(frame => frame.type === "device.task.status").length === (batch + 2) * 16);
    }
  }
  assert.equal(socket.sent.filter(frame => frame.type === "device.task.status").length, 64);
});

test("does not spend resync budget on terminal task snapshots", async () => {
  const saved = await savedTask();
  const taskIds = Array.from({ length: 64 }, (_, index) => `task-${index}`);
  const tasks = Object.fromEntries(taskIds.map((taskId, index) => [
    taskId,
    { ...taskSnapshot("succeeded", new Date(Date.parse(now) - index * 1_000).toISOString()), taskId },
  ]));
  const cache = {
    ...saved,
    state: { ...saved.state, deviceTasks: tasks, deviceTaskIds: taskIds },
  };
  const { client, sockets: [socket] } = createHarness({ cache, workspaceBindingId: cache.workspaceBindingId });
  await client.restoreCachedState();
  await connectWithReady(client, socket, "session-fixture-1");
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(socket.sent.filter(frame => frame.type === "device.task.status").length, 0);
  client.disconnect();
});

test("the review cache is display-only and is cleared when the workspace binding changes", async () => {
  const { client, sockets: [socket], getCache } = createHarness({ reviews: true });
  const id = "session-fixture-1";
  await connectWithReady(client, socket, id, ["conversation.read", "device.read", "device.approve", "device.revoke"]);
  const list = client.listRegisterReadReviews();
  const command = () => socket.sent.find(frame => frame.type === "device.reads.review");
  await waitFor(() => !!command());
  const row = { taskId: "task-1", actionId: "action-1", targetLabel: "bench", unitId: 1, functionCode: 3, address: 1, quantity: 1,
    shareReading: true, status: "awaiting_approval", endpointLabel: "localhost:502", expiresAt: "2026-07-31T10:00:15.000Z",
    approval: { capabilitySnapshotId: "cap", connectionRevision: "rev", normalizedInputDigest: "a".repeat(64) } };
  const sent = command()!;
  socket.message({ ...readyFrame(id), type: "command.completed", messageId: "review", eventId: "review", serverSeq: 2,
    requestId: sent.messageId, payload: { commandId: (sent.payload as { commandId: string }).commandId, commandType: "device.reads.review",
      completedAt: now, result: { kind: "device_register_read_review", reads: [row] } } });
  const [active] = await list;
  assert.deepEqual(active, row);
  await waitFor(() => !!getCache()?.state.registerReadHistory);
  const saved = getCache()!;
  const restored = createHarness({ cache: saved, workspaceBindingId: saved.workspaceBindingId, reviews: true });
  await restored.client.restoreCachedState();
  assert.deepEqual(restored.client.state.registerReadHistory, { syncedAt: now, rows: [{
    taskId: "task-1", targetLabel: "bench", unitId: 1, functionCode: 3, address: 1, quantity: 1, status: "awaiting_approval",
  }] });
  restored.client.disconnect();
  socket.message({ ...readyFrame(id), type: "workspace.binding_changed", messageId: "changed", eventId: "changed", serverSeq: 3,
    payload: { previousWorkspaceBindingId: saved.workspaceBindingId, nextWorkspaceBindingId: "workspace-binding-2", changedAt: now } });
  await waitFor(() => getCache() === undefined);
  assert.equal(client.state.registerReadHistory, undefined);
  assert.equal(client.state.connection, "reconnecting");
  await assert.rejects(client.approveRegisterRead(active), /remote_session_not_ready/);
  assert.ok(!socket.sent.some(frame => frame.type === "device.task.approve"));
  client.disconnect();
});
