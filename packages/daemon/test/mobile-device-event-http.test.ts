import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";
import { createServer, type Server } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { WebSocket } from "ws";
import {
  REMOTE_MOBILE_DEVICE_EVENTS_FEATURE,
  REMOTE_PROTOCOL_VERSION,
  type DeviceEventEnvelopeV1,
  type RemoteServerFrameV1,
} from "@ling-stack/contracts";
import { createSqliteRunStore } from "@ling-stack/core";
import {
  authProofSigningBytes,
  authProofSigningInput,
  fingerprintPublicJwkSync,
  parseRemoteServerFrameV1,
  sha256,
  validateRemoteAuthChallengeV1,
  validateRemoteP256PublicJwkV1,
} from "@ling-stack/remote-protocol";
import { RemoteSessionClient, type RemoteBindingV1, type RemoteWebSocketLike } from "../../remote-client/dist/index.js";
import { MobileDeviceEventPeerPageSink } from "../../../apps/mobile/src/device/mobile-device-event-peer-page-sink.ts";
import { mobileDeviceEventStreamId } from "../../../apps/mobile/src/device/mobile-device-event-projection.ts";
import { gatewayEventDelivery } from "../../../apps/mobile/src/remote/mobile-device-event-delivery.ts";
import { openMobileEventTestStore } from "../../../apps/mobile/test/mobile-device-event-test-store.ts";
import { RemoteAccessController } from "../dist/features/remote-access/controller.js";
import { createRemoteGatewayIdentity } from "../dist/features/remote-access/pairing-auth-service.js";
import { RemoteAccessStateStore } from "../dist/features/remote-access/state-store.js";
import { SqliteMobileDeviceEventInbox } from "../dist/features/remote-access/mobile-device-event-inbox.js";

const managementOrigin = "http://localhost";
const managementCapability = "mobile-event-http-test-capability";
const gatewayOrigin = "https://mobile-event-http-fixture.invalid";
const now = new Date().toISOString();

async function freePort(): Promise<number> {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  assert.ok(address && typeof address !== "string");
  const port = address.port;
  probe.close();
  await once(probe, "close");
  return port;
}

async function listen(server: Server): Promise<number> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return address.port;
}

function managementHeaders(controller: RemoteAccessController): Record<string, string> {
  return {
    Origin: managementOrigin,
    "Content-Type": "application/json",
    "X-Ling-Mobile-Management-Capability": managementCapability,
    "X-Ling-CSRF-Token": controller.csrfToken,
  };
}

function createFrame(
  gatewayId: string,
  sessionId: string,
  clientSeq: number,
  payload: Record<string, unknown>,
): string {
  const sentAt = new Date().toISOString();
  return JSON.stringify({
    version: REMOTE_PROTOCOL_VERSION,
    type: "device.events.append",
    messageId: `event-message-${clientSeq}`,
    gatewayId,
    sessionId,
    sentAt,
    clientSeq,
    expiresAt: new Date(Date.now() + 30_000).toISOString(),
    payload,
  });
}

function createServerFrameQueue(socket: WebSocket): {
  next: () => Promise<RemoteServerFrameV1>;
  close: () => void;
} {
  const queue: RemoteServerFrameV1[] = [];
  const waiters: Array<(frame: RemoteServerFrameV1) => void> = [];
  const onMessage = (data: WebSocket.RawData, isBinary: boolean) => {
    assert.equal(isBinary, false);
    const frame = parseRemoteServerFrameV1(data.toString());
    const waiter = waiters.shift();
    if (waiter) waiter(frame);
    else queue.push(frame);
  };
  socket.on("message", onMessage);
  return {
    next: () => {
      const frame = queue.shift();
      if (frame) return Promise.resolve(frame);
      return new Promise<RemoteServerFrameV1>(resolve => waiters.push(resolve));
    },
    close: () => socket.off("message", onMessage),
  };
}

async function nextCommandResult(
  next: () => Promise<RemoteServerFrameV1>,
  commandId: string,
): Promise<RemoteServerFrameV1> {
  for (;;) {
    const frame = await next();
    if ((frame.type === "command.completed" || frame.type === "command.failed")
      && frame.payload.commandId === commandId) return frame;
  }
}

async function openAuthorizedEventGateway(t: TestContext) {
  const cwd = await mkdtemp(join(tmpdir(), "ling-mobile-event-http-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const stateDir = join(cwd, "gateway-state");
  const listenerPort = await freePort();
  const store = createSqliteRunStore(cwd);
  const state = new RemoteAccessStateStore({ stateDir, listenerPort, createIdentity: createRemoteGatewayIdentity });
  const devicePair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const devicePublicKey = validateRemoteP256PublicJwkV1(devicePair.publicKey.export({ format: "jwk" }));
  const deviceId = "mobile-event-http-device";
  state.updateState(current => ({
    ...current,
    enabled: true,
    gatewayOrigin,
    deviceEpoch: 1,
    pairedDevice: {
      deviceId,
      displayName: "HTTP fixture phone",
      platform: "android",
      publicKeyJwk: devicePublicKey,
      publicKeyFingerprint: fingerprintPublicJwkSync(devicePublicKey),
      deviceEpoch: 1,
      pairedAt: now,
    },
  }));
  const inbox = new SqliteMobileDeviceEventInbox(join(stateDir, "events.sqlite"));
  const controller = new RemoteAccessController({
    store,
    stateDir,
    listenerPort,
    workspaceDisplayName: "HTTP event fixture",
    managementCapability,
    managementAllowedOrigins: [managementOrigin],
    mobileDeviceEvents: inbox,
    now: () => now,
  });
  const managementServer = createServer((request, response) => {
    void controller.handleManagementRequest(request, response).catch(error => {
      if (!response.headersSent) response.writeHead(500, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: String(error) }));
    });
  });
  const managementPort = await listen(managementServer);
  await controller.startIfEnabled();
  t.after(async () => {
    await controller.stop();
    controller.close();
    inbox.close();
    store.close();
    managementServer.close();
    await once(managementServer, "close").catch(() => undefined);
  });
  const managementBase = `http://127.0.0.1:${managementPort}`;
  const scopeInput = {
    ownerId: "mobile-owner-http",
    taskId: "mobile-task-http",
    targetDeviceId: "target-device-http",
    connectionRevision: "connection-http-1",
    generation: 1,
  } as const;
  const authorize = await fetch(`${managementBase}/v1/mobile-access/device-events/authorize`, {
    method: "POST",
    headers: managementHeaders(controller),
    body: JSON.stringify(scopeInput),
  });
  assert.equal(authorize.status, 200);
  const authorized = (await authorize.json()) as { scope: typeof scopeInput & {
    gatewayId: string;
    deviceId: string;
    deviceEpoch: number;
    workspaceBindingId: string;
  } };
  assert.equal(authorized.scope.deviceId, deviceId);
  assert.equal(authorized.scope.deviceEpoch, 1);
  assert.equal(authorized.scope.workspaceBindingId, state.readState().workspaceBindingId);

  const listed = await fetch(`${managementBase}/v1/mobile-access/device-events`, {
    headers: managementHeaders(controller),
  });
  assert.equal(listed.status, 200);
  assert.deepEqual((await listed.json()).scopes, [authorized.scope]);

  return { deviceId, state, devicePair, listenerPort, scopeInput, managementBase, controller, inbox, authorized };
}

test("HTTP event authorization reaches the WebSocket append and durable inbox read, then revocation removes the scope", { timeout: 10_000 }, async t => {
  const { deviceId, devicePair, listenerPort, scopeInput, managementBase, controller, inbox, authorized } = await openAuthorizedEventGateway(t);
  const challengeResponse = await fetch(
    `http://127.0.0.1:${listenerPort}/v1/auth/challenge?feature=${encodeURIComponent(REMOTE_MOBILE_DEVICE_EVENTS_FEATURE)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId }),
    },
  );
  assert.equal(challengeResponse.status, 200);
  const validatedChallenge = validateRemoteAuthChallengeV1(await challengeResponse.json());
  assert.deepEqual(validatedChallenge.negotiatedFeatures, [REMOTE_MOBILE_DEVICE_EVENTS_FEATURE]);
  const proofUnsigned = {
    version: REMOTE_PROTOCOL_VERSION,
    protocolVersion: REMOTE_PROTOCOL_VERSION,
    resume: [],
    gatewayId: validatedChallenge.gatewayId,
    challengeId: validatedChallenge.challengeId,
    candidateSessionId: validatedChallenge.candidateSessionId,
    deviceId,
    deviceEpoch: validatedChallenge.deviceEpoch,
    clientNonce: randomBytes(32).toString("base64url"),
  } as const;
  const proofSignature = sign(
    "sha256",
    authProofSigningBytes(await authProofSigningInput(gatewayOrigin, validatedChallenge, proofUnsigned, sha256)),
    { key: devicePair.privateKey, dsaEncoding: "ieee-p1363" },
  ).toString("base64url");
  const socket = new WebSocket(`ws://127.0.0.1:${listenerPort}/v1/session`);
  const frames = createServerFrameQueue(socket);
  t.after(() => {
    frames.close();
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close();
  });
  await once(socket, "open");
  socket.send(JSON.stringify({ ...proofUnsigned, signature: proofSignature }));
  const ready = await frames.next();
  assert.equal(ready.type, "session.ready");
  assert.equal(ready.payload.deviceId, deviceId);

  const event = {
    ...scopeInput,
    sequence: 1,
    kind: "verification" as const,
    occurredAt: now,
  };
  socket.send(createFrame(validatedChallenge.gatewayId, validatedChallenge.candidateSessionId, 1, {
    commandId: "event-http-1",
    workspaceId: ready.payload.policy.workspaceId,
    event,
  }));
  const completion = await nextCommandResult(frames.next, "event-http-1");
  assert.equal(completion.type, "command.completed");
  if (completion.type === "command.completed") {
    assert.deepEqual(completion.payload.result, { kind: "device_event_ack", status: "appended", event });
  }
  assert.deepEqual(inbox.read(authorized.scope), [event]);

  const revoke = await fetch(`${managementBase}/v1/mobile-access/device-events/revoke`, {
    method: "POST",
    headers: managementHeaders(controller),
    body: JSON.stringify(scopeInput),
  });
  assert.equal(revoke.status, 200);
  assert.deepEqual((await revoke.json()).scope, authorized.scope);
  const afterRevoke = await fetch(`${managementBase}/v1/mobile-access/device-events`, {
    headers: managementHeaders(controller),
  });
  assert.equal(afterRevoke.status, 200);
  assert.deepEqual((await afterRevoke.json()).scopes, []);
  assert.throws(() => inbox.read(authorized.scope), /is not authorized/);
});

test("Mobile SQLite retries a lost generation snapshot acknowledgement over a new authenticated Gateway session", { timeout: 15_000 }, async t => {
  const { deviceId, state, devicePair, listenerPort, scopeInput, managementBase, controller, inbox, authorized } =
    await openAuthorizedEventGateway(t);
  const identity = state.readOrCreateIdentity();
  const binding: RemoteBindingV1 = {
    version: 1, status: "active", gatewayId: identity.gatewayId, gatewayOrigin, deviceId, deviceEpoch: 1,
    gatewayIdentityPublicKeyJwk: identity.publicKeyJwk, gatewayIdentityFingerprint: identity.publicKeyFingerprint,
    deviceKeyId: "mobile-event-key", pairedAt: now, workspaceBindingId: authorized.scope.workspaceBindingId,
  };
  const { store, database } = await openMobileEventTestStore(":memory:");
  t.after(() => store.close());
  let lostSession: Promise<number> | undefined;
  const client = new RemoteSessionClient({
    binding, autoReconnect: false, requestMobileDeviceEvents: true, clock: { now: () => now },
    entropy: { randomBytes, randomId: prefix => prefix + "_" + randomBytes(12).toString("hex") },
    keys: {
      generateOrLoad: async () => assert.fail("unexpected key generation"),
      sign: async (_, bytes) => sign("sha256", bytes, { key: devicePair.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url"),
      verify: async (jwk, bytes, signature) => verify("sha256", bytes, {
        key: createPublicKey({ format: "jwk", key: jwk as JsonWebKey }), dsaEncoding: "ieee-p1363",
      }, Buffer.from(signature, "base64url")),
      delete: async () => undefined,
    },
    bindingStore: { read: async () => binding, write: async () => undefined, remove: async () => undefined },
    cacheStore: { read: async () => undefined, write: async () => undefined, remove: async () => undefined },
    http: {
      getJson: async () => assert.fail("unexpected GET"),
      postJson: async <T>(origin: string, path: string, body: unknown) => {
        assert.equal(origin, gatewayOrigin);
        const response = await fetch(`http://127.0.0.1:${listenerPort}${path}`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        return { status: response.status, body: await response.json() as T };
      },
    },
    webSocketFactory: () => {
      const socket = new WebSocket(`ws://127.0.0.1:${listenerPort}/v1/session`);
      return {
        get readyState() { return socket.readyState; },
        send: data => socket.send(data),
        close: (code, reason) => socket.close(code, reason),
        addEventListener(type, listener) {
          if (type !== "message") {
            socket.addEventListener(type, listener as () => void);
            return;
          }
          socket.addEventListener("message", message => {
            const frame = parseRemoteServerFrameV1(String(message.data));
            if (!lostSession && frame.type === "command.completed" && frame.payload.commandType === "device.events.append"
              && frame.payload.result.event.generation === 2) {
              lostSession = new Promise<number>(resolve => socket.once("close", resolve));
              socket.terminate();
              return;
            }
            (listener as (event: { data: unknown }) => void)(message);
          });
        },
      } satisfies RemoteWebSocketLike;
    },
  });
  t.after(() => client.disconnect());
  await client.connect();
  const firstSession = client.mobileDeviceEventSessionId;
  assert.ok(firstSession);
  const streamId = mobileDeviceEventStreamId(scopeInput);
  const sink = (generation: number) => new MobileDeviceEventPeerPageSink({
    store, scope: authorized.scope, ownerId: scopeInput.ownerId, streamId,
    generation, targetPeerId: identity.publicKeyFingerprint, deliver: gatewayEventDelivery(scopeInput, client),
  });
  const journalEvent = (generation: number, sequence: number): DeviceEventEnvelopeV1 => ({
    schemaVersion: "1.0", streamId, generation, sequence, ownerKind: "mobile", ownerId: scopeInput.ownerId,
    eventId: `event-${generation}-${sequence}`, subjectKind: "task", subjectId: scopeInput.taskId,
    kind: "verification", occurredAt: now, receivedAt: now, provenance: ["mobile-journal"],
    redactionClass: "sensitive", payload: { privateDetail: "phone-only" },
  });
  const first = { ...scopeInput, sequence: 1, kind: "verification" as const, occurredAt: now };
  assert.equal(await client.appendMobileDeviceEvent(first), "appended");
  assert.equal(await sink(1).append(journalEvent(1, 1)), "duplicate");
  assert.deepEqual(inbox.read(authorized.scope), [first]);
  const generationTwo = { ...scopeInput, generation: 2 };
  const secondScope = { ...authorized.scope, generation: 2 };
  const authorize = await fetch(`${managementBase}/v1/mobile-access/device-events/authorize`, {
    method: "POST", headers: managementHeaders(controller), body: JSON.stringify(generationTwo),
  });
  assert.equal(authorize.status, 200);
  const second = { ...first, generation: 2, sequence: 4 };
  await assert.rejects(client.appendMobileDeviceEvent(second), /requires a projection snapshot/);
  const transition = journalEvent(2, 4);
  // A queued stream ACK can observe CLOSING before ws emits its close event.
  await assert.rejects(sink(2).append(transition), {
    message: /^remote_socket_(?:closed_1006|not_connected)$/u,
  });
  assert.ok(lostSession);
  assert.equal(await lostSession, 1006);
  assert.equal(client.mobileDeviceEventSessionId, undefined);
  const pending = database.prepare("SELECT page_json FROM mobile_device_event_peer_pages WHERE acknowledged=0").get();
  const snapshot = JSON.parse(String(pending?.page_json)).snapshot;
  assert.equal(snapshot.generation, 2);
  assert.equal(snapshot.lastSequence, 4);
  assert.equal(snapshot.streamId, streamId);
  assert.equal(snapshot.redacted, true);
  assert.deepEqual(inbox.read(secondScope), [{ ...second, snapshot }]);
  await client.connect();
  assert.notEqual(client.mobileDeviceEventSessionId, firstSession);
  assert.equal(await sink(2).append(transition), "duplicate");
  assert.equal(database.prepare("SELECT count(*) n FROM mobile_device_event_peer_pages WHERE acknowledged=0").get()?.n, 0);
  await assert.rejects(sink(1).append(journalEvent(1, 1)), { code: "generation_mismatch" });
  await assert.rejects(client.appendMobileDeviceEvent(first), /older Mobile event generation/);
  for (const change of [{ streamId: "another-stream" }, { snapshotId: "other" }]) {
    await assert.rejects(client.appendMobileDeviceEvent({ ...second, snapshot: { ...snapshot, ...change } }), /does not match/);
  }
  assert.equal(await sink(2).append(journalEvent(2, 5)), "appended");
  assert.deepEqual(inbox.read(secondScope).map(row => row.sequence), [4, 5]);
  const revoke = await fetch(`${managementBase}/v1/mobile-access/device-events/revoke`, {
    method: "POST", headers: managementHeaders(controller), body: JSON.stringify(generationTwo),
  });
  assert.equal(revoke.status, 200);
  await assert.rejects(client.appendMobileDeviceEvent({ ...second, snapshot }), /not currently authorized/);
});
