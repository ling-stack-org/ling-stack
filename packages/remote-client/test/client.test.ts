import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { CONVERSATION_VISUALIZATION_MAX_BYTES, REMOTE_VISUALIZATION_CHUNKS_FEATURE, REMOTE_VISUALIZATION_CHUNK_BYTES, REMOTE_VISUALIZATION_FEATURE } from "@ling-stack/contracts";
import test from "node:test";

import { RemoteSessionClient } from "../dist/index.js";
import type {
  RemoteBindingV1,
  RemoteSocketCloseEvent,
  RemoteSocketMessageEvent,
  RemoteConnectionDiagnosticV1,
  RemoteWebSocketLike,
} from "../dist/index.js";
import type { PairedWebRtcRouteV1 } from "@ling-stack/remote-protocol";
import { fixture } from "./canonical-signing-fixture.ts";

const now = "2026-07-31T10:00:00.000Z";

interface SentFrame {
  readonly type?: string;
  readonly candidateSessionId?: string;
  readonly payload?: {
    readonly scope?: { readonly workspaceId?: string };
    readonly ackServerSeq?: number;
  };
  readonly [key: string]: unknown;
}

class FakeSocket implements RemoteWebSocketLike {
  readyState = 0;
  sent: SentFrame[] = [];
  listeners: {
    open: Array<() => void>;
    message: Array<(event: RemoteSocketMessageEvent) => void>;
    close: Array<(event: RemoteSocketCloseEvent) => void>;
    error: Array<() => void>;
  } = { open: [], message: [], close: [], error: [] };

  addEventListener(
    type: "open" | "message" | "close" | "error",
    listener: (() => void) | ((event: RemoteSocketMessageEvent) => void) | ((event: RemoteSocketCloseEvent) => void),
  ): void {
    if (type === "open") this.listeners.open.push(listener as () => void);
    if (type === "message") this.listeners.message.push(listener as (event: RemoteSocketMessageEvent) => void);
    if (type === "close") this.listeners.close.push(listener as (event: RemoteSocketCloseEvent) => void);
    if (type === "error") this.listeners.error.push(listener as () => void);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as SentFrame);
  }

  close(code?: number, reason?: string): void {
    this.readyState = 3;
    for (const listener of this.listeners.close) listener({ code, reason });
  }

  open() {
    this.readyState = 1;
    for (const listener of this.listeners.open) listener();
  }

  message(frame: unknown): void {
    for (const listener of this.listeners.message) listener({ data: JSON.stringify(frame) });
  }
}

for (const variant of ["legacy", "new-phone-old-pc", "negotiated", "chunks"] as const) {
  test(`remote session ${variant} preserves history and gates visualization reads by negotiation`, async () => {
    const socket = new FakeSocket();
    let cacheWrites = 0;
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
    const client = new RemoteSessionClient({
      binding,
      autoReconnect: false,
      requestConversationVisualizations: variant !== "legacy",
      clock: { now: () => now },
      entropy: {
        randomBytes: (length) => new Uint8Array(length).fill(2),
        randomId: (() => { let sequence = 0; return (prefix: string) => `${prefix}_${++sequence}`; })(),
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
      cacheStore: {
        read: async () => undefined,
        write: async () => { cacheWrites += 1; },
        remove: async () => undefined,
      },
      http: {
        getJson: async () => { throw new Error("not_used"); },
        postJson: async <T>(_origin: string, path: string, body: unknown) => {
          assert.equal(path, variant === "legacy" ? "/v1/auth/challenge" :
            "/v1/auth/challenge?feature=" + REMOTE_VISUALIZATION_FEATURE + "&feature=" + REMOTE_VISUALIZATION_CHUNKS_FEATURE);
          assert.equal((body as { deviceId?: string }).deviceId, "device-fixture-1");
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
              ...(variant === "chunks" ? { negotiatedFeatures: [REMOTE_VISUALIZATION_FEATURE, REMOTE_VISUALIZATION_CHUNKS_FEATURE] }
                : variant === "negotiated" ? { negotiatedFeatures: [REMOTE_VISUALIZATION_FEATURE] } : {}),
              gatewaySignature: fixture.authChallenge.signatureBase64Url,
            } as T,
          };
        },
      },
      webSocketFactory: (url: string) => {
        assert.equal(url, "wss://ling-pc.example.ts.net/v1/session");
        return socket;
      },
    });

    const connecting = client.connect();
    await waitFor(() => socket.listeners.open.length > 0);
    socket.open();
    await Promise.resolve();
    assert.equal(socket.sent[0].candidateSessionId, "session-fixture-1");
    const readyFrame = {
      version: 1,
      type: "session.ready",
      messageId: "server-message-1",
      gatewayId: "gateway-fixture-1",
      sessionId: "session-fixture-1",
      sentAt: now,
      payload: {
        deviceId: "device-fixture-1",
        protocolVersion: 1,
        policy: {
          version: 1,
          workspaceId: "default",
          workspaceBindingId: "workspace-binding-1",
          policyVersion: 1,
          conversationAccess: { mode: "all_in_workspace", kinds: ["channel", "conversation", "teammate_direct"] },
          capabilities: ["conversation.read", "conversation.send_text", "conversation.mark_read", "profile.read", "profile.update"],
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
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(client.state.connection, "connected");
    assert.equal(client.state.conversationListCurrent, false);
    assert.equal(client.registerReadReviewSessionId, undefined);
    await assert.rejects(client.listRegisterReadReviews(), /device_review_unavailable/u);
    assert.ok(!socket.sent.some(frame => frame.type === "device.reads.review"));
    assert.equal(client.state.workspaceBindingId, "workspace-binding-1");
    assert.equal((binding as RemoteBindingV1).workspaceBindingId, "workspace-binding-1");
    assert.ok(socket.sent.some((frame) => frame.type === "stream.subscribe" && (frame.payload as { scope: { workspaceId: string } }).scope.workspaceId === "default"));
    assert.ok(socket.sent.some((frame) => frame.type === "stream.ack" && (frame.payload as { ackServerSeq: number }).ackServerSeq === 1));
    socket.message({
      ...readyFrame, type: "conversation.list_snapshot", streamId: "workspace-stream-1",
      messageId: "server-message-list", eventId: "event-list",
      payload: { workspaceId: "default", workspaceBindingId: "workspace-binding-1", conversations: [], generatedAt: now },
    });
    await waitFor(() => client.state.conversationListCurrent === true);

    const artifactId = "viz_" + "a".repeat(32);
    let serverSeq = 1;
    const chunked = variant === "chunks";
    const capable = chunked || variant === "negotiated";
    assert.equal(client.supportsConversationVisualizations, capable);
    if (capable) {
      const prefix = "<main>" + "a".repeat(REMOTE_VISUALIZATION_CHUNK_BYTES - 7) + "界面";
      const content = chunked ? prefix + "a".repeat(CONVERSATION_VISUALIZATION_MAX_BYTES - Buffer.byteLength(prefix + "</main>")) + "</main>"
        : "<details><summary>界面示意</summary>示例</details>";
      const bytes = Buffer.from(content);
      const commandType = chunked ? "conversation.visualization.read_chunk" : "conversation.visualization.read";
      async function replyToRead(sha256: string, cancel = false) {
        let previous = socket.sent.length;
        const controller = new AbortController();
        const result = client.readConversationVisualization("conversation-1", "message-1", 2, artifactId, controller.signal);
        void result.catch(() => undefined);
        for (let offset = 0; offset < bytes.length; offset += REMOTE_VISUALIZATION_CHUNK_BYTES) {
          await waitFor(() => socket.sent.slice(previous).some(frame => frame.type === commandType));
          const sent = socket.sent.slice(previous).find(frame => frame.type === commandType)!;
          previous = socket.sent.length;
          const command = sent.payload as unknown as { commandId: string; conversationId: string; messageId: string;
            messageRevision: number; artifactId: string; offset?: number };
          assert.equal(command.conversationId, "conversation-1");
          assert.equal(command.messageId, "message-1");
          assert.equal(command.messageRevision, 2);
          assert.equal(command.artifactId, artifactId);
          assert.equal(command.offset, chunked ? offset : undefined);
          if (cancel) controller.abort();
          const accepted = ++serverSeq;
          socket.message({
            ...readyFrame,
            type: "command.accepted", serverSeq: accepted, messageId: `server-message-${accepted}`, eventId: `event-${accepted}`,
            requestId: sent.messageId,
            payload: { commandId: command.commandId, commandType, acceptedAt: now },
          });
          const sequence = ++serverSeq;
          socket.message({
            ...readyFrame,
            type: "command.completed", serverSeq: sequence, messageId: `server-message-${sequence}`, eventId: `event-${sequence}`,
            requestId: sent.messageId,
            payload: {
              commandId: command.commandId, commandType, completedAt: now,
              result: { kind: chunked ? "conversation_visualization_chunk" : "conversation_visualization", document: {
                title: "Mockup", summary: "Example", layout: "standard", interaction: "native", preferredHeight: 360,
                artifactId, sha256, sizeBytes: bytes.length, ...(chunked ? { offset } : {}),
                htmlBase64Url: bytes.toString("base64url", offset, offset + REMOTE_VISUALIZATION_CHUNK_BYTES),
              } },
            },
          });
          const acknowledged = (serverSeq: number) => socket.sent.some(frame =>
            frame.type === "stream.ack" && frame.payload?.ackServerSeq === serverSeq);
          await waitFor(() => acknowledged(sequence));
          assert.equal(acknowledged(accepted), !chunked, "the terminal chunk ACK covers the accepted event");
          if (cancel) {
            await assert.rejects(result, /visualization_cancelled/u);
            assert.ok(!socket.sent.slice(previous).some(frame => frame.type === commandType));
            break;
          }
        }
        if (cancel) return;
        return await result;
      }
      const writesBeforeRead = cacheWrites;
      const preview = await replyToRead(createHash("sha256").update(bytes).digest("hex"));
      assert.equal(preview?.html, content);
      if (chunked) assert.equal(cacheWrites, writesBeforeRead);
      assert.ok(!JSON.stringify(client.state).includes(content), "preview content stays out of the persisted state");
      await assert.rejects(replyToRead("0".repeat(64)), /integrity_mismatch/u);
      if (chunked) await replyToRead("0".repeat(64), true);
    } else {
      const before = socket.sent.length;
      await assert.rejects(client.readConversationVisualization("conversation-1", "message-1", 2, artifactId), /visualization_unavailable/u);
      assert.equal(socket.sent.length, before, "an older gateway never sees an unknown command");
    }
    const sentBeforeGap = socket.sent.length;
    const gap = serverSeq + 2;
    socket.message({
      ...readyFrame,
      messageId: "server-message-gap",
      eventId: "event-gap",
      serverSeq: gap,
    });
    await waitFor(() => socket.sent.slice(sentBeforeGap).some((frame) => frame.type === "snapshot.request"));
    assert.equal(
      socket.sent.slice(sentBeforeGap).some((frame) => frame.type === "stream.ack" && (frame.payload as { ackServerSeq: number }).ackServerSeq === gap),
      false,
    );
    client.disconnect();
    assert.equal(client.state.conversationListCurrent, false);
});
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  throw new Error("condition_not_met");
}

type RouteBehavior = "ready" | "closed" | "drop-proof" | "wait" | "wrong-binding" | "wrong-session";

function gatewayReady(sessionId: string) {
  return {
    version: 1, type: "session.ready", messageId: "server-message-1", gatewayId: "gateway-fixture-1", sessionId, sentAt: now,
    payload: {
      deviceId: "device-fixture-1", protocolVersion: 1, connectedAt: now,
      policy: {
        version: 1, workspaceId: "default", workspaceBindingId: "workspace-binding-1", policyVersion: 1,
        conversationAccess: { mode: "all_in_workspace", kinds: ["channel", "conversation", "teammate_direct"] },
        capabilities: ["conversation.read"],
      },
    },
    streamId: "control-stream-1", eventId: "event-1", serverSeq: 1, occurredAt: now,
  };
}

function routeHarness(behaviors: RouteBehavior[], options: {
  prebuilt?: boolean; signatureValid?: boolean; waitForFactory?: boolean; autoReconnect?: boolean;
} = {}) {
  const socket = new FakeSocket();
  let binding: RemoteBindingV1 = {
    version: 1, status: "active", gatewayId: "gateway-fixture-1", gatewayOrigin: "https://ling-pc.example.ts.net",
    gatewayIdentityPublicKeyJwk: fixture.gatewayIdentity.publicKeyJwk, gatewayIdentityFingerprint: fixture.gatewayIdentity.fingerprint,
    deviceId: "device-fixture-1", deviceKeyId: "ling.remote.device.gateway-fixture-1", deviceEpoch: 7, pairedAt: now,
  };
  const challenge = {
    version: 1, gatewayId: binding.gatewayId, challengeId: "challenge-fixture-1",
    serverNonce: fixture.authChallenge.input.serverNonce, candidateSessionId: "session-fixture-1",
    deviceEpoch: 7, issuedAt: now, expiresAt: "2026-07-31T10:00:30.000Z",
    supportedProtocolVersions: [1], gatewaySignature: fixture.authChallenge.signatureBase64Url,
  };
  const events: string[] = [];
  const states: string[] = [];
  const signals: AbortSignal[] = [];
  const indices = new Map<PairedWebRtcRouteV1["client"], number>();
  const routeBinding = Buffer.alloc(32, 5).toString("base64url");
  const candidate = (index: number, signal: AbortSignal) => {
    events.push("create:" + index);
    signals.push(signal);
    const control = { async close() { events.push("release:" + index); } } as PairedWebRtcRouteV1["client"];
    indices.set(control, index);
    return {
      client: control,
      signal,
      lease: { kind: index === 1 ? "turn_relay" : "lan_direct" },
    } as PairedWebRtcRouteV1;
  };
  const channels: Array<{ close(): void; message(frame: unknown): void; sent: SentFrame[] }> = [];
  const diagnostics: RemoteConnectionDiagnosticV1[] = [];
  let sequence = 0;
  const client = new RemoteSessionClient({
    binding, autoReconnect: options.autoReconnect ?? false,
    onDiagnostics: event => diagnostics.push(event),
    ...(options.prebuilt ? {
      pairedWebRtcRoutes: async () => behaviors.map((_, index) => candidate(index, new AbortController().signal)),
    } : {
      pairedWebRtcRouteCandidates: async () => behaviors.map((_, index) => async (signal: AbortSignal) => {
        if (options.waitForFactory && !index) {
          events.push("waiting");
          await new Promise<void>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
        }
        return candidate(index, signal);
      }),
    }),
    clock: { now: () => now },
    entropy: { randomBytes: length => new Uint8Array(length).fill(2), randomId: prefix => prefix + "_" + ++sequence },
    keys: {
      generateOrLoad: async () => { throw new Error("not_used"); },
      sign: async () => { events.push("sign"); return fixture.authProof.signatureBase64Url; },
      verify: async () => options.signatureValid ?? true,
      delete: async () => undefined,
    },
    bindingStore: { read: async () => binding, write: async next => { binding = next; }, remove: async () => undefined },
    cacheStore: { read: async () => undefined, write: async () => undefined, remove: async () => undefined },
    http: {
      getJson: async () => { throw new Error("not_used"); },
      postJson: async <T>() => { events.push("http"); return { status: 200, body: challenge as T }; },
    },
    webSocketFactory: () => {
      events.push("wss");
      queueMicrotask(() => { socket.open(); socket.message(gatewayReady(challenge.candidateSessionId)); });
      return socket;
    },
  });
  client.connectPairedWebRtc = async route => {
    const index = indices.get(route.client)!;
    const behavior = behaviors[index]!;
    const channel = Object.assign(new EventTarget(), {
      readyState: behavior === "closed" ? "closed" : "open",
      sent: [] as SentFrame[],
      message(frame: unknown) { channel.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(frame) })); },
      send(data: string) {
        const frame = JSON.parse(data) as SentFrame;
        channel.sent.push(frame);
        if (frame.type === "session.challenge") {
          events.push("hello:" + index);
          if (behavior !== "wait") channel.message({
            ...challenge, candidateSessionId: "rtc-" + index,
            routeBinding: behavior === "wrong-binding" ? Buffer.alloc(32, 9).toString("base64url") : frame.routeBinding,
          });
        } else if (frame.candidateSessionId) {
          events.push("proof:" + index);
          if (behavior === "drop-proof") channel.close();
          else channel.message(gatewayReady(behavior === "wrong-session" ? "other" : frame.candidateSessionId));
        } else if (frame.type === "stream.subscribe") events.push("subscribe:" + index);
      },
      close() {
        if (released) return;
        released = true;
        channel.readyState = "closed";
        void route.client.close();
        channel.dispatchEvent(new Event("close"));
      },
    });
    let released = false;
    channels[index] = channel;
    return { channel: channel as unknown as RTCDataChannel, routeBinding, close: channel.close };
  };
  client.subscribe(state => states.push(state.connection));
  return { client, socket, states, events, channels, signals, diagnostics };
}

test("direct session authenticates before subscription without requesting relay credentials or WSS", async () => {
  const { client, events, diagnostics } = routeHarness(["ready", "ready"]);
  await client.connect();
  await waitFor(() => events.includes("subscribe:0"));
  assert.deepEqual(events, ["create:0", "hello:0", "sign", "proof:0", "subscribe:0"]);
  assert.ok(diagnostics.some(event => event.phase === "resume" && event.status === "succeeded"
    && event.transport === "webrtc" && event.resumeCursorCount === 0));
  assert.ok(diagnostics.some(event => event.phase === "handshake" && event.status === "succeeded"
    && event.transport === "webrtc" && event.routeKind === "lan_direct"));
  assert.ok(diagnostics.some(event => event.phase === "selected" && event.status === "succeeded" && event.transport === "webrtc"));
  client.disconnect();
  assert.equal(events.at(-1), "release:0");
  assert.ok(diagnostics.some(event => event.phase === "closed" && event.transport === "webrtc"));
});

test("a closed route after the proof releases direct control before creating TURN", async () => {
  const { client, events, states } = routeHarness(["drop-proof", "ready"]);
  await client.connect();
  assert.equal(client.state.connection, "connected");
  assert.deepEqual(events.slice(0, 6), ["create:0", "hello:0", "sign", "proof:0", "release:0", "create:1"]);
  assert.equal(events.includes("http"), false);
  assert.equal(states.includes("reconnecting"), false);
  client.disconnect();
  assert.deepEqual(events.filter(event => event.startsWith("release:")), ["release:0", "release:1"]);
});

test("failed direct and TURN release both controls before a fresh WSS authentication", async () => {
  const { client, events, states, diagnostics } = routeHarness(["closed", "closed"]);
  await client.connect();
  assert.equal(client.state.connection, "connected");
  assert.deepEqual(events, ["create:0", "release:0", "create:1", "release:1", "http", "sign", "wss"]);
  assert.equal(states.includes("reconnecting"), false);
  assert.ok(diagnostics.some(event => event.phase === "handshake" && event.status === "failed" && event.transport === "webrtc"));
  assert.ok(diagnostics.some(event => event.phase === "resume" && event.status === "succeeded" && event.transport === "wss"));
  assert.ok(diagnostics.some(event => event.phase === "selected" && event.status === "succeeded" && event.transport === "wss"));
  client.disconnect();
});

test("the selected prebuilt route stays open and all unused controls close", async () => {
  const { client, events, channels } = routeHarness(["ready", "ready", "ready"], { prebuilt: true });
  await client.connect();
  assert.deepEqual(events.filter(event => event.startsWith("release:")), ["release:1", "release:2"]);
  channels[0].close();
  assert.equal(events.at(-1), "release:0");
  assert.equal(client.state.connection, "reconnecting");
  client.disconnect();
});

for (const stage of ["factory", "challenge"]) {
  for (const cancel of ["disconnect", "revokeLocal"] as const) {
    test(`${cancel} during ${stage} prevents new TURN or WSS attempts`, { timeout: 2_000 }, async () => {
      const { client, events, signals } = routeHarness(["wait", "ready"], { waitForFactory: stage === "factory" });
      const connection = assert.rejects(client.connect(), /remote_connection_invalidated/);
      await waitFor(() => events.includes(stage === "factory" ? "waiting" : "hello:0"));
      await client[cancel]();
      await connection;
      if (stage === "challenge") assert.equal(signals[0].aborted, true);
      assert.deepEqual(events, stage === "factory" ? ["waiting"] : ["create:0", "hello:0", "release:0"]);
      assert.equal(client.state.connection, cancel === "disconnect" ? "disconnected" : "revoked");
    });
  }
}

for (const fault of ["wrong-binding", "invalid-signature", "wrong-session"] as const) {
  test(`reject ${fault} without authenticating another route`, async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const { client, events } = routeHarness([fault === "invalid-signature" ? "ready" : fault, "ready"],
      { signatureValid: fault !== "invalid-signature", autoReconnect: true });
    await assert.rejects(client.connect(), /identity_mismatch|signature_invalid/);
    assert.equal(client.state.connection, "disconnected");
    assert.match(client.state.lastError ?? "", /identity_mismatch|signature_invalid/);
    t.mock.timers.tick(30_000);
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(events.filter(event => event === "create:0").length, 1);
    assert.equal(events.includes("sign"), fault === "wrong-session");
    assert.equal(events.includes("create:1"), false);
    assert.equal(events.includes("http"), false);
    assert.equal(events.at(-1), "release:0");
    client.disconnect();
  });
}

test("a rejected WebRTC upgrade leaves the active WSS session usable", async () => {
  const routes: RouteBehavior[] = [];
  const { client, socket } = routeHarness(routes);
  await client.connect();
  routes.push("wrong-binding");
  await assert.rejects(client.refreshWebRtcRoute(), /identity_mismatch/);
  assert.equal(client.state.connection, "connected");
  assert.equal(client.state.lastError, undefined);
  await client.requestFullResync();
  assert.equal(socket.sent.at(-1)?.type, "snapshot.request");
  client.disconnect();
});

test("one live WSS session serves requests until its authenticated replacement is ready", async () => {
  const routes: RouteBehavior[] = [];
  const { client, events, channels, socket } = routeHarness(routes);
  await client.connect();
  routes.push("closed");
  assert.equal(await client.refreshWebRtcRoute(), false);
  assert.equal(socket.readyState, 1);
  routes[0] = "wait";
  const refreshing = Promise.all([client.refreshWebRtcRoute(), client.refreshWebRtcRoute()]);
  await waitFor(() => events.includes("hello:0"));
  await client.requestFullResync();
  assert.equal(socket.sent.at(-1)?.type, "snapshot.request");
  assert.equal(socket.readyState, 1);
  channels[0].message({
    version: 1, gatewayId: "gateway-fixture-1", challengeId: "challenge-fixture-2",
    serverNonce: fixture.authChallenge.input.serverNonce, candidateSessionId: "session-fixture-2",
    deviceEpoch: 7, issuedAt: now, expiresAt: "2026-07-31T10:00:30.000Z",
    supportedProtocolVersions: [1], gatewaySignature: fixture.authChallenge.signatureBase64Url,
    routeBinding: Buffer.alloc(32, 5).toString("base64url"),
  });
  assert.deepEqual(await refreshing, [true, true]);
  assert.equal(socket.readyState, 3);
  assert.equal(events.filter(event => event === "http").length, 1);
  assert.equal(events.filter(event => event === "hello:0").length, 1);
  assert.equal(await client.refreshWebRtcRoute(), false);
  client.disconnect();
});

test("live route migration replays pending commands with the same command id", async () => {
  const routes: RouteBehavior[] = [];
  const { client, events, channels, socket } = routeHarness(routes);
  await client.connect();
  routes.push("wait");
  const migrating = client.refreshWebRtcRoute();
  await waitFor(() => events.includes("hello:0"));
  await client.requestFullResync();
  assert.ok(socket.sent.some(frame => frame.type === "snapshot.request"));
  channels[0].message({
    version: 1, gatewayId: "gateway-fixture-1", challengeId: "challenge-fixture-2",
    serverNonce: fixture.authChallenge.input.serverNonce, candidateSessionId: "session-fixture-2",
    deviceEpoch: 7, issuedAt: now, expiresAt: "2026-07-31T10:00:30.000Z",
    supportedProtocolVersions: [1], gatewaySignature: fixture.authChallenge.signatureBase64Url,
    routeBinding: Buffer.alloc(32, 5).toString("base64url"),
  });
  assert.equal(await migrating, true);
  const replay = channels[0].sent.find(frame => frame.type === "snapshot.request");
  assert.ok(replay);
  assert.equal(replay?.payload?.scope?.workspaceId, "default");
  assert.equal(socket.readyState, 3);
  client.disconnect();
});

test("live route migration replays a pending conversation send with the same command id", async () => {
  const routes: RouteBehavior[] = [];
  const { client, socket, channels } = routeHarness(routes);
  await client.connect();
  const handle = await client.sendText("conversation-1", "hello after route switch");
  const original = socket.sent.find(frame => frame.type === "conversation.send_text");
  assert.ok(original);
  const originalCommandId = (original?.payload as { commandId: string }).commandId;

  routes.push("ready");
  assert.equal(await client.refreshWebRtcRoute(), true);
  const replay = channels[0].sent.find(frame => frame.type === "conversation.send_text");
  assert.ok(replay);
  assert.equal((replay?.payload as { commandId: string }).commandId, originalCommandId);
  assert.notEqual(replay?.messageId, original?.messageId, "the retry gets a fresh transport message id");

  client.disconnect();
  await handle.completion.catch(() => undefined);
});

test("live route migration rejects a pending profile mutation for reconciliation", async () => {
  const routes: RouteBehavior[] = [];
  const { client, socket, channels } = routeHarness(routes);
  await client.connect();
  const handle = await client.updateProfile({ displayName: "changed during migration" });
  assert.ok(socket.sent.some(frame => frame.type === "profile.update"));

  routes.push("ready");
  assert.equal(await client.refreshWebRtcRoute(), true);
  await assert.rejects(handle.completion, /remote_command_reconciliation_required/u);
  assert.equal(channels[0].sent.some(frame => frame.type === "profile.update"), false);
  client.disconnect();
});

for (const transport of ["WSS", "WebRTC"]) {
  test(`${transport} revocation takes precedence over a close delivered in the same turn`, async () => {
    const { client, channels, socket, states, events, diagnostics } = routeHarness(transport === "WSS" ? [] : ["ready"], { autoReconnect: true });
    await client.connect();
    const peer = transport === "WSS" ? socket : channels[0];
    peer.message({
      ...gatewayReady(transport === "WSS" ? "session-fixture-1" : "rtc-0"),
      type: "security.revoked", serverSeq: 2, eventId: "revocation-2", messageId: "revoked-2",
      payload: { reason: "revoked", revokedAt: now },
    });
    peer.close();
    await waitFor(() => client.state.connection === "revoked");
    assert.equal(states.includes("reconnecting"), false);
    await assert.rejects(client.connect(), /remote_binding_revoked/);
    assert.equal(events.filter(event => event === "sign").length, 1);
    assert.ok(diagnostics.some(event => event.phase === "revoked" && event.status === "succeeded"));
  });
}
