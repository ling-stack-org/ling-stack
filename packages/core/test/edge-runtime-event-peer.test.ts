import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  DeviceEventPeerDeliveryRuntime,
  DeviceEventPeerProjectionManager,
  EdgeRuntimeEventJournalError,
  EdgeRuntimeExecutor,
  EdgeRuntimeManager,
  InMemoryDeviceEventStream,
  SqliteDeviceEventPeerDeliveryStateStore,
  SqliteDeviceEventPeerProjectionStore,
  type DeviceEventPeerProjectionSourceV1,
} from "../dist/index.js";

const identity = {
  runtimeId: "edge-peer-runtime", ownerScope: "workspace-peer", kind: "linux_edge" as const,
  publicKeyFingerprint: "peer-fingerprint", contractMajor: 1 as const, runtimeVersion: "0.1.0", runtimeEpoch: 1,
};

function manager() {
  const execution = new EdgeRuntimeManager({ now: () => "2026-12-20T01:00:00.000Z" });
  execution.enroll(identity, {
    grantId: "peer-grant", runtimeId: identity.runtimeId, ownerScope: identity.ownerScope,
    issuedAt: "2026-12-20T00:59:00.000Z", expiresAt: "2026-12-20T02:00:00.000Z",
    challengeNonce: "peer-nonce", allowedTransports: ["rs485"],
  }, {
    runtimeId: identity.runtimeId, publicKeyFingerprint: identity.publicKeyFingerprint,
    challengeNonce: "peer-nonce", verifiedAt: "2026-12-20T00:59:30.000Z",
  });
  execution.bind(identity.runtimeId, {
    bindingId: "peer-binding", runtimeId: identity.runtimeId, deviceId: "peer-device", transport: "rs485",
    channelRef: "serial://peer/channel", protocolProfileId: "peer-profile", connectionRevision: "peer-connection", active: true,
  });
  return execution;
}

function sourceFor(stream: InMemoryDeviceEventStream): DeviceEventPeerProjectionSourceV1 {
  return {
    read: (streamId, afterSequence, limit) => {
      const events = stream.events().filter(event => event.streamId === streamId && event.sequence > afterSequence).slice(0, limit);
      return {
        streamId,
        generation: stream.generation,
        events,
        nextSequence: events.at(-1)?.sequence ?? afterSequence,
        hasMore: stream.events().some(event => event.streamId === streamId && event.sequence > (events.at(-1)?.sequence ?? afterSequence)),
      };
    },
    snapshot: () => stream.snapshot(),
  };
}

function openDelivery(databasePath: string, source: DeviceEventPeerProjectionSourceV1) {
  const projectionStore = new SqliteDeviceEventPeerProjectionStore({ databasePath });
  const stateStore = new SqliteDeviceEventPeerDeliveryStateStore({ databasePath });
  const runtime = new DeviceEventPeerDeliveryRuntime({
    deliveryId: "edge-peer-delivery", projectionId: "edge-peer-projection", targetPeerId: "daemon-peer",
    sourceOwnerKind: "edge", sourceOwnerId: identity.runtimeId, streamId: "edge:edge-peer-runtime",
    source, projection: new DeviceEventPeerProjectionManager({ store: projectionStore }), stateStore,
  });
  return { runtime, close: () => { projectionStore.close(); stateStore.close(); } };
}

test("Edge executor syncs one durable redacted event page and replays it after a lost transport", async t => {
  const root = mkdtempSync(join(tmpdir(), "ling-edge-event-peer-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const stream = new InMemoryDeviceEventStream();
  const execution = manager();
  const executor = new EdgeRuntimeExecutor({
    manager: execution, runtimeId: identity.runtimeId, eventStream: stream,
    now: () => "2026-12-20T01:00:10.000Z",
    bridge: { async execute() { return { status: "completed" }; } },
  });
  executor.start();
  await executor.dispatch({
    operationId: "peer-operation", bindingId: "peer-binding", connectionRevision: "peer-connection",
    kind: "observe", idempotencyKey: "peer-operation", payload: { token: "source-only" },
  });

  const databasePath = join(root, "edge-peer.sqlite");
  const first = openDelivery(databasePath, sourceFor(stream));
  const disconnected = await executor.syncEventPeer(first.runtime, { send: () => { throw new Error("network unavailable"); } });
  assert.equal(disconnected.status, "disconnected");
  assert.equal(disconnected.pending, true);
  assert.equal(first.runtime.state.acknowledgedSequence, 0);
  first.close();

  const reopened = openDelivery(databasePath, sourceFor(stream));
  let replayedPage: Parameters<NonNullable<Parameters<typeof executor.syncEventPeer>[1]["send"]>>[0] | undefined;
  const sent = await executor.syncEventPeer(reopened.runtime, {
    send: page => { replayedPage = page; },
  });
  assert.equal(sent.status, "sent");
  assert.equal(sent.pending, false);
  assert.equal(sent.acknowledgedSequence, 2);
  assert.equal(reopened.runtime.state.acknowledgedSequence, 2);
  assert.equal(replayedPage?.events.length, 2);
  assert.deepEqual(replayedPage?.events.find(event => event.kind === "action_receipt")?.payload, { redacted: true });
  reopened.close();
});

test("Edge event peer sync rejects a delivery bound to another runtime before transport", async () => {
  const stream = new InMemoryDeviceEventStream();
  const execution = manager();
  const executor = new EdgeRuntimeExecutor({
    manager: execution, runtimeId: identity.runtimeId, eventStream: stream,
    now: () => "2026-12-20T01:00:10.000Z", bridge: { async execute() { return { status: "completed" }; } },
  });
  executor.start();
  const delivery = new DeviceEventPeerDeliveryRuntime({
    deliveryId: "foreign-delivery", projectionId: "foreign-projection", targetPeerId: "daemon-peer",
    sourceOwnerKind: "edge", sourceOwnerId: "foreign-runtime", streamId: "edge:foreign-runtime",
    source: sourceFor(stream),
  });
  await assert.rejects(
    executor.syncEventPeer(delivery, { send: () => undefined }),
    (error: unknown) => error instanceof EdgeRuntimeEventJournalError && error.code === "invalid_event",
  );
});
