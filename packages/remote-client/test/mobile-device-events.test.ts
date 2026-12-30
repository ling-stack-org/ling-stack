import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import {
  REMOTE_MOBILE_DEVICE_EVENTS_FEATURE,
  REMOTE_PROTOCOL_VERSION,
  type RemoteMobileDeviceEventV1,
} from "@ling-stack/contracts";
import {
  RemoteSessionClient,
  type RemoteBindingV1,
  type RemoteSocketCloseEvent,
  type RemoteSocketMessageEvent,
  type RemoteWebSocketLike,
} from "../dist/index.js";
import { fixture } from "./canonical-signing-fixture.ts";

const now = "2026-07-31T10:00:00.000Z";

class FakeSocket implements RemoteWebSocketLike {
  readyState = 0;
  readonly sent: unknown[] = [];
  readonly listeners = {
    open: [] as Array<() => void>,
    message: [] as Array<(event: RemoteSocketMessageEvent) => void>,
    close: [] as Array<(event: RemoteSocketCloseEvent) => void>,
    error: [] as Array<() => void>,
  };

  addEventListener(
    type: "open" | "message" | "close" | "error",
    listener: (() => void) | ((event: RemoteSocketMessageEvent) => void) | ((event: RemoteSocketCloseEvent) => void),
  ): void {
    if (type === "open") this.listeners.open.push(listener as () => void);
    if (type === "message") this.listeners.message.push(listener as (event: RemoteSocketMessageEvent) => void);
    if (type === "close") this.listeners.close.push(listener as (event: RemoteSocketCloseEvent) => void);
    if (type === "error") this.listeners.error.push(listener as () => void);
  }

  send(data: string): void { this.sent.push(JSON.parse(data)); }

  close(code?: number, reason?: string): void {
    this.readyState = 3;
    for (const listener of this.listeners.close) listener({ code, reason });
  }

  open(): void {
    this.readyState = 1;
    for (const listener of this.listeners.open) listener();
  }

  message(frame: unknown): void {
    for (const listener of this.listeners.message) listener({ data: JSON.stringify(frame) });
  }
}

function waitFor(predicate: () => boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + 2_000;
    const check = () => {
      if (predicate()) return resolve();
      if (Date.now() >= deadline) return reject(new Error("condition_timeout"));
      setTimeout(check, 1);
    };
    check();
  });
}

async function mobileEventSession(t: TestContext, onRandomId?: (prefix: string) => void) {
  const socket = new FakeSocket();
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
    pairedAt: now,
  };
  let sequence = 0;
  const client = new RemoteSessionClient({
    binding,
    autoReconnect: false,
    requestMobileDeviceEvents: true,
    clock: { now: () => now },
    entropy: {
      randomBytes: (length) => new Uint8Array(length).fill(2),
      randomId: prefix => { onRandomId?.(prefix); return `${prefix}_${++sequence}`; },
    },
    keys: {
      generateOrLoad: async () => { throw new Error("not_used"); },
      sign: async () => fixture.authProof.signatureBase64Url,
      verify: async () => true,
      delete: async (): Promise<void> => undefined,
    },
    bindingStore: {
      read: async () => binding,
      write: async (next) => { binding = next; },
      remove: async () => { binding = undefined; },
    },
    cacheStore: { read: async () => undefined, write: async () => undefined, remove: async () => undefined },
    http: {
      getJson: async () => { throw new Error("not_used"); },
      postJson: async <T>(_origin: string, path: string) => {
        assert.equal(path, "/v1/auth/challenge?feature=" + REMOTE_MOBILE_DEVICE_EVENTS_FEATURE);
        return {
          status: 200,
          body: {
            version: 1,
            gatewayId: "gateway-fixture-1",
            challengeId: "challenge-fixture-1",
            serverNonce: fixture.authChallenge.input.serverNonce,
            candidateSessionId: "session-fixture-1",
            deviceEpoch: 7,
            issuedAt: now,
            expiresAt: "2026-07-31T10:00:30.000Z",
            supportedProtocolVersions: [1],
            negotiatedFeatures: [REMOTE_MOBILE_DEVICE_EVENTS_FEATURE],
            gatewaySignature: fixture.authChallenge.signatureBase64Url,
          } as T,
        };
      },
    },
    webSocketFactory: () => socket,
  });

  t.after(() => client.disconnect());
  const connecting = client.connect();
  await waitFor(() => socket.listeners.open.length > 0);
  socket.open();
  await waitFor(() => socket.sent.length > 0);
  const readyFrame = {
    version: REMOTE_PROTOCOL_VERSION,
    type: "session.ready" as const,
    messageId: "server-message-1",
    gatewayId: "gateway-fixture-1",
    sessionId: "session-fixture-1",
    sentAt: now,
    payload: {
      deviceId: "device-fixture-1",
      protocolVersion: 1,
      policy: {
        version: 1,
        workspaceId: "workspace-1",
        workspaceBindingId: "workspace-binding-1",
        policyVersion: 1,
        conversationAccess: { mode: "all_in_workspace", kinds: ["channel", "conversation", "teammate_direct"] },
        capabilities: ["conversation.read", "device.events.append"],
      },
      connectedAt: now,
    },
    streamId: "control-stream-1",
    eventId: "event-1",
    serverSeq: 1,
    occurredAt: now,
  };
  socket.message(readyFrame);
  await connecting;
  assert.equal(client.state.connection, "connected");
  assert.equal(client.supportsMobileDeviceEvents, true);
  assert.equal(client.mobileDeviceEventSessionId, "session-fixture-1");

  const event: RemoteMobileDeviceEventV1 = {
    ownerId: "mobile-owner-1",
    taskId: "mobile-task-1",
    targetDeviceId: "target-device-1",
    connectionRevision: "connection-1",
    generation: 1,
    sequence: 1,
    kind: "verification",
    occurredAt: now,
  };
  return { client, event, socket, readyFrame };
}

test("RemoteSessionClient negotiates and appends a bound Mobile device event", async t => {
  const { client, event, socket, readyFrame } = await mobileEventSession(t);
  const appended = client.appendMobileDeviceEvent(event);
  await waitFor(() => socket.sent.some(frame => (frame as { type?: string }).type === "device.events.append"));
  const sent = socket.sent.find(frame => (frame as { type?: string }).type === "device.events.append") as {
    readonly messageId: string;
    readonly payload: { readonly commandId: string; readonly event: RemoteMobileDeviceEventV1 };
  };
  assert.deepEqual(sent.payload.event, event);
  socket.message({ ...readyFrame, type: "command.accepted", serverSeq: 2, messageId: "server-message-2", eventId: "event-2",
    requestId: sent.messageId, payload: { commandId: sent.payload.commandId, commandType: "device.events.append", acceptedAt: now } });
  socket.message({ ...readyFrame, type: "command.completed", serverSeq: 3, messageId: "server-message-3", eventId: "event-3",
    requestId: sent.messageId, payload: { commandId: sent.payload.commandId, commandType: "device.events.append", completedAt: now,
      result: { kind: "device_event_ack", status: "appended", event } } });
  assert.equal(await appended, "appended");
});

test("cancelling a Mobile event before send, including during ID generation, emits no append frame", async t => {
  for (const when of ["before", "device_event", "message"]) {
    const controller = new AbortController();
    let preparing = false;
    const { client, socket, event } = await mobileEventSession(t, prefix => {
      if (preparing && prefix === when) controller.abort();
    });
    if (when === "before") controller.abort();
    preparing = true;
    await assert.rejects(client.appendMobileDeviceEvent(event, controller.signal), /mobile_device_events_aborted/);
    assert.equal(socket.sent.some(frame => (frame as { type?: string }).type === "device.events.append"), false);
  }
});

test("cancelling an in-flight append releases the waiter and a late acknowledgement cannot complete the retry", { timeout: 3_000 }, async t => {
  const { client, socket, event, readyFrame } = await mobileEventSession(t);
  const appends = () => socket.sent.filter(frame => (frame as { type?: string }).type === "device.events.append") as {
    messageId: string; payload: { commandId: string };
  }[];
  const controller = new AbortController();
  const first = client.appendMobileDeviceEvent(event, controller.signal);
  await waitFor(() => appends().length === 1);
  controller.abort();
  await assert.rejects(first, /mobile_device_events_aborted/);
  const retry = client.appendMobileDeviceEvent(event);
  await waitFor(() => appends().length === 2);
  for (const [index, sent] of appends().entries()) {
    const seq = index + 2;
    socket.message({ ...readyFrame, type: "command.completed", serverSeq: seq, messageId: `server-message-${seq}`, eventId: `event-${seq}`,
      requestId: sent.messageId, payload: { commandId: sent.payload.commandId, commandType: "device.events.append", completedAt: now,
        result: { kind: "device_event_ack", status: index === 0 ? "appended" : "duplicate", event } } });
  }
  assert.equal(await retry, "duplicate");
});
