import assert from "node:assert/strict";
import test from "node:test";

import { RemoteSessionClient } from "../dist/index.js";
import type {
  RemoteBindingV1,
  RemoteHttpClient,
  RemoteSocketCloseEvent,
  RemoteSocketMessageEvent,
  RemoteWebSocketLike,
} from "../dist/index.js";
import { fixture } from "./canonical-signing-fixture.ts";

const binding: RemoteBindingV1 = {
  version: 1,
  status: "active",
  gatewayId: "gateway-fixture-1",
  gatewayOrigin: "https://ling-pc.example.ts.net",
  gatewayIdentityPublicKeyJwk: fixture.gatewayIdentity.publicKeyJwk,
  gatewayIdentityFingerprint: fixture.gatewayIdentity.fingerprint,
  deviceId: "device-fixture-1",
  deviceKeyId: "ling.remote.device.gateway-fixture-1",
  deviceEpoch: 7,
  pairedAt: "2026-07-31T10:00:00.000Z",
  workspaceBindingId: "workspace-binding-1",
};

const authChallenge = {
  version: 1,
  gatewayId: binding.gatewayId,
  challengeId: "challenge-fixture-1",
  serverNonce: fixture.authChallenge.input.serverNonce,
  candidateSessionId: "session-fixture-1",
  deviceEpoch: binding.deviceEpoch,
  issuedAt: "2026-07-31T10:00:00.000Z",
  expiresAt: "2026-07-31T10:00:30.000Z",
  supportedProtocolVersions: [1],
  gatewaySignature: fixture.authChallenge.signatureBase64Url,
};

test("local revocation attempts every cleanup step and can retry after a partial failure", async () => {
  const operations: Array<[string, string?]> = [];
  let failFirstWrite = true;
  const client = new RemoteSessionClient({
    binding,
    autoReconnect: false,
    clock: { now: () => "2026-07-31T10:00:00.000Z" },
    entropy: {
      randomBytes: (length) => new Uint8Array(length).fill(2),
      randomId: (prefix) => `${prefix}_1`,
    },
    keys: {
      generateOrLoad: async () => { throw new Error("not_used"); },
      sign: async (): Promise<string> => { throw new Error("not_used"); },
      verify: async () => false,
      delete: async (keyId) => { operations.push(["delete_key", keyId]); },
    },
    bindingStore: {
      read: async () => binding,
      write: async (next) => {
        operations.push(["write_revoked", next.status]);
        if (failFirstWrite) {
          failFirstWrite = false;
          throw new Error("secure_store_temporarily_unavailable");
        }
      },
      remove: async () => { operations.push(["remove_binding"]); },
    },
    cacheStore: {
      read: async () => undefined,
      write: async () => undefined,
      remove: async (workspaceBindingId) => { operations.push(["remove_cache", workspaceBindingId]); },
    },
    http: {
      getJson: async () => { throw new Error("not_used"); },
      postJson: async () => { throw new Error("not_used"); },
    } satisfies RemoteHttpClient,
    webSocketFactory: () => { throw new Error("not_used"); },
  });

  await assert.rejects(client.revokeLocal(), /remote_local_revoke_incomplete/u);
  assert.equal(client.state.connection, "revoked");
  assert.deepEqual(operations, [
    ["write_revoked", "revoked"],
    ["remove_cache", "workspace-binding-1"],
    ["delete_key", "ling.remote.device.gateway-fixture-1"],
    ["remove_binding"],
  ]);

  operations.length = 0;
  await client.revokeLocal();
  assert.deepEqual(operations, [
    ["write_revoked", "revoked"],
    ["remove_cache", "workspace-binding-1"],
    ["delete_key", "ling.remote.device.gateway-fixture-1"],
    ["remove_binding"],
  ]);
});

test("revocation invalidates an authentication attempt before it can create a socket", async () => {
  const signing = deferred<string>();
  let signStarted = false;
  let socketCreations = 0;
  const client = new RemoteSessionClient({
    binding,
    autoReconnect: false,
    clock: { now: () => "2026-07-31T10:00:00.000Z" },
    entropy: {
      randomBytes: (length) => new Uint8Array(length).fill(2),
      randomId: (prefix) => `${prefix}_1`,
    },
    keys: {
      generateOrLoad: async () => { throw new Error("not_used"); },
      sign: async (): Promise<string> => {
        signStarted = true;
        return await signing.promise;
      },
      verify: async () => true,
      delete: async () => undefined,
    },
    bindingStore: {
      read: async () => binding,
      write: async () => undefined,
      remove: async () => undefined,
    },
    cacheStore: {
      read: async () => undefined,
      write: async () => undefined,
      remove: async () => undefined,
    },
    http: {
      getJson: async () => { throw new Error("not_used"); },
      postJson: async <T>() => ({ status: 200, body: authChallenge as T }),
    } satisfies RemoteHttpClient,
    webSocketFactory: () => {
      socketCreations += 1;
      throw new Error("socket_must_not_be_created");
    },
  });

  const connecting = client.connect();
  await waitFor(() => signStarted);
  await client.revokeLocal();
  signing.resolve(fixture.authProof.signatureBase64Url);

  await assert.rejects(connecting, /remote_connection_invalidated/u);
  assert.equal(socketCreations, 0);
  assert.equal(client.state.connection, "revoked");
});

function connectionFixture(postJson: RemoteHttpClient["postJson"], autoReconnect = false) {
  const sockets: ReturnType<typeof createClosableSocket>[] = [];
  const client = new RemoteSessionClient({
    binding,
    autoReconnect,
    clock: { now: () => "2026-07-31T10:00:00.000Z" },
    entropy: {
      randomBytes: (length) => new Uint8Array(length).fill(2),
      randomId: (prefix) => `${prefix}_1`,
    },
    keys: {
      generateOrLoad: async () => { throw new Error("not_used"); },
      sign: async () => fixture.authProof.signatureBase64Url,
      verify: async () => true,
      delete: async () => undefined,
    },
    bindingStore: {
      read: async () => binding,
      write: async () => undefined,
      remove: async () => undefined,
    },
    cacheStore: {
      read: async () => undefined,
      write: async () => undefined,
      remove: async () => undefined,
    },
    http: {
      getJson: async () => { throw new Error("not_used"); },
      postJson,
    } satisfies RemoteHttpClient,
    webSocketFactory: () => {
      const socket = createClosableSocket();
      sockets.push(socket);
      return socket;
    },
  });
  return { client, sockets };
}

test("unreachable PC leaves connecting, retries automatically and stops on disconnect", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let attempts = 0;
  const { client } = connectionFixture(async () => {
    attempts++;
    throw new TypeError("Network request failed");
  }, true);
  await assert.rejects(client.connect(), /Network request failed/u);
  assert.equal(client.state.connection, "disconnected");
  assert.equal(client.state.lastError, "Network request failed");
  t.mock.timers.tick(1000);
  assert.equal(attempts, 2);
  await assert.rejects(client.connect(), /Network request failed/u);
  client.disconnect();
  t.mock.timers.tick(30_000);
  assert.equal(attempts, 2);
});

test("a stuck challenge expires, aborts HTTP and cannot compete with a manual retry", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pending = deferred<{ status: number; body: unknown }>();
  let signal: AbortSignal | undefined;
  let attempts = 0;
  const { client, sockets } = connectionFixture(async <T>(_origin: string, _path: string, _body: unknown, requestSignal?: AbortSignal) => {
    attempts++;
    if (attempts > 1) throw new Error("manual_retry");
    signal = requestSignal;
    return await pending.promise as { status: number; body: T };
  }, true);
  const first = client.connect();
  t.mock.timers.tick(10_000);
  await assert.rejects(first, /remote_auth_timeout/u);
  assert.equal(signal?.aborted, true);
  assert.equal(client.state.connection, "disconnected");
  await assert.rejects(client.connect(), /manual_retry/u);
  pending.resolve({ status: 200, body: authChallenge });
  await new Promise<void>((resolve) => setImmediate(resolve));
  t.mock.timers.tick(30_000);
  assert.equal(attempts, 2);
  assert.equal(sockets.length, 0);
  assert.equal(client.state.lastError, "manual_retry");
});

test("a mismatched PC identity fails closed without background retries", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let attempts = 0;
  const { client, sockets } = connectionFixture(async <T>() => {
    attempts++;
    return { status: 200, body: { ...authChallenge, deviceEpoch: 9 } as T };
  }, true);
  await assert.rejects(client.connect(), /identity_mismatch/u);
  assert.equal(client.state.connection, "disconnected");
  t.mock.timers.tick(30_000);
  assert.equal(attempts, 1);
  assert.equal(sockets.length, 0);
});

test("a missing first conversation list times out and a malformed response stops automatic retries", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { client, sockets } = connectionFixture(async <T>() => ({ status: 200, body: authChallenge as T }), true);
  const connected = client.connect();
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  await flush();
  const now = authChallenge.issuedAt;
  const ready = {
    version: 1, type: "session.ready", messageId: "m1", gatewayId: binding.gatewayId,
    sessionId: authChallenge.candidateSessionId, sentAt: now, streamId: "control", eventId: "e1", serverSeq: 1, occurredAt: now,
    payload: {
      deviceId: binding.deviceId, protocolVersion: 1, connectedAt: now,
      policy: {
        version: 1, workspaceId: "default", workspaceBindingId: binding.workspaceBindingId, policyVersion: 1,
        conversationAccess: { mode: "all_in_workspace", kinds: ["conversation"] }, capabilities: ["conversation.read"],
      },
    },
  };
  sockets[0].message(ready);
  await connected;
  await flush();
  t.mock.timers.tick(10_000);
  assert.equal(client.state.lastError, "remote_list_timeout");
  assert.equal(client.state.conversationListCurrent, false);
  t.mock.timers.tick(1_000);
  await flush();
  assert.equal(sockets.length, 2);
  sockets[1].message(ready);
  sockets[1].message({
    ...ready, type: "conversation.list_snapshot", streamId: "workspace",
    payload: { workspaceId: "default", workspaceBindingId: binding.workspaceBindingId, conversations: [], generatedAt: now },
  });
  await flush();
  assert.equal(client.state.conversationListCurrent, true);
  sockets[1].message({ ...ready, type: "profile.snapshot", streamId: "workspace", serverSeq: 2, payload: {} });
  await flush();
  assert.equal(client.state.connection, "disconnected");
  assert.equal(client.state.conversationListCurrent, false);
  t.mock.timers.tick(30_000);
  await flush();
  assert.equal(sockets.length, 2);
  client.disconnect();
});

test("a socket close before session ready rejects connect and permits a fresh retry", async () => {
  const { client, sockets } = connectionFixture(async <T>() => ({ status: 200, body: authChallenge as T }));

  const firstConnect = client.connect();
  await waitFor(() => sockets.length === 1);
  sockets[0].close(1006, "network_lost_before_ready");
  await assert.rejects(firstConnect, /network_lost_before_ready/u);
  assert.equal(client.state.connection, "reconnecting");

  const retry = client.connect();
  await waitFor(() => sockets.length === 2);
  sockets[1].close(1006, "retry_closed_before_ready");
  await assert.rejects(retry, /retry_closed_before_ready/u);
  assert.equal(client.state.connection, "reconnecting");
  client.disconnect();
});

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 1));
  }
  throw new Error("condition_not_met");
}

function createClosableSocket(): RemoteWebSocketLike & { message(frame: unknown): void } {
  const closeListeners: Array<(event: RemoteSocketCloseEvent) => void> = [];
  const messageListeners: Array<(event: RemoteSocketMessageEvent) => void> = [];
  return {
    readyState: 1,
    message(frame) {
      for (const listener of messageListeners) listener({ data: JSON.stringify(frame) });
    },
    send: (_data: string): void => undefined,
    addEventListener: (
      type: "open" | "message" | "close" | "error",
      listener: (() => void) | ((event: RemoteSocketMessageEvent) => void) | ((event: RemoteSocketCloseEvent) => void),
    ): void => {
      if (type === "close") closeListeners.push(listener as (event: RemoteSocketCloseEvent) => void);
      if (type === "message") messageListeners.push(listener as (event: RemoteSocketMessageEvent) => void);
    },
    close(code?: number, reason?: string): void {
      for (const listener of closeListeners) listener({ code, reason });
    },
  };
}
